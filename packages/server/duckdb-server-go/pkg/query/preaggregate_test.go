package query

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

var (
	reader    = Namespace{Schema: "reader"}
	readerRef = Reference{Schema: "reader"}
)

func tenantPolicy(namespaces ...string) *ValidationPolicy {
	catalog := "memory"
	rules := []TableRule{{Catalog: &catalog, SchemaPath: []string{"tenant"}, Table: "*"}}
	for _, schema := range namespaces {
		rules = append(rules, TableRule{Catalog: &catalog, SchemaPath: []string{schema}, Table: "*"})
	}
	return &ValidationPolicy{AllowedTables: rules}
}

func setupPreAggregator(t *testing.T) (*DB, *PreAggregator) {
	t.Helper()
	return setupMaterializer(t, nil)
}

func setupMaterializer(t *testing.T, materializer Materializer) (*DB, *PreAggregator) {
	t.Helper()
	db := setupTestDB(t, true, WithValidation())
	_, err := db.db.ExecContext(t.Context(), `CREATE SCHEMA tenant;
CREATE TABLE tenant.source AS SELECT * FROM (VALUES ('a'), ('b'), ('b')) t(dim);
CREATE SCHEMA private;
CREATE TABLE private.source AS SELECT 42 AS secret`)
	require.NoError(t, err)
	p, err := NewPreAggregator(t.Context(), db, materializer)
	require.NoError(t, err)
	return db, p
}

func TestReferenceJSON(t *testing.T) {
	ref := Reference{Catalog: "memory", Schema: "mosaic_preagg", Table: "preagg_abc"}
	raw, err := json.Marshal(ref)
	require.NoError(t, err)
	require.JSONEq(t, `["memory","mosaic_preagg","preagg_abc"]`, string(raw))

	var decoded Reference
	require.NoError(t, json.Unmarshal(raw, &decoded))
	require.Equal(t, ref, decoded)

	var bad Reference
	require.Error(t, json.Unmarshal([]byte(`["only","two"]`), &bad))
}

func TestPreAggregateUnvalidated(t *testing.T) {
	db := setupTestDB(t, false)
	require.NoError(t, db.Exec(t.Context(), `CREATE TABLE items AS SELECT * FROM (VALUES ('a'), ('b'), ('b')) t(dim)`))
	p, err := NewPreAggregator(t.Context(), db, nil)
	require.NoError(t, err)

	ns := Namespace{Schema: "mosaic_preagg"}
	source := `SELECT dim, count(*) AS n FROM items GROUP BY dim`
	first, err := p.Materialize(t.Context(), Reference{Schema: ns.Schema}, source, nil)
	require.NoError(t, err)
	require.Equal(t, []string{"memory", "mosaic_preagg", DefaultTableName(source)}, first.Reference.Parts())
	require.False(t, first.CreatedAt.IsZero())
	require.Equal(t, Stats{Rows: 2, Bytes: 48}, first.Stats)

	again, err := p.Materialize(t.Context(), Reference{Schema: ns.Schema}, source, nil)
	require.NoError(t, err)
	require.Equal(t, first, again)

	data, err := p.Query(t.Context(), ns, "SELECT * FROM "+first.Reference.String()+" ORDER BY dim", nil)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"dim": "a", "n": float64(1)}, {"dim": "b", "n": float64(2)}}, arrowRows(t, data))

	require.NoError(t, db.Exec(t.Context(), "DROP TABLE "+first.Reference.String()))
	_, err = p.Query(t.Context(), ns, "SELECT * FROM "+first.Reference.String(), nil)
	var missingErr *MissingPreAggregateError
	require.ErrorAs(t, err, &missingErr)
	require.Equal(t, first.Reference, missingErr.Reference)

	// Missing table in an unrelated schema does not return MissingPreAggregateError.
	_, err = p.Query(t.Context(), ns, `SELECT * FROM memory.other."`+first.Reference.Table+`"`, nil)
	require.Error(t, err)
	require.NotErrorAs(t, err, &missingErr)

	rebuilt, err := p.Materialize(t.Context(), Reference{Schema: ns.Schema}, source, nil)
	require.NoError(t, err)
	require.Equal(t, first.Reference, rebuilt.Reference)
	require.True(t, rebuilt.CreatedAt.After(first.CreatedAt))
}

func TestPreAggregateMaterialize(t *testing.T) {
	db, p := setupPreAggregator(t)
	policy := tenantPolicy()
	source := `SELECT dim, count(*) AS n FROM memory.tenant.source GROUP BY dim`
	first, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	ref := Reference{Catalog: "memory", Schema: "reader", Table: DefaultTableName(source)}
	require.Equal(t, ref, first.Reference)
	require.Equal(t, `"memory"."reader".`+quoteIdentifier(ref.Table), ref.String())
	require.False(t, first.CreatedAt.IsZero())
	require.Equal(t, Stats{Rows: 2, Bytes: 48}, first.Stats)
	again, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, first, again)

	data, err := p.Query(t.Context(), reader, "SELECT * FROM "+ref.String()+" ORDER BY dim", policy)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"dim": "a", "n": float64(1)}, {"dim": "b", "n": float64(2)}}, arrowRows(t, data))

	_, err = db.db.ExecContext(t.Context(), "DROP TABLE "+ref.String())
	require.NoError(t, err)
	_, err = p.Query(t.Context(), reader, "SELECT * FROM "+ref.String(), policy)
	var missingErr *MissingPreAggregateError
	require.ErrorAs(t, err, &missingErr)
	require.Equal(t, &MissingPreAggregateError{first.Reference}, missingErr)
	rebuilt, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, first.Reference, rebuilt.Reference)
	require.True(t, rebuilt.CreatedAt.After(first.CreatedAt))
}

func TestPreAggregateCustomTableName(t *testing.T) {
	db, p := setupPreAggregator(t)
	p.SetCustomTableNames(true)
	policy := tenantPolicy()
	source := `SELECT dim, count(*) AS n FROM memory.tenant.source GROUP BY dim`
	customRef := Reference{Schema: "reader", Table: "t1_p2_30d__rankings"}

	first, err := p.Materialize(t.Context(), customRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, Reference{Catalog: "memory", Schema: "reader", Table: "t1_p2_30d__rankings"}, first.Reference)

	// Reusing the same name for the same SQL returns the cached metadata.
	again, err := p.Materialize(t.Context(), customRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, first, again)

	// Colliding a different SELECT onto the same custom table name is rejected.
	_, err = p.Materialize(t.Context(), customRef, `SELECT count(*) AS n FROM memory.tenant.source`, policy)
	require.ErrorIs(t, err, ErrAccessDenied)

	// Cross-namespace reads of custom-named managed tables are denied even without an allowlist.
	_, err = p.Query(t.Context(), Namespace{Schema: "another"}, "SELECT * FROM "+first.Reference.String(), nil)
	require.ErrorIs(t, err, ErrAccessDenied)

	// Dropping the custom-named table surfaces MissingPreAggregateError.
	_, err = db.db.ExecContext(t.Context(), "DROP TABLE "+first.Reference.String())
	require.NoError(t, err)
	_, err = p.Query(t.Context(), reader, "SELECT * FROM "+first.Reference.String(), policy)
	var missingErr *MissingPreAggregateError
	require.ErrorAs(t, err, &missingErr)
	require.Equal(t, first.Reference, missingErr.Reference)
}

func TestPreAggregateNamespaceIsolation(t *testing.T) {
	_, p := setupPreAggregator(t)
	policy := tenantPolicy()
	source := `SELECT * FROM memory.tenant.source`
	first, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	second, err := p.Materialize(t.Context(), Reference{Schema: "another"}, source, policy)
	require.NoError(t, err)
	require.NotEqual(t, first.Reference.Schema, second.Reference.Schema)

	// Cross-namespace reads of managed tables are unconditionally denied,
	// even with an open allowlist or an allowlist naming the other schema.
	for _, pol := range []*ValidationPolicy{nil, policy, tenantPolicy("reader")} {
		_, err = p.Query(t.Context(), Namespace{Schema: "another"}, "SELECT * FROM "+first.Reference.String(), pol)
		require.ErrorIs(t, err, ErrAccessDenied)
	}

	denied := &ValidationPolicy{AllowedTables: []TableRule{}}
	_, err = p.Materialize(t.Context(), readerRef, source, denied)
	require.ErrorIs(t, err, ErrAccessDenied)
	_, err = p.Query(t.Context(), reader, "SELECT * FROM "+first.Reference.String(), denied)
	require.ErrorIs(t, err, ErrAccessDenied)
	// Wildcard components are rejected so a namespace cannot broaden AllowedTables.
	_, err = p.Materialize(t.Context(), Reference{Schema: "*"}, source, policy)
	require.ErrorContains(t, err, "invalid preaggregation namespace")
	_, err = p.Materialize(t.Context(), Reference{Catalog: "*", Schema: "reader"}, source, policy)
	require.ErrorContains(t, err, "invalid preaggregation namespace")
	_, err = p.Materialize(t.Context(), Reference{}, source, policy)
	require.ErrorContains(t, err, "invalid preaggregation namespace")
}

func TestPreAggregateJSONPolicy(t *testing.T) {
	_, p := setupPreAggregator(t)
	open := `{"version":2,"options":{}}`
	openPolicy := &ValidationPolicy{JSON: &open}
	source := `SELECT * FROM memory.tenant.source`

	built, err := p.Materialize(t.Context(), readerRef, source, openPolicy)
	require.NoError(t, err)
	data, err := p.Query(t.Context(), reader, "SELECT * FROM "+built.Reference.String(), openPolicy)
	require.NoError(t, err)
	require.Len(t, arrowRows(t, data), 3)

	// Plain arrow queries also work with JSON policies.
	data, err = p.Query(t.Context(), reader, "SELECT * FROM memory.tenant.source", openPolicy)
	require.NoError(t, err)
	require.Len(t, arrowRows(t, data), 3)

	// Revoking source access via a JSON policy denies reading the managed table.
	blocked := `{"version":2,"options":{"blocked_tables":[{"schema_path":["tenant"],"table":"*"}]}}`
	_, err = p.Query(t.Context(), reader, "SELECT * FROM "+built.Reference.String(), &ValidationPolicy{JSON: &blocked})
	require.ErrorIs(t, err, ErrAccessDenied)
}

func TestPreAggregateValidation(t *testing.T) {
	_, p := setupPreAggregator(t)
	policy := tenantPolicy()
	for _, source := range []string{
		`SELECT * FROM memory.tenant.source; SELECT 2`,
		`SELECT 1; CREATE TABLE injected AS SELECT 2`,
		`CREATE TABLE injected AS SELECT 2`,
		`SHOW TABLES`,
		`SELECT $1`,
		`SELECT * FROM 'private.parquet'`,
		`SELECT * FROM read_parquet('private.parquet')`,
		`SELECT * FROM query('SELECT * FROM private.source')`,
		`SELECT * FROM query_table('private.source')`,
		`SELECT * FROM duckdb_tables()`,
		`SELECT * FROM private.source`,
		`SELECT * FROM memory.private.source`,
		`SELECT * FROM other.tenant.source`,
		`SELECT tenant.count(*) FROM memory.tenant.source`,
		`WITH x AS (SELECT * FROM memory.tenant.source) SELECT * FROM (WITH x AS (SELECT 1) SELECT * FROM x), private.x`,
		`SELECT * FROM (WITH x AS (SELECT 1) SELECT * FROM x), x`,
		`WITH x AS (SELECT * FROM later), later AS (SELECT 1) SELECT * FROM x`,
	} {
		t.Run(source, func(t *testing.T) {
			_, err := p.Materialize(t.Context(), readerRef, source, policy)
			require.ErrorIs(t, err, ErrValidation)
		})
	}
	_, err := p.Materialize(t.Context(), readerRef, `SELECT * FROM private.source`, policy)
	require.ErrorIs(t, err, ErrAccessDenied)

	table, err := p.Materialize(t.Context(), readerRef, `SELECT 1 AS x`, policy)
	require.NoError(t, err)
	derived := "SELECT * FROM " + table.Reference.String()
	_, err = p.Materialize(t.Context(), readerRef, derived, policy)
	require.ErrorIs(t, err, ErrAccessDenied)
	_, err = p.Materialize(t.Context(), readerRef, derived, nil)
	require.ErrorIs(t, err, ErrAccessDenied)
	data, err := p.Query(t.Context(), reader, derived, nil)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"x": float64(1)}}, arrowRows(t, data))
	require.Equal(t, "memory", table.Reference.Catalog)
}

func TestPreAggregateSelectForms(t *testing.T) {
	db, p := setupPreAggregator(t)
	_, err := db.db.ExecContext(t.Context(), `CREATE SCHEMA "tenant.with.dots";
CREATE TABLE "tenant.with.dots"."source""name" AS SELECT 42 AS x`)
	require.NoError(t, err)
	policy := tenantPolicy("tenant.with.dots")
	for _, source := range []string{
		`WITH x AS (SELECT * FROM memory.tenant.source) SELECT dim, count(*) FROM x GROUP BY dim`,
		`SELECT * FROM memory.tenant.source UNION ALL SELECT * FROM memory.tenant.source`,
		`SELECT * FROM "memory"."tenant.with.dots"."source""name"`,
		`SELECT '; SELECT 2' AS x; -- a single statement`,
		`SELECT * FROM range(3)`,
		`WITH a AS (SELECT * FROM memory.tenant.source), b AS (SELECT * FROM A) SELECT * FROM b`,
		`WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<3) SELECT * FROM x`,
	} {
		t.Run(source, func(t *testing.T) {
			_, err := p.Materialize(t.Context(), readerRef, source, policy)
			require.NoError(t, err)
		})
	}
	_, err = p.Query(t.Context(), reader, `DESCRIBE SELECT * FROM memory.tenant.source`, policy)
	require.NoError(t, err)
}

func TestPreAggregateMetadata(t *testing.T) {
	db, p := setupPreAggregator(t)
	policy := tenantPolicy()
	source := `SELECT * FROM memory.tenant.source`
	first, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	restarted, err := NewPreAggregator(t.Context(), db, nil)
	require.NoError(t, err)
	again, err := restarted.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, first, again)
	_, err = db.db.ExecContext(t.Context(), "COMMENT ON TABLE "+first.Reference.String()+" IS NULL")
	require.NoError(t, err)
	_, err = p.Materialize(t.Context(), readerRef, source, policy)
	require.ErrorIs(t, err, ErrAccessDenied)
	_, err = p.Query(t.Context(), reader, "SELECT * FROM "+first.Reference.String(), policy)
	require.ErrorIs(t, err, ErrAccessDenied)
}

type slowMaterializer struct {
	delay time.Duration
	calls atomic.Int32
}

func (m *slowMaterializer) Materialize(ctx context.Context, tx *sql.Tx, ref Reference, source string) (Stats, error) {
	m.calls.Add(1)
	if err := sleepContext(ctx, m.delay); err != nil {
		return Stats{}, err
	}
	return (TableMaterializer{}).Materialize(ctx, tx, ref, source)
}

func TestPreAggregateSlowConcurrentBuilds(t *testing.T) {
	for _, distinct := range []bool{false, true} {
		t.Run(fmt.Sprintf("distinct=%v", distinct), func(t *testing.T) {
			mat := &slowMaterializer{delay: 150 * time.Millisecond}
			_, p := setupMaterializer(t, mat)
			const count = 4
			results := make([]PreaggResponse, count)
			errs := make([]error, count)
			var group sync.WaitGroup
			for i := range count {
				group.Go(func() {
					source := `SELECT sum(i) AS n FROM range(1000) t(i)`
					if distinct {
						source += fmt.Sprintf(" WHERE i > %d", i)
					}
					results[i], errs[i] = p.Materialize(t.Context(), readerRef, source, nil)
				})
			}
			group.Wait()
			for i := range count {
				require.NoError(t, errs[i])
			}
			if !distinct {
				require.Equal(t, int32(1), mat.calls.Load())
				for i := 1; i < count; i++ {
					require.Equal(t, results[0], results[i])
				}
			} else {
				require.Equal(t, int32(count), mat.calls.Load())
			}
		})
	}
}

func TestPreAggregateWaiterSurvivesLeaderCancel(t *testing.T) {
	for _, tc := range []struct {
		name   string
		cancel func(context.Context) (context.Context, context.CancelFunc)
		want   error
	}{
		{"canceled", func(ctx context.Context) (context.Context, context.CancelFunc) {
			return context.WithCancel(ctx)
		}, context.Canceled},
		{"deadline", func(ctx context.Context) (context.Context, context.CancelFunc) {
			return context.WithTimeout(ctx, 50*time.Millisecond)
		}, context.DeadlineExceeded},
	} {
		t.Run(tc.name, func(t *testing.T) {
			mat := &slowMaterializer{delay: 150 * time.Millisecond}
			_, p := setupMaterializer(t, mat)
			leaderCtx, cancelLeader := tc.cancel(t.Context())
			defer cancelLeader()

			source := `SELECT 1 AS x`
			var leaderErr, waiterErr error
			var waiterRes PreaggResponse
			var group sync.WaitGroup

			group.Go(func() {
				_, leaderErr = p.Materialize(leaderCtx, readerRef, source, nil)
			})
			time.Sleep(25 * time.Millisecond)
			group.Go(func() {
				waiterRes, waiterErr = p.Materialize(t.Context(), readerRef, source, nil)
			})
			if tc.name == "canceled" {
				time.Sleep(25 * time.Millisecond)
				cancelLeader()
			}
			group.Wait()

			require.ErrorIs(t, leaderErr, tc.want)
			require.NoError(t, waiterErr)
			require.Equal(t, int64(1), waiterRes.Rows)
		})
	}
}

func TestPreAggregateConcurrentCustomNameCollision(t *testing.T) {
	mat := &slowMaterializer{delay: 100 * time.Millisecond}
	_, p := setupMaterializer(t, mat)
	p.SetCustomTableNames(true)
	customRef := Reference{Schema: "reader", Table: "shared_name"}

	var leaderRes PreaggResponse
	var leaderErr, waiterErr error
	var group sync.WaitGroup
	group.Go(func() {
		leaderRes, leaderErr = p.Materialize(t.Context(), customRef, `SELECT 1 AS x`, nil)
	})
	time.Sleep(25 * time.Millisecond)
	group.Go(func() {
		_, waiterErr = p.Materialize(t.Context(), customRef, `SELECT 2 AS x`, nil)
	})
	group.Wait()

	require.NoError(t, leaderErr)
	require.Equal(t, "shared_name", leaderRes.Reference.Table)
	require.ErrorIs(t, waiterErr, ErrAccessDenied)
}

func TestPreAggregateMissingSchemaRecovery(t *testing.T) {
	for _, validated := range []bool{false, true} {
		t.Run(fmt.Sprintf("validated=%v", validated), func(t *testing.T) {
			var opts []OptionFunc
			if validated {
				opts = append(opts, WithValidation())
			}
			db := setupTestDB(t, validated, opts...)
			p, err := NewPreAggregator(t.Context(), db, nil)
			require.NoError(t, err)
			ns := Namespace{Schema: "mosaic_preagg"}
			table := DefaultTableName("SELECT 1")
			want := Reference{Catalog: "memory", Schema: "mosaic_preagg", Table: table}

			for _, querySQL := range []string{
				`SELECT * FROM "memory"."mosaic_preagg"."` + table + `"`,
				`SELECT * FROM memory.mosaic_preagg."` + table + `"`,
				`SELECT * FROM "memory"."mosaic_preagg".` + table,
			} {
				_, err = p.Query(t.Context(), ns, querySQL, nil)
				var missingErr *MissingPreAggregateError
				require.ErrorAs(t, err, &missingErr, querySQL)
				require.Equal(t, want, missingErr.Reference, querySQL)
			}
		})
	}
}

func TestParquetJoinMissingFileProbesExactView(t *testing.T) {
	_, p, dir := setupParquet(t)
	policy := tenantPolicy()
	healthy, err := p.Materialize(t.Context(), readerRef, `SELECT dim, count(*) AS n FROM memory.tenant.source GROUP BY dim`, policy)
	require.NoError(t, err)
	broken, err := p.Materialize(t.Context(), readerRef, `SELECT count(*) AS total FROM memory.tenant.source`, policy)
	require.NoError(t, err)

	require.NoError(t, os.Remove(filepath.Join(dir, "memory", "reader", broken.Reference.Table+".parquet")))
	joinSQL := "SELECT a.dim, b.total FROM " + healthy.Reference.String() + " a, " + broken.Reference.String() + " b"
	_, err = p.Query(t.Context(), reader, joinSQL, policy)
	var missingErr *MissingPreAggregateError
	require.ErrorAs(t, err, &missingErr)
	require.Equal(t, broken.Reference, missingErr.Reference)
}

func TestParquetCustomNameDoesNotReuseStaleFileForDifferentSQL(t *testing.T) {
	db, p, _ := setupParquet(t)
	p.SetCustomTableNames(true)
	customRef := Reference{Schema: "reader", Table: "custom_view"}

	first, err := p.Materialize(t.Context(), customRef, `SELECT 1 AS v`, nil)
	require.NoError(t, err)
	_, err = db.db.ExecContext(t.Context(), "DROP VIEW "+first.Reference.String())
	require.NoError(t, err)

	second, err := p.Materialize(t.Context(), customRef, `SELECT 2 AS v`, nil)
	require.NoError(t, err)
	data, err := p.Query(t.Context(), reader, "SELECT v FROM "+second.Reference.String(), nil)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"v": float64(2)}}, arrowRows(t, data))
}

func TestPreAggregateConcurrency(t *testing.T) {
	for _, validated := range []bool{false, true} {
		for _, distinct := range []bool{false, true} {
			t.Run(fmt.Sprintf("validated=%v/distinct=%v", validated, distinct), func(t *testing.T) {
				var p *PreAggregator
				if validated {
					_, p = setupPreAggregator(t)
				} else {
					db := setupTestDB(t, false)
					var err error
					p, err = NewPreAggregator(t.Context(), db, nil)
					require.NoError(t, err)
				}
				const count = 8
				results := make([]PreaggResponse, count)
				errs := make([]error, count)
				var group sync.WaitGroup
				for i := range count {
					group.Go(func() {
						source := `SELECT sum(i) AS n FROM range(100000) t(i)`
						if distinct {
							source += fmt.Sprintf(" WHERE i > %d", i)
						}
						results[i], errs[i] = p.Materialize(t.Context(), readerRef, source, nil)
					})
				}
				group.Wait()
				for i := range count {
					require.NoError(t, errs[i])
					if !distinct {
						require.Equal(t, results[0], results[i])
					} else if i > 0 {
						require.NotEqual(t, results[0].Reference.Table, results[i].Reference.Table)
					}
				}
			})
		}
	}
}

func TestPreAggregateReadOnlyCatalog(t *testing.T) {
	db, p := setupPreAggregator(t)
	path := quoteLiteral(t.TempDir() + "/source.duckdb")
	_, err := db.db.ExecContext(t.Context(), "ATTACH "+path+` AS raw;
CREATE SCHEMA raw.tenant;
CREATE TABLE raw.tenant.source AS SELECT 42 AS x;
DETACH raw;
ATTACH `+path+" AS raw (READ_ONLY)")
	require.NoError(t, err)
	catalog := "raw"
	policy := &ValidationPolicy{AllowedTables: []TableRule{{Catalog: &catalog, SchemaPath: []string{"tenant"}, Table: "*"}}}
	source := `SELECT * FROM raw.tenant.source`
	table, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, "memory", table.Reference.Catalog)
	data, err := p.Query(t.Context(), reader, "SELECT * FROM "+table.Reference.String(), policy)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"x": float64(42)}}, arrowRows(t, data))
}

func TestPreAggregateAmbiguousNames(t *testing.T) {
	db, p := setupPreAggregator(t)
	_, err := db.db.ExecContext(t.Context(), `ATTACH ':memory:' AS tenant;
CREATE TABLE tenant.main.secret AS SELECT 42 AS x`)
	require.NoError(t, err)
	policy := tenantPolicy()
	_, err = p.Materialize(t.Context(), readerRef, `SELECT * FROM tenant.secret`, policy)
	require.ErrorIs(t, err, ErrValidation)
	_, err = p.Query(t.Context(), reader, `SELECT * FROM tenant.secret`, policy)
	require.ErrorIs(t, err, ErrValidation)
	_, err = p.Materialize(t.Context(), readerRef, `SELECT * FROM source`, policy)
	require.ErrorIs(t, err, ErrValidation)
}

func TestPreAggregateSingleConnection(t *testing.T) {
	db := setupTestDB(t, true, WithValidation(), WithMaxConnections(1))
	p, err := NewPreAggregator(t.Context(), db, nil)
	require.NoError(t, err)
	table, err := p.Materialize(t.Context(), readerRef, `SELECT 1 AS x`, nil)
	require.NoError(t, err)
	require.Equal(t, "memory", table.Reference.Catalog)
	data, err := p.Query(t.Context(), reader, "SELECT * FROM "+table.Reference.String(), nil)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"x": float64(1)}}, arrowRows(t, data))
}

func TestPreAggregateRejectsQualifiedReplacementScan(t *testing.T) {
	db, p := setupPreAggregator(t)
	path := t.TempDir() + "/private.parquet"
	_, err := db.db.ExecContext(t.Context(), "COPY (SELECT 99 AS secret) TO "+quoteLiteral(path)+" (FORMAT PARQUET)")
	require.NoError(t, err)
	var value int
	err = db.db.QueryRowContext(t.Context(), "SELECT secret FROM "+quoteIdentifier(path)).Scan(&value)
	require.NoError(t, err)
	require.Equal(t, 99, value)
	_, err = p.Materialize(t.Context(), readerRef, `SELECT * FROM "memory"."tenant".`+quoteIdentifier(path), tenantPolicy())
	require.ErrorIs(t, err, ErrValidation)
}

func setupParquet(t *testing.T) (*DB, *PreAggregator, string) {
	t.Helper()
	dir := t.TempDir()
	db, p := setupMaterializer(t, &ParquetMaterializer{Directory: dir})
	return db, p, dir
}

func parquetFiles(t *testing.T, dir string) []string {
	t.Helper()
	var files []string
	require.NoError(t, filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err == nil && !entry.IsDir() {
			files = append(files, path)
		}
		return err
	}))
	return files
}

func TestParquetMaterialize(t *testing.T) {
	db, p, dir := setupParquet(t)
	policy := tenantPolicy()
	source := `SELECT dim, count(*) AS n FROM memory.tenant.source GROUP BY dim`
	first, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	filePath := filepath.Join(dir, "memory", "reader", first.Reference.Table+".parquet")
	require.Equal(t, []string{filePath}, parquetFiles(t, dir))
	var kind string
	require.NoError(t, db.db.QueryRowContext(t.Context(), "SELECT kind FROM ("+managedObjects+") WHERE schema_name = ? AND name = ?", "reader", first.Reference.Table).Scan(&kind))
	require.Equal(t, "view", kind)
	require.Equal(t, int64(2), first.Rows)
	require.Positive(t, first.Bytes)

	data, err := p.Query(t.Context(), reader, "SELECT * FROM "+first.Reference.String()+" ORDER BY dim", policy)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"dim": "a", "n": float64(1)}, {"dim": "b", "n": float64(2)}}, arrowRows(t, data))
	again, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, first, again)

	// Trailing semicolons and comments all work inside Parquet staging.
	for _, form := range []string{
		`SELECT 1 AS x;`,
		`SELECT 2 AS x -- comment`,
		`SELECT 3 AS x; -- comment`,
		`SELECT 4 AS x ; /* comment */`,
	} {
		_, err = p.Materialize(t.Context(), readerRef, form, policy)
		require.NoError(t, err, form)
	}

	// Deleting the backing file causes reads to report MissingPreAggregateError
	// and Materialize to drop and rebuild the stale view.
	require.NoError(t, os.Remove(filePath))
	_, err = p.Query(t.Context(), reader, "SELECT * FROM "+first.Reference.String(), policy)
	var missingErr *MissingPreAggregateError
	require.ErrorAs(t, err, &missingErr)
	require.Equal(t, first.Reference, missingErr.Reference)
	recreated, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, first.Reference, recreated.Reference)
	require.True(t, recreated.CreatedAt.After(first.CreatedAt))
	data, err = p.Query(t.Context(), reader, "SELECT * FROM "+first.Reference.String()+" ORDER BY dim", policy)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"dim": "a", "n": float64(1)}, {"dim": "b", "n": float64(2)}}, arrowRows(t, data))

	// A replica without the view republishes from the file instead of recomputing.
	_, err = db.db.ExecContext(t.Context(), "DROP VIEW "+first.Reference.String()+"; DELETE FROM memory.tenant.source")
	require.NoError(t, err)
	_, err = p.Query(t.Context(), reader, "SELECT * FROM "+first.Reference.String(), policy)
	require.ErrorAs(t, err, &missingErr)
	rebuilt, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, first.Reference, rebuilt.Reference)
	require.Equal(t, first.Stats, rebuilt.Stats)
	data, err = p.Query(t.Context(), reader, "SELECT count(*) AS n FROM "+first.Reference.String(), policy)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"n": float64(2)}}, arrowRows(t, data))
}

func TestParquetMissingFileUnvalidated(t *testing.T) {
	dir := t.TempDir()
	db := setupTestDB(t, false)
	require.NoError(t, db.Exec(t.Context(), `CREATE TABLE items AS SELECT 42 AS x`))
	p, err := NewPreAggregator(t.Context(), db, &ParquetMaterializer{Directory: dir})
	require.NoError(t, err)

	source := `SELECT * FROM items`
	first, err := p.Materialize(t.Context(), readerRef, source, nil)
	require.NoError(t, err)
	filePath := filepath.Join(dir, "memory", "reader", first.Reference.Table+".parquet")
	require.NoError(t, os.Remove(filePath))

	_, err = p.Query(t.Context(), reader, "SELECT * FROM "+first.Reference.String(), nil)
	var missingErr *MissingPreAggregateError
	require.ErrorAs(t, err, &missingErr)
	require.Equal(t, first.Reference, missingErr.Reference)

	rebuilt, err := p.Materialize(t.Context(), readerRef, source, nil)
	require.NoError(t, err)
	data, err := p.Query(t.Context(), reader, "SELECT * FROM "+rebuilt.Reference.String(), nil)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"x": float64(42)}}, arrowRows(t, data))
}

func TestParquetDirectory(t *testing.T) {
	_, p := setupMaterializer(t, &ParquetMaterializer{})
	_, err := p.Materialize(t.Context(), readerRef, `SELECT 1 AS x`, nil)
	require.ErrorContains(t, err, "requires a directory")
	_, p = setupMaterializer(t, &ParquetMaterializer{Directory: "it's"})
	_, err = p.Materialize(t.Context(), readerRef, `SELECT 1 AS x`, nil)
	require.ErrorContains(t, err, "invalid parquet directory")
}

func TestParquetConcurrentIdenticalBuilds(t *testing.T) {
	_, p, dir := setupParquet(t)
	const count = 8
	results := make([]PreaggResponse, count)
	errs := make([]error, count)
	var group sync.WaitGroup
	for i := range count {
		group.Go(func() {
			results[i], errs[i] = p.Materialize(t.Context(), readerRef, `SELECT i FROM range(100000) t(i)`, nil)
		})
	}
	group.Wait()
	for i := range count {
		require.NoError(t, errs[i])
		require.Equal(t, results[0].Reference, results[i].Reference)
	}
	require.Len(t, parquetFiles(t, dir), 1)
}

func TestParquetNamespacesDoNotAliasFiles(t *testing.T) {
	db, p, dir := setupParquet(t)
	policy := tenantPolicy()
	source := `SELECT * FROM memory.tenant.source`
	first, err := p.Materialize(t.Context(), readerRef, source, policy)
	require.NoError(t, err)
	require.Equal(t, int64(3), first.Rows)
	_, err = db.db.ExecContext(t.Context(), "DELETE FROM memory.tenant.source")
	require.NoError(t, err)
	for _, schema := range []string{"./reader", "reader/../reader", "reader*", `re"ader`, "reader%2F"} {
		second, err := p.Materialize(t.Context(), Reference{Schema: schema}, source, policy)
		require.NoError(t, err, schema)
		require.Equal(t, int64(0), second.Rows, schema)
		require.NotEqual(t, first.Reference, second.Reference)
	}
	require.Len(t, parquetFiles(t, dir), 6)
	require.Equal(t, "%2E%2Freader", pathSegment("./reader"))
	require.Equal(t, "a_b-1", pathSegment("A_b-1"))

	// DuckDB identifiers are case-insensitive, so READER is the same object and the same file.
	same, err := p.Materialize(t.Context(), Reference{Schema: "READER"}, source, policy)
	require.NoError(t, err)
	require.Equal(t, first.Rows, same.Rows)
	require.Len(t, parquetFiles(t, dir), 6)

	// That folding is ASCII-only: Ä and ä are distinct schemas.
	_, err = db.db.ExecContext(t.Context(), "INSERT INTO memory.tenant.source VALUES ('z')")
	require.NoError(t, err)
	upper, err := p.Materialize(t.Context(), Reference{Schema: "Ä"}, source, policy)
	require.NoError(t, err)
	require.Equal(t, int64(1), upper.Rows)
	_, err = db.db.ExecContext(t.Context(), "DELETE FROM memory.tenant.source")
	require.NoError(t, err)
	lower, err := p.Materialize(t.Context(), Reference{Schema: "ä"}, source, policy)
	require.NoError(t, err)
	require.Equal(t, int64(0), lower.Rows)
	require.NotEqual(t, upper.Reference, lower.Reference)
	require.Len(t, parquetFiles(t, dir), 8)
	require.True(t, identifierEqual("READER", "reader"))
	require.False(t, identifierEqual("Ä", "ä"))
}

func TestPreAggregateTemporarySourcesAreNotManaged(t *testing.T) {
	db := setupTestDB(t, true, WithValidation(), WithMaxConnections(1))
	conn, err := db.db.Conn(t.Context())
	require.NoError(t, err)
	_, err = conn.ExecContext(t.Context(), "CREATE TEMP TABLE source AS SELECT 42 AS x")
	require.NoError(t, err)
	require.NoError(t, conn.Close())
	p, err := NewPreAggregator(t.Context(), db, nil)
	require.NoError(t, err)
	data, err := p.Query(t.Context(), reader, "SELECT * FROM temp.main.source", nil)
	require.NoError(t, err)
	require.Equal(t, []map[string]any{{"x": float64(42)}}, arrowRows(t, data))
	table, err := p.Materialize(t.Context(), readerRef, "SELECT * FROM temp.main.source", nil)
	require.NoError(t, err)
	require.Equal(t, int64(1), table.Rows)
}
