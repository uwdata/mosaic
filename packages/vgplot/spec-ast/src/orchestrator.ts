import * as tsg from 'ts-json-schema-generator';

import type { Config, InterJobState } from './config.js';
import { SchemaGenerator } from './generator.js';
import { Job } from './job.js';

const BASE_CONFIG: tsg.CompletedConfig = {
  ...tsg.DEFAULT_CONFIG,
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
    readonly upstreamConfig: tsg.CompletedConfig,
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
  }: Config): Orchestrator {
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
  private runJob(
    { rootNames, afterNodesInspected, afterNodesParsed }: Job,
    generator: SchemaGenerator,
  ): tsg.BaseType[] {
    const inspected = generator.getRootNodes(rootNames);
    const rootNodes = afterNodesInspected(inspected);
    const { parser } = generator;

    const rootsTSG = rootNodes.map((node) => {
      const result = { node, type: parser.createType(node, new tsg.Context()) };
      console.log('Finished root node:\n', result.type);
      return result;
    });

    return afterNodesParsed(rootsTSG);
  }
  run(): void {
    const { upstreamConfig: config } = this;
    using program = tsg.createProgram(config);
    const parser = tsg.createParser(program, config);
    const formatter = tsg.createFormatter(config);
    const generator = new SchemaGenerator(program, parser, formatter, config, true);

    let state: InterJobState = new Map();
    for (const job of this.jobs) {
      state.set(job.path, this.runJob(job, generator));
      state = this.afterEachJob(state);
    }
    state = this.afterAllJobs(state);

    const formatted = generator.formatDefinitions(state.values().flatMap(identity).toArray());
    const formattedAfter = this.afterFormat(formatted);

    const schema = generator.finishSchema(formattedAfter);
    generator.writeSchema(schema, this.output);
  }
}
