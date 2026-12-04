import { describe, it, assert, expect } from 'vitest';

import type * as ast from '../src/ast/index.js';
import { parseSpec, type LineOptions, type SpecNode } from '../src/index.js';
import { ASTVisitor } from '../src/visit/visitor.js';

function specNode(
  fileType: 'csv' | 'json' | 'parquet',
  tableName: string = 'tbl',
  options: LineOptions = { x: 'column' },
): SpecNode {
  return parseSpec({
    data: { [tableName]: { file: `data.${fileType}`, type: fileType } },
    plot: [{ mark: 'line', data: { from: tableName }, ...options }],
  });
}

class TestVisitor extends ASTVisitor {
  protected seen: Map<string, number>;
  constructor() {
    super();
    this.seen = new Map();
  }

  collectSeen(): Record<string, number> {
    return Object.fromEntries(this.seen);
  }
  incrementSeen(name: string): void {
    const count = (this.seen.get(name) ?? 0) + 1;
    this.seen.set(name, count);
  }
  visitSpecNode(_node: ast.SpecNode): void {
    this.incrementSeen('SpecNode');
  }
  visitCSVDataNode(_node: ast.CSVDataNode): void {
    this.incrementSeen('CSVDataNode');
  }
  visitDataNode(_node: ast.DataNode): void {
    this.incrementSeen('DataNode');
  }
}

describe('ASTVisitor', () => {
  it('supports direct initialization', () => {
    const visitor = new ASTVisitor();
    assert.instanceOf(visitor, ASTVisitor);
  });
  it('traverses without optional overrides', () => {
    const visitor = new ASTVisitor();
    const root = specNode('csv');
    assert.doesNotThrow(() => visitor.traverse(root));
  });

  it('calls exact overrides', () => {
    const visitor = new TestVisitor();
    visitor.traverse(specNode('csv'));
    expect(visitor.collectSeen()).toEqual({ SpecNode: 1, CSVDataNode: 1 });
  });

  it('calls loose overrides', () => {
    const visitor = new TestVisitor();
    visitor.traverse(specNode('parquet'));
    expect(visitor.collectSeen()).toEqual({ SpecNode: 1, DataNode: 1 });
  });
});
