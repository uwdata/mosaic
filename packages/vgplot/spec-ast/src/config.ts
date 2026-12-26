import type * as tsg from 'ts-json-schema-generator';

export type Roots = { node: tsg.ts.Node; type: tsg.BaseType }[];

export type JobPath = string & { __jobPath?: unknown };

export type InterJobState = Map<JobPath, tsg.BaseType[]>;

export interface JobHooks {
  afterNodesInspected?(rootNodes: tsg.ts.Node[]): tsg.ts.Node[];
  afterNodesParsed?(roots: { node: tsg.ts.Node; type: tsg.BaseType }[]): tsg.BaseType[];
}

export interface MainHooks {
  afterEachJob?(state: InterJobState): InterJobState;
  afterAllJobs?(state: InterJobState): InterJobState;
  afterFormat?(definitions: tsg.StringMap<tsg.Definition>): tsg.StringMap<tsg.Definition>;
}

export interface JobConfig {
  path: JobPath;
  rootNames: string[];
  hooks?: JobHooks;
}

export interface OrchestratorConfig {
  rootDir: string;
  tsconfig: string;
  jobs: JobConfig[];
  expose?: 'all' | 'export';
  hooks?: MainHooks;
  output?: string;
}

export type UpstreamConfig = tsg.CompletedConfig & { jsDoc: 'extended' };
