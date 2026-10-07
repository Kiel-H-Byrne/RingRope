import './style.css';

type Vec = { x: number; y: number };
type RopeKind = 'rope' | 'steel' | 'vine' | 'elastic';

interface PegDef { id: string; x: number; y: number; radius: number; }
interface RopeDef {
  id: string;
  a: string;
  b: string;
  segments: number;
  kind?: RopeKind;
  cuttable?: boolean;
}
interface RingDef { x: number; y: number; radius: number; mass: number; }
interface TargetDef { x: number; y: number; radius: number; settleMs: number; }
interface LevelDef {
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

const LEVELS: LevelDef[] = [
  {
    id: '1-1', tour: 'Tour 1 · Gravity Basics', name: 'The First Cut',
    hint: 'Cut both supporting rope spans. Let gravity do the rest.',
    pegs: [
      { id: 'left', x: 92, y: 180, radius: 14 },
      { id: 'right', x: 908, y: 180, radius: 14 }
    ],
    ropes: [
      { id: 'leftSupport', a: 'left', b: 'ring', segments: 18, kind: 'rope', cuttable: true },
      { id: 'rightSupport', a: 'ring', b: 'right', segments: 18, kind: 'rope', cuttable: true }
    ],
    ring: { x: 500, y: 350, radius: 22, mass: 2.2 },
    target: { x: 500, y: 738, radius: 48, settleMs: 1000 },
    parCuts: 2
  }
];

const COLORS = {
  bg: '#0b0e17', panel: '#111725', panel2: '#171f30', text: '#eef2ff', muted: '#8994ae', rope: '#d7d4cf', ropeShadow: '#726e67', steel: '#adb5bd', vine: '#7aa66c', elastic: '#c589d6', brass: '#c59a42', brassHi: '#f0c85f', peg: '#9aa5b8', target: '#65d6ae', danger: '#f47f7f'
};

function add(a: Vec, b: Vec): Vec { return { x: a.x + b.x, y: a.y + b.y }; }
function sub(a: Vec, b: Vec): Vec { return { x: a.x - b.x, y: a.y - b.y }; }
function mul(a: Vec, n: number): Vec { return { x: a.x * n, y: a.y * n }; }
function len(a: Vec): number { return Math.hypot(a.x, a.y); }
function norm(a: Vec): Vec { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; }
function dist(a: Vec, b: Vec): number { return len(sub(a, b)); }
function clamp(n: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, n)); }

class Particle {
  pos: Vec;
  prev: Vec;
  pinned = false;
  constructor(pos: Vec, pinned = false) {
    this.pos = { ...pos };
    this.prev = { ...pos };
    this.pinned = pinned;
  }
}

class SimRope {
  readonly id: string;
  readonly kind: RopeKind;
  readonly cuttable: boolean;
  particles: Particle[] = [];
  restLength = 0;
  stiffness = 1;
  damping = 0.985;
  gravityScale = 1;
  severed = false;
  breakIndex = -1;
  ringEndpointIndex = -1;

  constructor(def: RopeDef, a: Vec, b: Vec) {
    this.id = def.id;
    this.kind = def.kind ?? 'rope';
    this.cuttable = def.cuttable ?? true;
    const n = def.segments;
    this.restLength = dist(a, b) / n;
    this.stiffness = this.kind === 'elastic' ? 0.8 : this.kind === 'rope' ? 0.96 : 1;
    this.gravityScale = this.kind === 'vine' ? 0.6 : 1;
    this.ringEndpointIndex = def.a === 'ring' ? 0 : def.b === 'ring' ? n : -1;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const sag = Math.sin(Math.PI * t) * Math.min(180, dist(a, b) * 0.26);
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + sag };
      const pinned = i === 0 || i === n ? i !== this.ringEndpointIndex : false;
      this.particles.push(new Particle(p, pinned));
    }
  }

  get endpoints(): [Particle, Particle] { return [this.particles[0], this.particles[this.particles.length - 1]]; }
  get isSevered(): boolean { return this.severed; }

  update(dt: number) {
    if (this.severed) return;
    const g = 1250 * this.gravityScale;
    for (const p of this.particles) {
      if (p.pinned) continue;
      const velocity = mul(sub(p.pos, p.prev), this.damping);
      p.prev = { ...p.pos };
      p.pos = add(add(p.pos, velocity), { x: 0, y: g * dt * dt });
    }
  }

  solve(iterations = 8) {
    if (this.severed) return;
    for (let k = 0; k < iterations; k++) {
      for (let i = 0; i < this.particles.length - 1; i++) {
        if (i === this.breakIndex) continue;
        const a = this.particles[i];
        const b = this.particles[i + 1];
        const delta = sub(b.pos, a.pos);
        const d = len(delta) || 0.0001;
        const error = (d - this.restLength) / d;
        const correction = mul(delta, 0.5 * error * this.stiffness);
        if (!a.pinned) a.pos = add(a.pos, correction);
        if (!b.pinned) b.pos = sub(b.pos, correction);
      }
    }
  }

  cutAtSegment(start: Vec, end: Vec, cutRadius: number): boolean {
    if (!this.cuttable || this.particles.length < 3 || this.severed) return false;
    let best = -1;
    let bestT = Infinity;
    for (let i = 0; i < this.particles.length - 1; i++) {
      const a = this.particles[i].pos;
      const b = this.particles[i + 1].pos;
      const r = sub(end, start);
      const q = sub(b, a);
      const cross = r.x * q.y - r.y * q.x;
      if (Math.abs(cross) < 0.0001) continue;
      const sT = ((a.x - start.x) * q.y - (a.y - start.y) * q.x) / cross;
      const uT = ((a.x - start.x) * r.y - (a.y - start.y) * r.x) / cross;
      if (sT >= 0 && sT <= 1 && uT >= 0 && uT <= 1 && sT < bestT) {
        best = i; bestT = sT;
      }
    }
    if (best >= 0) { this.removeSpan(best); return true; }

    // Forgive near-miss swipes: find the closest rope segment to the swipe path.
    let bestDistance = Infinity;
    for (let i = 0; i < this.particles.length - 1; i++) {
      const a = this.particles[i].pos; const b = this.particles[i + 1].pos;
      const samples = [a, b, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }];
      for (const point of samples) {
        const v = sub(end, start);
        const t = clamp(((point.x - start.x) * v.x + (point.y - start.y) * v.y) / (v.x * v.x + v.y * v.y || 1), 0, 1);
        const q = add(start, mul(v, t));
        bestDistance = Math.min(bestDistance, dist(point, q));
      }
      if (bestDistance <= cutRadius) { this.removeSpan(i); return true; }
    }
    return false;
  }

  private removeSpan(index: number) {
    this.severed = true;
    this.breakIndex = index;
    for (const p of this.particles) p.prev = { ...p.pos };
  }
}

class Ring {
  pos: Vec;
  prev: Vec;
  radius: number;
  mass: number;
  velocity: Vec = { x: 0, y: 0 };
  released = false;
  constructor(def: RingDef) {
    this.pos = { x: def.x, y: def.y };
    this.prev = { ...this.pos };
    this.radius = def.radius;
    this.mass = def.mass;
  }

  update(dt: number) {
    if (!this.released) return;
    this.prev = { ...this.pos };
    this.velocity.y += 1250 * dt;
    this.velocity.x *= 0.999;
    this.velocity.y *= 0.999;
    this.pos.x += this.velocity.x * dt;
    this.pos.y += this.velocity.y * dt;
  }
}

class Game {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  level!: LevelDef;
  ropes: SimRope[] = [];
  ring!: Ring;
  cuts = 0;
  state: 'playing' | 'won' | 'lost' = 'playing';
  settleTimer = 0;
  pointer: Vec | null = null;
  dragStart: Vec | null = null;
  dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  scale = 1;
  offset: Vec = { x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.attachInput();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  loadLevel(level: LevelDef) {
    this.level = structuredClone(level);
    const ringNode: PegDef = { id: 'ring', x: level.ring.x, y: level.ring.y, radius: level.ring.radius };
    const pegMap = new Map([...level.pegs, ringNode].map(p => [p.id, p]));
    this.ropes = level.ropes.map(r => {
      const a = pegMap.get(r.a)!; const b = pegMap.get(r.b)!;
      return new SimRope(r, { x: a.x, y: a.y }, { x: b.x, y: b.y });
    });
    this.ring = new Ring(level.ring);
    this.cuts = 0;
    this.state = 'playing';
    this.settleTimer = 0;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const logicalW = 1000;
    const logicalH = 800;
    this.scale = Math.min(rect.width / logicalW, rect.height / logicalH);
    this.offset = { x: (rect.width - logicalW * this.scale) / 2, y: (rect.height - logicalH * this.scale) / 2 };
  }

  screenToWorld(p: Vec): Vec {
    return { x: (p.x - this.offset.x) / this.scale, y: (p.y - this.offset.y) / this.scale };
  }
  worldToScreen(p: Vec): Vec { return { x: this.offset.x + p.x * this.scale, y: this.offset.y + p.y * this.scale }; }

  update(dt: number) {
    if (this.state !== 'playing') return;
    for (const rope of this.ropes) { rope.update(dt); rope.solve(); }
    this.updateRingConstraints(dt);
    this.ring.update(dt);
    this.resolveTarget(dt);
    this.resolveBounds();
  }

  private updateRingConstraints(dt: number) {
    const activeSupports = this.ropes.filter(r => !r.isSevered);
    if (this.ring.released) return;
    if (activeSupports.length === 0) {
      this.ring.released = true;
      return;
    }

    const endpoints: Vec[] = [];
    for (const rope of activeSupports) {
      const endpoint = rope.ringEndpointIndex >= 0 ? rope.particles[rope.ringEndpointIndex] : null;
      if (endpoint) endpoints.push(endpoint.pos);
    }
    if (endpoints.length >= 2) {
      const target = { x: (endpoints[0].x + endpoints[1].x) / 2, y: (endpoints[0].y + endpoints[1].y) / 2 };
      this.ring.pos.x += (target.x - this.ring.pos.x) * clamp(dt * 25, 0, 1);
      this.ring.pos.y += (target.y - this.ring.pos.y) * clamp(dt * 25, 0, 1);
      for (const rope of activeSupports) {
        if (rope.ringEndpointIndex >= 0) rope.particles[rope.ringEndpointIndex].pos = { ...this.ring.pos };
      }
    } else if (endpoints.length === 1) {
      const target = endpoints[0];
      this.ring.pos.x += (target.x - this.ring.pos.x) * clamp(dt * 25, 0, 1);
      this.ring.pos.y += (target.y - this.ring.pos.y) * clamp(dt * 25, 0, 1);
      for (const rope of activeSupports) {
        if (rope.ringEndpointIndex >= 0) rope.particles[rope.ringEndpointIndex].pos = { ...this.ring.pos };
      }
    }
  }

  private resolveTarget(dt: number) {
    const target = this.level.target;
    const catchRadius = target.radius + this.ring.radius * 0.9;
    const nearTarget = dist(this.ring.pos, { x: target.x, y: target.y - 25 }) <= catchRadius;
    const descending = this.ring.velocity.y >= -80;
    if (nearTarget && descending && this.ring.pos.y >= target.y - 125) {
      this.ring.pos.y = target.y - this.ring.radius - 15;
      this.ring.velocity.x *= 0.65;
      this.ring.velocity.y *= -0.12;
      if (Math.abs(this.ring.velocity.y) < 60) this.ring.velocity.y = 0;
      this.settleTimer += dt * 1000;
      if (this.settleTimer >= target.settleMs) this.win();
    } else if (this.ring.pos.y < target.y - 125) {
      this.settleTimer = 0;
    }
  }

  private resolveBounds() {
    if (this.ring.pos.y > 850) this.lose();
  }

  tryCut(start: Vec, end: Vec) {
    if (this.state !== 'playing') return;
    let didCut = false;
    for (const rope of this.ropes) {
      if (rope.cutAtSegment(start, end, 30)) {
        didCut = true;
        this.cuts++;
        break;
      }
    }
    if (didCut && this.ropes.filter(r => !r.isSevered).length === 0) this.ring.released = true;
  }

  win() { this.state = 'won'; this.ring.velocity = { x: 0, y: 0 }; }
  lose() { this.state = 'lost'; }
  reset() { this.loadLevel(this.level); }

  draw() {
    const rect = this.canvas.getBoundingClientRect();
    this.ctx.clearRect(0, 0, rect.width, rect.height);
    this.ctx.fillStyle = COLORS.bg;
    this.ctx.fillRect(0, 0, rect.width, rect.height);

    this.ctx.save();
    this.ctx.translate(this.offset.x, this.offset.y);
    this.ctx.scale(this.scale, this.scale);

    this.drawBackdrop();
    this.drawTarget();
    for (const rope of this.ropes) this.drawRope(rope);
    for (const peg of this.level.pegs) this.drawPeg(peg);
    this.drawRing();
    this.drawSwipeHint();
    this.ctx.restore();
  }

  private drawBackdrop() {
    const g = this.ctx.createLinearGradient(0, 0, 0, 800);
    g.addColorStop(0, '#0c1020'); g.addColorStop(1, '#080a11');
    this.ctx.fillStyle = g; this.ctx.fillRect(0, 0, 1000, 800);
    this.ctx.strokeStyle = 'rgba(255,255,255,.035)'; this.ctx.lineWidth = 1;
    for (let x = 0; x <= 1000; x += 50) { this.ctx.beginPath(); this.ctx.moveTo(x, 0); this.ctx.lineTo(x, 800); this.ctx.stroke(); }
    for (let y = 0; y <= 800; y += 50) { this.ctx.beginPath(); this.ctx.moveTo(0, y); this.ctx.lineTo(1000, y); this.ctx.stroke(); }
    this.ctx.fillStyle = 'rgba(255,255,255,.035)'; this.ctx.fillRect(0, 768, 1000, 32);
  }

  private drawPeg(peg: PegDef) {
    const c = this.ctx;
    c.save();
    c.translate(peg.x, peg.y);
    c.fillStyle = 'rgba(255,255,255,.08)'; c.beginPath(); c.arc(0, 2, peg.radius + 7, 0, Math.PI * 2); c.fill();
    c.fillStyle = COLORS.peg; c.beginPath(); c.arc(0, 0, peg.radius, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#596375'; c.beginPath(); c.arc(0, -2, peg.radius * .44, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  private drawTarget() {
    const t = this.level.target; const c = this.ctx;
    c.save(); c.translate(t.x, t.y);
    c.fillStyle = 'rgba(101,214,174,.09)'; c.beginPath(); c.arc(0, 3, t.radius + 16, 0, Math.PI * 2); c.fill();
    c.fillStyle = COLORS.target; c.beginPath(); c.moveTo(-t.radius, 0); c.lineTo(t.radius, 0); c.lineTo(0, -70); c.closePath(); c.fill();
    c.fillStyle = '#d9fff1'; c.beginPath(); c.arc(0, -12, 5, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(-t.radius, 0, t.radius * 2, 6);
    c.restore();
  }

  private drawRope(rope: SimRope) {
    const c = this.ctx;
    c.lineJoin = 'round'; c.lineCap = 'round';
    const color = rope.kind === 'steel' ? COLORS.steel : rope.kind === 'vine' ? COLORS.vine : rope.kind === 'elastic' ? COLORS.elastic : COLORS.rope;
    c.strokeStyle = 'rgba(0,0,0,.32)'; c.lineWidth = 13;
    this.strokeRope(rope);
    c.strokeStyle = color; c.lineWidth = rope.kind === 'steel' ? 7 : 9;
    this.strokeRope(rope);
    if (rope.kind === 'rope') {
      c.strokeStyle = COLORS.ropeShadow; c.lineWidth = 2;
      this.strokeRope(rope, true);
    }
  }

  private strokeRope(rope: SimRope, offsetStripe = false) {
    const c = this.ctx; const pts = rope.particles;
    if (!pts.length) return;
    const gap = rope.severed ? rope.breakIndex : -1;
    const drawPart = (start: number, end: number) => {
      if (end <= start) return;
      c.beginPath(); c.moveTo(pts[start].pos.x, pts[start].pos.y);
      for (let i = start + 1; i <= end; i++) c.lineTo(pts[i].pos.x, pts[i].pos.y + (offsetStripe ? 1.7 : 0));
      c.stroke();
    };
    if (gap >= 0) {
      drawPart(0, gap);
      drawPart(gap + 1, pts.length - 1);
    } else {
      drawPart(0, pts.length - 1);
    }
  }

  private drawRing() {
    const r = this.ring; const c = this.ctx;
    c.save(); c.translate(r.pos.x, r.pos.y);
    c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 18; c.shadowOffsetY = 8;
    c.lineWidth = 11; c.strokeStyle = '#705021'; c.beginPath(); c.arc(0, 0, r.radius, 0, Math.PI * 2); c.stroke();
    c.shadowColor = 'transparent'; c.lineWidth = 6; c.strokeStyle = COLORS.brass; c.beginPath(); c.arc(0, 0, r.radius, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 2; c.strokeStyle = COLORS.brassHi; c.beginPath(); c.arc(-2, -2, r.radius - 4, 0, Math.PI * 1.35); c.stroke();
    c.restore();
  }

  private drawSwipeHint() {
    if (this.cuts > 0 || this.state !== 'playing') return;
    const c = this.ctx;
    c.save(); c.globalAlpha = .68; c.strokeStyle = '#ffffff'; c.fillStyle = '#ffffff'; c.lineWidth = 5; c.lineCap = 'round';
    c.beginPath(); c.moveTo(405, 465); c.lineTo(600, 420); c.stroke();
    c.beginPath(); c.moveTo(600, 420); c.lineTo(580, 420); c.lineTo(588, 438); c.stroke();
    c.font = '700 20px system-ui'; c.fillText('SWIPE TO CUT', 405, 500);
    c.restore();
  }

  attachInput() {
    const getPoint = (e: PointerEvent): Vec => {
      const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    this.canvas.addEventListener('pointerdown', e => { this.dragStart = getPoint(e); this.pointer = this.dragStart; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener('pointermove', e => { this.pointer = getPoint(e); });
    this.canvas.addEventListener('pointerup', e => {
      const end = getPoint(e); const start = this.dragStart;
      this.dragStart = null; this.pointer = null;
      if (!start) return;
      const s = this.screenToWorld(start); const t = this.screenToWorld(end);
      if (dist(s, t) >= 28) this.tryCut(s, t);
    });
  }
}

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <div><div class="eyebrow">ROPE CUT · MVP</div><h1 id="levelName">The First Cut</h1></div>
      <div class="hud"><span id="tourLabel">TOUR 1</span><span id="cutsLabel">CUTS 0</span><button id="resetBtn" aria-label="Reset level">↻</button></div>
    </header>
    <main class="game-wrap">
      <canvas id="game" aria-label="Rope cutting puzzle game"></canvas>
      <div id="overlay" class="overlay hidden"><div class="card"><div id="overlayTitle" class="overlay-title"></div><div id="overlayText" class="overlay-text"></div><button id="overlayBtn">PLAY AGAIN</button></div></div>
    </main>
    <div class="footer"><span id="hintText"></span><span class="par">PAR <b id="parLabel">2</b></span></div>
  </div>`;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const game = new Game(canvas);
game.loadLevel(LEVELS[0]);

const levelName = document.querySelector('#levelName')!;
const tourLabel = document.querySelector('#tourLabel')!;
const cutsLabel = document.querySelector('#cutsLabel')!;
const hintText = document.querySelector('#hintText')!;
const parLabel = document.querySelector('#parLabel')!;
const resetBtn = document.querySelector<HTMLButtonElement>('#resetBtn')!;
const overlay = document.querySelector<HTMLDivElement>('#overlay')!;
const overlayTitle = document.querySelector('#overlayTitle')!;
const overlayText = document.querySelector('#overlayText')!;
const overlayBtn = document.querySelector<HTMLButtonElement>('#overlayBtn')!;

function syncHud() {
  levelName.textContent = game.level.name;
  tourLabel.textContent = game.level.tour.toUpperCase();
  cutsLabel.textContent = `CUTS ${game.cuts}`;
  hintText.textContent = game.level.hint;
  parLabel.textContent = String(game.level.parCuts);
  if (game.state === 'playing') overlay.classList.add('hidden');
}
function showOverlay() {
  overlay.classList.remove('hidden');
  if (game.state === 'won') {
    overlayTitle.textContent = game.cuts <= game.level.parCuts ? 'CLEAN CUT.' : 'LEVEL CLEAR.';
    overlayText.textContent = `${game.cuts} cut${game.cuts === 1 ? '' : 's'} · ring settled on target`;
    overlayBtn.textContent = 'RETRY';
  } else {
    overlayTitle.textContent = 'MISSED.';
    overlayText.textContent = 'The ring fell out of bounds.';
    overlayBtn.textContent = 'TRY AGAIN';
  }
}
resetBtn.addEventListener('click', () => { game.reset(); syncHud(); });
overlayBtn.addEventListener('click', () => { game.reset(); syncHud(); });

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.025, (now - last) / 1000); last = now;
  game.update(dt); game.draw(); syncHud();
  if (game.state !== 'playing' && overlay.classList.contains('hidden')) showOverlay();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
