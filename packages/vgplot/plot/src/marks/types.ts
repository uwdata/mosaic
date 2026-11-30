import type { MarkType } from '../types.js';

export interface MarkParamDeps {
  readonly type: MarkType;
  update(): Promise<void>;
}

/** The subset of `Mark` that `bin` and scales depend on. */
export interface MarkScaleDeps {
  readonly type: MarkType;
  // YES!! Finally this is caught as an error for a mark that has no fields
  channelField(channel: any): any;
  readonly plot?: { getAttribute(name: string): any };
}

/** The subset of `Mark` that it grants access to during `Mark.constructor`. */
export interface MarkFieldsDeps extends MarkParamDeps, MarkScaleDeps {
  update(): Promise<void>;
}

export type Defer<Mark extends MarkParamDeps> = (mark: Mark) => void;
