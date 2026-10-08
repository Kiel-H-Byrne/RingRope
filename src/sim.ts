import type { LevelDef, RingDef, RopeDef, RopeKind } from './levels';

export type Vec = { x: number; y: number };

// World scale: 100 px = 1 m, so the 1000×800 playfield is 10 m × 8 m.
export const PX_PER_M = 100;
export const GRAVITY = 9.8 * PX_PER_M; // px/s²

// Fixed-step position-based dynamics: SUBSTEPS small steps per step, ITERATIONS constraint passes each.
export const STEP = 1 / 120;
const SUBSTEPS = 4;
const ITERATIONS = 8;
const ROPE_KG_PER_M = 0.3;
const OUT_OF_BOUNDS_Y = 850;
const CONE_GUIDE = 14; // 1/s: how fast the cone slides a landing ring onto its axis
const ROPE_FRICTION = 1.5; // 1/s: how fast rope friction brings a sliding ring to rest relative to the rope

export function dist(a: Vec, b: Vec): number { return Math.hypot(a.x - b.x, a.y - b.y); }

function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const vx = b.x - a.x, vy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

export class Particle {
  pos: Vec;
  prev: Vec;
  vel: Vec = { x: 0, y: 0 };
  readonly invMass: number;
  /** Mass in kg; 0 pins the particle in place. */
  constructor(pos: Vec, mass: number) {
    this.pos = { ...pos };
    this.prev = { ...pos };
    this.invMass = mass > 0 ? 1 / mass : 0;
  }
}

export class Ring extends Particle {
  /** Radius of the ring's centreline. */
  readonly radius: number;
  /** Radius of the metal the ring is made of. */
  readonly tube: number;
  constructor(def: RingDef) {
    super({ x: def.x, y: def.y }, def.mass);
    this.radius = def.radius;
    this.tube = def.radius * 0.23;
  }
  /** Radius of the opening. */
  get hole(): number { return this.radius - this.tube; }
}

export class SimRope {
  readonly id: string;
  readonly kind: RopeKind;
  readonly cuttable: boolean;
  readonly stiffness: number;
  readonly particles: Particle[] = [];
  private readonly rest: number[] = [];
  private readonly broken: boolean[] = [];

  /** `nodes` are the points the rope is laid through, in order; pinned ones are fixed to a peg. */
  constructor(def: RopeDef, nodes: { pos: Vec; pinned: boolean }[]) {
    this.id = def.id;
    this.kind = def.kind ?? 'rope';
    this.cuttable = def.cuttable ?? true;
    this.stiffness = this.kind === 'elastic' ? 0.8 : this.kind === 'rope' ? 0.96 : 1;
    const n = def.segments;
    const massOf = (a: Vec, b: Vec) => ROPE_KG_PER_M * (dist(a, b) / n) / PX_PER_M;
    this.particles.push(new Particle(nodes[0].pos, nodes[0].pinned ? 0 : massOf(nodes[0].pos, nodes[1].pos)));
    for (let k = 0; k + 1 < nodes.length; k++) {
      const a = nodes[k].pos, b = nodes[k + 1].pos;
      const rest = dist(a, b) / n;
      const mass = massOf(a, b);
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const pinned = i === n && nodes[k + 1].pinned;
        this.particles.push(new Particle({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, pinned ? 0 : mass));
        this.rest.push(rest);
        this.broken.push(false);
      }
    }
  }

  /** Unbroken stretches of the rope, as particle chains. */
  get runs(): Particle[][] {
    const out: Particle[][] = [];
    let run = [this.particles[0]];
    for (let i = 0; i < this.broken.length; i++) {
      if (this.broken[i]) { out.push(run); run = [this.particles[i + 1]]; }
      else run.push(this.particles[i + 1]);
    }
    out.push(run);
    return out;
  }

  /** Ropes only resist stretching: a slack rope offers no push. */
  solve(reverse: boolean) {
    const n = this.rest.length;
    for (let j = 0; j < n; j++) {
      const i = reverse ? n - 1 - j : j;
      if (this.broken[i]) continue;
      const a = this.particles[i], b = this.particles[i + 1];
      const w = a.invMass + b.invMass;
      if (w === 0) continue;
      const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y;
      const d = Math.hypot(dx, dy);
      if (d <= this.rest[i]) continue;
      const k = this.stiffness * (d - this.rest[i]) / (d * w);
      a.pos.x += dx * k * a.invMass; a.pos.y += dy * k * a.invMass;
      b.pos.x -= dx * k * b.invMass; b.pos.y -= dy * k * b.invMass;
    }
  }

  /** Indices of intact segments the swipe crosses; one per run of adjacent segments. */
  crossings(start: Vec, end: Vec): number[] {
    if (!this.cuttable) return [];
    const r = { x: end.x - start.x, y: end.y - start.y };
    const hits: number[] = [];
    for (let i = 0; i < this.broken.length; i++) {
      if (this.broken[i]) continue;
      const a = this.particles[i].pos, b = this.particles[i + 1].pos;
      const q = { x: b.x - a.x, y: b.y - a.y };
      const cross = r.x * q.y - r.y * q.x;
      if (Math.abs(cross) < 0.0001) continue;
      const s = ((a.x - start.x) * q.y - (a.y - start.y) * q.x) / cross;
      const u = ((a.x - start.x) * r.y - (a.y - start.y) * r.x) / cross;
      if (s >= 0 && s <= 1 && u >= 0 && u <= 1 && (hits.length === 0 || hits[hits.length - 1] < i - 1)) hits.push(i);
    }
    return hits;
  }

  /** The intact segment closest to the swipe path, for forgiving near-miss swipes. */
  nearest(start: Vec, end: Vec): { index: number; distance: number } | null {
    if (!this.cuttable) return null;
    let best: { index: number; distance: number } | null = null;
    for (let i = 0; i < this.broken.length; i++) {
      if (this.broken[i]) continue;
      const a = this.particles[i].pos, b = this.particles[i + 1].pos;
      const distance = Math.min(distToSegment(a, start, end), distToSegment(b, start, end), distToSegment(start, a, b), distToSegment(end, a, b));
      if (!best || distance < best.distance) best = { index: i, distance };
    }
    return best;
  }

  sever(index: number) { this.broken[index] = true; }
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
      if (d < best) { best = d; this.index = i; }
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
  rub(ring: Ring, amount: number) {
    const a = this.rope.particles[this.index], b = this.rope.particles[this.index + 1];
    const s = Math.max(0, Math.min(1, this.project(this.index, ring.pos)));
    const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len, ty = dy / len;
    const sliding = (ring.vel.x - (a.vel.x * (1 - s) + b.vel.x * s)) * tx + (ring.vel.y - (a.vel.y * (1 - s) + b.vel.y * s)) * ty;
    const slowed = sliding * Math.min(1, amount);
    ring.vel.x -= slowed * tx; ring.vel.y -= slowed * ty;
  }

  /** Position of the ring along segment `index`, 0 at its start and 1 at its end. */
  private project(index: number, ring: Vec): number {
    const a = this.rope.particles[index].pos, b = this.rope.particles[index + 1].pos;
    const vx = b.x - a.x, vy = b.y - a.y;
    return ((ring.x - a.x) * vx + (ring.y - a.y) * vy) / (vx * vx + vy * vy || 1);
  }

  /** Pulls the ring (and the rope, by its share of the mass) onto the rope. */
  solve(ring: Ring) {
    const { rope } = this;
    let t = this.project(this.index, ring.pos);
    // Hop to the neighbouring segment once the ring is along it; otherwise it is rounding an outside corner.
    if (t > 1 && this.index + 2 < rope.particles.length) {
      const next = this.project(this.index + 1, ring.pos);
      if (next >= 0) { this.index++; t = next; }
    } else if (t < 0 && this.index > 0) {
      const next = this.project(this.index - 1, ring.pos);
      if (next <= 1) { this.index--; t = next; }
    }
    const s = Math.max(0, Math.min(1, t));
    const a = rope.particles[this.index], b = rope.particles[this.index + 1];
    const cx = ring.pos.x - (a.pos.x + (b.pos.x - a.pos.x) * s);
    const cy = ring.pos.y - (a.pos.y + (b.pos.y - a.pos.y) * s);
    const w = ring.invMass + (1 - s) * (1 - s) * a.invMass + s * s * b.invMass;
    if (w === 0) return;
    ring.pos.x -= cx * ring.invMass / w; ring.pos.y -= cy * ring.invMass / w;
    a.pos.x += cx * (1 - s) * a.invMass / w; a.pos.y += cy * (1 - s) * a.invMass / w;
    b.pos.x += cx * s * b.invMass / w; b.pos.y += cy * s * b.invMass / w;
  }
}

export class World {
  readonly level: LevelDef;
  readonly ring: Ring;
  readonly ropes: SimRope[] = [];
  private readonly threads: Thread[] = [];
  settleTimer = 0;
  /** True on steps where the ring is resting on the cone. */
  landed = false;
  private readonly bodies: Particle[];

  constructor(level: LevelDef) {
    this.level = level;
    this.ring = new Ring(level.ring);
    const pegs = new Map(level.pegs.map(p => [p.id, p]));
    for (const def of level.ropes) {
      const nodes = def.path.map(id => {
        if (id === 'ring') return { pos: this.ring.pos, pinned: false };
        const peg = pegs.get(id);
        if (!peg) throw new Error(`Rope ${def.id} references unknown peg ${id}`);
        return { pos: { x: peg.x, y: peg.y }, pinned: true };
      });
      const rope = new SimRope(def, nodes);
      this.ropes.push(rope);
      if (def.path.includes('ring')) this.threads.push(new Thread(rope, this.ring.pos));
    }
    const bodies = new Set<Particle>([this.ring]);
    for (const rope of this.ropes) for (const p of rope.particles) if (p.invMass > 0) bodies.add(p);
    this.bodies = [...bodies];
    this.relax();
  }

  get settled(): boolean { return this.settleTimer >= this.level.target.settleMs; }
  get outOfBounds(): boolean { return this.ring.pos.y > OUT_OF_BOUNDS_Y; }

  /** Unit direction the ring faces: the average direction of the ropes it is strung on, or null once it is free of all of them. */
  get ringAxis(): Vec | null {
    let x = 0, y = 0;
    for (const thread of this.threads) {
      const t = thread.tangent;
      // Orient every rope rightwards so opposite-pointing ropes reinforce rather than cancel.
      const side = t.x < 0 ? -1 : 1;
      x += t.x * side; y += t.y * side;
    }
    const len = Math.hypot(x, y);
    return len > 0 ? { x: x / len, y: y / len } : null;
  }

  /** Height the ring comes to rest at on the cone: where the cone is exactly as wide as the ring's opening. */
  get restY(): number {
    const { target } = this.level;
    return target.y - target.height * (1 - this.ring.hole / target.radius);
  }

  step(dt: number) {
    this.advance(dt, 0);
    this.resolveTarget(dt);
  }

  /** Let the rope take up its load so the level starts at rest rather than sagging on the first frame. */
  private relax() {
    // Run (with heavy drag) until the ring has stopped, however far the ropes have to carry it.
    for (let i = 0, calm = 0; i < 1200 && calm < 60; i++) {
      this.advance(STEP, 10);
      calm = Math.hypot(this.ring.vel.x, this.ring.vel.y) < 2 ? calm + 1 : 0;
    }
    for (const p of this.bodies) { p.vel.x = 0; p.vel.y = 0; }
  }

  /** `damping` is velocity drag in 1/s; gameplay uses none so everything falls at exactly g. */
  private advance(dt: number, damping: number) {
    const h = dt / SUBSTEPS;
    const drag = Math.max(0, 1 - damping * h);
    for (let s = 0; s < SUBSTEPS; s++) {
      for (const p of this.bodies) {
        p.prev.x = p.pos.x; p.prev.y = p.pos.y;
        p.vel.y += GRAVITY * h;
        p.pos.x += p.vel.x * h; p.pos.y += p.vel.y * h;
      }
      for (let k = 0; k < ITERATIONS; k++) {
        for (const rope of this.ropes) rope.solve(k % 2 === 1);
        for (const thread of this.threads) thread.solve(this.ring);
      }
      for (const p of this.bodies) {
        p.vel.x = (p.pos.x - p.prev.x) / h * drag;
        p.vel.y = (p.pos.y - p.prev.y) / h * drag;
      }
      for (const thread of this.threads) thread.rub(this.ring, ROPE_FRICTION * h);
    }
  }

  private resolveTarget(dt: number) {
    const { target } = this.level;
    const ring = this.ring;
    const restY = this.restY;
    const catchRadius = target.radius + ring.radius * 0.9;
    const caught = ring.vel.y >= -80 && dist(ring.pos, { x: target.x, y: restY }) <= catchRadius;
    this.landed = false;
    if (!caught) {
      this.settleTimer = 0;
      return;
    }
    // The cone guides the ring onto its axis and soaks up sideways motion.
    ring.pos.x += (target.x - ring.pos.x) * (1 - Math.exp(-CONE_GUIDE * dt));
    ring.vel.x *= 0.65 ** (dt * 60);
    if (ring.pos.y >= restY) {
      ring.pos.y = restY;
      ring.vel.y *= -0.12;
      if (Math.abs(ring.vel.y) < 60) ring.vel.y = 0;
      this.landed = true;
      this.settleTimer += dt * 1000;
    }
  }

  /** Severs every rope segment the swipe crosses (or the nearest one within `radius` if it crosses none). Returns the number severed. */
  cut(start: Vec, end: Vec, radius: number): number {
    let severed = 0;
    for (const rope of this.ropes) {
      for (const index of rope.crossings(start, end)) { this.sever(rope, index); severed++; }
    }
    // A blade through the ring crosses every rope in its opening, however the swipe happens to meet each one.
    if (distToSegment(this.ring.pos, start, end) <= this.ring.radius) {
      for (const thread of [...this.threads]) {
        if (!thread.rope.cuttable) continue;
        this.sever(thread.rope, thread.index);
        severed++;
      }
    }
    if (severed > 0) return severed;

    let best: { rope: SimRope; index: number; distance: number } | null = null;
    for (const rope of this.ropes) {
      const hit = rope.nearest(start, end);
      if (hit && hit.distance <= radius && (!best || hit.distance < best.distance)) best = { rope, ...hit };
    }
    if (!best) return 0;
    this.sever(best.rope, best.index);
    return 1;
  }

  /** Breaks a segment. The ring lets go of that rope entirely, and the cut pieces fall on their own. */
  private sever(rope: SimRope, index: number) {
    rope.sever(index);
    for (let i = this.threads.length - 1; i >= 0; i--) if (this.threads[i].rope === rope) this.threads.splice(i, 1);
  }
}
