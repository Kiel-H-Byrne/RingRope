import './style.css';
import { sound } from './audio';
import { FxLayer } from './fx';
import { LEVELS, TOURS } from './levels';
import type { LevelDef, MotionDef, PegDef, SurfaceDef } from './levels';
import { STEP, World, dist } from './sim';
import type { CutPreviewHit, SimRope, Vec } from './sim';
import {
  getTotalMedals,
  getTourMedals,
  isLevelUnlocked,
  loadSave,
  persistSave,
  recordLevelMiss,
  recordLevelWin,
} from './storage';

const COLORS = {
  bg: '#0b0e17',
  rope: '#d7d4cf',
  ropeShadow: '#726e67',
  steel: '#a9c5db',
  steelHi: '#e3f1fc',
  vine: '#6ec468',
  vineDark: '#3f7c43',
  vineHard: '#5a6f47',
  vineBark: '#35442b',
  elastic: '#c87ae6',
  elasticHi: '#f0ccff',
  brass: '#c59a42',
  brassHi: '#f0c85f',
  peg: '#9aa5b8',
  pegMotor: '#f0b85a',
  target: '#65d6ae',
  wood: '#b07b4a',
  woodHi: '#d49d68',
  metal: '#64748b',
  metalHi: '#94a3b8',
  bumper: '#f59e0b',
  bumperHi: '#fde68a',
  gate: '#eab308',
};

// The scene is viewed from slightly above: a horizontal circle is drawn as an ellipse this much as tall as it is wide.
const TILT = 0.5;
// Screen angle of the ring's axis when it lies flat (axis pointing up, so the ring can drop around the cone).
const FLAT_RING = -Math.PI / 2;
const CUT_RADIUS = 30;

class Game {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  level!: LevelDef;
  world!: World;
  fx = new FxLayer();
  cuts = 0;
  state: 'playing' | 'won' | 'lost' = 'playing';
  ringAngle = FLAT_RING;
  pointer: Vec | null = null;
  dragStart: Vec | null = null;
  dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  scale = 1;
  offset: Vec = { x: 0, y: 0 };
  elapsed = 0;
  private trail: Vec[] = [];
  private steelFlash = new Map<string, number>();

  onWin?: (cuts: number) => void;
  onLose?: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.attachInput();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  loadLevel(level: LevelDef) {
    this.level = structuredClone(level);
    this.world = new World(this.level);
    this.fx.clear();
    this.trail.length = 0;
    this.steelFlash.clear();
    this.ringAngle = this.ringAngleGoal();
    this.cuts = 0;
    this.state = 'playing';
    this.dragStart = null;
    this.pointer = null;
  }

  /** Strung on a rope the ring faces along the rope; otherwise it lies flat so it can drop around the cone. */
  private ringAngleGoal(): number {
    const axis = this.world.landed ? null : this.world.ringAxis;
    if (!axis) return FLAT_RING;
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
    this.offset = {
      x: (rect.width - logicalW * this.scale) / 2,
      y: (rect.height - logicalH * this.scale) / 2,
    };
  }

  screenToWorld(p: Vec): Vec {
    return { x: (p.x - this.offset.x) / this.scale, y: (p.y - this.offset.y) / this.scale };
  }

  update(dt: number) {
    this.elapsed += dt;
    this.fx.update(dt);
    for (const [id, left] of this.steelFlash) {
      if (left - dt <= 0) this.steelFlash.delete(id);
      else this.steelFlash.set(id, left - dt);
    }

    if (this.state !== 'playing') return;

    this.world.step(dt);
    this.processEvents();

    const turn = this.ringAngleGoal() - this.ringAngle;
    this.ringAngle += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * dt));

    // Record ring ribbon trail when moving swiftly
    const speed = Math.hypot(this.world.ring.vel.x, this.world.ring.vel.y);
    if (speed > 210) {
      this.trail.push({ x: this.world.ring.pos.x, y: this.world.ring.pos.y });
      if (this.trail.length > 16) this.trail.shift();
    } else if (this.trail.length > 0) {
      this.trail.shift();
    }

    if (this.world.settled) this.win();
    else if (this.world.outOfBounds) this.lose();
  }

  private processEvents() {
    for (const ev of this.world.drainEvents()) {
      switch (ev.type) {
        case 'ropeCut':
          sound.playCut(ev.kind);
          this.fx.spawnCut(ev.pos, ev.kind);
          break;
        case 'steelClank':
          sound.playSteelClank();
          this.fx.spawnSteelClank(ev.pos);
          this.steelFlash.set(ev.ropeId, 0.25);
          break;
        case 'elasticSnap':
          sound.playElasticSnap(ev.intensity);
          this.fx.spawnElasticSnap(ev.pos, ev.intensity);
          break;
        case 'vineHarden':
          sound.playVineHarden();
          this.fx.spawnVineHarden(ev.points);
          break;
        case 'surfaceHit':
          sound.playSurfaceHit(ev.speed, ev.kind);
          this.fx.spawnSurfaceHit(ev.pos, ev.speed, ev.kind);
          break;
        case 'ringLanded':
          sound.playLand();
          this.fx.spawnLand(ev.pos);
          break;
        case 'targetSettled':
          this.fx.spawnVictory(ev.pos);
          break;
      }
    }
  }

  /** One swipe is one cut, however many rope spans it crosses. */
  tryCut(start: Vec, end: Vec) {
    if (this.state !== 'playing') return;
    const severed = this.world.cut(start, end, CUT_RADIUS);
    const events = this.world.drainEvents();
    let hitSteel = false;
    for (const ev of events) {
      if (ev.type === 'steelClank') hitSteel = true;
      // Re-dispatch via helper
      if (ev.type === 'ropeCut') {
        sound.playCut(ev.kind);
        this.fx.spawnCut(ev.pos, ev.kind);
      } else if (ev.type === 'steelClank') {
        sound.playSteelClank();
        this.fx.spawnSteelClank(ev.pos);
        this.steelFlash.set(ev.ropeId, 0.25);
      } else if (ev.type === 'elasticSnap') {
        sound.playElasticSnap(ev.intensity);
        this.fx.spawnElasticSnap(ev.pos, ev.intensity);
      } else if (ev.type === 'vineHarden') {
        sound.playVineHarden();
        this.fx.spawnVineHarden(ev.points);
      }
    }
    this.fx.addSlash(start, end, severed, severed === 0 && hitSteel);
    if (severed > 0) this.cuts++;
  }

  win() {
    if (this.state !== 'playing') return;
    this.state = 'won';
    this.world.ring.vel = { x: 0, y: 0 };
    this.onWin?.(this.cuts);
  }

  lose() {
    if (this.state !== 'playing') return;
    this.state = 'lost';
    sound.playLose();
    this.onLose?.();
  }

  draw() {
    const width = this.canvas.width / this.dpr;
    const height = this.canvas.height / this.dpr;
    this.ctx.clearRect(0, 0, width, height);
    this.ctx.fillStyle = COLORS.bg;
    this.ctx.fillRect(0, 0, width, height);

    const shakeX = this.fx.shake > 0 ? (Math.random() - 0.5) * this.fx.shake * 2 : 0;
    const shakeY = this.fx.shake > 0 ? (Math.random() - 0.5) * this.fx.shake * 2 : 0;

    this.ctx.save();
    this.ctx.translate(this.offset.x + shakeX, this.offset.y + shakeY);
    this.ctx.scale(this.scale, this.scale);

    this.drawBackdrop();
    this.drawMotionRails();
    this.drawSurfaces();
    this.drawRingTrail();

    // The ring is drawn in two halves so ropes and the cone pass through it: far side behind, near side in front.
    this.drawRing('far');
    this.drawTarget();
    for (const rope of this.world.ropes) this.drawRope(rope);
    for (const peg of this.level.pegs) this.drawPeg(peg);
    this.drawRing('near');
    this.fx.draw(this.ctx);
    this.drawActiveSwipe();
    this.drawSwipeHint();
    this.ctx.restore();
  }

  private drawBackdrop() {
    const c = this.ctx;
    const g = c.createLinearGradient(0, 0, 0, 800);
    g.addColorStop(0, '#0d1224');
    g.addColorStop(1, '#080a12');
    c.fillStyle = g;
    c.fillRect(0, 0, 1000, 800);

    c.strokeStyle = 'rgba(255,255,255,.032)';
    c.lineWidth = 1;
    for (let x = 0; x <= 1000; x += 50) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, 800);
      c.stroke();
    }
    for (let y = 0; y <= 800; y += 50) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(1000, y);
      c.stroke();
    }
    c.fillStyle = 'rgba(255,255,255,.035)';
    c.fillRect(0, 768, 1000, 32);
  }

  /** Draws subtle mechanical track rails for animated pegs, shutters, and moving targets. */
  private drawMotionRails() {
    const c = this.ctx;
    const drawRail = (x: number, y: number, m: MotionDef, color: string) => {
      const ax = x - m.dx;
      const ay = y - m.dy;
      const bx = x + m.dx;
      const by = y + m.dy;
      c.save();
      c.strokeStyle = color;
      c.lineWidth = 6;
      c.lineCap = 'round';
      c.globalAlpha = 0.22;
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.stroke();

      c.setLineDash([7, 7]);
      c.lineWidth = 2;
      c.globalAlpha = 0.5;
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.stroke();
      c.setLineDash([]);

      c.fillStyle = color;
      c.globalAlpha = 0.65;
      c.beginPath();
      c.arc(ax, ay, 4.5, 0, Math.PI * 2);
      c.arc(bx, by, 4.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
    };

    for (const peg of this.level.pegs) {
      if (peg.motion) drawRail(peg.x, peg.y, peg.motion, COLORS.pegMotor);
    }
    for (const s of this.world.surfaces) {
      if (s.motion) {
        const mx = (s.x1 + s.x2) * 0.5;
        const my = (s.y1 + s.y2) * 0.5;
        drawRail(mx, my, s.motion, COLORS.gate);
      }
    }
    if (this.level.target.motion) {
      drawRail(this.level.target.x, this.level.target.y + 4, this.level.target.motion, COLORS.target);
    }
  }

  private drawSurfaces() {
    const c = this.ctx;
    for (const s of this.world.surfaces) {
      const st = this.world.surfaceState(s);
      const thick = s.thickness ?? 7;
      const kind = s.kind ?? 'wood';

      c.save();
      c.lineCap = 'round';
      // Drop shadow
      c.strokeStyle = 'rgba(0,0,0,.42)';
      c.lineWidth = thick * 2 + 5;
      c.beginPath();
      c.moveTo(st.a.x, st.a.y + 3);
      c.lineTo(st.b.x, st.b.y + 3);
      c.stroke();

      // Main body
      const baseColor =
        kind === 'bumper'
          ? COLORS.bumper
          : kind === 'gate'
            ? COLORS.gate
            : kind === 'metal'
              ? COLORS.metal
              : COLORS.wood;
      const hiColor =
        kind === 'bumper'
          ? COLORS.bumperHi
          : kind === 'gate'
            ? '#fef08a'
            : kind === 'metal'
              ? COLORS.metalHi
              : COLORS.woodHi;

      if (kind === 'bumper') {
        c.shadowColor = 'rgba(245, 158, 11, 0.45)';
        c.shadowBlur = 16;
      }
      c.strokeStyle = baseColor;
      c.lineWidth = thick * 2;
      c.beginPath();
      c.moveTo(st.a.x, st.a.y);
      c.lineTo(st.b.x, st.b.y);
      c.stroke();
      c.shadowColor = 'transparent';

      // Top highlight strip
      const dx = st.b.x - st.a.x;
      const dy = st.b.y - st.a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * (thick * 0.35);
      const ny = (dx / len) * (thick * 0.35);
      const ox = ny > 0 ? -nx : nx;
      const oy = ny > 0 ? -ny : ny;

      c.strokeStyle = hiColor;
      c.globalAlpha = kind === 'bumper' ? 0.85 : 0.45;
      c.lineWidth = Math.max(2, thick * 0.45);
      c.beginPath();
      c.moveTo(st.a.x + ox, st.a.y + oy);
      c.lineTo(st.b.x + ox, st.b.y + oy);
      c.stroke();

      // End rivets for metal/gate/bumper
      if (kind !== 'wood') {
        c.globalAlpha = 0.85;
        c.fillStyle = '#0f172a';
        c.beginPath();
        c.arc(st.a.x, st.a.y, thick * 0.42, 0, Math.PI * 2);
        c.arc(st.b.x, st.b.y, thick * 0.42, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
  }

  private drawRingTrail() {
    if (this.trail.length < 2) return;
    const c = this.ctx;
    c.save();
    c.lineCap = 'round';
    for (let i = 1; i < this.trail.length; i++) {
      const alpha = (i / this.trail.length) * 0.24;
      c.strokeStyle = `rgba(240, 200, 95, ${alpha.toFixed(3)})`;
      c.lineWidth = 3 + (i / this.trail.length) * 10;
      c.beginPath();
      c.moveTo(this.trail[i - 1].x, this.trail[i - 1].y);
      c.lineTo(this.trail[i].x, this.trail[i].y);
      c.stroke();
    }
    c.restore();
  }

  private drawPeg(peg: PegDef) {
    const pos = this.world.pegPos(peg.id);
    const c = this.ctx;
    const motorized = Boolean(peg.motion);
    c.save();
    c.translate(pos.x, pos.y);
    c.fillStyle = motorized ? 'rgba(240, 184, 90, 0.14)' : 'rgba(255,255,255,.08)';
    c.beginPath();
    c.arc(0, 2, peg.radius + (motorized ? 9 : 7), 0, Math.PI * 2);
    c.fill();

    c.fillStyle = motorized ? COLORS.pegMotor : COLORS.peg;
    c.beginPath();
    c.arc(0, 0, peg.radius, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = motorized ? '#5c3c0e' : '#596375';
    c.beginPath();
    c.arc(0, -2, peg.radius * 0.44, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  private drawTarget() {
    const t = this.level.target;
    const pos = this.world.targetState().pos;
    const c = this.ctx;
    const ry = t.radius * TILT;
    const progress = this.world.settleProgress;

    c.save();
    c.translate(pos.x, pos.y);

    // Base glow (intensifies while settling!)
    const glowAlpha = 0.09 + progress * 0.22;
    c.fillStyle = `rgba(101, 214, 174, ${glowAlpha.toFixed(3)})`;
    c.beginPath();
    c.ellipse(0, 4, t.radius + 18 + progress * 10, (t.radius + 18 + progress * 10) * TILT, 0, 0, Math.PI * 2);
    c.fill();

    // Base disc & cone body
    c.fillStyle = '#2f8f72';
    c.beginPath();
    c.ellipse(0, 0, t.radius, ry, 0, 0, Math.PI * 2);
    c.fill();

    const body = c.createLinearGradient(-t.radius, 0, t.radius, 0);
    body.addColorStop(0, '#9af3d4');
    body.addColorStop(0.4, COLORS.target);
    body.addColorStop(1, '#2a8468');
    c.fillStyle = body;
    c.beginPath();
    c.moveTo(0, -t.height);
    c.lineTo(-t.radius, 0);
    c.ellipse(0, 0, t.radius, ry, 0, Math.PI, 0, true);
    c.closePath();
    c.fill();

    c.strokeStyle = 'rgba(255,255,255,.28)';
    c.lineWidth = 2.5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-3, -t.height + 14);
    c.lineTo(-t.radius * 0.42, -ry * 0.6);
    c.stroke();

    // Settle progress ring around the cone base while ring is settling
    if (progress > 0.01 && this.state === 'playing') {
      c.strokeStyle = 'rgba(101, 214, 174, 0.22)';
      c.lineWidth = 5;
      c.beginPath();
      c.ellipse(0, 4, t.radius + 14, (t.radius + 14) * TILT, 0, 0, Math.PI * 2);
      c.stroke();

      c.strokeStyle = '#65d6ae';
      c.lineWidth = 5;
      c.lineCap = 'round';
      c.beginPath();
      c.ellipse(
        0,
        4,
        t.radius + 14,
        (t.radius + 14) * TILT,
        0,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * progress,
      );
      c.stroke();
    }

    c.restore();
  }

  private drawRope(rope: SimRope) {
    const c = this.ctx;
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';

    if (rope.kind === 'steel') {
      const flash = this.steelFlash.get(rope.id) ?? 0;
      c.strokeStyle = 'rgba(0,0,0,.38)';
      c.lineWidth = 12;
      this.strokeRope(rope);

      if (flash > 0) {
        c.shadowColor = '#93c5fd';
        c.shadowBlur = 18;
      }
      c.strokeStyle = flash > 0 ? '#e0f2fe' : COLORS.steel;
      c.lineWidth = 7.5;
      this.strokeRope(rope);
      c.shadowColor = 'transparent';

      // Braided steel sheen dashes
      c.strokeStyle = COLORS.steelHi;
      c.lineWidth = 2;
      c.setLineDash([6, 8]);
      this.strokeRope(rope);
      c.setLineDash([]);
    } else if (rope.kind === 'elastic') {
      const tension = Math.max(0, Math.min(1, (rope.stretchRatio - 1) * 0.9));
      const width = Math.max(5.5, 9.5 - tension * 3);

      c.strokeStyle = 'rgba(0,0,0,.34)';
      c.lineWidth = width + 4;
      this.strokeRope(rope);

      if (tension > 0.08 && rope.intact) {
        c.shadowColor = 'rgba(208, 140, 232, 0.72)';
        c.shadowBlur = 8 + tension * 16;
      }
      c.strokeStyle = tension > 0.35 ? '#dc9af2' : COLORS.elastic;
      c.lineWidth = width;
      this.strokeRope(rope);
      c.shadowColor = 'transparent';

      // Energy highlight core
      c.strokeStyle = COLORS.elasticHi;
      c.globalAlpha = 0.35 + tension * 0.5;
      c.lineWidth = 2.2;
      c.setLineDash([10, 8]);
      c.lineDashOffset = -this.elapsed * (tension > 0.1 ? 36 : 0);
      this.strokeRope(rope);
      c.setLineDash([]);
    } else if (rope.kind === 'vine') {
      c.strokeStyle = 'rgba(0,0,0,.36)';
      c.lineWidth = rope.hardened ? 16 : 13;
      this.strokeRope(rope);

      c.strokeStyle = rope.hardened ? COLORS.vineBark : COLORS.vineDark;
      c.lineWidth = rope.hardened ? 12 : 9.5;
      this.strokeRope(rope);

      c.strokeStyle = rope.hardened ? COLORS.vineHard : COLORS.vine;
      c.lineWidth = rope.hardened ? 7 : 6;
      this.strokeRope(rope);

      // Draw leaves on supple vine, or glowing woody nodes on hardened vine bridge
      for (const run of rope.runs) {
        for (let i = 2; i < run.length - 1; i += 3) {
          const prev = run[i - 1].pos;
          const cur = run[i].pos;
          const ang = Math.atan2(cur.y - prev.y, cur.x - prev.x);
          const side = i % 2 === 0 ? 1 : -1;
          c.save();
          c.translate(cur.x, cur.y);
          if (run[i].hardened) {
            c.fillStyle = '#8ce080';
            c.beginPath();
            c.arc(0, 0, 3.3, 0, Math.PI * 2);
            c.fill();
          } else {
            c.rotate(ang + side * 0.72);
            c.fillStyle = '#86d97c';
            c.beginPath();
            c.ellipse(7, 0, 6.5, 3, 0, 0, Math.PI * 2);
            c.fill();
          }
          c.restore();
        }
      }
    } else {
      // Regular hemp rope
      c.strokeStyle = 'rgba(0,0,0,.32)';
      c.lineWidth = 13;
      this.strokeRope(rope);
      c.strokeStyle = COLORS.rope;
      c.lineWidth = 9;
      this.strokeRope(rope);
      c.strokeStyle = COLORS.ropeShadow;
      c.lineWidth = 2;
      this.strokeRope(rope, true);
    }

    c.restore();
  }

  private strokeRope(rope: SimRope, offsetStripe = false) {
    const c = this.ctx;
    for (const run of rope.runs) {
      if (run.length < 2) continue;
      c.beginPath();
      c.moveTo(run[0].pos.x, run[0].pos.y);
      for (let i = 1; i < run.length; i++) {
        c.lineTo(run[i].pos.x, run[i].pos.y + (offsetStripe ? 1.7 : 0));
      }
      c.stroke();
    }
  }

  private drawRing(half: 'far' | 'near') {
    const r = this.world.ring;
    const c = this.ctx;
    const far = half === 'far';
    const rx = r.radius * TILT;
    const ry = r.radius;
    const from = far ? -Math.PI / 2 - 0.1 : Math.PI / 2;
    const to = far ? Math.PI / 2 + 0.1 : Math.PI * 1.5;
    const arc = (inset = 0) => {
      c.beginPath();
      c.ellipse(0, 0, rx - inset, ry - inset, 0, from, to);
      c.stroke();
    };
    c.save();
    c.translate(r.pos.x, r.pos.y);
    c.rotate(this.ringAngle);
    c.lineCap = 'butt';
    if (far) {
      c.shadowColor = 'rgba(0,0,0,.45)';
      c.shadowBlur = 18;
      c.shadowOffsetY = 8;
    }
    c.lineWidth = r.tube * 2;
    c.strokeStyle = '#705021';
    arc();
    c.shadowColor = 'transparent';
    c.lineWidth = r.tube * 1.2;
    c.strokeStyle = far ? '#9a7835' : COLORS.brass;
    arc();
    if (!far) {
      c.lineWidth = r.tube * 0.35;
      c.strokeStyle = COLORS.brassHi;
      arc(r.tube * 0.3);
    }
    c.restore();
  }

  /** Renders the live aiming blade line and exact cut-intersection preview ticks while dragging. */
  private drawActiveSwipe() {
    if (!this.dragStart || !this.pointer || this.state !== 'playing') return;
    const s = this.screenToWorld(this.dragStart);
    const t = this.screenToWorld(this.pointer);
    const swipeLen = dist(s, t);
    if (swipeLen < 12) return;

    const c = this.ctx;
    const hits: CutPreviewHit[] = swipeLen >= 28 ? this.world.previewCut(s, t, CUT_RADIUS) : [];
    const cuttableCount = hits.filter((h) => h.cuttable).length;

    c.save();
    c.lineCap = 'round';
    // Outer glow beam
    c.strokeStyle = cuttableCount > 0 ? 'rgba(255, 255, 255, 0.25)' : 'rgba(148, 163, 184, 0.18)';
    c.lineWidth = 10;
    c.beginPath();
    c.moveTo(s.x, s.y);
    c.lineTo(t.x, t.y);
    c.stroke();

    // Sharp blade core
    c.strokeStyle = cuttableCount > 0 ? '#ffffff' : 'rgba(226, 232, 240, 0.72)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(s.x, s.y);
    c.lineTo(t.x, t.y);
    c.stroke();

    // Intersection preview rings
    for (const h of hits) {
      c.save();
      c.translate(h.pos.x, h.pos.y);
      if (h.cuttable) {
        c.strokeStyle = '#fb7185';
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(0, 0, 12, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = '#ffffff';
        c.beginPath();
        c.arc(0, 0, 3.5, 0, Math.PI * 2);
        c.fill();
      } else {
        // Steel uncuttable X marker
        c.strokeStyle = '#93c5fd';
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(-7, -7);
        c.lineTo(7, 7);
        c.moveTo(7, -7);
        c.lineTo(-7, 7);
        c.stroke();
      }
      c.restore();
    }

    // Multi-cut skill badge
    if (cuttableCount >= 2) {
      c.fillStyle = '#0b0e17';
      c.strokeStyle = '#65d6ae';
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(t.x + 12, t.y - 26, 36, 22, 11);
      c.fill();
      c.stroke();
      c.fillStyle = '#65d6ae';
      c.font = '800 12px Inter, system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(`×${cuttableCount}`, t.x + 30, t.y - 15);
    }

    c.restore();
  }

  private drawSwipeHint() {
    if (!this.level.tutorial || this.cuts > 0 || this.state !== 'playing') return;
    const c = this.ctx;
    const pulse = 0.55 + 0.25 * Math.sin(this.elapsed * 3.5);
    c.save();
    c.globalAlpha = pulse;
    c.strokeStyle = '#ffffff';
    c.fillStyle = '#ffffff';
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(405, 465);
    c.lineTo(600, 420);
    c.stroke();
    c.beginPath();
    c.moveTo(600, 420);
    c.lineTo(580, 420);
    c.lineTo(588, 438);
    c.stroke();
    c.font = '700 20px Inter, system-ui, sans-serif';
    c.fillText('SWIPE TO CUT', 405, 502);
    c.restore();
  }

  attachInput() {
    const getPoint = (e: PointerEvent): Vec => {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      sound.unlock();
      this.dragStart = getPoint(e);
      this.pointer = this.dragStart;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      this.pointer = getPoint(e);
    });
    this.canvas.addEventListener('pointerup', (e) => {
      const end = getPoint(e);
      const start = this.dragStart;
      this.dragStart = null;
      this.pointer = null;
      if (!start) return;
      const s = this.screenToWorld(start);
      const t = this.screenToWorld(end);
      if (dist(s, t) >= 28) this.tryCut(s, t);
    });
    this.canvas.addEventListener('pointercancel', () => {
      this.dragStart = null;
      this.pointer = null;
    });
  }
}

// =========================================================================
// App Shell, HUD, Level Selector & Progression
// =========================================================================
const save = loadSave();
sound.setMuted(save.muted);

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <div class="title-block">
        <div class="eyebrow-row">
          <div class="eyebrow" id="eyebrow">ROPE CUT</div>
          <span class="tour-badge" id="tourBadge"></span>
        </div>
        <h1 id="levelName"></h1>
      </div>
      <div class="hud">
        <span class="hud-pill streak-pill" id="streakPill" hidden></span>
        <span class="hud-pill medals-pill" id="medalsPill">★ 0/75</span>
        <span class="hud-pill" id="cutsLabel">CUTS <b>0</b> / 1</span>
        <button class="hud-btn" id="levelsBtn" aria-label="Open level select">LEVELS</button>
        <button class="hud-btn icon-only" id="soundBtn" aria-label="Toggle sound">🔊</button>
        <button class="hud-btn icon-only" id="resetBtn" aria-label="Reset level (R)" title="Reset (R)">↻</button>
      </div>
    </header>
    <main class="game-wrap">
      <canvas id="game" aria-label="Rope cutting puzzle game"></canvas>
      <div id="stuckToast" class="stuck-toast" hidden>
        <span>Ring stopped — try another angle</span>
        <button id="stuckRetryBtn">RETRY (R)</button>
      </div>
      <div id="overlay" class="overlay hidden">
        <div class="card">
          <div id="medalsRow" class="medals-row" hidden>
            <span class="medal-star">★</span>
            <span class="medal-star">★</span>
            <span class="medal-star">★</span>
          </div>
          <div id="overlayBadge" class="overlay-badge" hidden></div>
          <div id="overlayTitle" class="overlay-title"></div>
          <div id="overlayText" class="overlay-text"></div>
          <div class="card-actions">
            <button id="overlayBtn"></button>
            <button id="overlayAlt" class="ghost">RETRY</button>
            <button id="overlayLevels" class="ghost">LEVELS</button>
          </div>
        </div>
      </div>
      <div id="levelsModal" class="overlay hidden" role="dialog" aria-modal="true" aria-label="Select tour and level">
        <div class="modal-card">
          <div class="modal-head">
            <div>
              <h2>Tours &amp; Levels</h2>
              <div class="modal-sub" id="modalSub"></div>
            </div>
            <div class="modal-head-actions">
              <label class="unlock-toggle">
                <input type="checkbox" id="unlockAllToggle" />
                <span>Unlock all</span>
              </label>
              <button class="hud-btn icon-only" id="closeModalBtn" aria-label="Close">✕</button>
            </div>
          </div>
          <div class="tours-scroll" id="toursScroll"></div>
        </div>
      </div>
    </main>
    <div class="footer">
      <div class="hint-area">
        <span id="hintText"></span>
        <button id="tipBtn" class="tip-btn" hidden>SHOW TIP</button>
      </div>
      <div class="footer-right">
        <button class="nav-btn" id="prevBtn" aria-label="Previous level" title="Previous level">‹</button>
        <button class="nav-btn" id="nextBtn" aria-label="Next level" title="Next level">›</button>
        <span class="par">PAR <b id="parLabel"></b></span>
      </div>
    </div>
  </div>`;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const game = new Game(canvas);

const eyebrow = document.querySelector<HTMLElement>('#eyebrow')!;
const tourBadge = document.querySelector<HTMLElement>('#tourBadge')!;
const levelName = document.querySelector<HTMLElement>('#levelName')!;
const streakPill = document.querySelector<HTMLElement>('#streakPill')!;
const medalsPill = document.querySelector<HTMLElement>('#medalsPill')!;
const cutsLabel = document.querySelector<HTMLElement>('#cutsLabel')!;
const levelsBtn = document.querySelector<HTMLButtonElement>('#levelsBtn')!;
const soundBtn = document.querySelector<HTMLButtonElement>('#soundBtn')!;
const resetBtn = document.querySelector<HTMLButtonElement>('#resetBtn')!;
const stuckToast = document.querySelector<HTMLDivElement>('#stuckToast')!;
const stuckRetryBtn = document.querySelector<HTMLButtonElement>('#stuckRetryBtn')!;
const hintText = document.querySelector<HTMLElement>('#hintText')!;
const tipBtn = document.querySelector<HTMLButtonElement>('#tipBtn')!;
const prevBtn = document.querySelector<HTMLButtonElement>('#prevBtn')!;
const nextBtn = document.querySelector<HTMLButtonElement>('#nextBtn')!;
const parLabel = document.querySelector<HTMLElement>('#parLabel')!;

const overlay = document.querySelector<HTMLDivElement>('#overlay')!;
const medalsRow = document.querySelector<HTMLDivElement>('#medalsRow')!;
const overlayBadge = document.querySelector<HTMLDivElement>('#overlayBadge')!;
const overlayTitle = document.querySelector<HTMLElement>('#overlayTitle')!;
const overlayText = document.querySelector<HTMLElement>('#overlayText')!;
const overlayBtn = document.querySelector<HTMLButtonElement>('#overlayBtn')!;
const overlayAlt = document.querySelector<HTMLButtonElement>('#overlayAlt')!;
const overlayLevels = document.querySelector<HTMLButtonElement>('#overlayLevels')!;

const levelsModal = document.querySelector<HTMLDivElement>('#levelsModal')!;
const modalSub = document.querySelector<HTMLElement>('#modalSub')!;
const toursScroll = document.querySelector<HTMLDivElement>('#toursScroll')!;
const unlockAllToggle = document.querySelector<HTMLInputElement>('#unlockAllToggle')!;
const closeModalBtn = document.querySelector<HTMLButtonElement>('#closeModalBtn')!;

let levelIndex = 0;
let attemptsOnLevel = 0;
let showingTip = false;
let overlayAction: () => void = () => {};

function levelFromHash(): number | null {
  const raw = location.hash.slice(1).trim();
  if (!raw) return null;
  const byId = LEVELS.findIndex((l) => l.id === raw);
  if (byId !== -1) return byId;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n >= 1 && n <= LEVELS.length ? n - 1 : null;
}

function openLevel(index: number, isRetry = false) {
  const clamped = Math.max(0, Math.min(LEVELS.length - 1, index));
  if (!isRetry || clamped !== levelIndex) {
    attemptsOnLevel = 0;
    showingTip = false;
  }
  levelIndex = clamped;
  save.lastLevelIndex = clamped;
  persistSave(save);
  game.loadLevel(LEVELS[clamped]);
  history.replaceState(null, '', `#${clamped + 1}`);
  overlay.classList.add('hidden');
  levelsModal.classList.add('hidden');
  syncHud();
}

function syncSoundButton() {
  soundBtn.textContent = save.muted ? '🔇' : '🔊';
  soundBtn.title = save.muted ? 'Unmute sound (M)' : 'Mute sound (M)';
}

function syncHud() {
  const lvl = game.level;
  const tour = TOURS.find((t) => t.id === lvl.tourId) ?? TOURS[0];

  eyebrow.textContent = `ROPE CUT · ${lvl.id} (${levelIndex + 1}/${LEVELS.length})`;
  tourBadge.textContent = tour.badge;
  tourBadge.style.borderColor = `${tour.accent}66`;
  tourBadge.style.color = tour.accent;
  levelName.textContent = lvl.name;

  const totalMedals = getTotalMedals(save);
  medalsPill.textContent = `★ ${totalMedals}/${LEVELS.length * 3}`;

  if (save.streak >= 2) {
    streakPill.hidden = false;
    streakPill.textContent = `STREAK ${save.streak}`;
  } else {
    streakPill.hidden = true;
  }

  cutsLabel.innerHTML = `CUTS <b>${game.cuts}</b> / ${lvl.parCuts}`;
  cutsLabel.classList.remove('cuts-ok', 'cuts-warn', 'cuts-over');
  if (game.cuts <= lvl.parCuts) cutsLabel.classList.add('cuts-ok');
  else if (game.cuts === lvl.parCuts + 1) cutsLabel.classList.add('cuts-warn');
  else cutsLabel.classList.add('cuts-over');

  hintText.textContent = showingTip && lvl.tip ? `Tip: ${lvl.tip}` : lvl.hint;
  tipBtn.hidden = !(attemptsOnLevel >= 2 && lvl.tip && !showingTip);
  parLabel.textContent = String(lvl.parCuts);

  prevBtn.disabled = levelIndex === 0;
  nextBtn.disabled = levelIndex >= LEVELS.length - 1 || !isLevelUnlocked(save, levelIndex + 1);

  const stuck = game.state === 'playing' && game.world.isStuck;
  stuckToast.hidden = !stuck;
  resetBtn.classList.toggle('pulse', stuck);
}

function showWinOverlay(cuts: number) {
  const lvl = game.level;
  const { medals, isNewBest } = recordLevelWin(save, lvl.id, levelIndex, cuts, lvl.parCuts);
  sound.playWin(medals);

  const isLastOverall = levelIndex === LEVELS.length - 1;
  const nextLevel = LEVELS[levelIndex + 1];
  const finishedTour = !nextLevel || nextLevel.tourId !== lvl.tourId;

  overlay.classList.remove('hidden');
  medalsRow.hidden = false;
  const stars = medalsRow.querySelectorAll<HTMLElement>('.medal-star');
  stars.forEach((star, i) => {
    star.classList.remove('earned');
    void star.offsetWidth; // trigger pop animation cleanly
    if (i < medals) star.classList.add('earned');
  });

  if (cuts < lvl.parCuts) {
    overlayBadge.hidden = false;
    overlayBadge.textContent = 'UNDER PAR ★';
  } else if (isNewBest) {
    overlayBadge.hidden = false;
    overlayBadge.textContent = 'NEW BEST';
  } else if (save.streak >= 3) {
    overlayBadge.hidden = false;
    overlayBadge.textContent = `${save.streak} IN A ROW`;
  } else {
    overlayBadge.hidden = true;
  }

  const cutWord = `${cuts} cut${cuts === 1 ? '' : 's'}`;
  if (isLastOverall) {
    overlayTitle.textContent = 'ALL TOURS MASTERED!';
    overlayText.textContent = `${cutWord} · ${getTotalMedals(save)} / ${LEVELS.length * 3} total medals earned`;
    overlayBtn.textContent = 'BROWSE TOURS';
    overlayAction = () => {
      overlay.classList.add('hidden');
      openLevelsModal();
    };
  } else if (finishedTour) {
    const tourStats = getTourMedals(save, lvl.tourId);
    overlayTitle.textContent = `TOUR ${lvl.tourId} COMPLETE!`;
    overlayText.textContent = `${cutWord} (par ${lvl.parCuts}) · ${tourStats.earned}/${tourStats.max} ★ in this tour`;
    overlayBtn.textContent = `START TOUR ${nextLevel.tourId}`;
    overlayAction = () => openLevel(levelIndex + 1);
  } else {
    overlayTitle.textContent = cuts <= lvl.parCuts ? 'CLEAN CUT.' : 'LEVEL CLEAR.';
    overlayText.textContent =
      cuts <= lvl.parCuts
        ? `${cutWord} · par ${lvl.parCuts} · 3 medals`
        : `${cutWord} · par ${lvl.parCuts} · retry for 3 ★`;
    overlayBtn.textContent = 'NEXT LEVEL';
    overlayAction = () => openLevel(levelIndex + 1);
  }

  overlayAlt.hidden = false;
  overlayLevels.hidden = false;
  syncHud();
}

function showLoseOverlay() {
  attemptsOnLevel++;
  recordLevelMiss(save);

  overlay.classList.remove('hidden');
  medalsRow.hidden = true;
  overlayBadge.hidden = true;
  overlayTitle.textContent = 'MISSED.';
  overlayText.textContent =
    attemptsOnLevel >= 2 && game.level.tip
      ? 'The ring missed the cone. A tip is now available below if you want a nudge.'
      : 'The ring fell out of bounds. Adjust your cut order or timing!';
  overlayBtn.textContent = 'TRY AGAIN';
  overlayAction = () => openLevel(levelIndex, true);
  overlayAlt.hidden = true;
  overlayLevels.hidden = false;
  syncHud();
}

function renderLevelsModal() {
  const totalMedals = getTotalMedals(save);
  const clearedCount = LEVELS.filter((l) => Boolean(save.records[l.id])).length;
  modalSub.textContent = `${clearedCount}/${LEVELS.length} levels cleared · ★ ${totalMedals}/${LEVELS.length * 3} medals`;
  unlockAllToggle.checked = save.unlockAll;

  toursScroll.innerHTML = '';
  for (const tour of TOURS) {
    const stats = getTourMedals(save, tour.id);
    const section = document.createElement('section');
    section.className = 'tour-section';

    const head = document.createElement('div');
    head.className = 'tour-head';
    head.innerHTML = `
      <div>
        <div class="tour-title-wrap">
          <span class="tour-badge" style="color:${tour.accent};border-color:${tour.accent}66">${tour.badge}</span>
          <span class="tour-title">${tour.name}</span>
        </div>
        <div class="tour-desc">${tour.subtitle}</div>
      </div>
      <div class="tour-medals">★ ${stats.earned}/${stats.max}</div>
    `;
    section.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'level-grid';
    LEVELS.forEach((lvl, idx) => {
      if (lvl.tourId !== tour.id) return;
      const unlocked = isLevelUnlocked(save, idx);
      const rec = save.records[lvl.id];
      const earned = rec?.medals ?? 0;
      const starsHtml = [0, 1, 2]
        .map((s) => (s < earned ? '★' : '<span class="dim">★</span>'))
        .join('');

      const btn = document.createElement('button');
      btn.className = `level-tile${idx === levelIndex ? ' current' : ''}`;
      btn.disabled = !unlocked;
      btn.innerHTML = `
        <div class="tile-top">
          <span>${lvl.id}</span>
          <span class="tile-stars">${unlocked ? starsHtml : '🔒'}</span>
        </div>
        <div class="tile-name" title="${lvl.name}">${lvl.name}</div>
      `;
      btn.addEventListener('click', () => {
        sound.playUiClick();
        openLevel(idx);
      });
      grid.appendChild(btn);
    });
    section.appendChild(grid);
    toursScroll.appendChild(section);
  }
}

function openLevelsModal() {
  sound.playUiClick();
  renderLevelsModal();
  levelsModal.classList.remove('hidden');
}

function closeLevelsModal() {
  sound.playUiClick();
  levelsModal.classList.add('hidden');
}

game.onWin = (cuts) => showWinOverlay(cuts);
game.onLose = () => showLoseOverlay();

resetBtn.addEventListener('click', () => {
  sound.playUiClick();
  attemptsOnLevel++;
  openLevel(levelIndex, true);
});
stuckRetryBtn.addEventListener('click', () => {
  sound.playUiClick();
  attemptsOnLevel++;
  openLevel(levelIndex, true);
});
soundBtn.addEventListener('click', () => {
  save.muted = !save.muted;
  sound.setMuted(save.muted);
  if (!save.muted) sound.unlock();
  persistSave(save);
  syncSoundButton();
  if (!save.muted) sound.playUiClick();
});
levelsBtn.addEventListener('click', () => openLevelsModal());
closeModalBtn.addEventListener('click', () => closeLevelsModal());
levelsModal.addEventListener('click', (e) => {
  if (e.target === levelsModal) closeLevelsModal();
});
unlockAllToggle.addEventListener('change', () => {
  save.unlockAll = unlockAllToggle.checked;
  persistSave(save);
  renderLevelsModal();
  syncHud();
});

overlayBtn.addEventListener('click', () => {
  sound.playUiClick();
  overlayAction();
});
overlayAlt.addEventListener('click', () => {
  sound.playUiClick();
  openLevel(levelIndex, true);
});
overlayLevels.addEventListener('click', () => {
  overlay.classList.add('hidden');
  openLevelsModal();
});
tipBtn.addEventListener('click', () => {
  sound.playUiClick();
  showingTip = true;
  syncHud();
});
prevBtn.addEventListener('click', () => {
  if (levelIndex > 0) {
    sound.playUiClick();
    openLevel(levelIndex - 1);
  }
});
nextBtn.addEventListener('click', () => {
  if (levelIndex + 1 < LEVELS.length && isLevelUnlocked(save, levelIndex + 1)) {
    sound.playUiClick();
    openLevel(levelIndex + 1);
  }
});

window.addEventListener('hashchange', () => {
  const fromHash = levelFromHash();
  if (fromHash !== null && fromHash !== levelIndex) openLevel(fromHash);
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !levelsModal.classList.contains('hidden')) {
    closeLevelsModal();
    return;
  }
  if (e.key === 'l' || e.key === 'L') {
    if (levelsModal.classList.contains('hidden')) openLevelsModal();
    else closeLevelsModal();
    return;
  }
  if (e.key === 'm' || e.key === 'M') {
    soundBtn.click();
    return;
  }
  if (!levelsModal.classList.contains('hidden')) return;

  if (e.key === 'r' || e.key === 'R') {
    attemptsOnLevel++;
    openLevel(levelIndex, true);
  } else if ((e.key === 'Enter' || e.key === ' ') && !overlay.classList.contains('hidden')) {
    e.preventDefault();
    overlayAction();
  }
});

syncSoundButton();
const initialIdx = levelFromHash() ?? Math.min(save.lastLevelIndex, LEVELS.length - 1);
openLevel(initialIdx);

// Fixed-step simulation so gravity runs in real time regardless of display refresh rate.
let last = performance.now();
let accumulator = 0;
function frame(now: number) {
  accumulator += Math.min(0.1, (now - last) / 1000);
  last = now;
  while (accumulator >= STEP) {
    game.update(STEP);
    accumulator -= STEP;
  }
  game.draw();
  syncHud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
