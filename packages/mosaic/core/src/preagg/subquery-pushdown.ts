import { ColumnNameRefNode, StarNode, isColumnRef, FromClauseNode, JoinNode, SelectClauseNode, TableRefNode, isPivotQuery, isSelectQuery, isSetOperation, isWindowExpression, literal, type ExprNode, type PivotQuery, type Query, type SelectQuery, type SQLNode, type SetOperation, isTableRef } from '@uwdata/mosaic-sql';
import { isStar, isWildcard, nameEquals, queryScope, resolveRelation, starExpression, suffixEquals, tableEquals, type Scope } from './lineage.js';
import { isAggregateQuery, reaggregableSubquery } from './reaggregate.js';

/**
 * Push selected columns down to subqueries, ensuring they are included as
 * group by dimensions for aggregate expressions. This method mutates
 * the input query, modifying query SELECT and GROUP BY clauses. If a
 * subquery outputs a different expression under a column's name, the
 * column is pushed under a fresh alias.
 * @param query The query to push down to.
 * @param source The source relation (base table) containing the selected columns
 * @param cols The column names to push down.
 * @returns A map from each column name to the name under which the FROM
 *  relations of the query provide it, or null if the columns could not be
 *  pushed down, if adding them to a subquery may change the query results,
 *  or if a subquery's rows depend on which other rows are present, such
 *  that filtering its input and its output differ. In these cases, the
 *  query may be left in an invalid state.
 */
export function subqueryPushdown(query: Query, source: TableRefNode, cols: string[]): Names | null {
  cols = [...new Set(cols)];
  const memo = new Map<Query, Names | undefined>();
  const identity: Names = new Map(cols.map(c => [c, c]));
  const reaggregable = reaggregableSubquery(query);
  let inputs = identity;
  let supported = true;

  const visitQuery = (q: Query, outer: Scope, append?: Append): Names | undefined => {
    if (memo.has(q)) return memo.get(q);
    memo.set(q, undefined);
    const scope = queryScope(q, outer);
    let result: Names | undefined;
    if (isSelectQuery(q)) {
      result = visitSelect(q, scope, append);
    } else if (isSetOperation(q)) {
      result = visitSetOperation(q, scope, append);
    } else if (isPivotQuery(q)) {
      result = visitPivot(q, scope);
    }
    if (result && q !== query && (q._limit || q._offset)) supported = false;
    memo.set(q, result);
    return result;
  };

  const visitRelation = (node: SQLNode, scope: Scope): Names | undefined => {
    const rel = resolveRelation(node, scope);
    if (isTableRef(rel)) return tableEquals(rel, source) ? identity : undefined;
    return rel ? visitQuery(rel.query, rel.scope) : undefined;
  };

  const visitFrom = (node: SQLNode, scope: Scope, relations: Relation[]): void => {
    if (node instanceof JoinNode) {
      visitFrom(node.left, scope, relations);
      visitFrom(node.right, scope, relations);
    } else {
      relations.push({ path: relationPath(node), names: visitRelation(node, scope) });
    }
  };

  const fromRelations = (q: SelectQuery, scope: Scope): Relation[] => {
    const relations: Relation[] = [];
    q._from.forEach(node => visitFrom(node, scope, relations));
    return relations;
  };

  const visitSelect = (q: SelectQuery, scope: Scope, append?: Append): Names | undefined => {
    const relations = fromRelations(q, scope);
    const sources = relations.filter(r => r.names);
    if (!sources.length) return;
    const paths = sources.map(r => r.path);
    const path = relations.length > 1 && paths.length === 1 ? paths[0] : undefined;
    const names = sources[0].names!;
    const ref = (c: string) => new ColumnNameRefNode(names.get(c)!, path && new TableRefNode(path));
    const ambiguous = paths.length > 1;
    const select = (pairs: Append) => {
      if (pairs.length && (ambiguous || (q._distinct && q !== query))) supported = false;
      appendSelect(q, pairs.map(([c, alias]) => [alias, ref(c)]));
    };
    if (q === query) inputs = names;
    else if (q._distinctOn.length || q._qualify.length || q._select.some(isWindowExpression)) supported = false;
    if (q._sample && !q._sample.perc) supported = false;
    let output: Names = new Map(append);
    if (!append) {
      const result = missingSelect(q, paths, names);
      select(result.append);
      output = result.output;
    } else if (!q._select.some(isWildcard)) {
      select(append);
    } else if (append.length) {
      supported = false;
    }
    if (isAggregateQuery(q)) {
      const group = cols.map(ref).filter(c => !hasColumn(q._groupby, c));
      if (group.length && (ambiguous || (q !== query && q !== reaggregable))) {
        supported = false;
      }
      q.groupby(group);
    }
    return output;
  };

  // set operation inputs take output names from the first input by
  // position, so all inputs must append the same columns in the same order
  const visitSetOperation = (q: SetOperation, scope: Scope, append?: Append): Names | undefined => {
    let output: Names = new Map(append);
    if (!append) ({ output, append } = missing(q.queries[0], scope));
    const found = q.queries.map(sub => visitQuery(sub, scope, append));
    if (!found.some(x => x)) return;
    if (!q.op.startsWith('UNION ALL')) supported = false;
    q.queries.forEach((sub, i) => { if (!found[i]) padNull(sub, append); });
    return output;
  };

  const visitPivot = (q: PivotQuery, scope: Scope): Names | undefined => {
    const names = visitRelation(q.source, scope);
    if (!names) return;
    // a pivot without GROUP BY implicitly groups by all remaining columns
    if (q._groupby.length) {
      const group = cols.map(c => new ColumnNameRefNode(names.get(c)!)).filter(c => !hasColumn(q._groupby, c));
      if (group.length && q !== query) supported = false;
      q.groupby(group);
    }
    return names;
  };

  const padNull = (q: Query, append: Append): void => {
    if (isSelectQuery(q)) {
      if (append.length && q._select.some(isWildcard)) supported = false;
      appendSelect(q, append.map(([, alias]) => [alias, literal(null)]));
    } else if (isSetOperation(q)) {
      q.queries.forEach(sub => padNull(sub, append));
    }
  };

  const missing = (q: Query, outer: Scope): { output: Names, append: Append } => {
    const scope = queryScope(q, outer);
    if (isSelectQuery(q)) {
      const relations = fromRelations(q, scope);
      const sources = relations.filter(r => r.names);
      return sources.length
        ? missingSelect(q, sources.map(r => r.path), sources[0].names!)
        : missingSelect(q, relations.map(r => r.path), identity);
    }
    if (isSetOperation(q)) return missing(q.queries[0], scope);
    return { output: visitQuery(q, outer) ?? identity, append: [] };
  };

  const missingSelect = (q: SelectQuery, relations: (string[] | undefined)[], names: Names) => {
    const output: Names = new Map();
    const append: Append = [];
    for (const c of cols) {
      const name = names.get(c)!;
      const expr = q._select.find(x => nameEquals(x.alias, name))?.expr
        ?? starExpression(q, name, relations);
      if (isColumnRef(expr) && nameEquals(expr.column, name)) {
        output.set(c, name);
      } else {
        const alias = expr ? freshAlias(q, c, append) : name;
        output.set(c, alias);
        append.push([c, alias]);
      }
    }
    if (!q._select.some(c => isWildcard(c) && !isStar(c))) return { output, append };
    if (append.length && q !== query) supported = false;
    return { output, append: [] };
  };

  visitQuery(query, new Map());
  return supported ? inputs : null;
}

/**
 * Return an alias for a pushed column that is not output by a select
 * query's explicit or star-modified clauses, nor already appended to it.
 * Columns passed through by a plain star are unknown without a schema,
 * so a source column named like the alias would still collide.
 */
function freshAlias(query: SelectQuery, col: string, append: Append): string {
  const taken = query._select
    .flatMap(x => x.expr instanceof StarNode ? [...x.expr.replace, ...x.expr.rename] : [x])
    .map(x => x.alias)
    .concat(append.map(([, alias]) => alias));
  let alias = `__active_${col}`;
  for (let i = 1; taken.some(t => nameEquals(t, alias)); ++i) alias = `__active_${col}_${i}`;
  return alias;
}

/** A map from source column names to the names a relation outputs them as. */
export type Names = Map<string, string>;

/** Pairs of source column names and the aliases to append them under. */
type Append = [string, string][];

interface Relation {
  path?: string[];
  names?: Names;
}

/**
 * Append select clauses without replacing existing clauses that share an
 * alias, as set operation inputs may reuse names that are positionally
 * assigned to different output columns.
 * @param query The select query to modify.
 * @param clauses The [alias, expression] pairs to append.
 */
function appendSelect(query: SelectQuery, clauses: [string, ExprNode][]): void {
  query._select.push(...clauses.map(([alias, expr]) => new SelectClauseNode(expr, alias)));
}

function relationPath(node: SQLNode): string[] | undefined {
  if (node instanceof FromClauseNode) {
    const { expr, alias, columnNames } = node;
    const implicit = isTableRef(expr) && !!alias && nameEquals(expr.name, alias) && !columnNames?.length;
    return alias && !implicit ? [alias] : relationPath(expr);
  }
  return isTableRef(node) ? node.table : undefined;
}

function hasColumn(list: SQLNode[], ref: ColumnNameRefNode): boolean {
  return list.some(x => x instanceof ColumnNameRefNode && nameEquals(x.name, ref.name)
    && (!x.table || !ref.table || suffixEquals(x.table.table, ref.table.table)));
}
