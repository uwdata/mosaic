import { ColumnNameRefNode, StarNode, isColumnRef, FromClauseNode, JoinNode, SelectClauseNode, TableRefNode, isPivotQuery, isSelectQuery, isSetOperation, isWindowExpression, literal, type ExprNode, type PivotQuery, type Query, type SelectQuery, type SQLNode, type SetOperation, isTableRef } from '@uwdata/mosaic-sql';
import { isStar, isWildcard, nameEquals, outputNames, queryScope, resolveRelation, starExpression, suffixEquals, tableEquals, type Scope } from './lineage.js';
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
 * @param exprs Expressions over the source relation to push down, keyed by
 *  a name that is not among the column names. These are evaluated where a
 *  query reads the source, then pushed further like any other column.
 * @returns A map from each column or expression name to the name under which the FROM
 *  relations of the query provide it, or null if the columns could not be
 *  pushed down, if adding them to a subquery may change the query results,
 *  or if a subquery's rows depend on which other rows are present, such
 *  that filtering its input and its output differ. In these cases, the
 *  query may be left in an invalid state.
 */
export function subqueryPushdown(
  query: Query,
  source: TableRefNode,
  cols: string[],
  exprs: Map<string, ExprNode> = new Map()
): Names | null {
  cols = [...new Set([...cols, ...exprs.keys()])];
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
      const names = visitRelation(node, scope);
      relations.push({ path: relationPath(node), names, isSource: names === identity });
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
    const { isSource } = sources[0];
    const ref = (c: string) => (isSource && exprs.get(c))
      || new ColumnNameRefNode(names.get(c)!, path && new TableRefNode(path));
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
      const result = missingSelect(q, paths, names, isSource);
      select(result.append);
      output = result.output;
    } else {
      select(append);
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

  // inputs are matched by position or name, so all inputs must append the
  // same columns in the same order
  const visitSetOperation = (q: SetOperation, scope: Scope, append?: Append): Names | undefined => {
    let output: Names = new Map(append);
    if (!append) ({ output, append } = missingInputs(q, scope));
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

  const sourceNames = (q: SelectQuery, scope: Scope): Names | undefined =>
    fromRelations(q, scope).find(r => r.names)?.names;

  const missingInputs = (q: SetOperation, scope: Scope): { output: Names, append: Append } => {
    const inputs = selectInputs(q, scope);
    if (!inputs) {
      supported = false;
      return { output: identity, append: [] };
    }

    const [first] = inputs;
    if (inputs.some(({ query }) => query._select.some(isWildcard))) {
      if (!inputs.every(input => sameColumns(input, first))) {
        supported = false;
        return { output: identity, append: [] };
      }
      const sources = fromRelations(first.query, first.scope).filter(r => r.names);
      return missingSelect(first.query, sources.map(r => r.path), sources[0]?.names ?? identity, sources[0]?.isSource);
    }

    const names = sourceNames(first.query, first.scope) ?? identity;
    const aliases = first.query._select.map(x => x.alias);
    const taken = hasByName(q)
      ? inputs.flatMap(({ query }) => query._select.map(x => x.alias))
      : aliases;
    const output: Names = new Map();
    const append: Append = [];
    for (const c of cols) {
      const name = names.get(c)!;
      const index = aliases.findIndex(a => nameEquals(a, name));
      if (suppliesColumn(q, scope, c, index)) {
        output.set(c, name);
      } else {
        const alias = taken.some(t => nameEquals(t, name)) ? freshAlias(taken, c, append) : name;
        output.set(c, alias);
        append.push([c, alias]);
      }
    }
    return { output, append };
  };

  // test if every row of a query has the source column at an output index
  const suppliesColumn = (q: Query, scope: Scope, col: string, index: number): boolean => {
    if (isSelectQuery(q)) {
      const expr = q._select[index]?.expr;
      const name = sourceNames(q, scope)?.get(col);
      return !!name && isColumnRef(expr) && nameEquals(expr.column, name);
    }
    if (!isSetOperation(q)) return false;
    const name = outputNames(q)?.[index];
    if (name == null) return false;
    return q.queries.every(sub => {
      const i = isByName(q) ? outputNames(sub)?.findIndex(n => nameEquals(n, name)) ?? -1 : index;
      return suppliesColumn(sub, queryScope(sub, scope), col, i);
    });
  };

  const missingSelect = (
    q: SelectQuery,
    relations: (string[] | undefined)[],
    names: Names,
    isSource = false
  ) => {
    const output: Names = new Map();
    const append: Append = [];
    for (const c of cols) {
      const name = names.get(c)!;
      const computed = isSource && exprs.has(c);
      const expr = q._select.find(x => nameEquals(x.alias, name))?.expr
        ?? (computed ? undefined : starExpression(q, name, relations));
      if (!computed && isColumnRef(expr) && nameEquals(expr.column, name)) {
        output.set(c, name);
      } else {
        const alias = expr ? freshAlias(selectAliases(q), c, append) : name;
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
 * Return an alias for a pushed column that is not among the given output
 * aliases, nor already appended. Columns passed through by a plain star
 * are unknown without a schema, so a source column named like the alias
 * would still collide.
 */
function freshAlias(aliases: string[], col: string, append: Append): string {
  const taken = aliases.concat(append.map(([, alias]) => alias));
  let alias = `__active_${col}`;
  for (let i = 1; taken.some(t => nameEquals(t, alias)); ++i) alias = `__active_${col}_${i}`;
  return alias;
}

/** Return the aliases of a query's explicit or star-modified clauses. */
function selectAliases(query: SelectQuery): string[] {
  return query._select
    .flatMap(x => x.expr instanceof StarNode ? [...x.expr.replace, ...x.expr.rename] : [x])
    .map(x => x.alias);
}

interface SelectInput {
  query: SelectQuery;
  scope: Scope;
}

/**
 * Return the select queries combined by a possibly nested set operation,
 * or undefined if any input is another type of query.
 */
function selectInputs(query: Query, scope: Scope): SelectInput[] | undefined {
  if (isSelectQuery(query)) return [{ query, scope }];
  if (!isSetOperation(query)) return;
  const inputs = query.queries.map(q => selectInputs(q, queryScope(q, scope)));
  return inputs.every(x => x) ? inputs.flatMap(x => x!) : undefined;
}

// star columns are unknown without a schema, so only trust stars to align
// if queries have the same text and the same visible CTEs
function sameColumns(a: SelectInput, b: SelectInput): boolean {
  return a.scope === b.scope
    && `${a.query._select}` === `${b.query._select}`
    && `${a.query._from}` === `${b.query._from}`;
}

function isByName(query: SetOperation): boolean {
  return query.op.endsWith('BY NAME');
}

function hasByName(query: Query): boolean {
  return isSetOperation(query) && (isByName(query) || query.queries.some(hasByName));
}

/** A map from source column names to the names a relation outputs them as. */
export type Names = Map<string, string>;

/** Pairs of source column names and the aliases to append them under. */
type Append = [string, string][];

interface Relation {
  path?: string[];
  names?: Names;
  isSource?: boolean;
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

function hasColumn(list: SQLNode[], ref: ExprNode): boolean {
  return ref instanceof ColumnNameRefNode && list.some(x => x instanceof ColumnNameRefNode && nameEquals(x.name, ref.name)
    && (!x.table || !ref.table || suffixEquals(x.table.table, ref.table.table)));
}
