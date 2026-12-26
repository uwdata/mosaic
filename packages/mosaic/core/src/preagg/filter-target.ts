import { FromClauseNode, isNotNull, isQuery, isSelectQuery, isTableRef, walk, WithClauseNode, type ExprNode, type SelectQuery, type SQLNode } from '@uwdata/mosaic-sql';
import type { MosaicClient } from '../MosaicClient.js';

/**
 * The relation whose columns a client's filter references: the FROM
 * relation of the top-level query ('input'), a base table within a
 * subquery ('source'), the aggregates or grouped results of the
 * top-level query ('output'), or none of these exclusively ('unknown').
 */
export type FilterTarget = 'input' | 'source' | 'output' | 'unknown';

/**
 * Determine which relation a client's filter applies to, by generating a
 * client query with probe predicates and locating them in the result.
 * @param client The Mosaic client.
 * @param exprs Expressions over the filtered columns.
 */
export function filterTarget(client: MosaicClient, exprs: ExprNode[]): FilterTarget {
  const probes = exprs.map(e => isNotNull(e));
  const query = client.query(probes);
  if (!isSelectQuery(query)) return 'unknown';
  const { _select, _having, _qualify } = query;
  if ([..._select, ..._having, ..._qualify].some(e => contains(e, probes))) return 'output';

  const ctes = new Set<string>();
  const filtered = new Set<SelectQuery>();
  walk(query, node => {
    if (node instanceof WithClauseNode) ctes.add(node.name.toLowerCase());
    if (isSelectQuery(node) && node._where.some(e => contains(e, probes))) filtered.add(node);
  });

  const isSource = ({ _from: [from, ...rest] }: SelectQuery) => {
    const expr = from instanceof FromClauseNode ? from.expr : from;
    if (rest.length) return false;
    return isTableRef(expr) && !(expr.table.length === 1 && ctes.has(expr.name.toLowerCase()));
  };

  if (!filtered.size) return 'unknown';
  if (filtered.size === 1 && filtered.has(query)) return 'input';
  return [...filtered].every(isSource) ? 'source' : 'unknown';
}

function contains(expr: SQLNode, targets: SQLNode[]): boolean {
  let found = false;
  walk(expr, node => {
    if (targets.includes(node)) return (found = true, -1);
    if (isQuery(node)) return 1;
  });
  return found;
}
