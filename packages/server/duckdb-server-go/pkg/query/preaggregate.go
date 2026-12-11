package query

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/duckdb/duckdb-go/v2"
)

var (
	defaultTablePattern  = regexp.MustCompile(`^preagg_[0-9a-f]{64}$`)
	missingTablePattern  = regexp.MustCompile(`Table with name "?([^"\n]+?)"? does not exist(?:!| because schema "([^"\n]+)" does not exist\.)`)
	missingSchemaPattern = regexp.MustCompile(`Schema with name "?([^"\n]+?)"? does not exist`)
)

// Namespace is the catalog and schema a caller's managed tables live in.
// An empty Catalog defaults to the database's current catalog.
type Namespace struct {
	Catalog string
	Schema  string
}

// Reference names a managed table or view. On the wire it marshals as
// name parts, outermost first: [catalog, schema, table].
type Reference struct {
	Catalog string
	Schema  string
	Table   string
}

func (r Reference) Parts() []string {
	return []string{r.Catalog, r.Schema, r.Table}
}

func (r Reference) MarshalJSON() ([]byte, error) {
	return json.Marshal(r.Parts())
}

func (r *Reference) UnmarshalJSON(data []byte) error {
	var parts []string
	if err := json.Unmarshal(data, &parts); err != nil {
		return err
	}
	if len(parts) != 3 {
		return errors.New("query: reference needs catalog, schema, and table parts")
	}
	r.Catalog, r.Schema, r.Table = parts[0], parts[1], parts[2]
	return nil
}

func (r Reference) String() string {
	return quoteIdentifier(r.Catalog) + "." + quoteIdentifier(r.Schema) + "." + quoteIdentifier(r.Table)
}

// DefaultTableName returns "preagg_" followed by the hex SHA-256 digest of sql.
func DefaultTableName(sql string) string {
	return fmt.Sprintf("preagg_%x", sha256.Sum256([]byte(sql)))
}

// DuckDB compares identifiers case-insensitively over ASCII only, so READER and
// reader name one object but Ä and ä do not. strings.EqualFold and SQL lower()
// both fold Unicode and would alias the latter.
func asciiLower(s string) string {
	var b strings.Builder
	for i := range len(s) {
		c := s[i]
		if c >= 'A' && c <= 'Z' {
			if b.Len() == 0 {
				b.Grow(len(s))
				b.WriteString(s[:i])
			}
			b.WriteByte(c + 'a' - 'A')
		} else if b.Len() > 0 {
			b.WriteByte(c)
		}
	}
	if b.Len() == 0 {
		return s
	}
	return b.String()
}

func identifierEqual(a, b string) bool {
	return len(a) == len(b) && asciiLower(a) == asciiLower(b)
}

func (r Reference) equal(o Reference) bool {
	return identifierEqual(r.Catalog, o.Catalog) && identifierEqual(r.Schema, o.Schema) && identifierEqual(r.Table, o.Table)
}

func (r Reference) in(ns Namespace) bool {
	return identifierEqual(r.Catalog, ns.Catalog) && identifierEqual(r.Schema, ns.Schema)
}

func (r Reference) key() string {
	return asciiLower(r.Catalog) + "\x00" + asciiLower(r.Schema) + "\x00" + asciiLower(r.Table)
}

type Stats struct {
	Rows  int64 `json:"rows"`
	Bytes int64 `json:"bytes"`
}

// Materializer owns the physical form of a managed table. Materialize runs
// inside tx and must leave a table or view named ref.
type Materializer interface {
	Materialize(ctx context.Context, tx *sql.Tx, ref Reference, source string) (Stats, error)
}

type PreaggResponse struct {
	Reference Reference `json:"reference"`
	CreatedAt time.Time `json:"createdAt"`
	Stats
}

type MissingPreAggregateError struct {
	Reference Reference
}

func (e *MissingPreAggregateError) Error() string {
	return "query: materialized table is unavailable"
}

func missing(ref Reference) error {
	return &MissingPreAggregateError{Reference: ref}
}

type queryer interface {
	rowQuerier
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

type inFlightBuild struct {
	sql  string
	done chan struct{}
	res  PreaggResponse
	err  error
}

type PreAggregator struct {
	db           *DB
	catalog      string
	materializer Materializer
	customNames  bool

	mu       sync.Mutex
	inFlight map[string]*inFlightBuild
}

type preAggregateMetadata struct {
	SQL       string    `json:"sql"`
	CreatedAt time.Time `json:"createdAt"`
	Stats
}

// NewPreAggregator constructs a PreAggregator backed by db. A nil materializer
// uses TableMaterializer. Works both with and without query.WithValidation.
func NewPreAggregator(ctx context.Context, db *DB, materializer Materializer) (*PreAggregator, error) {
	if db == nil {
		return nil, errors.New("query: database is required")
	}
	if materializer == nil {
		materializer = TableMaterializer{}
	}
	var catalog string
	if err := db.db.QueryRowContext(ctx, "SELECT current_database()").Scan(&catalog); err != nil {
		return nil, err
	}
	return &PreAggregator{
		db:           db,
		catalog:      catalog,
		materializer: materializer,
		inFlight:     make(map[string]*inFlightBuild),
	}, nil
}

// SetCustomTableNames disables the default preagg_<sha256> fast-path filter on
// cross-namespace catalog lookups when custom table names are in use.
func (p *PreAggregator) SetCustomTableNames(enabled bool) {
	p.customNames = enabled
}

func (p *PreAggregator) namespace(ns Namespace) (Namespace, error) {
	if ns.Catalog == "" {
		ns.Catalog = p.catalog
	}
	if ns.Schema == "" || ns.Schema == "*" || ns.Catalog == "*" || strings.ContainsRune(ns.Catalog+ns.Schema, 0) {
		return ns, errors.New("query: invalid preaggregation namespace")
	}
	return ns, nil
}

func (p *PreAggregator) resolveReference(ref Reference, sql string) (Reference, error) {
	ns, err := p.namespace(Namespace{Catalog: ref.Catalog, Schema: ref.Schema})
	if err != nil {
		return Reference{}, err
	}
	table := ref.Table
	if table == "" {
		table = DefaultTableName(sql)
	}
	if strings.ContainsRune(table, 0) {
		return Reference{}, errors.New("query: invalid preaggregation table name")
	}
	return Reference{Catalog: ns.Catalog, Schema: ns.Schema, Table: table}, nil
}

func (p *PreAggregator) effectivePolicy(policy *ValidationPolicy) *ValidationPolicy {
	if policy == nil && p.db.validation {
		return &ValidationPolicy{}
	}
	return policy
}

// Materialize publishes sql as a table or view at ref and returns its
// reference and metadata. Empty ref.Catalog defaults to the current catalog;
// empty ref.Table defaults to DefaultTableName(sql). When policy is non-nil or
// the DB was built with WithValidation, sql is validated with Gatekeeper before
// joining any in-flight build or publishing.
func (p *PreAggregator) Materialize(ctx context.Context, ref Reference, sql string, policy *ValidationPolicy) (PreaggResponse, error) {
	resolved, err := p.resolveReference(ref, sql)
	if err != nil {
		return PreaggResponse{}, err
	}
	effective := p.effectivePolicy(policy)
	key := resolved.key()
	authorized := false

	for {
		p.mu.Lock()
		call := p.inFlight[key]
		if call != nil {
			p.mu.Unlock()
			if effective != nil && !authorized {
				if err := p.authorizeMaterialize(ctx, sql, *effective); err != nil {
					return PreaggResponse{}, err
				}
				authorized = true
			}
			select {
			case <-ctx.Done():
				return PreaggResponse{}, ctx.Err()
			case <-call.done:
				if call.sql != sql {
					continue
				}
				if call.err != nil && ctx.Err() == nil &&
					(errors.Is(call.err, context.Canceled) || errors.Is(call.err, context.DeadlineExceeded) || errors.Is(call.err, ErrValidation) || errors.Is(call.err, ErrAccessDenied)) {
					continue
				}
				return call.res, call.err
			}
		}
		call = &inFlightBuild{sql: sql, done: make(chan struct{})}
		p.inFlight[key] = call
		p.mu.Unlock()

		res, buildErr := p.build(ctx, resolved, sql, effective)
		call.res, call.err = res, buildErr

		p.mu.Lock()
		delete(p.inFlight, key)
		p.mu.Unlock()
		close(call.done)
		return res, buildErr
	}
}

func (p *PreAggregator) authorizeMaterialize(ctx context.Context, sql string, policy ValidationPolicy) error {
	conn, err := p.db.db.Conn(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = conn.Close() }()
	_, err = p.authorize(ctx, conn, sql, policy, true)
	return err
}

func (p *PreAggregator) build(ctx context.Context, ref Reference, sql string, policy *ValidationPolicy) (PreaggResponse, error) {
	conn, err := p.db.db.Conn(ctx)
	if err != nil {
		return PreaggResponse{}, err
	}
	defer func() { _ = conn.Close() }()

	if err := p.ensureSchema(ctx, conn, ref); err != nil {
		return PreaggResponse{}, err
	}

	// Probe any existing managed view outside a transaction: a failing SELECT
	// inside tx aborts the DuckDB transaction.
	if object, stored, err := p.lookup(ctx, conn, ref, "view"); err == nil && stored != nil && object != nil && stored.SQL == sql {
		if _, checkErr := conn.ExecContext(ctx, "SELECT 1 FROM "+ref.String()+" LIMIT 0"); checkErr != nil && isIOError(checkErr) {
			if policy != nil {
				if _, authErr := p.authorize(ctx, conn, sql, *policy, true); authErr != nil {
					return PreaggResponse{}, authErr
				}
			}
			if _, dropErr := conn.ExecContext(ctx, "DROP VIEW IF EXISTS "+ref.String()); dropErr != nil {
				return PreaggResponse{}, dropErr
			}
		}
	}

	var stored *preAggregateMetadata
	err = retryConflict(ctx, func() error {
		var attemptErr error
		stored, attemptErr = p.attempt(ctx, conn, ref, sql, policy)
		return attemptErr
	})
	if err != nil {
		return PreaggResponse{}, err
	}
	return PreaggResponse{ref, stored.CreatedAt, stored.Stats}, nil
}

func (p *PreAggregator) ensureSchema(ctx context.Context, conn *sql.Conn, ref Reference) error {
	stmt := "CREATE SCHEMA IF NOT EXISTS " + quoteIdentifier(ref.Catalog) + "." + quoteIdentifier(ref.Schema)
	return retryConflict(ctx, func() error {
		_, err := conn.ExecContext(ctx, stmt)
		return err
	})
}

func isTransactionConflict(err error) bool {
	ddbErr, ok := errors.AsType[*duckdb.Error](err)
	return ok && ddbErr.Type == duckdb.ErrorTypeTransaction && strings.Contains(asciiLower(ddbErr.Msg), "conflict")
}

func isIOError(err error) bool {
	if ddbErr, ok := errors.AsType[*duckdb.Error](err); ok && ddbErr.Type == duckdb.ErrorTypeIO {
		return true
	}
	if details, ok := errors.AsType[ErrorDetails](err); ok && details.Type == "IO" {
		return true
	}
	return false
}

func retryConflict(ctx context.Context, fn func() error) error {
	delay := 10 * time.Millisecond
	for {
		err := fn()
		if err == nil || !isTransactionConflict(err) || ctx.Err() != nil {
			return err
		}
		if err := sleepContext(ctx, delay); err != nil {
			return err
		}
		delay = min(delay*2, 100*time.Millisecond)
	}
}

func sleepContext(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func (p *PreAggregator) attempt(ctx context.Context, conn *sql.Conn, ref Reference, sql string, policy *ValidationPolicy) (*preAggregateMetadata, error) {
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	if policy != nil {
		if _, err := p.authorize(ctx, tx, sql, *policy, true); err != nil {
			return nil, err
		}
	}
	_, stored, err := p.lookup(ctx, tx, ref, "")
	if errors.Is(err, errUnmanaged) {
		return nil, ErrAccessDenied
	}
	if err != nil {
		return nil, err
	}
	if stored != nil {
		if stored.SQL != sql {
			return nil, fmt.Errorf("%w: table %s is already materialized for different SQL", ErrAccessDenied, ref.String())
		}
		return stored, nil
	}
	stats, err := p.materializer.Materialize(ctx, tx, ref, sql)
	if err != nil {
		return nil, err
	}
	stored = &preAggregateMetadata{SQL: sql, CreatedAt: time.Now().UTC(), Stats: stats}
	comment, err := json.Marshal(stored)
	if err != nil {
		return nil, err
	}
	published, err := p.catalogObject(ctx, tx, ref, "")
	if err != nil {
		return nil, err
	}
	if published == nil {
		return nil, errors.New("query: materializer left no object at " + ref.String())
	}
	if _, err := tx.ExecContext(ctx, "COMMENT ON "+strings.ToUpper(published.kind)+" "+ref.String()+" IS "+quoteLiteral(string(comment))); err != nil {
		return nil, err
	}
	return stored, tx.Commit()
}

// Query executes sql on one connection. When validation is active, ns is
// readable in addition to policy, managed tables outside ns are denied, and
// each managed table in ns has its stored source SELECT revalidated under
// policy. Missing managed tables (or views whose backing file was removed) in
// ns return MissingPreAggregateError in both modes.
func (p *PreAggregator) Query(ctx context.Context, ns Namespace, sql string, policy *ValidationPolicy) ([]byte, error) {
	ns, err := p.namespace(ns)
	if err != nil {
		return nil, err
	}
	effective := p.effectivePolicy(policy)
	var read ValidationPolicy
	if effective != nil {
		read = *effective
		if read.JSON == nil && read.AllowedTables != nil {
			read.AllowedTables = append(slices.Clone(read.AllowedTables), TableRule{
				Catalog:    &ns.Catalog,
				SchemaPath: []string{ns.Schema},
				Table:      "*",
			})
		}
	}
	conn, err := p.db.db.Conn(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = conn.Close() }()

	var managedViews []Reference
	if effective != nil {
		refs, err := p.authorize(ctx, conn, sql, read, false)
		if err != nil {
			return nil, p.missingFromError(ctx, conn, ns, sql, err)
		}
		for _, item := range refs {
			ref := item.ref
			if !ref.in(ns) {
				if !p.customNames && !defaultTablePattern.MatchString(ref.Table) {
					continue
				}
				_, stored, err := p.lookup(ctx, conn, ref, item.kind)
				if err != nil && !errors.Is(err, errUnmanaged) {
					return nil, err
				}
				if stored != nil {
					return nil, ErrAccessDenied
				}
				continue
			}
			object, stored, err := p.lookup(ctx, conn, ref, item.kind)
			switch {
			case errors.Is(err, errUnmanaged):
				return nil, ErrAccessDenied
			case err != nil:
				return nil, err
			case stored == nil:
				return nil, missing(ref)
			}
			if object.kind == "view" {
				managedViews = append(managedViews, ref)
			}
			if _, err := p.authorize(ctx, conn, stored.SQL, *effective, true); err != nil {
				return nil, err
			}
		}
	}

	data, err := p.db.arrow(ctx, conn, sql)
	if err != nil {
		if missingErr := p.missingBackingFile(ctx, conn, ns, sql, managedViews, err); missingErr != nil {
			return nil, missingErr
		}
		return nil, p.missingFromError(ctx, conn, ns, sql, err)
	}
	return data, nil
}

func (p *PreAggregator) missingBackingFile(ctx context.Context, conn queryer, ns Namespace, querySQL string, views []Reference, err error) error {
	if !isIOError(err) {
		return nil
	}
	if len(views) == 0 {
		candidates, listErr := p.viewsInNamespace(ctx, conn, ns)
		if listErr != nil {
			return nil
		}
		for _, ref := range candidates {
			if _, ok := extractNamespaceTable(querySQL, ns, ref.Table); ok {
				views = append(views, ref)
			}
		}
	}
	for _, ref := range views {
		var probe int
		if scanErr := conn.QueryRowContext(ctx, "SELECT 1 FROM "+ref.String()+" LIMIT 0").Scan(&probe); scanErr != nil && isIOError(scanErr) {
			return missing(ref)
		}
	}
	return nil
}

// A dropped managed table (or absent schema after an in-memory restart) fails
// DuckDB's bind before Gatekeeper reports any objects, so the Catalog error
// message plus the qualified reference in sql identify it.
func (p *PreAggregator) missingFromError(ctx context.Context, conn queryer, ns Namespace, querySQL string, err error) error {
	if isIOError(err) {
		if missingErr := p.missingBackingFile(ctx, conn, ns, querySQL, nil, err); missingErr != nil {
			return missingErr
		}
		return err
	}
	var msg string
	if details, ok := errors.AsType[ErrorDetails](err); ok && details.Type == "Catalog" {
		msg = details.Message
	} else if ddbErr, ok := errors.AsType[*duckdb.Error](err); ok && ddbErr.Type == duckdb.ErrorTypeCatalog {
		msg = ddbErr.Msg
	} else {
		return err
	}

	var name string
	if matches := missingTablePattern.FindStringSubmatch(msg); len(matches) == 3 {
		table := matches[1]
		if schema := matches[2]; schema != "" {
			if !identifierEqual(schema, ns.Schema) {
				return err
			}
			table = strings.TrimPrefix(table, schema+".")
		}
		matched, ok := extractNamespaceTable(querySQL, ns, table)
		if !ok {
			return err
		}
		name = matched
	} else if matches := missingSchemaPattern.FindStringSubmatch(msg); len(matches) == 2 && identifierEqual(matches[1], ns.Schema) {
		matched, ok := extractNamespaceTable(querySQL, ns, "")
		if !ok {
			return err
		}
		name = matched
	} else {
		return err
	}

	ref := Reference{Catalog: ns.Catalog, Schema: ns.Schema, Table: name}
	if _, stored, lookupErr := p.lookup(ctx, conn, ref, ""); lookupErr == nil && stored == nil {
		return missing(ref)
	}
	return err
}

func isIdentChar(c byte) bool {
	return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '$'
}

// extractNamespaceTable finds a table name qualified by ns.Schema in querySQL
// across any combination of quoted and unquoted identifiers. When want is
// non-empty, it succeeds only if that specific table is referenced in ns.
func extractNamespaceTable(querySQL string, ns Namespace, want string) (string, bool) {
	lowerSQL := asciiLower(querySQL)
	prefixes := []string{
		asciiLower(quoteIdentifier(ns.Schema)) + ".",
		asciiLower(ns.Schema) + ".",
	}
	for _, prefix := range prefixes {
		for offset := 0; offset < len(lowerSQL); {
			idx := strings.Index(lowerSQL[offset:], prefix)
			if idx < 0 {
				break
			}
			start := offset + idx
			pos := start + len(prefix)
			offset = pos
			if prefix[0] != '"' && start > 0 && isIdentChar(lowerSQL[start-1]) {
				continue
			}
			var table string
			if pos < len(querySQL) && querySQL[pos] == '"' {
				var b strings.Builder
				closed := false
				for i := pos + 1; i < len(querySQL); i++ {
					if querySQL[i] == '"' {
						if i+1 < len(querySQL) && querySQL[i+1] == '"' {
							b.WriteByte('"')
							i++
							continue
						}
						closed = true
						break
					}
					b.WriteByte(querySQL[i])
				}
				if !closed {
					continue
				}
				table = b.String()
			} else {
				end := pos
				for end < len(querySQL) && isIdentChar(querySQL[end]) {
					end++
				}
				table = querySQL[pos:end]
			}
			if table == "" {
				continue
			}
			if want == "" {
				return table, true
			}
			if identifierEqual(table, want) {
				return want, true
			}
		}
	}
	return "", false
}

type boundObject struct {
	ref  Reference
	kind string
}

func (p *PreAggregator) authorize(ctx context.Context, conn queryer, sql string, policy ValidationPolicy, materialize bool) ([]boundObject, error) {
	result, err := p.db.validateSQL(ctx, conn, sql, policy)
	if err != nil {
		return nil, err
	}
	var refs []boundObject
	for _, object := range result.Objects {
		if len(object.SchemaPath) != 1 {
			continue
		}
		ref := Reference{Catalog: object.Catalog, Schema: object.SchemaPath[0], Table: object.Table}
		kind := strings.ToLower(object.Type)
		if materialize {
			if p.customNames || defaultTablePattern.MatchString(ref.Table) {
				if _, stored, err := p.lookup(ctx, conn, ref, kind); err == nil && stored != nil {
					return nil, ErrAccessDenied
				}
			}
		}
		refs = append(refs, boundObject{ref: ref, kind: kind})
	}
	return refs, nil
}

const (
	managedTables  = `SELECT database_name, schema_name, table_name AS name, comment, temporary, 'table' AS kind FROM system.main.duckdb_tables()`
	managedViews   = `SELECT database_name, schema_name, view_name AS name, comment, temporary, 'view' AS kind FROM system.main.duckdb_views()`
	managedObjects = managedTables + "\nUNION ALL " + managedViews
)

var errUnmanaged = errors.New("query: object was not published by this server")

type catalogObject struct {
	kind    string
	comment sql.NullString
}

func (p *PreAggregator) viewsInNamespace(ctx context.Context, conn queryer, ns Namespace) ([]Reference, error) {
	rows, err := conn.QueryContext(ctx, `SELECT database_name, schema_name, view_name, comment FROM system.main.duckdb_views()
WHERE lower(database_name) = lower(?) AND lower(schema_name) = lower(?) AND NOT temporary`, ns.Catalog, ns.Schema)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var refs []Reference
	for rows.Next() {
		var catalog, schema, name string
		var comment sql.NullString
		if err := rows.Scan(&catalog, &schema, &name, &comment); err != nil {
			return nil, err
		}
		ref := Reference{Catalog: catalog, Schema: schema, Table: name}
		if !ref.in(ns) || !comment.Valid {
			continue
		}
		var stored preAggregateMetadata
		if json.Unmarshal([]byte(comment.String), &stored) == nil && stored.SQL != "" && !stored.CreatedAt.IsZero() {
			refs = append(refs, ref)
		}
	}
	return refs, rows.Err()
}

// SQL lower() folds Unicode, so it only narrows the scan; identity is decided
// in Go with DuckDB's ASCII-only rule.
func (p *PreAggregator) catalogObject(ctx context.Context, conn queryer, ref Reference, kind string) (*catalogObject, error) {
	source := managedObjects
	switch kind {
	case "table":
		source = managedTables
	case "view":
		source = managedViews
	}
	rows, err := conn.QueryContext(ctx, "SELECT database_name, schema_name, name, kind, comment FROM ("+source+`)
WHERE lower(database_name) = lower(?) AND lower(schema_name) = lower(?) AND lower(name) = lower(?) AND NOT temporary`, ref.Catalog, ref.Schema, ref.Table)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var catalog, schema, name string
		var object catalogObject
		if err := rows.Scan(&catalog, &schema, &name, &object.kind, &object.comment); err != nil {
			return nil, err
		}
		if ref.equal(Reference{catalog, schema, name}) {
			return &object, rows.Err()
		}
	}
	return nil, rows.Err()
}

func (p *PreAggregator) lookup(ctx context.Context, conn queryer, ref Reference, kind string) (*catalogObject, *preAggregateMetadata, error) {
	object, err := p.catalogObject(ctx, conn, ref, kind)
	if err != nil || object == nil {
		return nil, nil, err
	}
	var stored preAggregateMetadata
	if !object.comment.Valid || json.Unmarshal([]byte(object.comment.String), &stored) != nil || stored.SQL == "" || stored.CreatedAt.IsZero() {
		return object, nil, errUnmanaged
	}
	return object, &stored, nil
}

func quoteIdentifier(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
}

func quoteLiteral(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "''") + "'"
}
