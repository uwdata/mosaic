type EventCallback<T> = (value: T) => Promise<void> | void;

class DispatchEntry<T> {
  public callbacks = new Set<EventCallback<T>>();
  public pending: Promise<void> | undefined = undefined;
  public queue = new DispatchQueue<T>();
}

class QueueNode<T> {
  constructor(readonly value: T, public next: QueueNode<T> | undefined = undefined) {}
}

/**
 * Event dispatcher supporting asynchronous updates. If an event handler
 * callback returns a Promise, the dispatcher waits for all such Promises
 * to settle before dispatching future events of the same type.
 */
export abstract class AsyncDispatch<V, A, WillEmit extends V | A> {
  _callbacks = new Map<string, DispatchEntry<V | A>>();

  /**
   * Add an event listener callback for the provided event type.
   * @param type The event type.
   * @param callback The event handler
   *  callback function to add. If the callback has already been
   *  added for the event type, this method has no effect.
   */
  addEventListener(type: string, callback: EventCallback<V | A>): void {
    let entry = this._callbacks.get(type);
    if (!entry) {
      entry = new DispatchEntry();
      this._callbacks.set(type, entry);
    }
    entry.callbacks.add(callback);
  }

  /**
   * Remove an event listener callback for the provided event type.
   * @param type The event type.
   * @param callback The event handler
   *  callback function to remove.
   */
  removeEventListener(type: string, callback: EventCallback<V | A>): void {
    this._callbacks.get(type)?.callbacks.delete(callback);
  }

  /**
   * Lifecycle method that returns the event value to emit.
   * This default implementation simply returns the input value as-is.
   * Subclasses may override this method to implement custom transformations
   * prior to emitting an event value to all listeners.
   * @param type The event type.
   * @param value The event value.
   * @returns The (possibly transformed) event value to emit.
   */
  abstract willEmit(type: string, value: V | A): WillEmit;

  /**
   * Lifecycle method that returns a filter function for updating the
   * queue of unemitted event values prior to enqueueing a new value.
   * This default implementation simply returns null, indicating that
   * unknown other unemitted event values should be dropped (that is, all
   * queued events are filtered).
   * @param type The event type.
   * @param value The new event value that will be enqueued.
   * @returns A dispatch queue filter
   *  function, or null if all unemitted event values should be filtered.
   */
  abstract emitQueueFilter(_type: string, _value: any): ((value: any) => boolean | null) | null;

  /**
   * Cancel all unemitted event values for the given event type.
   * @param type The event type.
   */
  cancel(type: string): void {
    this._callbacks.get(type)?.queue.clear();
  }

  /**
   * Returns a promise that resolves when unknown pending updates complete for
   * the event of the given type currently being processed. The Promise will
   * resolve immediately if the queue for the given event type is empty.
   * @param type The event type to wait for.
   * @returns A pending event promise.
   */
  async pending(type: string): Promise<void> {
    await this._callbacks.get(type)?.pending;
  }

  /**
   * Emit an event value to listeners for the given event type.
   * If a previous emit has not yet resolved, the event value
   * will be queued to be emitted later.
   * The actual event value given to listeners will be the result
   * of passing the input value through the emitValue() method.
   * @param type The event type.
   * @param value The event value.
   */
  emit(type: string, value: V | A): void {
    const entry = this._callbacks.get(type) ?? new DispatchEntry<V | A>();
    if (entry.pending) {
      // an earlier emit is still processing
      // enqueue the current update, possibly filtering other pending updates
      entry.queue.enqueue(value, this.emitQueueFilter(type, value));
    } else {
      const event = this.willEmit(type, value);
      const { callbacks, queue } = entry;
      if (callbacks?.size) {
        // broadcast update to callbacks, which may return promises
        // wait until promises resolve, then process pending updates
        const callbackValues = Array.from(callbacks, cb => cb(event));
        entry.pending = Promise.allSettled(callbackValues).then(() => {
          entry.pending = undefined;
          const nextValue = queue.dequeue();
          if (nextValue !== undefined) {
            this.emit(type, nextValue);
          }
        });
      }
    }
  }
}

/**
 * Queue for managing unemitted event values.
 */
export class DispatchQueue<T> {
  next: QueueNode<T> | undefined = undefined;

  /**
   * Clear the queue state of all event values.
   */
  clear(): void {
    this.next = undefined;
  }

  /**
   * Indicate if the queue is empty.
   * @returns True if queue is empty, false otherwise.
   */
  isEmpty(): boolean {
    return !this.next;
  }

  /**
   * Add a new value to the queue, and optionally filter the
   * current queue content in response.
   * @param value The value to add.
   * @param filter An optional filter
   *  function to apply to existing queue content. If unspecified
   *  or falsy, all previously queued values are removed. Otherwise,
   *  the provided function is applied to all queue entries. The
   *  entry is retained if the filter function returns a truthy value,
   *  otherwise the entry is removed.
   */
  enqueue(value: T, filter?: ((value: T) => boolean | null) | null): void {
    const tail = new QueueNode(value);
    if (filter && this.next) {
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      let curr: QueueNode<T> | DispatchQueue<T> = this;
      while (curr.next) {
        if (filter(curr.next.value)) {
          curr = curr.next;
        } else {
          curr.next = curr.next.next;
        }
      }
      curr.next = tail;
    } else {
      this.next = tail;
    }
  }

  /**
   * Remove and return the next queued event value.
   * @returns The next event value in the queue.
   */
  dequeue(): T | undefined {
    if (this.next) {
      const { next } = this;
      this.next = next.next;
      return next.value;
    }
  }
}
