/** An attempt at defining `AysncDispatch` and friends without any type errors or unsound assertions. */
import { distinct, distinctArray } from './distinct.js';

export type Callback<T> = (value: T) => Promise<void> | void;

export interface Entry<E> {
  callbacks: Set<Callback<E>>;
  pending: Promise<void> | false;
  queue: DispatchQueue<E>;
}

class Node<T> {
  constructor(
    readonly value: T,
    public next: Node<T> | false = false,
  ) {}
}

export class DispatchQueue<T> {
  public next: Node<T> | false = false;
  clear(): void {
    this.next = false;
  }
  /** If non-empty, remove and return the next queued event value. */
  dequeue(): T | false {
    const { next } = this;
    if (next) {
      this.next = next.next;
      return next.value;
    }
    return next;
  }

  /** If non-empty, remove the next queued event value and return the result of passing it to `op`. */
  dequeueAndThen<R>(op: (value: T) => R): R | false {
    const { next } = this;
    if (next) {
      this.next = next.next;
      return op(next.value);
    }
    return next;
  }
  /** Add a new value to the queue. */
  enqueue(value: T): void {
    this.next = new Node(value);
  }

  /** Add a new value to the queue, and filter the current queue content in response. */
  enqueueFilter(value: T, predicate: (value: T) => boolean): void {
    if (!this.next) {
      this.next = new Node(value);
      return;
    }
    // oxlint-disable-next-line typescript/no-this-alias
    let current: DispatchQueue<T> | Node<T> = this;
    while (current.next) {
      if (predicate(current.next.value)) {
        current = current.next;
      } else {
        current.next = current.next.next;
      }
    }
    current.next = new Node(value);
  }
}

export abstract class AsyncDispatch<Type extends string, Value, Event> {
  protected abstract getEntry<K extends Type>(type: K): Entry<Value | Event> | undefined;

  /** Initialize a default entry for `type` and return it. */
  protected abstract initEntry<K extends Type>(type: K): Entry<Value | Event>;
  protected abstract willEmit<K extends Type>(type: K, value: Value | Event): Event;

  /**
   * Lifecycle method for updating the queue of unemitted event values prior to enqueueing a new
   * value.
   *
   * The default implementation simply adds `value` to `queue`.
   */
  protected emitQueue<K extends Type>(
    type: K,
    value: Value | Event,
    queue: DispatchQueue<Value | Event>,
  ): void {
    return queue.enqueue(value);
  }

  public addEventListener<K extends Type>(type: K, callback: Callback<Value | Event>): void {
    (this.getEntry(type) ?? this.initEntry(type)).callbacks.add(callback);
  }
  public removeEventListener<K extends Type>(type: K, callback: Callback<Value | Event>): void {
    this.getEntry(type)?.callbacks.delete(callback);
  }
  protected cancel(type: Type): void {
    this.getEntry(type)?.queue.clear();
  }

  protected emit<K extends Type>(type: K, value: Value | Event): void {
    const entry = this.getEntry(type);
    if (!entry) {
      this.willEmit(type, value);
      return;
    }
    if (entry.pending) {
      return this.emitQueue(type, value, entry.queue);
    } else {
      const event = this.willEmit(type, value);
      if (entry.callbacks.size) {
        // Broadcast update to callbacks, which may return promises
        // Wait until promises resolve, then process pending updates
        const { callbacks, queue } = entry;
        const callbackValues = Array.from(callbacks, (cb) => cb(event));
        entry.pending = Promise.allSettled(callbackValues).then(() => {
          entry.pending = false;
          queue.dequeueAndThen((next) => this.emit(type, next));
        });
      }
    }
  }
}

export class Param<T> extends AsyncDispatch<'value', T, T> {
  /** `Param` doesn't need a map as the only type supported is `'value'`. */
  private callbackEntry: Entry<T> | undefined = undefined;

  /**
   * TODO dangotbanned: Try to express complicated `_value: undefined`.
   *
   * - If `_value` is provided _and_ it is not `undefined`, then `param.value` cannot be `undefined`.
   * - `NonNullable` doesn't help as `null` is considered valid, but behaves like `undefined`
   */
  constructor(private _value: T | undefined = undefined) {
    super();
  }

  /** Create a new Param instance with the given initial value. */
  static value<V>(value: V): Param<V> {
    return new Param(value);
  }

  /**
   * Create a new Param instance over an array of initial values, which may contain nested Params.
   *
   * There are 0 tests/examples using `Selection` and didn't find anything on [github search][1]
   * either.
   *
   * It should therefore be fine to continue using `v instanceof Param` and then later add
   * `Selection` in if that's a feature someone wants. I feel like that could be a performance
   * footgun though.
   *
   * [1]: https://github.com/search?q=%22vg.Param.array%22+AND+NOT+%28path%3Aspecs%2Fesm%2F*.js+OR+path%3Apackages%2Fvgplot%2F**%2Fspecs%2F**%29&type=code
   */
  // oxlint-disable-next-line typescript/explicit-module-boundary-types typescript/explicit-function-return-type
  static array<V>(values: (V | Param<V>)[]) {
    if (values.some((v) => v instanceof Param)) {
      const p = new Param();
      function update(): void {
        p.update(values.map((v) => (v instanceof Param ? v.value : v)));
      }

      update();
      for (const v of values) {
        if (v instanceof Param) {
          v.addEventListener('value', update);
        }
      }
      // This branch never assigns to `p._value`?
      return p;
    }
    return new Param(values);
  }

  /** The current value of the Param. */
  get value(): T | undefined {
    return this._value;
  }

  /**
   * Update the Param value.
   *
   * @param value The new value of the Param.
   * @param options The update options.
   * @param options.force If the Param should emit a 'value' event even if the internal value is
   *   unchanged.
   */
  public update(value: T, { force = false }: { force?: boolean } = {}): this {
    const shouldEmit = distinct(this._value, value) || force;
    if (shouldEmit) {
      this.emit('value', value);
    } else {
      this.cancel('value');
    }
    return this;
  }

  protected getEntry(_type: 'value'): Entry<T> | undefined {
    return this.callbackEntry;
  }
  protected initEntry(_type: 'value'): Entry<T> {
    this.callbackEntry ??= { callbacks: new Set(), pending: false, queue: new DispatchQueue() };
    return this.callbackEntry;
  }
  protected willEmit(type: 'value', value: T): T {
    return ((this._value = value), value);
  }
}
