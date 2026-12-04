import { describe, it, assert } from 'vitest';

import { ASTVisitor } from '../src/visit/visitor.js';

describe('ASTVisitor', () => {
  it('supports direct initialization', () => {
    const visitor = new ASTVisitor();
    assert.instanceOf(visitor, ASTVisitor);
  });
});
