import type { FileType } from '../../ast/DataNode.js';
import type * as ast from '../../ast/index.js';
import type { PlotAttributeName } from '../../config/plots.js';
import type { TransformName } from '../../config/transforms.js';
import type { BinInterval } from '../../index.js';
import type { Legend } from '../../spec/PlotLegend.js';

type Mark = ast.PlotMarkNode['name'];
type Input = ast.InputNode['name'];
type Interactor = ast.PlotInteractorNode['name'];
type Param = 'array' | 'column' | 'date' | 'value';
type Selection = ast.SelectionNode['select'] | 'include';
type Parent = 'plot' | 'hconcat' | 'vconcat';
type Space = 'hspace' | 'vspace';
type Invoked = 'directive' | 'standalone';
type Channel = Legend['legend'];
type TransformOption = 'orderby' | 'partitionby' | 'frame' | 'distinct';
type DataOrigin = FileType | 'table' | 'objects';
type Meta = 'title' | 'description' | 'credit';
type SpecOption = 'extensions' | 'plotDefaults';

/**
 * A `::` represents a namespace path separator.
 *
 * Both `:` (singular) and `/` already appear within values.
 */
const SEP = '::';

interface Legends {
  invoked: Set<Invoked>;
  channels: Set<Channel>;
}

interface Transforms {
  bin: Set<BinInterval | 'infer'>;
  names: Set<TransformName>;
  options: Set<TransformOption>;
}
interface Spaces {
  names: Set<Space>;
  sizes: Set<'pixel' | 'dimension'>;
}

interface Data {
  /**
   * Each `file` property defined on a `data` entry.
   *
   * This is a proxy for which resources are used and where.
   *
   * We can divide them into 2 buckets:
   *
   * - Local: `"data/*.{csv,json,parquet,...}"`
   * - Cloudflare hosted ([related][1]): `"https://pub-*.r2.dev/data/*.parquet"`
   *
   * Raw SQL queries that reference resources (e.g [flights-10m][2]) are not included.
   *
   * [1]: https://github.com/uwdata/mosaic/blob/a778e9816515112046f0972fbca60f3563c7d948/docs/.vitepress/theme/Example.vue#L38-L46
   *
   * [2]: https://github.com/uwdata/mosaic/blob/a778e9816515112046f0972fbca60f3563c7d948/specs/ts/flights-10m.ts#L9
   *
   * ## Use cases
   *
   * ### Internal
   *
   * - Is every dataset referenced at least once?
   * - For the top-k used, what properties does the data have that make it useful?
   *
   * ### User-facing
   *
   * - Show me other examples using the same data (perhaps they introduce complimentary features?)
   */
  fileNames: Set<string>;
  origins: Set<DataOrigin>;
}

interface Spec {
  /**
   * Expected to be used for self-linting the examples.
   *
   * https://github.com/uwdata/mosaic/issues/1153#issuecomment-5302826226
   */
  meta: Set<Meta>;
  options: Set<SpecOption>;
}

export interface ByPackage {
  core: { params: Set<Param>; selections: Set<Selection> };
  sql: { hasExpression: boolean; transforms: Transforms; data: Data };
  inputs: { names: Set<Input> };
  vgplot: {
    parents: Set<Parent>;
    plotAttributes: Set<PlotAttributeName>;
    hasFixed: boolean;
    marks: Set<Mark>;
    interactors: Set<Interactor>;
    legends: Legends;
    spaces: Spaces;
  };
  spec: Spec;
}

export type Tag =
  | `core::param::${Param}`
  | `core::selection::${Selection}`
  | `sql::data::${DataOrigin}`
  | `sql::expression`
  | `internal::file::${string}`
  | `sql::transform::${TransformName}`
  | `sql::window::${TransformOption}`
  | `inputs::${Input}`
  | `vgplot::mark::${Mark}`
  | `vgplot::interactor::${Interactor}`
  | `vgplot::${Parent | Space | 'fixed'}`
  | `vgplot::legend::${Invoked | Channel}`
  | `spec::${SpecOption}`;

export class Description {
  constructor(
    readonly data: Data = { fileNames: new Set(), origins: new Set() },
    readonly spec: Spec = { meta: new Set<Meta>(), options: new Set<SpecOption>() },
    public hasExpression: boolean = false,
    public hasFixed: boolean = false,
    readonly inputs = new Set<Input>(),
    readonly interactors = new Set<Interactor>(),
    readonly legends: Legends = { invoked: new Set(), channels: new Set() },
    readonly marks = new Set<Mark>(),
    readonly params = new Set<Param>(),
    readonly parents = new Set<Parent>(),
    readonly plotAttributes = new Set<PlotAttributeName>(),
    readonly selections = new Set<Selection>(),
    readonly spaces: Spaces = { names: new Set(), sizes: new Set() },
    readonly transforms: Transforms = { bin: new Set(), names: new Set(), options: new Set() },
  ) {}

  /**
   * Group details by where the features are documented on the [API Reference][1].
   *
   * This view would be useful for connecting those features to the examples that use them.
   *
   * [1]: https://idl.uw.edu/mosaic/api/
   */
  byPackage(): ByPackage {
    const {
      params,
      selections,
      hasExpression,
      transforms,
      data,
      inputs,
      marks,
      interactors,
      plotAttributes,
      parents,
      legends,
      hasFixed,
      spec,
      spaces,
    } = this;
    return {
      core: { params, selections },
      sql: { hasExpression, transforms, data },
      inputs: { names: inputs },
      vgplot: { parents, plotAttributes, hasFixed, marks, interactors, legends, spaces },
      spec,
    };
  }

  /**
   * TODO dangotbanned: Urgently need to split into smaller classes.
   *
   * This representation is awful to work with
   */
  // oxlint-disable-next-line max-statements complexity
  byPackageJSON(): Record<string, any> {
    const {
      params,
      selections,
      hasExpression,
      transforms,
      data,
      inputs,
      marks,
      interactors,
      plotAttributes,
      parents,
      legends,
      hasFixed,
      spec,
      spaces,
    } = this;

    const result: Record<string, any> = {};
    if (params.size || selections.size) {
      const core: Record<string, any> = (result.core = {});
      if (params.size) {
        core.params = [...params];
      }
      if (selections.size) {
        core.selections = [...selections];
      }
    }
    const sql: Record<string, any> = (result.sql = hasExpression ? { hasExpression } : {});
    if (transforms.names.size) {
      sql.transforms = { names: [...transforms.names] };
      if (transforms.options.size) {
        sql.transforms.options = [...transforms.options];
      }
      if (transforms.bin.size) {
        sql.transforms.bin = [...transforms.bin];
      }
    }
    if (data.origins.size) {
      sql.data = { origins: [...data.origins] };
      if (data.fileNames.size) {
        sql.data.fileNames = [...data.fileNames];
      }
    }

    if (inputs.size) {
      result.inputs = { names: [...inputs] };
    }
    /* - `parents` should cover everything except "Sortable Table" (`table.yaml`)
     * - `spaces` requires other components to have meaning
     * - `legends` needs to be inside a plot or name one
     * - `marks` needs to be inside a parent
     * - `interactors` needs to be inside a plot
     */
    if (parents.size || plotAttributes.size || hasFixed) {
      const vgplot: Record<string, any> = (result.vgplot = {});
      if (parents.size) {
        vgplot.parents = [...parents];
      }
      if (plotAttributes.size) {
        vgplot.plotAttributes = [...plotAttributes];
      }
      if (hasFixed) {
        vgplot.hasFixed = hasFixed;
      }
      if (marks.size) {
        vgplot.marks = [...marks];
      }
      if (interactors.size) {
        vgplot.interactors = [...interactors];
      }
      if (legends.invoked.size) {
        const { invoked, channels } = legends;
        vgplot.legends = { invoked: [...invoked], channels: [...channels] };
      }
      if (spaces.names.size) {
        vgplot.spaces = { names: [...spaces.names], sizes: [...spaces.sizes] };
      }
    }

    const { meta, options: specOptions } = spec;
    if (meta.size || specOptions.size) {
      result.spec = meta.size ? { meta: [...meta] } : {};
      if (specOptions.size) {
        result.spec.options = [...specOptions];
      }
    }
    return result;
  }

  /**
   * Flatten everything that can reasonably be represented as a string #tag.
   *
   * TODO dangotbanned: Use classes for the sections and call a method on each instead of this
   * insane branching
   */
  // oxlint-disable-next-line max-statements
  asTags(): Tag[] {
    const result: Tag[] = [];
    for (const name of this.params) {
      result.push(`core${SEP}param${SEP}${name}`);
    }
    for (const name of this.selections) {
      result.push(`core${SEP}selection${SEP}${name}`);
    }
    if (this.hasExpression) {
      result.push(`sql${SEP}expression`);
    }
    for (const name of this.data.origins) {
      result.push(`sql${SEP}data${SEP}${name}`);
    }
    for (const name of this.data.fileNames) {
      // TODO @dangotbanned: remove the `data/` prefix on entry
      result.push(`internal${SEP}file${SEP}${name}`);
    }
    if (this.transforms.names.size) {
      const { names, options } = this.transforms;
      for (const name of names) {
        /* TODO @dangotbanned: might wanna restrict which kinds are added to `names` in the first place
         * - `IntervalTransform` isn't mentioned on the API ref
         * - `ColumnTransform` is spread across many different pages
         */
        result.push(`sql${SEP}transform${SEP}${name}`);
      }
      for (const name of options) {
        result.push(`sql${SEP}window${SEP}${name}`);
      }
    }

    for (const name of this.inputs) {
      result.push(`inputs${SEP}${name}`);
    }

    const { marks, interactors, parents, legends, hasFixed, spaces } = this;

    if (hasFixed) {
      result.push(`vgplot${SEP}fixed`);
    }
    for (const name of marks) {
      result.push(`vgplot${SEP}mark${SEP}${name}`);
    }
    for (const name of interactors) {
      result.push(`vgplot${SEP}interactor${SEP}${name}`);
    }
    for (const name of parents) {
      result.push(`vgplot${SEP}${name}`);
    }
    for (const name of spaces.names) {
      result.push(`vgplot${SEP}${name}`);
    }
    if (legends.invoked.size) {
      for (const name of legends.invoked) {
        result.push(`vgplot${SEP}legend${SEP}${name}`);
      }
      for (const name of legends.channels) {
        result.push(`vgplot${SEP}legend${SEP}${name}`);
      }
    }

    if (this.spec.options.size) {
      for (const name of this.spec.options) {
        result.push(`spec${SEP}${name}`);
      }
    }
    return result;
  }

  /** TODO dangotbanned: replace using `byPackage` here when there's a tabular representation. */
  finish(): ByPackage {
    return this.byPackage();
  }
}
