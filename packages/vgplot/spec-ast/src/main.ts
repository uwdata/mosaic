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
    /**
     * Tip: front-load with fancy stuff.
     *
     * If later jobs reference the same definition (by the original id), they will use the modified
     * version from an earlier job. This doesn't require any handling of merging definitions.
     */
    {
      path: 'PlotMark.ts',
      rootNames: ['PlotMark'],
      hooks: {
        afterNodesParsed: ([{ type }]) =>
          new MarksContext({ logging: 'none' }).collect(type).expandBases().finish(),
      },
    },
    /**
     * Remaining jobs are to collect everything that `PlotMark` doesn't reference
     *
     * ## Legend
     *
     * Extends `PlotLegend` with 1 field
     *
     * ## Plot
     *
     * Extends `PlotAttributes` with 1 field (inherits 200+)
     *
     * ### PlotInteractor
     *
     * All but `Highlight` extend _something_, many share a base
     *
     * ## DataDefinition
     *
     * Some union members share `DataBaseOptions`
     */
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
      rootNames: ['SpecHead', 'DataDefinition', 'SpecComponent'],

      hooks: {
        afterNodesParsed: (roots) => (
          console.log('Parsed:'),
          // oxlint-disable-next-line unicorn/no-console-spaces
          roots.map(({ type }) => (console.log(' ', type), type))
        ),
      },
    },
  ],
  expose: 'all',
  hooks: { afterEachJob: logJobEnd },
}).run();
