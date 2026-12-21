package query

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// TableMaterializer runs CREATE TABLE AS. Bytes are estimated from rows times
// declared column widths, with 16 bytes for variable-width and nested types.
type TableMaterializer struct{}

func (TableMaterializer) Materialize(ctx context.Context, tx *sql.Tx, ref Reference, source string) (Stats, error) {
	var stats Stats
	res, err := tx.ExecContext(ctx, "CREATE TABLE "+ref.String()+" AS "+source)
	if err != nil {
		return stats, err
	}
	if n, err := res.RowsAffected(); err == nil && n >= 0 {
		stats.Rows = n
	} else if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM "+ref.String()).Scan(&stats.Rows); err != nil {
		return stats, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT database_name, schema_name, table_name, data_type, coalesce(numeric_precision, 0)
		FROM system.main.duckdb_columns() WHERE lower(database_name) = lower(?) AND lower(schema_name) = lower(?) AND lower(table_name) = lower(?)`,
		ref.Catalog, ref.Schema, ref.Table)
	if err != nil {
		return stats, err
	}
	defer rows.Close()
	var width int64
	for rows.Next() {
		var catalog, schema, table, dataType string
		var precision int64
		if err := rows.Scan(&catalog, &schema, &table, &dataType, &precision); err != nil {
			return stats, err
		}
		if ref.equal(Reference{catalog, schema, table}) {
			width += columnWidth(dataType, precision)
		}
	}
	err = rows.Err()
	stats.Bytes = stats.Rows * width
	return stats, err
}

// ParquetMaterializer copies the query result to
// <Directory>/<catalog>/<schema>/<table>.parquet and publishes a view over
// read_parquet. Replicas sharing a directory reuse existing files without
// recomputing. Local writes use a temporary file rename for atomicity.
type ParquetMaterializer struct {
	// Directory is a local path or a DuckDB filesystem URL such as s3://bucket/prefix.
	Directory string
}

// pathSegment folds ASCII case like DuckDB identifiers and percent-encodes bytes
// outside [a-z0-9_-], keeping identifiers injective and path/glob-safe.
func pathSegment(component string) string {
	var b strings.Builder
	for i := range len(component) {
		c := component[i]
		if c >= 'A' && c <= 'Z' {
			c += 'a' - 'A'
		}
		if c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '_' || c == '-' {
			b.WriteByte(c)
		} else {
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

func isRemotePath(path string) bool {
	scheme, _, found := strings.Cut(path, "://")
	return found && !strings.ContainsAny(scheme, `/\`)
}

func randomHex() (string, error) {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

func (m *ParquetMaterializer) Materialize(ctx context.Context, tx *sql.Tx, ref Reference, source string) (Stats, error) {
	var stats Stats
	if m.Directory == "" {
		return stats, errors.New("query: parquet materializer requires a directory")
	}
	if strings.ContainsAny(m.Directory, "'\x00") {
		return stats, errors.New("query: invalid parquet directory")
	}
	fileBase := pathSegment(ref.Table)
	if !defaultTablePattern.MatchString(ref.Table) {
		sum := sha256.Sum256([]byte(source))
		fileBase += "_" + hex.EncodeToString(sum[:8])
	}
	path := strings.Join([]string{
		strings.TrimRight(m.Directory, "/"),
		pathSegment(ref.Catalog),
		pathSegment(ref.Schema),
		fileBase + ".parquet",
	}, "/")
	file := quoteLiteral(path)
	remote := isRemotePath(path)

	var exists bool
	if remote {
		if err := tx.QueryRowContext(ctx, "SELECT count(*) > 0 FROM glob("+file+")").Scan(&exists); err != nil {
			return stats, err
		}
	} else {
		_, err := os.Stat(path)
		if err == nil {
			exists = true
		} else if !errors.Is(err, os.ErrNotExist) {
			return stats, err
		}
	}

	if !exists {
		if err := copyToParquet(ctx, tx, source, path, remote); err != nil {
			return stats, err
		}
	}

	if _, err := tx.ExecContext(ctx, "CREATE VIEW "+ref.String()+" AS SELECT * FROM read_parquet("+file+")"); err != nil {
		return stats, err
	}
	err := tx.QueryRowContext(ctx, `SELECT coalesce(sum(num_rows), 0)::BIGINT, coalesce((SELECT sum(total_compressed_size) FROM parquet_metadata(`+file+`)), 0)::BIGINT
		FROM parquet_file_metadata(`+file+`)`).Scan(&stats.Rows, &stats.Bytes)
	return stats, err
}

// copyToParquet stages source behind a temp view so COPY accepts any valid
// SELECT form, including trailing semicolons and comments.
func copyToParquet(ctx context.Context, tx *sql.Tx, source, path string, remote bool) error {
	suffix, err := randomHex()
	if err != nil {
		return err
	}
	stage := `temp.main.` + quoteIdentifier("_mosaic_stage_"+suffix)
	if _, err := tx.ExecContext(ctx, "CREATE TEMP VIEW "+stage+" AS "+source); err != nil {
		return err
	}
	defer func() { _, _ = tx.ExecContext(ctx, "DROP VIEW IF EXISTS "+stage) }()

	if remote {
		_, err := tx.ExecContext(ctx, "COPY (SELECT * FROM "+stage+") TO "+quoteLiteral(path)+" (FORMAT PARQUET)")
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmpPath := filepath.Join(filepath.Dir(path), "."+filepath.Base(path)+"."+suffix+".tmp")
	defer func() {
		if tmpPath != "" {
			_ = os.Remove(tmpPath)
		}
	}()
	if _, err := tx.ExecContext(ctx, "COPY (SELECT * FROM "+stage+") TO "+quoteLiteral(tmpPath)+" (FORMAT PARQUET)"); err != nil {
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		return err
	}
	tmpPath = ""
	return nil
}

func columnWidth(dataType string, precision int64) int64 {
	switch dataType {
	case "BOOLEAN", "TINYINT", "UTINYINT":
		return 1
	case "SMALLINT", "USMALLINT":
		return 2
	case "INTEGER", "UINTEGER", "FLOAT", "DATE":
		return 4
	case "BIGINT", "UBIGINT", "DOUBLE", "TIMESTAMP", "TIMESTAMP WITH TIME ZONE", "TIME", "INTERVAL":
		return 8
	case "HUGEINT", "UHUGEINT", "UUID":
		return 16
	}
	if strings.HasPrefix(dataType, "DECIMAL(") {
		if precision > 18 {
			return 16
		}
		return 8
	}
	return 16
}
