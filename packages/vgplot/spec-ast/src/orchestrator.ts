import * as tsg from 'ts-json-schema-generator';

import type { OrchestratorConfig, UpstreamConfig } from './config.js';
import { SchemaGenerator } from './generator.js';
import { Job } from './job.js';
import { createParser } from './ts-json-schema-generator-factory-parser.js';

const BASE_CONFIG: UpstreamConfig = {
  ...tsg.DEFAULT_CONFIG,
  jsDoc: 'extended',
  skipTypeCheck: true,
  encodeRefs: false,
  functions: 'hide', // required due to CSSStyles
};

export class Orchestrator {
  constructor(
    readonly jobs: Job[],
    readonly upstreamConfig: UpstreamConfig,
    readonly output: string | undefined = undefined,
  ) {}

  static fromConfig({
    rootDir,
    tsconfig,
    jobs,
    expose = 'all',
    output,
  }: OrchestratorConfig): Orchestrator {
    const jobsBuilt = jobs.map(({ path, rootNames }) => new Job(path, rootNames));
    const path = jobsBuilt.map(({ path: p }) => `${rootDir}/${p}`);
    return new Orchestrator(jobsBuilt, { ...BASE_CONFIG, tsconfig, path, expose }, output);
  }
  private runJob(job: Job, generator: SchemaGenerator): tsg.BaseType[] {
    const jobPath = `'${job.path}'`;
    console.log(`Starting job ${jobPath}`);
    const { parser } = generator;
    const types = generator
      .getRootNodes(job.rootNames)
      .map((node) => parser.createType(node, new tsg.Context()));
    console.log(`Finished job ${jobPath}`);
    return types;
  }
  run(): void {
    const { upstreamConfig: config } = this;
    using program = tsg.createProgram(config);
    const parser = createParser(program, config);
    const formatter = tsg.createFormatter(config);
    const generator = new SchemaGenerator(program, parser, formatter, config, true);

    const state = new Map(this.jobs.map((job) => [job.path, this.runJob(job, generator)]));
    // TODO @dangotbanned: try to integrate seenBases better
    const schema = generator.formatDefinitions([
      // TODO @dangotbanned: annotate nodes that only appear in bases
      ...parser.seenBases.values(),
      ...state.values().flatMap((ts) => ts),
    ]);
    generator.writeSchema(schema, this.output);
  }
}
