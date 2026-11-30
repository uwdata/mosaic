import type { MarkType } from '../types.js';

export interface MarkParamDeps {
  readonly type: MarkType;
  update(): Promise<void>;
}

/** The subset of `Mark` that `bin` and scales depend on. */
export interface MarkScaleDeps {
  readonly type: MarkType;
  channelField(channel: any): any;
  readonly plot?: { getAttribute(name: string): any };
}

/** The subset of `Mark` that it grants access to during `Mark.constructor`. */
export interface MarkFieldsDeps extends MarkParamDeps, MarkScaleDeps {
  update(): Promise<void>;
}

export type Defer<Mark extends MarkParamDeps> = (mark: Mark) => void;
