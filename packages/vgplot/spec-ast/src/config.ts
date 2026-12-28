import type * as tsg from 'ts-json-schema-generator';

export type JobPath = string & { __jobPath?: unknown };

export interface OrchestratorConfig {
  rootDir: string;
  tsconfig: string;
  jobs: { path: JobPath; rootNames: string[] }[];
  expose?: 'all' | 'export';
  output?: string;
}

export type UpstreamConfig = tsg.CompletedConfig & { jsDoc: 'extended'; functions: 'hide' };
