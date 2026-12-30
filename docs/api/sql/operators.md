# Operators

SQL comparison operator expressions.
A query provided as an operand is included as a scalar subquery.

## and

`and(...clauses)`

Returns an expression for the logical `AND` of the provided _clauses_.
The _clauses_ array will be flattened and any `null` entries will be ignored.

## or

`or(...clauses)`

Returns an expression for the logical `OR` of the provided _clauses_.
The _clauses_ array will be flattened and any `null` entries will be ignored.

## not

`not(expression)`

Returns an expression for the logical `NOT` of the provided _expression_.

## eq

`eq(a, b)`

Returns an expression testing if expression _a_ is equal to expression _b_.
In SQL semantics, two `NULL` values are not considered equal.
Use `isNotDistinct` to compare values with `NULL` equality.

## neq

`neq(a, b)`

Returns an expression testing if expression _a_ is not equal to expression _b_.
In SQL semantics, two `NULL` values are not considered equal.
Use `isDistinct` to compare values with `NULL` equality.

## lt

`lt(a, b)`

Returns an expression testing if expression _a_ is less than expression _b_.

## gt

`gt(a, b)`

Returns an expression testing if expression _a_ is greater than expression _b_.

## lte

`lte(a, b)`

Returns an expression testing if expression _a_ is less than or equal to expression _b_.

## gte

`gte(a, b)`

Returns an expression testing if expression _a_ is greater than or equal to expression _b_.

## isNull

`isNull(expression)`

Returns an expression testing if the input _expression_ is a `NULL` value.

## isNotNull

`isNotNull(expression)`

Returns an expression testing if the input _expression_ is not a `NULL` value.

## isDistinct

`isDistinct(a, b)`

Returns an expression testing if expression _a_ is distinct from expression _b_.
Unlike normal SQL equality checks, here `NULL` values are not considered distinct.

## isNotDistinct

Returns an expression testing if expression _a_ is not distinct from expression _b_.
Unlike normal SQL equality checks, here `NULL` values are not considered distinct.

## isBetween

`isBetween(expression, [lo, hi])`

Returns an expression testing if the input _expression_ lies between the values _lo_ and _hi_, provided as a two-element array.
Equivalent to `lo <= expression AND expression <= hi`.

## isNotBetween

`isNotBetween(expression, [lo, hi])`

Returns an expression testing if the input _expression_ does not lie between the values _lo_ and _hi_, provided as a two-element array.
Equivalent to `NOT(lo <= expression AND expression <= hi)`.

## isIn

`isIn(expression, values)`

Returns an expression testing if the input _expression_ matches any of the entries in the _values_ array. Maps to `expression IN (...values)`.
The _expression_ and _values_ may be tuples to test multiple columns at once, as in `isIn(tuple([column('a'), column('b')]), [tuple([1, 2]), tuple([3, 4])])`, which maps to `(a, b) IN ((1, 2), (3, 4))`.
If _values_ contains a single query, it is used as the subquery to test against, as in `expression IN (SELECT ...)`.

## isInDistinct

`isInDistinct(expression, values)`

Returns a null-safe expression testing if the input _expression_ matches any of the entries in the _values_ array.
Unlike `isIn`, a `NULL` literal in _values_ matches `NULL` values of _expression_, via an added `expression IS NULL` check.

The _expression_ may also be a tuple, in which case each entry in _values_ must be a tuple of the same length.
Value tuples without `NULL` literals are tested with a single tuple `IN` operator, while tuples with `NULL` literals are tested with explicit per-column checks.
For example, `isInDistinct(tuple([column('a'), column('b')]), [tuple([1, 2]), tuple([null, 4])])` maps to `((a, b) IN ((1, 2))) OR (a IS NULL AND b = 4)`.

## compareAny

`compareAny(expression, op, subquery)`

Returns an expression testing if the comparison _op_ holds between the input _expression_ and any row of the single-column _subquery_.
The _op_ argument is one of `"="`, `"<>"`, `"!="`, `"<"`, `">"`, `"<="`, or `">="`.
Maps to `expression op ANY (subquery)`.

## compareAll

`compareAll(expression, op, subquery)`

Returns an expression testing if the comparison _op_ holds between the input _expression_ and every row of the single-column _subquery_.
The _op_ argument is one of `"="`, `"<>"`, `"!="`, `"<"`, `">"`, `"<="`, or `">="`.
Maps to `expression op ALL (subquery)`.

## listContains

`listContains(expression, value)`

Returns an expression testing if the input _value_ exists in the _expression_ list. Maps to `list_contains(expression, value)`.

## listHasAny

`listHasAny(expression, values)`

Returns an expression testing if any of the input _values_ exist in the _expression_ list. Maps to `list_has_any(expression, values)`.

## listHasAll

`listHasAll(expression, values)`

Returns an expression testing if all the input _values_ exist in the _expression_ list. Maps to `list_has_all(expression, values)`.

## subscript

`subscript(expression, index)`

Returns an expression that indexes into the _expression_ list, string, struct, or map. Maps to `expression[index]`.
String-valued _index_ arguments are interpreted as literals, for example to access struct fields; use `column` to index by a column value.

## field

`field(expression, name)`

Returns an expression that reads the field _name_ of the _expression_: a field of a struct, a key of a map or JSON value, or a member of a union. Maps to `(expression).name`, with the _name_ quoted.
Nested calls print as a path, as in `(expression).a.b`.

## slice

`slice(expression, start, end, step)`

Returns an expression that slices the _expression_ list or string. Maps to `expression[start:end:step]`.
The _start_ and _end_ indices are inclusive and 1-based. If _start_ or _end_ is `null` or `undefined`, the slice extends to the beginning or end of the input.
The _step_ argument is optional.

## unnest

`unnest(expression)`

Returns an expression that unnests the _expression_ list or struct. Maps to `UNNEST(expression)`.
