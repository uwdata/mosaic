import type { FileType } from '../../ast/DataNode.js';
import type * as ast from '../../ast/index.js';
import { ASTVisitor } from '../visitor.js';
import { Description, type Tag } from './Description.js';

/**
 * Summarize the features used within a top-level AST spec node.
 *
 * Intended as a metadata collection tool that produces tags we can attach to examples.
 */
export class ASTDescribe extends ASTVisitor {
  private inner: Description;

  constructor() {
    super();
    this.inner = new Description();
  }

  asTags(): Tag[] {
    return this.inner.asTags();
  }
  collect(): ReturnType<Description['finish']> {
    return this.inner.finish();
  }

  byPackageJSON(): Record<string, any> {
    return this.inner.byPackageJSON();
  }
  visitColumnParamRefNode(_node: ast.ColumnParamRefNode): void {
    this.inner.params.add('column');
  }
  visitExpressionNode(_node: ast.ExpressionNode): void {
    this.inner.hasExpression = true;
  }
  visitInputNode(node: ast.InputNode): void {
    this.inner.inputs.add(node.name);
  }
  visitParamArrayNode(_node: ast.ParamArrayNode): void {
    this.inner.params.add('array');
  }
  visitParamDateNode(_node: ast.ParamDateNode): void {
    this.inner.params.add('date');
  }
  visitParamValueNode(_node: ast.ParamValueNode): void {
    this.inner.params.add('value');
  }
  visitPlotAttributeNode(node: ast.PlotAttributeNode): void {
    this.inner.plotAttributes.add(node.name);
  }
  visitPlotFixedNode(_node: ast.PlotFixedNode): void {
    this.inner.hasFixed = true;
  }
  visitPlotInteractorNode(node: ast.PlotInteractorNode): void {
    this.inner.interactors.add(node.name);
  }
  visitPlotLegendNode(node: ast.PlotLegendNode): void {
    const { channels, invoked } = this.inner.legends;
    channels.add(node.name);
    invoked.add('for' in node.options.options ? 'standalone' : 'directive');
  }
  visitPlotMarkNode(node: ast.PlotMarkNode): void {
    this.inner.marks.add(node.name);
  }
  visitIncludeNode(_node: ast.IncludeNode): void {
    this.inner.selections.add('include');
  }
  visitSelectionNode(node: ast.SelectionNode): void {
    this.inner.selections.add(node.select);
  }

  /**
   * TODO dangotbanned: add something for {@link ast.SpecNode.plotDefaults}.
   *
   * The values are captured by {@link ASTDescribe.visitPlotAttributeNode}, but the spec-level usage
   * is more like defining a theme than plot-level.
   */
  visitSpecNode(node: ast.SpecNode): void {
    if (node['meta']) {
      const { meta: innerMeta } = this.inner;
      for (const name of ['title', 'description', 'credit'] as const) {
        if (typeof node.meta[name] === 'string') {
          innerMeta.add(name);
        }
      }
    }
  }
  visitBinTransformNode(node: ast.BinTransformNode): void {
    const { bin, names } = this.inner.transforms;
    if ('interval' in node.options.options) {
      const value = node.options.options.interval.toJSON();
      if (typeof value === 'string') {
        bin.add(value as any);
      }
    } else {
      bin.add('infer');
    }
    names.add('bin');
  }
  visitTransformNode(node: ast.TransformNode): void {
    const { names, options } = this.inner.transforms;
    names.add(node.name);
    const { distinct, orderby, partitionby } = node.options;
    if (distinct) {
      options.add('distinct');
    }
    if (orderby.length) {
      options.add('orderby');
    }
    if (partitionby.length) {
      options.add('partitionby');
    }
  }
  /** Could have detail, but there's only 2 examples that use it. */
  visitWindowFrameNode(_node: ast.WindowFrameNode): void {
    this.inner.transforms.options.add('frame');
  }
  visitFileDataNode(node: ast.FileDataNode<FileType, any>): void {
    const { origins, fileNames } = this.inner.data;
    origins.add(node.format);
    fileNames.add(node.file);
  }
  visitLiteralJSONDataNode(_node: ast.LiteralJSONDataNode): void {
    this.inner.data.origins.add('objects');
  }
  visitTableDataNode(_node: ast.TableDataNode): void {
    this.inner.data.origins.add('table');
  }
  visitParentNode(node: ast.ParentNode): void {
    //@ts-expect-error `type` is not generic in the base class, and these cases can only be plot | hconcat | vconcat
    this.inner.parents.add(node.type);
  }
  // TODO @dangotbanned: should probably be a base class
  visitSpaceNode(node: ast.HSpaceNode | ast.VSpaceNode): void {
    const { names, sizes } = this.inner.spaces;
    names.add(node.type === 'vspace' ? node.type : 'hspace');
    sizes.add(typeof node.value === 'number' ? 'pixel' : 'dimension');
  }
  visitHSpaceNode(node: ast.HSpaceNode): void {
    this.visitSpaceNode(node);
  }
  visitVSpaceNode(node: ast.VSpaceNode): void {
    this.visitSpaceNode(node);
  }
}

/** https://github.com/uwdata/mosaic/compare/ts-stack-fixes...spec/ast-visitor-1 */
export function astDescribe(spec: ast.SpecNode): ReturnType<ASTDescribe['collect']> {
  return new ASTDescribe().traverse(spec).collect();
}
