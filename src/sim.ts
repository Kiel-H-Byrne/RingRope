import type {
  CutPreviewHit,
  LevelDef,
  MotionDef,
  RingDef,
  RopeDef,
  RopeKind,
  SurfaceDef,
  SurfaceKind,
  Vec,
  WorldEvent,
} from './types';

export type { Vec, WorldEvent, CutPreviewHit };

// World scale: 100 px = 1 m, so the 1000×800 playfield is 10 m × 8 m.
export const PX_PER_M = 100;
export const GRAVITY = 9.8 * PX_PER_M; // px/s²

// Fixed-step position-based dynamics: SUBSTEPS small steps per step, ITERATIONS constraint passes each.
export const STEP = 1 / 120;
const SUBSTEPS = 4;
const ITERATIONS = 8;
const ROPE_KG_PER_M = 0.3;
const OUT_OF_BOUNDS_Y = 850;
const OUT_OF_BOUNDS_X_MIN = -140;
const OUT_OF_BOUNDS_X_MAX = 1140;
const CONE_GUIDE = 14; // 1/s: how fast the cone slides a landing ring onto its axis
const ROPE_FRICTION = 1.5; // 1/s: how fast rope friction brings a sliding ring to rest relative to the rope
const STEEL_FRICTION = 0.25; // 1/s: slick brass-on-steel zip-line sliding
const BASE_ELASTIC_K = 15; // kg/s²: default elastic spring stiffness (smooth, readable slingshot)
const ELASTIC_DAMPING = 1.4; // kg/s: internal elastic damping

export function dist(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function closestPointOnSegment(p: Vec, a: Vec, b: Vec): { x: number; y: number; t: number } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq > 1e-8 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq)) : 0;
  return { x: a.x + vx * t, y: a.y + vy * t, t };
}

function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const c = closestPointOnSegment(p, a, b);
  return Math.hypot(p.x - c.x, p.y - c.y);
}

function evalMotion(motion: MotionDef | undefined, t: number): { dx: number; dy: number; vx: number; vy: number } {
  if (!motion || motion.period <= 0) return { dx: 0, dy: 0, vx: 0, vy: 0 };
  const omega = (Math.PI * 2) / motion.period;
  const angle = omega * t + (motion.phase ?? 0);
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  return {
    dx: motion.dx * s,
    dy: motion.dy * s,
    vx: motion.dx * omega * c,
    vy: motion.dy * omega * c,
  };
}

export class Particle {
  pos: Vec;
  prev: Vec;
  vel: Vec = { x: 0, y: 0 };
  invMass: number;
  pinned: boolean;
  pegId?: string;
  hardened = false;

  /** Mass in kg; 0 pins the particle in place. */
  constructor(pos: Vec, mass: number, pegId?: string) {
    this.pos = { ...pos };
    this.prev = { ...pos };
    this.pinned = mass <= 0;
    this.invMass = mass > 0 ? 1 / mass : 0;
    this.pegId = pegId;
  }

  freeze() {
    this.pinned = true;
    this.invMass = 0;
    this.vel.x = 0;
    this.vel.y = 0;
    this.prev.x = this.pos.x;
    this.prev.y = this.pos.y;
    this.hardened = true;
  }
}

export class Ring extends Particle {
  /** Radius of the ring's centreline. */
  readonly radius: number;
  /** Radius of the metal the ring is made of. */
  readonly tube: number;
  readonly mass: number;

  constructor(def: RingDef) {
    super({ x: def.x, y: def.y }, def.mass);
    this.radius = def.radius;
    this.tube = def.radius * 0.23;
    this.mass = def.mass;
  }

  /** Radius of the opening. */
  get hole(): number {
    return this.radius - this.tube;
  }
}

export class SimRope {
  readonly id: string;
  readonly kind: RopeKind;
  readonly cuttable: boolean;
  readonly stiffness: number;
  readonly elasticity: number;
  readonly particles: Particle[] = [];
  readonly rest: number[] = [];
  readonly broken: boolean[] = [];
  readonly hasRing: boolean;
  readonly ringEnd: 'none' | 'start' | 'end' | 'middle';
  readonly totalRestLength: number;
  /** Live stretch ratio for elastic ropes (>= 1 when stretched past rest length). */
  stretchRatio = 1;
  /** True once a vine has been cut and its anchored segments have hardened into a solid chute. */
  hardened = false;
  /** Tracks whether elastic snap SFX has fired after tension release. */
  snapFired = false;
  /** Dynamic per-segment ceiling when an elastic rope is actively stretched. */
  private dynamicSegCap = 0;

  /** `nodes` are the points the rope is laid through, in order; pinned ones are fixed to a peg. */
  constructor(def: RopeDef, nodes: { pos: Vec; pinned: boolean; pegId?: string }[]) {
    this.id = def.id;
    this.kind = def.kind ?? 'rope';
    this.cuttable = def.cuttable ?? (this.kind !== 'steel');
    this.stiffness = this.kind === 'elastic' ? 0.85 : this.kind === 'rope' ? 0.96 : 1;
    this.elasticity = def.elasticity ?? 1;
    const restScale = def.restScale ?? (this.kind === 'elastic' ? 0.58 : 1);

    const ringIdx = def.path.indexOf('ring');
    this.hasRing = ringIdx !== -1;
    this.ringEnd =
      ringIdx === -1
        ? 'none'
        : ringIdx === 0
          ? 'start'
          : ringIdx === def.path.length - 1
            ? 'end'
            : 'middle';

    const n = def.segments;
    const massOf = (a: Vec, b: Vec) => (ROPE_KG_PER_M * (dist(a, b) / n)) / PX_PER_M;
    let totalRest = 0;

    this.particles.push(
      new Particle(
        nodes[0].pos,
        nodes[0].pinned ? 0 : massOf(nodes[0].pos, nodes[1].pos),
        nodes[0].pegId,
      ),
    );
    for (let k = 0; k + 1 < nodes.length; k++) {
      const a = nodes[k].pos;
      const b = nodes[k + 1].pos;
      const segRest = (dist(a, b) / n) * restScale;
      const mass = massOf(a, b);
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const pinned = i === n && nodes[k + 1].pinned;
        const pegId = i === n ? nodes[k + 1].pegId : undefined;
        this.particles.push(
          new Particle(
            { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
            pinned ? 0 : mass,
            pegId,
          ),
        );
        this.rest.push(segRest);
        this.broken.push(false);
        totalRest += segRest;
      }
    }
    this.totalRestLength = totalRest;
  }

  get intact(): boolean {
    for (let i = 0; i < this.broken.length; i++) if (this.broken[i]) return false;
    return true;
  }

  /** Unbroken stretches of the rope, as particle chains. */
  get runs(): Particle[][] {
    const out: Particle[][] = [];
    let run = [this.particles[0]];
    for (let i = 0; i < this.broken.length; i++) {
      if (this.broken[i]) {
        out.push(run);
        run = [this.particles[i + 1]];
      } else {
        run.push(this.particles[i + 1]);
      }
    }
    out.push(run);
    return out;
  }

  /** Updates elastic tension cap based on current span length between endpoints/ring. */
  setElasticSpan(currentSpanLen: number) {
    this.stretchRatio = Math.max(1, currentSpanLen / Math.max(1, this.totalRestLength));
    this.dynamicSegCap = Math.max(
      this.rest[0] ?? 1,
      (currentSpanLen * 1.005) / Math.max(1, this.rest.length),
    );
  }

  clearElasticSpan() {
    this.stretchRatio = 1;
    this.dynamicSegCap = 0;
  }

  /** Ropes only resist stretching: a slack rope offers no push. */
  solve(reverse: boolean) {
    const n = this.rest.length;
    const useDynamicCap = this.kind === 'elastic' && this.intact && this.dynamicSegCap > 0;
    for (let j = 0; j < n; j++) {
      const i = reverse ? n - 1 - j : j;
      if (this.broken[i]) continue;
      const a = this.particles[i];
      const b = this.particles[i + 1];
      const w = a.invMass + b.invMass;
      if (w === 0) continue;
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const d = Math.hypot(dx, dy);
      const targetLen = useDynamicCap ? Math.max(this.rest[i], this.dynamicSegCap) : this.rest[i];
      if (d <= targetLen) continue;
      const k = (this.stiffness * (d - targetLen)) / (d * w);
      a.pos.x += dx * k * a.invMass;
      a.pos.y += dy * k * a.invMass;
      b.pos.x -= dx * k * b.invMass;
      b.pos.y -= dy * k * b.invMass;
    }
  }

  /** Indices and exact world hit points of intact segments the swipe crosses; one per run of adjacent segments. */
  crossingsDetailed(start: Vec, end: Vec): { index: number; pos: Vec }[] {
    const r = { x: end.x - start.x, y: end.y - start.y };
    const hits: { index: number; pos: Vec }[] = [];
    for (let i = 0; i < this.broken.length; i++) {
      if (this.broken[i]) continue;
      if (this.hardened && this.particles[i].hardened && this.particles[i + 1].hardened) continue;
      const a = this.particles[i].pos;
      const b = this.particles[i + 1].pos;
      const q = { x: b.x - a.x, y: b.y - a.y };
      const cross = r.x * q.y - r.y * q.x;
      if (Math.abs(cross) < 0.0001) continue;
      const s = ((a.x - start.x) * q.y - (a.y - start.y) * q.x) / cross;
      const u = ((a.x - start.x) * r.y - (a.y - start.y) * r.x) / cross;
      if (s >= 0 && s <= 1 && u >= 0 && u <= 1 && (hits.length === 0 || hits[hits.length - 1].index < i - 1)) {
        hits.push({ index: i, pos: { x: a.x + q.x * u, y: a.y + q.y * u } });
      }
    }
    return hits;
  }

  /** Indices of intact segments the swipe crosses (cuttable ropes only). */
  crossings(start: Vec, end: Vec): number[] {
    if (!this.cuttable) return [];
    return this.crossingsDetailed(start, end).map((h) => h.index);
  }

  /** The intact segment closest to the swipe path, for forgiving near-miss swipes. */
  nearest(start: Vec, end: Vec): { index: number; distance: number; pos: Vec } | null {
    if (!this.cuttable) return null;
    let best: { index: number; distance: number; pos: Vec } | null = null;
    for (let i = 0; i < this.broken.length; i++) {
      if (this.broken[i]) continue;
      if (this.hardened && this.particles[i].hardened && this.particles[i + 1].hardened) continue;
      const a = this.particles[i].pos;
      const b = this.particles[i + 1].pos;
      const distance = Math.min(
        distToSegment(a, start, end),
        distToSegment(b, start, end),
        distToSegment(start, a, b),
        distToSegment(end, a, b),
      );
      if (!best || distance < best.distance) {
        best = {
          index: i,
          distance,
          pos: { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 },
        };
      }
    }
    return best;
  }

  sever(index: number) {
    this.broken[index] = true;
    this.clearElasticSpan();
  }

  /**
   * Living vine mechanic: after cutting, every segment stretch still anchored to a peg
   * freezes its current curved shape into a solid organic chute/bridge.
   */
  hardenAnchored(): Vec[] {
    const frozenPoints: Vec[] = [];
    for (const run of this.runs) {
      const anchored = run.some((p) => p.pegId !== undefined);
      if (!anchored || run.length < 2) continue;
      for (const p of run) {
        p.freeze();
        frozenPoints.push({ x: p.pos.x, y: p.pos.y });
      }
    }
    if (frozenPoints.length > 0) this.hardened = true;
    return frozenPoints;
  }
}

/**
 * The ring strung on a rope. Nothing joins the two: the ring is held on the rope's centreline
 * but slides along it freely. Once the rope is cut the ring lets go of it for good.
 */
class Thread {
  readonly rope: SimRope;
  /** The segment the ring is currently on. */
  index: number;

  constructor(rope: SimRope, ring: Vec) {
    this.rope = rope;
    let best = Infinity;
    this.index = 0;
    for (let i = 0; i + 1 < rope.particles.length; i++) {
      const d = distToSegment(ring, rope.particles[i].pos, rope.particles[i + 1].pos);
      if (d < best) {
        best = d;
        this.index = i;
      }
    }
  }

  /** Unit direction of the rope where the ring is, smoothed over the neighbouring segments. */
  get tangent(): Vec {
    const { rope, index } = this;
    const a = rope.particles[Math.max(index - 1, 0)].pos;
    const b = rope.particles[Math.min(index + 2, rope.particles.length - 1)].pos;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  }

  /**
   * Rope friction: slows the ring's sliding along the rope, but not its motion together with the rope,
   * so a ring falling with a cut rope still falls at exactly g.
   */
  rub(ring: Ring, dt: number) {
    const friction = this.rope.kind === 'steel' ? STEEL_FRICTION : ROPE_FRICTION;
    const amount = friction * dt;
    const a = this.rope.particles[this.index];
    const b = this.rope.particles[this.index + 1];
    const s = Math.max(0, Math.min(1, this.project(this.index, ring.pos)));
    const dx = b.pos.x - a.pos.x;
    const dy = b.pos.y - a.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const sliding =
      (ring.vel.x - (a.vel.x * (1 - s) + b.vel.x * s)) * tx +
      (ring.vel.y - (a.vel.y * (1 - s) + b.vel.y * s)) * ty;
    const slowed = sliding * Math.min(1, amount);
    ring.vel.x -= slowed * tx;
    ring.vel.y -= slowed * ty;
  }

  /** Position of the ring along segment `index`, 0 at its start and 1 at its end. */
  private project(index: number, ring: Vec): number {
    const a = this.rope.particles[index].pos;
    const b = this.rope.particles[index + 1].pos;
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    return ((ring.x - a.x) * vx + (ring.y - a.y) * vy) / (vx * vx + vy * vy || 1);
  }

  /** Pulls the ring (and the rope, by its share of the mass) onto the rope. */
  solve(ring: Ring) {
    const { rope } = this;
    let t = this.project(this.index, ring.pos);
    // Hop to the neighbouring segment once the ring is along it; otherwise it is rounding an outside corner.
    if (t > 1 && this.index + 2 < rope.particles.length) {
      const next = this.project(this.index + 1, ring.pos);
      if (next >= 0) {
        this.index++;
        t = next;
      }
    } else if (t < 0 && this.index > 0) {
      const next = this.project(this.index - 1, ring.pos);
      if (next <= 1) {
        this.index--;
        t = next;
      }
    }
    const s = Math.max(0, Math.min(1, t));
    const a = rope.particles[this.index];
    const b = rope.particles[this.index + 1];
    const cx = ring.pos.x - (a.pos.x + (b.pos.x - a.pos.x) * s);
    const cy = ring.pos.y - (a.pos.y + (b.pos.y - a.pos.y) * s);
    const w = ring.invMass + (1 - s) * (1 - s) * a.invMass + s * s * b.invMass;
    if (w === 0) return;
    ring.pos.x -= (cx * ring.invMass) / w;
    ring.pos.y -= (cy * ring.invMass) / w;
    a.pos.x += (cx * (1 - s) * a.invMass) / w;
    a.pos.y += (cy * (1 - s) * a.invMass) / w;
    b.pos.x += (cx * s * b.invMass) / w;
    b.pos.y += (cy * s * b.invMass) / w;
  }
}

/**
 * A rope whose end is tied directly to the ring (e.g. a single-peg bungee or pendulum tether).
 */
class Tether {
  readonly rope: SimRope;
  readonly endParticleIndex: number;

  constructor(rope: SimRope, end: 'start' | 'end') {
    this.rope = rope;
    this.endParticleIndex = end === 'start' ? 0 : rope.particles.length - 1;
  }

  get tangent(): Vec {
    const p = this.rope.particles;
    const i = this.endParticleIndex;
    const other = i === 0 ? Math.min(2, p.length - 1) : Math.max(0, p.length - 3);
    const dx = p[other].pos.x - p[i].pos.x;
    const dy = p[other].pos.y - p[i].pos.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  }

  solve(ring: Ring) {
    const p = this.rope.particles[this.endParticleIndex];
    const cx = ring.pos.x - p.pos.x;
    const cy = ring.pos.y - p.pos.y;
    const w = ring.invMass + p.invMass;
    if (w === 0) return;
    ring.pos.x -= (cx * ring.invMass) / w;
    ring.pos.y -= (cy * ring.invMass) / w;
    p.pos.x += (cx * p.invMass) / w;
    p.pos.y += (cy * p.invMass) / w;
  }
}

interface CollisionContact {
  nx: number;
  ny: number;
  vnPre: number;
  bounce: number;
  friction: number;
  pos: Vec;
  kind: SurfaceKind | 'steel' | 'vine';
  id: string;
}

export class World {
  readonly level: LevelDef;
  readonly ring: Ring;
  readonly ropes: SimRope[] = [];
  readonly surfaces: SurfaceDef[];
  private readonly threads: Thread[] = [];
  private readonly tethers: Tether[] = [];
  private readonly pegMap: Map<string, { x: number; y: number; motion?: MotionDef }>;
  private readonly pinnedParticles: Particle[] = [];
  private readonly bodies: Particle[];
  private readonly events: WorldEvent[] = [];
  private readonly hitCooldown = new Map<string, number>();

  time = 0;
  settleTimer = 0;
  /** Multiplier on horizontal target catch tolerance (e.g. Wide Cone > 1, Slim Cone < 1). */
  catchScale = 1;
  /** Optional vertical shift to restY for custom catcher shapes (finger, hook, etc.). */
  restOffsetY = 0;
  /** True on steps where the ring is resting on the target. */
  landed = false;
  /** Horizontal offset (px) from the target center when the ring first entered the catch zone. */
  landingErrorPx: number | null = null;
  private wasLanded = false;
  private settledEmitted = false;
  hasCut = false;
  calmTime = 0;

  constructor(level: LevelDef, opts?: { catchScale?: number; restOffsetY?: number }) {
    this.level = level;
    this.catchScale = opts?.catchScale ?? 1;
    this.restOffsetY = opts?.restOffsetY ?? 0;
    this.ring = new Ring(level.ring);
    this.surfaces = level.surfaces ?? [];
    this.pegMap = new Map(level.pegs.map((p) => [p.id, { x: p.x, y: p.y, motion: p.motion }]));

    for (const def of level.ropes) {
      const nodes = def.path.map((id) => {
        if (id === 'ring') return { pos: this.ring.pos, pinned: false };
        const peg = this.pegMap.get(id);
        if (!peg) throw new Error(`Rope ${def.id} references unknown peg ${id}`);
        const m = evalMotion(peg.motion, 0);
        return { pos: { x: peg.x + m.dx, y: peg.y + m.dy }, pinned: true, pegId: id };
      });
      const rope = new SimRope(def, nodes);
      this.ropes.push(rope);
      if (rope.ringEnd === 'middle') {
        this.threads.push(new Thread(rope, this.ring.pos));
      } else if (rope.ringEnd === 'start' || rope.ringEnd === 'end') {
        this.tethers.push(new Tether(rope, rope.ringEnd));
      }
    }

    const bodies = new Set<Particle>([this.ring]);
    for (const rope of this.ropes) {
      for (const p of rope.particles) {
        if (p.invMass > 0) bodies.add(p);
        else if (p.pegId) this.pinnedParticles.push(p);
      }
    }
    this.bodies = [...bodies];
    this.relax();
    this.events.length = 0;
  }

  /** Returns and clears all simulation events generated since the last drain. */
  drainEvents(): WorldEvent[] {
    return this.events.splice(0, this.events.length);
  }

  get settled(): boolean {
    return this.settleTimer >= this.level.target.settleMs;
  }

  get settleProgress(): number {
    return Math.max(0, Math.min(1, this.settleTimer / this.level.target.settleMs));
  }

  get outOfBounds(): boolean {
    return (
      this.ring.pos.y > OUT_OF_BOUNDS_Y ||
      this.ring.pos.x < OUT_OF_BOUNDS_X_MIN ||
      this.ring.pos.x > OUT_OF_BOUNDS_X_MAX
    );
  }

  /** True when the player has made a cut and the ring has come to a complete stop away from the cone with no cuttable ropes still holding it. */
  get isStuck(): boolean {
    if (!this.hasCut || this.landed || this.outOfBounds) return false;
    const hasCuttableAttached =
      this.threads.some((t) => t.rope.cuttable) || this.tethers.some((t) => t.rope.cuttable);
    const hasMovingElements =
      this.level.pegs.some((p) => p.motion) ||
      this.surfaces.some((s) => s.motion) ||
      Boolean(this.level.target.motion);
    return !hasCuttableAttached && !hasMovingElements && this.calmTime > 1.8;
  }

  /** Live position of a peg at current sim time. */
  pegPos(pegId: string, t = this.time): Vec {
    const peg = this.pegMap.get(pegId);
    if (!peg) return { x: 0, y: 0 };
    const m = evalMotion(peg.motion, t);
    return { x: peg.x + m.dx, y: peg.y + m.dy };
  }

  /** Live endpoints and velocity of a surface at current sim time. */
  surfaceState(s: SurfaceDef, t = this.time): { a: Vec; b: Vec; vel: Vec } {
    const m = evalMotion(s.motion, t);
    return {
      a: { x: s.x1 + m.dx, y: s.y1 + m.dy },
      b: { x: s.x2 + m.dx, y: s.y2 + m.dy },
      vel: { x: m.vx, y: m.vy },
    };
  }

  /** Live position and velocity of the target cone at current sim time. */
  targetState(t = this.time): { pos: Vec; vel: Vec } {
    const { target } = this.level;
    const m = evalMotion(target.motion, t);
    return {
      pos: { x: target.x + m.dx, y: target.y + m.dy },
      vel: { x: m.vx, y: m.vy },
    };
  }

  /** Unit direction the ring faces: the average direction of the ropes it is strung on, or null once it is free of all of them. */
  get ringAxis(): Vec | null {
    let x = 0;
    let y = 0;
    for (const thread of this.threads) {
      const t = thread.tangent;
      // Orient every rope rightwards so opposite-pointing ropes reinforce rather than cancel.
      const side = t.x < 0 ? -1 : 1;
      x += t.x * side;
      y += t.y * side;
    }
    for (const tether of this.tethers) {
      const t = tether.tangent;
      const side = t.x < 0 ? -1 : 1;
      x += t.x * side;
      y += t.y * side;
    }
    const len = Math.hypot(x, y);
    return len > 0 ? { x: x / len, y: y / len } : null;
  }

  /** Height the ring comes to rest at on the target: where the cone/shaft is as wide as the ring's opening. */
  get restY(): number {
    const { target } = this.level;
    const pos = this.targetState().pos;
    return pos.y - target.height * (1 - this.ring.hole / target.radius) + this.restOffsetY;
  }

  step(dt: number) {
    this.advance(dt, 0, true);
    this.resolveTarget(dt);
    const speed = Math.hypot(this.ring.vel.x, this.ring.vel.y);
    this.calmTime = speed < 8 && !this.landed ? this.calmTime + dt : 0;
  }

  /** Let the rope take up its load so the level starts at rest rather than sagging on the first frame. */
  private relax() {
    // Run (with heavy drag) until the ring has stopped, however far the ropes have to carry it.
    for (let i = 0, calm = 0; i < 1400 && calm < 60; i++) {
      this.advance(STEP, 10, false);
      const v = Math.hypot(this.ring.vel.x, this.ring.vel.y);
      calm = v < 2 ? calm + 1 : 0;
    }
    for (const p of this.bodies) {
      p.vel.x = 0;
      p.vel.y = 0;
      p.prev.x = p.pos.x;
      p.prev.y = p.pos.y;
    }
    // Reset elastic snap flags after initial load settle.
    for (const rope of this.ropes) rope.snapFired = false;
  }

  /** Applies Hookean spring pull from intact stretched elastic ropes onto the ring. */
  private applyElasticForces(h: number, emitEvents: boolean) {
    for (const rope of this.ropes) {
      if (rope.kind !== 'elastic' || !rope.intact || !rope.hasRing) {
        if (rope.kind === 'elastic') rope.clearElasticSpan();
        continue;
      }
      const kSpring = BASE_ELASTIC_K * rope.elasticity;

      if (rope.ringEnd === 'start' || rope.ringEnd === 'end') {
        const anchorIdx = rope.ringEnd === 'start' ? rope.particles.length - 1 : 0;
        const anchor = rope.particles[anchorIdx];
        const dx = anchor.pos.x - this.ring.pos.x;
        const dy = anchor.pos.y - this.ring.pos.y;
        const L = Math.hypot(dx, dy);
        const prevStretch = rope.stretchRatio;
        rope.setElasticSpan(L);

        if (L > rope.totalRestLength && L > 1e-4) {
          const ux = dx / L;
          const uy = dy / L;
          const stretch = L - rope.totalRestLength;
          // Radial velocity along the elastic cord (positive = moving toward anchor).
          const vAlong =
            (this.ring.vel.x - anchor.vel.x) * ux + (this.ring.vel.y - anchor.vel.y) * uy;
          const force = Math.max(0, kSpring * stretch - ELASTIC_DAMPING * vAlong);
          this.ring.vel.x += force * ux * this.ring.invMass * h;
          this.ring.vel.y += force * uy * this.ring.invMass * h;

          if (emitEvents && !rope.snapFired && prevStretch > 1.15 && vAlong > 120) {
            rope.snapFired = true;
            this.events.push({
              type: 'elasticSnap',
              pos: { x: this.ring.pos.x, y: this.ring.pos.y },
              intensity: Math.min(1, (prevStretch - 1) * 1.4),
            });
          }
        }
      } else if (rope.ringEnd === 'middle') {
        const a = rope.particles[0];
        const b = rope.particles[rope.particles.length - 1];
        const dx1 = a.pos.x - this.ring.pos.x;
        const dy1 = a.pos.y - this.ring.pos.y;
        const dx2 = b.pos.x - this.ring.pos.x;
        const dy2 = b.pos.y - this.ring.pos.y;
        const L1 = Math.hypot(dx1, dy1);
        const L2 = Math.hypot(dx2, dy2);
        const L = L1 + L2;
        const prevStretch = rope.stretchRatio;
        rope.setElasticSpan(L);

        if (L > rope.totalRestLength && L1 > 1e-4 && L2 > 1e-4) {
          const ux = dx1 / L1 + dx2 / L2;
          const uy = dy1 / L1 + dy2 / L2;
          const uLen = Math.hypot(ux, uy);
          const stretch = L - rope.totalRestLength;
          const tension = kSpring * stretch;
          let fx = tension * ux;
          let fy = tension * uy;
          if (uLen > 1e-4) {
            const nx = ux / uLen;
            const ny = uy / uLen;
            const vAlong = this.ring.vel.x * nx + this.ring.vel.y * ny;
            fx -= ELASTIC_DAMPING * vAlong * nx;
            fy -= ELASTIC_DAMPING * vAlong * ny;
            if (emitEvents && !rope.snapFired && prevStretch > 1.15 && vAlong > 120) {
              rope.snapFired = true;
              this.events.push({
                type: 'elasticSnap',
                pos: { x: this.ring.pos.x, y: this.ring.pos.y },
                intensity: Math.min(1, (prevStretch - 1) * 1.4),
              });
            }
          }
          this.ring.vel.x += fx * this.ring.invMass * h;
          this.ring.vel.y += fy * this.ring.invMass * h;
        }
      }
    }
  }

  /** Collides the ring with solid surfaces, non-threaded steel wires, and hardened vines. */
  private resolveRingCollisions(
    t: number,
    preVel: Vec,
    contacts: CollisionContact[],
    recordContacts: boolean,
  ) {
    const ring = this.ring;

    // 1. Static & moving surfaces (ramps, walls, bumpers, gates)
    for (const s of this.surfaces) {
      const st = this.surfaceState(s, t);
      const thick = s.thickness ?? 7;
      const minDist = ring.radius + thick;
      const c = closestPointOnSegment(ring.pos, st.a, st.b);
      let dx = ring.pos.x - c.x;
      let dy = ring.pos.y - c.y;
      let d = Math.hypot(dx, dy);
      if (d < minDist) {
        let nx: number;
        let ny: number;
        if (d < 1e-5) {
          const sx = st.b.x - st.a.x;
          const sy = st.b.y - st.a.y;
          const sl = Math.hypot(sx, sy) || 1;
          nx = -sy / sl;
          ny = sx / sl;
          if (ny > 0) {
            nx = -nx;
            ny = -ny;
          }
          d = 0;
        } else {
          nx = dx / d;
          ny = dy / d;
        }
        const pen = minDist - d;
        ring.pos.x += nx * pen;
        ring.pos.y += ny * pen;

        if (recordContacts) {
          const kind = s.kind ?? 'wood';
          const defaultBounce = kind === 'bumper' ? 0.88 : kind === 'metal' || kind === 'gate' ? 0.42 : 0.3;
          const bounce = s.bounce ?? defaultBounce;
          const friction = kind === 'bumper' ? 0.15 : kind === 'metal' ? 0.25 : 0.38;
          const vnPre = (preVel.x - st.vel.x) * nx + (preVel.y - st.vel.y) * ny;
          contacts.push({
            nx,
            ny,
            vnPre,
            bounce,
            friction,
            pos: { x: c.x, y: c.y },
            kind,
            id: `surf:${s.id}`,
          });
        }
      }
    }

    // 2. Non-threaded steel cables (taut metallic deflectors) & hardened vines (frozen organic chutes)
    for (const rope of this.ropes) {
      const isSteelBarrier = rope.kind === 'steel' && !rope.hasRing;
      const isHardenedVine = rope.kind === 'vine' && rope.hardened;
      if (!isSteelBarrier && !isHardenedVine) continue;

      const thick = isSteelBarrier ? 5 : 6;
      const minDist = ring.radius + thick;
      for (let i = 0; i < rope.broken.length; i++) {
        if (rope.broken[i]) continue;
        const pa = rope.particles[i];
        const pb = rope.particles[i + 1];
        if (isHardenedVine && (!pa.hardened || !pb.hardened)) continue;

        const c = closestPointOnSegment(ring.pos, pa.pos, pb.pos);
        const dx = ring.pos.x - c.x;
        const dy = ring.pos.y - c.y;
        let d = Math.hypot(dx, dy);
        if (d < minDist) {
          let nx: number;
          let ny: number;
          if (d < 1e-4) {
            const sx = pb.pos.x - pa.pos.x;
            const sy = pb.pos.y - pa.pos.y;
            const sl = Math.hypot(sx, sy) || 1;
            nx = -sy / sl;
            ny = sx / sl;
            if (ny > 0) {
              nx = -nx;
              ny = -ny;
            }
            d = 0;
          } else {
            nx = dx / d;
            ny = dy / d;
          }
          const pen = minDist - d;
          ring.pos.x += nx * pen;
          ring.pos.y += ny * pen;

          // Steel cable subtly flexes on impact for tactile visual feedback.
          if (isSteelBarrier) {
            if (pa.invMass > 0) {
              pa.pos.x -= nx * pen * 0.08 * (1 - c.t);
              pa.pos.y -= ny * pen * 0.08 * (1 - c.t);
            }
            if (pb.invMass > 0) {
              pb.pos.x -= nx * pen * 0.08 * c.t;
              pb.pos.y -= ny * pen * 0.08 * c.t;
            }
          }

          if (recordContacts) {
            const vnPre = preVel.x * nx + preVel.y * ny;
            contacts.push({
              nx,
              ny,
              vnPre,
              bounce: isSteelBarrier ? 0.56 : 0.2,
              friction: isSteelBarrier ? 0.22 : 0.28,
              pos: { x: c.x, y: c.y },
              kind: isSteelBarrier ? 'steel' : 'vine',
              id: `rope:${rope.id}`,
            });
          }
        }
      }
    }
  }

  /** Gently keeps loose dynamic rope particles from falling visually through solid walls/ramps. */
  private resolveRopeSurfaceCollisions(t: number) {
    if (this.surfaces.length === 0) return;
    for (const s of this.surfaces) {
      const st = this.surfaceState(s, t);
      const minDist = (s.thickness ?? 7) + 3;
      for (const rope of this.ropes) {
        // Skip intact elastic/steel ropes to preserve taut geometry; collide dynamic cut/loose segments.
        if (rope.intact && (rope.kind === 'steel' || rope.kind === 'elastic')) continue;
        for (const p of rope.particles) {
          if (p.invMass === 0) continue;
          const c = closestPointOnSegment(p.pos, st.a, st.b);
          const dx = p.pos.x - c.x;
          const dy = p.pos.y - c.y;
          const d = Math.hypot(dx, dy);
          if (d < minDist && d > 1e-5) {
            const pen = minDist - d;
            p.pos.x += (dx / d) * pen;
            p.pos.y += (dy / d) * pen;
          }
        }
      }
    }
  }

  /** `damping` is velocity drag in 1/s; gameplay uses none so everything falls at exactly g. */
  private advance(dt: number, damping: number, advanceClock: boolean) {
    const h = dt / SUBSTEPS;
    const drag = Math.max(0, 1 - damping * h);

    for (let s = 0; s < SUBSTEPS; s++) {
      if (advanceClock) this.time += h;
      const t = this.time;

      // Update animated pegs first so rope anchors carry velocity cleanly.
      for (const p of this.pinnedParticles) {
        if (!p.pegId) continue;
        const peg = this.pegMap.get(p.pegId);
        if (!peg || !peg.motion) continue;
        const m = evalMotion(peg.motion, t);
        p.prev.x = p.pos.x;
        p.prev.y = p.pos.y;
        p.pos.x = peg.x + m.dx;
        p.pos.y = peg.y + m.dy;
        p.vel.x = m.vx;
        p.vel.y = m.vy;
      }

      // Apply gravity + elastic spring forces.
      for (const p of this.bodies) {
        if (p.invMass === 0) continue;
        p.prev.x = p.pos.x;
        p.prev.y = p.pos.y;
        p.vel.y += GRAVITY * h;
      }
      this.applyElasticForces(h, advanceClock);

      for (const p of this.bodies) {
        if (p.invMass === 0) continue;
        p.pos.x += p.vel.x * h;
        p.pos.y += p.vel.y * h;
      }

      const preRingVel = { x: this.ring.vel.x, y: this.ring.vel.y };
      const contacts: CollisionContact[] = [];

      for (let k = 0; k < ITERATIONS; k++) {
        for (const rope of this.ropes) rope.solve(k % 2 === 1);
        for (const thread of this.threads) thread.solve(this.ring);
        for (const tether of this.tethers) tether.solve(this.ring);
        this.resolveRingCollisions(t, preRingVel, contacts, k === 0);
      }
      this.resolveRopeSurfaceCollisions(t);

      for (const p of this.bodies) {
        if (p.invMass === 0) continue;
        p.vel.x = ((p.pos.x - p.prev.x) / h) * drag;
        p.vel.y = ((p.pos.y - p.prev.y) / h) * drag;
      }

      // Apply bounce restitution and rolling friction for active ring surface contacts.
      if (contacts.length > 0 && damping === 0) {
        // Deduplicate by surface id keeping strongest impact.
        const bestById = new Map<string, CollisionContact>();
        for (const ct of contacts) {
          const prev = bestById.get(ct.id);
          if (!prev || ct.vnPre < prev.vnPre) bestById.set(ct.id, ct);
        }
        for (const ct of bestById.values()) {
          const vnPost = this.ring.vel.x * ct.nx + this.ring.vel.y * ct.ny;
          if (ct.vnPre < -45) {
            const desiredVn = -ct.bounce * ct.vnPre;
            if (desiredVn > vnPost) {
              const dv = desiredVn - vnPost;
              this.ring.vel.x += ct.nx * dv;
              this.ring.vel.y += ct.ny * dv;
            }
          }
          // Tangential rolling resistance along the ramp/surface.
          const tx = -ct.ny;
          const ty = ct.nx;
          const vt = this.ring.vel.x * tx + this.ring.vel.y * ty;
          const slow = vt * Math.min(1, ct.friction * h);
          this.ring.vel.x -= slow * tx;
          this.ring.vel.y -= slow * ty;

          if (advanceClock && ct.vnPre < -95) {
            const lastHit = this.hitCooldown.get(ct.id) ?? -1;
            if (t - lastHit > 0.08) {
              this.hitCooldown.set(ct.id, t);
              this.events.push({
                type: 'surfaceHit',
                pos: ct.pos,
                speed: -ct.vnPre,
                kind: ct.kind,
              });
            }
          }
        }
      }

      for (const thread of this.threads) thread.rub(this.ring, h);
    }
  }

  private resolveTarget(dt: number) {
    const { target } = this.level;
    const tState = this.targetState();
    const ring = this.ring;
    const restY = this.restY;
    const apexY = tState.pos.y - target.height;

    // Tight, honest catch window around the target tip (~31.6 px base vs old 67.8 px):
    // a ring falling a full ring-width away from the tip will cleanly miss.
    const baseHoriz = ring.hole * 1.45 + 7;
    const horizTol = baseHoriz * this.catchScale + (this.wasLanded ? 12 : 0);
    const dx = Math.abs(ring.pos.x - tState.pos.x);
    const caught =
      ring.vel.y - tState.vel.y >= -80 &&
      dx <= horizTol &&
      ring.pos.y >= apexY - 12 &&
      ring.pos.y <= restY + 36;

    this.landed = false;
    if (!caught) {
      this.settleTimer = 0;
      this.wasLanded = false;
      // Only clear recorded entry precision if the ring actually left the target area
      // (not during the tiny -0.12 micro-bounce right on landing).
      if (dx > horizTol + 24 || ring.pos.y < apexY - 28 || ring.pos.y > restY + 48) {
        this.landingErrorPx = null;
      }
      return;
    }

    // Record exact bullseye accuracy on initial catch entry before CONE_GUIDE centers the ring.
    if (this.landingErrorPx === null) {
      const relVx = ring.vel.x - tState.vel.x;
      const relVy = Math.max(120, ring.vel.y - tState.vel.y);
      const tToRest = Math.max(0, (restY - ring.pos.y) / relVy);
      const projectedX = ring.pos.x + relVx * tToRest;
      const projErr = Math.abs(projectedX - tState.pos.x);
      this.landingErrorPx = Math.min(dx, projErr);
    }

    // The cone guides the ring onto its axis and carries it smoothly if the cone is moving.
    ring.pos.x += tState.vel.x * dt;
    ring.pos.x += (tState.pos.x - ring.pos.x) * (1 - Math.exp(-CONE_GUIDE * dt));
    ring.vel.x = tState.vel.x + (ring.vel.x - tState.vel.x) * 0.65 ** (dt * 60);

    if (ring.pos.y >= restY) {
      ring.pos.y = restY;
      ring.vel.y = tState.vel.y + (ring.vel.y - tState.vel.y) * -0.12;
      if (Math.abs(ring.vel.y - tState.vel.y) < 60) ring.vel.y = tState.vel.y;
      this.landed = true;
      if (!this.wasLanded) {
        this.wasLanded = true;
        this.events.push({ type: 'ringLanded', pos: { x: tState.pos.x, y: restY } });
      }
      this.settleTimer += dt * 1000;
      if (!this.settledEmitted && this.settleTimer >= target.settleMs) {
        this.settledEmitted = true;
        this.events.push({ type: 'targetSettled', pos: { x: tState.pos.x, y: restY } });
      }
    }
  }

  /** Non-mutating preview of what a swipe from `start` to `end` will hit, for live aiming feedback. */
  previewCut(start: Vec, end: Vec, radius: number): CutPreviewHit[] {
    const hits: CutPreviewHit[] = [];
    const hitRopes = new Set<SimRope>();

    for (const rope of this.ropes) {
      const crossings = rope.crossingsDetailed(start, end);
      for (const h of crossings) {
        hits.push({ pos: h.pos, kind: rope.kind, cuttable: rope.cuttable, ropeId: rope.id });
        if (rope.cuttable) hitRopes.add(rope);
      }
    }

    if (distToSegment(this.ring.pos, start, end) <= this.ring.radius) {
      for (const thread of this.threads) {
        if (hitRopes.has(thread.rope)) continue;
        hits.push({
          pos: { x: this.ring.pos.x, y: this.ring.pos.y },
          kind: thread.rope.kind,
          cuttable: thread.rope.cuttable,
          ropeId: thread.rope.id,
        });
        if (thread.rope.cuttable) hitRopes.add(thread.rope);
      }
      for (const tether of this.tethers) {
        if (hitRopes.has(tether.rope)) continue;
        hits.push({
          pos: { x: this.ring.pos.x, y: this.ring.pos.y },
          kind: tether.rope.kind,
          cuttable: tether.rope.cuttable,
          ropeId: tether.rope.id,
        });
        if (tether.rope.cuttable) hitRopes.add(tether.rope);
      }
    }

    if (hitRopes.size > 0) return hits;

    // Near-miss forgiving target if no cuttable rope was directly crossed.
    let best: { rope: SimRope; distance: number; pos: Vec } | null = null;
    for (const rope of this.ropes) {
      const hit = rope.nearest(start, end);
      if (hit && hit.distance <= radius && (!best || hit.distance < best.distance)) {
        best = { rope, distance: hit.distance, pos: hit.pos };
      }
    }
    if (best) {
      hits.push({ pos: best.pos, kind: best.rope.kind, cuttable: true, ropeId: best.rope.id });
    }
    return hits;
  }

  /** Severs every cuttable rope segment the swipe crosses (or the nearest one within `radius` if it crosses none). Returns the number severed. */
  cut(start: Vec, end: Vec, radius: number): number {
    let severed = 0;

    for (const rope of this.ropes) {
      const crossings = rope.crossingsDetailed(start, end);
      if (crossings.length === 0) continue;
      if (!rope.cuttable) {
        this.events.push({ type: 'steelClank', pos: crossings[0].pos, ropeId: rope.id });
        continue;
      }
      for (const hit of crossings) {
        this.sever(rope, hit.index, hit.pos);
        severed++;
      }
    }

    // A blade through the ring crosses every cuttable rope in its opening, however the swipe happens to meet each one.
    if (distToSegment(this.ring.pos, start, end) <= this.ring.radius) {
      for (const thread of [...this.threads]) {
        if (!thread.rope.cuttable) {
          this.events.push({
            type: 'steelClank',
            pos: { x: this.ring.pos.x, y: this.ring.pos.y },
            ropeId: thread.rope.id,
          });
          continue;
        }
        this.sever(thread.rope, thread.index, { x: this.ring.pos.x, y: this.ring.pos.y });
        severed++;
      }
      for (const tether of [...this.tethers]) {
        if (!tether.rope.cuttable) {
          this.events.push({
            type: 'steelClank',
            pos: { x: this.ring.pos.x, y: this.ring.pos.y },
            ropeId: tether.rope.id,
          });
          continue;
        }
        const segIdx = Math.min(tether.endParticleIndex, tether.rope.broken.length - 1);
        this.sever(tether.rope, segIdx, { x: this.ring.pos.x, y: this.ring.pos.y });
        severed++;
      }
    }

    if (severed > 0) {
      this.hasCut = true;
      return severed;
    }

    let best: { rope: SimRope; index: number; distance: number; pos: Vec } | null = null;
    for (const rope of this.ropes) {
      const hit = rope.nearest(start, end);
      if (hit && hit.distance <= radius && (!best || hit.distance < best.distance)) {
        best = { rope, ...hit };
      }
    }
    if (!best) return 0;
    this.sever(best.rope, best.index, best.pos);
    this.hasCut = true;
    return 1;
  }

  /** Breaks a segment. The ring lets go of that rope entirely, and the cut pieces react by material. */
  private sever(rope: SimRope, index: number, hitPos: Vec) {
    const wasStretchedElastic = rope.kind === 'elastic' && rope.stretchRatio > 1.12;
    const wasThreadedOnRing =
      this.threads.some((t) => t.rope === rope) || this.tethers.some((t) => t.rope === rope);

    rope.sever(index);
    for (let i = this.threads.length - 1; i >= 0; i--) {
      if (this.threads[i].rope === rope) this.threads.splice(i, 1);
    }
    for (let i = this.tethers.length - 1; i >= 0; i--) {
      if (this.tethers[i].rope === rope) this.tethers.splice(i, 1);
    }

    this.events.push({ type: 'ropeCut', pos: hitPos, kind: rope.kind, ropeId: rope.id });

    if (wasStretchedElastic) {
      this.events.push({ type: 'elasticSnap', pos: hitPos, intensity: 0.7 });
    }

    if (rope.kind === 'vine') {
      const frozen = rope.hardenAnchored();
      if (frozen.length > 0) {
        // If the ring overlaps the newly hardened vine, gently place it on the upper side
        // without injecting a fake PBD velocity impulse.
        if (wasThreadedOnRing) {
          const minDist = this.ring.radius + 7;
          for (let pass = 0; pass < 4; pass++) {
            for (let i = 0; i < rope.broken.length; i++) {
              if (rope.broken[i]) continue;
              const pa = rope.particles[i];
              const pb = rope.particles[i + 1];
              if (!pa.hardened || !pb.hardened) continue;
              const c = closestPointOnSegment(this.ring.pos, pa.pos, pb.pos);
              const dx = this.ring.pos.x - c.x;
              const dy = this.ring.pos.y - c.y;
              const d = Math.hypot(dx, dy);
              if (d < minDist) {
                const sx = pb.pos.x - pa.pos.x;
                const sy = pb.pos.y - pa.pos.y;
                const sl = Math.hypot(sx, sy) || 1;
                let nx = -sy / sl;
                let ny = sx / sl;
                if (ny > 0) {
                  nx = -nx;
                  ny = -ny;
                }
                const push = minDist - d + 0.5;
                this.ring.pos.x += nx * push;
                this.ring.pos.y += ny * push;
              }
            }
          }
          this.ring.prev.x = this.ring.pos.x;
          this.ring.prev.y = this.ring.pos.y;
        }
        this.events.push({ type: 'vineHarden', points: frozen, ropeId: rope.id });
      }
    }
  }
}
