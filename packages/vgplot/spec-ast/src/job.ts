import type * as tsg from 'ts-json-schema-generator';

import type { JobConfig, JobPath, Roots } from './config.js';
function identity<T>(value: T): T {
  return value;
}

function afterNodesParsedDefault(roots: Roots): tsg.BaseType[] {
  return roots.map(({ type }) => type);
}

export class Job {
  constructor(
    readonly path: JobPath,
    readonly rootNames: string[],
    readonly afterNodesInspected: (rootNodes: tsg.ts.Node[]) => tsg.ts.Node[] = identity,
    readonly afterNodesParsed: (roots: Roots) => tsg.BaseType[] = afterNodesParsedDefault,
  ) {}
  static fromConfig({ path, rootNames, hooks }: JobConfig): Job {
    return new Job(path, rootNames, hooks?.afterNodesInspected, hooks?.afterNodesParsed);
  }
}
