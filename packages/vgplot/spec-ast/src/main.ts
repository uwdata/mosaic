/** Run with `pnpm collect-types` */

import type { InterJobState } from './config.js';
import { Orchestrator } from './orchestrator.js';

const SPEC_DIR = '../spec';

function logJobEnd(state: InterJobState): InterJobState {
  const jobPath =
    state
      .keys()
      .drop(state.size - 1)
      .next().value ?? '<iterator-empty>';
  const visualize = state
    .entries()
    .map(([name, types]) => `  ${name} (${types.length} types)`)
    .toArray()
    .join('\n');
  console.log(`Finished job '${jobPath}'\n${visualize}`);
  return state;
}

Orchestrator.fromConfig({
  rootDir: `${SPEC_DIR}/src/spec`,
  tsconfig: `${SPEC_DIR}/tsconfig.json`,
  output: 'mosaic-schema-python.json',
  jobs: [
    {
      path: 'Spec.ts',
      /**
       * IMPORTANT: Why no `type Spec = SpecHead & SpecComponent`?
       *
       * Using composition is simpler when doing things programatically:
       *
       * ```ts
       * export interface Spec extends SpecHead {
       *   spec: SpecComponent; // this can be checked without needing to iterate over `SpecHead`
       * }
       * ```
       */
      rootNames: ['PlotMark', 'SpecHead', 'SpecComponent'],
    },
  ],
  expose: 'all',
  hooks: { afterEachJob: logJobEnd },
}).run();
