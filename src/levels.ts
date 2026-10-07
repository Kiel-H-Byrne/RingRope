export type RopeKind = 'rope' | 'steel' | 'vine' | 'elastic';

export interface PegDef { id: string; x: number; y: number; radius: number; }
export interface RopeDef {
  id: string;
  /** Peg ids in order along the rope. The id 'ring' lays the rope through the ring at that point; the ring is strung on it, not fixed to it. */
  path: string[];
  /** Segments per span between consecutive path nodes. */
  segments: number;
  kind?: RopeKind;
  cuttable?: boolean;
}
export interface RingDef { x: number; y: number; radius: number; mass: number; }
/** A cone standing on (x, y): `radius` is its base radius, `height` its apex height above the base. */
export interface TargetDef { x: number; y: number; radius: number; height: number; settleMs: number; }
export interface LevelDef {
  id: string;
  tour: string;
  name: string;
  hint: string;
  pegs: PegDef[];
  ropes: RopeDef[];
  ring: RingDef;
  target: TargetDef;
  parCuts: number;
}

// Level N has N ropes.
export const LEVELS: LevelDef[] = [
  {
    id: '1-1', tour: 'Tour 1 · Gravity Basics', name: 'The First Cut',
    hint: 'One rope holds the ring. Cut it and let gravity do the rest.',
    pegs: [
      { id: 'left', x: 92, y: 180, radius: 14 },
      { id: 'right', x: 908, y: 180, radius: 14 }
    ],
    ropes: [
      { id: 'rope', path: ['left', 'ring', 'right'], segments: 18, kind: 'rope', cuttable: true }
    ],
    ring: { x: 500, y: 350, radius: 22, mass: 2.2 },
    target: { x: 500, y: 738, radius: 48, height: 120, settleMs: 1000 },
    parCuts: 1
  }
];
