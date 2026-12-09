package query

import (
	"context"
	"database/sql"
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
