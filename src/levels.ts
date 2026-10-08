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
  /** Show the "swipe to cut" prompt until the first cut. */
  tutorial?: boolean;
  pegs: PegDef[];
  ropes: RopeDef[];
  ring: RingDef;
  target: TargetDef;
  parCuts: number;
}

const peg = (id: string, x: number, y: number): PegDef => ({ id, x, y, radius: 14 });
/** A rope from one peg to another, strung through the ring on the way. */
const rope = (id: string, from: string, to: string): RopeDef => ({ id, path: [from, 'ring', to], segments: 18, kind: 'rope', cuttable: true });
const ring = (x: number, y: number): RingDef => ({ x, y, radius: 22, mass: 2.2 });
const cone = (x: number): TargetDef => ({ x, y: 738, radius: 48, height: 120, settleMs: 1000 });

const TOUR_1 = 'Tour 1 · Gravity Basics';

// Level N has N ropes, all strung through the ring. Cutting a rope lets the ring go of it; what is left decides
// where the ring slides to (the lowest point of the remaining rope), and cutting the last rope drops it from there.
export const LEVELS: LevelDef[] = [
  {
    id: '1-1', tour: TOUR_1, name: 'The First Cut',
    hint: 'One rope holds the ring. Cut it and let gravity do the rest.',
    tutorial: true,
    pegs: [peg('left', 92, 180), peg('right', 908, 180)],
    ropes: [rope('a', 'left', 'right')],
    ring: ring(500, 350),
    target: cone(500),
    parCuts: 1
  },
  {
    id: '1-2', tour: TOUR_1, name: 'Two Ropes',
    hint: 'Cut a rope and the ring slides to the lowest point of the one that is left. Leave the rope that slides it to the cone.',
    pegs: [peg('a1', 222, 42), peg('a2', 778, 42), peg('b1', 450, 44), peg('b2', 933, 254)],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2')],
    ring: ring(500, 330),
    target: cone(756),
    parCuts: 2
  },
  {
    id: '1-3', tour: TOUR_1, name: 'Three Ways',
    hint: 'The ring slides toward the lower peg. Let it settle before you cut the last rope.',
    pegs: [peg('a1', 266, 41), peg('a2', 734, 41), peg('b1', 407, 55), peg('b2', 860, 165), peg('c1', 67, 264), peg('c2', 552, 45)],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2'), rope('c', 'c1', 'c2')],
    ring: ring(500, 340),
    target: cone(250),
    parCuts: 3
  },
  {
    id: '1-4', tour: TOUR_1, name: 'Four Corners',
    hint: 'Some ropes barely move the ring. Look for the one with a peg far below the other.',
    pegs: [
      peg('a1', 103, 270), peg('a2', 562, 50), peg('b1', 137, 95), peg('b2', 863, 95),
      peg('c1', 301, 45), peg('c2', 699, 45), peg('d1', 438, 50), peg('d2', 897, 270)
    ],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2'), rope('c', 'c1', 'c2'), rope('d', 'd1', 'd2')],
    ring: ring(500, 340),
    target: cone(711),
    parCuts: 4
  },
  {
    id: '1-5', tour: TOUR_1, name: 'Five Strands',
    hint: 'Five ropes, one answer. Which single rope would carry the ring to the cone?',
    pegs: [
      peg('a1', 103, 275), peg('a2', 551, 55), peg('b1', 172, 185), peg('b2', 654, 55), peg('c1', 194, 60),
      peg('c2', 806, 60), peg('d1', 346, 55), peg('d2', 828, 185), peg('e1', 449, 55), peg('e2', 897, 275)
    ],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2'), rope('c', 'c1', 'c2'), rope('d', 'd1', 'd2'), rope('e', 'e1', 'e2')],
    ring: ring(500, 345),
    target: cone(267),
    parCuts: 5
  }
];
