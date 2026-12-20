import { AggregateNode, BinaryOpNode, ColumnsNode, FragmentNode, LiteralNode, PositionalRefNode, ScalarSubqueryNode, VerbatimNode, WindowNode, isAggregateExpression, isColumnRef, isQuery, isSelectQuery, isTableRef, walk, type ExprNode, type Query, type SelectQuery, type SQLNode } from '@uwdata/mosaic-sql';
import { isWildcard, nameEquals, queryScope, resolveRelation } from './lineage.js';

type ColumnKind = 'key' | 'count' | 'sum' | 'min' | 'max' | 'opaque';

/**
 * Test if a query performs aggregation.
 * @param query Select query to test.
 * @returns True if query performs aggregation.
 */
export function isAggregateQuery(query: SelectQuery): boolean {
  return query._groupby.length > 0
    || query._select.some(node => isAggregateExpression(node));
}

/**
 * Find an aggregate subquery whose groups may be subdivided without
 * changing the results of an outer aggregate query. The outer query must
 * read the subquery as its only relation and combine each subquery
 * aggregate with a matching re-aggregation: sum over count or sum, min
 * over min, and max over max. Other uses of the subquery's aggregates,
 * and outer aggregates that count or sum the subquery's rows, depend on
 * the subquery's groups.
 * @param query The outer query.
 * @returns The subquery, or undefined if there is no such subquery.
 */
export function reaggregableSubquery(query: Query): SelectQuery | undefined {
  return reaggregation(query)?.subquery;
}

/**
 * Find the sums of an outer aggregate query that are zero, not null, when
 * no rows reach its aggregate subquery. A subquery without GROUP BY emits
 * one row with zero-valued counts even for empty input, but emits no rows
 * once it is grouped by pushed down columns.
 * @param query The outer query.
 * @returns The sum aggregates over counts of a subquery without GROUP BY.
 */
export function zeroSums(query: Query): Set<AggregateNode> {
  return reaggregation(query)?.zeroSums ?? new Set();
}

interface Reaggregation {
  subquery: SelectQuery;
  zeroSums: Set<AggregateNode>;
}

function reaggregation(query: Query): Reaggregation | undefined {
  if (!isSelectQuery(query) || query._from.length !== 1 || query._sample) return;
  if (!isAggregateQuery(query)) return;
  const rel = resolveRelation(query._from[0], queryScope(query));
  if (!rel || isTableRef(rel) || !isSelectQuery(rel.query)) return;
  const sub = rel.query;
  const kinds = subqueryColumns(sub);
  if (!kinds) return;

  // a subquery without GROUP BY emits one row even for empty input, which
  // grouping removes: only sums of counts can then restore the results,
  // and only if the outer query neither groups nor filters that row
  const single = !sub._groupby.length;
  if (single && (query._groupby.length || query._where.length
    || query._select.some(c => !isAggregateExpression(c.expr)))) return;
  const zeroSums = new Set<AggregateNode>();

  const aliases = query._select.map(c => c.alias);
  const kind = (name: string): ColumnKind | undefined =>
    kinds.find(([alias]) => nameEquals(alias, name))?.[1];

  let ok = true;
  const visit = (node: SQLNode, parent?: SQLNode): number | void => {
    if (!ok) return -1;
    if (unanalyzable(node)) return (ok = false, -1);
    if (node instanceof AggregateNode && !(parent instanceof WindowNode)) {
      const merged = mergedKind(node, kind);
      ok = !!merged && !(single && merged === 'key');
      if (single && merged === 'count') zeroSums.add(node);
      return 1;
    }
    if (isColumnRef(node)) {
      const k = kind(node.column);
      ok = k ? k === 'key' : aliases.some(a => nameEquals(a, node.column));
    }
  };
  [query._select, query._distinctOn, query._where, query._groupby,
    query._having, query._qualify, query._orderby, query._window].forEach(list => {
    list.forEach(node => walk(node, visit));
  });
  return ok ? { subquery: sub, zeroSums } : undefined;
}

function subqueryColumns(q: SelectQuery): [string, ColumnKind][] | undefined {
  if (!isAggregateQuery(q) || q._having.length || q._qualify.length
    || q._window.length || q._distinct || q._distinctOn.length || q._limit || q._offset
    || q._select.some(isWildcard)
    || q._select.some(c => hasWindow(c.expr))) return;
  return q._select.map(({ alias, expr }) => [alias, columnKind(expr)]);
}

function columnKind(expr: ExprNode): ColumnKind {
  if (expr instanceof AggregateNode && !expr.isDistinct) {
    switch (expr.name.toLowerCase()) {
      case 'count': return 'count';
      case 'sum': return 'sum';
      case 'min': return 'min';
      case 'max': return 'max';
    }
  }
  return isAggregateExpression(expr) ? 'opaque' : 'key';
}

function mergedKind(node: AggregateNode, kind: (name: string) => ColumnKind | undefined): ColumnKind | undefined {
  if (node.filter || node.args.length !== 1) return;
  const name = node.name.toLowerCase();
  const [arg] = node.args;
  if (name === 'sum') return node.isDistinct ? undefined : sumOperand(arg, kind);
  if (name !== 'min' && name !== 'max') return;
  const dir = extremum(arg, kind);
  return dir === 0 ? 'key' : dir === (name === 'max' ? 1 : -1) ? name : undefined;
}

/**
 * Classify an expression by the extremum that survives subdividing the
 * subquery's groups. Returns 1 if the expression rises with a single max
 * column or falls with a single min column, so that its maximum is
 * unchanged, -1 for the reverse, and 0 if it reads group keys only.
 * Group keys may offset an aggregate column, but only number literals may
 * scale one, as the sign of a key is unknown. Expressions that combine
 * aggregate columns or pass one to a function are undefined.
 */
function extremum(node: ExprNode, kind: (name: string) => ColumnKind | undefined): number | undefined {
  if (isColumnRef(node)) {
    const k = kind(node.column);
    return k === 'max' ? 1 : k === 'min' ? -1 : k === 'key' ? 0 : undefined;
  }
  if (!(node instanceof BinaryOpNode)) return readsKeysOnly(node, kind) ? 0 : undefined;
  const { op, left, right } = node;
  const l = extremum(left, kind);
  const r = extremum(right, kind);
  if (l === undefined || r === undefined) return;
  if (l === 0 && r === 0) return 0;
  if (op === '+') return l === 0 ? r : r === 0 ? l : undefined;
  if (op === '-') return l === 0 ? -r : r === 0 ? l : undefined;
  if (op === '*') {
    return isNumber(right) ? l * Math.sign(right.value)
      : isNumber(left) ? r * Math.sign(left.value)
      : undefined;
  }
  if (op === '/' && isNumber(right)) return l * Math.sign(right.value);
}

function readsKeysOnly(node: ExprNode, kind: (name: string) => ColumnKind | undefined): boolean {
  let ok = true;
  walk(node, n => {
    if (unanalyzable(n) || n instanceof AggregateNode || n instanceof WindowNode
      || (isColumnRef(n) && kind(n.column) !== 'key')) {
      return (ok = false, -1);
    }
  });
  return ok;
}

function sumOperand(node: ExprNode, kind: (name: string) => ColumnKind | undefined): ColumnKind | undefined {
  if (isColumnRef(node)) {
    const k = kind(node.column);
    return k === 'count' || k === 'sum' ? k : undefined;
  }
  if (!(node instanceof BinaryOpNode)) return;
  const { op, left, right } = node;
  if (op === '*') {
    return isNumber(left) ? sumOperand(right, kind)
      : isNumber(right) ? sumOperand(left, kind)
      : undefined;
  }
  if (op === '/' && isNumber(right)) return sumOperand(left, kind);
}

function isNumber(node: ExprNode): node is LiteralNode & { value: number } {
  return node instanceof LiteralNode && typeof node.value === 'number';
}

function unanalyzable(node: SQLNode): boolean {
  return node instanceof VerbatimNode || node instanceof FragmentNode
    || node instanceof ScalarSubqueryNode || node instanceof ColumnsNode
    || node instanceof PositionalRefNode || isQuery(node);
}

function hasWindow(expr: ExprNode): boolean {
  let found = false;
  walk(expr, node => {
    if (node instanceof WindowNode) return (found = true, -1);
  });
  return found;
}
