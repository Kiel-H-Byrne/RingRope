import type { LevelDef, MotionDef, PegDef, RingDef, RopeDef, SurfaceDef, SurfaceKind, TargetDef, TourMeta } from './types';

export type {
  CutPreviewHit,
  LevelDef,
  MotionDef,
  PegDef,
  RingDef,
  RopeDef,
  RopeKind,
  SurfaceDef,
  SurfaceKind,
  TargetDef,
  TourMeta,
  Vec,
  WorldEvent,
} from './types';

const peg = (id: string, x: number, y: number, motion?: MotionDef): PegDef => ({
  id,
  x,
  y,
  radius: 14,
  ...(motion ? { motion } : {}),
});

/** Standard cuttable rope from one peg to another, strung through the ring. */
const rope = (id: string, from: string, to: string, segments = 18): RopeDef => ({
  id,
  path: [from, 'ring', to],
  segments,
  kind: 'rope',
  cuttable: true,
});

/** Single-peg tether tied directly to the ring. */
const tether = (
  id: string,
  from: string,
  kind: 'rope' | 'elastic' | 'vine' | 'steel' = 'rope',
  opts?: Partial<RopeDef>,
): RopeDef => ({
  id,
  path: [from, 'ring'],
  segments: 16,
  kind,
  cuttable: kind !== 'steel',
  ...opts,
});

/** Uncuttable steel cable — either strung through the ring (zip-line) or peg-to-peg (deflector). */
const steel = (id: string, path: string[], segments = 18): RopeDef => ({
  id,
  path,
  segments,
  kind: 'steel',
  cuttable: false,
});

/** Pre-tensioned elastic band that stores energy and launches the ring when anchors are cut. */
const elastic = (
  id: string,
  path: string[],
  restScale = 0.55,
  elasticity = 1.15,
  segments = 16,
): RopeDef => ({
  id,
  path,
  segments,
  kind: 'elastic',
  cuttable: true,
  restScale,
  elasticity,
});

/** Organic living vine: cutting it hardens its anchored curve into a solid wooden chute. */
const vine = (
  id: string,
  path: string[],
  restScale = 1.18,
  segments = 20,
): RopeDef => ({
  id,
  path,
  segments,
  kind: 'vine',
  cuttable: true,
  restScale,
});

const surface = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: SurfaceKind = 'wood',
  opts?: Partial<SurfaceDef>,
): SurfaceDef => ({
  id,
  x1,
  y1,
  x2,
  y2,
  kind,
  ...opts,
});

const ring = (x: number, y: number): RingDef => ({ x, y, radius: 22, mass: 2.2 });
const cone = (x: number, y = 738, motion?: MotionDef): TargetDef => ({
  x,
  y,
  radius: 48,
  height: 120,
  settleMs: 1000,
  ...(motion ? { motion } : {}),
});

export const TOURS: TourMeta[] = [
  {
    id: 1,
    name: 'Tour 1 · Gravity Basics',
    subtitle: 'Slide, settle, and drop under real gravity.',
    accent: '#d7d4cf',
    badge: 'ROPE',
  },
  {
    id: 2,
    name: 'Tour 2 · Obstacles',
    subtitle: 'Angled ramps, rebound walls, and uncuttable steel.',
    accent: '#90c2e7',
    badge: 'STEEL',
  },
  {
    id: 3,
    name: 'Tour 3 · Elasticity',
    subtitle: 'Stored tension, slingshots, and mid-air releases.',
    accent: '#d08ce8',
    badge: 'ELASTIC',
  },
  {
    id: 4,
    name: 'Tour 4 · Living Systems',
    subtitle: 'Cut vines to freeze their curve into solid chutes.',
    accent: '#7ec876',
    badge: 'VINE',
  },
  {
    id: 5,
    name: 'Tour 5 · Machines',
    subtitle: 'Moving cranes, timed shutters, and gliding targets.',
    accent: '#f0b85a',
    badge: 'MACHINE',
  },
];

const TOUR_1 = TOURS[0].name;
const TOUR_2 = TOURS[1].name;
const TOUR_3 = TOURS[2].name;
const TOUR_4 = TOURS[3].name;
const TOUR_5 = TOURS[4].name;

export const LEVELS: LevelDef[] = [
  // =========================================================================
  // TOUR 1 · GRAVITY BASICS (1-1 to 1-5) — Original MVP levels preserved
  // =========================================================================
  {
    id: '1-1',
    tourId: 1,
    tour: TOUR_1,
    name: 'The First Cut',
    hint: 'One rope holds the ring. Swipe across it and let gravity do the rest.',
    tip: 'Swipe cleanly across the rope anywhere between the two pegs.',
    tutorial: true,
    pegs: [peg('left', 92, 180), peg('right', 908, 180)],
    ropes: [rope('a', 'left', 'right')],
    ring: ring(500, 350),
    target: cone(500),
    parCuts: 1,
  },
  {
    id: '1-2',
    tourId: 1,
    tour: TOUR_1,
    name: 'Two Ropes',
    hint: 'Cut a rope and the ring slides to the lowest point of the one that is left.',
    tip: 'Cut the symmetric top rope first, let the ring slide right, then cut the tilted rope.',
    pegs: [peg('a1', 222, 42), peg('a2', 778, 42), peg('b1', 450, 44), peg('b2', 933, 254)],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2')],
    ring: ring(500, 330),
    target: cone(756),
    parCuts: 2,
  },
  {
    id: '1-3',
    tourId: 1,
    tour: TOUR_1,
    name: 'Three Ways',
    hint: 'The ring slides toward the lower peg. Let it settle before cutting the last rope.',
    tip: 'Leave the rope anchored at the low far-left peg for last.',
    pegs: [
      peg('a1', 266, 41),
      peg('a2', 734, 41),
      peg('b1', 407, 55),
      peg('b2', 860, 165),
      peg('c1', 67, 264),
      peg('c2', 552, 45),
    ],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2'), rope('c', 'c1', 'c2')],
    ring: ring(500, 340),
    target: cone(250),
    parCuts: 3,
  },
  {
    id: '1-4',
    tourId: 1,
    tour: TOUR_1,
    name: 'Four Corners',
    hint: 'Some ropes barely move the ring. Look for the one with a peg far below the other.',
    tip: 'Leave the rope with the low right-hand peg for last — cut the other three first.',
    pegs: [
      peg('a1', 103, 270),
      peg('a2', 562, 50),
      peg('b1', 137, 95),
      peg('b2', 863, 95),
      peg('c1', 301, 45),
      peg('c2', 699, 45),
      peg('d1', 438, 50),
      peg('d2', 897, 270),
    ],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2'), rope('c', 'c1', 'c2'), rope('d', 'd1', 'd2')],
    ring: ring(500, 340),
    target: cone(711),
    parCuts: 4,
  },
  {
    id: '1-5',
    tourId: 1,
    tour: TOUR_1,
    name: 'Five Strands',
    hint: 'Five ropes, one answer. Which single rope carries the ring all the way to the cone?',
    tip: 'Only the steepest left-tilted rope (lowest far-left peg) reaches above the cone.',
    pegs: [
      peg('a1', 103, 275),
      peg('a2', 551, 55),
      peg('b1', 172, 185),
      peg('b2', 654, 55),
      peg('c1', 194, 60),
      peg('c2', 806, 60),
      peg('d1', 346, 55),
      peg('d2', 828, 185),
      peg('e1', 449, 55),
      peg('e2', 897, 275),
    ],
    ropes: [
      rope('a', 'a1', 'a2'),
      rope('b', 'b1', 'b2'),
      rope('c', 'c1', 'c2'),
      rope('d', 'd1', 'd2'),
      rope('e', 'e1', 'e2'),
    ],
    ring: ring(500, 345),
    target: cone(267),
    parCuts: 5,
  },

  // =========================================================================
  // TOUR 2 · OBSTACLES (2-1 to 2-5) — Ramps, bumpers, and uncuttable steel
  // =========================================================================
  {
    id: '2-1',
    tourId: 2,
    tour: TOUR_2,
    name: 'The Chute',
    hint: 'The cone is tucked behind a ramp. Slide the ring above the chute before dropping.',
    tip: 'Cut the right-tilted rope so the ring slides left over the ramp entrance, then drop it.',
    pegs: [
      peg('a1', 110, 265),
      peg('a2', 555, 55),
      peg('b1', 445, 55),
      peg('b2', 890, 265),
    ],
    surfaces: [
      surface('ramp1', 180, 445, 445, 555, 'wood', { bounce: 0.18 }),
      surface('blocker', 465, 625, 545, 590, 'metal'),
    ],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2')],
    ring: ring(500, 310),
    target: cone(620),
    parCuts: 2,
  },
  {
    id: '2-2',
    tourId: 2,
    tour: TOUR_2,
    name: 'Steel Zip-Line',
    hint: 'Steel cables cannot be cut. Free the ring from the rope to ride the steel track.',
    tip: 'Swipe the white rope holding the ring back — the steel rail guides it straight onto the cone.',
    pegs: [
      peg('s1', 145, 165),
      peg('s2', 835, 675),
      peg('r1', 105, 65),
      peg('r2', 495, 65),
    ],
    surfaces: [
      surface('divider', 485, 535, 485, 760, 'metal'),
    ],
    ropes: [
      steel('track', ['s1', 'ring', 's2'], 22),
      rope('hold', 'r1', 'r2'),
    ],
    ring: ring(270, 260),
    target: cone(785),
    parCuts: 1,
  },
  {
    id: '2-3',
    tourId: 2,
    tour: TOUR_2,
    name: 'Bank Shot',
    hint: 'Use the amber bumper to ricochet the ring past the center wall.',
    tip: 'Leave the left-tilted rope so the ring drops onto the left bumper and bounces over to the cone.',
    pegs: [
      peg('a1', 110, 260),
      peg('a2', 550, 50),
      peg('b1', 250, 55),
      peg('b2', 750, 55),
      peg('c1', 450, 50),
      peg('c2', 890, 260),
    ],
    surfaces: [
      surface('bumperL', 165, 465, 365, 610, 'bumper', { bounce: 0.96 }),
      surface('midBlock', 455, 460, 545, 460, 'metal'),
      surface('backboard', 625, 520, 625, 720, 'wood', { bounce: 0.2 }),
    ],
    ropes: [rope('a', 'a1', 'a2'), rope('b', 'b1', 'b2'), rope('c', 'c1', 'c2')],
    ring: ring(500, 290),
    target: cone(545),
    parCuts: 3,
  },
  {
    id: '2-4',
    tourId: 2,
    tour: TOUR_2,
    name: 'Steel Shield',
    hint: 'A taut steel wire shields the cone from a direct drop. Find the route around it.',
    tip: 'Leave the steep right-hand rope so the ring drops onto the right ramp and rolls under the shield.',
    pegs: [
      peg('a1', 240, 50),
      peg('a2', 760, 50),
      peg('b1', 455, 50),
      peg('b2', 915, 255),
      peg('sh1', 350, 455),
      peg('sh2', 645, 385),
    ],
    surfaces: [
      surface('rampR', 820, 465, 565, 575, 'wood', { bounce: 0.2 }),
    ],
    ropes: [
      rope('a', 'a1', 'a2'),
      rope('b', 'b1', 'b2'),
      steel('shield', ['sh1', 'sh2'], 14),
    ],
    ring: ring(500, 300),
    target: cone(485),
    parCuts: 2,
  },
  {
    id: '2-5',
    tourId: 2,
    tour: TOUR_2,
    name: 'Pinball Cascade',
    hint: 'Two ramps and a steel deflector chain together. Pick the one starting lane that feeds the cascade.',
    tip: 'Leave the far-left rope so the ring drops onto the top-left ramp, bounces right, and cascades to the cone.',
    pegs: [
      peg('a1', 90, 255),
      peg('a2', 540, 45),
      peg('b1', 260, 45),
      peg('b2', 740, 45),
      peg('c1', 460, 45),
      peg('c2', 910, 255),
      peg('st1', 590, 395),
      peg('st2', 840, 465),
    ],
    surfaces: [
      surface('upperL', 180, 415, 455, 505, 'wood', { bounce: 0.22 }),
      surface('lowerR', 700, 535, 425, 615, 'wood', { bounce: 0.2 }),
      surface('midCap', 465, 405, 545, 405, 'metal'),
      surface('stopL', 165, 355, 165, 460, 'metal'),
    ],
    ropes: [
      rope('a', 'a1', 'a2'),
      rope('b', 'b1', 'b2'),
      rope('c', 'c1', 'c2'),
      steel('deflect', ['st1', 'st2'], 14),
    ],
    ring: ring(500, 290),
    target: cone(340),
    parCuts: 3,
  },

  // =========================================================================
  // TOUR 3 · ELASTICITY (3-1 to 3-5) — Stored tension, slingshots, ricochets
  // =========================================================================
  {
    id: '3-1',
    tourId: 3,
    tour: TOUR_3,
    name: 'Snapback',
    hint: 'The violet elastic band is stretched tight. Cut the white anchor and let it haul the ring across!',
    tip: 'Cut the white rope on the left, let the elastic settle the ring above the cone, then cut the elastic.',
    pegs: [
      peg('el1', 590, 145),
      peg('el2', 890, 145),
      peg('h1', 120, 130),
      peg('h2', 360, 450),
    ],
    surfaces: [
      surface('guard', 490, 515, 490, 760, 'metal'),
    ],
    ropes: [
      elastic('sling', ['el1', 'ring', 'el2'], 0.48, 1.15),
      rope('anchor', 'h1', 'h2'),
    ],
    ring: ring(260, 345),
    target: cone(740),
    parCuts: 2,
  },
  {
    id: '3-2',
    tourId: 3,
    tour: TOUR_3,
    name: 'Over the Wall',
    hint: 'A tall wall blocks the path. Release the anchor so the elastic vaults the ring cleanly over it.',
    tip: 'Cut the lower white rope — the elastic catapults the ring over the wall and settles it above the cone; then cut the elastic.',
    pegs: [
      peg('el1', 595, 115),
      peg('el2', 895, 115),
      peg('a1', 110, 445),
      peg('a2', 410, 535),
    ],
    surfaces: [
      surface('tallWall', 515, 415, 515, 760, 'metal'),
    ],
    ropes: [
      elastic('catapult', ['el1', 'ring', 'el2'], 0.42, 1.35),
      rope('tie', 'a1', 'a2'),
    ],
    ring: ring(260, 465),
    target: cone(745),
    parCuts: 2,
  },
  {
    id: '3-3',
    tourId: 3,
    tour: TOUR_3,
    name: 'Tug of War',
    hint: 'Two stretched elastic bands pull in opposite directions. Choose which tension to keep!',
    tip: 'Cut the right elastic band and the top rope so the left elastic carries the ring over the left chute, then cut the left band.',
    pegs: [
      peg('elL', 195, 195),
      peg('elR', 805, 195),
      peg('top1', 350, 60),
      peg('top2', 650, 60),
    ],
    surfaces: [
      surface('chuteL', 115, 445, 325, 535, 'wood', { bounce: 0.2 }),
      surface('blockR', 620, 445, 880, 445, 'metal'),
      surface('midWall', 495, 485, 495, 760, 'metal'),
    ],
    ropes: [
      elastic('leftBand', ['elL', 'ring'], 0.45, 1.0),
      elastic('rightBand', ['elR', 'ring'], 0.45, 1.0),
      rope('hold', 'top1', 'top2'),
    ],
    ring: ring(500, 315),
    target: cone(405),
    parCuts: 3,
  },
  {
    id: '3-4',
    tourId: 3,
    tour: TOUR_3,
    name: 'Bungee Ricochet',
    hint: 'Slingshot the ring into the right bumper so it rebounds onto the shielded cone.',
    tip: 'Cut the white anchor on the left — the elastic launches the ring into the right bumper and rebounds it toward the cone; cut the elastic after impact!',
    pegs: [
      peg('el', 840, 290),
      peg('h1', 115, 195),
      peg('h2', 310, 455),
    ],
    surfaces: [
      surface('bumperR', 795, 225, 835, 505, 'bumper', { bounce: 0.9 }),
      surface('roof', 350, 480, 535, 480, 'metal'),
    ],
    ropes: [
      elastic('bungee', ['el', 'ring'], 0.36, 1.15),
      rope('hold', 'h1', 'h2'),
    ],
    ring: ring(245, 345),
    target: cone(635),
    parCuts: 2,
  },
  {
    id: '3-5',
    tourId: 3,
    tour: TOUR_3,
    name: 'Elastic Launchpad',
    hint: 'Use the elastic to haul the ring across the steel floor, then drop it into the funnel.',
    tip: 'Cut the left anchor first — once the elastic settles the ring above the right funnel, cut the elastic!',
    pegs: [
      peg('s1', 165, 455),
      peg('s2', 645, 455),
      peg('el', 740, 190),
      peg('h1', 100, 130),
      peg('h2', 320, 495),
    ],
    surfaces: [
      surface('stopR', 860, 360, 860, 740, 'metal'),
      surface('funnel', 655, 515, 760, 595, 'wood', { bounce: 0.2 }),
    ],
    ropes: [
      elastic('pull', ['el', 'ring'], 0.42, 1.05),
      rope('anchor', 'h1', 'h2'),
      steel('wire', ['s1', 's2'], 20),
    ],
    ring: ring(245, 315),
    target: cone(785),
    parCuts: 2,
  },

  // =========================================================================
  // TOUR 4 · LIVING SYSTEMS (4-1 to 4-5) — Vines harden into solid chutes
  // =========================================================================
  {
    id: '4-1',
    tourId: 4,
    tour: TOUR_4,
    name: 'Living Bridge',
    hint: 'Cutting a green vine freezes its anchored half into a solid wooden bridge!',
    tip: 'Cut the vine near its right peg so the left curve hardens into a ramp, then cut the top rope to drop the ring.',
    pegs: [
      peg('r1', 165, 75),
      peg('r2', 495, 75),
      peg('v1', 190, 415),
      peg('v2', 665, 535),
    ],
    ropes: [
      rope('top', 'r1', 'r2'),
      vine('bridge', ['v1', 'v2'], 1.03, 22),
    ],
    ring: ring(330, 240),
    target: cone(790),
    parCuts: 2,
  },
  {
    id: '4-2',
    tourId: 4,
    tour: TOUR_4,
    name: 'Shape the Slope',
    hint: 'Let the ring slide down the vine past the wall, then cut the vine to drop onto the cone.',
    tip: 'Cut the white rope first so the ring rides the vine across the center wall, then cut the vine to release it!',
    pegs: [
      peg('h1', 160, 60),
      peg('h2', 520, 60),
      peg('v1', 260, 125),
      peg('v2', 675, 495),
    ],
    surfaces: [
      surface('wall', 455, 540, 455, 760, 'metal'),
    ],
    ropes: [
      rope('hold', 'h1', 'h2'),
      vine('shaper', ['v1', 'ring', 'v2'], 1.0, 22),
    ],
    ring: ring(340, 245),
    target: cone(735),
    parCuts: 2,
  },
  {
    id: '4-3',
    tourId: 4,
    tour: TOUR_4,
    name: 'Thorn Catcher',
    hint: 'Freeze the vine right where it bridges the gap above the steel hazard.',
    tip: 'Snip the vine near its left peg so the right-anchored half forms a left-sloping chute, then drop the ring from above.',
    pegs: [
      peg('a1', 505, 65),
      peg('a2', 875, 65),
      peg('v1', 350, 530),
      peg('v2', 835, 395),
      peg('st1', 560, 610),
      peg('st2', 860, 610),
    ],
    ropes: [
      rope('top', 'a1', 'a2'),
      vine('catcher', ['v1', 'v2'], 1.02, 22),
      steel('floor', ['st1', 'st2'], 14),
    ],
    ring: ring(690, 220),
    target: cone(210),
    parCuts: 2,
  },
  {
    id: '4-4',
    tourId: 4,
    tour: TOUR_4,
    name: 'Canopy Cascade',
    hint: 'Two vines form a stacked canopy. Harden both chutes before releasing the ring.',
    tip: 'Cut the upper vine near its right peg and the lower vine near its left peg, then cut the top rope!',
    pegs: [
      peg('r1', 155, 60),
      peg('r2', 455, 60),
      peg('u1', 175, 345),
      peg('u2', 665, 455),
      peg('l1', 250, 595),
      peg('l2', 825, 475),
    ],
    ropes: [
      rope('top', 'r1', 'r2'),
      vine('upperVine', ['u1', 'u2'], 1.02, 20),
      vine('lowerVine', ['l1', 'l2'], 1.02, 20),
    ],
    ring: ring(305, 205),
    target: cone(155),
    parCuts: 3,
  },
  {
    id: '4-5',
    tourId: 4,
    tour: TOUR_4,
    name: 'Overgrown Slingshot',
    hint: 'Combine a frozen vine backboard with an elastic launch to reach the tucked cone.',
    tip: 'First freeze the right vine by snipping its bottom end, then cut the left rope and release the elastic onto the vine!',
    pegs: [
      peg('el', 745, 190),
      peg('h1', 105, 165),
      peg('h2', 310, 445),
      peg('v1', 835, 215),
      peg('v2', 715, 540),
    ],
    surfaces: [
      surface('ledge', 330, 505, 575, 505, 'metal'),
    ],
    ropes: [
      elastic('sling', ['el', 'ring'], 0.38, 1.15),
      rope('anchor', 'h1', 'h2'),
      vine('backboard', ['v1', 'v2'], 1.04, 18),
    ],
    ring: ring(240, 325),
    target: cone(635),
    parCuts: 3,
  },

  // =========================================================================
  // TOUR 5 · MACHINES (5-1 to 5-5) — Moving pegs, timed gates, moving targets
  // =========================================================================
  {
    id: '5-1',
    tourId: 5,
    tour: TOUR_5,
    name: 'Moving Crane',
    hint: 'The motorized overhead crane carries the ring along a track. Time your cut above the cone!',
    tip: 'Watch the crane glide right — snip the cable as the ring passes above the cone.',
    pegs: [
      peg('crane', 500, 125, { dx: 200, dy: 0, period: 6.4, phase: -Math.PI / 2 }),
    ],
    ropes: [tether('cable', 'crane', 'rope')],
    ring: ring(300, 325),
    target: cone(695),
    parCuts: 1,
  },
  {
    id: '5-2',
    tourId: 5,
    tour: TOUR_5,
    name: 'Timed Shutter',
    hint: 'A mechanical shutter guards the cone. Cut when the window slides open!',
    tip: 'Wait until the sliding gate moves clear of the center gap, then cut the rope so the ring drops cleanly through.',
    pegs: [
      peg('p1', 210, 110),
      peg('p2', 790, 110),
    ],
    surfaces: [
      surface('leftWall', 90, 455, 395, 455, 'metal'),
      surface('rightWall', 605, 455, 910, 455, 'metal'),
      surface('shutter', 410, 455, 590, 455, 'gate', {
        motion: { dx: 205, dy: 0, period: 3.6, phase: 0 },
      }),
    ],
    ropes: [rope('drop', 'p1', 'p2')],
    ring: ring(500, 255),
    target: cone(500),
    parCuts: 1,
  },
  {
    id: '5-3',
    tourId: 5,
    tour: TOUR_5,
    name: 'Moving Target',
    hint: 'The cone glides steadily along its floor rail. Lead your drop!',
    tip: 'The ring takes ~0.9s to fall — cut just before the gliding cone reaches the center.',
    pegs: [
      peg('p1', 175, 115),
      peg('p2', 825, 115),
    ],
    ropes: [rope('a', 'p1', 'p2')],
    ring: ring(500, 265),
    target: cone(500, 738, { dx: 250, dy: 0, period: 4.4, phase: 0 }),
    parCuts: 1,
  },
  {
    id: '5-4',
    tourId: 5,
    tour: TOUR_5,
    name: 'Clockwork Slingshot',
    hint: 'An oscillating crane stretches the elastic band across the wall. Cut to vault, then drop!',
    tip: 'Cut the white latch to let the moving elastic carry the ring over the wall, then snip the elastic above the cone.',
    pegs: [
      peg('el1', 595, 130),
      peg('piston', 875, 145, { dx: 65, dy: -45, period: 3.8, phase: 0 }),
      peg('a1', 120, 430),
      peg('a2', 410, 515),
    ],
    surfaces: [
      surface('wall', 515, 420, 515, 760, 'metal'),
    ],
    ropes: [
      elastic('spring', ['el1', 'ring', 'piston'], 0.42, 1.3),
      rope('latch', 'a1', 'a2'),
    ],
    ring: ring(275, 450),
    target: cone(735),
    parCuts: 2,
  },
  {
    id: '5-5',
    tourId: 5,
    tour: TOUR_5,
    name: 'Grand Contraption',
    hint: 'Crane, shutter, and ramp — orchestrate the whole machine for the finale.',
    tip: 'Release the ring near the left side of the crane swing so it rolls down the ramp just as the shutter opens!',
    pegs: [
      peg('crane', 385, 105, { dx: 175, dy: 0, period: 4.6, phase: -Math.PI / 2 }),
    ],
    surfaces: [
      surface('ramp', 200, 395, 540, 495, 'wood', { bounce: 0.2 }),
      surface('wallR', 835, 485, 930, 485, 'metal'),
      surface('shutter', 585, 515, 765, 515, 'gate', {
        motion: { dx: 195, dy: 0, period: 3.4, phase: Math.PI / 2 },
      }),
    ],
    ropes: [tether('craneLine', 'crane', 'rope')],
    ring: ring(210, 265),
    target: cone(755),
    parCuts: 1,
  },
];
