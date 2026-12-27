import { FragmentNode, LogicalOpNode, TableRefNode, VerbatimNode, WithClauseNode, isColumnRef, isNotNull, isPivotQuery, isSelectQuery, isSetOperation, isTableRef, walk, type ExprNode, type Query, type SelectQuery, type SQLNode } from '@uwdata/mosaic-sql';
import type { MosaicClient } from '../MosaicClient.js';
import { queryScope, resolveRelation, type Scope } from './lineage.js';

/**
 * The relation whose columns a client's filter references: the FROM
 * relation of the top-level query ('input'), a base table within a
 * subquery ('source'), or neither of these exclusively ('unknown').
 * The filter is 'unsupported' if it does more than remove input rows,
 * applies to only some of the base table reads that supply the query's
 * rows, or does not apply to those rows at all.
 */
export type FilterTarget = 'input' | 'source' | 'unknown' | 'unsupported';

/**
 * Determine which relation a client's filter applies to, by generating a
 * client query with probe predicates and locating them in the result.
 * The client query must have a single base table.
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

  // the active filter reaches only the rows read through FROM, so other
  // subqueries must not depend on it
  const ctes = filteredCTEs(query, probes);
  const selects = rowSelects(query);
  for (const q of selects.keys()) {
    if (clauses(q, texts).flat().some(e => contains(e, probes) || readsTable(e, ctes))) {
      return 'unsupported';
    }
  }

  const filtered = [...selects.keys()].filter(q => q._where.some(e => contains(e, probes)));
  if (!filtered.length) return contains(query, probes) ? 'unsupported' : 'unknown';
  if (filtered.length === 1 && filtered[0] === query) return 'input';
  if (!filtered.every(q => selects.get(q))) return 'unknown';
  return [...selects].every(([q, isBase]) => !isBase || filtered.includes(q)) ? 'source' : 'unsupported';
}

/**
 * Collect the select queries that supply the rows of a query through its
 * FROM clause, each with a flag for whether it reads a base table.
 */
function rowSelects(
  query: Query,
  outer: Scope = new Map(),
  selects: Map<SelectQuery, boolean> = new Map()
): Map<SelectQuery, boolean> {
  const scope = queryScope(query, outer);
  const visit = (node: SQLNode) => {
    const rel = resolveRelation(node, scope);
    if (rel && !(rel instanceof TableRefNode)) rowSelects(rel.query, rel.scope, selects);
    return rel instanceof TableRefNode;
  };
  if (isSelectQuery(query)) {
    if (!selects.has(query)) selects.set(query, query._from.map(visit).some(x => x));
  } else if (isSetOperation(query)) {
    query.queries.forEach(q => rowSelects(q, scope, selects));
  } else if (isPivotQuery(query)) {
    visit(query.source);
  }
  return selects;
}

function filteredCTEs(query: Query, probes: ExprNode[]): Set<string> {
  const names = new Set<string>();
  walk(query, node => {
    if (node instanceof WithClauseNode && (contains(node.query, probes) || readsTable(node.query, names))) {
      names.add(node.name.toLowerCase());
    }
  });
  return names;
}

/**
 * Test if an expression or query reads any of the named tables. Verbatim
 * text that contains a subquery is assumed to read any table it mentions.
 */
function readsTable(root: SQLNode, names: Set<string>): boolean {
  let found = false;
  walk(root, (node, parent) => {
    if (node instanceof FragmentNode || node instanceof VerbatimNode) {
      const words: string[] = `${node}`.toLowerCase().match(/"[^"]*"|\w+/g) ?? [];
      found ||= words.includes('from') && words.some(w => names.has(w.replaceAll('"', '')));
      return 1;
    }
    if (isTableRef(node) && !(parent && isColumnRef(parent))) {
      found ||= node.table.length === 1 && names.has(node.name.toLowerCase());
    }
  });
  return found;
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
