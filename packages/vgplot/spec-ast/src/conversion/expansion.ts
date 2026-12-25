import * as tsg from 'ts-json-schema-generator';

import { ensureType, ensureTypes } from '../narrow.js';

type RootReplacerFn = (members: readonly tsg.DefinitionType[]) => tsg.DefinitionType;

function unwrapAliasUnion(alias: tsg.AliasType): [string, tsg.DefinitionType[]] {
  const union = ensureType(alias.getType(), tsg.UnionType);
  return [alias.getId(), union.getTypes().map((t) => ensureType(t, tsg.DefinitionType))];
}
function wrapAliasUnion(id: string, members: readonly tsg.DefinitionType[]): tsg.AliasType {
  return new tsg.AliasType(id, new tsg.UnionType(members));
}

function wrapAnnotated(type: tsg.BaseType, annotations: tsg.Annotations): tsg.AnnotatedType {
  return new tsg.AnnotatedType(type, annotations, false);
}

function wrapDefinition(name: string, type: tsg.BaseType): tsg.DefinitionType {
  return new tsg.DefinitionType(name, type);
}

/**
 * A limited hierarchy-expansion utility.
 *
 * This tool makes a lot of assumptions about the shape of the AST, but they can only be verified at
 * runtime ({@link ensureType}) due to upstream {@link tsg.BaseType} annotations on most properties
 * and return types.
 *
 * ## Assumptions
 *
 * - `root` eventually unwraps into a `UnionType<tsg.DefinitionType[]>`
 *
 *   - It is not required for all members to unwrap into an `ObjectType`
 *   - Non-`ObjectType`s will be preserved
 * - The members are not directly referenced externally, everything goes through `root`
 * - Following the bases will not lead to type manipulation
 * - Candidate `ObjectType`s do not use `additionalProperties`
 */
export class Expander {
  constructor(readonly root: tsg.DefinitionType) {}

  static fromRoot(type: tsg.BaseType): Expander {
    return new Expander(ensureType(type, tsg.DefinitionType));
  }

  private _rootReplacer:
    | ((members: readonly tsg.DefinitionType[]) => tsg.DefinitionType)
    | undefined = undefined;

  /** Returns a closure over the original `root`, to substitute in new members. */
  get rootReplacer(): RootReplacerFn {
    if (this._rootReplacer) {
      return this._rootReplacer;
    }
    throw new TypeError('rootReplacer() requested before initialized');
  }

  set rootReplacer(fn: RootReplacerFn) {
    this._rootReplacer = fn;
  }

  /**
   * Walk down to the inner {@link tsg.UnionType}, grab members and close over where we will insert
   * the expanded versions.
   */
  unwrapRoot(): tsg.DefinitionType[] {
    const { root } = this;
    const rootName = root.getName();
    const rootInner = ensureTypes(root.getType(), [tsg.AnnotatedType, tsg.AliasType]);
    if (rootInner instanceof tsg.AnnotatedType) {
      const [id, members] = unwrapAliasUnion(ensureType(rootInner.getType(), tsg.AliasType));
      const annotations = rootInner.getAnnotations();
      this.rootReplacer = (membersNew) =>
        wrapDefinition(rootName, wrapAnnotated(wrapAliasUnion(id, membersNew), annotations));
      return members;
    } else {
      const [id, members] = unwrapAliasUnion(ensureType(rootInner, tsg.AliasType));
      this.rootReplacer = (membersNew) => wrapDefinition(rootName, wrapAliasUnion(id, membersNew));
      return members;
    }
  }
}
