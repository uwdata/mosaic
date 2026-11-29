import type { MarkType } from '../types.js';

/** The subset of `Mark` that `bin` and scales depend on. */
export interface MarkScaleDeps {
  readonly type: MarkType;
  channelField(channel: any): any;
  readonly plot?: { getAttribute(name: string): any };
}

/** The subset of `Mark` that it grants access to during `Mark.constructor`. */
export interface MarkCircularDeps extends MarkScaleDeps {
  update(): Promise<void>;
}
