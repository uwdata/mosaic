import * as tsg from 'ts-json-schema-generator';

import type { OrchestratorConfig, InterJobState, UpstreamConfig } from './config.js';
import { SchemaGenerator } from './generator.js';
import { Job } from './job.js';
import { createParser } from './ts-json-schema-generator-factory-parser.js';

const BASE_CONFIG: UpstreamConfig = {
  ...tsg.DEFAULT_CONFIG,
  jsDoc: 'extended',
  skipTypeCheck: true,
  encodeRefs: false,
  functions: 'hide',
};

function identity<T>(value: T): T {
  return value;
}

export class Orchestrator {
  constructor(
    readonly jobs: Job[],
    readonly upstreamConfig: UpstreamConfig,
    private readonly afterEachJob: (state: InterJobState) => InterJobState = identity,
    private readonly afterAllJobs: (state: InterJobState) => InterJobState = identity,
    private readonly afterFormat: (
      definitions: tsg.StringMap<tsg.Definition>,
    ) => tsg.StringMap<tsg.Definition> = identity,
    readonly output: string | undefined = undefined,
  ) {}

  static fromConfig({
    rootDir,
    tsconfig,
    jobs,
    expose = 'all',
    hooks,
    output,
  }: OrchestratorConfig): Orchestrator {
    const jobsBuilt = jobs.map((j) => Job.fromConfig(j));
    const path = jobsBuilt.map(({ path: p }) => `${rootDir}/${p}`);
    return new Orchestrator(
      jobsBuilt,
      { ...BASE_CONFIG, tsconfig, path, expose },
      hooks?.afterEachJob,
      hooks?.afterAllJobs,
      hooks?.afterFormat,
      output,
    );
  }
  private runJob(job: Job, generator: SchemaGenerator): tsg.BaseType[] {
    console.log(`Starting job '${job.path}'`);
    const inspected = generator.getRootNodes(job.rootNames);
    const rootNodes = job.afterNodesInspected(inspected);
    const { parser } = generator;

    const rootsTSG = rootNodes.map((node) => ({
      node,
      type: parser.createType(node, new tsg.Context()),
    }));

    return job.afterNodesParsed(rootsTSG);
  }
  run(): void {
    const { upstreamConfig: config } = this;
    using program = tsg.createProgram(config);
    const parser = createParser(program, config);
    const formatter = tsg.createFormatter(config);
    const generator = new SchemaGenerator(program, parser, formatter, config, true);

    let state: InterJobState = new Map();
    for (const job of this.jobs) {
      state.set(job.path, this.runJob(job, generator));
      state = this.afterEachJob(state);
    }
    state = this.afterAllJobs(state);
    // TODO @dangotbanned: remove all of the hooks we don't need now
    state.set('extra', parser.seenBases.values().toArray());

    const formatted = generator.formatDefinitions(state.values().flatMap(identity).toArray());
    const formattedAfter = this.afterFormat(formatted);

    const schema = generator.finishSchema(formattedAfter);
    generator.writeSchema(schema, this.output);
  }
}
