# SQL Expressions

SQL expression builders. All SQL expressions are represented in the form of an abstract syntax tree (AST). Helper methods and functions build out this tree.

## all

`all()`

Create an AST node for the SQL `ALL` keyword, for use in `GROUP BY ALL` and `ORDER BY ALL` clauses.
Grouping by `ALL` groups by all non-aggregate columns in the `SELECT` clause; ordering by `ALL` sorts by all columns from left to right.
The node can be passed to `asc` or `desc` to set the sort direction.

``` js
Query.from("t").select("a", "b", { n: count() }).groupby(all()).orderby(all())
```

## cast

`cast(expression, type)`

Create an AST node that casts the input _expression_ to the given _type_ string, such as `"INTEGER"` or `"VARCHAR"`.
String-valued _expression_ arguments are interpreted as column references.
Maps to `(expression)::type`. If the cast fails, the query raises an error; use [`tryCast`](#trycast) to return `NULL` instead.

The `int32(expression)`, `float32(expression)`, and `float64(expression)` functions are shorthands for casts to `INTEGER`, `FLOAT`, and `DOUBLE`, respectively.

The _type_ may instead be a type AST node, created by [`dataType`](#datatype), [`arrayType`](#arraytype), or [`structType`](#structtype).
A type string is written to the query as-is, whereas a type node can be analyzed and has its names quoted as needed.

## dataType

`dataType(name, ...args)`

Create a type AST node for use with [`cast`](#cast) and [`tryCast`](#trycast).
The _name_ is a type name such as `"INTEGER"`, or an array of names for a qualified type such as `["my_schema", "my_type"]`. Names are quoted upon string coercion if needed.
Any _args_ are the arguments of the type: non-node values are interpreted as literals, as in `dataType("DECIMAL", 10, 2)` or `dataType("ENUM", "a", "b")`, and type nodes are accepted for types that take types, as in `dataType("MAP", dataType("VARCHAR"), dataType("INTEGER"))`.

Multi-word names of built-in types, such as `"TIMESTAMP WITH TIME ZONE"` or `"DOUBLE PRECISION"`, are written without quotes.

## arrayType

`arrayType(element, size)`

Create a type AST node for a list type such as `INTEGER[]` or, given a _size_, a fixed-size array type such as `INTEGER[3]`.
The _element_ is a type node or a type name string. Unlike the type string of [`cast`](#cast), a string here must be a name only: `arrayType("INTEGER")` is valid, whereas `arrayType("DECIMAL(10, 2)")` is an error. Use `arrayType(dataType("DECIMAL", 10, 2))` instead.

## structType

`structType(fields)`

Create a type AST node for a struct type from an object of field names and types, as in `structType({ a: "INTEGER", b: arrayType("VARCHAR") })`.
Each field type is a type node or a type name string. As with [`arrayType`](#arraytype), a string must be a name only.

## column

`column(name)`

Create an expression AST node that references a column by _name_.
Upon string coercion, the column name will be properly quoted.

## columns

`columns(selector, unpack = false)`

Create an AST node for a DuckDB `COLUMNS` expression, which expands to multiple columns.
The _selector_ may be a regular expression string matched against column names, an array of column names, a [`lambda`](#lambda) over column names, or a [`star`](#star) expression.
If _unpack_ is true, creates an unpacked `*COLUMNS` expression that expands to multiple function arguments.

``` js
Query.from("t").select(columns("^price_"))                  // COLUMNS('^price_')
Query.from("t").select({ m: max(columns(["a", "b"])) })     // max(COLUMNS(['a', 'b'])) AS "m"
greatest(columns(lambda("c", c => prefix(c, "x")), true))  // greatest(*COLUMNS(lambda "c": starts_with("c", 'x')))
```

When collecting columns with `collectColumns`, an array selector contributes the listed columns, while regular expression and lambda selectors contribute a `*` column reference.

## cte

`cte(name, query, materialized)`

Create an AST node for a Common Table Expression (CTE) to be used within a SQL `WITH` clause.
The resulting node can be passed as an argument to the `Query.with()` method.
The string-valued _name_ and Query-valued _query_ arguments are required.
The optional boolean-valued _materialized_ argument indicates if the CTE should be materialized during query execution; if unspecified, it is left to the backing database to decide.

## recursive_cte

`recursive_cte(name, query, options)`

Create an AST node for a recursive Common Table Expression (CTE), whose _query_ may refer to the CTE by _name_.
The _query_ should be a `UNION` or `UNION ALL` set operation of an initial query and a recursive query.
A query that includes a recursive CTE is written with `WITH RECURSIVE`.
The keyword applies to the full list of CTEs: DuckDB treats every CTE in the list whose query is a `UNION` as recursive.

The supported _options_ are:

- _materialized_: The materialization flag, as for `cte`.
- _columnNames_: An array of column names for the CTE query.
- _usingKey_: An array of entries for a `USING KEY` clause. The entries are key columns, optionally followed by aggregate expressions that combine the rows that share a key. Without aggregates, a row from a later iteration replaces the row with the same key. An object entry gives names to its values: `{ v: max("v") }` is written `max("v") AS "v"`. Not supported for ClickHouse.

```js
const count = recursive_cte('count', Query.unionAll(
  Query.select({ n: 1 }),
  Query.select({ n: add('n', 1) }).from('count').where(lt('n', 5))
));
// WITH RECURSIVE "count" AS (...) SELECT max("n") FROM "count"
Query.with(count).select(max('n')).from('count');
```

## groupingSets

`groupingSets(...sets)`

Create an AST node for a `GROUPING SETS` entry of a `GROUP BY` clause, to pass to `groupby`.
The query is grouped once for each set and the results are combined. A grouping expression that is not in a row's set is `NULL` in that row.
Each of the _sets_ is an array of grouping expressions or a single expression. Strings are column names. An empty array groups all rows together.

```js
// GROUP BY GROUPING SETS (("region", "year"), ("region"), ())
Query.from('sales')
  .select('region', 'year', { total: sum('amount') })
  .groupby(groupingSets(['region', 'year'], 'region', []));
```

The pre-aggregation of `mosaic-core` does not apply to a query with grouping sets.

## rollup

`rollup(...expressions)`

Create the grouping sets for a `ROLLUP` of the grouping _expressions_: one set for each prefix of the list, from all of the expressions down to none.
`rollup('a', 'b')` is the same as `groupingSets(['a', 'b'], ['a'], [])`.

## cube

`cube(...expressions)`

Create the grouping sets for a `CUBE` of the grouping _expressions_: one set for each subset of the list.
`cube('a', 'b')` is the same as `groupingSets(['a', 'b'], ['a'], ['b'], [])`.
At most 12 expressions are accepted, as the number of sets doubles with each one.

## lambda

`lambda(params, body)`

Create an AST node for a lambda function, rendered as `lambda x, y: body` (requires DuckDB 1.3 or later).
The _params_ argument is a parameter name string or an array of names.
The _body_ argument is a callback that receives a parameter reference for each name and returns the body expression.
Parameter references are distinct from column references: `collectColumns` and other column analyses ignore them, while column references in the body are still collected.
Lambdas can be included among the arguments of a `FunctionNode`:

``` js
// list_transform("names", lambda "x": upper("x"))
new FunctionNode("list_transform", [column("names"), lambda("x", x => upper(x))])
```

The _body_ may instead be an expression that references parameters using `LambdaVarNode` instances, which is useful when translating from another AST.

## literal

`literal(value)`

Create an expression AST node that references a literal _value_.
Upon string coercion, an appropriate SQL value will be produced.
For example, string literals will be properly quoted and JavaScript `Date` objects that match an exact UTC date will be converted to the SQL Date definitions.
The supported primitive types are: boolean, null, number, bigint, string, regexp, and Date (maps to SQL Date or Timestamp depending on the value).
A `Decimal` value is also supported, see [`decimal`](#decimal).
Arrays and plain objects are serialized recursively as DuckDB list (`[1, 2]`) and struct (`{'x': 1}`) values; as in DuckDB, the elements of a list must share a common type.

## decimal

`decimal(text)`

Create a literal AST node for an exact decimal number, given by its digits as a string: `decimal("1.50")`.
Unlike a JavaScript number, the literal keeps every digit as written, including trailing zeros (which determine the scale of the SQL `DECIMAL` type) and digits beyond the precision of a double.
The _text_ must consist of an optional sign, digits, and at most one decimal point; anything else is an error.
The node is a standard literal whose value is a `Decimal` instance; `literal(new Decimal("1.50"))` is equivalent.

## namedArg

`namedArg(name, expression)`

Create an AST node for a named function argument, rendered as `name := expression`.
String-valued _expression_ arguments are interpreted as column references; use [`literal`](#literal) for string values.
Named arguments can be included among the arguments of a `FunctionNode`, for example to create struct values:

``` js
new FunctionNode("struct_pack", [namedArg("x", 1), namedArg("y", column("foo"))])
```

## nullif

`nullif(a, b)`

Create an AST node for a `NULLIF` function call, which returns `NULL` if _a_ and _b_ are equal and returns _a_ otherwise.
String-valued arguments are interpreted as column references.
A common use is to avoid division by zero:

``` js
div("total", nullif("count", 0))
```

## placeholder

`placeholder(param)`

Create an AST node for a prepared statement parameter, whose value is given when the query is run.
A number is the 1-based position of a numbered parameter, rendered as `$1`.
A string is the name of a named parameter, rendered as `$"name"`.
A query may use numbered or named parameters, but not both.
Not supported for ClickHouse.

``` js
// SELECT * FROM "t" WHERE ("x" = $1) LIMIT $2
Query.from("t").select("*").where(eq("x", placeholder(1))).limit(placeholder(2))
```

A placeholder differs from a Mosaic `Param`: the value of a `Param` is written into the query text as a literal, while a placeholder stays in the text and the database fills it in.

## positionalRef

`positionalRef(index)`

Create an AST node for a positional column reference by 1-based _index_, rendered as `#index`.
Within an `ORDER BY` clause, a positional reference refers to a column of the `SELECT` clause; elsewhere it refers to a column of the `FROM` clause relation.

``` js
// SELECT #2 AS "x" FROM "t" ORDER BY #1
Query.from("t").select({ x: positionalRef(2) }).orderby(positionalRef(1))
```

As the referenced column is not named, `collectColumns` reports a positional reference as referencing all columns (`*`).

## sql

``sql`...` ``

A template tag for arbitrary SQL expressions that do not require deep analysis.
Creates an expression AST node with only a partially structured form consisting of unstructured text and interpolated values.
Interpolated values may be strings, other SQL expressions (such as [`column` references](#column) or [operators](./operators)), or [`Param`](../core/param) values.

The snippet below creates a dynamic expression that adds a Param value to a column.
Contained column references can be extracted using the `collectColumns` method.
Contained Param values can be extracted using the `collectParams` method.
Use `isWindowExpression` to test if an expression contains a window function, including one written as SQL text.

``` js
const param = Param.value(5);
sql`${column("foo")} + ${param}`
```

SQL expressions may be nested, in which case all nested column dependencies and parameter updates are still extractable via the collection visitors.

## star

`star(table, options)`

Create an AST node for a star (`*`) expression that selects all columns, with optional `EXCLUDE`, `REPLACE`, and `RENAME` modifiers.
If a _table_ is provided, the star is qualified, as in `table.*`.
The _options_ object supports the following properties:

- _exclude_: An array of columns to exclude, as column name strings or [`column`](#column) references.
- _replace_: An object mapping column names to replacement expressions.
- _rename_: An object mapping current column names to new names, or an array of `[column, name]` pairs, where _column_ is a column name string or [`column`](#column) reference.

Use `column` references with a _table_ argument to exclude or rename table-qualified columns, for example to disambiguate columns that share a name across joined tables:

``` js
// SELECT * EXCLUDE ("b"."id") RENAME ("b"."value" AS "value_b") FROM ...
star(null, {
  exclude: [column("id", "b")],
  rename: [[column("value", "b"), "value_b"]]
})
```

``` js
// SELECT * EXCLUDE ("id") REPLACE (("price" * 2) AS "price") RENAME ("qty" AS "quantity") FROM "t"
Query.from("t").select(star(null, {
  exclude: ["id"],
  replace: { price: mul("price", 2) },
  rename: { qty: "quantity" }
}))
```

A star is a column reference with the column name `*`, so `collectColumns` reports it as referencing all columns, along with any columns referenced by replacement expressions.

## tableRef

`tableRef(...ids)`

Create an AST node that references a table or view by name.
Multiple identifiers form a schema-qualified name, as in `tableRef("schema", "table")`; an array of identifiers is also accepted.
Upon string coercion, each identifier will be properly quoted.

## unpack

`unpack(expr)`

Create an AST node for a DuckDB `UNPACK` expression, which spreads the entries of _expr_ into the function arguments or list that contains it.
DuckDB requires _expr_ to contain a [`columns`](#columns) or star expression.
To unpack a `COLUMNS` expression alone, the _unpack_ flag of `columns` writes the shorter `*COLUMNS(...)`.
Not supported for ClickHouse.

``` js
list([unpack(add(columns("^n"), 1)), 0])   // [UNPACK((COLUMNS('^n') + 1)), 0]
greatest(unpack(cast(columns(star()), "DOUBLE")))  // greatest(UNPACK((COLUMNS(*))::DOUBLE))
```

## tryCast

`tryCast(expression, type)`

Like [`cast`](#cast), but returns `NULL` if the cast fails rather than raising an error.
Maps to `TRY_CAST(expression AS type)`.
