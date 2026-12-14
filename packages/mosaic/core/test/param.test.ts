import { describe, it, assert, expectTypeOf, expect } from 'vitest';

import { Param } from '../src/index.js';

describe('Param', () => {
  /* Demonstrate the weirdness of `param.value`
   *
   * - [x] regular value
   * - [x] undefined
   * - [x] null
   * - [x] array (values)
   * - [x] array (params)
   * - [ ] array (mixed)
   * - [ ] objects (the guide says scalar, `distinct` only works for (SameValueZero, Date, Array (of SameValueZero)), but `T` is unbounded)
   * - [ ] `Param<Param>`
   * - [ ] `Param<Selection>`
   */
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

  describe('Array', () => {
    it('handles scalars', () => {
      const domain = Param.array([5, 29]);
      const array = domain.value;
      // `undefined` is a problem, but it is covered elsewhere
      assert.isDefined(array);

      expect(array).to.have.length(2).and.to.deep.equal([5, 29]);
      domain.update([1, 2, 3, 4, 5, 6]);

      const anotherArray = domain.value;
      assert.isDefined(anotherArray);

      // The intention here is to catch `Array` iteration and `number` operator on different lines, on a fail
      let sum: number = 0;
      for (const el of anotherArray) {
        sum += el;
      }
      expect(sum).to.toStrictEqual(21);
    });

    it('handles params', () => {
      const start = Param.value(5);
      const end = Param.value(29);
      const domain = Param.array([start, end]);
      const array = domain.value;
      assert.isDefined(array);

      expect(array).to.have.length(2).and.to.deep.equal([5, 29]);

      domain.update([1, 2, 3, 4, 5, 6]);

      const anotherArray = domain.value;
      assert.isDefined(anotherArray);

      let sum: number = 0;
      for (const el of anotherArray) {
        sum += el;
      }
      expect(sum).to.toStrictEqual(21);
    });

    it.todo('handles mixed scalars/params');

    it('rejects update params', () => {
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

    it('rejects objects', { fails: true }, () => {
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
    it.todo('rejects selections');
  });

  it.todo('rejects object');
  it.todo('rejects param');
  it.todo('rejects selection');
});
