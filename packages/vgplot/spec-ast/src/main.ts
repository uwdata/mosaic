/** Run with `pnpm collect-types` */

import { Orchestrator } from './orchestrator.js';

const SPEC_DIR = '../spec';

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
Orchestrator.fromConfig({
  rootDir: `${SPEC_DIR}/src/spec`,
  tsconfig: `${SPEC_DIR}/tsconfig.json`,
  output: 'mosaic-schema-python.json',
  jobs: [{ path: 'Spec.ts', rootNames: ['PlotMark', 'SpecHead', 'SpecComponent'] }],
  expose: 'all',
}).run();
