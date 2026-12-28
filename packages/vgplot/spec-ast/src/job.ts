import type { JobPath } from './config.js';

export class Job {
  constructor(
    readonly path: JobPath,
    readonly rootNames: string[],
  ) {}
}
