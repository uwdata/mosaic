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
type Select = ast.SelectionNode['select'];
type Parent = 'plot' | 'hconcat' | 'vconcat';
type Space = 'hspace' | 'vspace';
type Invoked = 'directive' | 'standalone';
type Channel = Legend['legend'];

interface Selections {
  include: boolean;
  selects: Set<Select>;
}
interface Legends {
  invoked: Set<Invoked>;
  channels: Set<Channel>;
}

interface Transforms {
  bin: Set<BinInterval | 'infer'>;
  names: Set<TransformName>;
  orderby: boolean;
  partitionby: boolean;
  distinct: boolean;
  frame: boolean;
}
interface Spaces {
  spaces: Set<Space>;
  sizeTypes: Set<'pixel' | 'dimension'>;
}

interface Meta {
  title: string | undefined;
  description: boolean;
  credit: boolean;
}

interface Data {
  fileTypes: Set<FileType>;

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
  query: boolean;
  objects: boolean;
}

export type Tag =
  | `param:${Param}`
  | `selection:${Select | 'include'}`
  | `sql:${FileType | 'expression' | 'table' | 'objects'}`
  | `file:${string}`
  | `sql:transform:${TransformName}`
  | `sql:window:${'orderby' | 'partitionby' | 'frame'}`
  | 'sql:aggregate:distinct'
  | `inputs:${Input}`
  | `vgplot:mark:${Mark}`
  | `vgplot:interactor:${Interactor}`
  | `vgplot:${Parent | Space | 'fixed'}`
  | `vgplot:legend:${Invoked | Channel}`;

export class Description {
  constructor(
    readonly data: Data = {
      fileTypes: new Set(),
      fileNames: new Set(),
      query: false,
      objects: false,
    },
    public meta: Meta = { title: undefined, description: false, credit: false },
    public hasExpression: boolean = false,
    public hasFixed: boolean = false,
    readonly inputs = new Set<Input>(),
    readonly interactors = new Set<Interactor>(),
    readonly legends: Legends = { invoked: new Set(), channels: new Set() },
    readonly marks = new Set<Mark>(),
    readonly params = new Set<Param>(),
    readonly parents = new Set<Parent>(),
    readonly plotAttributes = new Set<PlotAttributeName>(),
    readonly selections: Selections = { include: false, selects: new Set() },
    readonly spaces: Spaces = { spaces: new Set(), sizeTypes: new Set() },
    readonly transforms: Transforms = {
      bin: new Set(),
      names: new Set(),
      orderby: false,
      partitionby: false,
      distinct: false,
      frame: false,
    },
  ) {}

  /**
   * Expected to be used for self-linting the examples.
   *
   * https://github.com/uwdata/mosaic/issues/1153#issuecomment-5302826226
   */
  get hasMeta(): boolean {
    const { title, description, credit } = this.meta;
    return Boolean(title) || description || credit;
  }

  /**
   * Group details by where the features are documented on the [API Reference][1].
   *
   * This view would be useful for connecting those features to the examples that use them.
   *
   * [1]: https://idl.uw.edu/mosaic/api/
   */
  // oxlint-disable-next-line typescript/explicit-function-return-type typescript/explicit-module-boundary-types
  byPackage() {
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
      meta,
      spaces,
    } = this;
    return {
      core: { params, selections },
      sql: { hasExpression, transforms, data },
      inputs: { inputs },
      vgplot: { parents, plotAttributes, hasFixed, marks, interactors, legends, spaces },
      spec: { meta },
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
      meta,
      spaces,
    } = this;

    const result: Record<string, any> = {};
    if (params.size || selections.selects.size) {
      const core: Record<string, any> = (result.core = {});
      if (params.size) {
        core.params = [...params];
      }
      if (selections.selects.size) {
        core.selections = {
          selects: [...selections.selects],
          ...(selections.include ? { include: selections.include } : {}),
        };
      }
    }
    const sql: Record<string, any> = hasExpression ? { hasExpression } : {};
    if (transforms.names.size) {
      sql.transforms = { names: [...transforms.names] };
      for (const [k, v] of [
        ['distinct', transforms.distinct],
        ['frame', transforms.frame],
        ['orderby', transforms.orderby],
        ['partitionby', transforms.partitionby],
      ] as const) {
        if (v) {
          sql.transforms[k] = v;
        }
      }
      if (transforms.bin.size) {
        sql.transforms.bin = [...transforms.bin];
      }
    }
    if (data.fileNames.size || data.objects || data.query) {
      sql.data = data.objects ? { objects: data.objects } : {};
      if (data.query) {
        sql.data.query = data.query;
      }
      if (data.fileNames.size) {
        sql.data.fileNames = [...data.fileNames];
        sql.data.fileTypes = [...data.fileTypes];
      }
    }
    result.sql = sql;

    if (inputs.size) {
      // TODO @dangotbanned: the inner one should be called `names` or something
      result.inputs = { inputs: [...inputs] };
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
      if (spaces.spaces.size) {
        vgplot.spaces = { spaces: [...spaces.spaces], sizeTypes: [...spaces.sizeTypes] };
      }
    }

    if (meta.title) {
      result.spec = { meta };
    }
    return result;
  }

  /**
   * Flatten everything that can reasonably be represented as a string #tag.
   *
   * TODO dangotbanned: Use classes for the sections and call a method on each instead of this
   * insane branching
   */
  // oxlint-disable-next-line max-statements complexity
  asTags(): Tag[] {
    const result: Tag[] = [];
    for (const name of this.params) {
      result.push(`param:${name}`);
    }
    const { include, selects } = this.selections;
    if (selects.size) {
      if (include) {
        result.push('selection:include');
      }
      for (const name of selects) {
        result.push(`selection:${name}`);
      }
    }
    if (this.hasExpression) {
      result.push('sql:expression');
    }

    const { fileTypes, fileNames, query, objects } = this.data;
    if (query) {
      result.push('sql:table');
    }
    if (objects) {
      result.push('sql:objects');
    }
    for (const name of fileTypes) {
      result.push(`sql:${name}`);
    }
    for (const name of fileNames) {
      // TODO @dangotbanned: remove the `data/` prefix on entry
      result.push(`file:${name}`);
    }
    if (this.transforms.names.size) {
      const { names, orderby, partitionby, distinct, frame } = this.transforms;
      for (const name of names) {
        /* TODO @dangotbanned: might wanna restrict which kinds are added to `names` in the first place
         * - `IntervalTransform` isn't mentioned on the API ref
         * - `ColumnTransform` is spread across many different pages
         */
        result.push(`sql:transform:${name}`);
      }
      // TODO @dangotbanned: `window` should be a set
      if (orderby) {
        result.push('sql:window:orderby');
      }
      if (partitionby) {
        result.push('sql:window:partitionby');
      }
      if (frame) {
        result.push('sql:window:frame');
      }
      if (distinct) {
        result.push('sql:aggregate:distinct');
      }
    }

    for (const name of this.inputs) {
      result.push(`inputs:${name}`);
    }

    const {
      marks,
      interactors,
      parents,
      legends,
      hasFixed,
      spaces: { spaces },
    } = this;

    if (hasFixed) {
      result.push('vgplot:fixed');
    }
    for (const name of marks) {
      result.push(`vgplot:mark:${name}`);
    }
    for (const name of interactors) {
      result.push(`vgplot:interactor:${name}`);
    }
    for (const name of parents) {
      result.push(`vgplot:${name}`);
    }
    for (const name of spaces) {
      result.push(`vgplot:${name}`);
    }
    if (legends.invoked.size) {
      for (const name of legends.invoked) {
        result.push(`vgplot:legend:${name}`);
      }
      for (const name of legends.channels) {
        result.push(`vgplot:legend:${name}`);
      }
    }
    return result;
  }

  /** TODO dangotbanned: replace using `byPackage` here when there's a tabular representation. */
  finish(): ReturnType<Description['byPackage']> {
    return this.byPackage();
  }
}
