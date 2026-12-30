import { describe, it, assert, expectTypeOf, expect } from 'vitest';

import { Param, Selection } from '../src/index.js';

/** A visible marker for test failures. */
const XFAIL = { fails: true } as const;

describe('Param', () => {
  it('can update scalar', () => {
    const init = 1;
    const updated = 2;
    const param = new Param(init);

    const got1 = param.value;
    assert.equal(got1, init);

    param.update(init);
    const got2 = param.value;
    assert.equal(got2, init);

    param.update(updated);
    const got3 = param.value;
    assert.equal(got3, updated);

    param.update(2);
    const got4 = param.value;
    assert.equal(got4, updated);
  });

  it('rejects invalid update types', () => {
    const param = Param.value('hello');
    // NOTE: Errors === good

    // @ts-expect-error 'number' is not assignable to parameter of type 'string'.
    param.update(123);

    // @ts-expect-error 'null' is not assignable to parameter of type 'string'.
    param.update(null);

    // @ts-expect-error 'undefined' is not assignable to parameter of type 'string'.
    param.update(undefined);

    // @ts-expect-error 'boolean' is not assignable to parameter of type 'string'.
    param.update(false);

    // @ts-expect-error 'bigint' is not assignable to parameter of type 'string'.
    param.update(123n);

    // @ts-expect-error 'number[]' is not assignable to parameter of type 'string'.
    param.update([5, 6, 7]);

    // @ts-expect-error '{ force: boolean; }' is not assignable to parameter of type 'string'.
    param.update({ force: true });
  });

  it('can be updated with own value', () => {
    const param = new Param(true);

    // NOTE: Errors === bad
    // @ts-expect-error This expression is not callable.
    expectTypeOf(param.value).toBeBoolean();
    // @ts-expect-error 'boolean | undefined' is not assignable to parameter of type 'boolean'
    param.update(param.value);

    // These should not be required
    assert.isDefined(param.value);
    assert.isBoolean(param.value);
    param.update(param.value);

    // And with one more ignore ...
    // @ts-expect-error 'undefined' is not assignable to parameter of type 'boolean'
    param.update(undefined);
    const { value } = param;

    // We can now produce runtime errors that the compiler cannot see
    assert.throws(() => value.valueOf());
  });

  it('handles undefined unknown', () => {
    const param = new Param();
    const initUndefined = param.value;
    assert.isUndefined(initUndefined);
    param.update(10);
    // Since this is `unknown`, we can't do anything useful with the result
    const late = param.value;

    // @ts-expect-error 'late' is of type 'unknown'
    const result = 5 + late;
    assert.isNumber(result);
    assert.strictEqual(result, 15);

    // Some should warn but we have `Param<unknown>`
    param.update(initUndefined);
    param.update('i could be anything');
    param.update(param);
    param.update(null);
    param.update(undefined);
    param.update(false);
    param.update(123n);
    param.update([5, 6, 7]);
    param.update({ force: true });
  });

  it('handles undefined known', () => {
    const param = new Param<number>();
    const initUndefined = param.value;
    // Can't update with the value already there?
    // @ts-expect-error 'number | undefined' is not assignable to parameter of type 'number'.
    param.update(initUndefined);
    assert.isUndefined(initUndefined);
    param.update(10);
    const late = param.value;

    // NOTE: Errors === bad
    // @ts-expect-error 'late' is possibly 'undefined'
    const result = 5 + late;
    assert.isNumber(result);
    assert.strictEqual(result, 15);

    // NOTE: Errors === good
    // @ts-expect-error 'string' is not assignable to parameter of type 'number'
    param.update('i could be anything');
    // @ts-expect-error 'Param<number>' is not assignable to parameter of type 'number'
    param.update(param);
    // @ts-expect-error 'null' is not assignable to parameter of type 'number'
    param.update(null);
    // @ts-expect-error 'undefined' is not assignable to parameter of type 'number'
    param.update(undefined);
    // @ts-expect-error 'boolean' is not assignable to parameter of type 'number'
    param.update(false);
    // @ts-expect-error 'bigint' is not assignable to parameter of type 'number'
    param.update(123n);
    // @ts-expect-error 'number[]' is not assignable to parameter of type 'number'
    param.update([5, 6, 7]);
    // @ts-expect-error '{ force: boolean; }' is not assignable to parameter of type 'number'.
    param.update({ force: true });
  });

  it('handles null', () => {
    // This would be a requirement for https://github.com/uwdata/mosaic/blob/ee70097806b414dc3e8e0682ed2c706654d9a166/specs/esm/density-groups.js#L10
    const $offset = Param.value(null);
    const value: string = 'normalize';
    //@ts-expect-error 'string' is not assignable to parameter of type 'null'.
    $offset.update(value);

    /*
     * We initialize with `null`, update with a `string` and now the value can only be `null | undefined`.
     * All 3 branches below do not match the runtime behavior
     */
    const got = $offset.value;
    if (typeof got === 'string') {
      // @ts-expect-error Property 'toUpperCase' does not exist on type 'never'.
      got.toUpperCase();
    } else if (got === null) {
      // @ts-expect-error null persists with this param forever
      expectTypeOf(got).toBeNever();
    } else {
      // @ts-expect-error `undefined` should not be possible
      expectTypeOf(got).toBeNever();
      // @ts-expect-error Since we didn't start with it and cannot update with it
      $offset.update(undefined);
    }
  });

  it('rejects Param', XFAIL, () => {
    const inner = new Param(0);

    assert.throws(() => {
      const main = new Param(inner);
      // @ts-expect-error constructor typing should make this `Param<unknown>`
      expectTypeOf(main).not.toEqualTypeOf<Param<Param<number>>>();
    });

    assert.throws(() => {
      const value = Param.value(inner);
      // @ts-expect-error constructor typing should make this `Param<unknown>`
      expectTypeOf(value).not.toEqualTypeOf<Param<Param<number>>>();
    });
  });

  it('rejects Selection', XFAIL, () => {
    const inner = Selection.single();

    assert.throws(() => {
      const main = new Param(inner);
      // @ts-expect-error constructor typing should make this `Param<unknown>`
      expectTypeOf(main).not.toEqualTypeOf<Param<Selection>>();
    });

    assert.throws(() => {
      const value = Param.value(inner);
      // @ts-expect-error constructor typing should make this `Param<unknown>`
      expectTypeOf(value).not.toEqualTypeOf<Param<Selection>>();
    });
  });

  it('rejects object', XFAIL, () => {
    const styles = { display: 'flex', 'flex-wrap': 'wrap', 'margin-bottom': '1em' };
    const param = new Param(styles);
    // @ts-expect-error constructor typing should make this `Param<unknown>`
    expectTypeOf(param).not.toEqualTypeOf<Param<typeof styles>>();

    param.update({ ...styles });

    assert.doesNotThrow(
      () => {
        assert.strictEqual(param.value, styles);
      },
      undefined,
      undefined,
      'Param does not implement deep equality for objects, so we cannot accurately track changes',
    );
  });

  describe('Array', () => {
    const [low, high] = [5, 29];
    // oxlint-disable no-unused-vars
    it.for([
      { name: 'scalars', param: Param.array([low, high]) },
      { name: 'params', param: Param.array([new Param(low), new Param(high)]) },
      { name: '[scalar, param]', param: Param.array([low, new Param(high)]) },
      { name: '[param, scalar]', param: Param.array([new Param(low), high]) },
      /* Leave `param` unannotated! Each spelling that is parametrized should be inferred with the same `T`.*/
    ])('handles $name', ({ name, param }) => {
      // oxlint-enable no-unused-vars
      const array = param.value;
      // `undefined` is a problem, but it is covered elsewhere
      assert.isDefined(array);
      expect(array).to.deep.equal([low, high]);

      const updateValues = [1, 2, 3, 4, 5, 6];
      param.update(updateValues);
      const arrayUpdate = param.value;
      assert.isDefined(arrayUpdate);

      // The intention here is to catch `Array` iteration and the `number` operator on different lines
      const expectedResult = updateValues.reduce((a, b) => a + b);
      let sum: number = 0;
      for (const el of arrayUpdate) {
        sum += el;
      }
      expect(sum).toStrictEqual(expectedResult);
    });

    it('rejects update Params', () => {
      const a = Param.value('a');
      const array = Param.array([a, Param.value('b')]);

      // @ts-expect-error Param<string>' is not assignable to type 'string'.
      array.update([a, Param.value('c')]);

      const values = array.value;
      assert.isDefined(values);

      assert.throws(() => {
        values[1].endsWith('c');
      });
    });

    it('rejects objects', XFAIL, () => {
      const start = { months: 3 };
      const end = { months: 3 };

      assert.throws(
        () => {
          /* Ideally we'd enforce this **purely** via the types, so `[start, end]` would not compile.
           * Throwing at construction time and/or during `update` is an option, but the overhead is avoidable.
           */
          const $rows = Param.array([start, end]);
          $rows.update([{ months: 5 }]);
        },
        undefined,
        undefined,
        'Param does not implement deep equality for objects, so we cannot accurately track changes',
      );
    });
    // oxlint-disable-next-line max-statements
    it('rejects Selections', XFAIL, () => {
      const paramA = new Param<string>();
      const paramB = new Param<string>();
      const params = Param.array([paramA, paramB]);
      assert.isDefined(params.value);

      // The block after this one requires casting to `Param<unknown>` because of these errors:
      const _s = new Selection();
      // @ts-expect-error
      _s satisfies Param<unknown>;
      // @ts-expect-error
      _s satisfies Param<any>;
      // @ts-expect-error
      _s satisfies Param<unknown[]>;
      // @ts-expect-error
      _s satisfies Param<any[]>;
      // ^ were true errors, yet we can sidestep them with `Param.array`
      Param.array([_s, _s]) satisfies Param<unknown[]>;

      const selA = new Selection() as Param<unknown>; // See above
      const selB = new Selection() as Param<unknown>; // See above
      const selections = Param.array([selA, selB]);
      assert.isDefined(selections.value);

      const paramA0 = paramA.value;
      const paramB0 = paramB.value;
      const paramsValue = params.value;
      assert.deepStrictEqual(paramsValue, [paramA0, paramB0]);

      const selA0 = selA.value;
      const selB0 = selB.value;
      const selectionsValue = selections.value;
      assert.deepStrictEqual(selectionsValue, [selA0, selB0]);
      // All fine so far ...
      assert.deepStrictEqual(selectionsValue, paramsValue);

      paramA.update('howdy');
      paramB.update('partner');
      const paramA1 = paramA.value;
      const paramB1 = paramB.value;
      const paramValueUpdated = params.value;
      assert.deepStrictEqual(paramValueUpdated, ['howdy', 'partner']);
      assert.deepStrictEqual([paramA1, paramB1], ['howdy', 'partner']);

      selA.update('howdy');
      selB.update('partner');
      const selA1 = selA.value;
      const selB1 = selB.value;
      const selValuesUpdated = selections.value;
      assert.doesNotThrow(
        () => {
          assert.deepStrictEqual(selValuesUpdated, ['howdy', 'partner']);
          assert.deepStrictEqual([selA1, selB1], ['howdy', 'partner']);
        },
        undefined,
        undefined,
        'A Selection cannot be used in-place of a Param',
      );
    });
  });
});
