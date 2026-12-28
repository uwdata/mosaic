import type { SampleClauseNode } from './sample.js';
import { JOIN_CLAUSE } from '../constants.js';
import { ColumnRefNode } from './column-ref.js';
import { FromNode } from './from.js';
import { ExprNode } from './node.js';

/** The join variant. Determines what kind of join is performed. */
export type JoinVariant = 'REGULAR' | 'CROSS' | 'NATURAL' | 'POSITIONAL' | 'ASOF' | 'NEAREST';

/**
 * The join type. Determines which values are included in the join output.
 * The types MARK, SINGLE, RIGHT_SEMI and RIGHT_ANTI are those of DuckDB's
 * query plans, which it accepts in a query as `JOIN BY (TYPE MARK)`.
 */
export type JoinType = 'INNER' | 'LEFT' | 'RIGHT' | 'FULL' | 'SEMI' | 'ANTI'
  | 'MARK' | 'SINGLE' | 'RIGHT_SEMI' | 'RIGHT_ANTI';



export class JoinNode extends FromNode {
  /** The left table to join. */
  readonly left: FromNode;
  /** The right table to join. */
  readonly right: FromNode;
  /** The join variant (REGULAR, CROSS, NATURAL, POSITIONAL, ASOF). */
  readonly joinVariant: JoinVariant;
  /** The join type (INNER, LEFT, RIGHT, FULL, SEMI, ANTI). */
  readonly joinType: JoinType;
  /**
   * The join condition as a boolean expression.
   * If specified, *using* should be `undefined`.
   */
  readonly condition?: ExprNode;
  /**
   * The join condition as shared columns to match on.
   * If specified, *condition* should be `undefined`.
   */
  readonly using?: ColumnRefNode[];
  /** A table sample to apply to join output. */
  readonly sample?: SampleClauseNode;

  /**
   * Instantiate a join node.
   * @param left The left table to join.
   * @param right The right table to join.
   * @param variant The join variant (REGULAR, CROSS, NATURAL, POSITIONAL, ASOF).
   * @param type The join type (INNER, LEFT, RIGHT, FULL, SEMI, ANTI).
   * @param condition The join condition as a boolean expression.
   *  If specified, *using* should be `undefined`.
   * @param using The join condition as shared columns to match on.
   *  If specified, *condition* should be `undefined`.
   * @param sample A table sample to apply to join output.
   */
  constructor(
    left: FromNode,
    right: FromNode,
    variant: JoinVariant = 'NATURAL',
    type: JoinType = 'INNER',
    condition?: ExprNode,
    using?: ColumnRefNode[],
    sample?: SampleClauseNode
  ) {
    super(JOIN_CLAUSE);
    this.left = left;
    this.right = right;
    this.joinVariant = variant;
    this.joinType = type;
    this.condition = condition;
    this.using = using;
    this.sample = sample;
  }
}

/** Options for a nearest-neighbor join. */
export interface NearestJoinOptions {
  /** The join type (INNER or LEFT). Default INNER. */
  type?: JoinType;
  /** The number of nearest right rows to match with each left row. Default 1. */
  count?: number;
  /**
   * Flag indicating the ranking expression is a similarity, for which
   * larger values are nearer, not a distance. Default `false`.
   */
  similarity?: boolean;
  /** Flag to allow an approximate search, such as by an index. Default `false`. */
  approximate?: boolean;
}

/**
 * A nearest-neighbor join, which matches each left row with the right rows
 * nearest to it by a ranking expression, written
 * `left JOIN right NEAREST count BY DISTANCE expr`.
 */
export class NearestJoinNode extends JoinNode {
  /** The ranking expression: a distance, or a similarity. */
  readonly ranking: ExprNode;
  /** The number of nearest right rows to match with each left row. */
  readonly count: number;
  /** Flag indicating the ranking is a similarity, not a distance. */
  readonly similarity: boolean;
  /** Flag to allow an approximate search. */
  readonly approximate: boolean;

  /**
   * Instantiate a nearest-neighbor join node.
   * @param left The left table to join.
   * @param right The right table to join.
   * @param ranking The ranking expression: a distance between a left and
   *  a right row, or a similarity.
   * @param options The nearest-neighbor join options.
   */
  constructor(
    left: FromNode,
    right: FromNode,
    ranking: ExprNode,
    options: NearestJoinOptions = {}
  ) {
    super(left, right, 'NEAREST', options.type);
    this.ranking = ranking;
    this.count = options.count ?? 1;
    this.similarity = options.similarity ?? false;
    this.approximate = options.approximate ?? false;
  }
}
