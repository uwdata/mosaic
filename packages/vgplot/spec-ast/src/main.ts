/** Run with `pnpm collect-types` */

import type { InterJobState } from './config.js';
import { MarksContext } from './conversion/MarksContext.js';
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
  output: 'dist/plot-mark-schema-1.json',
  jobs: [
    {
      path: 'PlotMark.ts',
      rootNames: ['PlotMark'],
      hooks: {
        afterNodesParsed: ([{ type }]) =>
          new MarksContext({ logging: 'none' }).collect(type).expandBases().finish(),
      },
    },
  ],
  expose: 'all',
  hooks: { afterEachJob: logJobEnd },
}).run();
