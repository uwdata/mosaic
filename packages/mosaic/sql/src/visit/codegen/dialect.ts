import type {
  SQLNode,
  ExprNode,
  BetweenOpNode,
  NotBetweenOpNode,
  BinaryOpNode,
  CaseNode,
  WhenNode,
  ColumnParamNode,
  ColumnRefNode,
  ColumnsNode,
  FragmentNode,
  FromClauseNode,
  FunctionNode,
  GroupingSetsNode,
  InOpNode,
  IntervalNode,
  JoinNode,
  NearestJoinNode,
  ListNode,
  LiteralNode,
  LogicalOpNode,
  OrderByNode,
  ParamNode,
  Query,
  DescribeQuery,
  SelectQuery,
  SetOperation,
  PivotColumnNode,
  PivotEntry,
  PivotNode,
  SelectClauseNode,
  UnpivotColumnNode,
  UnpivotNode,
  ScalarSubqueryNode,
  StarNode,
  TableRefNode,
  TupleNode,
  UnaryOpNode,
  UnaryPostfixOpNode,
  ValuesNode,
  VerbatimNode,
  WindowNode,
  WindowClauseNode,
  WindowDefNode,
  WindowFrameExprNode,
  WindowFrameNode,
  WithClauseNode
} from '../../ast/index.js';
import { isJoinByType } from '../../util/join.js';
import { isNode } from '../../ast/node.js';
import { SQLCodeGenerator } from './sql.js';
import { COLUMN_PARAM, COLUMN_REF, COLUMNS, CURRENT_ROW, FOLLOWING, FROM_CLAUSE, JOIN_CLAUSE, PIVOT, PIVOT_QUERY, SELECT_CLAUSE, UNPIVOT, PRECEDING, SELECT_QUERY, SET_OPERATION, TABLE_REF, UNBOUNDED, VALUES, VERBATIM, WINDOW_EXTENT_EXPR } from '../../constants.js';
import { Decimal } from '../../util/decimal.js';
import { quoteIdentifier } from '../../util/string.js';

// An open `--` comment would swallow whatever the serializer appends next.
// The text is not tokenized, so `--` in a string literal or block comment on
// the last line also matches; that only costs an extra newline.
function closeLineComment(sql: string): string {
  const i = sql.lastIndexOf('--');
  return i >= 0 && !sql.includes('\n', i) ? `${sql}\n` : sql;
}

/**
 * Base class providing reusable SQL rendering defaults for dialect-specific
 * code generators (duckdb, clickhouse).
 */
export abstract class SQLDialectCodeGenerator extends SQLCodeGenerator {
  visitAll(): string {
    return 'ALL';
  }

  visitBetween(node: BetweenOpNode): string {
    return betweenToString(this, node, 'BETWEEN');
  }

  visitBinary(node: BinaryOpNode): string {
    const { left, right, op } = node;
    return `(${this.toString(left)} ${op} ${this.toString(right)})`;
  }

  visitCase(node: CaseNode): string {
    const { expr, _when, _else } = node;
    return 'CASE '
      + (expr ? `${this.toString(expr)} ` : '')
      + this.mapToString(_when).join(' ')
      + (_else ? ` ELSE ${this.toString(_else)}` : '')
      + ' END';
  }

  visitColumnParam(node: ColumnParamNode): string {
    return this.visitColumnRef(node);
  }

  visitColumnRef(node: ColumnRefNode): string {
    const { column, table } = node;
    const tref = table ? `${this.toString(table)}.` : '';
    const star = column === '*';
    const id = star ? '*' : quoteIdentifier(column);
    return `${tref}${id}${star ? starModifiers(this, node) : ''}`;
  }

  visitDescribeQuery(node: DescribeQuery): string {
    const { query } = node;
    return `DESC ${this.toString(query)}`;
  }

  visitExpression(node: ExprNode): string {
    // This method might not be used in practice, but needs to exist for the interface
    // If we reach here, it might be an error or a generic fallback
    throw new Error(`Unexpected EXPRESSION node type. Node: ${JSON.stringify(node)}`);
  }

  visitFragment(node: FragmentNode): string {
    const { spans } = node;
    // Spans are joined raw and closed once, so a node interpolated into a
    // comment stays inside it.
    return closeLineComment(spans.map((span: string | SQLNode) => {
      return typeof span === 'string' ? span
        : span.type === VERBATIM ? (span as VerbatimNode).value
        : this.toString(span);
    }).join(''));
  }

  visitFromClause(node: FromClauseNode): string {
    const { expr, alias, columnNames, sample, withOrdinality } = node;
    // VALUES needs parentheses too: a comma after it would add a row
    // so does a join given an alias or sample, which would go to its right table
    // and a pivot given a sample, which would go to its source table
    const source = isQuery(expr) || expr.type === VALUES
        || (expr.type === JOIN_CLAUSE && (alias || sample))
        || (isPivot(expr) && sample)
      ? `(${this.toString(expr)})`
      : `${this.toString(expr)}`;
    const ref = withOrdinality ? `${source} WITH ORDINALITY` : source;

    let from: string;
    if (alias && (columnNames?.length || !(isTableRef(expr) && expr.name === alias))) {
      const names = columnNames?.length
        ? `(${columnNames.map(quoteIdentifier).join(', ')})`
        : '';
      from = `${ref} AS ${quoteIdentifier(alias)}${names}`;
    } else {
      from = `${ref}`;
    }

    return `${from}${sample ? ` TABLESAMPLE ${this.toString(sample)}` : ''}`;
  }

  visitGroupingSets(node: GroupingSetsNode): string {
    const { sets } = node;
    return `GROUPING SETS (${this.mapToString(sets).join(', ')})`;
  }

  visitFunction(node: FunctionNode): string {
    const { name, args, qualifier } = node;
    return `${this.functionName(name, args.length, qualifier)}(${this.mapToString(args).join(', ')})`;
  }

  /**
   * Write the name of a function for a function call. Dialects override
   * this method to quote names that can not be called as-is.
   * @param name The function name.
   * @param argCount The number of arguments of the call.
   * @param qualifier The catalog and schema that qualify the name, if any.
   */
  protected functionName(name: string, _argCount: number, qualifier: string[] = []): string {
    return [...qualifier, name].join('.');
  }

  visitIn(node: InOpNode): string {
    const { expr, values } = node;
    return `(${this.toString(expr)} IN ${this.toString(values)})`;
  }

  visitInterval(node: IntervalNode): string {
    const { steps, name } = node;
    return `INTERVAL ${steps} ${name}`;
  }

  visitJoinClause(node: JoinNode): string {
    const { left, right, joinVariant, joinType, condition, using, sample } = node;
    const nearest = joinVariant === 'NEAREST';
    const variant = joinVariant === 'REGULAR' || nearest ? '' : `${joinVariant} `;
    let type = '';
    let by = '';
    let cond = '';

    if (joinVariant !== 'CROSS') {
      if (isJoinByType(joinType)) {
        // a type with no keyword of its own
        by = ` BY (TYPE ${joinType})`;
      } else {
        type = joinType !== 'INNER' ? `${joinType} ` : '';
      }
      cond = condition ? ` ON ${this.toString(condition)}`
        : using ? ` USING (${this.mapToString(using).join(', ')})`
        : '';
    }
    if (nearest) {
      const { ranking, count, similarity, approximate } = node as NearestJoinNode;
      cond = `${approximate ? ' APPROX' : ''} NEAREST ${count} BY `
        + `${similarity ? 'SIMILARITY' : 'DISTANCE'} ${this.toString(ranking)}`;
    }
    const samp = sample ? ` USING SAMPLE ${this.toString(sample)}` : '';
    // joins group to the left, so a join on the right needs parentheses
    const r = isBareJoin(right) || isBarePivot(right)
      ? `(${this.toString(right)})`
      : this.toString(right);
    return `${this.toString(left)} ${variant}${type}JOIN${by} ${r}${cond}${samp}`;
  }

  visitPivot(node: PivotNode): string {
    const { source, aggregates, columns, groupby } = node;
    const aggs = aggregates.map(a => this.namedEntry(a)).join(', ');
    const cols = this.mapToString(columns).join(' ');
    const group = groupby.length
      ? ` GROUP BY ${groupby.map(quoteIdentifier).join(', ')}`
      : '';
    return `${this.toString(source)} PIVOT (${aggs} FOR ${cols}${group})`;
  }

  visitPivotColumn(node: PivotColumnNode): string {
    const { exprs, values, enumType, query } = node;
    const list = this.mapToString(exprs);
    const header = list.length === 1 ? list[0] : `(${list.join(', ')})`;
    const target = query ? `(${this.toString(query)})`
      : enumType != null
      ? quoteIdentifier(enumType)
      : `(${values.map(v => this.namedEntry(v)).join(', ')})`;
    return `${header} IN ${target}`;
  }

  visitUnpivot(node: UnpivotNode): string {
    const { source, valueNames, columns, includeNulls } = node;
    const nulls = includeNulls ? ' INCLUDE NULLS' : '';
    const cols = this.mapToString(columns).join(' ');
    return `${this.toString(source)} UNPIVOT${nulls} (${nameList(valueNames)} FOR ${cols})`;
  }

  visitUnpivotColumn(node: UnpivotColumnNode): string {
    const { names, entries } = node;
    return `${nameList(names)} IN (${entries.map(e => this.namedEntry(e)).join(', ')})`;
  }

  /**
   * Test if a FROM entry prints as a join or a pivot with no parentheses
   * around it.
   */
  isBareJoinOrPivot(node: SQLNode): boolean {
    return isBareJoin(node) || isBarePivot(node);
  }

  /**
   * Print a pivot aggregate, value or column, or an entry of USING KEY,
   * with its name if it has one. Unlike in a SELECT list, a name is never
   * left out.
   */
  namedEntry(node: PivotEntry): string {
    if (node.type !== SELECT_CLAUSE) return this.toString(node);
    const { expr, alias } = node as SelectClauseNode;
    return `${this.toString(expr)} AS ${quoteIdentifier(alias)}`;
  }

  visitList(node: ListNode): string {
    const { values } = node;
    return `[${this.mapToString(values).join(', ')}]`;
  }

  visitLiteral(node: LiteralNode): string {
    const { value } = node;
    return this.literalToSQL(value);
  }

  visitLogicalOperator(node: LogicalOpNode<ExprNode>): string {
    const { clauses, op } = node;
    const c = this.mapToString(clauses);
    return c.length === 0 ? ''
      : c.length === 1 ? `${c[0]}`
      : `(${c.join(` ${op} `)})`;
  }

  visitNotBetween(node: NotBetweenOpNode): string {
    return betweenToString(this, node, 'NOT BETWEEN');
  }

  visitOrderBy(node: OrderByNode): string {
    const { expr, desc, nullsFirst } = node;
    const dir = desc ? ' DESC'
      : desc === false ? ' ASC'
      : '';
    const nf = nullsFirst ? ' NULLS FIRST'
      : nullsFirst === false ? ' NULLS LAST'
      : '';
    return `${this.toString(expr)}${dir}${nf}`;
  }

  visitParam(node: ParamNode): string {
    const { param } = node;
    // Get the current value from the parameter and format it as a literal
    return this.literalToSQL(param.value);
  }

  protected visitQuery(node: Query, body: string[]): string {
    const { _with, _orderby, _limitPerc, _limit, _offset } = node;

    const sql: string[] = [];

    // WITH
    if (_with.length) {
      // RECURSIVE applies to the full list of CTEs
      const recursive = _with.some(w => w.recursive) ? 'RECURSIVE ' : '';
      sql.push(`WITH ${recursive}${this.mapToString(_with).join(', ')}`);
    }

    // QUERY BODY
    sql.push(...body);

    // ORDER BY
    if (_orderby.length) {
      sql.push(`ORDER BY ${this.mapToString(_orderby).join(', ')}`);
    }

    // LIMIT
    if (_limit != null) {
      sql.push(`LIMIT ${this.toString(_limit)}${_limitPerc ? '%' : ''}`);
    }

    // OFFSET
    if (_offset != null) {
      sql.push(`OFFSET ${this.toString(_offset)}`);
    }

    return sql.join(' ');
  }

  visitScalarSubquery(node: ScalarSubqueryNode): string {
    return `(${this.toString(node.subquery)})`;
  }

  visitSelectClause(node: SelectClauseNode): string {
    const { expr, alias } = node;
    const sql = this.toString(expr);

    // DuckDB applies an alias to every column a COLUMNS expression expands
    // to, so drop aliases that select() derived from the expression text
    return !alias || isColumnRefFor(expr, alias) || isStarRef(expr)
      || (alias === sql && isExpandingColumns(expr))
      ? sql
      : `${sql} AS ${quoteIdentifier(alias)}`;
  }

  visitSelectQuery(node: SelectQuery): string {
    const {
      _select, _distinct, _distinctOn, _from, _sample, _where,
      _groupby, _having, _window, _qualify
    } = node;

    const sql: string[] = [];

    // SELECT
    const distinct = _distinctOn.length
      ? ` DISTINCT ON (${this.mapToString(_distinctOn).join(', ')})`
      : _distinct ? ' DISTINCT' : '';
    sql.push(`SELECT${distinct} ${this.mapToString(_select).join(', ')}`);

    // FROM
    if (_from.length) {
      sql.push(`FROM ${this.mapToString(_from).join(', ')}`);
    }

    // WHERE
    if (_where.length) {
      const clauses = this.mapToString(_where).filter(x => x).join(' AND ');
      if (clauses) sql.push(`WHERE ${clauses}`);
    }

    // GROUP BY
    if (_groupby.length) {
      sql.push(`GROUP BY ${this.mapToString(_groupby).join(', ')}`);
    }

    // HAVING
    if (_having.length) {
      const clauses = this.mapToString(_having).filter(x => x).join(' AND ');
      if (clauses) sql.push(`HAVING ${clauses}`);
    }

    // WINDOW
    if (_window.length) {
      sql.push(`WINDOW ${this.mapToString(_window).join(', ')}`);
    }

    // QUALIFY
    if (_qualify.length) {
      const clauses = this.mapToString(_qualify).filter(x => x).join(' AND ');
      if (clauses) sql.push(`QUALIFY ${clauses}`);
    }

    // SAMPLE: written last, though it samples the FROM result before WHERE
    if (_sample) {
      sql.push(`USING SAMPLE ${this.toString(_sample)}`);
    }

    return this.visitQuery(node, sql);
  }

  visitSetOperation(node: SetOperation): string {
    const { op, queries } = node;
    const sql = queries.map(q => {
      const s = this.toString(q);
      return isCompoundQuery(q) ? `(${s})` : s;
    });
    return this.visitQuery(node, [sql.join(` ${op} `)]);
  }

  visitTableRef(node: TableRefNode): string {
    const { table } = node;
    return table.map(quoteIdentifier).join('.');
  }

  visitTuple(node: TupleNode): string {
    const { values } = node;
    return `(${this.mapToString(values).join(', ')})`;
  }

  visitUnary(node: UnaryOpNode): string {
    const { expr, op } = node;
    return `(${op} ${this.toString(expr)})`;
  }

  visitUnaryPostfix(node: UnaryPostfixOpNode): string {
    const { expr, op } = node;
    return `(${this.toString(expr)} ${op})`;
  }

  visitValues(node: ValuesNode): string {
    const { values } = node;
    return `VALUES ${this.mapToString(values).join(', ')}`;
  }

  visitVerbatim(node: VerbatimNode): string {
    const { value } = node;
    return closeLineComment(value);
  }

  visitWhen(node: WhenNode): string {
    const { when, then } = node;
    return `WHEN ${this.toString(when)} THEN ${this.toString(then)}`;
  }

  visitWindow(node: WindowNode): string {
    const { func, def } = node;
    return `${this.toString(func)} OVER ${this.toString(def)}`;
  }

  visitWindowClause(node: WindowClauseNode): string {
    const { name, def } = node;
    return `${quoteIdentifier(name)} AS ${this.toString(def)}`;
  }

  visitWindowDef(node: WindowDefNode): string {
    const { name, partition, order, framedef } = node;
    const base = name && quoteIdentifier(name);
    const def = [
      base,
      partition?.length && `PARTITION BY ${this.mapToString(partition).join(', ')}`,
      order?.length && `ORDER BY ${this.mapToString(order).join(', ')}`,
      framedef && this.toString(framedef)
    ].filter(x => x);
    return base && def.length < 2 ? base : `(${def.join(' ')})`;
  }

  visitWindowExtentExpr(node: WindowFrameExprNode): string {
    const { scope, expr } = node;
    return scope === CURRENT_ROW
      ? scope
      : `${isNode(expr) ? this.toString(expr) : (expr ?? UNBOUNDED)} ${scope}`;
  }

  visitWindowFrame(node: WindowFrameNode): string {
    const { frameType, exclude, extent } = node;
    const [prev, next] = isNode(extent)
      ? extent.value as [unknown, unknown]
      : extent;
    const a = formatFrameExpr(this, prev, PRECEDING);
    const b = formatFrameExpr(this, next, FOLLOWING);
    return `${frameType} BETWEEN ${a} AND ${b}${exclude ? ` EXCLUDE ${exclude}` : ''}`;
  }

  visitWithClause(node: WithClauseNode): string {
    const { name, query, materialized, columnNames, usingKey } = node;
    const aliases = columnNames?.length
      ? `(${columnNames.map(quoteIdentifier).join(', ')})`
      : '';
    const key = usingKey?.length
      ? ` USING KEY (${usingKey.map(k => this.namedEntry(k)).join(', ')})`
      : '';
    const mat = materialized === true ? 'MATERIALIZED '
      : materialized === false ? 'NOT MATERIALIZED '
      : '';
    return `${quoteIdentifier(name)}${aliases}${key} AS ${mat}(${this.toString(query)})`;
  }

  literalToSQL(value: unknown): string {
    switch (typeof value) {
      case 'number':
        return Number.isFinite(value) ? `${value}` : 'NULL';
      case 'string':
        return `'${value.replaceAll('\'', '\'\'')}'`;
      case 'boolean':
        return value ? 'TRUE' : 'FALSE';
      case 'bigint':
        return `${value}`;
      default:
        if (value == null) {
          return 'NULL';
        } else if (value instanceof Date) {
          const ts = +value;
          if (Number.isNaN(ts)) return 'NULL';
          const y = value.getUTCFullYear();
          const m = value.getUTCMonth();
          const d = value.getUTCDate();
          return ts === Date.UTC(y, m, d)
            ? `DATE '${y}-${padZero(m+1)}-${padZero(d)}'`
            : this.dateTimeToSQL(ts);
        } else if (value instanceof Decimal) {
          return value.text;
        } else if (value instanceof RegExp) {
          return `'${value.source}'`;
        } else {
          return `${value}`;
        }
    }
  }

  protected abstract dateTimeToSQL(timestamp: number): string;
}

function padZero(value: unknown, len = 2) {
  return `${value}`.padStart(len, '0');
}

export function isQuery(value: unknown): value is Query {
  return isNode(value) && (
    value.type === SELECT_QUERY
    || value.type === PIVOT_QUERY
    || value.type === SET_OPERATION
  );
}

function isTableRef(value: unknown): value is TableRefNode {
  return isNode(value) && value.type === TABLE_REF;
}

function isColumnRef(value: unknown): value is ColumnRefNode {
  return isNode(value)
    && (value.type === COLUMN_REF || value.type === COLUMN_PARAM);
}

function isColumnRefFor(expr: unknown, name: string): expr is ColumnRefNode {
  return isColumnRef(expr)
    && expr.table == null
    && expr.column === name;
}

export function isStarRef(expr: unknown): boolean {
  return isColumnRef(expr) && expr.column === '*';
}

function isExpandingColumns(expr: ExprNode): boolean {
  return expr.type === COLUMNS && !(expr as ColumnsNode).unpack;
}

function betweenToString(
  visitor: SQLCodeGenerator,
  node: BetweenOpNode | NotBetweenOpNode,
  op: string
) {
  const { extent, expr } = node;
  if (!extent) return '';
  const [a, b] = visitor.mapToString(extent);
  return `(${visitor.toString(expr)} ${op} ${a} AND ${b})`;
}

function formatFrameExpr(visitor: SQLCodeGenerator, value: unknown, scope: string) {
  const x = isNode(value) ? visitor.toString(value) : value;
  return isNode(value) && value.type === WINDOW_EXTENT_EXPR ? x
    : x != null && typeof x !== 'number' ? `${x} ${scope}`
    : x === 0 ? CURRENT_ROW
    : !(x && Number.isFinite(x)) ? `${UNBOUNDED} ${scope}`
    : `${Math.abs(x)} ${scope}`;
}

function starModifiers(visitor: SQLCodeGenerator, node: ColumnRefNode) {
  const { exclude = [], replace = [], rename = [] } = node as Partial<StarNode>;
  const sql: string[] = [];
  if (exclude.length) {
    sql.push(`EXCLUDE (${visitor.mapToString(exclude).join(', ')})`);
  }
  if (replace.length) {
    const list = replace.map(({ expr, alias }) => `${visitor.toString(expr)} AS ${quoteIdentifier(alias)}`);
    sql.push(`REPLACE (${list.join(', ')})`);
  }
  if (rename.length) {
    const list = rename.map(({ expr, alias }) => `${visitor.toString(expr)} AS ${quoteIdentifier(alias)}`);
    sql.push(`RENAME (${list.join(', ')})`);
  }
  return sql.map(s => ` ${s}`).join('');
}

function isCompoundQuery(query: Query) {
  return query.type === SET_OPERATION
    || query._with.length > 0
    || query._orderby.length > 0
    || query._limit != null
    || query._offset != null;
}

/** Print one name, or a parenthesized list of names. */
function nameList(names: string[]): string {
  const list = names.map(quoteIdentifier);
  return list.length === 1 ? list[0] : `(${list.join(', ')})`;
}

function isPivot(node: SQLNode): boolean {
  return node.type === PIVOT || node.type === UNPIVOT;
}

/**
 * Test if a FROM entry prints as a pivot with no parentheses around it.
 */
function isBarePivot(node: SQLNode): boolean {
  if (isPivot(node)) return true;
  if (node.type !== FROM_CLAUSE) return false;
  const { expr, sample } = node as FromClauseNode;
  return !sample && isBarePivot(expr);
}

/**
 * Test if a FROM entry prints as a join with no parentheses around it.
 */
function isBareJoin(node: SQLNode): boolean {
  if (node.type === JOIN_CLAUSE) return true;
  if (node.type !== FROM_CLAUSE) return false;
  const { expr, alias, sample } = node as FromClauseNode;
  return !alias && !sample && isBareJoin(expr);
}
