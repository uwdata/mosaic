import { isJoinByType } from '../../util/join.js';
import {
  AggregateNode,
  type ArrayTypeNode,
  BinaryOpNode,
  CastNode,
  CollateNode,
  ColumnNameRefNode,
  ColumnRefNode,
  ColumnsNode,
  CreateQuery,
  CreateSchemaQuery,
  type ExprNode,
  type FieldNode,
  FromClauseNode,
  FunctionNode,
  JoinNode,
  LambdaNode,
  LambdaVarNode,
  ListNode,
  LiteralNode,
  NamedArgNode,
  OrderByNode,
  PivotQuery,
  PlaceholderNode,
  PositionalRefNode,
  QuantifiedOpNode,
  Query,
  SampleClauseNode,
  SelectClauseNode,
  SelectQuery,
  SetOperation,
  SliceNode,
  StarNode,
  SubscriptNode,
  type TypeFieldNode,
  type TypeNode,
  UnaryOpNode,
  UnnestNode,
  UnpackNode,
  ValuesNode,
  WithClauseNode,
  WindowFrameNode,
  WindowFunctionNode,
  isColumnRef,
  isQuery,
} from '../../ast/index.js';
import { LITERAL } from '../../constants.js';
import { Decimal } from '../../util/decimal.js';
import { quoteIdentifier } from '../../util/string.js';
import { sql } from '../../functions/sql-template-tag.js';
import { rewrite } from '../rewrite.js';
import { walk } from '../walk.js';
import { SQLDialectCodeGenerator, isStarRef } from './dialect.js';
import type { SQLCodeGenerator } from './sql.js';
import type { ColumnDescription, JSType } from '../../types.js';

/**
 * ClickHouse SQL dialect visitor.
 */
export class ClickHouseCodeGenerator extends SQLDialectCodeGenerator {
  protected dateTimeToSQL(timestamp: number): string {
    return `fromUnixTimestamp64Milli(${timestamp})`;
  }

  literalToSQL(value: unknown): string {
    if (value instanceof RegExp) value = value.source;
    if (typeof value === 'bigint') return bigintToSQL(value);
    if (value instanceof Decimal) return decimalToSQL(value);
    // CH string literals treat backslash as an escape character.
    return super.literalToSQL(typeof value === 'string' ? value.replaceAll('\\', '\\\\') : value);
  }

  visitCast(node: CastNode): string {
    const { expr, isTry } = node;
    const cast = typeof node.cast === 'string' ? node.cast : this.toString(node.cast);
    if (isTry) return `accurateCastOrNull(${this.toString(expr)}, ${this.literalToSQL(cast)})`;
    const value = INTEGER_TYPE.test(cast.trim()) && !isWholeOrString(expr)
      ? `round(${this.toString(expr)})`
      : this.toString(expr);
    return `CAST(${value} AS ${cast})`;
  }


  static binaryOps = new Map([['**', 'pow'], ['//', 'intDiv'], ['&', 'bitAnd'], ['|', 'bitOr'], ['<<', 'bitShiftLeft'], ['>>', 'bitShiftRight']]);

  visitBinary(node: BinaryOpNode): string {
    const name = ClickHouseCodeGenerator.binaryOps.get(node.op);
    return name ? `${name}(${this.toString(node.left)}, ${this.toString(node.right)})` : super.visitBinary(node);
  }

  visitUnary(node: UnaryOpNode): string {
    if (node.op === '~') {
      const { expr } = node;
      if (expr.type === LITERAL) {
        const { value } = expr as LiteralNode;
        if (typeof value !== 'bigint' && !Number.isInteger(value)) {
          throw new Error(
            `bitNot expects an integer operand in ClickHouse, got ${JSON.stringify(value)}`
          );
        }
      }
      return `bitNot(${this.toString(expr)})`;
    }
    return super.visitUnary(node);
  }

  visitCollate(node: CollateNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitColumnRef(node: ColumnRefNode): string {
    if (node instanceof StarNode && (node.exclude.length || node.rename.length)) {
      throw new Error('Star EXCLUDE and RENAME are not supported.');
    }
    return super.visitColumnRef(node);
  }

  visitCreateQuery(node: CreateQuery): string {
    const { name, query, replace, temp, view } = node;
    return 'CREATE'
      + (replace ? ' OR REPLACE ' : ' ')
      + (temp ? 'TEMPORARY ' : '')
      + (view ? 'VIEW' : 'TABLE')
      + (replace ? ' ' : ' IF NOT EXISTS ')
      + this.toString(name) + ' AS ' + this.toString(query);
  }

  visitCreateSchemaQuery(node: CreateSchemaQuery): string {
    const { name, strict } = node;
    return 'CREATE DATABASE '
      + (strict ? '' : 'IF NOT EXISTS ')
      + this.toString(name);
  }

  visitPivot(): never {
    throw new Error('PIVOT is not supported.');
  }

  visitUnpivot(): never {
    throw new Error('UNPIVOT is not supported.');
  }

  visitPivotQuery(node: PivotQuery): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitSampleClause(node: SampleClauseNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitUnpack(node: UnpackNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitUnnest(node: UnnestNode): string {
    const { expr, recursive, maxDepth } = node;
    if (recursive || maxDepth > 0) {
      throw new Error('Recursive UNNEST is not supported.');
    }
    return `UNNEST(${this.toString(expr)})`;
  }

  visitValues(node: ValuesNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitColumns(node: ColumnsNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitLambda(node: LambdaNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitLambdaVar(node: LambdaVarNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitNamedArg(node: NamedArgNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitPlaceholder(node: PlaceholderNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitPositionalRef(node: PositionalRefNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitQuantified(node: QuantifiedOpNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitSlice(node: SliceNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitSubscript(node: SubscriptNode): never {
    throw new Error(`${node.type} is not supported.`);
  }

  visitField(node: FieldNode): string {
    const { expr, field } = node;
    return `tupleElement(${this.toString(expr)}, ${this.literalToSQL(field)})`;
  }

  visitType(node: TypeNode): string {
    const { name, args } = node;
    const type = name.length === 1 && name[0].toUpperCase() === 'STRUCT' ? 'Tuple' : name.join('.');
    return args.length ? `${type}(${this.mapToString(args).join(', ')})` : type;
  }

  visitTypeField(node: TypeFieldNode): string {
    const { name, dataType } = node;
    return `${quoteIdentifier(name)} ${this.toString(dataType)}`;
  }

  visitArrayType(node: ArrayTypeNode): string {
    if (node.size) throw new Error('Fixed-size array types are not supported.');
    return `Array(${this.toString(node.element)})`;
  }

  private unaryArgToString(node: AggregateNode): string {
    const args = node.args ?? [];
    if (args.length !== 1) {
      throw new Error(`${node.name} expects 1 arg, got ${args.length}`);
    }
    return this.toString(args[0]);
  }

  private aggregateToSQL(
    node: AggregateNode,
    name: string = node.name,
    args: string[] = this.mapToString(node.args ?? []),
    params: string[] = []
  ): string {
    const orNull = NOT_NULL_ON_EMPTY.has(name.toLowerCase()) ? '' : 'OrNull';
    const suffix = `${node.isDistinct ? 'Distinct' : ''}${node.filter ? 'If' : ''}${orNull}`;
    const values = [...args];
    if (!values.length && name.toLowerCase() === 'count' && !node.filter) {
      values.push('*');
    }
    if (node.filter) {
      values.push(this.toString(node.filter));
    }

    const fn = `${name}${suffix}${params.length ? `(${params.join(', ')})` : ''}`;
    return `${fn}(${values.join(', ')})`;
  }

  visitAggregate(node: AggregateNode): string {
    unqualified(node);
    if (node.exportState) {
      throw new Error('EXPORT_STATE is not supported.');
    }
    if (node.order.length) {
      throw new Error('Aggregate argument ordering is not supported.');
    }

    const key = node.name.toLowerCase();
    if (key.startsWith('datasketch_')) {
      throw new Error(`${node.name} is not supported.`);
    }

    // REGRESSION aggregates
    if (key.startsWith('regr_')) {
      if (node.isDistinct) {
        throw new Error(`DISTINCT is not supported for ${node.name}.`);
      }
      const args = node.args ?? [];
      if (args.length !== 2) {
        throw new Error(`${node.name} expects (y, x), got ${args.length} args`);
      }
      const [y, x] = args;
      const ys = this.toString(y);
      const xs = this.toString(x);
      const bothPresent = `(${ys}) IS NOT NULL AND (${xs}) IS NOT NULL`;
      const f = node.filter
        ? `(${bothPresent}) AND (${this.toString(node.filter)})`
        : bothPresent;
      switch (key) {
        case 'regr_count':
          return `countIf(${f})`;
        case 'regr_avgx':
          return `avgIf(${xs}, ${f})`;
        case 'regr_avgy':
          return `avgIf(${ys}, ${f})`;
        case 'regr_sxx':
          return `(varSampIf(${xs}, ${f}) * (countIf(${f}) - 1))`;
        case 'regr_syy':
          return `(varSampIf(${ys}, ${f}) * (countIf(${f}) - 1))`;
        case 'regr_sxy':
          return `(covarSampIf(${ys}, ${xs}, ${f}) * (countIf(${f}) - 1))`;
        case 'regr_slope':
          return `(covarSampIf(${ys}, ${xs}, ${f}) / varSampIf(${xs}, ${f}))`;
        case 'regr_intercept':
          return `(avgIf(${ys}, ${f}) - (covarSampIf(${ys}, ${xs}, ${f}) / varSampIf(${xs}, ${f})) * avgIf(${xs}, ${f}))`;
        case 'regr_r2':
          return `(pow(corrIf(${ys}, ${xs}, ${f}), 2))`;
        default:
          throw new Error(`unknown regression aggregate: ${node.name}`);
      }
    }

    switch (key) {
      // QUANTILE: quantileExactLow picks a real data point and matches DuckDB
      // on ties and evenly-spaced samples. It may differ by one sorted slot on
      // continuous data.
      case 'quantile': {
        const args = node.args ?? [];
        if (args.length !== 2) {
          throw new Error(`quantile expects (x, p), got ${args.length} args`);
        }
        const [x, p] = args;
        return this.aggregateToSQL(
          node,
          'quantileExactLow',
          [this.toString(x)],
          [this.toString(p)]
        );
      }
      case 'mode': {
        const x = this.unaryArgToString(node);
        return `${this.aggregateToSQL(node, 'topK', [x], ['1'])}[1]`;
      }
      case 'geomean': {
        const x = this.unaryArgToString(node);
        return `exp(${this.aggregateToSQL(node, 'avg', [`ln(${x})`])})`;
      }
      case 'product': {
        const x = this.unaryArgToString(node);
        const arr = this.aggregateToSQL(node, 'groupArray', [x]);
        return `if(empty(${arr}), NULL, arrayProduct(${arr}))`;
      }
      case 'mad': {
        const xs = this.unaryArgToString(node);
        const arr = this.aggregateToSQL(node, 'groupArray', [xs]);
        return `arrayReduce('median', arrayMap(_v -> abs(_v - arrayReduce('median', ${arr})), ${arr}))`;
      }

      // RENAMES
      case 'arg_max':
        return this.aggregateToSQL(node, 'argMax');
      case 'arg_min':
        return this.aggregateToSQL(node, 'argMin');
      case 'approx_count_distinct':
        return this.aggregateToSQL(node, 'uniq');

      // first/last rely on DuckDB's insertion order; CH has no equivalent
      // that survives parallel scans. We can throw with the specific replacement.
      case 'first':
        throw new Error(
          'first(x) is not supported in ClickHouse. Use argmin(x, ordering_col).'
        );
      case 'last':
        throw new Error(
          'last(x) is not supported in ClickHouse. Use argmax(x, ordering_col).'
        );

      default:
        return this.aggregateToSQL(node);
    }
  }

  visitFunction(node: FunctionNode): string {
    unqualified(node);
    const { name, args } = node;
    if (name.toLowerCase().startsWith('datasketch_')) {
      throw new Error(`${name} is not supported.`);
    }
    switch (name.toLowerCase()) {
      // DATETIME
      case 'epoch_ms': {
        const [expr] = args;
        return `toUnixTimestamp64Milli(toDateTime64(${this.toString(expr)}, 3, 'UTC'))`;
      }
      case 'time_bucket': {
        const [interval, expr] = args;
        return `toDateTime64(toStartOfInterval(${this.toString(expr)}, ${this.toString(interval)}), 3)`;
      }
      // DuckDB's result depends on TIMESTAMP vs TIMESTAMPTZ input; CH has no such distinction.
      case 'timezone':
        throw new Error('timezone is not supported.');
      case 'make_date': return `makeDate(${this.mapToString(args).join(', ')})`;

      // LIST
      case 'list_contains': return `has(${this.mapToString(args).join(', ')})`;
      case 'list_has_any':  return `hasAny(${this.mapToString(args).join(', ')})`;
      case 'list_has_all':  return `hasAll(${this.mapToString(args).join(', ')})`;

      // STRING
      case 'contains':    return `(position(${this.mapToString(args).join(', ')}) > 0)`;
      case 'starts_with': return `startsWith(${this.mapToString(args).join(', ')})`;
      case 'ends_with':   return `endsWith(${this.mapToString(args).join(', ')})`;
      case 'regexp_matches':
        if (args.length !== 2) {
          throw new Error('Regular expression options are not supported.');
        }
        return `match(${this.mapToString(args).join(', ')})`;

      // NUMERIC
      case 'isnan':     return `isNaN(${this.mapToString(args).join(', ')})`;
      case 'isinf':     return `isInfinite(${this.mapToString(args).join(', ')})`;
      case 'isfinite':  return `isFinite(${this.mapToString(args).join(', ')})`;
      case 'log':       return `log10(${this.mapToString(args).join(', ')})`;

      default: return super.visitFunction(node);
    }
  }

  protected visitQuery(node: Query, body: string[]): string {
    if (node._limitPerc) {
      throw new Error('LIMIT PERCENT is not supported.');
    }
    return super.visitQuery(node, body);
  }

  visitSetOperation(node: SetOperation): string {
    const upper = node.op.toUpperCase();
    if (upper.includes('BY NAME')) {
      throw new Error(`${upper} is not supported.`);
    }
    const op = upper === 'UNION' ? 'UNION DISTINCT' : node.op;
    const body = node.queries
      .map(query => `(${this.toString(query)})`)
      .join(` ${op} `);
    // ClickHouse applies trailing clauses to the last operand, not the set result.
    const wrap = node._with.length || node._orderby.length
      || node._limit != null || node._offset != null;
    return this.visitQuery(node, [wrap ? `SELECT * FROM (${body})` : body]);
  }

  visitSelectQuery(node: SelectQuery): string {
    // CH rejects a SELECT when an alias shares a name with a source column
    // referenced bare in GROUP BY / ORDER BY / HAVING. Rename each aliased
    // projection to a fresh placeholder so no inner alias collides with a
    // source column, then rename back in an outer SELECT so callers still
    // see the original names. Zipped UNNESTs always take this path, as their
    // lists could otherwise resolve to same-named aliases.
    const select = zipUnnests(this, node);
    if (!select && !hasAliasCollision(node)) return super.visitSelectQuery(node);
    if (node._select.some(sel => isStarRef(sel.expr))) {
      throw new Error(
        'Star projections cannot be combined with shadowing aliases or multiple UNNESTs.'
      );
    }

    const inner = node.clone();
    inner._select = [];
    const placeholders = new Map<string, string>();
    const projections: string[] = [];
    (select ?? node._select).forEach(({ expr, alias }, i) => {
      const placeholder = `__clickhouse_alias_${i}`;
      inner._select.push(new SelectClauseNode(expr, placeholder));
      placeholders.set(alias, placeholder);
      projections.push(
        `${quoteIdentifier(placeholder)} AS ${quoteIdentifier(alias)}`
      );
    });
    inner._orderby = node._orderby.map(item => orderByPlaceholder(item, placeholders));
    // CH drops ORDER BY keys after the GROUP BY keys, despite arrayJoin rows.
    const settings = select && node._groupby.length && node._orderby.length
      ? ' SETTINGS optimize_truncate_order_by_after_group_by_keys = 0'
      : '';
    return `SELECT ${projections.join(', ')} FROM (${super.visitSelectQuery(inner)}${settings})`;
  }

  visitFromClause(node: FromClauseNode): string {
    if (node.withOrdinality) {
      throw new Error('WITH ORDINALITY is not supported.');
    }
    return super.visitFromClause(node);
  }

  visitJoinClause(node: JoinNode): string {
    if (node.joinVariant === 'POSITIONAL') {
      throw new Error('Positional joins are not supported.');
    }
    if (node.joinVariant === 'NEAREST') {
      throw new Error('NEAREST joins are not supported.');
    }
    if (isJoinByType(node.joinType)) {
      throw new Error(`${node.joinType} joins are not supported.`);
    }
    if (node.joinVariant === 'ASOF' && !['INNER', 'LEFT'].includes(node.joinType)) {
      throw new Error(`ASOF ${node.joinType} joins are not supported.`);
    }
    return super.visitJoinClause(node);
  }

  visitWithClause(node: WithClauseNode): string {
    if (node.usingKey?.length) {
      throw new Error('USING KEY is not supported.');
    }
    return super.visitWithClause(node);
  }

  visitWindowFrame(node: WindowFrameNode): string {
    if (node.frameType === 'GROUPS') {
      throw new Error('GROUPS window frames are not supported.');
    }
    if (node.exclude) {
      throw new Error('Window frame EXCLUDE is not supported.');
    }
    return super.visitWindowFrame(node);
  }

  visitWindowFunction(node: WindowFunctionNode): string {
    unqualified(node);
    const { name, args, ignoreNulls, order } = node;
    if (order.length) {
      throw new Error('Window function argument ordering is not supported.');
    }
    const values = this.mapToString(args);
    const key = name.toLowerCase();
    const nullDefault = args.length < 3
      || (args[2]?.type === LITERAL && (args[2] as LiteralNode).value == null);
    if (key === 'nth_value' || (['lag', 'lead'].includes(key) && nullDefault)) {
      values[0] = `toNullable(${values[0]})`;
    }
    const call = `${name}(${values.join(', ')})`;
    if (ignoreNulls) return `${call} IGNORE NULLS`;
    if (key === 'first_value' || key === 'last_value') return `${call} RESPECT NULLS`;
    return call;
  }

  jsType(type: string): JSType {
    switch (type) {
      case 'UInt8':
      case 'UInt16':
      case 'UInt32':
      case 'UInt64':
      case 'UInt128':
      case 'UInt256':
      case 'Int8':
      case 'Int16':
      case 'Int32':
      case 'Int64':
      case 'Int128':
      case 'Int256':
      case 'Float32':
      case 'Float64':
      case 'DOUBLE':
        return 'number';
      case 'Date':
      case 'Date32':
      case 'DateTime':
        return 'date';
      case 'Bool':
        return 'boolean';
      case 'String':
      case 'UUID':
      case 'IPv4':
      case 'IPv6':
      case 'JSON':
        return 'string';
      case 'Point':
      case 'Ring':
      case 'Polygon':
      case 'MultiPolygon':
        return 'object';
      default:
        if (type.startsWith('Nullable(') || type.startsWith('LowCardinality(')) {
          return this.jsType(type.slice(type.indexOf('(') + 1, -1));
        }
        if (type.startsWith('Decimal')) return 'number';
        if (type.startsWith('DateTime')) return 'date';
        if (type.startsWith('FixedString')) return 'string';
        if (type.startsWith('Enum')) return 'string';
        if (type.startsWith('Array(')) return 'array';
        if (type.startsWith('Tuple(') || type.startsWith('Map(')) return 'object';
        throw new Error(`Unsupported type: ${type}`);
    }
  }

  normalizeDescribeResult(rows: unknown[]): ColumnDescription[] {
    return (rows as { name: string; type: string }[]).map(row => ({
      column_name: row.name,
      column_type: row.type,
      null: row.type.startsWith('Nullable(') ? 'YES' : 'NO'
    }));
  }
}

// An integer literal that does not fit in 64 bits is read as a Float64.
function bigintToSQL(value: bigint): string {
  if (value >= -(2n ** 63n) && value < 2n ** 64n) return `${value}`;
  if (value >= -(2n ** 127n) && value < 2n ** 127n) return `toInt128('${value}')`;
  if (value >= -(2n ** 255n) && value < 2n ** 255n) return `toInt256('${value}')`;
  if (value >= 0n && value < 2n ** 256n) return `toUInt256('${value}')`;
  throw new Error(`Integer is out of range for ClickHouse: ${value}`);
}

// A literal with a decimal point is read as a Float64, so parse the digits as a Decimal.
function decimalToSQL(value: Decimal): string {
  const [, sign, whole, fraction = ''] = value.text.match(/^([+-]?)0*(\d*)\.?(\d*)$/)!;
  const precision = Math.max(1, whole.length + fraction.length);
  if (precision > 76) {
    throw new Error(`Decimal has more than 76 digits, the most ClickHouse supports: ${value}`);
  }
  const digits = `${sign === '-' ? '-' : ''}${whole || '0'}${fraction ? `.${fraction}` : ''}`;
  return `CAST('${digits}' AS Decimal(${precision}, ${fraction.length}))`;
}

const INTEGER_TYPE = /^U?(INT(EGER|\d+)?|TINYINT|SMALLINT|BIGINT|HUGEINT)$/i;

function isWholeOrString(expr: ExprNode): boolean {
  if (expr instanceof LiteralNode) {
    return typeof expr.value === 'string' || Number.isInteger(expr.value);
  }
  return expr instanceof FunctionNode && expr.args.length === 1
    && ['floor', 'ceil', 'round', 'trunc'].includes(expr.name.toLowerCase());
}

const NOT_NULL_ON_EMPTY = new Set(['count', 'uniq', 'entropy', 'grouparray', 'topk', 'array_agg']);

function hasAliasCollision(node: SelectQuery): boolean {
  const aliases = new Set(node._select
    .filter(sel => sel.alias && !isStarRef(sel.expr))
    .map(sel => sel.alias));
  if (aliases.size === 0) return false;
  let foundCollision = false;
  const clauses = [...node._groupby, ...node._orderby, ...node._having];
  for (const clause of clauses) {
    walk(clause, n => {
      if (isColumnRef(n) && !n.table && aliases.has(n.column)) {
        foundCollision = true;
        return -1;
      }
    });
    if (foundCollision) break;
  }
  return foundCollision;
}

// DuckDB binds only a bare ORDER BY name, not one in an expression, to an alias.
function orderByPlaceholder(item: ExprNode, placeholders: Map<string, string>): ExprNode {
  const expr = item instanceof OrderByNode ? item.expr : item;
  const placeholder = isColumnRef(expr) && !expr.table && placeholders.get(expr.column);
  if (!placeholder) return item;
  const ref = new ColumnNameRefNode(placeholder);
  return item instanceof OrderByNode ? new OrderByNode(ref, item.desc, item.nullsFirst) : ref;
}

const ZIPPED_UNNEST = '__clickhouse_unnest';

// DuckDB expands multiple UNNESTs in parallel; CH takes their cross product.
// arrayZipUnaligned pads like DuckDB but rejects nested element types.
function zipUnnests(visitor: SQLCodeGenerator, node: SelectQuery): SelectClauseNode[] | undefined {
  const unnests = collectUnnests(node._select.map(sel => sel.expr));
  const keys = unnests.map(u => visitor.toString(u.expr));
  const distinct = [...new Set(keys)];
  if (distinct.length < 2) return;
  const { _where, _groupby, _having, _qualify, _orderby } = node;
  if (collectUnnests([..._where, ..._groupby, ..._having, ..._qualify, ..._orderby]).length) {
    throw new Error('UNNEST outside the select list cannot be combined with multiple UNNESTs.');
  }
  if (unnests.some(u => u.recursive || u.maxDepth > 0)) {
    throw new Error('Recursive UNNEST is not supported.');
  }

  const lists = distinct.map(key => unnests[keys.indexOf(key)].expr);
  const [first] = lists;
  const aligned = first instanceof ListNode && lists.every(list =>
    list instanceof ListNode && list.values.length === first.values.length);
  const zip = new FunctionNode(aligned ? 'arrayZip' : 'arrayZipUnaligned', lists);
  const map = new Map<ExprNode, ExprNode>(unnests.map((u, i) => {
    const index = distinct.indexOf(keys[i]);
    return [u, new FunctionNode('tupleElement', [
      i === 0
        ? sql`arrayJoin(${zip}) AS ${quoteIdentifier(ZIPPED_UNNEST)}`
        : new ColumnNameRefNode(ZIPPED_UNNEST),
      new LiteralNode(index + 1)
    ])];
  }));
  return node._select.map(sel => new SelectClauseNode(rewrite(sel.expr, map)!, sel.alias));
}

function collectUnnests(exprs: ExprNode[]): UnnestNode[] {
  const unnests = new Set<UnnestNode>();
  for (const expr of exprs) {
    walk(expr, n => {
      if (isQuery(n)) return 1;
      if (n instanceof UnnestNode) {
        unnests.add(n);
        return 1;
      }
    });
  }
  return [...unnests];
}

export const clickHouseCodeGenerator = new ClickHouseCodeGenerator();

/**
 * Throw an error if a function name is qualified by a catalog or schema.
 * ClickHouse functions have no qualified names.
 */
function unqualified(node: AggregateNode | FunctionNode | WindowFunctionNode) {
  if (node.qualifier?.length) {
    throw new Error(`Qualified function names are not supported: ${[...node.qualifier, node.name].join('.')}.`);
  }
}
