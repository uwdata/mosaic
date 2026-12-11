import { describe, it, expect } from 'vitest';
import { isTableRef } from '@uwdata/mosaic-sql';
import { InputNode, InstantiateContext, PlotFromNode, TableRefNode, astToESM, parseSpec, type ASTNode, type VConcat } from '../src/index.js';

const spec: VConcat = {
  vconcat: [
    { input: 'menu', from: ['schema', 'table'], column: 'foo' },
    {
      plot: [{
        mark: 'dot',
        data: { from: ['schema', 'table'], filterBy: '$sel' },
        x: 'a',
        y: 'b'
      }]
    }
  ]
};

function find<T extends ASTNode<unknown, unknown>>(
  node: object,
  test: (child: unknown) => child is T,
  seen = new Set<object>(),
): T | null {
  if (!node || typeof node !== 'object' || seen.has(node)) {
    return null;
  }
  seen.add(node);
  if (test(node)) return node;
  for (const key of Object.keys(node)) {
    const found = find(node[key], test, seen);
    if (found) return found;
  }
  return null;
}

describe('schema-qualified table references', () => {
  const ast = parseSpec(spec);
  const markData = find(ast, n => n instanceof PlotFromNode);
  const input = find(ast, n => n instanceof InputNode);
  const ctx = new InstantiateContext()

  it('parses array table names into table reference nodes', () => {
    expect(markData.table).toBeInstanceOf(TableRefNode);
    expect(input.options.options.from).toBeInstanceOf(TableRefNode);
  });

  it('round-trips the array through JSON', () => {
    expect(markData.toJSON()).toEqual({ from: ['schema', 'table'], filterBy: '$sel' });
    expect(input.toJSON()).toEqual(spec.vconcat[0]);
  });

  it('generates ESM code calling tableRef', () => {
    const esm = astToESM(ast);
    expect(esm).toContain('vg.from(vg.tableRef("schema", "table"), {filterBy: $sel})');
    expect(esm).toContain('vg.menu({from: vg.tableRef("schema", "table"), column: "foo"})');
  });

  it('instantiates a SQL table reference node', () => {
    const table = markData.table.instantiate(ctx);
    expect(isTableRef(table)).toBe(true);
    expect(String(table)).toBe('"schema"."table"');

    const { from } = input.options.instantiate(ctx);
    expect(isTableRef(from)).toBe(true);
    expect(String(from)).toBe('"schema"."table"');
  });
});
