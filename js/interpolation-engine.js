/**
 * InterpolationEngine
 * Supports Linear, Ease, Ease-In, Ease-Out, Ease-In-Out, Custom Cubic Bézier,
 * Step Start, Step End, Discrete, and Custom Curves (Spring/Bounce/Piecewise),
 * plus color, dasharray, gradient stops, polygon points, and normalized SVG Path morphing.
 */

export const EASING_PRESETS = {
  'linear': [0, 0, 1, 1],
  'ease': [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  'snappy': [0.16, 1, 0.3, 1],
  'back-out': [0.34, 1.56, 0.64, 1],
  'back-in-out': [0.68, -0.55, 0.265, 1.55],
};

export const INTERPOLATION_MODES = [
  { id: 'linear', label: 'Linear' },
  { id: 'ease', label: 'Ease' },
  { id: 'ease-in', label: 'Ease In' },
  { id: 'ease-out', label: 'Ease Out' },
  { id: 'ease-in-out', label: 'Ease In Out' },
  { id: 'cubic-bezier', label: 'Cubic Bézier' },
  { id: 'step-start', label: 'Step Start' },
  { id: 'step-end', label: 'Step End' },
  { id: 'discrete', label: 'Discreta' },
  { id: 'bounce', label: 'Bounce (Personalizada)' },
  { id: 'elastic', label: 'Elástica (Personalizada)' },
];

export class InterpolationEngine {
  constructor() {
    this._pathNormCache = new Map();
    this._colorCache = new Map();
  }

  /**
   * Solve cubic-bezier(x1, y1, x2, y2) for x = t in [0, 1].
   */
  solveCubicBezier(t, x1, y1, x2, y2) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    if (x1 === y1 && x2 === y2) return t;

    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;

    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;

    const sampleX = (u) => ((ax * u + bx) * u + cx) * u;
    const sampleDX = (u) => (3 * ax * u + 2 * bx) * u + cx;
    const sampleY = (u) => ((ay * u + by) * u + cy) * u;

    // Newton-Raphson with binary search fallback
    let u = t;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(u) - t;
      if (Math.abs(err) < 1e-6) return sampleY(u);
      const dx = sampleDX(u);
      if (Math.abs(dx) < 1e-6) break;
      u -= err / dx;
      if (u < 0 || u > 1) break;
    }

    let lo = 0;
    let hi = 1;
    u = t;
    for (let i = 0; i < 16; i++) {
      const x = sampleX(u);
      if (Math.abs(x - t) < 1e-6) break;
      if (t > x) lo = u;
      else hi = u;
      u = 0.5 * (lo + hi);
    }
    return sampleY(u);
  }

  evaluateEasing(t, mode = 'ease-in-out', bezier = null) {
    const clamped = Math.max(0, Math.min(1, t));
    if (mode === 'linear') return clamped;
    if (mode === 'step-start') return clamped > 0 ? 1 : 0;
    if (mode === 'step-end' || mode === 'discrete') return clamped >= 1 ? 1 : 0;
    if (mode === 'bounce') {
      const n1 = 7.5625;
      const d1 = 2.75;
      let x = clamped;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
      if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
      return n1 * (x -= 2.625 / d1) * x + 0.984375;
    }
    if (mode === 'elastic') {
      if (clamped === 0 || clamped === 1) return clamped;
      const c4 = (2 * Math.PI) / 3;
      return Math.pow(2, -10 * clamped) * Math.sin((clamped * 10 - 0.75) * c4) + 1;
    }

    if (mode === 'cubic-bezier' && Array.isArray(bezier) && bezier.length === 4) {
      return this.solveCubicBezier(clamped, bezier[0], bezier[1], bezier[2], bezier[3]);
    }

    const preset = EASING_PRESETS[mode];
    if (preset) {
      return this.solveCubicBezier(clamped, preset[0], preset[1], preset[2], preset[3]);
    }
    return clamped;
  }

  interpolateValue(type, v1, v2, progress, propDef = null) {
    if (progress <= 0) return this.cloneValue(v1);
    if (progress >= 1) return this.cloneValue(v2);

    switch (type) {
      case 'number': {
        const a = Number(v1) || 0;
        const b = Number(v2) || 0;
        let val = a + (b - a) * progress;
        if (propDef) {
          if (typeof propDef.min === 'number') val = Math.max(propDef.min, val);
          if (typeof propDef.max === 'number') val = Math.min(propDef.max, val);
        }
        return Math.round(val * 10000) / 10000;
      }
      case 'color':
        return this.interpolateColor(v1, v2, progress);
      case 'dasharray':
        return this.interpolateDasharray(v1, v2, progress);
      case 'gradient':
        return this.interpolateGradientStops(v1, v2, progress);
      case 'path':
        return this.interpolatePath(String(v1 || ''), String(v2 || ''), progress);
      case 'points':
        return this.interpolatePoints(String(v1 || ''), String(v2 || ''), progress);
      case 'number-list':
        return this.interpolateNumberList(String(v1 ?? ''), String(v2 ?? ''), progress);
      case 'discrete':
      default:
        return progress >= 1 ? this.cloneValue(v2) : this.cloneValue(v1);
    }
  }

  cloneValue(val) {
    if (Array.isArray(val)) return val.map((item) => (typeof item === 'object' && item !== null ? { ...item } : item));
    if (val && typeof val === 'object') return { ...val };
    return val;
  }

  parseColor(str) {
    if (!str || str === 'none' || str === 'transparent') {
      return { r: 0, g: 0, b: 0, a: 0 };
    }
    const key = String(str).trim().toLowerCase();
    if (this._colorCache.has(key)) return this._colorCache.get(key);

    let result = { r: 255, g: 255, b: 255, a: 1 };
    if (key.startsWith('#')) {
      let hex = key.slice(1);
      if (hex.length === 3 || hex.length === 4) {
        hex = hex.split('').map((c) => c + c).join('');
      }
      if (hex.length >= 6) {
        result = {
          r: parseInt(hex.slice(0, 2), 16),
          g: parseInt(hex.slice(2, 4), 16),
          b: parseInt(hex.slice(4, 6), 16),
          a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
        };
      }
    } else if (key.startsWith('rgb')) {
      const nums = key.match(/[\d.]+/g);
      if (nums && nums.length >= 3) {
        result = {
          r: Number(nums[0]),
          g: Number(nums[1]),
          b: Number(nums[2]),
          a: nums.length >= 4 ? Number(nums[3]) : 1,
        };
      }
    } else if (key.startsWith('hsl')) {
      const nums = key.match(/[\d.]+/g);
      if (nums && nums.length >= 3) {
        result = this.hslToRgb(Number(nums[0]), Number(nums[1]) / 100, Number(nums[2]) / 100, nums.length >= 4 ? Number(nums[3]) : 1);
      }
    } else if (typeof document !== 'undefined') {
      const ctx = document.createElement('canvas').getContext('2d');
      if (ctx) {
        ctx.fillStyle = key;
        const parsed = ctx.fillStyle;
        if (parsed.startsWith('#')) {
          result = this.parseColor(parsed);
        }
      }
    }

    this._colorCache.set(key, result);
    return result;
  }

  hslToRgb(h, s, l, a = 1) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255),
      a,
    };
  }

  interpolateColor(c1, c2, p) {
    const a = this.parseColor(c1);
    const b = this.parseColor(c2);
    const r = Math.round(a.r + (b.r - a.r) * p);
    const g = Math.round(a.g + (b.g - a.g) * p);
    const bl = Math.round(a.b + (b.b - a.b) * p);
    const alpha = Math.round((a.a + (b.a - a.a) * p) * 1000) / 1000;
    if (alpha >= 0.999) {
      return '#' + [r, g, bl].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
    }
    return `rgba(${Math.max(0, Math.min(255, r))}, ${Math.max(0, Math.min(255, g))}, ${Math.max(0, Math.min(255, bl))}, ${Math.max(0, Math.min(1, alpha))})`;
  }

  interpolateDasharray(d1, d2, p) {
    const arr1 = String(d1 || '').trim().split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => !Number.isNaN(n));
    const arr2 = String(d2 || '').trim().split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => !Number.isNaN(n));
    if (arr1.length === 0 && arr2.length === 0) return '';
    const a = arr1.length > 0 ? arr1 : [0];
    const b = arr2.length > 0 ? arr2 : [0];
    const len = Math.max(a.length, b.length);
    const out = [];
    for (let i = 0; i < len; i++) {
      const va = a[i % a.length];
      const vb = b[i % b.length];
      out.push(Math.max(0, Math.round((va + (vb - va) * p) * 100) / 100));
    }
    return out.join(' ');
  }

  interpolateGradientStops(s1, s2, p) {
    const list1 = Array.isArray(s1) && s1.length ? s1 : [{ offset: 0, color: '#38bdf8', opacity: 1 }, { offset: 100, color: '#f59e0b', opacity: 1 }];
    const list2 = Array.isArray(s2) && s2.length ? s2 : list1;
    const count = Math.max(list1.length, list2.length);

    const resample = (stops, targetCount) => {
      if (stops.length === targetCount) return stops;
      const sorted = [...stops].sort((a, b) => a.offset - b.offset);
      const res = [];
      for (let i = 0; i < targetCount; i++) {
        const t = targetCount === 1 ? 0 : i / (targetCount - 1);
        const pos = t * (sorted.length - 1);
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const left = sorted[idx];
        const right = sorted[Math.min(sorted.length - 1, idx + 1)];
        res.push({
          offset: left.offset + (right.offset - left.offset) * frac,
          color: this.interpolateColor(left.color, right.color, frac),
          opacity: (left.opacity ?? 1) + ((right.opacity ?? 1) - (left.opacity ?? 1)) * frac,
        });
      }
      return res;
    };

    const a = resample(list1, count);
    const b = resample(list2, count);
    return a.map((sa, idx) => {
      const sb = b[idx];
      return {
        offset: Math.round((sa.offset + (sb.offset - sa.offset) * p) * 100) / 100,
        color: this.interpolateColor(sa.color, sb.color, p),
        opacity: Math.round(((sa.opacity ?? 1) + ((sb.opacity ?? 1) - (sa.opacity ?? 1)) * p) * 1000) / 1000,
      };
    });
  }

  interpolateNumberList(s1, s2, p) {
    const parse = (s) => (String(s || '').match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []).map(Number);
    const a = parse(s1);
    const b = parse(s2);
    if (a.length === 0 && b.length === 0) return '';
    const len = Math.max(a.length, b.length);
    const out = [];
    for (let i = 0; i < len; i++) {
      const va = a[i] ?? (a[a.length - 1] ?? 0);
      const vb = b[i] ?? (b[b.length - 1] ?? 0);
      out.push(Math.round((va + (vb - va) * p) * 100) / 100);
    }
    return out.join(' ');
  }

  interpolatePoints(pts1, pts2, p) {
    const parse = (str) => {
      const nums = (str.match(/-?[\d.]+(?:e[-+]?\d+)?/gi) || []).map(Number);
      const pairs = [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        pairs.push([nums[i], nums[i + 1]]);
      }
      return pairs;
    };
    const p1 = parse(pts1);
    const p2 = parse(pts2);
    if (p1.length === 0) return pts2;
    if (p2.length === 0) return pts1;

    const resample = (pts, count) => {
      if (pts.length === count) return pts;
      const out = [];
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const pos = t * pts.length;
        const idx = Math.floor(pos) % pts.length;
        const next = (idx + 1) % pts.length;
        const frac = pos - Math.floor(pos);
        out.push([
          pts[idx][0] + (pts[next][0] - pts[idx][0]) * frac,
          pts[idx][1] + (pts[next][1] - pts[idx][1]) * frac,
        ]);
      }
      return out;
    };

    const maxLen = Math.max(p1.length, p2.length);
    const a = resample(p1, maxLen);
    const b = resample(p2, maxLen);
    return a.map((pt, i) => {
      const x = Math.round((pt[0] + (b[i][0] - pt[0]) * p) * 100) / 100;
      const y = Math.round((pt[1] + (b[i][1] - pt[1]) * p) * 100) / 100;
      return `${x},${y}`;
    }).join(' ');
  }

  /**
   * Parse an SVG path string into absolute cubic Bézier segments:
   * { start: [x,y], cubics: [{ c1:[x,y], c2:[x,y], end:[x,y] }], closed: boolean }
   */
  parsePathToCubics(d) {
    if (!d) return { start: [0, 0], cubics: [], closed: false };
    const cached = this._pathNormCache.get(d);
    if (cached) return cached;

    const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
    let i = 0;
    let cmd = '';
    let x = 0, y = 0;
    let sx = 0, sy = 0;
    let lastCx = 0, lastCy = 0;
    let lastCmd = '';
    let closed = false;
    let start = [0, 0];
    const cubics = [];

    const num = () => Number(tokens[i++]);
    const isNum = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]);

    const addLineAsCubic = (x0, y0, x1, y1) => {
      cubics.push({
        c1: [x0 + (x1 - x0) / 3, y0 + (y1 - y0) / 3],
        c2: [x0 + (2 * (x1 - x0)) / 3, y0 + (2 * (y1 - y0)) / 3],
        end: [x1, y1],
      });
    };

    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i])) {
        cmd = tokens[i++];
      }
      if (cmd === 'Z' || cmd === 'z') {
        if (x !== sx || y !== sy) addLineAsCubic(x, y, sx, sy);
        x = sx;
        y = sy;
        closed = true;
        lastCmd = cmd;
        continue;
      }

      if (!isNum()) continue;

      switch (cmd) {
        case 'M':
        case 'm': {
          const nx = num() + (cmd === 'm' ? x : 0);
          const ny = num() + (cmd === 'm' ? y : 0);
          if (cubics.length === 0) start = [nx, ny];
          else addLineAsCubic(x, y, nx, ny);
          x = nx; y = ny; sx = nx; sy = ny;
          cmd = cmd === 'm' ? 'l' : 'L';
          break;
        }
        case 'L':
        case 'l': {
          const nx = num() + (cmd === 'l' ? x : 0);
          const ny = num() + (cmd === 'l' ? y : 0);
          addLineAsCubic(x, y, nx, ny);
          x = nx; y = ny;
          break;
        }
        case 'H':
        case 'h': {
          const nx = num() + (cmd === 'h' ? x : 0);
          addLineAsCubic(x, y, nx, y);
          x = nx;
          break;
        }
        case 'V':
        case 'v': {
          const ny = num() + (cmd === 'v' ? y : 0);
          addLineAsCubic(x, y, x, ny);
          y = ny;
          break;
        }
        case 'C':
        case 'c': {
          const rel = cmd === 'c';
          const c1x = num() + (rel ? x : 0);
          const c1y = num() + (rel ? y : 0);
          const c2x = num() + (rel ? x : 0);
          const c2y = num() + (rel ? y : 0);
          const nx = num() + (rel ? x : 0);
          const ny = num() + (rel ? y : 0);
          cubics.push({ c1: [c1x, c1y], c2: [c2x, c2y], end: [nx, ny] });
          lastCx = c2x; lastCy = c2y;
          x = nx; y = ny;
          break;
        }
        case 'S':
        case 's': {
          const rel = cmd === 's';
          const c1x = /[CcSs]/.test(lastCmd) ? 2 * x - lastCx : x;
          const c1y = /[CcSs]/.test(lastCmd) ? 2 * y - lastCy : y;
          const c2x = num() + (rel ? x : 0);
          const c2y = num() + (rel ? y : 0);
          const nx = num() + (rel ? x : 0);
          const ny = num() + (rel ? y : 0);
          cubics.push({ c1: [c1x, c1y], c2: [c2x, c2y], end: [nx, ny] });
          lastCx = c2x; lastCy = c2y;
          x = nx; y = ny;
          break;
        }
        case 'Q':
        case 'q': {
          const rel = cmd === 'q';
          const qx = num() + (rel ? x : 0);
          const qy = num() + (rel ? y : 0);
          const nx = num() + (rel ? x : 0);
          const ny = num() + (rel ? y : 0);
          cubics.push({
            c1: [x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y)],
            c2: [nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny)],
            end: [nx, ny],
          });
          lastCx = qx; lastCy = qy;
          x = nx; y = ny;
          break;
        }
        case 'T':
        case 't': {
          const rel = cmd === 't';
          const qx = /[QqTt]/.test(lastCmd) ? 2 * x - lastCx : x;
          const qy = /[QqTt]/.test(lastCmd) ? 2 * y - lastCy : y;
          const nx = num() + (rel ? x : 0);
          const ny = num() + (rel ? y : 0);
          cubics.push({
            c1: [x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y)],
            c2: [nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny)],
            end: [nx, ny],
          });
          lastCx = qx; lastCy = qy;
          x = nx; y = ny;
          break;
        }
        case 'A':
        case 'a': {
          const rel = cmd === 'a';
          const rx = num();
          const ry = num();
          const rot = num();
          const largeArc = num();
          const sweep = num();
          const nx = num() + (rel ? x : 0);
          const ny = num() + (rel ? y : 0);
          const segs = this._arcToCubics(x, y, rx, ry, rot, largeArc, sweep, nx, ny);
          cubics.push(...segs);
          x = nx; y = ny;
          break;
        }
        default:
          i++;
      }
      lastCmd = cmd;
    }

    const parsed = { start, cubics, closed };
    if (this._pathNormCache.size > 400) this._pathNormCache.clear();
    this._pathNormCache.set(d, parsed);
    return parsed;
  }

  _arcToCubics(x1, y1, rx, ry, phi, fA, fS, x2, y2) {
    if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) {
      return [{
        c1: [x1 + (x2 - x1) / 3, y1 + (y2 - y1) / 3],
        c2: [x1 + (2 * (x2 - x1)) / 3, y1 + (2 * (y2 - y1)) / 3],
        end: [x2, y2],
      }];
    }
    const rad = (phi * Math.PI) / 180;
    const cosPhi = Math.cos(rad);
    const sinPhi = Math.sin(rad);
    const dx2 = (x1 - x2) / 2;
    const dy2 = (y1 - y2) / 2;
    const x1p = cosPhi * dx2 + sinPhi * dy2;
    const y1p = -sinPhi * dx2 + cosPhi * dy2;

    let rxA = Math.abs(rx);
    let ryA = Math.abs(ry);
    const lambda = (x1p * x1p) / (rxA * rxA) + (y1p * y1p) / (ryA * ryA);
    if (lambda > 1) {
      const s = Math.sqrt(lambda);
      rxA *= s;
      ryA *= s;
    }

    const rxSq = rxA * rxA;
    const rySq = ryA * ryA;
    const x1pSq = x1p * x1p;
    const y1pSq = y1p * y1p;
    const num = Math.max(0, rxSq * rySq - rxSq * y1pSq - rySq * x1pSq);
    const den = rxSq * y1pSq + rySq * x1pSq;
    const factor = den === 0 ? 0 : Math.sqrt(num / den) * (fA === fS ? -1 : 1);
    const cxp = factor * ((rxA * y1p) / ryA);
    const cyp = factor * (-(ryA * x1p) / rxA);

    const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
    const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

    const vecAngle = (ux, uy, vx, vy) => {
      const dot = ux * vx + uy * vy;
      const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      const ang = Math.acos(Math.max(-1, Math.min(1, dot / (len || 1))));
      return ux * vy - uy * vx < 0 ? -ang : ang;
    };

    const theta1 = vecAngle(1, 0, (x1p - cxp) / rxA, (y1p - cyp) / ryA);
    let dTheta = vecAngle((x1p - cxp) / rxA, (y1p - cyp) / ryA, (-x1p - cxp) / rxA, (-y1p - cyp) / ryA);
    if (!fS && dTheta > 0) dTheta -= 2 * Math.PI;
    if (fS && dTheta < 0) dTheta += 2 * Math.PI;

    const segments = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
    const delta = dTheta / segments;
    const alpha = (4 / 3) * Math.tan(delta / 4);
    const out = [];

    for (let s = 0; s < segments; s++) {
      const t1 = theta1 + s * delta;
      const t2 = t1 + delta;
      const cos1 = Math.cos(t1), sin1 = Math.sin(t1);
      const cos2 = Math.cos(t2), sin2 = Math.sin(t2);

      const p1x = cos1 - alpha * sin1;
      const p1y = sin1 + alpha * cos1;
      const p2x = cos2 + alpha * sin2;
      const p2y = sin2 - alpha * cos2;

      const mapPt = (px, py) => [
        cosPhi * (rxA * px) - sinPhi * (ryA * py) + cx,
        sinPhi * (rxA * px) + cosPhi * (ryA * py) + cy,
      ];

      out.push({
        c1: mapPt(p1x, p1y),
        c2: mapPt(p2x, p2y),
        end: mapPt(cos2, sin2),
      });
    }
    return out;
  }

  /**
   * Subdivide cubic Bézier sequence so both paths share the same segment count for morphing.
   */
  normalizeCubicCount(parsed, targetCount) {
    const segs = parsed.cubics.map((c) => ({
      c1: [...c.c1],
      c2: [...c.c2],
      end: [...c.end],
    }));
    if (segs.length === 0) {
      for (let i = 0; i < targetCount; i++) {
        segs.push({ c1: [...parsed.start], c2: [...parsed.start], end: [...parsed.start] });
      }
      return { start: [...parsed.start], cubics: segs, closed: parsed.closed };
    }

    while (segs.length < targetCount) {
      // Split longest segment in half via de Casteljau
      let maxIdx = 0;
      let maxLen = -1;
      let prev = parsed.start;
      for (let i = 0; i < segs.length; i++) {
        const len = Math.hypot(segs[i].end[0] - prev[0], segs[i].end[1] - prev[1]);
        if (len > maxLen) {
          maxLen = len;
          maxIdx = i;
        }
        prev = segs[i].end;
      }
      const p0 = maxIdx === 0 ? parsed.start : segs[maxIdx - 1].end;
      const { c1, c2, end } = segs[maxIdx];
      const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const p01 = mid(p0, c1);
      const p12 = mid(c1, c2);
      const p23 = mid(c2, end);
      const p012 = mid(p01, p12);
      const p123 = mid(p12, p23);
      const p0123 = mid(p012, p123);
      segs.splice(
        maxIdx,
        1,
        { c1: p01, c2: p012, end: p0123 },
        { c1: p123, c2: p23, end }
      );
    }
    return { start: [...parsed.start], cubics: segs, closed: parsed.closed };
  }

  interpolatePath(d1, d2, p) {
    if (!d1) return d2;
    if (!d2) return d1;
    const p1 = this.parsePathToCubics(d1);
    const p2 = this.parsePathToCubics(d2);
    const targetCount = Math.max(p1.cubics.length, p2.cubics.length, 1);
    const n1 = this.normalizeCubicCount(p1, targetCount);
    const n2 = this.normalizeCubicCount(p2, targetCount);

    const lerpPt = (a, b) => [
      Math.round((a[0] + (b[0] - a[0]) * p) * 100) / 100,
      Math.round((a[1] + (b[1] - a[1]) * p) * 100) / 100,
    ];

    const start = lerpPt(n1.start, n2.start);
    let out = `M ${start[0]} ${start[1]}`;
    for (let i = 0; i < targetCount; i++) {
      const a = n1.cubics[i];
      const b = n2.cubics[i];
      const c1 = lerpPt(a.c1, b.c1);
      const c2 = lerpPt(a.c2, b.c2);
      const end = lerpPt(a.end, b.end);
      out += ` C ${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${end[0]} ${end[1]}`;
    }
    if (n1.closed || n2.closed) out += ' Z';
    return out;
  }
}
