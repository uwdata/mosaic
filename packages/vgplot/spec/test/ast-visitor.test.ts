// oxlint-disable no-magic-numbers
import { describe, it, assert, expect } from 'vitest';

import * as ast from '../src/ast/index.js';
import {
  parseSpec,
  type LineOptions,
  type PlotAttributes,
  type SpecHead,
  type SpecNode,
} from '../src/index.js';
import { ASTDescribe } from '../src/visit/describe/index.js';
import { getAstKeys } from '../src/visit/traversal.js';
import { ASTVisitor } from '../src/visit/visitor.js';

function specNode(
  fileType: 'csv' | 'json' | 'parquet',
  tableName: string = 'tbl',
  markOptions: LineOptions = { x: 'column' },
  specOrPlotOptions: Omit<SpecHead, '$schema' | 'data'> | PlotAttributes = {},
): SpecNode {
  return parseSpec({
    data: { [tableName]: { file: `data.${fileType}`, type: fileType } },
    plot: [{ mark: 'line', data: { from: tableName }, ...markOptions }],
    ...specOrPlotOptions,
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
    const seen = new TestVisitor().traverse(specNode('csv')).collectSeen();
    expect(seen).toEqual({ SpecNode: 1, CSVDataNode: 1 });
  });

  it('calls loose overrides', () => {
    const seen = new TestVisitor().traverse(specNode('parquet')).collectSeen();
    expect(seen).toEqual({ SpecNode: 1, DataNode: 1 });
  });
  // `name` is used exclusively for the name of the test
  // oxlint-disable-next-line no-unused-vars
  it.for(Object.entries(ast))('can iterate over $0', ([name, constructor]) => {
    assert.doesNotThrow(() => getAstKeys(constructor));
  });
});

describe('ASTDescribe', () => {
  const root = specNode(
    'parquet',
    'something',
    { x: { sql: 'day + 1' }, y: { avg: 'cases, ', orderby: 'day', rows: [-6, 0] } },
    {
      colorDomain: 'Fixed',
      width: 800,
      config: { extensions: 'spatial' },
      plotDefaults: { height: 600 },
    },
  );

  it('collects features into a structured representation', () => {
    const { sql, vgplot, inputs } = new ASTDescribe().traverse(root).collect();

    expect(inputs).toEqual({ names: new Set() });
    expect(sql).toEqual({
      hasExpression: true,
      transforms: {
        bin: new Set(),
        names: new Set(['avg']),
        options: new Set(['orderby', 'frame']),
      },
      data: { fileNames: new Set(['data.parquet']), origins: new Set(['parquet']) },
    });
    expect(vgplot).toEqual({
      parents: new Set(['plot']),
      plotAttributes: new Set(['colorDomain', 'width', 'height']),
      hasFixed: true,
      marks: new Set(['line']),
      interactors: new Set(),
      legends: { channels: new Set(), invoked: new Set() },
      spaces: { sizes: new Set(), names: new Set() },
    });
  });

  it('collects features into a flat string representation', () => {
    const tags = new ASTDescribe().traverse(root).asTags();
    const expectedTags: typeof tags = [
      'internal::file::data.parquet',
      'sql::expression',
      'sql::data::parquet',
      'sql::transform::avg',
      'sql::window::frame',
      'sql::window::orderby',
      'vgplot::fixed',
      'vgplot::plot',
      'vgplot::mark::line',
      'spec::extensions',
      'spec::plotDefaults',
    ];
    expect(tags).to.have.length(expectedTags.length, 'tags contain duplicate elements');
    expect(tags).to.have.same.members(expectedTags);
  });
});
