import { type AggregateNode, aggregateNames } from '../ast/aggregate.js';
import type { ColumnsNode } from '../ast/columns.js';
import { type ColumnRefNode, ColumnNameRefNode } from '../ast/column-ref.js';
import type { FragmentNode } from '../ast/fragment.js';
import type { LiteralNode } from '../ast/literal.js';
import type { ListNode } from '../ast/list.js';
import type { SQLNode } from '../ast/node.js';
import type { ParamNode } from '../ast/param.js';
import { StarNode } from '../ast/star.js';
import { AGGREGATE, COLUMN_PARAM, COLUMN_REF, COLUMNS, FRAGMENT, LIST, LITERAL, PARAM, POSITIONAL_REF, SCALAR_SUBQUERY, VERBATIM, WINDOW } from '../constants.js';
import type { ParamLike } from '../types.js';
import { walk } from './walk.js';

// regexp to match valid aggregate function names
const aggrRegExp = new RegExp(`^(${aggregateNames.join('|')})$`);

// regexp to tokenize sql text into quoted strings, function calls, and parens
const tokenRegExp = /\\'|\\"|"(?:\\"|[^"])*"|'(?:\\'|[^'])*'|\b(\w+)\s*\(|[()]/g;

// regexp to match comments, along with quoted strings that may contain "--"
const commentRegExp = /"[^"]*"|'[^']*'|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;

// sticky regexps to inspect the text that follows a paren
const subqueryRegExp = /\s*(?:select|with)\b/y;
const windowRegExp = /\s*over(?:\s*\(|\s+[\w"])/y;
const modifierRegExp = /\s*(?:filter|within\s+group)\s*\(/y;

function matchesAt(regexp: RegExp, s: string, index: number) {
  regexp.lastIndex = index;
  return regexp.test(s);
}

/**
 * Scan SQL text for aggregate and window function calls, ignoring the
 * content of subqueries. An aggregate function called as a window function
 * is not an aggregate, but aggregates within its arguments or window
 * definition are.
 */
function scanText(text: string) {
  const s = text.toLowerCase()
    .replace(commentRegExp, m => /^['"]/.test(m) ? m : ' ');
  const calls: boolean[] = []; // open parens, true if an aggregate call
  let aggregate = false;
  let window = false;
  let modifier = false;
  let subquery = 0;

  for (const match of s.matchAll(tokenRegExp)) {
    const [token, name] = match;
    const end = match.index + token.length;
    if (token.endsWith('(')) {
      if (subquery || matchesAt(subqueryRegExp, s, end)) {
        ++subquery;
      } else {
        calls.push(modifier || aggrRegExp.test(name));
      }
      modifier = false;
    } else if (token === ')') {
      if (subquery) {
        --subquery;
        continue;
      }
      const isAggregate = calls.pop();
      if (matchesAt(windowRegExp, s, end)) {
        window = true;
      } else if (isAggregate) {
        modifier = matchesAt(modifierRegExp, s, end);
        aggregate ||= !modifier;
      }
    }
  }
  return { aggregate: aggregate || calls.includes(true), window };
}

// fragment text with a stand-in for each interpolated expression
function verbatimText(node: SQLNode): string {
  return node.type === FRAGMENT ? (node as FragmentNode).spans.map(verbatimText).join('')
    : node.type === VERBATIM ? `${node}`
    : '0';
}

function textAggregates(node: SQLNode): number {
  if (!scanText(`${node}`).aggregate) return 0;
  if (scanText(verbatimText(node)).aggregate) return 2;
  return (node as FragmentNode).spans.reduce((agg, span) => agg | isAggregateExpression(span), 0);
}

/**
 * Indicate if the input AST contains an aggregate expression.
 * The string content of verbatim nodes is analyzed to try to identify
 * unparsed aggregate functions calls within SQL strings.
 * @param root The root of the AST to search.
 * @returns Return 0 if no aggregate functions are found.
 *  Sets bit 1 if an AggregateFunction instance is found.
 *  Sets bit 2 if an aggregate embedded in verbatim text is found.
 */
export function isAggregateExpression(root: SQLNode): number {
  let agg = 0;
  walk(root, (node, parent) => {
    switch (node.type) {
      case AGGREGATE:
        if (parent?.type === WINDOW) break;
        agg |= 1;
        return -1;
      case FRAGMENT:
      case VERBATIM:
        agg |= textAggregates(node);
        return 1; // don't recurse
      case SCALAR_SUBQUERY:
        return 1; // don't recurse
    }
  });
  return agg;
}

/**
 * Indicate if the input AST contains a window function expression.
 * The string content of verbatim nodes is analyzed to try to identify
 * unparsed window function calls within SQL strings. Window functions
 * within scalar subqueries are ignored.
 * @param root The root of the AST to search.
 */
export function isWindowExpression(root: SQLNode): boolean {
  let found = false;
  walk(root, node => {
    switch (node.type) {
      case WINDOW:
        found = true;
        return -1;
      case FRAGMENT:
      case VERBATIM:
        found ||= scanText(`${node}`).window;
        return 1;
      case SCALAR_SUBQUERY:
        return 1;
    }
  });
  return found;
}

/**
 * Collect all aggregate function nodes.
 * @param root The root of the AST to search.
 */
export function collectAggregates(root: SQLNode) {
  const aggs = new Set<AggregateNode>();
  walk(root, (node, parent) => {
    if (node.type === AGGREGATE && parent?.type !== WINDOW) {
      aggs.add(node as AggregateNode);
    } else if (node.type === SCALAR_SUBQUERY) {
      return 1; // don't recurse
    }
  });
  return Array.from(aggs);
}

/**
 * Collect all unique column references.
 * Multiple references to the same column are de-duplicated, even if
 * they are not object-equal node instances.
 * COLUMNS expressions with a list of names contribute those columns;
 * regular expression and lambda selectors contribute a '*' column reference.
 * Positional references (#n) also contribute a '*' column reference.
 * Star expressions contribute themselves and any columns referenced by
 * REPLACE expressions, but not EXCLUDE or RENAME columns.
 * @param root The root of the AST to search.
 */
export function collectColumns(root: SQLNode) {
  const cols: Record<string, ColumnRefNode> = {};
  const visit = (node: SQLNode): number | void => {
    if (node instanceof StarNode) {
      cols[`${node}`] = node;
      node.replace.forEach(c => walk(c, visit));
      return 1;
    } else if (node.type === COLUMN_REF || node.type === COLUMN_PARAM) {
       // key on string-coerced node
      cols[`${node}`] = (node as ColumnRefNode);
    } else if (node.type === COLUMNS) {
      for (const ref of selectedColumns(node as ColumnsNode)) {
        cols[`${ref}`] = ref;
      }
    } else if (node.type === POSITIONAL_REF) {
      cols['*'] = new ColumnNameRefNode('*');
    }
  };
  walk(root, visit);
  return Object.values(cols);
}

function selectedColumns({ selector }: ColumnsNode): ColumnRefNode[] {
  if (selector.type === COLUMN_REF) return [];
  const names = selector.type === LIST
    ? (selector as ListNode).values.map(v => v.type === LITERAL ? (v as LiteralNode).value : null)
    : [];
  return names.length && names.every(name => typeof name === 'string')
    ? names.map(name => new ColumnNameRefNode(name as string))
    : [new ColumnNameRefNode('*')];
}

/**
 * Collect all unique dynamic parameter instances.
 * @param root The root of the AST to search.
 */
export function collectParams(root: SQLNode) {
  const params = new Set<ParamLike>;
  walk(root, (node) => {
    if (node.type === PARAM) {
      params.add((node as ParamNode).param);
    }
  });
  return Array.from(params);
}
