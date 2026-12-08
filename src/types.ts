export type RopeKind = 'rope' | 'steel' | 'vine' | 'elastic';
export type SurfaceKind = 'wood' | 'metal' | 'bumper' | 'gate';

export interface Vec {
  x: number;
  y: number;
}

export interface MotionDef {
  /** Horizontal amplitude in world px from base position. */
  dx: number;
  /** Vertical amplitude in world px from base position. */
  dy: number;
  /** Full oscillation period in seconds. */
  period: number;
  /** Starting phase in radians (default 0). */
  phase?: number;
}

export interface PegDef {
  id: string;
  x: number;
  y: number;
  radius: number;
  motion?: MotionDef;
}

export interface SurfaceDef {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Half-thickness of the surface capsule (default 7). */
  thickness?: number;
  /** Restitution 0..1 (default depends on kind). */
  bounce?: number;
  kind?: SurfaceKind;
  motion?: MotionDef;
}

export interface RopeDef {
  id: string;
  /**
   * Peg ids in order along the rope.
   * - 'ring' in the middle strings the rope through the ring (sliding thread).
   * - 'ring' at the start or end ties that end directly to the ring (tether).
   * - No 'ring' creates a peg-to-peg span (e.g. steel deflector or sagging vine).
   */
  path: string[];
  /** Segments per span between consecutive path nodes. */
  segments: number;
  kind?: RopeKind;
  cuttable?: boolean;
  /**
   * Multiplier on initial segment lengths for rest length.
   * - Elastic ropes use < 1 (default 0.58) to store pre-tension.
   * - Hanging vines can use > 1 (e.g. 1.2) to sag gracefully.
   */
  restScale?: number;
  /** Spring stiffness multiplier for elastic ropes (default 1.0). */
  elasticity?: number;
}

export interface RingDef {
  x: number;
  y: number;
  radius: number;
  mass: number;
}

/** A cone standing on (x, y): `radius` is its base radius, `height` its apex height above the base. */
export interface TargetDef {
  x: number;
  y: number;
  radius: number;
  height: number;
  settleMs: number;
  motion?: MotionDef;
}

export interface TourMeta {
  id: number;
  name: string;
  subtitle: string;
  accent: string;
  badge: string;
}

export interface LevelDef {
  id: string;
  tourId: number;
  tour: string;
  name: string;
  hint: string;
  /** Extra nudge offered after 2 retries. */
  tip?: string;
  /** Show the "swipe to cut" prompt until the first cut. */
  tutorial?: boolean;
  pegs: PegDef[];
  surfaces?: SurfaceDef[];
  ropes: RopeDef[];
  ring: RingDef;
  target: TargetDef;
  parCuts: number;
}

export type WorldEvent =
  | { type: 'ropeCut'; pos: Vec; kind: RopeKind; ropeId: string }
  | { type: 'steelClank'; pos: Vec; ropeId: string }
  | { type: 'elasticSnap'; pos: Vec; intensity: number }
  | { type: 'vineHarden'; points: Vec[]; ropeId: string }
  | { type: 'surfaceHit'; pos: Vec; speed: number; kind: SurfaceKind | 'steel' | 'vine' }
  | { type: 'ringLanded'; pos: Vec }
  | { type: 'targetSettled'; pos: Vec };

export interface CutPreviewHit {
  pos: Vec;
  kind: RopeKind;
  cuttable: boolean;
  ropeId: string;
}
