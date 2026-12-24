/**
 * ColorTools — Pure Vanilla JS Color Science, Complementary Color Wheel & Composition Eyedropper
 * - HSV <-> RGB <-> HEX conversions
 * - Symmetric Complementary Color Wheel widget (Primary + 180° Opposite handle)
 * - Hybrid Pixel-Accurate Composition Eyedropper with Floating Touch Magnifier Loupe
 */

export function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
}

export function rgbToHex(r, g, b) {
  return `#${[clampByte(r), clampByte(g), clampByte(b)]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function parseColorToRgb(colorStr) {
  const fallback = { hex: '#38bdf8', r: 56, g: 189, b: 248 };
  if (!colorStr || typeof colorStr !== 'string') return fallback;
  const raw = colorStr.trim();
  const hex6 = raw.match(/^#([0-9a-f]{6})$/i);
  if (hex6) {
    const n = parseInt(hex6[1], 16);
    return { hex: `#${hex6[1].toLowerCase()}`, r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const hex3 = raw.match(/^#([0-9a-f]{3})$/i);
  if (hex3) {
    const exp = hex3[1]
      .split('')
      .map((c) => c + c)
      .join('')
      .toLowerCase();
    const n = parseInt(exp, 16);
    return { hex: `#${exp}`, r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const rgb = raw.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (rgb) {
    const r = clampByte(rgb[1]);
    const g = clampByte(rgb[2]);
    const b = clampByte(rgb[3]);
    return { hex: rgbToHex(r, g, b), r, g, b };
  }
  return fallback;
}

/**
 * Parse user-typed or pasted color string (#RRGGBB, RRGGBB, #RGB, RGB, rgb(), rgba(), or 'none').
 */
export function normalizePastedColor(inputStr, allowNone = false) {
  if (typeof inputStr !== 'string') return { valid: false };
  const raw = inputStr.trim();
  if (!raw) return { valid: false };
  if (allowNone && raw.toLowerCase() === 'none') {
    return { valid: true, value: 'none', hex: '#000000', r: 0, g: 0, b: 0 };
  }
  const hex6 = raw.match(/^#?([0-9a-f]{6})$/i);
  if (hex6) {
    const hex = `#${hex6[1].toLowerCase()}`;
    const n = parseInt(hex6[1], 16);
    return { valid: true, value: hex, hex, r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const hex3 = raw.match(/^#?([0-9a-f]{3})$/i);
  if (hex3) {
    const exp = hex3[1].split('').map((c) => c + c).join('').toLowerCase();
    const hex = `#${exp}`;
    const n = parseInt(exp, 16);
    return { valid: true, value: hex, hex, r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const rgba = raw.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (rgba) {
    const r = clampByte(rgba[1]);
    const g = clampByte(rgba[2]);
    const b = clampByte(rgba[3]);
    const hex = rgbToHex(r, g, b);
    const hasAlpha = rgba[4] !== undefined;
    const value = hasAlpha ? `rgba(${r}, ${g}, ${b}, ${rgba[4]})` : hex;
    return { valid: true, value, hex, r, g, b };
  }
  return { valid: false };
}

export function rgbToHsv(r, g, b) {
  const rn = clampByte(r) / 255;
  const gn = clampByte(g) / 255;
  const bn = clampByte(b) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d > 1e-6) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

export function hsvToRgb(h, s, v) {
  const hn = ((Number(h) % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, Number(s))) / 100;
  const vn = Math.max(0, Math.min(100, Number(v))) / 100;

  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;

  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hn < 60) { rp = c; gp = x; bp = 0; }
  else if (hn < 120) { rp = x; gp = c; bp = 0; }
  else if (hn < 180) { rp = 0; gp = c; bp = x; }
  else if (hn < 240) { rp = 0; gp = x; bp = c; }
  else if (hn < 300) { rp = x; gp = 0; bp = c; }
  else { rp = c; gp = 0; bp = x; }

  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

export function hsvToHex(h, s, v) {
  const { r, g, b } = hsvToRgb(h, s, v);
  return rgbToHex(r, g, b);
}

export function getComplementaryColor(h, s, v) {
  const oppHue = (((Number(h) || 0) + 180) % 360 + 360) % 360;
  const rgb = hsvToRgb(oppHue, s, v);
  return {
    h: oppHue,
    s,
    v,
    ...rgb,
    hex: rgbToHex(rgb.r, rgb.g, rgb.b),
  };
}

/**
 * Draw HSV wheel spectrum on a Canvas2D for a given Value (brightness 0..100).
 */
export function paintColorWheelCanvas(canvas, sizePx, valuePct = 100) {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const px = Math.max(80, Math.round(sizePx * dpr));
  if (canvas.width !== px || canvas.height !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.createImageData !== 'function') return;

  const img = ctx.createImageData(px, px);
  const data = img.data;
  const half = px / 2;
  const radius = half - 2 * dpr;
  const vn = Math.max(0, Math.min(100, valuePct)) / 100;

  for (let y = 0; y < px; y++) {
    const dy = y - half;
    for (let x = 0; x < px; x++) {
      const dx = x - half;
      const dist = Math.hypot(dx, dy);
      const idx = (y * px + x) * 4;
      if (dist > radius + 1.2 * dpr) {
        data[idx + 3] = 0;
        continue;
      }

      const sat = Math.min(1, dist / Math.max(1, radius));
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg += 360;

      const c = vn * sat;
      const xVal = c * (1 - Math.abs(((deg / 60) % 2) - 1));
      const m = vn - c;
      let rp = 0;
      let gp = 0;
      let bp = 0;
      if (deg < 60) { rp = c; gp = xVal; }
      else if (deg < 120) { rp = xVal; gp = c; }
      else if (deg < 180) { gp = c; bp = xVal; }
      else if (deg < 240) { gp = xVal; bp = c; }
      else if (deg < 300) { rp = xVal; bp = c; }
      else { rp = c; bp = xVal; }

      const edgeAlpha = dist > radius - 1.2 * dpr ? Math.max(0, Math.min(1, (radius + 1.2 * dpr - dist) / (1.8 * dpr))) : 1;
      data[idx] = Math.round((rp + m) * 255);
      data[idx + 1] = Math.round((gp + m) * 255);
      data[idx + 2] = Math.round((bp + m) * 255);
      data[idx + 3] = Math.round(edgeAlpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Compute SVG overlay coordinates for Primary and 180° Symmetric Opposite handles.
 */
export function computeSymmetricHandlePositions(h, s, center, radius) {
  const radP = ((Number(h) || 0) * Math.PI) / 180;
  const dist = (Math.max(0, Math.min(100, Number(s) || 0)) / 100) * radius;
  const px = center + Math.cos(radP) * dist;
  const py = center + Math.sin(radP) * dist;

  const oppH = (((Number(h) || 0) + 180) % 360 + 360) % 360;
  const radO = (oppH * Math.PI) / 180;
  const ox = center + Math.cos(radO) * dist;
  const oy = center + Math.sin(radO) * dist;

  return {
    primary: { x: px, y: py, h: ((Number(h) % 360) + 360) % 360, s },
    opposite: { x: ox, y: oy, h: oppH, s },
  };
}

/**
 * CompositionSampler — Captures current rendered SVG frame into an offscreen pixel buffer
 * for fast, exact Eyedropper sampling (gradients, opacity, shadows, rich text, background).
 */
export class CompositionSampler {
  constructor(projectManager, svgRenderer, viewport) {
    this.pm = projectManager;
    this.renderer = svgRenderer;
    this.viewport = viewport;

    this._canvas = null;
    this._ctx = null;
    this._imageData = null;
    this._width = 0;
    this._height = 0;
    this._captureToken = 0;
    this._ready = false;
  }

  invalidate() {
    this._ready = false;
    this._imageData = null;
  }

  async prepareSnapshot() {
    const token = ++this._captureToken;
    const cfg = this.pm.config;
    const maxSide = 720;
    const scale = Math.min(1, maxSide / Math.max(cfg.width, cfg.height));
    const w = Math.max(64, Math.round(cfg.width * scale));
    const h = Math.max(64, Math.round(cfg.height * scale));

    if (typeof document === 'undefined' || typeof Image === 'undefined' || typeof Blob === 'undefined') {
      return false;
    }

    try {
      const svgText = this.renderer.buildStandaloneSVG(this.pm.currentFrame, {
        width: w,
        height: h,
        includeBackground: true,
      });
      const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      try {
        const img = await new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => reject(new Error('Snapshot load error'));
          im.src = url;
        });
        if (token !== this._captureToken) return false;

        if (!this._canvas) {
          this._canvas = document.createElement('canvas');
        }
        this._canvas.width = w;
        this._canvas.height = h;
        this._ctx = this._canvas.getContext('2d', { willReadFrequently: true });
        if (!this._ctx) return false;

        this._ctx.clearRect(0, 0, w, h);
        this._ctx.drawImage(img, 0, 0, w, h);
        this._imageData = this._ctx.getImageData(0, 0, w, h);
        this._width = w;
        this._height = h;
        this._ready = true;
        return true;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      this._ready = false;
      return false;
    }
  }

  /**
   * Sample color at screen (clientX, clientY).
   * Uses pixel buffer if prepared & inside artboard; falls back to vector/background evaluation.
   */
  sampleAtClient(clientX, clientY) {
    const svgPt = this.viewport.screenToSvg(clientX, clientY);
    const cfg = this.pm.config;

    if (
      this._ready &&
      this._imageData &&
      svgPt.x >= 0 &&
      svgPt.y >= 0 &&
      svgPt.x < cfg.width &&
      svgPt.y < cfg.height
    ) {
      const px = Math.max(0, Math.min(this._width - 1, Math.round((svgPt.x / cfg.width) * (this._width - 1))));
      const py = Math.max(0, Math.min(this._height - 1, Math.round((svgPt.y / cfg.height) * (this._height - 1))));
      const idx = (py * this._width + px) * 4;
      const d = this._imageData.data;
      const r = d[idx];
      const g = d[idx + 1];
      const b = d[idx + 2];
      const a = d[idx + 3];
      if (a > 0) {
        return {
          hex: rgbToHex(r, g, b),
          r,
          g,
          b,
          source: 'pixel',
          px,
          py,
          svgPt,
        };
      }
    }

    // Fallback: hit-test vector layers at point -> sample fill/stroke or background
    const hits = this.viewport.hitTestOverlappingAt(clientX, clientY);
    for (const layer of hits) {
      if (layer.type === 'group') continue;
      const ev = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);
      if (ev.fillMode === 'gradient' && Array.isArray(ev.gradientStops) && ev.gradientStops.length) {
        const parsed = parseColorToRgb(ev.gradientStops[0].color);
        return { ...parsed, source: 'layer-gradient', layerName: layer.name, svgPt };
      }
      if (ev.fillMode !== 'none' && ev.fill && ev.fill !== 'none') {
        const parsed = parseColorToRgb(ev.fill);
        return { ...parsed, source: 'layer-fill', layerName: layer.name, svgPt };
      }
      if (ev.stroke && ev.stroke !== 'none' && (ev.strokeWidth || 0) > 0) {
        const parsed = parseColorToRgb(ev.stroke);
        return { ...parsed, source: 'layer-stroke', layerName: layer.name, svgPt };
      }
    }

    const bg = this.pm.backgroundManager.state;
    const bgColor = bg.mode === 'gradient'
      ? (bg.gradientStops?.[0]?.color || '#0b0e14')
      : (bg.color || '#0b0e14');
    const parsedBg = parseColorToRgb(bgColor);
    return { ...parsedBg, source: 'background', svgPt };
  }

  /**
   * Paint a 9x9 pixel zoom grid onto a loupe canvas centered around (px, py).
   */
  drawLoupeGrid(loupeCanvas, sample) {
    if (!loupeCanvas || typeof loupeCanvas.getContext !== 'function') return;
    const ctx = loupeCanvas.getContext('2d');
    if (!ctx) return;
    const w = loupeCanvas.width || 72;
    const h = loupeCanvas.height || 72;
    ctx.clearRect(0, 0, w, h);

    const grid = 9;
    const cell = w / grid;
    const half = Math.floor(grid / 2);

    const isDark = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark';
    const emptyFill = isDark ? '#0f131a' : '#f2f4f7';
    const gridStroke = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)';

    if (this._ready && this._imageData && typeof sample?.px === 'number' && typeof sample?.py === 'number') {
      const data = this._imageData.data;
      for (let gy = 0; gy < grid; gy++) {
        for (let gx = 0; gx < grid; gx++) {
          const sx = sample.px + (gx - half);
          const sy = sample.py + (gy - half);
          let fill = emptyFill;
          if (sx >= 0 && sy >= 0 && sx < this._width && sy < this._height) {
            const idx = (sy * this._width + sx) * 4;
            fill = rgbToHex(data[idx], data[idx + 1], data[idx + 2]);
          }
          ctx.fillStyle = fill;
          ctx.fillRect(gx * cell, gy * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    } else {
      ctx.fillStyle = sample?.hex || '#0284c7';
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle grid lines
    ctx.strokeStyle = gridStroke;
    ctx.lineWidth = 0.75;
    for (let i = 1; i < grid; i++) {
      const pos = Math.round(i * cell) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(w, pos);
      ctx.stroke();
    }

    // Center target box
    const cPos = half * cell;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(cPos + 0.5, cPos + 0.5, cell - 1, cell - 1);
    ctx.strokeStyle = '#090b10';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(cPos - 0.5, cPos - 0.5, cell + 1, cell + 1);
  }
}
