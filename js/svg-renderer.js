/**
 * SVGRenderer
 * Optimized SVG DOM renderer with attribute diffing, path-length caching,
 * simulated conic vector gradients, animated masks/clip-paths, stroke drawing,
 * interactive canvas transform/vertex gizmos, and standalone SVG generation for export.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

import {
  createRichRun,
  evaluateRunAtFrame,
  evaluateTextUnitEasing,
  fontCompatibilityManager,
  scrambleTextDeterministic,
} from './rich-text-engine.js';
import { parseColorToRgb, rgbToHex } from './color-tools.js';

export class SVGRenderer {
  constructor(projectManager) {
    this.pm = projectManager;
    this._nodeCache = new Map();
    this._lastStateCache = new Map();
    this._pathLengthCache = new Map();
    this._defNodes = new Map();
    this._defSigs = new Map();
    this._usedDefIds = new Set();
    this._lastBgSig = '';
    this._bgMainRect = null;
    this._bgImageEl = null;
    this.svgEl = null;
    this.defsEl = null;
    this.bgGroup = null;
    this.sceneGroup = null;
    this.overlayGroup = null;
    this.editPathPointsMode = false;
    this.viewportZoom = 1;
  }

  setViewportZoom(zoom) {
    this.viewportZoom = Math.max(0.02, Math.min(100, Number(zoom) || 1));
  }

  renderSelectionOnly(frame) {
    if (!this.svgEl || !this.overlayGroup) return;
    this._renderSelectionOverlay(frame);
  }

  mount(svgElement) {
    this.svgEl = svgElement;
    this.svgEl.innerHTML = '';
    this.defsEl = this._createSvgEl('defs');
    this.bgGroup = this._createSvgEl('g', { id: 'mvs-bg-group' });
    this.sceneGroup = this._createSvgEl('g', { id: 'mvs-scene-group' });
    this.overlayGroup = this._createSvgEl('g', { id: 'mvs-overlay-group' });
    this.svgEl.append(this.defsEl, this.bgGroup, this.sceneGroup, this.overlayGroup);
    this._nodeCache.clear();
    this._lastStateCache.clear();
    this._defNodes.clear();
    this._defSigs.clear();
    this._lastBgSig = '';
    this._bgMainRect = null;
    this._bgImageEl = null;
  }

  _createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  _setAttrIfChanged(el, cacheObj, key, val) {
    const str = val === undefined || val === null ? '' : String(val);
    if (cacheObj[key] !== str) {
      if (str === '') el.removeAttribute(key);
      else el.setAttribute(key, str);
      cacheObj[key] = str;
    }
  }

  _setDirectAttrIfChanged(el, key, val) {
    const str = val === undefined || val === null ? '' : String(val);
    if (str === '') {
      if (el.getAttribute(key) !== null) el.removeAttribute(key);
    } else if (el.getAttribute(key) !== str) {
      el.setAttribute(key, str);
    }
  }

  _cleanNum(val, decimals = 3, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const p = 10 ** decimals;
    const r = Math.round(n * p) / p;
    return r === 0 ? 0 : r;
  }

  _clampUnit(val, fallback = 1) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const clamped = Math.max(0, Math.min(1, n));
    return Math.round(clamped * 10000) / 10000;
  }

  _measurePathLength(d) {
    if (!d) return 0;
    if (this._pathLengthCache.has(d)) return this._pathLengthCache.get(d);
    let len = 400;
    if (typeof document !== 'undefined') {
      const tmp = document.createElementNS(SVG_NS, 'path');
      tmp.setAttribute('d', d);
      try {
        len = tmp.getTotalLength() || 0;
      } catch {
        len = 400;
      }
    }
    if (this._pathLengthCache.size > 500) this._pathLengthCache.clear();
    this._pathLengthCache.set(d, len);
    return len;
  }

  _measureGeometryLength(type, props) {
    if (type === 'path') return this._measurePathLength(props.d);
    if (type === 'circle') return 2 * Math.PI * (Number(props.r) || 0);
    if (type === 'ellipse') {
      const a = Number(props.rx) || 0;
      const b = Number(props.ry) || 0;
      return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    }
    if (type === 'rect') {
      return 2 * ((Number(props.width) || 0) + (Number(props.height) || 0));
    }
    if (type === 'line') {
      return Math.hypot((Number(props.x2) || 0) - (Number(props.x1) || 0), (Number(props.y2) || 0) - (Number(props.y1) || 0));
    }
    if (type === 'polygon' || type === 'polyline') {
      const nums = (String(props.points || '').match(/-?[\d.]+/g) || []).map(Number);
      let total = 0;
      for (let i = 2; i + 1 < nums.length; i += 2) {
        total += Math.hypot(nums[i] - nums[i - 2], nums[i + 1] - nums[i - 1]);
      }
      if (type === 'polygon' && nums.length >= 4) {
        total += Math.hypot(nums[0] - nums[nums.length - 2], nums[1] - nums[nums.length - 1]);
      }
      return total;
    }
    return 0;
  }

  renderFrame(frame, showSelection = true) {
    if (!this.svgEl) return;
    const cfg = this.pm.config;
    const vb = `0 0 ${cfg.width} ${cfg.height}`;
    if (this.svgEl.getAttribute('viewBox') !== vb) {
      this.svgEl.setAttribute('viewBox', vb);
    }

    this._usedDefIds.clear();
    this._renderBackground(frame, false);
    this._syncLayerTree(this.pm.layerManager.layers, this.sceneGroup, frame);

    // Prune stale defs only when paused/editing (never mid-playback) or if cache grows large
    if ((showSelection || this._defNodes.size > 128) && this._defNodes.size > this._usedDefIds.size) {
      for (const [id, node] of this._defNodes.entries()) {
        if (!this._usedDefIds.has(id)) {
          node.remove();
          this._defNodes.delete(id);
          this._defSigs.delete(id);
        }
      }
    }

    if (showSelection) {
      this._renderSelectionOverlay(frame);
    } else if (this.overlayGroup.firstChild) {
      this.overlayGroup.innerHTML = '';
    }
  }

  _ensureDef(id, sig, buildFn, updateFn = null) {
    this._usedDefIds.add(id);
    const prevEl = this._defNodes.get(id);
    if (prevEl && this._defSigs.get(id) === sig) {
      return prevEl;
    }
    if (prevEl && updateFn && updateFn(prevEl)) {
      this._defSigs.set(id, sig);
      return prevEl;
    }
    const nextEl = buildFn();
    if (prevEl && prevEl.parentNode === this.defsEl) {
      this.defsEl.replaceChild(nextEl, prevEl);
    } else {
      this.defsEl.appendChild(nextEl);
    }
    this._defNodes.set(id, nextEl);
    this._defSigs.set(id, sig);
    return nextEl;
  }

  _gradientSig(g) {
    const stops = Array.isArray(g.gradientStops)
      ? g.gradientStops.map((s) => `${this._cleanNum(s.offset, 2)}:${s.color}:${this._clampUnit(s.opacity ?? 1, 1)}`).join('|')
      : '';
    return `${g.gradientType || 'linear'}|${this._cleanNum(g.gradientAngle ?? 45, 2)}|${this._cleanNum(g.gradientCx ?? 50, 2)}|${this._cleanNum(g.gradientCy ?? 50, 2)}|${this._cleanNum(g.gradientR ?? 55, 2)}|${g.gradientFx ?? ''}|${g.gradientFy ?? ''}|${stops}`;
  }

  _ensureGradientDef(id, g) {
    return this._ensureDef(
      id,
      `grad:${this._gradientSig(g)}`,
      () => this._buildGradientDef(id, g),
      (existingEl) => this._updateGradientDefInPlace(existingEl, g)
    );
  }

  _syncStopsInPlace(gradEl, stops) {
    while (gradEl.children.length < stops.length) {
      gradEl.appendChild(this._createSvgEl('stop'));
    }
    while (gradEl.children.length > stops.length) {
      gradEl.removeChild(gradEl.children[gradEl.children.length - 1]);
    }
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      const stopEl = gradEl.children[i];
      this._setDirectAttrIfChanged(stopEl, 'offset', `${this._cleanNum(s.offset, 2)}%`);
      this._setDirectAttrIfChanged(stopEl, 'stop-color', s.color || '#38bdf8');
      this._setDirectAttrIfChanged(stopEl, 'stop-opacity', this._clampUnit(s.opacity ?? 1, 1));
    }
  }

  _computeConicWedges(g, stops) {
    const cx = (g.gradientCx ?? 50) / 100;
    const cy = (g.gradientCy ?? 50) / 100;
    const r = 1.45;
    const sectors = 64;
    const startAngle = ((g.gradientAngle ?? 0) - 90) * (Math.PI / 180);
    const interp = this.pm.interpolationEngine;

    const sampleStopColor = (tPct) => {
      if (!stops.length) return { color: '#38bdf8', opacity: 1 };
      if (tPct <= stops[0].offset) return stops[0];
      if (tPct >= stops[stops.length - 1].offset) return stops[stops.length - 1];
      for (let i = 0; i < stops.length - 1; i++) {
        if (tPct >= stops[i].offset && tPct <= stops[i + 1].offset) {
          const span = stops[i + 1].offset - stops[i].offset || 1;
          const frac = (tPct - stops[i].offset) / span;
          return {
            color: interp.interpolateColor(stops[i].color, stops[i + 1].color, frac),
            opacity: (stops[i].opacity ?? 1) + ((stops[i + 1].opacity ?? 1) - (stops[i].opacity ?? 1)) * frac,
          };
        }
      }
      return stops[0];
    };

    const wedges = [];
    for (let i = 0; i < sectors; i++) {
      const a0 = startAngle + (i / sectors) * Math.PI * 2;
      const a1 = startAngle + ((i + 1.04) / sectors) * Math.PI * 2;
      const x1 = cx + r * Math.cos(a0);
      const y1 = cy + r * Math.sin(a0);
      const x2 = cx + r * Math.cos(a1);
      const y2 = cy + r * Math.sin(a1);
      const sampled = sampleStopColor(((i + 0.5) / sectors) * 100);
      wedges.push({
        d: `M ${cx} ${cy} L ${x1.toFixed(4)} ${y1.toFixed(4)} L ${x2.toFixed(4)} ${y2.toFixed(4)} Z`,
        fill: sampled.color,
        opacity: String(this._clampUnit(sampled.opacity ?? 1, 1)),
      });
    }
    return wedges;
  }

  _updateGradientDefInPlace(existingEl, g) {
    const tag = existingEl.tagName?.toLowerCase();
    const gType = g.gradientType || 'linear';
    const stops = Array.isArray(g.gradientStops) ? [...g.gradientStops].sort((a, b) => a.offset - b.offset) : [];

    if (gType === 'conic') {
      if (tag !== 'pattern' || existingEl.children.length !== 64) return false;
      const wedges = this._computeConicWedges(g, stops);
      for (let i = 0; i < wedges.length; i++) {
        const wEl = existingEl.children[i];
        this._setDirectAttrIfChanged(wEl, 'd', wedges[i].d);
        this._setDirectAttrIfChanged(wEl, 'fill', wedges[i].fill);
        this._setDirectAttrIfChanged(wEl, 'fill-opacity', wedges[i].opacity);
      }
      return true;
    }

    if (gType === 'radial') {
      if (tag !== 'radialgradient') return false;
      this._setDirectAttrIfChanged(existingEl, 'cx', `${this._cleanNum(g.gradientCx ?? 50, 2)}%`);
      this._setDirectAttrIfChanged(existingEl, 'cy', `${this._cleanNum(g.gradientCy ?? 50, 2)}%`);
      this._setDirectAttrIfChanged(existingEl, 'r', `${this._cleanNum(Math.max(0.1, g.gradientR ?? 55), 2)}%`);
      this._setDirectAttrIfChanged(existingEl, 'fx', `${this._cleanNum(g.gradientFx ?? g.gradientCx ?? 50, 2)}%`);
      this._setDirectAttrIfChanged(existingEl, 'fy', `${this._cleanNum(g.gradientFy ?? g.gradientCy ?? 50, 2)}%`);
      this._syncStopsInPlace(existingEl, stops);
      return true;
    }

    if (tag !== 'lineargradient') return false;
    const rad = ((g.gradientAngle ?? 45) * Math.PI) / 180;
    const x1 = 50 - Math.cos(rad) * 50;
    const y1 = 50 - Math.sin(rad) * 50;
    const x2 = 50 + Math.cos(rad) * 50;
    const y2 = 50 + Math.sin(rad) * 50;
    this._setDirectAttrIfChanged(existingEl, 'x1', `${x1.toFixed(2)}%`);
    this._setDirectAttrIfChanged(existingEl, 'y1', `${y1.toFixed(2)}%`);
    this._setDirectAttrIfChanged(existingEl, 'x2', `${x2.toFixed(2)}%`);
    this._setDirectAttrIfChanged(existingEl, 'y2', `${y2.toFixed(2)}%`);
    this._syncStopsInPlace(existingEl, stops);
    return true;
  }

  _buildGradientDef(id, g) {
    const stops = Array.isArray(g.gradientStops) ? [...g.gradientStops].sort((a, b) => a.offset - b.offset) : [];
    if (g.gradientType === 'conic') {
      // Conic gradient simulated by vector wedge composition inside an SVG <pattern>
      const pattern = this._createSvgEl('pattern', {
        id,
        patternUnits: 'objectBoundingBox',
        patternContentUnits: 'objectBoundingBox',
        width: '1',
        height: '1',
      });
      const wedges = this._computeConicWedges(g, stops);
      for (const w of wedges) {
        pattern.appendChild(
          this._createSvgEl('path', {
            d: w.d,
            fill: w.fill,
            'fill-opacity': w.opacity,
          })
        );
      }
      return pattern;
    }

    if (g.gradientType === 'radial') {
      const grad = this._createSvgEl('radialGradient', {
        id,
        cx: `${this._cleanNum(g.gradientCx ?? 50, 2)}%`,
        cy: `${this._cleanNum(g.gradientCy ?? 50, 2)}%`,
        r: `${this._cleanNum(Math.max(0.1, g.gradientR ?? 55), 2)}%`,
        fx: `${this._cleanNum(g.gradientFx ?? g.gradientCx ?? 50, 2)}%`,
        fy: `${this._cleanNum(g.gradientFy ?? g.gradientCy ?? 50, 2)}%`,
      });
      for (const s of stops) {
        grad.appendChild(
          this._createSvgEl('stop', {
            offset: `${this._cleanNum(s.offset, 2)}%`,
            'stop-color': s.color || '#38bdf8',
            'stop-opacity': this._clampUnit(s.opacity ?? 1, 1),
          })
        );
      }
      return grad;
    }

    const rad = ((g.gradientAngle ?? 45) * Math.PI) / 180;
    const x1 = 50 - Math.cos(rad) * 50;
    const y1 = 50 - Math.sin(rad) * 50;
    const x2 = 50 + Math.cos(rad) * 50;
    const y2 = 50 + Math.sin(rad) * 50;
    const grad = this._createSvgEl('linearGradient', {
      id,
      x1: `${x1.toFixed(2)}%`,
      y1: `${y1.toFixed(2)}%`,
      x2: `${x2.toFixed(2)}%`,
      y2: `${y2.toFixed(2)}%`,
    });
    for (const s of stops) {
      grad.appendChild(
        this._createSvgEl('stop', {
          offset: `${this._cleanNum(s.offset, 2)}%`,
          'stop-color': s.color || '#38bdf8',
          'stop-opacity': this._clampUnit(s.opacity ?? 1, 1),
        })
      );
    }
    return grad;
  }

  _renderBackground(frame, isExport) {
    const bg = this.pm.backgroundManager.evaluateAt(frame);
    const { width, height } = this.pm.config;

    if (isExport) {
      this.bgGroup.innerHTML = '';
      if (bg.hideOnExport || bg.exportTransparent || bg.mode === 'transparent') {
        return;
      }
      if (bg.mode === 'gradient') {
        this.defsEl.appendChild(this._buildGradientDef('mvs-bg-gradient', bg));
        this.bgGroup.appendChild(
          this._createSvgEl('rect', {
            x: 0,
            y: 0,
            width,
            height,
            fill: 'url(#mvs-bg-gradient)',
            opacity: this._clampUnit(bg.opacity ?? 1, 1),
          })
        );
      } else if (bg.mode !== 'image') {
        this.bgGroup.appendChild(
          this._createSvgEl('rect', {
            x: 0,
            y: 0,
            width,
            height,
            fill: bg.color,
            opacity: this._clampUnit(bg.opacity ?? 1, 1),
          })
        );
      } else {
        this.bgGroup.appendChild(this._createSvgEl('rect', { x: 0, y: 0, width, height, fill: bg.color || '#090d16' }));
        if (bg.imageDataUrl) {
          const aspect = bg.imageFit === 'contain' ? 'xMidYMid meet' : bg.imageFit === 'stretch' ? 'none' : 'xMidYMid slice';
          this.bgGroup.appendChild(
            this._createSvgEl('image', {
              href: bg.imageDataUrl,
              x: 0,
              y: 0,
              width,
              height,
              preserveAspectRatio: aspect,
              opacity: this._clampUnit(bg.opacity ?? 1, 1),
            })
          );
        }
      }
      return;
    }

    const bgOpacity = this._clampUnit(bg.opacity ?? 1, 1);
    const bgSig =
      bg.mode === 'transparent'
        ? `transparent|${width}|${height}`
        : bg.mode === 'gradient'
          ? `gradient|${width}|${height}|${bgOpacity}|${this._gradientSig(bg)}`
          : bg.mode === 'image'
            ? `image|${width}|${height}|${bg.color || ''}|${bg.imageFit || ''}|${bgOpacity}|${(bg.imageDataUrl || '').length}`
            : `solid|${width}|${height}|${bg.color}|${bgOpacity}`;

    if (bg.mode === 'transparent') {
      const isDark = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark';
      const cA = isDark ? '#1a1f29' : '#e9edf2';
      const cB = isDark ? '#232a37' : '#f8fafc';
      this._ensureDef('mvs-checker', `checker32:${isDark ? 'dark' : 'light'}`, () => {
        const pat = this._createSvgEl('pattern', {
          id: 'mvs-checker',
          width: '32',
          height: '32',
          patternUnits: 'userSpaceOnUse',
        });
        pat.appendChild(this._createSvgEl('rect', { width: '32', height: '32', fill: cA }));
        pat.appendChild(this._createSvgEl('rect', { x: '0', y: '0', width: '16', height: '16', fill: cB }));
        pat.appendChild(this._createSvgEl('rect', { x: '16', y: '16', width: '16', height: '16', fill: cB }));
        return pat;
      });
    } else if (bg.mode === 'gradient') {
      this._ensureGradientDef('mvs-bg-gradient', bg);
    }

    if (this._lastBgSig === bgSig && this._bgMainRect && this._bgMainRect.parentNode === this.bgGroup) {
      return;
    }
    this._lastBgSig = bgSig;

    if (!this._bgMainRect || this._bgMainRect.parentNode !== this.bgGroup) {
      this.bgGroup.innerHTML = '';
      this._bgMainRect = this._createSvgEl('rect', { x: 0, y: 0, width, height });
      this.bgGroup.appendChild(this._bgMainRect);
      this._bgImageEl = null;
    }

    this._setDirectAttrIfChanged(this._bgMainRect, 'x', '0');
    this._setDirectAttrIfChanged(this._bgMainRect, 'y', '0');
    this._setDirectAttrIfChanged(this._bgMainRect, 'width', String(width));
    this._setDirectAttrIfChanged(this._bgMainRect, 'height', String(height));

    if (bg.mode === 'transparent') {
      this._setDirectAttrIfChanged(this._bgMainRect, 'fill', 'url(#mvs-checker)');
      this._setDirectAttrIfChanged(this._bgMainRect, 'opacity', '1');
      if (this._bgImageEl && this._bgImageEl.parentNode) {
        this._bgImageEl.remove();
        this._bgImageEl = null;
      }
      return;
    }

    if (bg.mode !== 'image') {
      const fillVal = bg.mode === 'gradient' ? 'url(#mvs-bg-gradient)' : (bg.color || '#090d16');
      this._setDirectAttrIfChanged(this._bgMainRect, 'fill', fillVal);
      this._setDirectAttrIfChanged(this._bgMainRect, 'opacity', String(bgOpacity));
      if (this._bgImageEl && this._bgImageEl.parentNode) {
        this._bgImageEl.remove();
        this._bgImageEl = null;
      }
      return;
    }

    this._setDirectAttrIfChanged(this._bgMainRect, 'fill', bg.color || '#090d16');
    this._setDirectAttrIfChanged(this._bgMainRect, 'opacity', '1');
    if (bg.imageDataUrl) {
      const aspect = bg.imageFit === 'contain' ? 'xMidYMid meet' : bg.imageFit === 'stretch' ? 'none' : 'xMidYMid slice';
      if (!this._bgImageEl || this._bgImageEl.parentNode !== this.bgGroup) {
        this._bgImageEl = this._createSvgEl('image', { x: 0, y: 0 });
        this.bgGroup.appendChild(this._bgImageEl);
      }
      this._setDirectAttrIfChanged(this._bgImageEl, 'href', bg.imageDataUrl);
      this._setDirectAttrIfChanged(this._bgImageEl, 'x', '0');
      this._setDirectAttrIfChanged(this._bgImageEl, 'y', '0');
      this._setDirectAttrIfChanged(this._bgImageEl, 'width', String(width));
      this._setDirectAttrIfChanged(this._bgImageEl, 'height', String(height));
      this._setDirectAttrIfChanged(this._bgImageEl, 'preserveAspectRatio', aspect);
      this._setDirectAttrIfChanged(this._bgImageEl, 'opacity', String(bgOpacity));
    } else if (this._bgImageEl && this._bgImageEl.parentNode) {
      this._bgImageEl.remove();
      this._bgImageEl = null;
    }
  }

  _syncLayerTree(layers, parentContainer, frame) {
    const activeIds = new Set();
    for (const layer of layers) activeIds.add(layer.id);

    // Remove stale children before cursor alignment so valid siblings are never shifted unnecessarily
    for (const child of [...parentContainer.children]) {
      const cid = child.getAttribute('data-layer-id');
      if (cid && !activeIds.has(cid)) {
        parentContainer.removeChild(child);
      }
    }

    let cursorIdx = 0;
    for (const layer of layers) {
      let el = this._nodeCache.get(layer.id);
      const tag = layer.type === 'group' ? 'g' : layer.type;

      if (!el || el.tagName.toLowerCase() !== tag) {
        el = this._createSvgEl(tag, { 'data-layer-id': layer.id });
        this._nodeCache.set(layer.id, el);
        this._lastStateCache.set(layer.id, {});
      }

      // Only insert/move node if parent or z-order differs (prevents DOM thrashing 60x/sec)
      const currentAtCursor = parentContainer.children[cursorIdx];
      if (currentAtCursor !== el) {
        parentContainer.insertBefore(el, currentAtCursor || null);
      }
      cursorIdx++;

      const cache = this._lastStateCache.get(layer.id) || {};
      this._applyLayerProps(layer, el, cache, frame);
      this._lastStateCache.set(layer.id, cache);

      if (layer.type === 'group') {
        this._syncLayerTree(layer.children || [], el, frame);
      }
    }
  }

  _applyLayerProps(layer, el, cache, frame) {
    if (layer.hidden) {
      this._setAttrIfChanged(el, cache, 'display', 'none');
      return;
    }

    const p = this.pm.keyframeEngine.evaluateObject(layer, frame);
    this._setAttrIfChanged(el, cache, 'display', p.display && p.display !== 'inline' ? p.display : '');
    this._setAttrIfChanged(el, cache, 'visibility', p.visibility && p.visibility !== 'visible' ? p.visibility : '');
    this._setAttrIfChanged(el, cache, 'opacity', this._clampUnit(p.opacity ?? 1, 1));

    // Geometry
    if (layer.type === 'rect') {
      this._setAttrIfChanged(el, cache, 'x', this._cleanNum(p.x ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'y', this._cleanNum(p.y ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'width', this._cleanNum(Math.max(0, p.width ?? 0), 3));
      this._setAttrIfChanged(el, cache, 'height', this._cleanNum(Math.max(0, p.height ?? 0), 3));
      this._setAttrIfChanged(el, cache, 'rx', this._cleanNum(Math.max(0, p.rx ?? 0), 3));
      this._setAttrIfChanged(el, cache, 'ry', this._cleanNum(Math.max(0, p.ry ?? 0), 3));
    } else if (layer.type === 'circle') {
      this._setAttrIfChanged(el, cache, 'cx', this._cleanNum(p.cx ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'cy', this._cleanNum(p.cy ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'r', this._cleanNum(Math.max(0, p.r ?? 0), 3));
    } else if (layer.type === 'ellipse') {
      this._setAttrIfChanged(el, cache, 'cx', this._cleanNum(p.cx ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'cy', this._cleanNum(p.cy ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'rx', this._cleanNum(Math.max(0, p.rx ?? 0), 3));
      this._setAttrIfChanged(el, cache, 'ry', this._cleanNum(Math.max(0, p.ry ?? 0), 3));
    } else if (layer.type === 'line') {
      this._setAttrIfChanged(el, cache, 'x1', this._cleanNum(p.x1 ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'y1', this._cleanNum(p.y1 ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'x2', this._cleanNum(p.x2 ?? 0, 3));
      this._setAttrIfChanged(el, cache, 'y2', this._cleanNum(p.y2 ?? 0, 3));
    } else if (layer.type === 'polygon' || layer.type === 'polyline') {
      this._setAttrIfChanged(el, cache, 'points', p.points ?? '');
    } else if (layer.type === 'path') {
      this._setAttrIfChanged(el, cache, 'd', p.d ?? '');
    } else if (layer.type === 'text') {
      this._renderRichTextLayer(layer, el, cache, p, frame, Boolean(cache._isStandalone));
    }

    // Fill & Gradients
    if (layer.type !== 'group') {
      if (p.fillMode === 'none') {
        this._setAttrIfChanged(el, cache, 'fill', 'none');
      } else if (p.fillMode === 'gradient') {
        const gradId = `mvs_grad_${layer.id}`;
        if (cache._isStandalone) {
          this.defsEl.appendChild(this._buildGradientDef(gradId, p));
        } else {
          this._ensureGradientDef(gradId, p);
        }
        this._setAttrIfChanged(el, cache, 'fill', `url(#${gradId})`);
      } else {
        this._setAttrIfChanged(el, cache, 'fill', p.fill || '#38bdf8');
      }
      this._setAttrIfChanged(el, cache, 'fill-opacity', this._clampUnit(p.fillOpacity ?? 1, 1));
      this._setAttrIfChanged(el, cache, 'fill-rule', p.fillRule || 'nonzero');

      // Stroke & Progressive Path Drawing
      this._setAttrIfChanged(el, cache, 'stroke', p.stroke || 'none');
      this._setAttrIfChanged(el, cache, 'stroke-width', this._cleanNum(Math.max(0, p.strokeWidth ?? 0), 3));
      this._setAttrIfChanged(el, cache, 'stroke-opacity', this._clampUnit(p.strokeOpacity ?? 1, 1));
      this._setAttrIfChanged(el, cache, 'stroke-linecap', p.strokeLinecap || 'round');
      this._setAttrIfChanged(el, cache, 'stroke-linejoin', p.strokeLinejoin || 'round');
      this._setAttrIfChanged(el, cache, 'stroke-miterlimit', this._cleanNum(Math.max(1, p.strokeMiterlimit ?? 4), 2, 4));
      this._setAttrIfChanged(el, cache, 'vector-effect', p.vectorEffect || 'none');

      const drawStart = Math.max(0, Math.min(100, Number(p.pathDrawStart ?? 0)));
      const drawEnd = Math.max(0, Math.min(100, Number(p.pathDrawProgress ?? 100)));
      if (drawStart > 0.01 || drawEnd < 99.99) {
        const totalLen = this._measureGeometryLength(layer.type, p);
        const startLen = (drawStart / 100) * totalLen;
        const endLen = (drawEnd / 100) * totalLen;
        const visibleLen = Math.max(0, endLen - startLen);
        this._setAttrIfChanged(el, cache, 'stroke-dasharray', `${visibleLen.toFixed(2)} ${(totalLen + 4).toFixed(2)}`);
        this._setAttrIfChanged(el, cache, 'stroke-dashoffset', (-startLen).toFixed(2));
      } else {
        this._setAttrIfChanged(el, cache, 'stroke-dasharray', p.strokeDasharray || '');
        this._setAttrIfChanged(el, cache, 'stroke-dashoffset', this._cleanNum(p.strokeDashoffset ?? 0, 2));
      }
    }

    // Transforms
    const box = this._estimateBox(layer.type, p);
    const ox = box.x + (box.width * (p.transformOriginX ?? 50)) / 100;
    const oy = box.y + (box.height * (p.transformOriginY ?? 50)) / 100;
    const tx = this._cleanNum(p.translateX || 0, 3);
    const ty = this._cleanNum(p.translateY || 0, 3);
    const rot = this._cleanNum(p.rotate || 0, 3);
    const skX = this._cleanNum(p.skewX || 0, 3);
    const skY = this._cleanNum(p.skewY || 0, 3);
    const scX = this._cleanNum(p.scaleX ?? 1, 4, 1);
    const scY = this._cleanNum(p.scaleY ?? 1, 4, 1);

    const tfParts = [];
    if (tx || ty) tfParts.push(`translate(${tx} ${ty})`);
    if (rot || scX !== 1 || scY !== 1 || skX || skY) {
      tfParts.push(`translate(${ox.toFixed(2)} ${oy.toFixed(2)})`);
      if (rot) tfParts.push(`rotate(${rot})`);
      if (skX) tfParts.push(`skewX(${skX})`);
      if (skY) tfParts.push(`skewY(${skY})`);
      if (scX !== 1 || scY !== 1) tfParts.push(`scale(${scX} ${scY})`);
      tfParts.push(`translate(${(-ox).toFixed(2)} ${(-oy).toFixed(2)})`);
    }
    this._setAttrIfChanged(el, cache, 'transform', tfParts.join(' '));

    // CSS Filters + SVG Drop Shadow / Stroke Glow + Mix Blend Mode (clamped to prevent cubic-bezier overshoot glitches)
    const filters = [];
    const fBlur = this._cleanNum(Math.max(0, p.filterBlur || 0), 2);
    if (fBlur > 0) filters.push(`blur(${fBlur}px)`);
    if (p.filterBrightness !== undefined && this._cleanNum(p.filterBrightness, 1) !== 100) {
      filters.push(`brightness(${this._cleanNum(Math.max(0, p.filterBrightness), 1)}%)`);
    }
    if (p.filterContrast !== undefined && this._cleanNum(p.filterContrast, 1) !== 100) {
      filters.push(`contrast(${this._cleanNum(Math.max(0, p.filterContrast), 1)}%)`);
    }
    if (p.filterSaturate !== undefined && this._cleanNum(p.filterSaturate, 1) !== 100) {
      filters.push(`saturate(${this._cleanNum(Math.max(0, p.filterSaturate), 1)}%)`);
    }
    const fGray = this._cleanNum(Math.max(0, p.filterGrayscale || 0), 1);
    if (fGray > 0) filters.push(`grayscale(${fGray}%)`);
    const fHue = this._cleanNum(p.filterHueRotate || 0, 1);
    if (fHue) filters.push(`hue-rotate(${fHue}deg)`);
    const fInv = this._cleanNum(Math.max(0, p.filterInvert || 0), 1);
    if (fInv > 0) filters.push(`invert(${fInv}%)`);
    const fSep = this._cleanNum(Math.max(0, p.filterSepia || 0), 1);
    if (fSep > 0) filters.push(`sepia(${fSep}%)`);

    const dsX = this._cleanNum(p.dropShadowX || 0, 2);
    const dsY = this._cleanNum(p.dropShadowY || 0, 2);
    const dsBlur = this._cleanNum(Math.max(0, p.dropShadowBlur || 0), 2);
    if (dsBlur > 0 || dsX || dsY) {
      filters.push(`drop-shadow(${dsX}px ${dsY}px ${dsBlur}px ${p.dropShadowColor || 'rgba(0,0,0,0.5)'})`);
    }
    const glow = this._cleanNum(Math.max(0, p.strokeGlow || 0), 2);
    if (glow > 0) {
      filters.push(`drop-shadow(0px 0px ${glow}px ${p.stroke || '#38bdf8'})`);
    }
    if (p.customFilterCss) filters.push(p.customFilterCss);

    const styleStr = [
      filters.length ? `filter:${filters.join(' ')}` : '',
      p.mixBlendMode && p.mixBlendMode !== 'normal' ? `mix-blend-mode:${p.mixBlendMode}` : '',
    ]
      .filter(Boolean)
      .join(';');
    this._setAttrIfChanged(el, cache, 'style', styleStr);

    // Clip / Mask reveal (mutated in-place in <defs> to avoid resource drop flickering)
    if (p.clipType && p.clipType !== 'none') {
      const clipId = `mvs_clip_${layer.id}`;
      const mx = (p.maskPositionX ?? 50) / 100;
      const my = (p.maskPositionY ?? 50) / 100;
      const mw = Math.max(0, (p.maskSizeW ?? 100) / 100);
      const mh = Math.max(0, (p.maskSizeH ?? 100) / 100);
      const clipSig = `clip:${p.clipType}|${mx.toFixed(4)}|${my.toFixed(4)}|${mw.toFixed(4)}|${mh.toFixed(4)}`;

      const getClipShapeAttrs = () => {
        if (p.clipType === 'circle') {
          return { tag: 'ellipse', attrs: { cx: mx, cy: my, rx: mw / 2, ry: mh / 2 } };
        }
        if (p.clipType === 'wipe-right') {
          return { tag: 'rect', attrs: { x: 0, y: 0, width: mw, height: 1 } };
        }
        if (p.clipType === 'wipe-down') {
          return { tag: 'rect', attrs: { x: 0, y: 0, width: 1, height: mh } };
        }
        return { tag: 'rect', attrs: { x: mx - mw / 2, y: my - mh / 2, width: mw, height: mh } };
      };

      const buildClip = () => {
        const clipEl = this._createSvgEl('clipPath', { id: clipId, clipPathUnits: 'objectBoundingBox' });
        const { tag, attrs } = getClipShapeAttrs();
        clipEl.appendChild(this._createSvgEl(tag, attrs));
        return clipEl;
      };

      const updateClipInPlace = (clipEl) => {
        if (clipEl.tagName?.toLowerCase() !== 'clippath' || clipEl.children.length !== 1) return false;
        const { tag, attrs } = getClipShapeAttrs();
        const child = clipEl.children[0];
        if (child.tagName?.toLowerCase() !== tag) return false;
        for (const [k, v] of Object.entries(attrs)) {
          this._setDirectAttrIfChanged(child, k, String(v));
        }
        return true;
      };

      if (cache._isStandalone) {
        this.defsEl.appendChild(buildClip());
      } else {
        this._ensureDef(clipId, clipSig, buildClip, updateClipInPlace);
      }
      this._setAttrIfChanged(el, cache, 'clip-path', `url(#${clipId})`);
    } else {
      this._setAttrIfChanged(el, cache, 'clip-path', '');
    }

    // Apply any custom registered properties
    for (const customDef of this.pm.propertyRegistry.getCustomProperties()) {
      const val = p[customDef.id];
      if (val !== undefined) {
        this._setAttrIfChanged(el, cache, customDef.targetAttr || customDef.id, val);
      }
    }
  }

  _estimateBox(type, p) {
    if (type === 'rect') return { x: p.x || 0, y: p.y || 0, width: p.width || 0, height: p.height || 0 };
    if (type === 'circle') {
      const r = p.r || 0;
      return { x: (p.cx || 0) - r, y: (p.cy || 0) - r, width: r * 2, height: r * 2 };
    }
    if (type === 'ellipse') {
      const rx = p.rx || 0;
      const ry = p.ry || 0;
      return { x: (p.cx || 0) - rx, y: (p.cy || 0) - ry, width: rx * 2, height: ry * 2 };
    }
    if (type === 'line') {
      const minX = Math.min(p.x1 || 0, p.x2 || 0);
      const minY = Math.min(p.y1 || 0, p.y2 || 0);
      return { x: minX, y: minY, width: Math.abs((p.x2 || 0) - (p.x1 || 0)) || 10, height: Math.abs((p.y2 || 0) - (p.y1 || 0)) || 10 };
    }
    if (type === 'text') {
      const runs = Array.isArray(p.richRuns) && p.richRuns.length ? p.richRuns : null;
      const maxFs = runs
        ? Math.max(p.fontSize || 48, ...runs.map((r) => Number(r.fontSize) || 0))
        : (p.fontSize || 64);
      const totalChars = runs
        ? runs.reduce((acc, r) => acc + String(r.text || '').length, 0)
        : String(p.textContent || '').length;
      const w = Math.max(1, totalChars) * maxFs * 0.62;
      const ax = p.textAnchor === 'middle' ? (p.x || 0) - w / 2 : p.textAnchor === 'end' ? (p.x || 0) - w : p.x || 0;
      return { x: ax, y: (p.y || 0) - maxFs * 0.85, width: w, height: maxFs * 1.15 };
    }
    if (type === 'path' || type === 'polygon' || type === 'polyline') {
      const src = type === 'path' ? String(p.d || '') : String(p.points || '');
      const nums = (src.match(/-?\d*\.?\d+/g) || []).map(Number);
      if (nums.length >= 2) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i + 1 < nums.length; i += 2) {
          minX = Math.min(minX, nums[i]);
          maxX = Math.max(maxX, nums[i]);
          minY = Math.min(minY, nums[i + 1]);
          maxY = Math.max(maxY, nums[i + 1]);
        }
        return { x: minX, y: minY, width: Math.max(10, maxX - minX), height: Math.max(10, maxY - minY) };
      }
    }
    return { x: 0, y: 0, width: this.pm.config.width, height: this.pm.config.height };
  }

  _getLayerSvgMatrix(layerId, layer, p, bbox) {
    const el = this._nodeCache.get(layerId);
    if (el && this.sceneGroup && typeof el.getScreenCTM === 'function' && typeof this.sceneGroup.getScreenCTM === 'function') {
      try {
        const sceneCtm = this.sceneGroup.getScreenCTM();
        const elCtm = el.getScreenCTM();
        if (sceneCtm && elCtm && Math.abs(sceneCtm.a * sceneCtm.d - sceneCtm.b * sceneCtm.c) > 1e-8) {
          return sceneCtm.inverse().multiply(elCtm);
        }
      } catch {
        // Fallback below
      }
    }
    const tx = p.translateX || 0;
    const ty = p.translateY || 0;
    const sx = p.scaleX ?? 1;
    const sy = p.scaleY ?? 1;
    const rot = ((p.rotate || 0) * Math.PI) / 180;
    const ox = bbox.x + (bbox.width * (p.transformOriginX ?? 50)) / 100;
    const oy = bbox.y + (bbox.height * (p.transformOriginY ?? 50)) / 100;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const a = cos * sx;
    const b = sin * sx;
    const c = -sin * sy;
    const d = cos * sy;
    const e = tx + ox - (a * ox + c * oy);
    const f = ty + oy - (b * ox + d * oy);
    return { a, b, c, d, e, f };
  }

  _mapPt(m, x, y) {
    return {
      x: m.a * x + m.c * y + m.e,
      y: m.b * x + m.d * y + m.f,
    };
  }

  _renderSelectionOverlay(frame) {
    this.overlayGroup.innerHTML = '';
    const selectedLayers = this.pm.layerManager.getSelectedLayers().filter((l) => !l.hidden);
    if (!selectedLayers.length) return;

    const primary = this.pm.layerManager.getPrimarySelected();
    const gizmoScale = Math.max(0.01, Math.min(40, 1 / Math.max(0.02, this.viewportZoom)));
    const pad = 6 * gizmoScale;
    const handleSize = 14 * gizmoScale;
    const rotHandleR = 8.5 * gizmoScale;

    // Draw selection outlines for all selected layers (including multi-select)
    for (const selLayer of selectedLayers) {
      const el = this._nodeCache.get(selLayer.id);
      if (!el) continue;

      let bbox;
      try {
        bbox = el.getBBox();
      } catch {
        continue;
      }
      if (!bbox || (bbox.width === 0 && bbox.height === 0)) continue;

      const p = this.pm.keyframeEngine.evaluateObject(selLayer, frame);
      const m = this._getLayerSvgMatrix(selLayer.id, selLayer, p, bbox);
      const isPrimary = primary && selLayer.id === primary.id;

      // Expand box slightly in SVG units projected cleanly around local box
      const cNw = this._mapPt(m, bbox.x, bbox.y);
      const cNe = this._mapPt(m, bbox.x + bbox.width, bbox.y);
      const cSe = this._mapPt(m, bbox.x + bbox.width, bbox.y + bbox.height);
      const cSw = this._mapPt(m, bbox.x, bbox.y + bbox.height);

      // Compute outward screen-space pad along top/bottom/left/right edge normals
      const vxTop = cNe.x - cNw.x;
      const vyTop = cNe.y - cNw.y;
      const lenTop = Math.hypot(vxTop, vyTop) || 1;
      const ux = vxTop / lenTop;
      const uy = vyTop / lenTop;

      const vxLeft = cSw.x - cNw.x;
      const vyLeft = cSw.y - cNw.y;
      const lenLeft = Math.hypot(vxLeft, vyLeft) || 1;
      const vx = vxLeft / lenLeft;
      const vy = vyLeft / lenLeft;

      const nw = { x: cNw.x - ux * pad - vx * pad, y: cNw.y - uy * pad - vy * pad };
      const ne = { x: cNe.x + ux * pad - vx * pad, y: cNe.y + uy * pad - vy * pad };
      const se = { x: cSe.x + ux * pad + vx * pad, y: cSe.y + uy * pad + vy * pad };
      const sw = { x: cSw.x - ux * pad + vx * pad, y: cSw.y - uy * pad + vy * pad };

      const g = this._createSvgEl('g');

      g.appendChild(
        this._createSvgEl('polygon', {
          points: `${nw.x},${nw.y} ${ne.x},${ne.y} ${se.x},${se.y} ${sw.x},${sw.y}`,
          fill: isPrimary ? 'none' : 'rgba(56, 189, 248, 0.04)',
          stroke: '#38bdf8',
          'stroke-width': isPrimary ? '2' : '1.5',
          'stroke-dasharray': isPrimary ? '6 4' : '4 4',
          'stroke-opacity': isPrimary ? '1' : '0.8',
          'vector-effect': 'non-scaling-stroke',
          'pointer-events': 'none',
        })
      );

      if (!isPrimary) {
        this.overlayGroup.appendChild(g);
        continue;
      }

      // Primary selection gizmos (rotation stem/handle, corners, pivot)
      const topMid = { x: (nw.x + ne.x) / 2, y: (nw.y + ne.y) / 2 };
      const rotTip = {
        x: topMid.x - vx * (28 * gizmoScale),
        y: topMid.y - vy * (28 * gizmoScale),
      };

      g.appendChild(
        this._createSvgEl('line', {
          x1: topMid.x,
          y1: topMid.y,
          x2: rotTip.x,
          y2: rotTip.y,
          stroke: '#38bdf8',
          'stroke-width': '2',
          'vector-effect': 'non-scaling-stroke',
        })
      );
      g.appendChild(
        this._createSvgEl('circle', {
          cx: rotTip.x,
          cy: rotTip.y,
          r: rotHandleR,
          fill: '#f59e0b',
          stroke: '#0e1014',
          'stroke-width': '2.5',
          'data-gizmo': 'rotate',
          'vector-effect': 'non-scaling-stroke',
          style: 'cursor: grab;',
        })
      );

      const corners = [
        { id: 'nw', pt: nw },
        { id: 'ne', pt: ne },
        { id: 'se', pt: se },
        { id: 'sw', pt: sw },
      ];
      for (const c of corners) {
        g.appendChild(
          this._createSvgEl('rect', {
            x: c.pt.x - handleSize / 2,
            y: c.pt.y - handleSize / 2,
            width: handleSize,
            height: handleSize,
            rx: 2.5 * gizmoScale,
            fill: '#ffffff',
            stroke: '#38bdf8',
            'stroke-width': '2.2',
            'data-gizmo': `scale-${c.id}`,
            'vector-effect': 'non-scaling-stroke',
            style: 'cursor: nwse-resize;',
          })
        );
      }

      // Pivot marker
      const ox = bbox.x + (bbox.width * (p.transformOriginX ?? 50)) / 100;
      const oy = bbox.y + (bbox.height * (p.transformOriginY ?? 50)) / 100;
      const piv = this._mapPt(m, ox, oy);
      g.appendChild(
        this._createSvgEl('circle', {
          cx: piv.x,
          cy: piv.y,
          r: 5.5 * gizmoScale,
          fill: '#0e1014',
          stroke: '#f59e0b',
          'stroke-width': '2.5',
          'vector-effect': 'non-scaling-stroke',
          'pointer-events': 'none',
        })
      );

      // Direct path vertices / control points when path editing is enabled
      if (this.editPathPointsMode && selLayer.type === 'path' && p.d) {
        const parsed = this.pm.interpolationEngine.parsePathToCubics(p.d);
        const pts = [{ kind: 'start', pt: parsed.start }];
        parsed.cubics.forEach((c, idx) => {
          pts.push({ kind: 'c1', idx, pt: c.c1, anchor: idx === 0 ? parsed.start : parsed.cubics[idx - 1].end });
          pts.push({ kind: 'c2', idx, pt: c.c2, anchor: c.end });
          pts.push({ kind: 'end', idx, pt: c.end });
        });

        const ptR = 5.5 * gizmoScale;
        const ptSq = 11 * gizmoScale;
        for (const item of pts) {
          const mp = this._mapPt(m, item.pt[0], item.pt[1]);
          if (item.kind === 'c1' || item.kind === 'c2') {
            const ma = this._mapPt(m, item.anchor[0], item.anchor[1]);
            g.appendChild(
              this._createSvgEl('line', {
                x1: ma.x,
                y1: ma.y,
                x2: mp.x,
                y2: mp.y,
                stroke: '#f59e0b',
                'stroke-width': '1.5',
                'vector-effect': 'non-scaling-stroke',
              })
            );
            g.appendChild(
              this._createSvgEl('circle', {
                cx: mp.x,
                cy: mp.y,
                r: ptR,
                fill: '#f59e0b',
                stroke: '#0e1014',
                'stroke-width': '2',
                'data-path-handle': `${item.kind}:${item.idx}`,
                'vector-effect': 'non-scaling-stroke',
              })
            );
          } else {
            g.appendChild(
              this._createSvgEl('rect', {
                x: mp.x - ptSq / 2,
                y: mp.y - ptSq / 2,
                width: ptSq,
                height: ptSq,
                rx: 2 * gizmoScale,
                fill: '#38bdf8',
                stroke: '#0e1014',
                'stroke-width': '2',
                'data-path-handle': item.kind === 'start' ? 'start:0' : `end:${item.idx}`,
                'vector-effect': 'non-scaling-stroke',
              })
            );
          }
        }
      }

      this.overlayGroup.appendChild(g);
    }
  }

  _renderRichTextLayer(layer, el, cache, p, frame, isStandalone = false) {
    const xVal = p.textXList && p.x === layer.props.x ? p.textXList : (p.x ?? 0);
    const yVal = p.textYList && p.y === layer.props.y ? p.textYList : (p.y ?? 0);
    this._setAttrIfChanged(el, cache, 'x', xVal);
    this._setAttrIfChanged(el, cache, 'y', yVal);
    this._setAttrIfChanged(el, cache, 'dx', p.textDx || '');
    this._setAttrIfChanged(el, cache, 'dy', p.textDy || '');
    this._setAttrIfChanged(el, cache, 'rotate', p.charRotate || '');
    this._setAttrIfChanged(el, cache, 'font-size', p.fontSize ?? 64);
    this._setAttrIfChanged(el, cache, 'font-weight', p.fontWeight ?? 700);
    this._setAttrIfChanged(el, cache, 'font-style', p.fontStyle || 'normal');
    this._setAttrIfChanged(el, cache, 'font-family', fontCompatibilityManager.resolveRenderFont(layer, p.fontFamily));
    this._setAttrIfChanged(el, cache, 'text-decoration', p.textDecoration && p.textDecoration !== 'none' ? p.textDecoration : '');
    this._setAttrIfChanged(el, cache, 'letter-spacing', p.letterSpacing ?? 0);
    this._setAttrIfChanged(el, cache, 'word-spacing', p.wordSpacing ?? 0);
    this._setAttrIfChanged(el, cache, 'text-anchor', p.textAnchor || 'middle');
    this._setAttrIfChanged(el, cache, 'dominant-baseline', p.dominantBaseline && p.dominantBaseline !== 'auto' ? p.dominantBaseline : '');
    this._setAttrIfChanged(el, cache, 'direction', p.direction && p.direction !== 'ltr' ? p.direction : '');
    this._setAttrIfChanged(el, cache, 'writing-mode', p.writingMode && p.writingMode !== 'horizontal-tb' ? p.writingMode : '');
    this._setAttrIfChanged(el, cache, 'xml:space', 'preserve');

    const rawRuns = Array.isArray(p.richRuns) && p.richRuns.length
      ? p.richRuns
      : [createRichRun(p.textContent ?? '')];

    // If a single-run text layer has an animated textContent keyframe, reflect it
    const effectiveRuns = rawRuns.length === 1 && p.textContent !== undefined && p.textContent !== layer.props.textContent
      ? [{ ...rawRuns[0], text: String(p.textContent) }]
      : rawRuns;

    const evalRuns = effectiveRuns.map((run) =>
      evaluateRunAtFrame(layer, run, frame, this.pm.keyframeEngine, p, layer.timing)
    );

    const revealMode = p.textRevealMode || 'none';
    const animUnit = p.textAnimUnit || 'auto';
    const animDirection = p.textAnimDirection || 'up';
    const animEasing = p.textAnimEasing || 'ease-out';
    const isReverse = p.textAnimReverse === true || p.textAnimReverse === 'true' || p.textAnimReverse === 'reversa';
    const cursorStyle = p.textCursor || 'bar';
    const waveFreq = Math.max(0.1, Number(p.textWaveFreq ?? 1) || 1);
    const highlightColor = p.textHighlightColor || '#f59e0b';
    const scatterAmp = Number(p.textCharScatter ?? 0);
    const rotAmp = Number(p.textCharRotateAmp ?? 0);
    const hasEffect = revealMode !== 'none' || scatterAmp !== 0 || rotAmp !== 0;

    let effectiveUnit = 'span';
    if (hasEffect) {
      if (animUnit === 'span' || animUnit === 'word' || animUnit === 'char') {
        effectiveUnit = animUnit;
      } else if (revealMode === 'spans-reveal') {
        effectiveUnit = 'span';
      } else if (revealMode === 'words-reveal' || revealMode === 'karaoke-fill') {
        effectiveUnit = 'word';
      } else {
        effectiveUnit = 'char';
      }
    }

    // Build tokens when typographic effect is active, or direct 1:1 Rich Text tspans otherwise
    let tokens;
    if (!hasEffect || effectiveUnit === 'span') {
      tokens = evalRuns.map((er, idx) => ({ er, text: er.text, runIndex: idx }));
    } else if (effectiveUnit === 'word') {
      tokens = [];
      evalRuns.forEach((er, idx) => {
        const parts = String(er.text || '').match(/\S+\s*|\s+/g) || [er.text || ''];
        for (const pt of parts) tokens.push({ er, text: pt, runIndex: idx });
      });
    } else {
      tokens = [];
      evalRuns.forEach((er, idx) => {
        const chars = Array.from(String(er.text || ''));
        for (const ch of chars) tokens.push({ er, text: ch, runIndex: idx });
      });
    }

    const total = Math.max(1, tokens.length);
    const prog = Math.max(0, Math.min(100, Number(p.textRevealProgress ?? 100))) / 100;
    const stagger = Math.max(0.05, Math.min(0.95, Number(p.textCharStagger ?? 65) / 100));
    const fps = this.pm.config.fps || 60;
    const cursorGlyphMap = { bar: '|', block: '▌', underscore: '_' };
    const cursorGlyph = revealMode === 'typing' && cursorStyle !== 'none' ? (cursorGlyphMap[cursorStyle] || '') : '';
    const visCount = Math.round(prog * total);

    const renderList = [];
    if (cursorGlyph) {
      const insertAt = isReverse ? Math.max(0, total - visCount) : visCount;
      const refRunIdx = Math.min(evalRuns.length - 1, Math.max(0, (tokens[Math.max(0, insertAt - 1)]?.runIndex) || 0));
      const cursorToken = {
        er: evalRuns[refRunIdx] || evalRuns[0],
        text: cursorGlyph,
        runIndex: refRunIdx,
        isCursor: true,
        origIndex: -1,
      };
      for (let i = 0; i <= tokens.length; i++) {
        if (i === insertAt) renderList.push(cursorToken);
        if (i < tokens.length) {
          const t = tokens[i];
          const hidden = isReverse ? i < total - visCount : i >= visCount;
          renderList.push({ ...t, origIndex: i, hiddenByTyping: hidden });
        }
      }
    } else {
      for (let i = 0; i < tokens.length; i++) {
        const hidden = revealMode === 'typing' && (isReverse ? i < total - visCount : i >= visCount);
        renderList.push({ ...tokens[i], origIndex: i, hiddenByTyping: hidden });
      }
    }

    const frameDependent =
      revealMode === 'char-wave' ||
      revealMode === 'glitch-decode' ||
      Boolean(cursorGlyph);

    // Fast signature skip when non-standalone text layer hasn't changed visually
    const textSig = !isStandalone
      ? `${revealMode}|${animUnit}|${animDirection}|${animEasing}|${isReverse ? 1 : 0}|${cursorStyle}|${waveFreq}|${highlightColor}|${prog}|${stagger}|${scatterAmp}|${rotAmp}|${frameDependent ? frame : ''}|${evalRuns
          .map((er) => `${er.id}:${er.text}:${er.fontFamily}:${er.fontSize}:${er.fontWeight}:${er.fontStyle}:${er.textDecoration}:${er.letterSpacing}:${er.wordSpacing}:${er.fillMode}:${er.fill}:${er.fillOpacity}:${er.stroke}:${er.strokeWidth}:${er.strokeOpacity}:${er.opacity}:${er.x}:${er.y}:${er.dx}:${er.dy}:${er.rotate}:${er.dropShadowX}:${er.dropShadowY}:${er.dropShadowBlur}:${er.dropShadowColor}:${this._gradientSig(er)}`)
          .join('||')}`
      : '';

    if (!isStandalone && cache._rtSig === textSig && el.children.length > 0) {
      for (const er of evalRuns) {
        if (er.fillMode === 'gradient' && (er.hasExplicitGradient || p.fillMode === 'gradient')) {
          this._usedDefIds.add(`mvs_grad_${layer.id}_${er.id}`);
        }
        if (er.dropShadowBlur > 0 || er.dropShadowX || er.dropShadowY) {
          this._usedDefIds.add(`mvs_sfilt_${layer.id}_${er.id}`);
        }
      }
      return;
    }

    const reuseExisting = !isStandalone && el.children.length === renderList.length;
    const frag = reuseExisting ? null : document.createDocumentFragment();
    let prevOffsetX = 0;
    let prevOffsetY = 0;

    renderList.forEach((tok, domIdx) => {
      if (isStandalone && tok.hiddenByTyping) return;

      const er = tok.er;
      const attrs = {};
      if (isStandalone && !hasEffect && er.xmlId) attrs.id = er.xmlId;
      else attrs['data-run-id'] = tok.isCursor ? `${er.id}_cursor` : er.id;
      if (tok.hiddenByTyping) attrs.display = 'none';

      attrs['font-family'] = fontCompatibilityManager.resolveRenderFont(layer, er.fontFamily);
      let spanFontSize = er.fontSize;
      let spanLetterSpacing = er.letterSpacing;
      let spanText = tok.text;
      let overrideFill = null;
      let spanAlpha = er.opacity ?? 1;

      attrs['font-weight'] = er.fontWeight;
      attrs['font-style'] = er.fontStyle || 'normal';
      if (er.textDecoration && er.textDecoration !== 'none') attrs['text-decoration'] = er.textDecoration;
      attrs['word-spacing'] = er.wordSpacing;
      if (er.baselineShift) attrs['baseline-shift'] = er.baselineShift;

      if (tok.isCursor) {
        const cursorBlink = (prog > 0.005 && prog < 0.995)
          ? true
          : (Math.floor((frame / Math.max(1, fps)) * 2.4) % 2 === 0);
        spanAlpha = cursorBlink ? (er.opacity ?? 1) : 0;
        overrideFill = highlightColor || er.fill || '#f8fafc';
        if (prevOffsetX !== 0) {
          attrs.dx = Math.round(-prevOffsetX * 100) / 100;
          prevOffsetX = 0;
        }
        if (prevOffsetY !== 0) {
          attrs.dy = Math.round(-prevOffsetY * 100) / 100;
          prevOffsetY = 0;
        }
      } else if (!hasEffect) {
        if (er.x !== '' && er.x !== undefined) attrs.x = er.x;
        if (er.y !== '' && er.y !== undefined) attrs.y = er.y;
        if (er.dx !== '' && er.dx !== undefined) attrs.dx = er.dx;
        if (er.dy !== '' && er.dy !== undefined) attrs.dy = er.dy;
        if (er.rotate !== '' && er.rotate !== undefined) attrs.rotate = er.rotate;
      } else if (!tok.hiddenByTyping) {
        const i = tok.origIndex;
        const staggerIdx = isReverse ? (total - 1 - i) : i;
        let rawU = 1;
        if (revealMode === 'typing') {
          rawU = 1;
        } else if (prog <= 0.001) {
          rawU = 0;
        } else if (prog >= 0.999) {
          rawU = 1;
        } else {
          const s = (staggerIdx / total) * stagger;
          const w = Math.max(0.05, 1 - stagger);
          rawU = Math.max(0, Math.min(1, (prog - s) / w));
        }

        const easedU = evaluateTextUnitEasing(rawU, animEasing);
        const alphaU = Math.max(0, Math.min(1, easedU));

        let dirX = 0;
        let dirY = 1;
        if (animDirection === 'down') {
          dirX = 0;
          dirY = -1;
        } else if (animDirection === 'left') {
          dirX = 1;
          dirY = 0;
        } else if (animDirection === 'right') {
          dirX = -1;
          dirY = 0;
        } else if (animDirection === 'alternate') {
          dirX = 0;
          dirY = i % 2 === 0 ? 1 : -1;
        }

        let targetX = 0;
        let targetY = 0;
        let rotDeg = 0;

        if (revealMode === 'char-wave') {
          const phase = (frame / fps) * Math.PI * 2 * waveFreq + staggerIdx * 0.55;
          const amp = scatterAmp !== 0 ? scatterAmp : 18;
          if (animDirection === 'left' || animDirection === 'right') {
            targetX = Math.sin(phase) * amp * rawU;
          } else {
            targetY = Math.sin(phase) * amp * rawU;
          }
          rotDeg = Math.cos(phase) * rotAmp * rawU;
        } else if (revealMode === 'pop-bounce') {
          let scaleFactor = easedU;
          if (animEasing === 'ease-out' || animEasing === 'linear') {
            scaleFactor = rawU <= 0.001 ? 0.01 : easedU + Math.sin(rawU * Math.PI) * 0.24;
          }
          spanFontSize = Math.max(1, er.fontSize * Math.max(0.01, scaleFactor));
          targetX = dirX * (1 - easedU) * scatterAmp;
          targetY = dirY * (1 - easedU) * scatterAmp;
          rotDeg = (1 - easedU) * rotAmp;
          spanAlpha = (er.opacity ?? 1) * Math.max(0, Math.min(1, rawU * 2.4));
        } else if (revealMode === 'blur-tracking') {
          const extraTrack = (1 - easedU) * (scatterAmp !== 0 ? Math.abs(scatterAmp) : 24);
          spanLetterSpacing = (Number(er.letterSpacing) || 0) + extraTrack;
          spanFontSize = Math.max(1, er.fontSize * (1 + (1 - easedU) * 0.32));
          targetX = dirX * (1 - easedU) * (scatterAmp !== 0 ? scatterAmp * 0.45 : 0);
          targetY = dirY * (1 - easedU) * (scatterAmp !== 0 ? scatterAmp * 0.45 : 10);
          rotDeg = (1 - easedU) * rotAmp;
          spanAlpha = (er.opacity ?? 1) * alphaU;
        } else if (revealMode === 'glitch-decode') {
          if (prog > 0.001 && prog < 0.999) {
            spanText = scrambleTextDeterministic(tok.text, i, frame, rawU);
            if (rawU > 0.02 && rawU < 0.92) {
              const jitterAmp = scatterAmp !== 0 ? Math.abs(scatterAmp) * 0.35 : 8;
              const h1 = Math.sin((i + 1) * 12.9898 + frame * 78.233) * 43758.5453;
              const h2 = Math.sin((i + 1) * 93.9898 + frame * 37.719) * 24634.6345;
              const r1 = (h1 - Math.floor(h1)) * 2 - 1;
              const r2 = (h2 - Math.floor(h2)) * 2 - 1;
              targetX = r1 * jitterAmp;
              targetY = r2 * jitterAmp * 0.6;
              rotDeg = r1 * (rotAmp !== 0 ? rotAmp : 12);
            }
          }
          spanAlpha = (er.opacity ?? 1) * (rawU <= 0.001 ? 0 : Math.min(1, 0.35 + rawU * 0.65));
        } else if (revealMode === 'karaoke-fill') {
          const sweepPos = prog * (total + 1) - 0.5;
          const sung = prog <= 0.001 ? 0 : prog >= 0.999 ? 1 : Math.max(0, Math.min(1, sweepPos - staggerIdx + 0.5));
          const dist = Math.abs(sweepPos - staggerIdx);
          const env = prog <= 0.001 || prog >= 0.999 ? 0 : Math.min(1, prog * 10) * Math.min(1, (1 - prog) * 10);
          const activePeak = dist < 1.3 ? Math.exp(-dist * dist * 1.4) * env : 0;
          const mix = Math.max(sung, activePeak);
          if (mix > 0.001 && (er.fillMode === 'solid' || !er.fillMode)) {
            const baseRgb = parseColorToRgb(er.fill || '#f8fafc');
            const hiRgb = parseColorToRgb(highlightColor);
            overrideFill = rgbToHex(
              baseRgb.r + (hiRgb.r - baseRgb.r) * mix,
              baseRgb.g + (hiRgb.g - baseRgb.g) * mix,
              baseRgb.b + (hiRgb.b - baseRgb.b) * mix
            );
          }
          spanFontSize = Math.max(1, er.fontSize * (1 + activePeak * 0.14));
          targetY = -activePeak * (scatterAmp !== 0 ? Math.abs(scatterAmp) * 0.5 : 10);
          rotDeg = activePeak * rotAmp;
        } else {
          const defaultSlide = (revealMode === 'chars-slide' || revealMode === 'words-reveal' || revealMode === 'spans-reveal') ? 32 : 0;
          const slideAmp = scatterAmp !== 0 ? scatterAmp : defaultSlide;
          targetX = dirX * (1 - easedU) * slideAmp;
          targetY = dirY * (1 - easedU) * slideAmp;
          rotDeg = (1 - easedU) * rotAmp;
          spanAlpha = (er.opacity ?? 1) * alphaU;
        }

        const snappedX = Math.round(targetX * 100) / 100;
        const deltaDx = Math.round((snappedX - prevOffsetX) * 100) / 100;
        prevOffsetX = snappedX;
        if (deltaDx !== 0) attrs.dx = deltaDx;

        const snappedY = Math.round(targetY * 100) / 100;
        const deltaDy = Math.round((snappedY - prevOffsetY) * 100) / 100;
        prevOffsetY = snappedY;
        if (deltaDy !== 0) attrs.dy = deltaDy;

        if (Math.abs(rotDeg) > 0.05) attrs.rotate = Math.round(rotDeg * 10) / 10;
      }

      attrs['font-size'] = Math.round(spanFontSize * 100) / 100;
      attrs['letter-spacing'] = Math.round(spanLetterSpacing * 100) / 100;

      // Fill / Gradient per span
      if (overrideFill) {
        attrs.fill = overrideFill;
      } else if (er.fillMode === 'none') {
        attrs.fill = 'none';
      } else if (er.fillMode === 'gradient' && (er.hasExplicitGradient || p.fillMode === 'gradient')) {
        const gradId = `mvs_grad_${layer.id}_${er.id}`;
        if (isStandalone) {
          const escSel = (s) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : String(s).replace(/([^\w-])/g, '\\$1'));
          if (!this.defsEl.querySelector(`#${escSel(gradId)}`)) {
            this.defsEl.appendChild(this._buildGradientDef(gradId, er));
          }
        } else {
          this._ensureGradientDef(gradId, er);
        }
        attrs.fill = `url(#${gradId})`;
      } else if (er.fillMode === 'solid') {
        attrs.fill = er.fill || '#f8fafc';
      }

      attrs['fill-opacity'] = this._clampUnit(er.fillOpacity * spanAlpha, 1);
      attrs.stroke = er.stroke || 'none';
      attrs['stroke-width'] = this._cleanNum(Math.max(0, er.strokeWidth ?? 0), 3);
      attrs['stroke-opacity'] = this._clampUnit(er.strokeOpacity * spanAlpha, 1);

      const sBlur = this._cleanNum(Math.max(0, er.dropShadowBlur || 0), 2);
      const sDx = this._cleanNum(er.dropShadowX || 0, 2);
      const sDy = this._cleanNum(er.dropShadowY || 0, 2);
      if (sBlur > 0 || sDx || sDy) {
        const filtId = `mvs_sfilt_${layer.id}_${er.id}`;
        const fColor = er.dropShadowColor || 'rgba(0,0,0,0.55)';
        const fSig = `sfilt:${sDx}|${sDy}|${sBlur}|${fColor}`;
        const stdDev = Math.max(0, sBlur / 2);
        const buildFilt = () => {
          const fEl = this._createSvgEl('filter', { id: filtId, x: '-40%', y: '-40%', width: '180%', height: '180%' });
          fEl.appendChild(
            this._createSvgEl('feDropShadow', {
              dx: sDx,
              dy: sDy,
              stdDeviation: stdDev,
              'flood-color': fColor,
            })
          );
          return fEl;
        };
        const updateFiltInPlace = (fEl) => {
          if (fEl.tagName?.toLowerCase() !== 'filter' || fEl.children.length !== 1) return false;
          const ds = fEl.children[0];
          if (ds.tagName?.toLowerCase() !== 'fedropshadow') return false;
          this._setDirectAttrIfChanged(ds, 'dx', String(sDx));
          this._setDirectAttrIfChanged(ds, 'dy', String(sDy));
          this._setDirectAttrIfChanged(ds, 'stdDeviation', String(stdDev));
          this._setDirectAttrIfChanged(ds, 'flood-color', fColor);
          return true;
        };
        if (isStandalone) {
          const escSel = (s) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : String(s).replace(/([^\w-])/g, '\\$1'));
          if (!this.defsEl.querySelector(`#${escSel(filtId)}`)) {
            this.defsEl.appendChild(buildFilt());
          }
        } else {
          this._ensureDef(filtId, fSig, buildFilt, updateFiltInPlace);
        }
        attrs.filter = `url(#${filtId})`;
      }

      if (er.unsupportedAttrs) {
        for (const [ak, av] of Object.entries(er.unsupportedAttrs)) {
          if (!(ak in attrs)) attrs[ak] = av;
        }
      }

      if (reuseExisting) {
        const existingSpan = el.children[domIdx];
        const optAttrs = ['display', 'text-decoration', 'baseline-shift', 'x', 'y', 'dx', 'dy', 'rotate', 'filter', 'fill'];
        for (const optKey of optAttrs) {
          if (!(optKey in attrs) && existingSpan.getAttribute(optKey) !== null) {
            existingSpan.removeAttribute(optKey);
          }
        }
        for (const [k, v] of Object.entries(attrs)) {
          const sv = String(v);
          if (existingSpan.getAttribute(k) !== sv) existingSpan.setAttribute(k, sv);
        }
        if (existingSpan.textContent !== spanText) existingSpan.textContent = spanText;
      } else {
        const tspan = this._createSvgEl('tspan', attrs);
        tspan.textContent = spanText;
        frag.appendChild(tspan);
      }
    });

    if (!reuseExisting) {
      el.innerHTML = '';
      el.appendChild(frag);
    }
    if (!isStandalone) cache._rtSig = textSig;
  }

  /**
   * Build a completely self-contained SVG string for deterministic frame rendering or file export.
   */
  buildStandaloneSVG(frame, { width = null, height = null, includeBackground = true } = {}) {
    const cfg = this.pm.config;
    const outW = width || cfg.width;
    const outH = height || cfg.height;

    const svg = this._createSvgEl('svg', {
      xmlns: SVG_NS,
      width: outW,
      height: outH,
      viewBox: `0 0 ${cfg.width} ${cfg.height}`,
    });
    const defs = this._createSvgEl('defs');
    if (fontCompatibilityManager.customFonts.length > 0) {
      const styleEl = this._createSvgEl('style');
      styleEl.textContent = fontCompatibilityManager.customFonts
        .filter((f) => f.dataUrl)
        .map((f) => `@font-face { font-family: "${f.family.replace(/"/g, '\\"')}"; src: url("${f.dataUrl}"); }`)
        .join('\n');
      defs.appendChild(styleEl);
    }
    const bgG = this._createSvgEl('g');
    const sceneG = this._createSvgEl('g');
    svg.append(defs, bgG, sceneG);

    const prevDefs = this.defsEl;
    const prevBg = this.bgGroup;
    this.defsEl = defs;
    this.bgGroup = bgG;

    if (includeBackground) {
      this._renderBackground(frame, true);
    }

    const renderList = (layers, container) => {
      for (const layer of layers) {
        if (layer.hidden) continue;
        const tag = layer.type === 'group' ? 'g' : layer.type;
        const el = this._createSvgEl(tag, { id: layer.id });
        this._applyLayerProps(layer, el, { _isStandalone: true }, frame);
        container.appendChild(el);
        if (layer.type === 'group' && layer.children?.length) {
          renderList(layer.children, el);
        }
      }
    };
    renderList(this.pm.layerManager.layers, sceneG);

    this.defsEl = prevDefs;
    this.bgGroup = prevBg;

    return new XMLSerializer().serializeToString(svg);
  }
}
