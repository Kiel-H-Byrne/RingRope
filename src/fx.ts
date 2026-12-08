import type { RopeKind, SurfaceKind, Vec } from './types';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shape: 'dot' | 'leaf' | 'confetti' | 'spark';
  rot: number;
  vrot: number;
  gravity: number;
}

interface SlashTrail {
  start: Vec;
  end: Vec;
  life: number;
  maxLife: number;
  color: string;
  hitCount: number;
}

interface PulseRing {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  maxRadius: number;
  color: string;
}

export class FxLayer {
  private sparks: Spark[] = [];
  private slashes: SlashTrail[] = [];
  private rings: PulseRing[] = [];
  shake = 0;

  clear() {
    this.sparks.length = 0;
    this.slashes.length = 0;
    this.rings.length = 0;
    this.shake = 0;
  }

  addSlash(start: Vec, end: Vec, hitCount: number, steelOnly = false) {
    this.slashes.push({
      start: { ...start },
      end: { ...end },
      life: 0.24,
      maxLife: 0.24,
      color: steelOnly ? '#93c5fd' : hitCount > 0 ? '#ffffff' : 'rgba(226, 232, 240, 0.5)',
      hitCount,
    });
  }

  spawnCut(pos: Vec, kind: RopeKind) {
    const color =
      kind === 'elastic' ? '#e5b2f8' : kind === 'vine' ? '#8ce080' : '#f1ede6';
    const count = kind === 'elastic' ? 14 : 10;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 190;
      this.sparks.push({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        life: 0.32 + Math.random() * 0.22,
        maxLife: 0.54,
        size: kind === 'vine' ? 4 + Math.random() * 3 : 2.2 + Math.random() * 2.4,
        color,
        shape: kind === 'vine' ? 'leaf' : 'dot',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        gravity: kind === 'vine' ? 220 : 480,
      });
    }
    this.rings.push({
      x: pos.x,
      y: pos.y,
      life: 0.22,
      maxLife: 0.22,
      maxRadius: 28,
      color,
    });
    this.shake = Math.max(this.shake, 2.5);
  }

  spawnSteelClank(pos: Vec) {
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 120 + Math.random() * 260;
      this.sparks.push({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 60,
        life: 0.24 + Math.random() * 0.2,
        maxLife: 0.44,
        size: 3 + Math.random() * 3,
        color: i % 2 === 0 ? '#ffd166' : '#ffffff',
        shape: 'spark',
        rot: a,
        vrot: 0,
        gravity: 640,
      });
    }
    this.rings.push({
      x: pos.x,
      y: pos.y,
      life: 0.26,
      maxLife: 0.26,
      maxRadius: 34,
      color: '#93c5fd',
    });
    this.shake = Math.max(this.shake, 4);
  }

  spawnElasticSnap(pos: Vec, intensity: number) {
    const count = Math.round(10 + intensity * 12);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 240 * intensity;
      this.sparks.push({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.28 + Math.random() * 0.22,
        maxLife: 0.5,
        size: 2.5 + Math.random() * 2.5,
        color: i % 2 === 0 ? '#e0aaff' : '#ffffff',
        shape: 'dot',
        rot: 0,
        vrot: 0,
        gravity: 200,
      });
    }
    this.rings.push({
      x: pos.x,
      y: pos.y,
      life: 0.3,
      maxLife: 0.3,
      maxRadius: 46,
      color: '#d08ce8',
    });
    this.shake = Math.max(this.shake, 3.2 * intensity);
  }

  spawnVineHarden(points: Vec[]) {
    const step = Math.max(1, Math.floor(points.length / 10));
    for (let i = 0; i < points.length; i += step) {
      const p = points[i];
      for (let k = 0; k < 2; k++) {
        this.sparks.push({
          x: p.x + (Math.random() - 0.5) * 8,
          y: p.y + (Math.random() - 0.5) * 8,
          vx: (Math.random() - 0.5) * 90,
          vy: -30 - Math.random() * 75,
          life: 0.5 + Math.random() * 0.35,
          maxLife: 0.85,
          size: 5 + Math.random() * 3,
          color: k === 0 ? '#7ec876' : '#b7e89c',
          shape: 'leaf',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 7,
          gravity: 130,
        });
      }
    }
  }

  spawnSurfaceHit(pos: Vec, speed: number, kind: SurfaceKind | 'steel' | 'vine') {
    const count = Math.min(12, Math.max(4, Math.floor(speed / 70)));
    const color =
      kind === 'bumper'
        ? '#fbbf24'
        : kind === 'vine'
          ? '#8ce080'
          : kind === 'steel' || kind === 'metal' || kind === 'gate'
            ? '#bae6fd'
            : '#f0c85f';
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * Math.min(260, speed * 0.5);
      this.sparks.push({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        life: 0.22 + Math.random() * 0.2,
        maxLife: 0.42,
        size: 2 + Math.random() * 2.5,
        color,
        shape: kind === 'bumper' ? 'spark' : 'dot',
        rot: a,
        vrot: 0,
        gravity: 480,
      });
    }
    if (kind === 'bumper') {
      this.rings.push({
        x: pos.x,
        y: pos.y,
        life: 0.28,
        maxLife: 0.28,
        maxRadius: 44,
        color: '#fbbf24',
      });
      this.shake = Math.max(this.shake, 3.5);
    } else if (speed > 260) {
      this.shake = Math.max(this.shake, 1.8);
    }
  }

  spawnLand(pos: Vec) {
    this.rings.push({
      x: pos.x,
      y: pos.y,
      life: 0.36,
      maxLife: 0.36,
      maxRadius: 56,
      color: '#65d6ae',
    });
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * Math.random();
      const spd = 65 + Math.random() * 130;
      this.sparks.push({
        x: pos.x + (Math.random() - 0.5) * 24,
        y: pos.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        life: 0.35 + Math.random() * 0.2,
        maxLife: 0.55,
        size: 2.5 + Math.random() * 2,
        color: i % 2 === 0 ? '#f0c85f' : '#65d6ae',
        shape: 'dot',
        rot: 0,
        vrot: 0,
        gravity: 420,
      });
    }
  }

  spawnVictory(pos: Vec) {
    const palette = ['#65d6ae', '#f0c85f', '#93c5fd', '#e0aaff', '#ffffff'];
    for (let i = 0; i < 42; i++) {
      const a = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
      const spd = 160 + Math.random() * 340;
      this.sparks.push({
        x: pos.x + (Math.random() - 0.5) * 30,
        y: pos.y - 10,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 90,
        life: 0.9 + Math.random() * 0.7,
        maxLife: 1.6,
        size: 5 + Math.random() * 4,
        color: palette[i % palette.length],
        shape: 'confetti',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        gravity: 440,
      });
    }
    this.rings.push({
      x: pos.x,
      y: pos.y,
      life: 0.55,
      maxLife: 0.55,
      maxRadius: 96,
      color: '#65d6ae',
    });
  }

  update(dt: number) {
    this.shake = Math.max(0, this.shake - dt * 18);

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dt;
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].life -= dt;
      if (this.rings[i].life <= 0) this.rings.splice(i, 1);
    }
  }

  draw(c: CanvasRenderingContext2D) {
    // Pulse rings
    for (const r of this.rings) {
      const p = 1 - r.life / r.maxLife;
      const rad = 6 + r.maxRadius * (1 - (1 - p) * (1 - p));
      c.save();
      c.globalAlpha = Math.max(0, (1 - p) * 0.75);
      c.strokeStyle = r.color;
      c.lineWidth = Math.max(1, 3.5 * (1 - p));
      c.beginPath();
      c.arc(r.x, r.y, rad, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }

    // Fading blade slashes
    for (const s of this.slashes) {
      const alpha = Math.max(0, s.life / s.maxLife);
      c.save();
      c.lineCap = 'round';
      c.globalAlpha = alpha * 0.35;
      c.strokeStyle = s.color;
      c.lineWidth = 12 * alpha;
      c.beginPath();
      c.moveTo(s.start.x, s.start.y);
      c.lineTo(s.end.x, s.end.y);
      c.stroke();

      c.globalAlpha = alpha * 0.95;
      c.strokeStyle = '#ffffff';
      c.lineWidth = Math.max(1.5, 4 * alpha);
      c.beginPath();
      c.moveTo(s.start.x, s.start.y);
      c.lineTo(s.end.x, s.end.y);
      c.stroke();
      c.restore();
    }

    // Particles
    for (const p of this.sparks) {
      const alpha = Math.max(0, Math.min(1, p.life / (p.maxLife * 0.45)));
      c.save();
      c.globalAlpha = alpha;
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.fillStyle = p.color;
      if (p.shape === 'leaf') {
        c.beginPath();
        c.ellipse(0, 0, p.size, p.size * 0.48, 0, 0, Math.PI * 2);
        c.fill();
      } else if (p.shape === 'confetti') {
        c.fillRect(-p.size * 0.5, -p.size * 0.3, p.size, p.size * 0.6);
      } else if (p.shape === 'spark') {
        c.strokeStyle = p.color;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(-p.size * 1.4, 0);
        c.lineTo(p.size * 1.4, 0);
        c.stroke();
      } else {
        c.beginPath();
        c.arc(0, 0, p.size, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
  }
}
