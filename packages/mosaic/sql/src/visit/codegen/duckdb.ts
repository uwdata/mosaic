import type {
  AggregateNode,
  ArrayTypeNode,
  CastNode,
  CollateNode,
  ColumnsNode,
  CreateQuery,
  CreateSchemaQuery,
  ExprNode,
  FieldNode,
  IntervalNode,
  LambdaNode,
  LambdaVarNode,
  NamedArgNode,
  PivotQuery,
  PlaceholderNode,
  PositionalRefNode,
  QuantifiedOpNode,
  SampleClauseNode,
  SliceNode,
  SubscriptNode,
  TypeFieldNode,
  TypeNode,
  UnnestNode,
  UnpackNode,
  WindowFunctionNode
} from '../../ast/index.js';
import { ARRAY_TYPE, COLUMN_PARAM, COLUMN_REF, FIELD, FUNCTION, LAMBDA_VAR, LIST, PLACEHOLDER, POSITIONAL_REF, SLICE, SUBSCRIPT, TYPE, TYPE_FIELD } from '../../constants.js';
import { CALLABLE_ARGUMENT_COUNTS, NON_TYPE_KEYWORDS, RESERVED_KEYWORDS, TYPE_NAME_KEYWORDS, UNCALLABLE_KEYWORDS } from '../../util/keywords.js';
import { quoteIdentifier, quoteIfNeeded } from '../../util/string.js';
import { SQLDialectCodeGenerator, isQuery } from './dialect.js';
import type { SQLCodeGenerator } from './sql.js';
import type { ColumnDescription, JSType } from '../../types.js';

/**
 * DuckDB SQL dialect visitor for converting AST nodes to DuckDB-compatible SQL.
 */
export class DuckDBCodeGenerator extends SQLDialectCodeGenerator {
  protected dateTimeToSQL(timestamp: number): string {
    return `epoch_ms(${timestamp})`;
  }

  visitAggregate(node: AggregateNode): string {
    const { name, args, isDistinct, filter, order, qualifier, exportState } = node;
    const arg = [
      isDistinct ? 'DISTINCT' : '',
      args?.length ? this.mapToString(args).join(', ')
        : name.toLowerCase() === 'count' ? '*'
        : '',
      order.length ? `ORDER BY ${this.mapToString(order).join(', ')}` : ''
    ].filter(x => x).join(' ');
    const filt = filter ? ` FILTER (WHERE ${this.toString(filter)})` : '';
    const state = exportState ? ' EXPORT_STATE' : '';
    return `${this.functionName(name, args?.length ?? 0, qualifier)}(${arg})${filt}${state}`;
  }

  visitCast(node: CastNode): string {
    const { expr, cast, isTry } = node;
    const type = typeof cast === 'string' ? cast : this.toString(cast);
    return isTry
      ? `TRY_CAST(${this.toString(expr)} AS ${type})`
      : `(${this.toString(expr)})::${type}`;
  }

  visitType(node: TypeNode): string {
    const { name, args } = node;
    const last = name.length - 1;
    // UNION(a T) and TUPLE(T, U) are syntax, though as names they need quotes
    const syntax = last === 0
      && NESTED_TYPES.has(name[0].toUpperCase())
      && args.some(arg => TYPE_ARGUMENTS.has(arg.type));
    const names = name.map((part, i) => {
      return syntax || MULTI_WORD_TYPES.has(part.toUpperCase()) ? part
        : quoteIfNeeded(part, i < last ? isQualifierKeyword : word => NON_TYPE_KEYWORDS.has(word));
    });
    const type = names.join('.');
    return args.length ? `${type}(${this.mapToString(args).join(', ')})` : type;
  }

  visitTypeField(node: TypeFieldNode): string {
    const { name, dataType } = node;
    return `${quoteIdentifier(name)} ${this.toString(dataType)}`;
  }

  visitArrayType(node: ArrayTypeNode): string {
    const { element, size } = node;
    return `${this.toString(element)}[${size ? this.toString(size) : ''}]`;
  }

  visitField(node: FieldNode): string {
    const { expr, field } = node;
    // a field of a field or of a lambda variable reads as a path: x.a.b
    const target = expr.type === FIELD || expr.type === LAMBDA_VAR
      ? this.toString(expr)
      : `(${this.toString(expr)})`;
    return `${target}.${quoteIdentifier(field)}`;
  }

  visitCollate(node: CollateNode): string {
    const { expr, collation } = node;
    // a collation is one or more names joined by dots, as in NOCASE.NOACCENT
    const names = collation.split('.').map(name => quoteIfNeeded(name, isQualifierKeyword));
    return `${this.toString(expr)} COLLATE ${names.join('.')}`;
  }

  visitColumns(node: ColumnsNode): string {
    const { selector, unpack } = node;
    return `${unpack ? '*' : ''}COLUMNS(${this.toString(selector)})`;
  }

  visitCreateQuery(node: CreateQuery): string {
    const { name, query, replace, temp, view } = node;
    return 'CREATE'
      + (replace ? ' OR REPLACE ' : ' ')
      + (temp ? 'TEMP ' : '')
      + (view ? 'VIEW' : 'TABLE')
      + (replace ? ' ' : ' IF NOT EXISTS ')
      + this.toString(name) + ' AS ' + this.toString(query);
  }

  visitCreateSchemaQuery(node: CreateSchemaQuery): string {
    const { name, strict } = node;
    return 'CREATE SCHEMA '
      + (strict ? '' : 'IF NOT EXISTS ')
      + this.toString(name);
  }

  visitInterval(node: IntervalNode): string {
    const { steps, name } = node;
    // DuckDB rejects unquoted negative steps and truncates unquoted
    // fractional steps to an integer for units coarser than a second
    return `INTERVAL '${steps} ${name}'`;
  }

  visitLambda(node: LambdaNode): string {
    const { params, body } = node;
    return `lambda ${params.map(p => quoteIdentifier(p)).join(', ')}: ${this.toString(body)}`;
  }

  visitLambdaVar(node: LambdaVarNode): string {
    return quoteIdentifier(node.name);
  }

  visitNamedArg(node: NamedArgNode): string {
    const { name, expr } = node;
    return `${quoteIdentifier(name)} := ${this.toString(expr)}`;
  }

  visitPivotQuery(node: PivotQuery): string {
    const { source, _on, _in, _using, _groupby } = node;

    // a join or a pivot would read on into the clauses of this statement
    const ref = isQuery(source) || this.isBareJoinOrPivot(source)
      ? `(${this.toString(source)})`
      : this.toString(source);
    const sql: string[] = [];

    // PIVOT
    sql.push(`PIVOT ${ref}`);

    // ON
    if (_on.length) {
      sql.push(`ON ${this.mapToString(_on).join(', ')}`);
    }

    // IN
    if (_in.length) {
      sql.push(`IN (${this.mapToString(_in).join(', ')})`);
    }

    // USING
    if (_using.length) {
      // a name is written even if it is that of the column it names
      const using = _using.map(u => u.alias ? this.namedEntry(u) : this.toString(u.expr));
      sql.push(`USING ${using.join(', ')}`);
    }

    // GROUP BY
    if (_groupby.length) {
      sql.push(`GROUP BY ${this.mapToString(_groupby).join(', ')}`);
    }

    return this.visitQuery(node, sql);
  }

  visitPlaceholder(node: PlaceholderNode): string {
    const { param } = node;
    // a named parameter is quoted, as its name may be any text
    return `$${typeof param === 'number' ? param : quoteIdentifier(param)}`;
  }

  visitPositionalRef(node: PositionalRefNode): string {
    return `#${node.index}`;
  }

  visitQuantified(node: QuantifiedOpNode): string {
    const { op, expr, quantifier, subquery } = node;
    return `(${this.toString(expr)} ${op} ${quantifier} ${this.toString(subquery)})`;
  }

  visitSampleClause(node: SampleClauseNode): string {
    const { size, perc, method, seed } = node;
    const m = method ? `${method} ` : '';
    const s = seed != null ? ` REPEATABLE (${seed})` : '';
    return `${m}(${size}${perc ? '%' : ' ROWS'})${s}`;
  }

  visitSlice(node: SliceNode): string {
    const { expr, start, end, step } = node;
    const a = start ? this.toString(start) : '';
    const b = end ? this.toString(end) : step ? '-' : '';
    const c = step ? `:${this.toString(step)}` : '';
    return `${subscriptTarget(this, expr)}[${a}:${b}${c}]`;
  }

  visitSubscript(node: SubscriptNode): string {
    const { expr, index } = node;
    return `${subscriptTarget(this, expr)}[${this.toString(index)}]`;
  }

  visitUnpack(node: UnpackNode): string {
    return `UNPACK(${this.toString(node.expr)})`;
  }

  visitUnnest(node: UnnestNode): string {
    const { expr, recursive, maxDepth } = node;
    const args = [this.toString(expr)];

    if (recursive) {
      args.push('recursive := true');
    }
    if (maxDepth != null && maxDepth > 0) {
      args.push(`max_depth := ${maxDepth}`);
    }

    return `UNNEST(${args.join(', ')})`;
  }

  visitWindowFunction(node: WindowFunctionNode): string {
    const { name, args, ignoreNulls, order, qualifier } = node;
    const arg = [
      this.mapToString(args).join(', '),
      order.length ? `ORDER BY ${this.mapToString(order).join(', ')}` : '',
      ignoreNulls ? 'IGNORE NULLS' : ''
    ].filter(x => x).join(' ');
    return `${this.functionName(name, args.length, qualifier)}(${arg})`;
  }

  /**
   * Write the name of a function for a function call. A name that DuckDB
   * can not read unquoted is put in double quotes: one that is not a plain
   * identifier, such as an operator, or a keyword that can not begin a
   * function call, such as "position". The name is one part, so a dot in
   * it is part of the name. A qualifier gives the catalog and schema,
   * which are written before the name, as in main.my_macro.
   * @param name The function name.
   * @param argCount The number of arguments of the call.
   * @param qualifier The catalog and schema that qualify the name, if any.
   */
  protected functionName(name: string, argCount: number, qualifier: string[] = []): string {
    const parts = [...qualifier, name];
    const last = parts.length - 1;
    return parts.map((part, i) => quoteIfNeeded(part, i < last ? isQualifierKeyword : word => {
      // SUBSTRING and the like are plain calls only given arguments
      const counts = CALLABLE_ARGUMENT_COUNTS.get(word);
      return counts
        ? argCount < counts[0] || argCount > counts[1]
        : UNCALLABLE_KEYWORDS.has(word);
    })).join('.');
  }

  jsType(type: string): JSType {
    switch (type) {
      case '"NULL"':
        return 'null';
      case 'BIGINT':
      case 'HUGEINT':
      case 'INTEGER':
      case 'SMALLINT':
      case 'TINYINT':
      case 'UBIGINT':
      case 'UINTEGER':
      case 'USMALLINT':
      case 'UTINYINT':
      case 'DOUBLE':
      case 'FLOAT':
      case 'REAL':
        return 'number';
      case 'DATE':
      case 'TIMESTAMP':
      case 'TIMESTAMPTZ':
      case 'TIMESTAMP WITH TIME ZONE':
      case 'TIME':
      case 'TIMESTAMP_S':
      case 'TIMESTAMP_MS':
      case 'TIMESTAMP_NS':
      case 'TIMESTAMPTZ_NS':
        return 'date';
      case 'BOOLEAN':
        return 'boolean';
      case 'VARCHAR':
      case 'UUID':
      case 'JSON':
        return 'string';
      case 'ARRAY':
      case 'LIST':
        return 'array';
      case 'BLOB':
      case 'STRUCT':
      case 'MAP':
      case 'GEOMETRY':
        return 'object';
      default:
        if (type.startsWith('ENUM')) return 'string';
        if (type.startsWith('DECIMAL')) return 'number';
        if (type.startsWith('STRUCT') || type.startsWith('MAP')) return 'object';
        if (type.endsWith(']')) return 'array';
        throw new Error(`Unsupported type: ${type}`);
    }
  }

  normalizeDescribeResult(rows: unknown[]): ColumnDescription[] {
    return rows as ColumnDescription[];
  }
}

const TYPE_ARGUMENTS = new Set([ARRAY_TYPE, TYPE, TYPE_FIELD]);

const NESTED_TYPES = new Set(['MAP', 'STRUCT', 'TUPLE', 'UNION']);

/** Type names of more than one word, which are written without quotes. */
const MULTI_WORD_TYPES = new Set([
  'BIT VARYING',
  'CHAR VARYING',
  'CHARACTER VARYING',
  'DOUBLE PRECISION',
  'NATIONAL CHAR',
  'NATIONAL CHAR VARYING',
  'NATIONAL CHARACTER',
  'NATIONAL CHARACTER VARYING',
  'TIME WITH TIME ZONE',
  'TIME WITHOUT TIME ZONE',
  'TIMESTAMP WITH TIME ZONE',
  'TIMESTAMP WITHOUT TIME ZONE'
]);

/** Indicate if a keyword needs quotes to name a catalog, schema or collation. */
function isQualifierKeyword(word: string) {
  return RESERVED_KEYWORDS.has(word) || TYPE_NAME_KEYWORDS.has(word);
}

const SUBSCRIPTABLE = new Set([COLUMN_PARAM, COLUMN_REF, FIELD, FUNCTION, LAMBDA_VAR, LIST, PLACEHOLDER, POSITIONAL_REF, SLICE, SUBSCRIPT]);

function subscriptTarget(visitor: SQLCodeGenerator, expr: ExprNode) {
  const s = visitor.toString(expr);
  return SUBSCRIPTABLE.has(expr.type) ? s : `(${s})`;
}

// Create a default DuckDB visitor instance for convenience
export const duckDBCodeGenerator = new DuckDBCodeGenerator();
