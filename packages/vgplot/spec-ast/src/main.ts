/** Run with `pnpm collect-types` */

import type * as tsg from 'ts-json-schema-generator';

import type { InterJobState, Roots } from './config.js';
import { MarksContext } from './conversion/MarksContext.js';
import { iterDescendants } from './ir/iter.js';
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

export function logParsed(roots: Roots): tsg.BaseType[] {
  console.log('Parsed:');
  // oxlint-disable-next-line unicorn/no-console-spaces
  return roots.map(({ type }) => (console.log(' ', type), type));
}

Orchestrator.fromConfig({
  rootDir: `${SPEC_DIR}/src/spec`,
  tsconfig: `${SPEC_DIR}/tsconfig.json`,
  output: 'plot-mark-schema-1.json', // for the diff, this needs to be outside of `dist/`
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
        afterNodesParsed: (roots) => {
          const results = new Map(roots.map(({ type }) => [type.getName(), type]));
          const dataDefn = results.get('DataDefinition');
          if (!dataDefn) {
            throw new Error(`'DataDefinition' missing in: ${results}`);
          }
          console.log('DataDefinition');
          // TODO @dangotbanned: Don't need to go this deep, stop before `ObjectProperty`
          iterDescendants(dataDefn)
            .map((t) => console.log(t))
            .toArray();

          return results.values().toArray();
        },
      },
    },
  ],
  expose: 'all',
  hooks: { afterEachJob: logJobEnd },
}).run();
