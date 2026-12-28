/**
 * DuckDB keywords that affect how a name must be written, for DuckDB
 * v2.0.1. Derived from the keyword lists of DuckDB's grammar
 * (extension/autocomplete/grammar/keywords in the DuckDB source).
 */

const words = (...lines: string[]) => new Set(lines.join(' ').split(' '));

/**
 * Reserved keywords. One of these is a name only in double quotes.
 */
export const RESERVED_KEYWORDS = words(
  'all analyse analyze and any array as asc asymmetric both case cast',
  'check collate column constraint create default deferrable desc',
  'describe distinct do else end except false fetch for foreign from',
  'group having in initially intersect into lambda lateral leading limit',
  'not null offset on only or order pivot pivot_longer pivot_wider',
  'placing primary qualify references returning select show some',
  'summarize symmetric table then to trailing true union unique unpivot',
  'using variadic when where window with'
);

/**
 * Keywords that can name a type or a function but not a column: the
 * type_name keywords of the grammar. With the reserved keywords, these
 * must be quoted to name a collation.
 */
export const TYPE_NAME_KEYWORDS = words(
  'anti asof at authorization binary by collation columns concurrently',
  'cross freeze full glob ilike inner is isnull join left like natural',
  'notnull outer overlaps positional right semi similar tablesample',
  'try_cast unpack verbose'
);

/**
 * Keywords that do not name a type when written unquoted, as in
 * x::name: the reserved keywords, and those that are other syntax, such
 * as COALESCE and EXTRACT. A type with one of these names is written with
 * the name in double quotes.
 */
export const NON_TYPE_KEYWORDS = words(
  'all analyse analyze and any array as asc asymmetric between both case',
  'cast check coalesce collate column constraint create default',
  'deferrable desc describe distinct do else end except exists extract',
  'false fetch for foreign from generated group grouping grouping_id',
  'having in initially inout intersect into lambda lateral leading limit',
  'national none not null nullif offset on only or order out overlay',
  'pivot pivot_longer pivot_wider placing position precision primary',
  'qualify references returning select setof show some substring',
  'summarize symmetric table then to trailing treat trim true tuple union',
  'unique unpivot using values variadic when where window with',
  'xmlattributes xmlconcat xmlelement xmlexists xmlforest xmlnamespaces',
  'xmlparse xmlpi xmlroot xmlserialize xmltable'
);

/**
 * Keywords that do not call a function of that name when written as
 * name(a, b): the reserved keywords, and those that begin other syntax,
 * such as POSITION(x IN y), DECIMAL(10, 2) and COLUMNS(x). A function
 * with one of these names is called with the name in double quotes.
 * COALESCE(a, b), GROUPING(a), GROUPING_ID(a) and UNPACK(a) are not
 * listed: each is an operator that stands for the function of that name.
 */
export const UNCALLABLE_KEYWORDS = words(
  'all analyse analyze and anti any array as asc asymmetric between',
  'bigint bit boolean both by case cast char character check collate',
  'column columns constraint create dec decimal default deferrable desc',
  'describe distinct do else end except exists extract false fetch float',
  'for foreign from group having in initially inout',
  'int integer intersect interval into lambda lateral leading limit',
  'national nchar none not null numeric offset on only or order out pivot',
  'pivot_longer pivot_wider placing position precision primary qualify',
  'real references returning select semi setof show smallint some',
  'summarize symmetric table then time timestamp to trailing treat true',
  'try_cast union unique unpivot using values varchar variadic when where',
  'window with xmlattributes xmlconcat xmlelement xmlexists xmlforest',
  'xmlnamespaces xmlparse xmlpi xmlroot xmlserialize xmltable'
);

/**
 * Keywords that call a function of that name only for some numbers of
 * arguments, as they are otherwise special syntax: SUBSTRING(s FROM 2),
 * TRIM(BOTH FROM s). COALESCE(a, b) is an operator that is the function.
 * The value is the least and greatest number of arguments for which the
 * unquoted name is a plain function call.
 */
export const CALLABLE_ARGUMENT_COUNTS = new Map<string, [number, number]>([
  ['coalesce', [1, Infinity]],
  ['nullif', [2, 2]],
  ['overlay', [1, Infinity]],
  ['substring', [1, Infinity]],
  ['trim', [1, Infinity]]
]);
