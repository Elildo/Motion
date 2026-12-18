/**
 * RichTextEngine
 * Pure Vanilla JS module providing:
 * 1. Rich Text (<text> + <tspan>) run model, normalization, splitting, merging, and restoration
 * 2. Font availability detection (native FontFaceSet + Canvas metric probing), manual substitution,
 *    local FontFace file upload, and Local Font Access API integration
 * 3. Span-level & character-level typographic keyframe evaluation
 * 4. Pure-JS Vector Text-to-Path converter (Supersampled Glyph Extraction + Sub-pixel Marching Squares +
 *    Corner-Preserving Cubic Bézier fitting) producing genuine SVG <path> layers (never rasterized)
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export const BUILTIN_FONT_FAMILIES = [
  'system-ui, -apple-system, sans-serif',
  'Arial, Helvetica, sans-serif',
  '"Arial Black", Impact, sans-serif',
  'Verdana, Geneva, sans-serif',
  'Tahoma, Geneva, sans-serif',
  '"Trebuchet MS", sans-serif',
  'Georgia, serif',
  '"Times New Roman", Times, serif',
  '"Palatino Linotype", "Book Antiqua", Palatino, serif',
  '"Courier New", Courier, monospace',
  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  '"Plus Jakarta Sans", sans-serif',
  'Roboto, sans-serif',
  'Montserrat, sans-serif',
  'Playfair Display, serif',
  'Oswald, sans-serif',
  'Lora, serif',
  'Impact, Charcoal, sans-serif',
  '"Comic Sans MS", cursive, sans-serif',
];

export const TEXT_REVEAL_MODES = [
  { id: 'none', label: 'Normal (Rich Text)', group: 'base' },
  { id: 'typing', label: 'Máquina de Escrever', group: 'entrada' },
  { id: 'chars-fade', label: 'Aparecer Suave', group: 'entrada' },
  { id: 'chars-slide', label: 'Deslizar Direcional', group: 'entrada' },
  { id: 'pop-bounce', label: 'Pop Elástico (Zoom)', group: 'entrada' },
  { id: 'blur-tracking', label: 'Foco & Tracking', group: 'entrada' },
  { id: 'glitch-decode', label: 'Decodificar / Glitch', group: 'entrada' },
  { id: 'words-reveal', label: 'Revelar por Palavras', group: 'entrada' },
  { id: 'spans-reveal', label: 'Revelar por Trechos', group: 'entrada' },
  { id: 'karaoke-fill', label: 'Destaque Karaoke', group: 'ritmo' },
  { id: 'char-wave', label: 'Onda Contínua', group: 'ritmo' },
];

export const TEXT_ANIM_UNITS = ['auto', 'char', 'word', 'span'];
export const TEXT_ANIM_DIRECTIONS = ['up', 'down', 'left', 'right', 'alternate'];
export const TEXT_ANIM_EASINGS = ['ease-out', 'linear', 'back-out', 'bounce'];
export const TEXT_CURSOR_STYLES = ['bar', 'block', 'underscore', 'none'];

export function evaluateTextUnitEasing(t, mode = 'ease-out') {
  const x = Math.max(0, Math.min(1, Number(t) || 0));
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (mode === 'linear') return x;
  if (mode === 'back-out') {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }
  if (mode === 'bounce') {
    const n1 = 7.5625;
    const d1 = 2.75;
    let u = x;
    if (u < 1 / d1) return n1 * u * u;
    if (u < 2 / d1) return n1 * (u -= 1.5 / d1) * u + 0.75;
    if (u < 2.5 / d1) return n1 * (u -= 2.25 / d1) * u + 0.9375;
    return n1 * (u -= 2.625 / d1) * u + 0.984375;
  }
  // Default cubic ease-out
  return 1 - Math.pow(1 - x, 3);
}

const GLITCH_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@$%&*+=-/[]';

export function scrambleTextDeterministic(text, tokenIndex, frame, unitProgress) {
  const str = String(text || '');
  if (!str || unitProgress >= 0.92) return str;
  if (unitProgress <= 0.001) return str.replace(/\S/g, ' ');
  const step = Math.floor(Math.max(0, Number(frame) || 0) / 2);
  let out = '';
  for (let k = 0; k < str.length; k++) {
    const ch = str[k];
    if (/\s/.test(ch)) {
      out += ch;
      continue;
    }
    const charThresh = 0.55 + ((k * 7 + tokenIndex * 13) % 35) / 100;
    if (unitProgress >= charThresh) {
      out += ch;
    } else {
      const seed = Math.abs((tokenIndex + 1) * 73856093 ^ (k + 1) * 19349663 ^ (step + 1) * 83492791);
      out += GLITCH_GLYPHS[seed % GLITCH_GLYPHS.length];
    }
  }
  return out;
}


export const SPAN_PROP_DEFS = {
  text: { label: 'Texto', type: 'discrete' },
  fontFamily: { label: 'Fonte', type: 'discrete' },
  fontSize: { label: 'Tamanho', type: 'number', min: 4, max: 800, step: 1, unit: 'px' },
  fontWeight: { label: 'Peso', type: 'number', min: 100, max: 900, step: 100, unit: '' },
  fontStyle: { label: 'Estilo', type: 'discrete' },
  textDecoration: { label: 'Decoração', type: 'discrete' },
  textTransform: { label: 'Caixa', type: 'discrete' },
  fillMode: { label: 'Modo Preenchimento', type: 'discrete' },
  fill: { label: 'Cor', type: 'color' },
  fillOpacity: { label: 'Opacidade Fill', type: 'number', min: 0, max: 1, step: 0.01, unit: '' },
  gradientType: { label: 'Tipo Gradiente', type: 'discrete' },
  gradientAngle: { label: 'Ângulo Gradiente', type: 'number', min: -3600, max: 3600, step: 1, unit: '°' },
  gradientStops: { label: 'Paradas Gradiente', type: 'gradient' },
  stroke: { label: 'Contorno', type: 'color' },
  strokeWidth: { label: 'Espessura Borda', type: 'number', min: 0, max: 200, step: 0.5, unit: 'px' },
  strokeOpacity: { label: 'Opacidade Borda', type: 'number', min: 0, max: 1, step: 0.01, unit: '' },
  opacity: { label: 'Opacidade', type: 'number', min: 0, max: 1, step: 0.01, unit: '' },
  letterSpacing: { label: 'Espaço Letras', type: 'number', min: -40, max: 200, step: 0.5, unit: 'px' },
  wordSpacing: { label: 'Espaço Palavras', type: 'number', min: -40, max: 200, step: 0.5, unit: 'px' },
  baselineShift: { label: 'Desloc. Linha Base', type: 'discrete' },
  x: { label: 'Posição X', type: 'number-list' },
  y: { label: 'Posição Y', type: 'number-list' },
  dx: { label: 'Desloc. dX', type: 'number-list' },
  dy: { label: 'Desloc. dY', type: 'number-list' },
  rotate: { label: 'Rotação Chars', type: 'number-list' },
  dropShadowX: { label: 'Sombra X', type: 'number', min: -200, max: 200, step: 1, unit: 'px' },
  dropShadowY: { label: 'Sombra Y', type: 'number', min: -200, max: 200, step: 1, unit: 'px' },
  dropShadowBlur: { label: 'Sombra Blur', type: 'number', min: 0, max: 100, step: 0.5, unit: 'px' },
  dropShadowColor: { label: 'Cor Sombra', type: 'color' },
};

export function makeSpanPropId(runId, field) {
  return `span:${runId}:${field}`;
}

export function parseSpanPropId(propId) {
  if (typeof propId !== 'string' || !propId.startsWith('span:')) return null;
  const first = propId.indexOf(':');
  const second = propId.indexOf(':', first + 1);
  if (second <= first) return null;
  return {
    runId: propId.slice(first + 1, second),
    field: propId.slice(second + 1),
  };
}

export function createRichRun(text = '', overrides = {}) {
  const id = overrides.id || `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    xmlId: overrides.xmlId || '',
    tag: overrides.tag || 'tspan',
    text: String(text ?? ''),
    fontFamily: overrides.fontFamily ?? null,
    fontSize: overrides.fontSize ?? null,
    fontWeight: overrides.fontWeight ?? null,
    fontStyle: overrides.fontStyle ?? null,
    textDecoration: overrides.textDecoration ?? null,
    textTransform: overrides.textTransform ?? null,
    fillMode: overrides.fillMode ?? null, // null = inherit | 'none' | 'solid' | 'gradient'
    fill: overrides.fill ?? null,
    fillOpacity: overrides.fillOpacity ?? null,
    gradientType: overrides.gradientType ?? null,
    gradientAngle: overrides.gradientAngle ?? null,
    gradientCx: overrides.gradientCx ?? null,
    gradientCy: overrides.gradientCy ?? null,
    gradientR: overrides.gradientR ?? null,
    gradientFx: overrides.gradientFx ?? null,
    gradientFy: overrides.gradientFy ?? null,
    gradientStops: overrides.gradientStops ?? null,
    stroke: overrides.stroke ?? null,
    strokeWidth: overrides.strokeWidth ?? null,
    strokeOpacity: overrides.strokeOpacity ?? null,
    opacity: overrides.opacity ?? null,
    letterSpacing: overrides.letterSpacing ?? null,
    wordSpacing: overrides.wordSpacing ?? null,
    baselineShift: overrides.baselineShift ?? null,
    x: overrides.x ?? '',
    y: overrides.y ?? '',
    dx: overrides.dx ?? '',
    dy: overrides.dy ?? '',
    rotate: overrides.rotate ?? '',
    dropShadowX: overrides.dropShadowX ?? null,
    dropShadowY: overrides.dropShadowY ?? null,
    dropShadowBlur: overrides.dropShadowBlur ?? null,
    dropShadowColor: overrides.dropShadowColor ?? null,
    cssClass: overrides.cssClass || '',
    unsupportedAttrs: overrides.unsupportedAttrs ? { ...overrides.unsupportedAttrs } : {},
  };
}

export function ensureRichRuns(layer) {
  if (!layer || layer.type !== 'text') return [];
  if (!Array.isArray(layer.props.richRuns) || layer.props.richRuns.length === 0) {
    layer.props.richRuns = [createRichRun(layer.props.textContent ?? 'MOTION')];
  }
  return layer.props.richRuns;
}

export function syncTextContentFromRuns(layer) {
  if (!layer || layer.type !== 'text') return;
  const runs = ensureRichRuns(layer);
  layer.props.textContent = runs.map((r) => r.text || '').join('');
}

export function applyTextCaseTransform(str, mode) {
  const s = String(str ?? '');
  if (mode === 'uppercase') return s.toUpperCase();
  if (mode === 'lowercase') return s.toLowerCase();
  if (mode === 'capitalize') {
    return s.replace(/\b\p{L}/gu, (ch) => ch.toUpperCase());
  }
  return s;
}

export function splitRunSelection(runs, runIdx, selStart, selEnd, stylePatch = {}) {
  const target = runs[runIdx];
  if (!target) return { runs, focusIndex: 0 };
  const text = String(target.text || '');
  const a = Math.max(0, Math.min(text.length, Math.min(selStart, selEnd)));
  const b = Math.max(0, Math.min(text.length, Math.max(selStart, selEnd)));
  if (a === b || (a === 0 && b === text.length)) {
    Object.assign(target, stylePatch);
    return { runs, focusIndex: runIdx };
  }

  const cloneStyle = (src) => {
    const copy = JSON.parse(JSON.stringify(src));
    delete copy.id;
    delete copy.xmlId;
    return copy;
  };

  const parts = [];
  if (a > 0) {
    parts.push(createRichRun(text.slice(0, a), { ...cloneStyle(target), x: '', y: '', dx: '', dy: '', rotate: '' }));
  }
  const midIdx = parts.length;
  parts.push(createRichRun(text.slice(a, b), { ...cloneStyle(target), ...stylePatch, x: '', y: '', dx: '', dy: '', rotate: '' }));
  if (b < text.length) {
    parts.push(createRichRun(text.slice(b), { ...cloneStyle(target), x: '', y: '', dx: '', dy: '', rotate: '' }));
  }

  const nextRuns = [...runs.slice(0, runIdx), ...parts, ...runs.slice(runIdx + 1)];
  return { runs: nextRuns, focusIndex: runIdx + midIdx };
}

export function splitRunsByGranularity(runs, mode = 'words') {
  const out = [];
  for (const r of runs) {
    const txt = String(r.text || '');
    const tokens = mode === 'words' ? txt.match(/\S+\s*|\s+/g) || [txt] : Array.from(txt);
    const baseStyle = JSON.parse(JSON.stringify(r));
    delete baseStyle.id;
    delete baseStyle.xmlId;
    delete baseStyle.text;
    for (const tok of tokens) {
      if (!tok) continue;
      out.push(createRichRun(tok, { ...baseStyle, x: '', y: '', dx: '', dy: '', rotate: '' }));
    }
  }
  return out.length ? out : runs;
}

export function resetRunFormatting(run) {
  const keep = { id: run.id, xmlId: run.xmlId, tag: run.tag, text: run.text };
  return createRichRun(keep.text, keep);
}

/**
 * Evaluate a single rich run at `frame`, combining parent text properties,
 * static run overrides, and any span-scoped keyframes (`span:<runId>:<prop>`).
 */
export function evaluateRunAtFrame(layer, run, frame, keyframeEngine, parentEval, timing) {
  const getSpanVal = (field, base) => {
    const pid = makeSpanPropId(run.id, field);
    return keyframeEngine.evaluateProperty(layer.id, pid, frame, base, timing);
  };

  const text = getSpanVal('text', run.text);
  const fontFamily = getSpanVal('fontFamily', run.fontFamily ?? parentEval.fontFamily);
  const fontSize = getSpanVal('fontSize', run.fontSize ?? parentEval.fontSize);
  const fontWeight = getSpanVal('fontWeight', run.fontWeight ?? parentEval.fontWeight);
  const fontStyle = getSpanVal('fontStyle', run.fontStyle ?? parentEval.fontStyle ?? 'normal');
  const textDecoration = getSpanVal('textDecoration', run.textDecoration ?? parentEval.textDecoration ?? 'none');
  const textTransform = getSpanVal('textTransform', run.textTransform ?? parentEval.textTransform ?? 'none');

  const baseFillMode = run.fillMode ?? parentEval.fillMode ?? 'solid';
  const fillMode = getSpanVal('fillMode', baseFillMode);
  const fill = getSpanVal('fill', run.fill ?? parentEval.fill ?? '#f8fafc');
  const fillOpacity = getSpanVal('fillOpacity', run.fillOpacity ?? parentEval.fillOpacity ?? 1);

  const gradientType = getSpanVal('gradientType', run.gradientType ?? parentEval.gradientType ?? 'linear');
  const gradientAngle = getSpanVal('gradientAngle', run.gradientAngle ?? parentEval.gradientAngle ?? 45);
  const gradientStops = getSpanVal('gradientStops', run.gradientStops ?? parentEval.gradientStops);

  const stroke = getSpanVal('stroke', run.stroke ?? parentEval.stroke ?? 'none');
  const strokeWidth = getSpanVal('strokeWidth', run.strokeWidth ?? parentEval.strokeWidth ?? 0);
  const strokeOpacity = getSpanVal('strokeOpacity', run.strokeOpacity ?? parentEval.strokeOpacity ?? 1);
  const opacity = getSpanVal('opacity', run.opacity ?? 1);

  const letterSpacing = getSpanVal('letterSpacing', run.letterSpacing ?? parentEval.letterSpacing ?? 0);
  const wordSpacing = getSpanVal('wordSpacing', run.wordSpacing ?? parentEval.wordSpacing ?? 0);
  const baselineShift = getSpanVal('baselineShift', run.baselineShift ?? '');

  const x = getSpanVal('x', run.x ?? '');
  const y = getSpanVal('y', run.y ?? '');
  const dx = getSpanVal('dx', run.dx ?? '');
  const dy = getSpanVal('dy', run.dy ?? '');
  const rotate = getSpanVal('rotate', run.rotate ?? '');

  const dropShadowX = getSpanVal('dropShadowX', run.dropShadowX ?? 0);
  const dropShadowY = getSpanVal('dropShadowY', run.dropShadowY ?? 0);
  const dropShadowBlur = getSpanVal('dropShadowBlur', run.dropShadowBlur ?? 0);
  const dropShadowColor = getSpanVal('dropShadowColor', run.dropShadowColor ?? 'rgba(0,0,0,0.55)');

  return {
    id: run.id,
    xmlId: run.xmlId,
    tag: run.tag || 'tspan',
    text: applyTextCaseTransform(text, textTransform),
    rawText: String(text ?? ''),
    fontFamily,
    fontSize: Number(fontSize) || 48,
    fontWeight,
    fontStyle,
    textDecoration,
    textTransform,
    fillMode,
    fill,
    fillOpacity: Number(fillOpacity ?? 1),
    gradientType,
    gradientAngle,
    gradientCx: run.gradientCx ?? parentEval.gradientCx ?? 50,
    gradientCy: run.gradientCy ?? parentEval.gradientCy ?? 50,
    gradientR: run.gradientR ?? parentEval.gradientR ?? 55,
    gradientFx: run.gradientFx ?? parentEval.gradientFx ?? 50,
    gradientFy: run.gradientFy ?? parentEval.gradientFy ?? 50,
    gradientStops,
    stroke,
    strokeWidth: Number(strokeWidth ?? 0),
    strokeOpacity: Number(strokeOpacity ?? 1),
    opacity: Number(opacity ?? 1),
    letterSpacing: Number(letterSpacing ?? 0),
    wordSpacing: Number(wordSpacing ?? 0),
    baselineShift,
    x,
    y,
    dx,
    dy,
    rotate,
    dropShadowX: Number(dropShadowX ?? 0),
    dropShadowY: Number(dropShadowY ?? 0),
    dropShadowBlur: Number(dropShadowBlur ?? 0),
    dropShadowColor,
    unsupportedAttrs: run.unsupportedAttrs || {},
    hasExplicitGradient: run.fillMode === 'gradient' || keyframeEngine.getKeyframesForProperty(layer.id, makeSpanPropId(run.id, 'gradientStops')).length > 0 || keyframeEngine.getKeyframesForProperty(layer.id, makeSpanPropId(run.id, 'gradientAngle')).length > 0,
  };
}

// ==================== FONT COMPATIBILITY & LOCAL FONTS ====================

const GENERIC_FAMILIES = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'math',
  'emoji',
  'fangsong',
]);

export class FontCompatibilityManager {
  constructor() {
    this._availabilityCache = new Map();
    this.customFonts = []; // { family, dataUrl, source: 'file'|'local' }
    this.localFontFamilies = [];
  }

  extractPrimaryFamily(fontFamilyStr) {
    if (!fontFamilyStr) return '';
    const first = String(fontFamilyStr).split(',')[0].trim();
    return first.replace(/^["']|["']$/g, '').trim();
  }

  isGenericFamily(name) {
    return GENERIC_FAMILIES.has(String(name || '').trim().toLowerCase());
  }

  isFontAvailable(fontFamilyStr) {
    const primary = this.extractPrimaryFamily(fontFamilyStr);
    if (!primary || this.isGenericFamily(primary)) return true;

    const cacheKey = primary.toLowerCase();
    if (this._availabilityCache.has(cacheKey)) {
      return this._availabilityCache.get(cacheKey);
    }

    if (this.customFonts.some((f) => f.family.toLowerCase() === cacheKey)) {
      this._availabilityCache.set(cacheKey, true);
      return true;
    }

    if (typeof document === 'undefined') return true;

    // 1. Check CSS Font Loading API for @font-face / registered fonts
    try {
      if (document.fonts && document.fonts.size > 0) {
        for (const face of document.fonts) {
          const clean = String(face.family || '').replace(/^["']|["']$/g, '').toLowerCase();
          if (clean === cacheKey && face.status === 'loaded') {
            this._availabilityCache.set(cacheKey, true);
            return true;
          }
        }
      }
    } catch {
      // ignore
    }

    // 2. Reliable Canvas 2D metric probe comparing against 3 generic fallback bases
    const canvas = document.createElement('canvas');
    const ctx = typeof canvas?.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return true;

    const testStr = 'mmmmmmmmmmlliMW@8#$12345';
    const size = '72px';
    const bases = ['monospace', 'sans-serif', 'serif'];
    let detected = false;

    for (const base of bases) {
      ctx.font = `${size} ${base}`;
      const baseMetrics = ctx.measureText(testStr).width;
      ctx.font = `${size} "${primary}", ${base}`;
      const testMetrics = ctx.measureText(testStr).width;
      if (Math.abs(testMetrics - baseMetrics) > 0.15) {
        detected = true;
        break;
      }
    }

    this._availabilityCache.set(cacheKey, detected);
    return detected;
  }

  invalidateCache() {
    this._availabilityCache.clear();
  }

  inspectLayerFonts(layer) {
    if (!layer || layer.type !== 'text') return { declared: [], missing: [] };
    const seen = new Set();
    const declared = [];
    const missing = [];
    const subs = layer.props.fontSubstitutions || {};

    const check = (rawFont) => {
      if (!rawFont) return;
      const primary = this.extractPrimaryFamily(rawFont);
      if (!primary || this.isGenericFamily(primary)) return;
      const key = primary.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      declared.push({ raw: rawFont, primary, substitutedWith: subs[primary] || null });
      const activeToCheck = subs[primary] || rawFont;
      if (!this.isFontAvailable(activeToCheck)) {
        missing.push({ raw: rawFont, primary, substitutedWith: subs[primary] || null });
      }
    };

    check(layer.props.fontFamily);
    for (const run of layer.props.richRuns || []) {
      if (run.fontFamily) check(run.fontFamily);
    }
    return { declared, missing };
  }

  resolveRenderFont(layer, rawFont) {
    const subs = layer?.props?.fontSubstitutions || {};
    const primary = this.extractPrimaryFamily(rawFont);
    if (primary && subs[primary]) {
      return subs[primary];
    }
    return rawFont || 'system-ui, -apple-system, sans-serif';
  }

  async loadFontFromFile(file) {
    const baseName = file.name.replace(/\.(ttf|otf|woff2?|eot)$/i, '').replace(/[_-]+/g, ' ').trim() || 'FonteLocal';
    const buf = await file.arrayBuffer();
    const face = new FontFace(baseName, buf);
    await face.load();
    document.fonts.add(face);

    const dataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });

    const existingIdx = this.customFonts.findIndex((f) => f.family.toLowerCase() === baseName.toLowerCase());
    const entry = { family: baseName, dataUrl, source: 'file' };
    if (existingIdx >= 0) this.customFonts[existingIdx] = entry;
    else this.customFonts.push(entry);

    this.invalidateCache();
    return entry;
  }

  async loadDeviceLocalFonts() {
    if (typeof window === 'undefined' || typeof window.queryLocalFonts !== 'function') {
      throw new Error('API queryLocalFonts não disponível neste navegador. Use o upload de arquivo .ttf/.otf/.woff.');
    }
    const list = await window.queryLocalFonts();
    const uniq = new Set(this.localFontFamilies);
    for (const f of list) {
      if (f.family) uniq.add(f.family);
    }
    this.localFontFamilies = [...uniq].sort((a, b) => a.localeCompare(b));
    this.invalidateCache();
    return this.localFontFamilies;
  }

  getAllFontOptions(extraList = []) {
    const merged = [
      ...this.customFonts.map((f) => f.family),
      ...this.localFontFamilies,
      ...extraList.filter(Boolean),
      ...BUILTIN_FONT_FAMILIES,
    ];
    const seen = new Set();
    const out = [];
    for (const f of merged) {
      const key = String(f).trim();
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
    return out;
  }
}

export const fontCompatibilityManager = new FontCompatibilityManager();

// ==================== PURE-JS TEXT-TO-VECTOR-PATH CONVERTER ====================

/**
 * Extract closed vector polygon loops from an alpha grid using sub-pixel Marching Squares.
 * Every contour vertex is interpolated linearly along cell edges for smooth outlines.
 */
function traceAlphaContours(alphaGrid, w, h, threshold = 127.5) {
  const edgeMap = new Map();
  const segments = [];

  const val = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    return alphaGrid[y * w + x];
  };

  const interp = (v1, v2) => {
    const denom = v2 - v1;
    if (Math.abs(denom) < 1e-4) return 0.5;
    return Math.max(0.01, Math.min(0.99, (threshold - v1) / denom));
  };

  const ptKey = (x, y) => `${Math.round(x * 100)}_${Math.round(y * 100)}`;

  const addSeg = (p1, p2) => {
    const k1 = ptKey(p1[0], p1[1]);
    const k2 = ptKey(p2[0], p2[1]);
    if (k1 === k2) return;
    const seg = { p1, p2, k1, k2, used: false };
    segments.push(seg);
    if (!edgeMap.has(k1)) edgeMap.set(k1, []);
    edgeMap.get(k1).push(seg);
  };

  // Iterate over cells [x, x+1] x [y, y+1]
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const v0 = val(x, y); // TL
      const v1 = val(x + 1, y); // TR
      const v2 = val(x + 1, y + 1); // BR
      const v3 = val(x, y + 1); // BL

      const b0 = v0 >= threshold ? 8 : 0;
      const b1 = v1 >= threshold ? 4 : 0;
      const b2 = v2 >= threshold ? 2 : 0;
      const b3 = v3 >= threshold ? 1 : 0;
      const code = b0 | b1 | b2 | b3;
      if (code === 0 || code === 15) continue;

      const top = [x + interp(v0, v1), y];
      const right = [x + 1, y + interp(v1, v2)];
      const bottom = [x + interp(v3, v2), y + 1];
      const left = [x, y + interp(v0, v3)];

      // Clockwise winding around filled foreground
      switch (code) {
        case 1: addSeg(left, bottom); break;
        case 2: addSeg(bottom, right); break;
        case 3: addSeg(left, right); break;
        case 4: addSeg(right, top); break;
        case 5: {
          const avg = (v0 + v1 + v2 + v3) * 0.25;
          if (avg >= threshold) {
            addSeg(left, top);
            addSeg(right, bottom);
          } else {
            addSeg(left, bottom);
            addSeg(right, top);
          }
          break;
        }
        case 6: addSeg(bottom, top); break;
        case 7: addSeg(left, top); break;
        case 8: addSeg(top, left); break;
        case 9: addSeg(top, bottom); break;
        case 10: {
          const avg = (v0 + v1 + v2 + v3) * 0.25;
          if (avg >= threshold) {
            addSeg(top, right);
            addSeg(bottom, left);
          } else {
            addSeg(top, left);
            addSeg(bottom, right);
          }
          break;
        }
        case 11: addSeg(top, right); break;
        case 12: addSeg(right, left); break;
        case 13: addSeg(right, bottom); break;
        case 14: addSeg(bottom, left); break;
      }
    }
  }

  const loops = [];
  for (const startSeg of segments) {
    if (startSeg.used) continue;
    const loop = [startSeg.p1];
    startSeg.used = true;
    let cur = startSeg;
    let guard = 0;

    while (guard++ < segments.length + 4) {
      loop.push(cur.p2);
      if (cur.k2 === startSeg.k1) break;
      const candidates = edgeMap.get(cur.k2);
      const next = candidates?.find((s) => !s.used);
      if (!next) break;
      next.used = true;
      cur = next;
    }

    if (loop.length >= 4) {
      loops.push(loop);
    }
  }
  return loops;
}

function simplifyClosedPolygon(pts, epsilon = 0.45) {
  if (pts.length <= 4) return pts;
  const rdp = (arr, start, end) => {
    let maxDist = 0;
    let idx = start;
    const [ax, ay] = arr[start];
    const [bx, by] = arr[end];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    for (let i = start + 1; i < end; i++) {
      const [px, py] = arr[i];
      let d;
      if (lenSq < 1e-8) {
        d = Math.hypot(px - ax, py - ay);
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
        d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      }
      if (d > maxDist) {
        maxDist = d;
        idx = i;
      }
    }

    if (maxDist > epsilon) {
      const left = rdp(arr, start, idx);
      const right = rdp(arr, idx, end);
      return [...left.slice(0, -1), ...right];
    }
    return [arr[start], arr[end]];
  };

  // Split at furthest point from index 0 to preserve closed topology
  let splitIdx = 1;
  let bestDist = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > bestDist) {
      bestDist = d;
      splitIdx = i;
    }
  }
  const h1 = rdp(pts, 0, splitIdx);
  const h2 = rdp([...pts.slice(splitIdx), pts[0]], 0, pts.length - splitIdx);
  const combined = [...h1.slice(0, -1), ...h2.slice(0, -1)];
  return combined.length >= 3 ? combined : pts;
}

function loopToSvgPathD(pts) {
  const n = pts.length;
  if (n < 3) return '';
  const fmt = (v) => Math.round(v * 100) / 100;

  const isCorner = (i) => {
    const pPrev = pts[(i - 1 + n) % n];
    const pCurr = pts[i];
    const pNext = pts[(i + 1) % n];
    const v1x = pCurr[0] - pPrev[0];
    const v1y = pCurr[1] - pPrev[1];
    const v2x = pNext[0] - pCurr[0];
    const v2y = pNext[1] - pCurr[1];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 1e-4 || l2 < 1e-4) return true;
    const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
    const angleDeg = (Math.acos(dot) * 180) / Math.PI;
    return angleDeg > 34;
  };

  const corners = [];
  for (let i = 0; i < n; i++) corners.push(isCorner(i));

  let d = `M ${fmt(pts[0][0])} ${fmt(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const i1 = i;
    const i2 = (i + 1) % n;
    const p1 = pts[i1];
    const p2 = pts[i2];
    if (corners[i1] && corners[i2]) {
      d += ` L ${fmt(p2[0])} ${fmt(p2[1])}`;
    } else {
      const p0 = corners[i1] ? p1 : pts[(i1 - 1 + n) % n];
      const p3 = corners[i2] ? p2 : pts[(i2 + 1) % n];
      const c1x = p1[0] + (p2[0] - p0[0]) / 6;
      const c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6;
      const c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ` C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2[0])} ${fmt(p2[1])}`;
    }
  }
  d += ' Z';
  return d;
}

export class TextToPathConverter {
  constructor(fontManager) {
    this.fontManager = fontManager;
  }

  /**
   * Convert a text layer into pure vector SVG <path> layers wrapped in a <g> group,
   * preserving proportions, position, spacing, rotation, fills, gradients, strokes, and spans.
   */
  convertLayerToVectorGroup(layer, svgTextEl, keyframeEngine, layerManager, frame, { keepMode = 'hide-original' } = {}) {
    if (!layer || layer.type !== 'text' || !svgTextEl) {
      throw new Error('Selecione um objeto de texto válido no canvas.');
    }

    const parentEval = keyframeEngine.evaluateObject(layer, frame);
    const runs = ensureRichRuns(layer);

    // Measure live character positions & rotations from the SVG DOM element
    let totalDomChars = 0;
    try {
      totalDomChars = svgTextEl.getNumberOfChars();
    } catch {
      totalDomChars = 0;
    }

    const charPlacements = [];
    for (let i = 0; i < totalDomChars; i++) {
      let startPos = { x: parentEval.x || 0, y: parentEval.y || 0 };
      let endPos = startPos;
      let rot = 0;
      let extent = { x: startPos.x, y: startPos.y, width: 0, height: 0 };
      try {
        startPos = svgTextEl.getStartPositionOfChar(i);
        endPos = svgTextEl.getEndPositionOfChar(i);
        rot = svgTextEl.getRotationOfChar(i) || 0;
        extent = svgTextEl.getExtentOfChar(i);
      } catch {
        // fallback if zero-width whitespace
      }
      charPlacements.push({ startPos, endPos, rot, extent });
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D indisponível para extração de contorno.');

    const runPathLayers = [];
    let domCharCursor = 0;

    for (let rIdx = 0; rIdx < runs.length; rIdx++) {
      const rawRun = runs[rIdx];
      const evalRun = evaluateRunAtFrame(layer, rawRun, frame, keyframeEngine, parentEval, layer.timing);
      const displayChars = Array.from(evalRun.text || '');
      const resolvedFont = this.fontManager.resolveRenderFont(layer, evalRun.fontFamily);
      const fs = Math.max(6, Number(evalRun.fontSize) || 48);
      const superScale = Math.max(2, Math.min(5, Math.round(240 / fs)));
      const subPaths = [];

      let runMinX = Infinity;
      let runMaxX = -Infinity;
      let runMinY = Infinity;
      let runMaxY = -Infinity;

      for (let cIdx = 0; cIdx < displayChars.length; cIdx++) {
        const ch = displayChars[cIdx];
        const placement = charPlacements[domCharCursor] || null;
        domCharCursor += ch.length;

        if (!ch || /^\s$/.test(ch) || !placement) continue;

        const pad = Math.ceil(fs * 0.45 * superScale);
        const boxW = Math.ceil(Math.max(fs * 1.4, (placement.extent.width || fs) * 1.6) * superScale + pad * 2);
        const boxH = Math.ceil(fs * 2.1 * superScale + pad * 2);
        canvas.width = Math.min(1024, Math.max(32, boxW));
        canvas.height = Math.min(1024, Math.max(32, boxH));

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.font = `${evalRun.fontStyle || 'normal'} ${evalRun.fontWeight || 700} ${fs * superScale}px ${resolvedFont}`;
        ctx.textBaseline = 'alphabetic';
        const isRtl = placement.endPos.x < placement.startPos.x;
        ctx.textAlign = isRtl ? 'right' : 'left';
        ctx.fillStyle = '#ffffff';

        const drawOriginX = isRtl ? canvas.width - pad : pad;
        const drawBaselineY = Math.round(canvas.height * 0.68);
        ctx.fillText(ch, drawOriginX, drawBaselineY);

        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const alphaGrid = new Uint8Array(canvas.width * canvas.height);
        let hasInk = false;
        for (let p = 0; p < alphaGrid.length; p++) {
          const a = imgData[p * 4 + 3];
          alphaGrid[p] = a;
          if (a >= 128) hasInk = true;
        }
        if (!hasInk) continue;

        const loops = traceAlphaContours(alphaGrid, canvas.width, canvas.height, 127.5);
        const rad = (placement.rot * Math.PI) / 180;
        const cosR = Math.cos(rad);
        const sinR = Math.sin(rad);

        for (const loop of loops) {
          const simplified = simplifyClosedPolygon(loop, 0.42);
          if (simplified.length < 3) continue;

          const transformed = simplified.map(([px, py]) => {
            const lx = (px - drawOriginX) / superScale;
            const ly = (py - drawBaselineY) / superScale;
            const rx = lx * cosR - ly * sinR + placement.startPos.x;
            const ry = lx * sinR + ly * cosR + placement.startPos.y;
            runMinX = Math.min(runMinX, rx);
            runMaxX = Math.max(runMaxX, rx);
            runMinY = Math.min(runMinY, ry);
            runMaxY = Math.max(runMaxY, ry);
            return [rx, ry];
          });

          const loopD = loopToSvgPathD(transformed);
          if (loopD) subPaths.push(loopD);
        }
      }

      // Add vector geometry for text-decoration (underline / line-through)
      if (evalRun.textDecoration && evalRun.textDecoration !== 'none' && Number.isFinite(runMinX)) {
        const dec = evalRun.textDecoration;
        const thickness = Math.max(1.5, fs * 0.068);
        const avgY = charPlacements[Math.max(0, domCharCursor - 1)]?.startPos?.y ?? (parentEval.y || 0);
        if (dec.includes('underline')) {
          const uy = avgY + fs * 0.14;
          subPaths.push(
            `M ${runMinX.toFixed(2)} ${uy.toFixed(2)} L ${runMaxX.toFixed(2)} ${uy.toFixed(2)} L ${runMaxX.toFixed(2)} ${(uy + thickness).toFixed(2)} L ${runMinX.toFixed(2)} ${(uy + thickness).toFixed(2)} Z`
          );
        }
        if (dec.includes('line-through')) {
          const sy = avgY - fs * 0.3;
          subPaths.push(
            `M ${runMinX.toFixed(2)} ${sy.toFixed(2)} L ${runMaxX.toFixed(2)} ${sy.toFixed(2)} L ${runMaxX.toFixed(2)} ${(sy + thickness).toFixed(2)} L ${runMinX.toFixed(2)} ${(sy + thickness).toFixed(2)} Z`
          );
        }
      }

      if (subPaths.length > 0) {
        const pathLayer = layerManager.createLayer({
          name: `${layer.name} · Trecho ${rIdx + 1}`,
          type: 'path',
          props: {
            d: subPaths.join(' '),
            fillMode: evalRun.fillMode,
            fill: evalRun.fill,
            fillOpacity: evalRun.fillOpacity,
            fillRule: 'evenodd',
            gradientType: evalRun.gradientType,
            gradientAngle: evalRun.gradientAngle,
            gradientCx: evalRun.gradientCx,
            gradientCy: evalRun.gradientCy,
            gradientR: evalRun.gradientR,
            gradientFx: evalRun.gradientFx,
            gradientFy: evalRun.gradientFy,
            gradientStops: evalRun.gradientStops ? JSON.parse(JSON.stringify(evalRun.gradientStops)) : undefined,
            stroke: evalRun.stroke,
            strokeWidth: evalRun.strokeWidth,
            strokeOpacity: evalRun.strokeOpacity,
            opacity: evalRun.opacity,
            dropShadowX: evalRun.dropShadowX,
            dropShadowY: evalRun.dropShadowY,
            dropShadowBlur: evalRun.dropShadowBlur,
            dropShadowColor: evalRun.dropShadowColor,
          },
        });
        runPathLayers.push(pathLayer);
      }
    }

    if (runPathLayers.length === 0) {
      throw new Error('Nenhum contorno vetorial visível encontrado no texto.');
    }

    const vecGroup = layerManager.createLayer({
      name: `${layer.name} (Caminhos)`,
      type: 'group',
      props: {
        translateX: parentEval.translateX || 0,
        translateY: parentEval.translateY || 0,
        rotate: parentEval.rotate || 0,
        scaleX: parentEval.scaleX ?? 1,
        scaleY: parentEval.scaleY ?? 1,
        skewX: parentEval.skewX || 0,
        skewY: parentEval.skewY || 0,
        transformOriginX: parentEval.transformOriginX ?? 50,
        transformOriginY: parentEval.transformOriginY ?? 50,
        opacity: parentEval.opacity ?? 1,
        filterBlur: parentEval.filterBlur || 0,
        filterBrightness: parentEval.filterBrightness ?? 100,
        filterContrast: parentEval.filterContrast ?? 100,
        filterSaturate: parentEval.filterSaturate ?? 100,
        filterGrayscale: parentEval.filterGrayscale || 0,
        filterHueRotate: parentEval.filterHueRotate || 0,
        filterInvert: parentEval.filterInvert || 0,
        filterSepia: parentEval.filterSepia || 0,
        dropShadowX: parentEval.dropShadowX || 0,
        dropShadowY: parentEval.dropShadowY || 0,
        dropShadowBlur: parentEval.dropShadowBlur || 0,
        dropShadowColor: parentEval.dropShadowColor || 'rgba(0,0,0,0.55)',
        mixBlendMode: parentEval.mixBlendMode || 'normal',
      },
      children: runPathLayers,
    });

    if (keepMode === 'duplicate-first') {
      const backup = layerManager.duplicateLayer(layer.id);
      if (backup) {
        backup.name = `${layer.name} (Original)`;
        backup.hidden = true;
      }
    }
    layer.hidden = true;

    const loc = layerManager.findLayerLocation(layer.id);
    if (loc) {
      loc.list.splice(loc.index + 1, 0, vecGroup);
    } else {
      layerManager.layers.push(vecGroup);
    }
    layerManager.selectOnly(vecGroup.id);
    return vecGroup;
  }
}
