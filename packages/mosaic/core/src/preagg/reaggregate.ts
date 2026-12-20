import { AggregateNode, BinaryOpNode, ColumnsNode, FragmentNode, LiteralNode, PositionalRefNode, ScalarSubqueryNode, VerbatimNode, WindowNode, isAggregateExpression, isColumnRef, isQuery, isSelectQuery, isTableRef, walk, type ExprNode, type Query, type SelectQuery, type SQLNode } from '@uwdata/mosaic-sql';
import { isWildcard, nameEquals, queryScope, resolveRelation } from './lineage.js';

type ColumnKind = 'key' | 'sum' | 'min' | 'max' | 'opaque';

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
  if (!isSelectQuery(query) || query._from.length !== 1 || query._sample) return;
  if (!isAggregateQuery(query)) return;
  const rel = resolveRelation(query._from[0], queryScope(query));
  if (!rel || isTableRef(rel) || !isSelectQuery(rel.query)) return;
  const sub = rel.query;
  const kinds = subqueryColumns(sub);
  if (!kinds) return;

  const aliases = query._select.map(c => c.alias);
  const kind = (name: string): ColumnKind | undefined =>
    kinds.find(([alias]) => nameEquals(alias, name))?.[1];

  let ok = true;
  const visit = (node: SQLNode, parent?: SQLNode): number | void => {
    if (!ok) return -1;
    if (unanalyzable(node)) return (ok = false, -1);
    if (node instanceof AggregateNode && !(parent instanceof WindowNode)) {
      ok = mergesAggregate(node, kind);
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
  return ok ? sub : undefined;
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
      case 'count':
      case 'sum': return 'sum';
      case 'min': return 'min';
      case 'max': return 'max';
    }
  }
  return isAggregateExpression(expr) ? 'opaque' : 'key';
}

function mergesAggregate(node: AggregateNode, kind: (name: string) => ColumnKind | undefined): boolean {
  if (node.filter || node.args.length !== 1) return false;
  const name = node.name.toLowerCase();
  const [arg] = node.args;
  if (name === 'sum') return !node.isDistinct && isSumOperand(arg, kind);
  if (name !== 'min' && name !== 'max') return false;
  const dir = extremum(arg, kind);
  return dir === 0 || dir === (name === 'max' ? 1 : -1);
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

function isSumOperand(node: ExprNode, kind: (name: string) => ColumnKind | undefined): boolean {
  if (isColumnRef(node)) return kind(node.column) === 'sum';
  if (!(node instanceof BinaryOpNode)) return false;
  const { op, left, right } = node;
  if (op === '*') {
    return (isNumber(left) && isSumOperand(right, kind))
      || (isNumber(right) && isSumOperand(left, kind));
  }
  return op === '/' && isNumber(right) && isSumOperand(left, kind);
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
