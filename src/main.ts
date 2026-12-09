import './style.css';
import { analytics } from './analytics';
import { sound } from './audio';
import {
  CATCHER_CATALOG,
  GEM_EXCHANGES,
  RING_CATALOG,
  STORE_PACKS,
  getCatcherItem,
  getRingItem,
} from './catalog';
import type { CatcherId, RingCategory } from './catalog';
import { cloud } from './cloud';
import { isAdmin, isProd, isStripeCheckoutEnabled } from './config';
import { FxLayer } from './fx';
import { LEVELS, TOURS } from './levels';
import type { LevelDef, MotionDef, PegDef } from './levels';
import { createCatcherPreview, createRingPreview, drawStyledCatcher, drawStyledRing } from './renderers';
import { STEP, World, dist } from './sim';
import type { CutPreviewHit, SimRope, Vec } from './sim';
import {
  buyOrEquipCatcher,
  buyOrEquipRing,
  claimStorePack,
  exchangeGems,
  getTotalMedals,
  getTourMedals,
  isLevelUnlocked,
  loadSave,
  persistSave,
  recordLevelMiss,
  recordLevelWin,
  setSkinColor,
} from './storage';
import type { SaveState } from './storage';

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

const FLAT_RING = -Math.PI / 2;
const CUT_RADIUS = 30;

class Game {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  save: SaveState;
  level!: LevelDef;
  world!: World;
  fx = new FxLayer();
  cuts = 0;
  state: 'playing' | 'won' | 'lost' = 'playing';
  /** Locked equipment snapshot taken at level start (prevents mid-fall swap exploits). */
  runRingId = 'wood';
  runCatcherId: CatcherId = 'cone';
  paused = false;
  ringAngle = FLAT_RING;
  pointer: Vec | null = null;
  dragStart: Vec | null = null;
  dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  scale = 1;
  offset: Vec = { x: 0, y: 0 };
  elapsed = 0;
  private trail: Vec[] = [];
  private steelFlash = new Map<string, number>();

  onWin?: (cuts: number, landingErrorPx: number, runRingId: string, runCatcherId: CatcherId) => void;
  onLose?: () => void;

  constructor(canvas: HTMLCanvasElement, save: SaveState) {
    this.canvas = canvas;
    this.save = save;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.attachInput();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  loadLevel(level: LevelDef) {
    this.level = structuredClone(level);
    this.runRingId = this.save.equippedRing;
    this.runCatcherId = this.save.equippedCatcher;
    const catcher = getCatcherItem(this.runCatcherId);
    this.world = new World(this.level, {
      catchScale: catcher.catchScale,
      restOffsetY: catcher.restOffsetY,
    });
    this.fx.clear();
    this.trail.length = 0;
    this.steelFlash.clear();
    this.ringAngle = this.ringAngleGoal();
    this.cuts = 0;
    this.state = 'playing';
    this.dragStart = null;
    this.pointer = null;
  }

  /** Updates catch physics if the player swaps catchers before their first cut; otherwise requires fresh run. */
  syncCatcherPhysics(): boolean {
    if (this.cuts > 0 && this.state === 'playing') return false;
    this.runCatcherId = this.save.equippedCatcher;
    this.runRingId = this.save.equippedRing;
    const catcher = getCatcherItem(this.runCatcherId);
    this.world.catchScale = catcher.catchScale;
    this.world.restOffsetY = catcher.restOffsetY;
    return true;
  }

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
    if (this.paused) return;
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

  tryCut(start: Vec, end: Vec) {
    if (this.state !== 'playing') return;
    const severed = this.world.cut(start, end, CUT_RADIUS);
    const events = this.world.drainEvents();
    let hitSteel = false;
    for (const ev of events) {
      if (ev.type === 'steelClank') hitSteel = true;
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
    if (severed > 0) {
      this.cuts++;
      analytics.trackCut({
        levelId: this.level.id,
        cutNumber: this.cuts,
        severedCount: severed,
        parCuts: this.level.parCuts,
      });
    }
  }

  win() {
    if (this.state !== 'playing') return;
    this.state = 'won';
    this.world.ring.vel = { x: 0, y: 0 };
    this.onWin?.(this.cuts, this.world.landingErrorPx ?? 0, this.runRingId, this.runCatcherId);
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

    const ringItem = getRingItem(this.save.equippedRing);

    this.drawBackdrop();
    this.drawMotionRails();
    this.drawSurfaces();
    this.drawRingTrail(ringItem.highlight);

    // Draw far half of ring behind ropes & catcher, then near half in front so catchers & ropes pass through it!
    drawStyledRing(
      this.ctx,
      this.world.ring.pos,
      this.world.ring.radius,
      this.world.ring.tube,
      this.ringAngle,
      'far',
      ringItem,
      this.elapsed,
    );
    drawStyledCatcher(
      this.ctx,
      this.world.targetState().pos,
      this.level.target,
      this.save.equippedCatcher,
      this.save.skinColor,
      this.world.settleProgress,
      this.state === 'playing',
    );
    for (const rope of this.world.ropes) this.drawRope(rope);
    for (const peg of this.level.pegs) this.drawPeg(peg);
    drawStyledRing(
      this.ctx,
      this.world.ring.pos,
      this.world.ring.radius,
      this.world.ring.tube,
      this.ringAngle,
      'near',
      ringItem,
      this.elapsed,
    );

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
      c.strokeStyle = 'rgba(0,0,0,.42)';
      c.lineWidth = thick * 2 + 5;
      c.beginPath();
      c.moveTo(st.a.x, st.a.y + 3);
      c.lineTo(st.b.x, st.b.y + 3);
      c.stroke();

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

  private drawRingTrail(color: string) {
    if (this.trail.length < 2) return;
    const c = this.ctx;
    c.save();
    c.lineCap = 'round';
    c.strokeStyle = color;
    for (let i = 1; i < this.trail.length; i++) {
      c.globalAlpha = (i / this.trail.length) * 0.22;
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
    c.strokeStyle = cuttableCount > 0 ? 'rgba(255, 255, 255, 0.25)' : 'rgba(148, 163, 184, 0.18)';
    c.lineWidth = 10;
    c.beginPath();
    c.moveTo(s.x, s.y);
    c.lineTo(t.x, t.y);
    c.stroke();

    c.strokeStyle = cuttableCount > 0 ? '#ffffff' : 'rgba(226, 232, 240, 0.72)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(s.x, s.y);
    c.lineTo(t.x, t.y);
    c.stroke();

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
      sound.unlock();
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
// App Shell, Economy HUD, Boutique & Level Selector
// =========================================================================
const save = loadSave();
sound.setMuted(save.muted);
sound.initAutoUnlock();

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <div class="brand-cluster">
        <button class="brand-logo-btn" id="brandLogoBtn" aria-label="Catch Your Ring! — Open Tours & Levels" title="Catch Your Ring!">
          <img src="/logo.svg" alt="Catch Your Ring! logo" width="40" height="40" />
        </button>
        <div class="title-block">
          <div class="eyebrow-row">
            <div class="eyebrow" id="eyebrow">CATCH YOUR RING!</div>
            <span class="tour-badge" id="tourBadge"></span>
          </div>
          <h1 id="levelName"></h1>
        </div>
      </div>
      <div class="hud">
        <span class="hud-pill streak-pill" id="streakPill" hidden></span>
        <button class="hud-pill rings-pill" id="ringsPill" title="Open Boutique">🪙 0</button>
        <button class="hud-pill gems-pill" id="gemsPill" title="Exchange Gems for Rings">💎 0</button>
        <span class="hud-pill medals-pill" id="medalsPill">★ 0/75</span>
        <span class="hud-pill" id="cutsLabel">CUTS <b>0</b> / 1</span>
        <button class="hud-btn shop-btn" id="shopBtn" aria-label="Open Boutique (S)" title="Boutique (S)">SHOP<span class="shop-dot" id="shopDot" hidden></span></button>
        <button class="hud-btn" id="levelsBtn" aria-label="Open level select (L)" title="Levels (L)">LEVELS</button>
        <button class="hud-btn icon-only" id="cloudBtn" aria-label="Cloud Save & Privacy" title="Cloud Save & Privacy">☁️</button>
        <button class="hud-btn icon-only" id="soundBtn" aria-label="Toggle sound">🔊</button>
        <button class="hud-btn icon-only" id="resetBtn" aria-label="Reset level (R)" title="Reset (R)">↻</button>
      </div>
    </header>
    <main class="game-wrap">
      <canvas id="game" aria-label="Catch Your Ring physics puzzle game"></canvas>
      <div id="audioToast" class="audio-toast" role="status" aria-live="polite" hidden></div>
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
          <div id="rewardStrip" class="reward-strip" hidden></div>
          <div class="card-actions">
            <button id="overlayBtn"></button>
            <button id="overlayAlt" class="ghost">RETRY</button>
            <button id="overlayShop" class="ghost" hidden>SHOP</button>
            <button id="overlayLevels" class="ghost">LEVELS</button>
          </div>
        </div>
      </div>
    </main>
    <div class="footer">
      <div class="hint-area">
        <span id="hintText"></span>
        <button id="tipBtn" class="tip-btn" hidden>SHOW TIP</button>
      </div>
      <div class="footer-right">
        <a class="legal-link" href="/privacy.html">Privacy</a>
        <span class="legal-sep" aria-hidden="true">·</span>
        <a class="legal-link" href="/terms.html">Terms</a>
        <button class="nav-btn" id="prevBtn" aria-label="Previous level" title="Previous level">‹</button>
        <button class="nav-btn" id="nextBtn" aria-label="Next level" title="Next level">›</button>
        <span class="par">PAR <b id="parLabel"></b></span>
      </div>
    </div>

    <div id="levelsModal" class="overlay modal-overlay hidden" role="dialog" aria-modal="true" aria-label="Select tour and level">
      <div class="modal-card">
        <div class="modal-head">
          <div>
            <h2>Tours &amp; Levels</h2>
            <div class="modal-sub" id="modalSub"></div>
          </div>
          <div class="modal-head-actions">
            <label class="unlock-toggle" id="unlockAllWrap"${isAdmin ? '' : ' hidden'}>
              <input type="checkbox" id="unlockAllToggle" />
              <span>Unlock all (DEV)</span>
            </label>
            <button class="hud-btn icon-only" id="closeModalBtn" aria-label="Close">✕</button>
          </div>
        </div>
        <div class="tours-scroll" id="toursScroll"></div>
      </div>
    </div>

    <div id="shopModal" class="overlay modal-overlay hidden" role="dialog" aria-modal="true" aria-label="Ring and Catcher Boutique">
      <div class="modal-card">
        <div class="modal-head">
          <div class="modal-brand-head">
            <img class="modal-brand-icon" src="/logo.svg" alt="" width="34" height="34" />
            <div>
              <h2>Catch Your Ring! Boutique</h2>
              <div class="modal-sub" id="shopSub"></div>
            </div>
          </div>
          <div class="modal-head-actions">
            <span class="hud-pill rings-pill" id="shopRingsBadge">🪙 0</span>
            <span class="hud-pill gems-pill" id="shopGemsBadge">💎 0</span>
            <button class="hud-btn icon-only" id="closeShopBtn" aria-label="Close">✕</button>
          </div>
        </div>
        <div class="shop-tabs">
          <button class="shop-tab active" data-tab="rings">💍 RINGS (14)</button>
          <button class="shop-tab" data-tab="catchers">☝️ CATCHERS (7)</button>
          <button class="shop-tab" data-tab="bank">💎 GET RINGS</button>
        </div>
        <div id="shopToast" class="shop-toast"></div>
        <div class="shop-body" id="shopBody"></div>
      </div>
    </div>

    <div id="cloudModal" class="overlay modal-overlay hidden" role="dialog" aria-modal="true" aria-label="Cloud Save and Privacy">
      <div class="modal-card compact-modal">
        <div class="modal-head">
          <div class="modal-brand-head">
            <img class="modal-brand-icon" src="/logo.svg" alt="" width="34" height="34" />
            <div>
              <h2>Cloud Save &amp; Privacy</h2>
              <div class="modal-sub" id="cloudSub">Sync progress across devices</div>
            </div>
          </div>
          <button class="hud-btn icon-only" id="closeCloudBtn" aria-label="Close">✕</button>
        </div>
        <div class="shop-body" id="cloudBody"></div>
      </div>
    </div>
  </div>`;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const game = new Game(canvas, save);

const brandLogoBtn = document.querySelector<HTMLButtonElement>('#brandLogoBtn')!;
const eyebrow = document.querySelector<HTMLElement>('#eyebrow')!;
const tourBadge = document.querySelector<HTMLElement>('#tourBadge')!;
const levelName = document.querySelector<HTMLElement>('#levelName')!;
const streakPill = document.querySelector<HTMLElement>('#streakPill')!;
const ringsPill = document.querySelector<HTMLButtonElement>('#ringsPill')!;
const gemsPill = document.querySelector<HTMLButtonElement>('#gemsPill')!;
const medalsPill = document.querySelector<HTMLElement>('#medalsPill')!;
const cutsLabel = document.querySelector<HTMLElement>('#cutsLabel')!;
const shopBtn = document.querySelector<HTMLButtonElement>('#shopBtn')!;
const shopDot = document.querySelector<HTMLElement>('#shopDot')!;
const levelsBtn = document.querySelector<HTMLButtonElement>('#levelsBtn')!;
const cloudBtn = document.querySelector<HTMLButtonElement>('#cloudBtn')!;
const soundBtn = document.querySelector<HTMLButtonElement>('#soundBtn')!;
const resetBtn = document.querySelector<HTMLButtonElement>('#resetBtn')!;
const audioToast = document.querySelector<HTMLDivElement>('#audioToast')!;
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
const rewardStrip = document.querySelector<HTMLDivElement>('#rewardStrip')!;
const overlayBtn = document.querySelector<HTMLButtonElement>('#overlayBtn')!;
const overlayAlt = document.querySelector<HTMLButtonElement>('#overlayAlt')!;
const overlayShop = document.querySelector<HTMLButtonElement>('#overlayShop')!;
const overlayLevels = document.querySelector<HTMLButtonElement>('#overlayLevels')!;

const levelsModal = document.querySelector<HTMLDivElement>('#levelsModal')!;
const modalSub = document.querySelector<HTMLElement>('#modalSub')!;
const toursScroll = document.querySelector<HTMLDivElement>('#toursScroll')!;
const unlockAllToggle = document.querySelector<HTMLInputElement>('#unlockAllToggle')!;
const closeModalBtn = document.querySelector<HTMLButtonElement>('#closeModalBtn')!;

const shopModal = document.querySelector<HTMLDivElement>('#shopModal')!;
const shopSub = document.querySelector<HTMLElement>('#shopSub')!;
const shopRingsBadge = document.querySelector<HTMLElement>('#shopRingsBadge')!;
const shopGemsBadge = document.querySelector<HTMLElement>('#shopGemsBadge')!;
const shopToast = document.querySelector<HTMLElement>('#shopToast')!;
const shopBody = document.querySelector<HTMLDivElement>('#shopBody')!;
const closeShopBtn = document.querySelector<HTMLButtonElement>('#closeShopBtn')!;
const shopTabs = document.querySelectorAll<HTMLButtonElement>('.shop-tab');

const cloudModal = document.querySelector<HTMLDivElement>('#cloudModal')!;
const cloudSub = document.querySelector<HTMLElement>('#cloudSub')!;
const cloudBody = document.querySelector<HTMLDivElement>('#cloudBody')!;
const closeCloudBtn = document.querySelector<HTMLButtonElement>('#closeCloudBtn')!;

let levelIndex = 0;
let attemptsOnLevel = 0;
let showingTip = false;
let overlayAction: () => void = () => {};
let activeShopTab: 'rings' | 'catchers' | 'bank' = 'rings';
let highlightColorCatcherId: string | null = null;

function hasAffordableUpgrade(): boolean {
  const canBuyRing = RING_CATALOG.some((r) => !save.ownedRings.includes(r.id) && save.rings >= r.price);
  const canBuyCatcher = CATCHER_CATALOG.some((c) => !save.ownedCatchers.includes(c.id) && save.rings >= c.price);
  return canBuyRing || canBuyCatcher;
}

function levelFromHash(): number | null {
  const raw = location.hash.slice(1).trim();
  if (!raw) return null;
  const byId = LEVELS.findIndex((l) => l.id === raw);
  if (byId !== -1) return byId;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n >= 1 && n <= LEVELS.length ? n - 1 : null;
}

function openLevel(index: number, isRetry = false) {
  let clamped = Math.max(0, Math.min(LEVELS.length - 1, index));
  if (!isLevelUnlocked(save, clamped)) {
    clamped = Math.min(save.unlockedUpTo, LEVELS.length - 1);
  }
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
  shopModal.classList.add('hidden');
  cloudModal.classList.add('hidden');
  analytics.trackLevelStart({
    levelId: LEVELS[clamped].id,
    tourId: LEVELS[clamped].tourId,
    levelIndex: clamped,
    isRetry,
    attemptNumber: attemptsOnLevel + 1,
  });
  syncHud();
}

function syncSoundButton() {
  soundBtn.textContent = save.muted ? '🔇' : '🔊';
  soundBtn.title = save.muted ? 'Unmute sound (M)' : 'Mute sound (M)';
}

function syncHud() {
  const lvl = game.level;
  const tour = TOURS.find((t) => t.id === lvl.tourId) ?? TOURS[0];

  eyebrow.textContent = `CATCH YOUR RING! · ${lvl.id} (${levelIndex + 1}/${LEVELS.length})`;
  tourBadge.textContent = tour.badge;
  tourBadge.style.borderColor = `${tour.accent}66`;
  tourBadge.style.color = tour.accent;
  levelName.textContent = lvl.name;

  ringsPill.textContent = `🪙 ${save.rings.toLocaleString()}`;
  gemsPill.textContent = `💎 ${save.gems}`;
  shopDot.hidden = !hasAffordableUpgrade();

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

function showWinOverlay(cuts: number, landingErrorPx: number, runRingId: string, runCatcherId: CatcherId) {
  const lvl = game.level;
  const reward = recordLevelWin(
    save,
    lvl.id,
    lvl.tourId,
    levelIndex,
    cuts,
    lvl.parCuts,
    landingErrorPx,
    runRingId,
    runCatcherId,
  );
  sound.playWin(reward.medals);
  cloud.schedulePush(save);
  analytics.trackLevelWin({
    levelId: lvl.id,
    tourId: lvl.tourId,
    cuts,
    parCuts: lvl.parCuts,
    stars: reward.medals,
    precisionPct: reward.starEval.precisionPct,
    precisionLabel: reward.starEval.precisionLabel,
    ringsEarned: reward.ringsEarned,
    gemsEarned: reward.totalGemsEarned,
    attemptsBeforeWin: attemptsOnLevel,
    equippedRing: runRingId,
    equippedCatcher: runCatcherId,
  });

  const isLastOverall = levelIndex === LEVELS.length - 1;
  const nextLevel = LEVELS[levelIndex + 1];
  const finishedTour = !nextLevel || nextLevel.tourId !== lvl.tourId;

  overlay.classList.remove('hidden');
  medalsRow.hidden = false;
  const stars = medalsRow.querySelectorAll<HTMLElement>('.medal-star');
  stars.forEach((star, i) => {
    star.classList.remove('earned');
    void star.offsetWidth;
    if (i < reward.medals) star.classList.add('earned');
  });

  if (reward.gemsFromTourPerfect > 0) {
    overlayBadge.hidden = false;
    overlayBadge.textContent = `TOUR ${lvl.tourId} PERFECT · 6/6 GEMS!`;
  } else if (reward.medals === 3 && cuts < lvl.parCuts && reward.underParBonus > 0) {
    overlayBadge.hidden = false;
    overlayBadge.textContent = 'UNDER PAR BULLSEYE ★';
  } else if (reward.isNewBest) {
    overlayBadge.hidden = false;
    overlayBadge.textContent = 'NEW BEST';
  } else if (reward.prevMedals >= 3) {
    overlayBadge.hidden = false;
    overlayBadge.textContent = 'ALREADY PERFECTED';
  } else if (save.streak >= 3) {
    overlayBadge.hidden = false;
    overlayBadge.textContent = `${save.streak} IN A ROW`;
  } else {
    overlayBadge.hidden = true;
  }

  // Reward & accuracy breakdown pills
  const { precisionLabel, precisionPct, cutPenalty, precisionPenalty } = reward.starEval;
  const precClass = precisionPenalty === 0 ? 'perfect' : precisionPenalty === 1 ? '' : 'warn';
  const chips: string[] = [];
  if (reward.ringsEarned > 0) {
    chips.push(`<span class="reward-chip">+${reward.ringsEarned.toLocaleString()} 🪙 Rings</span>`);
  } else if (reward.totalGemsEarned === 0) {
    if (reward.prevMedals >= 3) {
      chips.push(`<span class="reward-chip">0 🪙 · Already 3 ★</span>`);
    } else {
      chips.push(`<span class="reward-chip">0 🪙 · Hit 3 ★ to earn 💎</span>`);
    }
  }
  chips.push(`<span class="reward-chip ${precClass}">${precisionLabel} · ${precisionPct}%</span>`);
  if (reward.gemsFromStars > 0) {
    chips.push(`<span class="reward-chip gem">+1 💎 3-Star Gem</span>`);
  }
  if (reward.gemsFromTourPerfect > 0) {
    chips.push(`<span class="reward-chip perfect">+1 💎 Tour Perfect Bonus!</span>`);
  }
  rewardStrip.innerHTML = chips.join('');
  rewardStrip.hidden = false;

  const cutWord = `${cuts} cut${cuts === 1 ? '' : 's'}`;
  const improvementHint =
    reward.medals < 3
      ? cutPenalty > 0 && precisionPenalty > 0
        ? 'Use fewer cuts & land closer to center for 3 ★'
        : cutPenalty > 0
          ? `Cut in ${lvl.parCuts} or fewer swipes (multi-cut!) for 3 ★`
          : 'Land closer to the bullseye tip for 3 ★ + 💎'
      : `${getRingItem(runRingId).name} · ${getCatcherItem(runCatcherId).name}`;

  if (isLastOverall) {
    overlayTitle.textContent = 'ALL TOURS MASTERED!';
    overlayText.textContent = `${cutWord} · ${getTotalMedals(save)}/${LEVELS.length * 3} ★ · ${improvementHint}`;
    overlayBtn.textContent = 'BROWSE TOURS';
    overlayAction = () => {
      overlay.classList.add('hidden');
      openLevelsModal();
    };
  } else if (finishedTour) {
    const tourStats = getTourMedals(save, lvl.tourId);
    overlayTitle.textContent = `TOUR ${lvl.tourId} COMPLETE!`;
    overlayText.textContent = `${cutWord} (par ${lvl.parCuts}) · ${tourStats.earned}/${tourStats.max} ★ in tour`;
    overlayBtn.textContent = `START TOUR ${nextLevel.tourId}`;
    overlayAction = () => openLevel(levelIndex + 1);
  } else {
    overlayTitle.textContent =
      reward.medals === 3 ? 'BULLSEYE CATCH!' : reward.medals === 2 ? 'NICE CATCH!' : 'BARELY CAUGHT!';
    overlayText.textContent = `${cutWord} (par ${lvl.parCuts}) · ${improvementHint}`;
    overlayBtn.textContent = 'NEXT LEVEL';
    overlayAction = () => openLevel(levelIndex + 1);
  }

  overlayAlt.hidden = false;
  overlayShop.hidden = !hasAffordableUpgrade();
  overlayLevels.hidden = false;
  syncHud();
}

function showLoseOverlay() {
  attemptsOnLevel++;
  recordLevelMiss(save);
  analytics.trackLevelMiss({
    levelId: game.level.id,
    tourId: game.level.tourId,
    cuts: game.cuts,
    attemptNumber: attemptsOnLevel,
    reason: 'out_of_bounds',
  });

  overlay.classList.remove('hidden');
  medalsRow.hidden = true;
  overlayBadge.hidden = true;
  rewardStrip.hidden = true;
  overlayTitle.textContent = 'MISSED.';
  overlayText.textContent =
    attemptsOnLevel >= 2 && game.level.tip
      ? 'The ring missed the tip. A tip is now available below, or try the Wide Cone in the Boutique!'
      : 'The ring missed the catch zone. Adjust your cut order or timing!';
  overlayBtn.textContent = 'TRY AGAIN';
  overlayAction = () => openLevel(levelIndex, true);
  overlayAlt.hidden = true;
  overlayShop.hidden = true;
  overlayLevels.hidden = false;
  syncHud();
}

// =========================================================================
// Levels Modal
// =========================================================================
function renderLevelsModal() {
  const totalMedals = getTotalMedals(save);
  const clearedCount = LEVELS.filter((l) => Boolean(save.records[l.id])).length;
  modalSub.textContent = `${clearedCount}/${LEVELS.length} cleared · ★ ${totalMedals}/${LEVELS.length * 3} · 💎 ${save.gems} gems`;
  unlockAllToggle.checked = save.unlockAll;

  toursScroll.innerHTML = '';
  for (const tour of TOURS) {
    const stats = getTourMedals(save, tour.id);
    const section = document.createElement('section');
    section.className = 'tour-section';

    const perfectBadge = stats.perfect ? ' · 💎 PERFECT' : '';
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
      <div class="tour-medals">★ ${stats.earned}/${stats.max}${perfectBadge}</div>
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
  shopModal.classList.add('hidden');
  cloudModal.classList.add('hidden');
  renderLevelsModal();
  levelsModal.classList.remove('hidden');
}

function closeLevelsModal() {
  sound.playUiClick();
  levelsModal.classList.add('hidden');
}

// =========================================================================
// Boutique / Shop Modal (Rings, Catchers + Color Picker, Gem Exchange & Packs)
// =========================================================================
function setShopMessage(msg: string) {
  shopToast.textContent = msg;
}

function renderShopModal() {
  const ring = getRingItem(save.equippedRing);
  const catcher = getCatcherItem(save.equippedCatcher);
  shopSub.textContent = `Equipped: ${ring.name} (+${Math.round(ring.ringBonus * 100)}% 🪙) · ${catcher.name} (×${catcher.payoutMult})`;
  shopRingsBadge.textContent = `🪙 ${save.rings.toLocaleString()}`;
  shopGemsBadge.textContent = `💎 ${save.gems}`;

  shopTabs.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === activeShopTab);
  });

  shopBody.innerHTML = '';

  if (activeShopTab === 'rings') {
    const categories: RingCategory[] = ['Everyday', 'Base Metal', 'Precious Metal', 'Fine Jewelry'];
    for (const cat of categories) {
      const items = RING_CATALOG.filter((r) => r.category === cat);
      const group = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'shop-group-title';
      title.textContent = cat;
      group.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'shop-grid';
      for (const item of items) {
        const owned = save.ownedRings.includes(item.id);
        const equipped = save.equippedRing === item.id;
        const canAfford = save.rings >= item.price;

        const card = document.createElement('div');
        card.className = `shop-card${equipped ? ' equipped' : ''}`;

        const previewWrap = document.createElement('div');
        previewWrap.className = 'shop-card-preview';
        previewWrap.appendChild(createRingPreview(item));
        card.appendChild(previewWrap);

        const bonusText = item.ringBonus > 0 ? `+${Math.round(item.ringBonus * 100)}% 🪙` : 'STARTER';
        const info = document.createElement('div');
        info.innerHTML = `
          <div class="shop-card-head">
            <span class="shop-card-name">${item.name}</span>
            <span class="shop-card-tag">${bonusText}</span>
          </div>
          <div class="shop-card-desc">${item.description}</div>
        `;
        card.appendChild(info);

        const btn = document.createElement('button');
        if (equipped) {
          btn.className = 'shop-buy-btn equipped';
          btn.textContent = 'EQUIPPED ✓';
        } else if (owned) {
          btn.className = 'shop-buy-btn equip';
          btn.textContent = 'EQUIP';
          btn.addEventListener('click', () => {
            sound.playUiClick();
            buyOrEquipRing(save, item.id);
            game.syncCatcherPhysics();
            cloud.schedulePush(save);
            analytics.trackItemEquipped('ring', item.id);
            setShopMessage(`Equipped ${item.name}!`);
            renderShopModal();
            syncHud();
          });
        } else {
          btn.className = `shop-buy-btn${canAfford ? '' : ' locked'}`;
          btn.textContent = canAfford ? `BUY · ${item.price.toLocaleString()} 🪙` : `NEED ${item.price.toLocaleString()} 🪙`;
          btn.addEventListener('click', () => {
            if (!canAfford) {
              sound.playUiClick();
              activeShopTab = 'bank';
              analytics.trackShopTab('bank');
              setShopMessage(`Need ${(item.price - save.rings).toLocaleString()} more Rings — exchange Gems or grab a pack!`);
              renderShopModal();
              return;
            }
            const res = buyOrEquipRing(save, item.id);
            if (res.ok) {
              sound.playBuy();
              game.syncCatcherPhysics();
              cloud.schedulePush(save);
              analytics.trackItemPurchased('ring', item.id, item.price);
              setShopMessage(`Unlocked & equipped ${item.name}!`);
              renderShopModal();
              syncHud();
            }
          });
        }
        card.appendChild(btn);
        grid.appendChild(card);
      }
      group.appendChild(grid);
      shopBody.appendChild(group);
    }
  } else if (activeShopTab === 'catchers') {
    const previewSlots: { id: 'finger' | 'big_toe'; wrap: HTMLElement }[] = [];

    const refreshSkinPreviewsInPlace = (hex: string) => {
      setSkinColor(save, hex);
      for (const slot of previewSlots) {
        slot.wrap.innerHTML = '';
        slot.wrap.appendChild(createCatcherPreview(slot.id, hex));
      }
    };

    const grid = document.createElement('div');
    grid.className = 'shop-grid';
    for (const item of CATCHER_CATALOG) {
      const owned = save.ownedCatchers.includes(item.id);
      const equipped = save.equippedCatcher === item.id;
      const canAfford = save.rings >= item.price;
      const justPicked = highlightColorCatcherId === item.id;

      const card = document.createElement('div');
      card.className = `shop-card${equipped ? ' equipped' : ''}`;

      const previewWrap = document.createElement('div');
      previewWrap.className = 'shop-card-preview';
      previewWrap.appendChild(createCatcherPreview(item.id, save.skinColor));
      if (item.id === 'finger' || item.id === 'big_toe') {
        previewSlots.push({ id: item.id, wrap: previewWrap });
      }
      card.appendChild(previewWrap);

      const info = document.createElement('div');
      info.innerHTML = `
        <div class="shop-card-head">
          <span class="shop-card-name">${item.name}</span>
          <span class="shop-card-tag" style="color:${item.accent}">${item.tag}</span>
        </div>
        <div class="shop-card-desc">${item.description}</div>
      `;
      card.appendChild(info);

      // Offer the full-spectrum color selector directly inside the selected Hand / Foot card
      if (equipped && item.supportsColorPicker) {
        const colorRow = document.createElement('label');
        colorRow.className = `card-color-row${justPicked ? ' highlight' : ''}`;
        colorRow.innerHTML = `
          <span class="card-color-text">Choose Color</span>
          <input type="color" value="${save.skinColor}" aria-label="Choose ${item.name} color" />
        `;
        const colorInput = colorRow.querySelector<HTMLInputElement>('input')!;
        colorInput.addEventListener('input', () => {
          refreshSkinPreviewsInPlace(colorInput.value);
        });
        colorInput.addEventListener('change', () => {
          cloud.schedulePush(save);
          setShopMessage(`${item.name} color saved!`);
        });
        card.appendChild(colorRow);
      }

      const btn = document.createElement('button');
      if (equipped) {
        if (item.supportsColorPicker && justPicked) {
          btn.className = 'shop-buy-btn save-close';
          btn.textContent = 'SAVE & CLOSE';
          btn.addEventListener('click', () => {
            highlightColorCatcherId = null;
            closeShopModal();
          });
        } else {
          btn.className = 'shop-buy-btn equipped';
          btn.textContent = 'EQUIPPED ✓';
        }
      } else if (owned) {
        btn.className = 'shop-buy-btn equip';
        btn.textContent = 'EQUIP';
        btn.addEventListener('click', () => {
          sound.playUiClick();
          buyOrEquipCatcher(save, item.id);
          const appliedLive = game.syncCatcherPhysics();
          if (!appliedLive) game.loadLevel(LEVELS[levelIndex]);
          cloud.schedulePush(save);
          analytics.trackItemEquipped('catcher', item.id);
          highlightColorCatcherId = item.supportsColorPicker ? item.id : null;
          setShopMessage(
            item.supportsColorPicker
              ? `Selected ${item.name} — pick your color below, then Save & Close.`
              : appliedLive
                ? `Equipped ${item.name}!`
                : `Equipped ${item.name}! (Level restarted for fair catch physics)`,
          );
          renderShopModal();
          syncHud();
        });
      } else {
        btn.className = `shop-buy-btn${canAfford ? '' : ' locked'}`;
        btn.textContent = canAfford ? `BUY · ${item.price.toLocaleString()} 🪙` : `NEED ${item.price.toLocaleString()} 🪙`;
        btn.addEventListener('click', () => {
          if (!canAfford) {
            sound.playUiClick();
            activeShopTab = 'bank';
            analytics.trackShopTab('bank');
            setShopMessage(`Need ${(item.price - save.rings).toLocaleString()} more Rings — exchange Gems or grab a pack!`);
            renderShopModal();
            return;
          }
          const res = buyOrEquipCatcher(save, item.id);
          if (res.ok) {
            sound.playBuy();
            const appliedLive = game.syncCatcherPhysics();
            if (!appliedLive) game.loadLevel(LEVELS[levelIndex]);
            cloud.schedulePush(save);
            analytics.trackItemPurchased('catcher', item.id, item.price);
            highlightColorCatcherId = item.supportsColorPicker ? item.id : null;
            setShopMessage(
              item.supportsColorPicker
                ? `Unlocked ${item.name}! Choose your color below before closing.`
                : `Unlocked & equipped ${item.name}!`,
            );
            renderShopModal();
            syncHud();
          }
        });
      }
      card.appendChild(btn);
      grid.appendChild(card);
    }
    shopBody.appendChild(grid);
  } else {
    // Tab 3: Get Rings (Gem Exchange & Store Packs)
    const banner = document.createElement('div');
    banner.className = 'bank-banner';
    banner.innerHTML = `
      <b>How to earn Gems (💎):</b> Earn <b>+1 💎</b> the first time you get <b>3 Stars (★★★)</b> on any level,
      plus <b>+1 Bonus 💎</b> for perfecting all 5 levels in a Tour (<b>6 💎 per perfected Tour</b> · 30 💎 total!).
    `;
    shopBody.appendChild(banner);

    // Gem -> Ring Exchange
    const exGroup = document.createElement('div');
    const exTitle = document.createElement('div');
    exTitle.className = 'shop-group-title';
    exTitle.textContent = 'Exchange Earned Gems for Rings';
    exGroup.appendChild(exTitle);

    const exGrid = document.createElement('div');
    exGrid.className = 'bank-grid';
    for (const pack of GEM_EXCHANGES) {
      const canAfford = save.gems >= pack.gemsCost;
      const card = document.createElement('div');
      card.className = 'bank-card';
      card.innerHTML = `
        <div class="bank-amount">+${pack.ringsGain.toLocaleString()} 🪙</div>
        <div class="bank-sub">${pack.bonusLabel ?? 'Instant Exchange'}</div>
      `;
      const btn = document.createElement('button');
      btn.className = `shop-buy-btn${canAfford ? '' : ' locked'}`;
      btn.textContent = `EXCHANGE ${pack.gemsCost} 💎`;
      btn.addEventListener('click', () => {
        if (!canAfford) {
          sound.playUiClick();
          setShopMessage(`Earn ${pack.gemsCost - save.gems} more 💎 by getting 3 ★ on levels!`);
          return;
        }
        const res = exchangeGems(save, pack.id);
        if (res.ok) {
          sound.playBuy();
          cloud.schedulePush(save);
          analytics.trackGemsExchanged(pack.id, pack.gemsCost, res.ringsGained);
          setShopMessage(`Exchanged ${pack.gemsCost} 💎 for +${res.ringsGained.toLocaleString()} 🪙 Rings!`);
          renderShopModal();
          syncHud();
        }
      });
      card.appendChild(btn);
      exGrid.appendChild(card);
    }
    exGroup.appendChild(exGrid);
    shopBody.appendChild(exGroup);

    // Real-money Storefront Packs (Stripe Checkout when enabled, Dev Sandbox in Admin/Dev, Coming Soon otherwise)
    const storeGroup = document.createElement('div');
    const storeTitle = document.createElement('div');
    storeTitle.className = 'shop-group-title';
    storeTitle.textContent = isStripeCheckoutEnabled
      ? 'Ring & Gem Store Packs (Secure Stripe Checkout)'
      : isAdmin
        ? 'Ring & Gem Store Packs (Dev Sandbox)'
        : 'Ring & Gem Store Packs';
    storeGroup.appendChild(storeTitle);

    const storeGrid = document.createElement('div');
    storeGrid.className = 'bank-grid';
    for (const pack of STORE_PACKS) {
      const card = document.createElement('div');
      card.className = 'bank-card';
      card.innerHTML = `
        <div class="shop-card-head">
          <span class="shop-card-name">${pack.name}</span>
          ${pack.badge ? `<span class="shop-card-tag" style="color:#65d6ae">${pack.badge}</span>` : ''}
        </div>
        <div class="bank-amount">+${pack.rings.toLocaleString()} 🪙</div>
        <div class="bank-sub">${pack.gems > 0 ? `+${pack.gems} Bonus 💎` : 'Ring Bundle'}</div>
      `;
      const btn = document.createElement('button');
      if (isStripeCheckoutEnabled) {
        btn.className = 'shop-buy-btn';
        btn.textContent = `BUY · ${pack.priceUsd}`;
        btn.addEventListener('click', async () => {
          sound.playUiClick();
          if (!cloud.currentUser) {
            setShopMessage('Sign in to Cloud Save first so your purchased Rings & Gems are backed up across devices.');
            openCloudModal();
            return;
          }
          btn.disabled = true;
          btn.textContent = 'REDIRECTING...';
          analytics.trackCheckoutStarted(pack.id, pack.priceUsd, pack.rings, pack.gems);
          const res = await cloud.startCheckout(pack.id);
          if (res.ok && res.url) {
            window.location.href = res.url;
          } else {
            btn.disabled = false;
            btn.textContent = `BUY · ${pack.priceUsd}`;
            setShopMessage(res.error ?? 'Could not open Stripe Checkout.');
          }
        });
      } else if (isAdmin) {
        btn.className = 'shop-buy-btn';
        btn.textContent = `DEV GRANT · ${pack.priceUsd}`;
        btn.addEventListener('click', () => {
          const res = claimStorePack(save, pack.id);
          if (res.ok) {
            sound.playBuy();
            cloud.schedulePush(save);
            const gemPart = res.gems > 0 ? ` + ${res.gems} 💎` : '';
            setShopMessage(`Dev sandbox granted: +${res.rings.toLocaleString()} 🪙${gemPart}!`);
            renderShopModal();
            syncHud();
          }
        });
      } else {
        btn.className = 'shop-buy-btn locked';
        btn.textContent = `${pack.priceUsd} · COMING SOON`;
        btn.addEventListener('click', () => {
          sound.playUiClick();
          setShopMessage('Store checkout coming soon — earn Rings & Gems by clearing and 3-starring levels!');
        });
      }
      card.appendChild(btn);
      storeGrid.appendChild(card);
    }
    storeGroup.appendChild(storeGrid);

    const note = document.createElement('div');
    note.className = 'bank-note';
    note.innerHTML = isStripeCheckoutEnabled
      ? 'Payments processed securely by Stripe. Requires Cloud Save sign-in. <a href="/terms.html">Terms</a> · <a href="/privacy.html">Privacy</a>'
      : isAdmin
        ? 'Dev/Admin mode active: packs grant test currency with no real charge. <a href="/terms.html">Terms</a> · <a href="/privacy.html">Privacy</a>'
        : 'Real-money checkout is disabled in this build — earn Rings &amp; Gems through gameplay. <a href="/terms.html">Terms</a> · <a href="/privacy.html">Privacy</a>';
    storeGroup.appendChild(note);

    shopBody.appendChild(storeGroup);
  }
}

function openShopModal(tab: 'rings' | 'catchers' | 'bank' = 'rings') {
  sound.playUiClick();
  levelsModal.classList.add('hidden');
  cloudModal.classList.add('hidden');
  activeShopTab = tab;
  setShopMessage('');
  renderShopModal();
  shopModal.classList.remove('hidden');
  analytics.trackShopOpen(tab, save.rings, save.gems);
}

function closeShopModal() {
  sound.playUiClick();
  highlightColorCatcherId = null;
  shopModal.classList.add('hidden');
}

// =========================================================================
// Cloud Save & Privacy Modal
// =========================================================================
let cloudStatusMsg = '';

function renderCloudModal() {
  const user = cloud.currentUser;
  cloudSub.textContent = user
    ? `Signed in as ${user.email}`
    : cloud.configured
      ? 'Sign in with email to sync progress & purchases'
      : 'Local browser save active';
  cloudBody.innerHTML = '';

  const statusLine = document.createElement('div');
  statusLine.className = 'shop-toast';
  statusLine.textContent = cloudStatusMsg;
  if (cloudStatusMsg) cloudBody.appendChild(statusLine);

  const cloudCard = document.createElement('div');
  cloudCard.className = 'cloud-section';
  if (!cloud.configured) {
    cloudCard.innerHTML = `
      <div class="shop-group-title">Cloud Save (Supabase)</div>
      <p class="cloud-copy">
        Your progress, Rings, Gems, and unlocked items are saved automatically in this browser.
        Cloud Save activates once <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> are configured.
      </p>
    `;
  } else if (user) {
    cloudCard.innerHTML = `
      <div class="shop-group-title">Cloud Save Connected ✓</div>
      <p class="cloud-copy">
        Signed in as <b>${user.email}</b>.${cloud.lastSyncedAt ? ` Last synced at ${cloud.lastSyncedAt}.` : ''}
      </p>
      <div class="cloud-actions">
        <button class="shop-buy-btn save-close" id="syncNowBtn">SYNC NOW</button>
        <button class="shop-buy-btn equip" id="signOutBtn">SIGN OUT</button>
      </div>
    `;
    cloudCard.querySelector<HTMLButtonElement>('#syncNowBtn')!.addEventListener('click', async () => {
      sound.playUiClick();
      cloudStatusMsg = 'Syncing with cloud...';
      renderCloudModal();
      const ok = await cloud.pullAndMerge(save, () => syncHud(), false);
      cloudStatusMsg = ok ? 'Cloud save synced ✓' : 'Sync failed — check your connection.';
      renderCloudModal();
    });
    cloudCard.querySelector<HTMLButtonElement>('#signOutBtn')!.addEventListener('click', async () => {
      sound.playUiClick();
      await cloud.signOut();
      cloudStatusMsg = 'Signed out. Local progress remains on this device.';
      renderCloudModal();
      syncHud();
    });
  } else {
    cloudCard.innerHTML = `
      <div class="shop-group-title">Cloud Save (Passwordless Sign-In)</div>
      <p class="cloud-copy">
        Back up your stars, Rings, Gems, and store purchases across devices with a one-click email magic link.
      </p>
      <form class="cloud-form" id="cloudLoginForm">
        <input type="email" id="cloudEmailInput" placeholder="you@example.com" required autocomplete="email" />
        <button type="submit" class="shop-buy-btn">SEND SIGN-IN LINK</button>
      </form>
    `;
    cloudCard.querySelector<HTMLFormElement>('#cloudLoginForm')!.addEventListener('submit', async (e) => {
      e.preventDefault();
      sound.playUiClick();
      const input = cloudCard.querySelector<HTMLInputElement>('#cloudEmailInput')!;
      cloudStatusMsg = 'Sending magic link...';
      renderCloudModal();
      const res = await cloud.sendMagicLink(input.value);
      cloudStatusMsg = res.message;
      renderCloudModal();
    });
  }
  cloudBody.appendChild(cloudCard);

  const privacyCard = document.createElement('div');
  privacyCard.className = 'cloud-section';
  privacyCard.innerHTML = `
    <div class="shop-group-title">Privacy &amp; Analytics</div>
    <label class="privacy-toggle-row">
      <span>Anonymous gameplay analytics (GA4) — helps us balance levels &amp; difficulty</span>
      <input type="checkbox" id="analyticsConsentToggle" ${analytics.analyticsEnabled ? 'checked' : ''} />
    </label>
    <div class="cloud-legal-row">
      <a href="/privacy.html">Privacy Policy</a>
      <span>·</span>
      <a href="/terms.html">Terms of Service</a>
    </div>
  `;
  const consentToggle = privacyCard.querySelector<HTMLInputElement>('#analyticsConsentToggle')!;
  consentToggle.addEventListener('change', () => {
    sound.playUiClick();
    analytics.setAnalyticsConsent(consentToggle.checked);
    cloudStatusMsg = consentToggle.checked ? 'Analytics enabled.' : 'Analytics opted out ✓';
    renderCloudModal();
  });
  cloudBody.appendChild(privacyCard);
}

function openCloudModal() {
  sound.playUiClick();
  levelsModal.classList.add('hidden');
  shopModal.classList.add('hidden');
  renderCloudModal();
  cloudModal.classList.remove('hidden');
}

function closeCloudModal() {
  sound.playUiClick();
  cloudModal.classList.add('hidden');
}

// =========================================================================
// Event Wiring
// =========================================================================
game.onWin = (cuts, errPx, runRingId, runCatcherId) => showWinOverlay(cuts, errPx, runRingId, runCatcherId);
game.onLose = () => showLoseOverlay();

function manualRetry() {
  // Aborting a run after making a cut breaks the active win streak (prevents reset-scumming to preserve +50% streak).
  if (game.state === 'playing' && game.cuts > 0) {
    recordLevelMiss(save);
    analytics.trackLevelMiss({
      levelId: game.level.id,
      tourId: game.level.tourId,
      cuts: game.cuts,
      attemptNumber: attemptsOnLevel + 1,
      reason: 'manual_retry',
    });
  }
  attemptsOnLevel++;
  openLevel(levelIndex, true);
}

resetBtn.addEventListener('click', () => {
  sound.playUiClick();
  manualRetry();
});
stuckRetryBtn.addEventListener('click', () => {
  sound.playUiClick();
  manualRetry();
});
let audioToastTimer: number | null = null;
function showAudioToast(message: string) {
  audioToast.textContent = message;
  audioToast.hidden = false;
  if (audioToastTimer !== null) window.clearTimeout(audioToastTimer);
  audioToastTimer = window.setTimeout(() => {
    audioToast.hidden = true;
    audioToastTimer = null;
  }, 5000);
}
function hideAudioToast() {
  audioToast.hidden = true;
  if (audioToastTimer !== null) {
    window.clearTimeout(audioToastTimer);
    audioToastTimer = null;
  }
}
audioToast.addEventListener('click', hideAudioToast);

soundBtn.addEventListener('click', () => {
  save.muted = !save.muted;
  const result = sound.togglePlaybackOverride(!save.muted);
  persistSave(save);
  syncSoundButton();
  if (!save.muted) {
    sound.playUiClick();
    if (result.needsSilentSwitchOff) {
      showAudioToast("Sound on — turn off your iPhone's side Silent switch to hear audio.");
    } else {
      hideAudioToast();
    }
  } else {
    hideAudioToast();
  }
});

ringsPill.addEventListener('click', () => openShopModal('rings'));
gemsPill.addEventListener('click', () => openShopModal('bank'));
shopBtn.addEventListener('click', () => openShopModal('rings'));
closeShopBtn.addEventListener('click', () => closeShopModal());
shopModal.addEventListener('click', (e) => {
  if (e.target === shopModal) closeShopModal();
});
shopTabs.forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    sound.playUiClick();
    activeShopTab = tabBtn.dataset.tab as 'rings' | 'catchers' | 'bank';
    analytics.trackShopTab(activeShopTab);
    setShopMessage('');
    renderShopModal();
  });
});

cloudBtn.addEventListener('click', () => openCloudModal());
closeCloudBtn.addEventListener('click', () => closeCloudModal());
cloudModal.addEventListener('click', (e) => {
  if (e.target === cloudModal) closeCloudModal();
});

brandLogoBtn.addEventListener('click', () => openLevelsModal());
levelsBtn.addEventListener('click', () => openLevelsModal());
closeModalBtn.addEventListener('click', () => closeLevelsModal());
levelsModal.addEventListener('click', (e) => {
  if (e.target === levelsModal) closeLevelsModal();
});
unlockAllToggle.addEventListener('change', () => {
  if (!isAdmin) return;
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
overlayShop.addEventListener('click', () => {
  overlay.classList.add('hidden');
  openShopModal('rings');
});
overlayLevels.addEventListener('click', () => {
  overlay.classList.add('hidden');
  openLevelsModal();
});
tipBtn.addEventListener('click', () => {
  sound.playUiClick();
  showingTip = true;
  analytics.trackTipRevealed(game.level.id, attemptsOnLevel);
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
  if (e.key === 'Escape') {
    if (!shopModal.classList.contains('hidden')) closeShopModal();
    else if (!levelsModal.classList.contains('hidden')) closeLevelsModal();
    else if (!cloudModal.classList.contains('hidden')) closeCloudModal();
    return;
  }
  if (!cloudModal.classList.contains('hidden')) return;
  if (e.key === 'l' || e.key === 'L') {
    if (levelsModal.classList.contains('hidden')) openLevelsModal();
    else closeLevelsModal();
    return;
  }
  if (e.key === 's' || e.key === 'S') {
    if (shopModal.classList.contains('hidden')) openShopModal(activeShopTab);
    else closeShopModal();
    return;
  }
  if (e.key === 'm' || e.key === 'M') {
    soundBtn.click();
    return;
  }
  if (!levelsModal.classList.contains('hidden') || !shopModal.classList.contains('hidden')) return;

  if (e.key === 'r' || e.key === 'R') {
    manualRetry();
  } else if ((e.key === 'Enter' || e.key === ' ') && !overlay.classList.contains('hidden')) {
    e.preventDefault();
    overlayAction();
  }
});

syncSoundButton();
analytics.init({ equippedRing: save.equippedRing, equippedCatcher: save.equippedCatcher });
const initialIdx = levelFromHash() ?? Math.min(save.lastLevelIndex, LEVELS.length - 1);
openLevel(initialIdx);

// Initialize optional Cloud Save and handle return from Stripe Checkout (?checkout=success&session_id=...)
void cloud.init(save, () => syncHud()).then(async () => {
  syncHud();
  const params = new URLSearchParams(window.location.search);
  const checkoutState = params.get('checkout');
  const sessionId = params.get('session_id');
  if (checkoutState === 'success' && sessionId && cloud.currentUser) {
    openShopModal('bank');
    setShopMessage('Confirming your Stripe payment...');
    for (let attempt = 0; attempt < 8; attempt++) {
      const st = await cloud.checkOrderFulfillment(sessionId);
      if (st.fulfilled) {
        await cloud.pullAndMerge(save, () => syncHud(), true);
        sound.playBuy();
        analytics.trackCheckoutCompleted(st.packId ?? 'pack', st.rings ?? 0, st.gems ?? 0);
        const gemPart = st.gems && st.gems > 0 ? ` + ${st.gems} 💎` : '';
        setShopMessage(`Payment confirmed! Added +${(st.rings ?? 0).toLocaleString()} 🪙${gemPart}!`);
        renderShopModal();
        syncHud();
        break;
      }
      await new Promise((r) => window.setTimeout(r, 1500));
    }
    history.replaceState(null, '', window.location.pathname + window.location.hash);
  } else if (checkoutState === 'cancelled') {
    openShopModal('bank');
    setShopMessage('Checkout cancelled — no charge was made.');
    history.replaceState(null, '', window.location.pathname + window.location.hash);
  }
});

// Fixed-step simulation so gravity runs in real time regardless of display refresh rate.
let last = performance.now();
let accumulator = 0;
function frame(now: number) {
  const modalOpen =
    !shopModal.classList.contains('hidden') ||
    !levelsModal.classList.contains('hidden') ||
    !cloudModal.classList.contains('hidden');
  game.paused = modalOpen;
  if (modalOpen) {
    last = now;
    accumulator = 0;
  } else {
    accumulator += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (accumulator >= STEP) {
      game.update(STEP);
      accumulator -= STEP;
    }
  }
  game.draw();
  syncHud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Register offline-capable PWA Service Worker in production builds.
if (isProd && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration failures in restricted environments.
    });
  });
}
