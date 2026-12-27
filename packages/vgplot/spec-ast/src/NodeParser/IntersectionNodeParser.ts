import * as tsg from 'ts-json-schema-generator';

interface Annotated extends tsg.AnnotatedType {
  getType(): tsg.ObjectType;
}

interface Definition extends tsg.DefinitionType {
  getType(): Annotated;
}

interface Intersection extends tsg.IntersectionType {
  getTypes(): [Definition, Definition];
}

interface Union extends tsg.UnionType {
  getTypes(): Intersection[];
}

function isDefinitionObject(type: tsg.BaseType): type is Definition {
  if (type instanceof tsg.DefinitionType) {
    const inner = type.getType();
    return inner instanceof tsg.AnnotatedType && inner.getType() instanceof tsg.ObjectType;
  }
  return false;
}

function isIntersectionObjects(type: tsg.BaseType): type is Intersection {
  return (
    type instanceof tsg.IntersectionType &&
    type.getTypes().length === 2 &&
    type.getTypes().every(isDefinitionObject)
  );
}

function isUnionIntersectionObjects(type: tsg.BaseType): type is Union {
  return type instanceof tsg.UnionType && isIntersectionObjects(type.getTypes()[0]);
}

export class IntersectionNodeParser extends tsg.IntersectionNodeParser {
  constructor(
    typeChecker: tsg.tsApi.Checker,
    childNodeParser: tsg.NodeParser,
    readonly rewriteBaseTypes: (type: tsg.ObjectType) => tsg.AnnotatedType | tsg.ObjectType,
  ) {
    super(typeChecker, childNodeParser);
  }

  createType(node: tsg.ts.IntersectionTypeNode, context: tsg.Context): tsg.BaseType {
    const result = super.createType(node, context);
    if (!isUnionIntersectionObjects(result)) {
      return result;
    }
    const nameUnion = context.getReference()?.getText();
    if (!nameUnion) {
      throw new TypeError(`Expected context to have a reference node in:\n${node.getFullText()}`);
    }
    return new tsg.UnionType(
      result
        .getTypes()
        .entries()
        .map(([idx, intersection]) => {
          const name = `${nameUnion}${idx + 1}`;
          const obj = new tsg.ObjectType(`object-${name}`, intersection.getTypes(), [], false);
          return new tsg.DefinitionType(name, this.rewriteBaseTypes(obj));
        })
        .toArray(),
    );
  }
}
