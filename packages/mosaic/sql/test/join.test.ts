import { expect, describe, it } from 'vitest';
import { abs, asof_join, asTableRef, clickHouseCodeGenerator, collectColumns, column, cross_join, deepClone, eq, from, FromClauseNode, join, JoinNode, nearest_join, positional_join, sub, walk } from '../src/index.js';
import { FROM_CLAUSE, JOIN_CLAUSE, TABLE_REF } from '../src/constants.js';
import { validateQuery } from './util/validate.js';

/** Validate a join clause fragment by wrapping it in a SELECT. */
async function validateJoin(clause: JoinNode, expected: string) {
  const query = `SELECT * FROM ${clause}`;
  expect(query).toBe(`SELECT * FROM ${expected}`);
  await validateQuery(query);
}

describe('Join functions', () => {
  it('include join', async () => {
    // natural joins
    await validateJoin(join('t1', 't2'), '"t1" NATURAL JOIN "t2"');

    await validateJoin(join('t1', 't2', { type: 'INNER' }), '"t1" NATURAL JOIN "t2"');
    await validateJoin(join('t1', 't2', { type: 'RIGHT' }), '"t1" NATURAL RIGHT JOIN "t2"');
    await validateJoin(join('t1', 't2', { type: 'FULL' }), '"t1" NATURAL FULL JOIN "t2"');
    await validateJoin(join('t1', 't2', { type: 'LEFT' }), '"t1" NATURAL LEFT JOIN "t2"');
    await validateJoin(join('t1', 't2', { type: 'SEMI' }), '"t1" NATURAL SEMI JOIN "t2"');
    await validateJoin(join('t1', 't2', { type: 'ANTI' }), '"t1" NATURAL ANTI JOIN "t2"');

    // regular joins
    const on = eq(column('num1', 't1'), column('num2', 't2'));
    await validateJoin(join('t1', 't2', { on }), '"t1" JOIN "t2" ON ("t1"."num1" = "t2"."num2")');
    await validateJoin(join('t1', 't2', { type: 'INNER', on }), '"t1" JOIN "t2" ON ("t1"."num1" = "t2"."num2")');
    await validateJoin(join('t1', 't2', { type: 'RIGHT', on }), '"t1" RIGHT JOIN "t2" ON ("t1"."num1" = "t2"."num2")');
    await validateJoin(join('t1', 't2', { type: 'LEFT', on }), '"t1" LEFT JOIN "t2" ON ("t1"."num1" = "t2"."num2")');
    await validateJoin(join('t1', 't2', { type: 'FULL', on }), '"t1" FULL JOIN "t2" ON ("t1"."num1" = "t2"."num2")');
    await validateJoin(join('t1', 't2', { type: 'SEMI', on }), '"t1" SEMI JOIN "t2" ON ("t1"."num1" = "t2"."num2")');
    await validateJoin(join('t1', 't2', { type: 'ANTI', on }), '"t1" ANTI JOIN "t2" ON ("t1"."num1" = "t2"."num2")');
    const using = ['num1'];
    await validateJoin(join('t1', 't2', { using }), '"t1" JOIN "t2" USING ("num1")');
    await validateJoin(join('t1', 't2', { type: 'INNER', using }), '"t1" JOIN "t2" USING ("num1")');
    await validateJoin(join('t1', 't2', { type: 'RIGHT', using }), '"t1" RIGHT JOIN "t2" USING ("num1")');
    await validateJoin(join('t1', 't2', { type: 'LEFT', using }), '"t1" LEFT JOIN "t2" USING ("num1")');
    await validateJoin(join('t1', 't2', { type: 'FULL', using }), '"t1" FULL JOIN "t2" USING ("num1")');
    await validateJoin(join('t1', 't2', { type: 'SEMI', using }), '"t1" SEMI JOIN "t2" USING ("num1")');
    await validateJoin(join('t1', 't2', { type: 'ANTI', using }), '"t1" ANTI JOIN "t2" USING ("num1")');

    // redundant aliases on schema-qualified operands are not serialized
    expect(String(join(['s', 't1'], 't2'))).toBe('"s"."t1" NATURAL JOIN "t2"');

    // handles from clauses
    const X = from('t1').as('X');
    const Y = from('t2').as('Y');
    await validateJoin(join(X, Y, { using }), '"t1" AS "X" JOIN "t2" AS "Y" USING ("num1")');
    await validateJoin(join(X, Y, { on: eq(column('num1', 'X'), column('num1', 'Y')) }), '"t1" AS "X" JOIN "t2" AS "Y" ON ("X"."num1" = "Y"."num1")');

    // throw on double condition
    expect(() => join('t1', 't2', { on, using })).toThrow();
  });

  it('include cross_join', async () => {
    await validateJoin(cross_join('t1', 't2'), '"t1" CROSS JOIN "t2"');
  });

  it('include positional_join', async () => {
    await validateJoin(positional_join('t1', 't2'), '"t1" POSITIONAL JOIN "t2"');
  });

  it('include asof_join', async () => {
    const using = ['num1', 'num2'];
    await validateJoin(asof_join('t1', 't2', { using }), '"t1" ASOF JOIN "t2" USING ("num1", "num2")');
    await validateJoin(asof_join('t1', 't2', { type: 'INNER', using }), '"t1" ASOF JOIN "t2" USING ("num1", "num2")');
    await validateJoin(asof_join('t1', 't2', { type: 'RIGHT', using }), '"t1" ASOF RIGHT JOIN "t2" USING ("num1", "num2")');
    await validateJoin(asof_join('t1', 't2', { type: 'LEFT', using }), '"t1" ASOF LEFT JOIN "t2" USING ("num1", "num2")');
    await validateJoin(asof_join('t1', 't2', { type: 'FULL', using }), '"t1" ASOF FULL JOIN "t2" USING ("num1", "num2")');
    await validateJoin(asof_join('t1', 't2', { type: 'SEMI', using }), '"t1" ASOF SEMI JOIN "t2" USING ("num1", "num2")');
    await validateJoin(asof_join('t1', 't2', { type: 'ANTI', using }), '"t1" ASOF ANTI JOIN "t2" USING ("num1", "num2")');

    // throw on missing condition
    expect(() => asof_join('t1', 't2', { type: 'RIGHT' })).toThrow();
  });

  it('parenthesize a join on the right side of a join', async () => {
    const on = eq(column('num1', 'a'), column('num1', 'b'));
    const a = new FromClauseNode(asTableRef('t1')!, 'a');
    const b = new FromClauseNode(asTableRef('t2')!, 'b');
    const inner = '"t1" AS "a" FULL JOIN "t2" AS "b" ON ("a"."num1" = "b"."num1")';
    await validateJoin(
      cross_join('t1', join(a, b, { type: 'FULL', on })),
      `"t1" CROSS JOIN (${inner})`
    );
    await validateJoin(
      cross_join('t1', new FromClauseNode(join(a, b, { type: 'FULL', on }))),
      `"t1" CROSS JOIN (${inner})`
    );
    // joins group to the left
    await validateJoin(
      cross_join(join(a, b, { type: 'FULL', on }), 't1'),
      `${inner} CROSS JOIN "t1"`
    );
  });

  it('parenthesize a join given an alias', async () => {
    const using = ['num1'];
    await validateJoin(
      new FromClauseNode(join('t1', 't2', { using }), 'j') as unknown as JoinNode,
      '("t1" JOIN "t2" USING ("num1")) AS "j"'
    );
  });

  it('include join types written BY (TYPE)', async () => {
    const on = eq(column('num1', 't1'), column('num1', 't2'));
    for (const type of ['MARK', 'SINGLE', 'RIGHT_SEMI', 'RIGHT_ANTI'] as const) {
      await validateJoin(
        join('t1', 't2', { type, on }),
        `"t1" JOIN BY (TYPE ${type}) "t2" ON ("t1"."num1" = "t2"."num1")`
      );
    }
    expect(() => clickHouseCodeGenerator.toString(join('t1', 't2', { type: 'MARK', on })))
      .toThrow(/MARK joins/);
  });

  it('include nearest_join', async () => {
    const dist = abs(sub(column('num1', 't1'), column('num1', 't2')));
    const d = 'abs(("t1"."num1" - "t2"."num1"))';
    await validateJoin(nearest_join('t1', 't2', dist), `"t1" JOIN "t2" NEAREST 1 BY DISTANCE ${d}`);
    await validateJoin(
      nearest_join('t1', 't2', dist, { type: 'LEFT', count: 3 }),
      `"t1" LEFT JOIN "t2" NEAREST 3 BY DISTANCE ${d}`
    );
    await validateJoin(
      nearest_join('t1', 't2', dist, { similarity: true, approximate: true, count: 2 }),
      `"t1" JOIN "t2" APPROX NEAREST 2 BY SIMILARITY ${d}`
    );
    const node = nearest_join('t1', 't2', dist);
    expect(node).toBeInstanceOf(JoinNode);
    expect(node.joinVariant).toBe('NEAREST');
    // the ranking expression is part of the tree
    expect(collectColumns(node).map(c => `${c}`)).toStrictEqual(['"t1"."num1"', '"t2"."num1"']);
    expect(`${deepClone(node)}`).toBe(`${node}`);
    expect(() => clickHouseCodeGenerator.toString(node)).toThrow(/NEAREST joins/);
  });

  it('are walkable', () => {
    expect(() => walk(
      join('t1', 't2'),
      (x) => {
        if (x.type !== JOIN_CLAUSE && x.type !== FROM_CLAUSE && x.type !== TABLE_REF) {
          throw new Error('Unexpected node type.');
        }
      }
    )).not.toThrow();
  });
});
