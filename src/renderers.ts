import type { CatcherId, RingGemSpec, RingItem } from './catalog';
import type { TargetDef, Vec } from './types';

const TILT = 0.5;

/** Lightens (>0) or darkens (<0) a #rrggbb hex color by `amount` (-1..1). */
export function shadeHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0');
  const num = Number.parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const mix = (ch: number) =>
    amount >= 0
      ? Math.round(ch + (255 - ch) * Math.min(1, amount))
      : Math.round(ch * Math.max(0, 1 + amount));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

function drawSparkleStar(c: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number) {
  if (alpha <= 0.05) return;
  c.save();
  c.translate(x, y);
  c.globalAlpha = alpha;
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.moveTo(0, -r);
  c.quadraticCurveTo(0, 0, r, 0);
  c.quadraticCurveTo(0, 0, 0, r);
  c.quadraticCurveTo(0, 0, -r, 0);
  c.quadraticCurveTo(0, 0, 0, -r);
  c.closePath();
  c.fill();
  c.restore();
}

function drawGem(c: CanvasRenderingContext2D, gem: RingGemSpec, elapsed: number) {
  c.save();
  c.translate(gem.offsetX, gem.offsetY);

  // Subtle prong mount base
  c.fillStyle = '#94a3b8';
  c.beginPath();
  c.arc(0, 1.5, gem.size * 0.72, 0, Math.PI * 2);
  c.fill();

  c.shadowColor = gem.color;
  c.shadowBlur = 10;

  if (gem.shape === 'diamond') {
    const s = gem.size;
    c.fillStyle = gem.color;
    c.beginPath();
    c.moveTo(0, -s * 0.9);
    c.lineTo(s * 0.9, -s * 0.1);
    c.lineTo(0, s * 0.85);
    c.lineTo(-s * 0.9, -s * 0.1);
    c.closePath();
    c.fill();

    // Inner crown facets
    c.shadowBlur = 0;
    c.fillStyle = gem.hiColor;
    c.globalAlpha = 0.85;
    c.beginPath();
    c.moveTo(0, -s * 0.82);
    c.lineTo(s * 0.45, -s * 0.12);
    c.lineTo(-s * 0.45, -s * 0.12);
    c.closePath();
    c.fill();

    c.strokeStyle = 'rgba(255,255,255,0.65)';
    c.lineWidth = 0.9;
    c.beginPath();
    c.moveTo(-s * 0.85, -s * 0.1);
    c.lineTo(s * 0.85, -s * 0.1);
    c.stroke();
  } else if (gem.shape === 'emerald') {
    const w = gem.size * 1.15;
    const h = gem.size * 1.35;
    c.fillStyle = gem.color;
    c.beginPath();
    c.roundRect(-w * 0.5, -h * 0.5, w, h, 2.5);
    c.fill();

    c.shadowBlur = 0;
    c.strokeStyle = gem.hiColor;
    c.lineWidth = 1.4;
    c.strokeRect(-w * 0.28, -h * 0.28, w * 0.56, h * 0.56);
  } else {
    c.fillStyle = gem.color;
    c.beginPath();
    c.arc(0, 0, gem.size, 0, Math.PI * 2);
    c.fill();

    c.shadowBlur = 0;
    c.fillStyle = gem.hiColor;
    c.beginPath();
    c.arc(-gem.size * 0.25, -gem.size * 0.25, gem.size * 0.36, 0, Math.PI * 2);
    c.fill();
  }

  // Animated twinkle on larger stones
  if (gem.size >= 7) {
    const twinkle = Math.max(0, Math.sin(elapsed * 4.5 + gem.offsetX));
    drawSparkleStar(c, -gem.size * 0.35, -gem.size * 0.45, 4 + twinkle * 4.5, 0.35 + twinkle * 0.65);
  }

  c.restore();
}

/**
 * Draws either the far half (behind ropes & catcher) or near half (in front) of the tilted 3D ring,
 * styled according to the equipped RingItem material & gemstones.
 */
export function drawStyledRing(
  c: CanvasRenderingContext2D,
  pos: Vec,
  radius: number,
  tube: number,
  angle: number,
  half: 'far' | 'near',
  item: RingItem,
  elapsed: number,
) {
  const far = half === 'far';
  const rx = radius * TILT;
  const ry = radius;
  const from = far ? -Math.PI / 2 - 0.1 : Math.PI / 2;
  const to = far ? Math.PI / 2 + 0.1 : Math.PI * 1.5;
  const arc = (inset = 0) => {
    c.beginPath();
    c.ellipse(0, 0, Math.max(1, rx - inset), Math.max(1, ry - inset), 0, from, to);
    c.stroke();
  };

  c.save();
  c.translate(pos.x, pos.y);
  c.rotate(angle);
  c.lineCap = 'butt';

  if (far) {
    c.shadowColor = item.glow ?? 'rgba(0,0,0,.45)';
    c.shadowBlur = item.glow ? 22 : 18;
    c.shadowOffsetY = item.glow ? 4 : 8;
  }

  // Outer silhouette bevel
  c.lineWidth = tube * 2;
  c.strokeStyle = item.outer;
  arc();
  c.shadowColor = 'transparent';

  // Primary band color
  c.lineWidth = tube * 1.24;
  c.strokeStyle = far ? item.far : item.mid;
  arc();

  // Wood grain texture or metallic highlight
  if (!far) {
    if (item.grain) {
      c.lineWidth = tube * 0.28;
      c.strokeStyle = item.grain;
      c.setLineDash([5, 4]);
      arc(-tube * 0.18);
      c.setLineDash([]);
    }
    c.lineWidth = item.matte ? tube * 0.25 : tube * 0.42;
    c.strokeStyle = item.highlight;
    c.globalAlpha = item.matte ? 0.55 : 0.95;
    arc(tube * 0.28);
    c.globalAlpha = 1;

    // Animated metallic shimmer glint
    if (item.sparkle) {
      const pulse = Math.max(0, Math.sin(elapsed * 3.4));
      drawSparkleStar(c, -rx * 0.8, -ry * 0.55, 3 + pulse * 4, pulse * 0.85);
    }

    // Mounted gemstones (drawn on the outer rim of the near half!)
    if (item.gems && item.gems.length > 0) {
      const scale = radius / 22;
      c.save();
      c.scale(scale, scale);
      for (const gem of item.gems) {
        drawGem(c, gem, elapsed);
      }
      c.restore();
    }
  }

  c.restore();
}

/**
 * Draws the equipped catcher/target at `(pos.x, pos.y)` plus the live emerald settle progress gauge.
 */
export function drawStyledCatcher(
  c: CanvasRenderingContext2D,
  pos: Vec,
  target: TargetDef,
  catcherId: CatcherId,
  skinColor: string,
  settleProgress: number,
  playing: boolean,
) {
  const ry = target.radius * TILT;
  c.save();
  c.translate(pos.x, pos.y);

  // Base floor aura (brightens while ring is settling)
  const glowAlpha = 0.09 + settleProgress * 0.25;
  c.fillStyle = `rgba(101, 214, 174, ${glowAlpha.toFixed(3)})`;
  c.beginPath();
  c.ellipse(0, 4, target.radius + 16 + settleProgress * 10, (target.radius + 16 + settleProgress * 10) * TILT, 0, 0, Math.PI * 2);
  c.fill();

  switch (catcherId) {
    case 'wide_cone':
      drawConeShape(c, target.radius * 1.32, target.height * 0.94, '#7dd3fc', '#38bdf8', '#0369a1');
      break;
    case 'slim_cone':
      drawConeShape(c, target.radius * 0.64, target.height * 1.05, '#fda4af', '#fb7185', '#9f1239');
      break;
    case 'finger':
      drawFingerCatcher(c, target.height, skinColor);
      break;
    case 'hook':
      drawHookCatcher(c, target.height);
      break;
    case 'golf_club':
      drawGolfClubCatcher(c, target.height);
      break;
    case 'big_toe':
      drawBigToeCatcher(c, target.height, skinColor);
      break;
    case 'cone':
    default:
      drawConeShape(c, target.radius, target.height, '#9af3d4', '#65d6ae', '#2a8468');
      break;
  }

  // Settle progress ring around the base
  if (settleProgress > 0.01 && playing) {
    const ringRad = target.radius + 14;
    c.strokeStyle = 'rgba(101, 214, 174, 0.22)';
    c.lineWidth = 5;
    c.beginPath();
    c.ellipse(0, 4, ringRad, ringRad * TILT, 0, 0, Math.PI * 2);
    c.stroke();

    c.strokeStyle = '#65d6ae';
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.beginPath();
    c.ellipse(0, 4, ringRad, ringRad * TILT, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * settleProgress);
    c.stroke();
  }

  c.restore();
}

function drawConeShape(
  c: CanvasRenderingContext2D,
  radius: number,
  height: number,
  cLight: string,
  cMid: string,
  cDark: string,
) {
  const ry = radius * TILT;
  c.fillStyle = cDark;
  c.beginPath();
  c.ellipse(0, 0, radius, ry, 0, 0, Math.PI * 2);
  c.fill();

  const body = c.createLinearGradient(-radius, 0, radius, 0);
  body.addColorStop(0, cLight);
  body.addColorStop(0.4, cMid);
  body.addColorStop(1, cDark);
  c.fillStyle = body;
  c.beginPath();
  c.moveTo(0, -height);
  c.lineTo(-radius, 0);
  c.ellipse(0, 0, radius, ry, 0, Math.PI, 0, true);
  c.closePath();
  c.fill();

  c.strokeStyle = 'rgba(255,255,255,.32)';
  c.lineWidth = 2.5;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(-2.5, -height + 14);
  c.lineTo(-radius * 0.42, -ry * 0.6);
  c.stroke();
}

/** Draws a single slender anatomical finger from base (bx,by) to tip (tx,ty) with taper, knuckles, and almond nail. */
function drawSlenderFinger(
  c: CanvasRenderingContext2D,
  bx: number,
  by: number,
  tx: number,
  ty: number,
  baseHalfW: number,
  tipHalfW: number,
  skinHex: string,
  depthShade = 0,
) {
  const dx = tx - bx;
  const dy = ty - by;
  const len = Math.hypot(dx, dy) || 1;
  const ang = Math.atan2(dy, dx);
  const baseTone = depthShade === 0 ? skinHex : shadeHex(skinHex, depthShade);
  const hi = shadeHex(baseTone, 0.22);
  const dark = shadeHex(baseTone, -0.26);
  const outline = shadeHex(baseTone, -0.4);
  const nail = shadeHex(baseTone, 0.44);

  c.save();
  c.translate(bx, by);
  c.rotate(ang);

  const grad = c.createLinearGradient(0, -baseHalfW, 0, baseHalfW);
  grad.addColorStop(0, hi);
  grad.addColorStop(0.5, baseTone);
  grad.addColorStop(1, dark);

  // Smooth tapered finger silhouette
  c.fillStyle = grad;
  c.strokeStyle = outline;
  c.lineWidth = 1.1;
  c.beginPath();
  c.moveTo(0, -baseHalfW);
  c.quadraticCurveTo(len * 0.55, -baseHalfW * 0.9, len - tipHalfW * 1.1, -tipHalfW);
  c.quadraticCurveTo(len + tipHalfW * 0.45, 0, len - tipHalfW * 1.1, tipHalfW);
  c.quadraticCurveTo(len * 0.55, baseHalfW * 0.9, 0, baseHalfW);
  c.closePath();
  c.fill();
  c.stroke();

  // Subtle knuckle creases at 38% and 66%
  c.strokeStyle = outline;
  c.lineWidth = 1.1;
  c.globalAlpha = 0.42;
  for (const frac of [0.38, 0.66]) {
    const x = len * frac;
    const hw = baseHalfW * (1 - frac * 0.18) * 0.52;
    c.beginPath();
    c.moveTo(x, -hw);
    c.quadraticCurveTo(x + 2, 0, x, hw);
    c.stroke();
  }
  c.globalAlpha = 1;

  // Manicured almond fingernail at the tip
  const nailLen = Math.min(13, tipHalfW * 1.85);
  const nailW = tipHalfW * 0.68;
  c.fillStyle = nail;
  c.strokeStyle = outline;
  c.lineWidth = 0.85;
  c.beginPath();
  c.ellipse(len - nailLen * 0.62, 0, nailLen * 0.55, nailW, 0, 0, Math.PI * 2);
  c.fill();
  c.stroke();

  // Soft glossy highlight on fingernail
  c.fillStyle = 'rgba(255,255,255,0.45)';
  c.beginPath();
  c.ellipse(len - nailLen * 0.65, -nailW * 0.28, nailLen * 0.28, nailW * 0.22, 0, 0, Math.PI * 2);
  c.fill();

  c.restore();
}

/**
 * Graceful 3/4 isometric open left hand presenting its ring finger straight up at x = 0
 * so the falling ring slides cleanly onto the ring finger.
 */
function drawFingerCatcher(c: CanvasRenderingContext2D, height: number, skinHex: string) {
  const hi = shadeHex(skinHex, 0.22);
  const dark = shadeHex(skinHex, -0.28);
  const outline = shadeHex(skinHex, -0.42);
  const s = height / 120;

  c.save();
  c.scale(s, s);

  // 1. Tailored wrist cuff entering gracefully from lower-left (makes hand silhouette unmistakable!)
  c.save();
  c.fillStyle = '#1e293b';
  c.strokeStyle = '#475569';
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(-64, 16);
  c.lineTo(-42, -16);
  c.lineTo(-16, 4);
  c.lineTo(-34, 24);
  c.closePath();
  c.fill();
  c.stroke();

  // Delicate gold cuff accent
  c.strokeStyle = '#f0c85f';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(-43, -12);
  c.lineTo(-20, 6);
  c.stroke();
  c.restore();

  // 2. Background fingers (Index & Middle fanned gracefully left, Pinky fanned right)
  // Index finger (far left)
  drawSlenderFinger(c, -26, -34, -50, -96, 7.6, 5.5, skinHex, -0.1);
  // Middle finger (center-left)
  drawSlenderFinger(c, -13, -38, -24, -108, 8.0, 5.8, skinHex, -0.05);
  // Pinky finger (right)
  drawSlenderFinger(c, 16, -30, 32, -88, 6.8, 4.9, skinHex, -0.08);

  // 3. Slender 3/4 isometric palm & wrist connecting smoothly into the fingers
  const palmGrad = c.createLinearGradient(-44, -44, 26, 12);
  palmGrad.addColorStop(0, hi);
  palmGrad.addColorStop(0.55, skinHex);
  palmGrad.addColorStop(1, dark);

  c.fillStyle = palmGrad;
  c.strokeStyle = outline;
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(-40, -10); // upper wrist
  c.quadraticCurveTo(-40, -34, -26, -40); // index knuckle edge
  c.quadraticCurveTo(-4, -46, 18, -36); // knuckles arch to pinky
  c.quadraticCurveTo(28, -26, 22, -6); // outer side of hand
  c.quadraticCurveTo(10, 12, -18, 6); // lower palm heel
  c.closePath();
  c.fill();
  c.stroke();

  // Subtle palmar / back-of-hand tendon contour lines
  c.strokeStyle = outline;
  c.lineWidth = 1.1;
  c.globalAlpha = 0.28;
  c.beginPath();
  c.moveTo(-24, -2);
  c.quadraticCurveTo(-12, -16, -2, -32);
  c.moveTo(-14, 1);
  c.quadraticCurveTo(0, -14, 11, -28);
  c.stroke();
  c.globalAlpha = 1;

  // 4. Thumb branching naturally from the lower-left thenar pad
  drawSlenderFinger(c, -30, -10, -64, -46, 8.8, 6.2, skinHex, 0.04);

  // 5. HERO RING FINGER — presented cleanly upright along x = 0 to -120 so the ring slides right onto it!
  drawSlenderFinger(c, 1, -36, 0, -120, 8.2, 6.0, skinHex, 0.05);

  c.restore();
}

function drawHookCatcher(c: CanvasRenderingContext2D, height: number) {
  // Heavy wooden/brass pedestal mount
  c.fillStyle = '#3f2e1f';
  c.beginPath();
  c.ellipse(0, 2, 42, 18, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#856035';
  c.beginPath();
  c.ellipse(0, -3, 34, 13, 0, 0, Math.PI * 2);
  c.fill();

  // Forged brass J-hook shaft + curved catching tip
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';

  const drawCurve = () => {
    c.beginPath();
    c.moveTo(0, -4);
    c.lineTo(0, -height * 0.62);
    c.bezierCurveTo(0, -height * 0.84, 24, -height * 0.92, 22, -height * 0.72);
    c.bezierCurveTo(20, -height * 0.54, 0, -height * 0.68, 0, -height + 4);
    c.stroke();
  };

  // Shadow/outer metallic stroke
  c.strokeStyle = '#5c4116';
  c.lineWidth = 16;
  drawCurve();

  // Warm brass body
  c.strokeStyle = '#d4a648';
  c.lineWidth = 10.5;
  drawCurve();

  // Specular highlight ridge
  c.strokeStyle = '#fde68a';
  c.lineWidth = 3;
  c.globalAlpha = 0.85;
  drawCurve();

  // Rounded finial ball at tip
  c.globalAlpha = 1;
  c.fillStyle = '#f0c85f';
  c.beginPath();
  c.arc(0, -height + 3, 7.5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#ffffff';
  c.globalAlpha = 0.65;
  c.beginPath();
  c.arc(-2, -height + 1, 2.5, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function drawGolfClubCatcher(c: CanvasRenderingContext2D, height: number) {
  // Clubhead resting flat on the floor (classic polished iron head extending right)
  const headGrad = c.createLinearGradient(-14, -22, 54, 10);
  headGrad.addColorStop(0, '#e2e8f0');
  headGrad.addColorStop(0.5, '#94a3b8');
  headGrad.addColorStop(1, '#475569');
  c.fillStyle = headGrad;
  c.beginPath();
  c.moveTo(-12, -2);
  c.quadraticCurveTo(-14, 14, 6, 14);
  c.lineTo(44, 10);
  c.quadraticCurveTo(56, 6, 52, -10);
  c.quadraticCurveTo(46, -24, 24, -18);
  c.lineTo(-4, -14);
  c.closePath();
  c.fill();

  // Grooves on iron clubface
  c.strokeStyle = '#334155';
  c.lineWidth = 1.6;
  for (let i = 0; i < 4; i++) {
    const y = -8 + i * 4.5;
    c.beginPath();
    c.moveTo(14, y);
    c.lineTo(42, y - 1.5);
    c.stroke();
  }

  // Black ferrule collar at the hosel
  c.fillStyle = '#1e293b';
  c.fillRect(-7, -28, 14, 18);
  c.fillStyle = '#f0c85f';
  c.fillRect(-7, -25, 14, 3);

  // Gleaming chrome shaft rising to grip
  const shaftGrad = c.createLinearGradient(-6, 0, 6, 0);
  shaftGrad.addColorStop(0, '#ffffff');
  shaftGrad.addColorStop(0.45, '#cbd5e1');
  shaftGrad.addColorStop(1, '#475569');
  c.fillStyle = shaftGrad;
  c.fillRect(-5.5, -height + 36, 11, height - 62);

  // Textured rubber golf grip at the top tip
  const gripGrad = c.createLinearGradient(-8, 0, 8, 0);
  gripGrad.addColorStop(0, '#475569');
  gripGrad.addColorStop(0.4, '#1e293b');
  gripGrad.addColorStop(1, '#0f172a');
  c.fillStyle = gripGrad;
  c.beginPath();
  c.roundRect(-8, -height, 16, 40, [8, 8, 2, 2]);
  c.fill();

  // Grip cap accent
  c.fillStyle = '#65d6ae';
  c.beginPath();
  c.roundRect(-7, -height + 1, 14, 5, 3);
  c.fill();
}

function drawBigToeCatcher(c: CanvasRenderingContext2D, height: number, skinHex: string) {
  const hi = shadeHex(skinHex, 0.24);
  const dark = shadeHex(skinHex, -0.28);
  const crease = shadeHex(skinHex, -0.4);
  const nail = shadeHex(skinHex, 0.42);

  // Foot arch / sole resting on the floor extending slightly right
  const footGrad = c.createLinearGradient(-32, -32, 68, 18);
  footGrad.addColorStop(0, hi);
  footGrad.addColorStop(0.55, skinHex);
  footGrad.addColorStop(1, dark);
  c.fillStyle = footGrad;
  c.beginPath();
  c.moveTo(-26, -12);
  c.quadraticCurveTo(-30, 18, 12, 18);
  c.quadraticCurveTo(60, 18, 64, -4);
  c.quadraticCurveTo(62, -26, 26, -34);
  c.quadraticCurveTo(-18, -36, -26, -12);
  c.closePath();
  c.fill();

  // Four cute little toes tucked along the right ridge
  const littleToes = [
    { x: 24, y: -38, rx: 9.5, ry: 12 },
    { x: 38, y: -32, rx: 8.5, ry: 10.5 },
    { x: 50, y: -24, rx: 7.5, ry: 9.5 },
    { x: 59, y: -14, rx: 6.5, ry: 8 },
  ];
  for (const toe of littleToes) {
    c.fillStyle = shadeHex(skinHex, -0.06);
    c.strokeStyle = crease;
    c.lineWidth = 1;
    c.beginPath();
    c.ellipse(toe.x, toe.y, toe.rx, toe.ry, 0.25, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Tiny toenail
    c.fillStyle = nail;
    c.beginPath();
    c.ellipse(toe.x + 1, toe.y - toe.ry * 0.42, toe.rx * 0.55, toe.ry * 0.34, 0.25, 0, Math.PI * 2);
    c.fill();
  }

  // Prominent BIG TOE sticking straight up to -height!
  const w = 18;
  const toeGrad = c.createLinearGradient(-w, 0, w, 0);
  toeGrad.addColorStop(0, hi);
  toeGrad.addColorStop(0.5, skinHex);
  toeGrad.addColorStop(1, dark);
  c.fillStyle = toeGrad;
  c.beginPath();
  c.moveTo(-w * 1.15, -16);
  c.quadraticCurveTo(-w * 1.05, -height * 0.65, -w * 0.95, -height + 20);
  c.quadraticCurveTo(-w * 0.92, -height, 0, -height);
  c.quadraticCurveTo(w * 0.98, -height, w * 1.02, -height + 20);
  c.quadraticCurveTo(w * 1.1, -height * 0.58, w * 1.2, -18);
  c.closePath();
  c.fill();

  // Toe joint crease
  c.strokeStyle = crease;
  c.lineWidth = 1.6;
  c.globalAlpha = 0.55;
  c.beginPath();
  c.moveTo(-w * 0.55, -height * 0.46);
  c.quadraticCurveTo(0, -height * 0.42, w * 0.55, -height * 0.46);
  c.stroke();
  c.globalAlpha = 1;

  // Big toenail
  c.fillStyle = nail;
  c.strokeStyle = crease;
  c.lineWidth = 1.1;
  c.beginPath();
  c.roundRect(-w * 0.62, -height + 7, w * 1.24, 19, [8, 8, 5, 5]);
  c.fill();
  c.stroke();

  c.fillStyle = 'rgba(255,255,255,0.42)';
  c.beginPath();
  c.ellipse(-3.5, -height + 13, 2.8, 5.5, 0, 0, Math.PI * 2);
  c.fill();
}

/** Renders a miniature preview canvas for a Ring item inside the Boutique UI. */
export function createRingPreview(item: RingItem): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  drawStyledRing(ctx, { x: 48, y: 54 }, 23, 5.4, -Math.PI * 0.35, 'far', item, 1.2);
  drawStyledRing(ctx, { x: 48, y: 54 }, 23, 5.4, -Math.PI * 0.35, 'near', item, 1.2);
  return canvas;
}

/** Renders a miniature preview canvas for a Catcher item inside the Boutique UI. */
export function createCatcherPreview(catcherId: CatcherId, skinColor: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 112;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.save();
  const scale = catcherId === 'finger' ? 0.56 : 0.62;
  const ox = catcherId === 'finger' ? 108 : 90;
  const oy = catcherId === 'finger' ? 168 : 156;
  ctx.scale(scale, scale);
  drawStyledCatcher(
    ctx,
    { x: ox, y: oy },
    { x: ox, y: oy, radius: 48, height: 120, settleMs: 1000 },
    catcherId,
    skinColor,
    0,
    false,
  );
  ctx.restore();
  return canvas;
}
