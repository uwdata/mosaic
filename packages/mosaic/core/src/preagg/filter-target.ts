import { FromClauseNode, LogicalOpNode, ScalarSubqueryNode, isNotNull, isSelectQuery, isTableRef, walk, WithClauseNode, type ExprNode, type SelectQuery, type SQLNode } from '@uwdata/mosaic-sql';
import type { MosaicClient } from '../MosaicClient.js';

/**
 * The relation whose columns a client's filter references: the FROM
 * relation of the top-level query ('input'), a base table within a
 * subquery ('source'), or neither of these exclusively ('unknown').
 * The filter is 'unsupported' if it does more than remove input rows,
 * applies to only some reads of a base table, or is not applied at all.
 */
export type FilterTarget = 'input' | 'source' | 'unknown' | 'unsupported';

/**
 * Determine which relation a client's filter applies to, by generating a
 * client query with probe predicates and locating them in the result.
 * @param client The Mosaic client.
 * @param exprs Expressions over the filtered columns.
 */
export function filterTarget(client: MosaicClient, exprs: ExprNode[]): FilterTarget {
  const probes = exprs.map(e => isNotNull(e));
  const query = client.query(probes);
  const unfiltered = client.query();
  if (!isSelectQuery(query) || !isSelectQuery(unfiltered)) return 'unsupported';
  if (`${query}` === `${unfiltered}`) return 'unsupported';

  const texts = new Set(probes.map(String));
  if (clauses(query, texts).join(';') !== clauses(unfiltered, texts).join(';')) return 'unsupported';

  const ctes = new Set<string>();
  const selects: SelectQuery[] = [];
  const filtered = new Set<SelectQuery>();
  let supported = true;
  walk(query, node => {
    if (node instanceof ScalarSubqueryNode) return 1;
    if (node instanceof WithClauseNode) ctes.add(node.name.toLowerCase());
    if (isSelectQuery(node)) {
      selects.push(node);
      if (node._where.some(e => contains(e, probes))) filtered.add(node);
      supported &&= !clauses(node, texts).flat().some(e => contains(e, probes));
    }
  });
  if (!supported) return 'unsupported';

  const isSource = ({ _from: [from, ...rest] }: SelectQuery) => {
    const expr = from instanceof FromClauseNode ? from.expr : from;
    if (rest.length) return false;
    return isTableRef(expr) && !(expr.table.length === 1 && ctes.has(expr.name.toLowerCase()));
  };

  if (!filtered.size) return 'unknown';
  if (filtered.size === 1 && filtered.has(query)) return 'input';
  if (![...filtered].every(isSource)) return 'unknown';
  return selects.every(q => filtered.has(q) || !isSource(q)) ? 'source' : 'unsupported';
}

// The materialized view takes these clauses from the unfiltered client query
// and applies the active filter as an additional WHERE conjunct, so filtering
// must leave them unchanged. FROM and WITH may differ due to filter pushdown.
function clauses(query: SelectQuery, probes: Set<string>): SQLNode[][] {
  const { _select, _where, _groupby, _having, _qualify, _orderby, _window } = query;
  return [_select, withoutProbes(_where, probes), _groupby, _having, _qualify, _orderby, _window];
}

function withoutProbes(exprs: ExprNode[], probes: Set<string>): ExprNode[] {
  return exprs.flatMap(e => e instanceof LogicalOpNode && e.op === 'AND'
    ? withoutProbes(e.clauses, probes)
    : probes.has(`${e}`) ? [] : [e]);
}

function contains(expr: SQLNode, targets: SQLNode[]): boolean {
  let found = false;
  walk(expr, node => {
    if (targets.includes(node)) return (found = true, -1);
  });
  return found;
}
