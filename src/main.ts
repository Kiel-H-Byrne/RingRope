import './style.css';
import { LEVELS } from './levels';
import type { LevelDef, PegDef } from './levels';
import { STEP, World, dist } from './sim';
import type { SimRope, Vec } from './sim';

const COLORS = {
  bg: '#0b0e17', panel: '#111725', panel2: '#171f30', text: '#eef2ff', muted: '#8994ae', rope: '#d7d4cf', ropeShadow: '#726e67', steel: '#adb5bd', vine: '#7aa66c', elastic: '#c589d6', brass: '#c59a42', brassHi: '#f0c85f', peg: '#9aa5b8', target: '#65d6ae', danger: '#f47f7f'
};

// The scene is viewed from slightly above: a horizontal circle is drawn as an ellipse this much as tall as it is wide.
const TILT = 0.5;
// Screen angle of the ring's axis when it lies flat (axis pointing up, so the ring can drop around the cone).
const FLAT_RING = -Math.PI / 2;

class Game {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  level!: LevelDef;
  world!: World;
  cuts = 0;
  state: 'playing' | 'won' | 'lost' = 'playing';
  ringAngle = FLAT_RING;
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
    // Re-measure whenever the canvas box changes (window resize, or a longer hint wrapping the footer).
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  loadLevel(level: LevelDef) {
    this.level = structuredClone(level);
    this.world = new World(this.level);
    this.ringAngle = this.ringAngleGoal();
    this.cuts = 0;
    this.state = 'playing';
  }

  /** Strung on a rope the ring faces along the rope; otherwise it lies flat so it can drop around the cone. */
  private ringAngleGoal(): number {
    const axis = this.world.landed ? null : this.world.ringAxis;
    if (!axis) return FLAT_RING;
    // Point the axis rightwards so the ring's near and far sides never swap mid-swing.
    const s = axis.x < 0 ? -1 : 1;
    return Math.atan2(axis.y * s, axis.x * s);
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
    this.world.step(dt);
    const turn = this.ringAngleGoal() - this.ringAngle;
    this.ringAngle += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * dt));
    if (this.world.settled) this.win();
    else if (this.world.outOfBounds) this.lose();
  }

  /** One swipe is one cut, however many rope spans it crosses. */
  tryCut(start: Vec, end: Vec) {
    if (this.state !== 'playing') return;
    if (this.world.cut(start, end, 30) > 0) this.cuts++;
  }

  win() { this.state = 'won'; this.world.ring.vel = { x: 0, y: 0 }; }
  lose() { this.state = 'lost'; }
  reset() { this.loadLevel(this.level); }

  draw() {
    const width = this.canvas.width / this.dpr, height = this.canvas.height / this.dpr;
    this.ctx.clearRect(0, 0, width, height);
    this.ctx.fillStyle = COLORS.bg;
    this.ctx.fillRect(0, 0, width, height);

    this.ctx.save();
    this.ctx.translate(this.offset.x, this.offset.y);
    this.ctx.scale(this.scale, this.scale);

    this.drawBackdrop();
    // The ring is drawn in two halves so ropes and the cone pass through it: far side behind, near side in front.
    this.drawRing('far');
    this.drawTarget();
    for (const rope of this.world.ropes) this.drawRope(rope);
    for (const peg of this.level.pegs) this.drawPeg(peg);
    this.drawRing('near');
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
    const ry = t.radius * TILT;
    c.save(); c.translate(t.x, t.y);
    c.fillStyle = 'rgba(101,214,174,.09)'; c.beginPath(); c.ellipse(0, 4, t.radius + 18, (t.radius + 18) * TILT, 0, 0, Math.PI * 2); c.fill();
    // Base disc, then the cone body: apex down to the base's left edge, round the near side of the base, back up to the apex.
    c.fillStyle = '#2f8f72'; c.beginPath(); c.ellipse(0, 0, t.radius, ry, 0, 0, Math.PI * 2); c.fill();
    const body = c.createLinearGradient(-t.radius, 0, t.radius, 0);
    body.addColorStop(0, '#9af3d4'); body.addColorStop(0.4, COLORS.target); body.addColorStop(1, '#2a8468');
    c.fillStyle = body;
    c.beginPath(); c.moveTo(0, -t.height); c.lineTo(-t.radius, 0); c.ellipse(0, 0, t.radius, ry, 0, Math.PI, 0, true); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 2.5; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-3, -t.height + 14); c.lineTo(-t.radius * 0.42, -ry * 0.6); c.stroke();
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
    const c = this.ctx;
    for (const run of rope.runs) {
      if (run.length < 2) continue;
      c.beginPath(); c.moveTo(run[0].pos.x, run[0].pos.y);
      for (let i = 1; i < run.length; i++) c.lineTo(run[i].pos.x, run[i].pos.y + (offsetStripe ? 1.7 : 0));
      c.stroke();
    }
  }

  /**
   * The ring is a circle tilted towards us, drawn in the frame where x is its axis and y its width. The near half (x < 0)
   * faces the viewer and the far half (x > 0) faces away; whatever runs through the ring along its axis passes
   * behind the near half and in front of the far half.
   */
  private drawRing(half: 'far' | 'near') {
    const r = this.world.ring; const c = this.ctx;
    const far = half === 'far';
    const rx = r.radius * TILT, ry = r.radius;
    const from = far ? -Math.PI / 2 - 0.1 : Math.PI / 2;
    const to = far ? Math.PI / 2 + 0.1 : Math.PI * 1.5;
    const arc = (inset = 0) => { c.beginPath(); c.ellipse(0, 0, rx - inset, ry - inset, 0, from, to); c.stroke(); };
    c.save(); c.translate(r.pos.x, r.pos.y); c.rotate(this.ringAngle);
    c.lineCap = 'butt';
    if (far) { c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 18; c.shadowOffsetY = 8; }
    c.lineWidth = r.tube * 2; c.strokeStyle = '#705021'; arc();
    c.shadowColor = 'transparent';
    c.lineWidth = r.tube * 1.2; c.strokeStyle = far ? '#9a7835' : COLORS.brass; arc();
    if (!far) { c.lineWidth = r.tube * 0.35; c.strokeStyle = COLORS.brassHi; arc(r.tube * 0.3); }
    c.restore();
  }

  private drawSwipeHint() {
    if (!this.level.tutorial || this.cuts > 0 || this.state !== 'playing') return;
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
      <div><div class="eyebrow" id="eyebrow">ROPE CUT</div><h1 id="levelName"></h1></div>
      <div class="hud"><span id="tourLabel"></span><span id="cutsLabel">CUTS 0</span><button id="resetBtn" aria-label="Reset level">↻</button></div>
    </header>
    <main class="game-wrap">
      <canvas id="game" aria-label="Rope cutting puzzle game"></canvas>
      <div id="overlay" class="overlay hidden"><div class="card"><div id="overlayTitle" class="overlay-title"></div><div id="overlayText" class="overlay-text"></div><div class="card-actions"><button id="overlayBtn"></button><button id="overlayAlt" class="ghost">RETRY</button></div></div></div>
    </main>
    <div class="footer"><span id="hintText"></span><span class="par">PAR <b id="parLabel"></b></span></div>
  </div>`;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const game = new Game(canvas);

const eyebrow = document.querySelector('#eyebrow')!;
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
const overlayAlt = document.querySelector<HTMLButtonElement>('#overlayAlt')!;

// The URL hash picks the level (#3 is the third level), so any level can be linked to or reloaded.
let levelIndex = 0;
function levelFromHash(): number {
  const n = Number.parseInt(location.hash.slice(1), 10);
  return Number.isInteger(n) && n >= 1 && n <= LEVELS.length ? n - 1 : 0;
}
function openLevel(index: number) {
  levelIndex = index;
  game.loadLevel(LEVELS[index]);
  history.replaceState(null, '', `#${index + 1}`);
  syncHud();
}
window.addEventListener('hashchange', () => { if (levelFromHash() !== levelIndex) openLevel(levelFromHash()); });

function syncHud() {
  eyebrow.textContent = `ROPE CUT · LEVEL ${levelIndex + 1} / ${LEVELS.length}`;
  levelName.textContent = game.level.name;
  tourLabel.textContent = game.level.tour.toUpperCase();
  cutsLabel.textContent = `CUTS ${game.cuts}`;
  hintText.textContent = game.level.hint;
  parLabel.textContent = String(game.level.parCuts);
  if (game.state === 'playing') overlay.classList.add('hidden');
}
let overlayAction: () => void = () => {};
function showOverlay() {
  overlay.classList.remove('hidden');
  overlayAlt.hidden = true;
  if (game.state === 'won') {
    const last = levelIndex === LEVELS.length - 1;
    const cuts = `${game.cuts} cut${game.cuts === 1 ? '' : 's'}`;
    overlayTitle.textContent = last ? 'TOUR COMPLETE.' : game.cuts <= game.level.parCuts ? 'CLEAN CUT.' : 'LEVEL CLEAR.';
    overlayText.textContent = last ? `${cuts} · all ${LEVELS.length} levels cleared` : `${cuts} · ring settled on target`;
    overlayBtn.textContent = last ? 'PLAY AGAIN' : 'NEXT LEVEL';
    overlayAction = () => openLevel(last ? 0 : levelIndex + 1);
    overlayAlt.hidden = false;
  } else {
    overlayTitle.textContent = 'MISSED.';
    overlayText.textContent = 'The ring fell out of bounds.';
    overlayBtn.textContent = 'TRY AGAIN';
    overlayAction = () => openLevel(levelIndex);
  }
}
resetBtn.addEventListener('click', () => openLevel(levelIndex));
overlayBtn.addEventListener('click', () => overlayAction());
overlayAlt.addEventListener('click', () => openLevel(levelIndex));
openLevel(levelFromHash());

// Fixed-step simulation so gravity runs in real time regardless of display refresh rate.
let last = performance.now();
let accumulator = 0;
function frame(now: number) {
  accumulator += Math.min(0.1, (now - last) / 1000); last = now;
  while (accumulator >= STEP) { game.update(STEP); accumulator -= STEP; }
  game.draw(); syncHud();
  if (game.state !== 'playing' && overlay.classList.contains('hidden')) showOverlay();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
