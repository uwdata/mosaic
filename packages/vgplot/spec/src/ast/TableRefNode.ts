import { TableRefNode as SqlTableRefNode } from '@uwdata/mosaic-sql';
import { TABLE_REF } from '../constants.js';
import { ASTNode } from './ASTNode.js';
import type { CodegenContext } from '../ast-to-esm.js';

export class TableRefNode extends ASTNode<SqlTableRefNode, string[]> {
  static parse(ids: readonly unknown[]): TableRefNode {
    if (!ids.length) {
      throw new TypeError('An empty array cannot be parsed into a TableRefNode');
    }
    return new this(ids.map(String));
  }
  constructor(readonly table: string[]) {
    super(TABLE_REF);
  }

  instantiate(): SqlTableRefNode {
    return new SqlTableRefNode(this.table);
  }

  codegen(ctx: CodegenContext): string {
    const ids = this.table.map(id => JSON.stringify(id)).join(', ');
    return `${ctx.ns()}${TABLE_REF}(${ids})`;
  }

  toJSON(): string[] {
    return this.table;
  }
}
