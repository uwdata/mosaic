import { describe, it, assert } from 'vitest';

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
});
