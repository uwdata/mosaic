import { describe, it, assert, expectTypeOf } from 'vitest';

import { Param } from '../src/index.js';

describe('Param', () => {
  /** Demonstrate the weirdness of `param.value`
   *
   * - [x] regular value
   * - [ ] undefined
   * - [ ] null
   * - [ ] array (values)
   * - [ ] array (params)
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
    const value = param.value;

    // We can now produce runtime errors that the compiler cannot see
    assert.throws(() => value.valueOf());
  });
});
