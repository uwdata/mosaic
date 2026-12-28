# Code Generators

Mosaic SQL abstract syntax trees can be rendered for different SQL dialects using a code generator.
The package provides generators for DuckDB and [partial](#clickhouse-limitations) ClickHouse support.

## Built-in Generators

The following classes are exported from `@uwdata/mosaic-sql`:

- `SQLCodeGenerator`: Abstract base class for SQL code generators.
- `DuckDBCodeGenerator`: DuckDB code generator class.
- `ClickHouseCodeGenerator`: ClickHouse code generator class.

DuckDB is the default. Pass a generator to a node's `toString` method to render another dialect:

``` js
import { Query, clickHouseCodeGenerator } from "@uwdata/mosaic-sql";

const query = Query.select("value").from("table");
query.toString(clickHouseCodeGenerator);
```

To use a generator for queries issued by a coordinator, provide the `sqlCodegen` option:

``` js
import { Coordinator } from "@uwdata/mosaic-core";
import { clickHouseCodeGenerator } from "@uwdata/mosaic-sql";

const coordinator = new Coordinator(connector, {
  sqlCodegen: clickHouseCodeGenerator
});
```

## Names

AST nodes hold the names of functions, collations, and types as-is, without quotes. The DuckDB generator writes a name in double quotes when DuckDB can not read it otherwise: a name that is not a plain identifier, such as the operator function `"+"`, or a keyword that is not valid in that position, such as the function `"position"`. A function name is a single name: a dot in it is part of the name, so `main.my_macro` is written `"main.my_macro"`. To call a function by a qualified name, give function, aggregate, and window function nodes the catalog and schema as a separate _qualifier_ array, as in `new FunctionNode("my_macro", args, ["main"])`, which is written `main.my_macro`. Dots in a collation name do separate the parts of a qualified name, and each part is quoted on its own. The ClickHouse generator throws an error for a qualifier. Type strings passed to `cast` are written to the query unchanged.

A custom generator that extends `SQLCodeGenerator` must implement `visitField`, `visitType`, `visitTypeField`, and `visitArrayType` to support field access and type nodes, and `visitGroupingSets` to support grouping sets.

## ClickHouse Limitations

Queries use DuckDB function names. The ClickHouse generator rewrites the functions and types it knows and passes all others through unchanged.

Not supported:

- `PIVOT`, `USING SAMPLE`, `VALUES`, positional joins, lambdas, placeholders, `UNPACK`, and `USING KEY` in a recursive CTE. The generator throws an error for these and for other constructs it can not express.
- The `first` and `last` aggregates. Use `arg_min` and `arg_max`.
- Raw SQL strings, data loading helpers such as `loadParquet`, and spatial functions. These are not rewritten.
- Fixed-size array types, as in `arrayType("Int32", 3)`. The generator throws an error.
- Pre-aggregation ([#1452](https://github.com/uwdata/mosaic/issues/1452)).

Type nodes, field access, and exact literals differ from DuckDB as follows:

- The names of type nodes are written as given and are not quoted, so use ClickHouse type names: `dataType("Float64")`, not `dataType("DOUBLE")`. `arrayType` maps to `Array(T)` and `structType` maps to `Tuple(a T, ...)`.
- `field` maps to `tupleElement(expression, 'name')`, which reads elements of named tuples only.
- A `decimal` literal maps to a cast of its digits, as in `CAST('1.50' AS Decimal(3, 2))`, since ClickHouse reads a number with a decimal point as a `Float64`. A decimal of more than 76 digits is an error.
- A bigint literal that does not fit in 64 bits maps to `toInt128`, `toInt256`, or `toUInt256`. A larger value is an error.
