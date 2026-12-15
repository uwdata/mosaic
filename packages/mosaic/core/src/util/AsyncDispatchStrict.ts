/** An attempt at defining `AysncDispatch` and friends without any type errors or unsound assertions. */

import { literal, or, type ExprNode } from '@uwdata/mosaic-sql';

import type { ClauseSource, SelectionClause } from '../clause/SelectionClause.js';
import type { MosaicClient } from '../MosaicClient.js';
import type { SelectionResolverOptions } from '../Selection.js';
import { distinct, distinctArray } from './distinct.js';

export type Callback<T> = (value: T) => Promise<void> | void;

export interface Entry<E> {
  callbacks: Set<Callback<E>>;
  pending: Promise<void> | undefined;
  queue: DispatchQueue<E>;
}

class Node<T> {
  constructor(
    readonly value: T,
    public next: Node<T> | undefined = undefined,
  ) {}
}

export class DispatchQueue<T> {
  public next: Node<T> | undefined = undefined;
  clear(): void {
    this.next = undefined;
  }
  /** If non-empty, remove and return the next queued event value. */
  dequeue(): T | undefined {
    const { next } = this;
    if (next) {
      this.next = next.next;
      return next.value;
    }
    return next;
  }

  /** If non-empty, remove the next queued event value and return the result of passing it to `op`. */
  dequeueAndThen<R>(op: (value: T) => R): R | undefined {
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

export abstract class AsyncDispatch<
  Type extends string,
  Value,
  Event,
  WillEmit extends Value | Event,
> {
  protected abstract getEntry<K extends Type>(type: K): Entry<Value | Event> | undefined;

  /** Initialize a default entry for `type` and return it. */
  protected abstract initEntry<K extends Type>(type: K): Entry<Value | Event>;
  protected abstract willEmit<K extends Type>(type: K, value: Value | Event): WillEmit;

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
          entry.pending = undefined;
          queue.dequeueAndThen((next) => this.emit(type, next));
        });
      }
    }
  }
}

export class Param<T> extends AsyncDispatch<'value', T, T, T> {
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
    this.callbackEntry ??= { callbacks: new Set(), pending: undefined, queue: new DispatchQueue() };
    return this.callbackEntry;
  }
  protected willEmit(type: 'value', value: T): T {
    return ((this._value = value), value);
  }
}

type SelectionType = 'value' | 'activate';
type SelectionClauseArray = SelectionClause[] & { active?: SelectionClause };
type SelectionValueEvent = SelectionClauseArray | SelectionClause['value'] | SelectionClause;

class SelectionResolver {
  union: boolean;
  cross: boolean;
  single: boolean;
  empty: boolean;

  constructor({
    union = false,
    cross = false,
    single = false,
    empty = false,
  }: SelectionResolverOptions = {}) {
    this.union = union;
    this.cross = cross;
    this.single = single;
    this.empty = empty;
  }
  resolve(
    clauseList: SelectionClause[],
    clause: SelectionClause,
    reset: boolean = false,
  ): SelectionClause[] {
    const { source, predicate } = clause;
    const filtered = clauseList.filter((c) => source !== c.source);
    const clauses = this.single ? [] : filtered;
    if (this.single && reset) {
      for (const c of filtered) {
        c.source?.reset?.();
      }
    }
    if (predicate) {
      clauses.push(clause);
    }
    return clauses;
  }

  skip(client: MosaicClient, clause: SelectionClause): boolean {
    return Boolean(this.cross && clause?.clients?.has(client));
  }

  predicate(
    clauseList: SelectionClause[],
    active: SelectionClause | undefined,
    client: MosaicClient | undefined,
  ): ExprNode | (ExprNode | null)[] | undefined {
    const { empty, union, cross } = this;

    if (cross && client && active?.clients?.has(client)) {
      return undefined;
    }

    if (!clauseList.length) {
      // `client.test.ts` checks for `undefined` and `[]` as different cases
      // IIUC, they end up the same when passed to `MosaicClient.query(filter)`
      return empty ? [literal(false)] : [];
    }

    // Remove client-specific predicates if cross-filtering
    const predicates = clauseList
      .filter((clause) => !client || !(cross && clause?.clients?.has(client)))
      .map((clause) => clause.predicate);

    // Return appropriate conjunction or disjunction
    // An array of predicates is implicitly conjunctive
    return union && predicates.length > 1 ? or(predicates) : predicates;
  }
}

export class Selection extends AsyncDispatch<
  SelectionType,
  SelectionClauseArray | SelectionClause['value'],
  SelectionClause,
  SelectionClause | SelectionClause['value']
> {
  private _entries = new Map<SelectionType, Entry<SelectionValueEvent>>();
  private _value: SelectionClauseArray = [];

  /**
   * **Urgently need to fix this.**
   *
   * - `_value` is aliased as `_resolved`, but both are deeply-mutable
   * - `_resolved` is reassigned in too many places
   * - `_value` is also aliased with the `clauses` getter, and that has 2 more dependent getters (the
   *   second is `value`, which returns `_value.?active?.value``)
   */
  private _resolved: SelectionClauseArray;
  private _relay = new Set<Selection>();

  // TODO @dangotbanned: static constructors

  constructor(
    private _resolver = new SelectionResolver(),
    include: readonly Selection[] = [],
  ) {
    super();
    this._resolved = this._value;
    for (const sel of include) {
      sel._relay.add(this);
    }
  }
  get resolver(): SelectionResolver {
    return this._resolver;
  }
  get single(): boolean {
    return this._resolver.single;
  }

  get clauses(): SelectionClauseArray {
    return this._value;
  }
  get active(): SelectionClause | undefined {
    return this.clauses.active;
  }
  get value(): SelectionClause['value'] | undefined {
    return this.active?.value;
  }

  valueFor(source: ClauseSource): SelectionClause['value'] | undefined {
    return this.clauses.find((c) => c.source === source)?.value;
  }
  // These are using `Set.forEach`
  // oxlint-disable unicorn/no-array-for-each
  activate(clause: SelectionClause): void {
    this.emit('activate', clause);
    this._relay.forEach((sel) => sel.activate(clause));
  }

  private updatedResolved(resolved: SelectionClauseArray): this {
    if (distinctArray(this._value, resolved)) {
      this.emit('value', resolved);
    } else {
      this.cancel('value');
    }
    return this;
  }

  update(clause: SelectionClause): this {
    // We maintain an up-to-date list of all resolved clauses
    // This ensures consistent clause state across unemitted event values
    this._resolved = this._resolver.resolve(this._resolved, clause, true);
    this._resolved.active = clause;
    this._relay.forEach((sel) => sel.update(clause));
    return this.updatedResolved(this._resolved);
  }
  // oxlint-enable unicorn/no-array-for-each

  // NOTE: On `main` `clauses` is optional and it does in-place assignment.
  // But I can't find any typed callers that omit the array
  reset(clauses: SelectionClause[]): this {
    for (const c of clauses) {
      c.source?.reset?.();
    }
    this._resolved = this._resolved.filter((c) => !clauses.includes(c));
    // oxlint-disable-next-line unicorn/no-array-for-each
    this._relay.forEach((sel) => sel.reset(clauses));
    return this.updatedResolved(this._resolved);
  }

  protected willEmit(
    type: SelectionType,
    value: SelectionClauseArray | SelectionClause,
  ): SelectionClause | SelectionClause['value'] {
    if (!Array.isArray(value)) {
      return value;
    }
    if (type !== 'value') {
      throw new TypeError(`'value' events only support 'SelectionClauseArray', got: ${value}`);
    }
    return ((this._value = value), value.active?.value);
  }

  protected getEntry<K extends SelectionType>(type: K): Entry<SelectionValueEvent> | undefined {
    return this._entries.get(type);
  }
  protected initEntry<K extends SelectionType>(type: K): Entry<SelectionValueEvent> {
    const entry: Entry<SelectionValueEvent> = {
      callbacks: new Set(),
      pending: undefined,
      queue: new DispatchQueue(),
    };
    this._entries.set(type, entry);
    return entry;
  }

  protected emitQueue<U extends SelectionClauseArray | SelectionClause>(
    type: SelectionType,
    value: U,
    queue: DispatchQueue<U>,
  ): void {
    if (this._resolver.cross && Array.isArray(value)) {
      const source = value.active?.source;
      // @ts-expect-error narrowing `value: U` didn't narrow `queue: DispatchQueue<U>`?
      queue.enqueueFilter(value, (v) => v.active?.source !== source);
    } else {
      super.emitQueue(type, value, queue);
    }
  }

  /** Create a cloned copy of this Selection instance. */
  clone(): Selection {
    const s = new Selection(this._resolver);
    s._value = s._resolved = this._value;
    return s;
  }

  /** Create a clone of this Selection with clauses corresponding to the provided source removed. */
  remove(source: ClauseSource): Selection {
    const s = this.clone();
    s._value = s._resolved = s._resolver.resolve(this._resolved, {
      source,
      value: undefined,
      // oxlint-disable-next-line unicorn/no-null
      predicate: null,
      fields: [],
    });
    // oxlint-disable-next-line unicorn/no-null
    s._value.active = { source, value: undefined, predicate: null, fields: [] };
    return s;
  }

  skip(client: MosaicClient, clause: SelectionClause): boolean {
    return this._resolver.skip(client, clause);
  }

  /**
   * Return a selection query predicate for the given client.
   *
   * `client: undefined` is used exclusively by [widget][1].
   *
   * TODO dangotbanned: add an API for "return a predicate with all clauses."
   *
   * [1]: https://github.com/uwdata/mosaic/blob/521ae3f458194a4a8a3d70791491ed85158e6000/packages/vgplot/widget/src/index.ts#L71-L72
   */
  predicate(
    client: MosaicClient | undefined,
    noSkip: boolean = false,
  ): ExprNode | (ExprNode | null)[] | undefined {
    const { clauses } = this;
    return this._resolver.predicate(clauses, noSkip ? undefined : clauses.active, client);
  }
}
