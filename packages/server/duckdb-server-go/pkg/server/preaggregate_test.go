package server

import (
	"context"
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/duckdb/duckdb-go/v2"
	"github.com/stretchr/testify/require"

	"github.com/uwdata/mosaic/packages/server/duckdb-server-go/pkg/extensions"
	"github.com/uwdata/mosaic/packages/server/duckdb-server-go/pkg/query"
)

type preaggregateScopeKey struct{}

const preaggregateScope = "reader"

func tenantPolicy() *query.ValidationPolicy {
	catalog := "memory"
	return &query.ValidationPolicy{AllowedTables: []query.TableRule{{Catalog: &catalog, SchemaPath: []string{"tenant"}, Table: "*"}}}
}

func tenantAuthorizer(calls *atomic.Int32, revoked *bool) Option {
	return WithAuthorizer(func(*http.Request, Command[struct{}]) (*query.ValidationPolicy, error) {
		if calls != nil {
			calls.Add(1)
		}
		if revoked != nil && *revoked {
			return &query.ValidationPolicy{AllowedTables: []query.TableRule{}}, nil
		}
		return tenantPolicy(), nil
	})
}

func setupValidatedDB(t *testing.T, setup string, opts ...query.OptionFunc) (*query.DB, func(string)) {
	t.Helper()
	connector, err := duckdb.NewConnector(":memory:?autoload_known_extensions=false&autoinstall_known_extensions=false", func(execer driver.ExecerContext) error {
		return extensions.InstallAndLoad(t.Context(), execer, "gatekeeper", "community")
	})
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, connector.Close()) })
	trusted := func(statement string) {
		t.Helper()
		conn, err := connector.Connect(t.Context())
		require.NoError(t, err)
		defer func() { require.NoError(t, conn.Close()) }()
		_, err = conn.(driver.ExecerContext).ExecContext(t.Context(), statement, nil)
		require.NoError(t, err)
	}
	trusted(setup)
	db, err := query.New(t.Context(), connector, append([]query.OptionFunc{query.WithValidation()}, opts...)...)
	require.NoError(t, err)
	t.Cleanup(db.Close)
	return db, trusted
}

func setupPreaggregateHandler(t *testing.T, opts ...Option) (http.Handler, func(string)) {
	t.Helper()
	db, trusted := setupValidatedDB(t, `CREATE SCHEMA tenant;
CREATE TABLE tenant.source AS SELECT * FROM (VALUES ('a'), ('b'), ('b')) t(dim);
CREATE SCHEMA private;
CREATE TABLE private.source AS SELECT 42 AS secret`)
	opts = append(opts, WithPreaggregation(PreAggregateOptions[struct{}]{
		Namespace: func(ctx context.Context, _ Command[struct{}]) (query.Namespace, error) {
			schema, ok := ctx.Value(preaggregateScopeKey{}).(string)
			if !ok {
				return query.Namespace{}, ErrUnauthenticated
			}
			return query.Namespace{Schema: schema}, nil
		},
	}))
	h, err := New(db, opts...)
	require.NoError(t, err)
	return h, trusted
}

func preaggregateRequest(t *testing.T, h http.Handler, method string, scope string, payload map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	body, err := json.Marshal(payload)
	require.NoError(t, err)
	target := "/"
	if method == http.MethodGet {
		target += "?type=" + url.QueryEscape(payload["type"].(string)) + "&sql=" + url.QueryEscape(payload["sql"].(string))
	}
	req := httptest.NewRequest(method, target, strings.NewReader(string(body)))
	if scope != "" {
		req = req.WithContext(context.WithValue(req.Context(), preaggregateScopeKey{}, scope))
	}
	response := httptest.NewRecorder()
	h.ServeHTTP(response, req)
	return response
}

func requireEnvelope(t *testing.T, response *httptest.ResponseRecorder, want string, message string) {
	t.Helper()
	require.Equal(t, "application/json", response.Header().Get("Content-Type"))
	var failure map[string]any
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &failure))
	require.Contains(t, failure["error"], message)
	delete(failure, "error")
	actual, err := json.Marshal(failure)
	require.NoError(t, err)
	require.JSONEq(t, want, string(actual))
}

func TestHTTPPreaggregateDefaultUnvalidated(t *testing.T) {
	db := setupTestDB(t)
	h, err := New(db)
	require.NoError(t, err)

	// exec remains available when validation is not active.
	res := preaggregateRequest(t, h, http.MethodPost, "", map[string]any{
		"type": "exec",
		"sql":  `CREATE TABLE items AS SELECT * FROM (VALUES ('a'), ('b'), ('b')) t(dim)`,
	})
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())

	source := `SELECT dim, count(*) AS n FROM items GROUP BY dim`
	payload := map[string]any{"type": "preagg", "sql": source}
	res = preaggregateRequest(t, h, http.MethodPost, "", payload)
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.Equal(t, "application/json", res.Header().Get("Content-Type"))
	require.Equal(t, "no-store", res.Header().Get("Cache-Control"))

	var raw map[string]any
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &raw))
	require.IsType(t, []any{}, raw["reference"])
	require.Equal(t, float64(2), raw["rows"])
	require.Equal(t, float64(48), raw["bytes"])
	require.NotEmpty(t, raw["createdAt"])

	var table query.PreaggResponse
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &table))
	require.Equal(t, []string{"memory", defaultPreaggregateSchema, table.Reference.Table}, table.Reference.Parts())

	again := preaggregateRequest(t, h, http.MethodPost, "", payload)
	require.JSONEq(t, res.Body.String(), again.Body.String())

	read := map[string]any{"type": "arrow", "sql": "SELECT * FROM " + table.Reference.String() + " ORDER BY dim"}
	res = preaggregateRequest(t, h, http.MethodPost, "", read)
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.Equal(t, []map[string]any{{"dim": "a", "n": float64(1)}, {"dim": "b", "n": float64(2)}}, arrowRows(t, res.Body.Bytes()))

	// Dropping the managed table surfaces 404 table_not_found with the reference array.
	require.NoError(t, db.Exec(t.Context(), "DROP TABLE "+table.Reference.String()))
	res = preaggregateRequest(t, h, http.MethodPost, "", read)
	require.Equal(t, http.StatusNotFound, res.Code, res.Body.String())
	var failure struct {
		Error     string          `json:"error"`
		Code      string          `json:"code"`
		Reference query.Reference `json:"reference"`
	}
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &failure))
	require.Equal(t, "table_not_found", failure.Code)
	require.Equal(t, table.Reference, failure.Reference)

	// Dropping the entire schema (like an in-memory server restart) also returns 404 table_not_found.
	require.NoError(t, db.Exec(t.Context(), "DROP SCHEMA "+defaultPreaggregateSchema+" CASCADE"))
	res = preaggregateRequest(t, h, http.MethodPost, "", read)
	require.Equal(t, http.StatusNotFound, res.Code, res.Body.String())
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &failure))
	require.Equal(t, "table_not_found", failure.Code)
	require.Equal(t, table.Reference, failure.Reference)

	// Rebuilding recovers subsequent reads.
	res = preaggregateRequest(t, h, http.MethodPost, "", payload)
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	res = preaggregateRequest(t, h, http.MethodPost, "", read)
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
}

func TestHTTPPreaggregate(t *testing.T) {
	h, trusted := setupPreaggregateHandler(t)
	source := `SELECT dim, count(*) AS n FROM memory.tenant.source GROUP BY dim`
	payload := map[string]any{"type": "preagg", "sql": source, "catalog": "caller", "schema": "caller", "table": "caller", "application": map[string]any{"id": 42}}
	response := preaggregateRequest(t, h, http.MethodPost, preaggregateScope, payload)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, "application/json", response.Header().Get("Content-Type"))
	require.Equal(t, "no-store", response.Header().Get("Cache-Control"))
	var table query.PreaggResponse
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &table))
	require.Equal(t, "memory", table.Reference.Catalog)
	require.Equal(t, preaggregateScope, table.Reference.Schema)
	require.NotEqual(t, "caller", table.Reference.Table)
	require.False(t, table.CreatedAt.IsZero())
	require.Equal(t, query.Stats{Rows: 2, Bytes: 48}, table.Stats)

	again := preaggregateRequest(t, h, http.MethodPost, preaggregateScope, payload)
	require.JSONEq(t, response.Body.String(), again.Body.String())
	ref := table.Reference.String()
	read := map[string]any{"type": "arrow", "sql": "SELECT * FROM " + ref + " ORDER BY dim"}
	response = preaggregateRequest(t, h, http.MethodPost, preaggregateScope, read)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, []map[string]any{{"dim": "a", "n": float64(1)}, {"dim": "b", "n": float64(2)}}, arrowRows(t, response.Body.Bytes()))

	trusted("DROP TABLE " + ref)
	response = preaggregateRequest(t, h, http.MethodPost, preaggregateScope, read)
	require.Equal(t, http.StatusNotFound, response.Code)
	var failure struct {
		Error     string          `json:"error"`
		Code      string          `json:"code"`
		Reference query.Reference `json:"reference"`
	}
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &failure))
	require.Equal(t, "table_not_found", failure.Code)
	require.Equal(t, table.Reference, failure.Reference)
	require.NotContains(t, response.Body.String(), `"reason"`)
	response = preaggregateRequest(t, h, http.MethodPost, preaggregateScope, payload)
	require.Equal(t, http.StatusOK, response.Code)
	response = preaggregateRequest(t, h, http.MethodPost, preaggregateScope, read)
	require.Equal(t, http.StatusOK, response.Code)
}

func TestHTTPPreaggregateAuthorization(t *testing.T) {
	var revoked bool
	var calls atomic.Int32
	h, _ := setupPreaggregateHandler(t, tenantAuthorizer(&calls, &revoked))
	source := `SELECT * FROM memory.tenant.source`
	payload := map[string]any{"type": "preagg", "sql": source}
	response := preaggregateRequest(t, h, http.MethodPost, preaggregateScope, payload)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	var table query.PreaggResponse
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &table))
	read := map[string]any{"type": "arrow", "sql": "SELECT * FROM " + table.Reference.String()}
	response = preaggregateRequest(t, h, http.MethodPost, preaggregateScope, read)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	// Authorizer runs strictly once per HTTP command.
	require.Equal(t, int32(2), calls.Load())

	response = preaggregateRequest(t, h, http.MethodPost, "other", read)
	require.Equal(t, http.StatusForbidden, response.Code)
	requireEnvelope(t, response, `{"code":"forbidden"}`, "object is not allowed")
	response = preaggregateRequest(t, h, http.MethodPost, preaggregateScope, map[string]any{"type": "preagg", "sql": "SELECT * FROM memory.private.source"})
	require.Equal(t, http.StatusForbidden, response.Code)

	// Revoking source access in ValidationPolicy denies both preagg and reads of already-materialized tables.
	revoked = true
	for _, command := range []map[string]any{payload, read} {
		response = preaggregateRequest(t, h, http.MethodPost, preaggregateScope, command)
		require.Equal(t, http.StatusForbidden, response.Code)
	}
}

func TestHTTPPreaggregateErrors(t *testing.T) {
	h, _ := setupPreaggregateHandler(t, tenantAuthorizer(nil, nil))
	for _, test := range []struct {
		method string
		typ    string
		sql    string
		status int
		code   string
	}{
		{http.MethodGet, "preagg", "SELECT 1", 400, "bad_request"},
		{http.MethodPost, "preagg", "SELECT 1; SELECT 2", 403, "forbidden"},
		{http.MethodPost, "preagg", "SELECT * FROM missing", 400, "bad_request"},
		{http.MethodPost, "preagg", "SELECT * FROM", 400, "bad_request"},
		{http.MethodPost, "exec", "CREATE TABLE injected AS SELECT 1", 400, "unsupported_command"},
		{http.MethodPost, "preagg", "SELECT * FROM memory.private.source", 403, "forbidden"},
		{http.MethodPost, "", "SELECT 1", 400, "bad_request"},
		{http.MethodPost, "preagg", "", 400, "bad_request"},
	} {
		t.Run(test.sql+test.method, func(t *testing.T) {
			response := preaggregateRequest(t, h, test.method, preaggregateScope, map[string]any{"type": test.typ, "sql": test.sql})
			require.Equal(t, test.status, response.Code, response.Body.String())
			var failure map[string]any
			require.NoError(t, json.Unmarshal(response.Body.Bytes(), &failure))
			require.Equal(t, test.code, failure["code"])
			require.NotContains(t, failure, "reason")
			require.NotContains(t, failure, "field")
			require.NotContains(t, failure, "reference")
		})
	}

	response := preaggregateRequest(t, h, http.MethodPost, "", map[string]any{"type": "preagg", "sql": "SELECT 1"})
	require.Equal(t, http.StatusUnauthorized, response.Code)
	requireEnvelope(t, response, `{"code":"unauthenticated"}`, ErrUnauthenticated.Error())
}

func TestHTTPPreaggregateWithCacheControl(t *testing.T) {
	var revoked bool
	authorizer := func(*http.Request, Command[struct{}]) (*query.ValidationPolicy, error) {
		if revoked {
			return nil, ErrPermissionDenied
		}
		return nil, nil
	}
	h, _ := setupPreaggregateHandler(t, WithCacheControl("private, max-age=60"), WithAuthorizer(authorizer))

	// POST preagg is never cached and emits no ETag.
	built := preaggregateRequest(t, h, http.MethodPost, preaggregateScope, map[string]any{
		"type": "preagg",
		"sql":  `SELECT dim, count(*) AS n FROM memory.tenant.source GROUP BY dim`,
	})
	require.Equal(t, http.StatusOK, built.Code, built.Body.String())
	require.Equal(t, "no-store", built.Header().Get("Cache-Control"))
	require.Empty(t, built.Header().Get("ETag"))

	var table query.PreaggResponse
	require.NoError(t, json.Unmarshal(built.Body.Bytes(), &table))
	readSQL := "SELECT * FROM " + table.Reference.String() + " ORDER BY dim"

	// GET arrow honors Cache-Control and ETag revalidation.
	first := preaggregateRequest(t, h, http.MethodGet, preaggregateScope, map[string]any{"type": "arrow", "sql": readSQL})
	require.Equal(t, http.StatusOK, first.Code, first.Body.String())
	require.Equal(t, "private, max-age=60", first.Header().Get("Cache-Control"))
	etag := first.Header().Get("ETag")
	require.NotEmpty(t, etag)

	req := httptest.NewRequest(http.MethodGet, "/?type=arrow&sql="+url.QueryEscape(readSQL), nil)
	req.Header.Set("If-None-Match", etag)
	req = req.WithContext(context.WithValue(req.Context(), preaggregateScopeKey{}, preaggregateScope))
	revalidated := httptest.NewRecorder()
	h.ServeHTTP(revalidated, req)
	require.Equal(t, http.StatusNotModified, revalidated.Code)
	require.Equal(t, etag, revalidated.Header().Get("ETag"))

	// Revoked authorization returns 403 no-store rather than 304.
	revoked = true
	req = httptest.NewRequest(http.MethodGet, "/?type=arrow&sql="+url.QueryEscape(readSQL), nil)
	req.Header.Set("If-None-Match", etag)
	req = req.WithContext(context.WithValue(req.Context(), preaggregateScopeKey{}, preaggregateScope))
	denied := httptest.NewRecorder()
	h.ServeHTTP(denied, req)
	require.Equal(t, http.StatusForbidden, denied.Code)
	require.Equal(t, "no-store", denied.Header().Get("Cache-Control"))
	require.Empty(t, denied.Header().Get("ETag"))
}

func TestHTTPPreaggregateNamespaceAndTableNameFromPayload(t *testing.T) {
	dir := t.TempDir()
	db, trusted := setupValidatedDB(t, "SELECT 1")
	h, err := New(db, WithPreaggregation(PreAggregateOptions[*applicationPayload]{
		Materializer: &query.ParquetMaterializer{Directory: dir},
		Namespace: func(_ context.Context, command Command[*applicationPayload]) (query.Namespace, error) {
			if command.Payload() == nil || command.Payload().ProjectID == 0 {
				return query.Namespace{}, ErrPermissionDenied
			}
			return query.Namespace{Schema: fmt.Sprintf("project_%d", command.Payload().ProjectID)}, nil
		},
		TableName: func(_ context.Context, command Command[*applicationPayload], hash string) (string, error) {
			return fmt.Sprintf("p%d_30d__rankings_%s", command.Payload().ProjectID, hash[:8]), nil
		},
	}))
	require.NoError(t, err)
	response := preaggregateRequest(t, h, http.MethodPost, "", map[string]any{"type": "preagg", "sql": "SELECT 42 AS x", "projectId": 7})
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	var table query.PreaggResponse
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &table))
	require.Equal(t, "project_7", table.Reference.Schema)
	require.True(t, strings.HasPrefix(table.Reference.Table, "p7_30d__rankings_"))
	matches, err := filepath.Glob(filepath.Join(dir, "memory", "project_7", table.Reference.Table+"_*.parquet"))
	require.NoError(t, err)
	require.Len(t, matches, 1)

	read := map[string]any{"type": "arrow", "sql": "SELECT * FROM " + table.Reference.String(), "projectId": 7}
	response = preaggregateRequest(t, h, http.MethodPost, "", read)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, []map[string]any{{"x": float64(42)}}, arrowRows(t, response.Body.Bytes()))

	// Dropping the custom-named view returns 404 table_not_found with the custom reference.
	trusted("DROP VIEW " + table.Reference.String())
	response = preaggregateRequest(t, h, http.MethodPost, "", read)
	require.Equal(t, http.StatusNotFound, response.Code, response.Body.String())
	var failure struct {
		Code      string          `json:"code"`
		Reference query.Reference `json:"reference"`
	}
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &failure))
	require.Equal(t, "table_not_found", failure.Code)
	require.Equal(t, table.Reference, failure.Reference)

	response = preaggregateRequest(t, h, http.MethodPost, "", map[string]any{"type": "preagg", "sql": "SELECT 1", "projectId": "seven"})
	require.Equal(t, http.StatusBadRequest, response.Code)
	requireEnvelope(t, response, `{"code":"bad_request"}`, "decode command payload")
	response = preaggregateRequest(t, h, http.MethodGet, "", map[string]any{"type": "arrow", "sql": "SELECT 1"})
	require.Equal(t, http.StatusForbidden, response.Code, response.Body.String())
}

func TestHTTPPreaggregateDefaultNamespace(t *testing.T) {
	db, _ := setupValidatedDB(t, "SELECT 1")
	h, err := New(db)
	require.NoError(t, err)
	response := preaggregateRequest(t, h, http.MethodPost, "", map[string]any{"type": "preagg", "sql": "SELECT 42 AS x"})
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	var table query.PreaggResponse
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &table))
	require.Equal(t, defaultPreaggregateSchema, table.Reference.Schema)
	response = preaggregateRequest(t, h, http.MethodPost, "", map[string]any{"type": "arrow", "sql": "SELECT * FROM " + table.Reference.String()})
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, []map[string]any{{"x": float64(42)}}, arrowRows(t, response.Body.Bytes()))
}
