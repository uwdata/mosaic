/** An attempt at defining `AysncDispatch` and friends without any type errors or unsound assertions. */
export type Callback<T> = (value: T) => Promise<void> | void;
export type Predicate<T> = (value: T) => boolean;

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
  enqueueFilter(value: T, predicate: Predicate<T>): void {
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
  protected abstract setDefaultEntry<K extends Type>(type: K): Entry<Value | Event>;
  protected abstract willEmit<K extends Type>(type: K, value: Value | Event): Event;
  protected abstract emitQueueFilter<U extends Value | Event>(
    type: Type,
    value: U,
  ): Predicate<U> | false;

  public addEventListener<K extends Type>(type: K, callback: Callback<Value | Event>): void {
    (this.getEntry(type) ?? this.setDefaultEntry(type)).callbacks.add(callback);
  }
  public removeEventListener<K extends Type>(type: K, callback: Callback<Value | Event>): void {
    this.getEntry(type)?.callbacks.delete(callback);
  }
  protected cancel(type: Type): void {
    this.getEntry(type)?.queue.clear();
  }

  /* Not needed according the current usage. 
  async pending(type: Type): Promise<void> {}*/

  protected emit<K extends Type>(type: K, value: Value | Event): void {
    const entry = this.getEntry(type);
    if (!entry) {
      this.willEmit(type, value);
      return;
    }
    if (entry.pending) {
      const predicate = this.emitQueueFilter(type, value);
      return predicate ? entry.queue.enqueueFilter(value, predicate) : entry.queue.enqueue(value);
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
