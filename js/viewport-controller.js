/**
 * ViewportController & Vector Selection Geometry Engine
 * Pure Vanilla JS module handling:
 * - Free continuous canvas zoom (2% .. 10,000%) centered on cursor or pinch midpoint
 * - Free canvas pan (two-finger drag, middle-mouse drag, Hand tool) without altering objects
 * - Exact screen <-> SVG coordinate conversion at any zoom/pan level
 * - Fit Artboard, Fit All Objects, Fit Selected Object, and Zoom 100%
 * - Multi-touch Pointer Events gesture arbitration with pointer capture
 * - Overlapping object hit-testing, Marquee rectangle selection, and Freeform Lasso selection
 *   with 'contains' and 'intersects' geometric modes for transformed/grouped SVG objects
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export const MIN_ZOOM = 0.02; // 2%
export const MAX_ZOOM = 100;  // 10000%

export function clampZoom(z) {
  if (!Number.isFinite(z)) return 1;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

export function pointInPolygon(pt, poly) {
  if (!poly || poly.length < 3) return false;
  const [px, py] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function segmentsIntersect(a, b, c, d) {
  const ccw = (p1, p2, p3) => (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
  const d1 = ccw(c, d, a);
  const d2 = ccw(c, d, b);
  const d3 = ccw(a, b, c);
  const d4 = ccw(a, b, d);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (p, q, r) =>
    q[0] <= Math.max(p[0], r[0]) + 1e-6 &&
    q[0] >= Math.min(p[0], r[0]) - 1e-6 &&
    q[1] <= Math.max(p[1], r[1]) + 1e-6 &&
    q[1] >= Math.min(p[1], r[1]) - 1e-6;
  if (Math.abs(d1) < 1e-6 && onSeg(c, a, d)) return true;
  if (Math.abs(d2) < 1e-6 && onSeg(c, b, d)) return true;
  if (Math.abs(d3) < 1e-6 && onSeg(a, c, b)) return true;
  if (Math.abs(d4) < 1e-6 && onSeg(a, d, b)) return true;
  return false;
}

export function polygonsIntersect(polyA, polyB) {
  if (!polyA?.length || !polyB?.length) return false;
  for (const pt of polyA) {
    if (pointInPolygon(pt, polyB)) return true;
  }
  for (const pt of polyB) {
    if (pointInPolygon(pt, polyA)) return true;
  }
  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

export function polygonContainsPolygon(outerPoly, innerPoly) {
  if (!outerPoly || outerPoly.length < 3 || !innerPoly || innerPoly.length < 3) return false;
  for (let i = 0; i < innerPoly.length; i++) {
    const p1 = innerPoly[i];
    const p2 = innerPoly[(i + 1) % innerPoly.length];
    if (!pointInPolygon(p1, outerPoly)) return false;
    const mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    if (!pointInPolygon(mid, outerPoly)) return false;
    for (let j = 0; j < outerPoly.length; j++) {
      const q1 = outerPoly[j];
      const q2 = outerPoly[(j + 1) % outerPoly.length];
      if (segmentsIntersect(p1, p2, q1, q2)) return false;
    }
  }
  return true;
}

export function boxToQuad(box) {
  return [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x + box.width, box.y + box.height],
    [box.x, box.y + box.height],
  ];
}

export function quadToAabb(quad) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of quad) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

export function evaluateAffineFromProps(p, box) {
  const tx = p.translateX || 0;
  const ty = p.translateY || 0;
  const rot = ((p.rotate || 0) * Math.PI) / 180;
  const sx = p.scaleX ?? 1;
  const sy = p.scaleY ?? 1;
  const kx = Math.tan(((p.skewX || 0) * Math.PI) / 180);
  const ky = Math.tan(((p.skewY || 0) * Math.PI) / 180);
  const ox = box.x + (box.width * (p.transformOriginX ?? 50)) / 100;
  const oy = box.y + (box.height * (p.transformOriginY ?? 50)) / 100;

  const mul = (m1, m2) => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];

  let m = [1, 0, 0, 1, tx, ty];
  if (p.rotate || sx !== 1 || sy !== 1 || p.skewX || p.skewY) {
    m = mul(m, [1, 0, 0, 1, ox, oy]);
    if (p.rotate) m = mul(m, [Math.cos(rot), Math.sin(rot), -Math.sin(rot), Math.cos(rot), 0, 0]);
    if (p.skewX) m = mul(m, [1, 0, kx, 1, 0, 0]);
    if (p.skewY) m = mul(m, [1, ky, 0, 1, 0, 0]);
    if (sx !== 1 || sy !== 1) m = mul(m, [sx, 0, 0, sy, 0, 0]);
    m = mul(m, [1, 0, 0, 1, -ox, -oy]);
  }
  return m;
}

export function applyMatrixToPoint(m, pt) {
  return [m[0] * pt[0] + m[2] * pt[1] + m[4], m[1] * pt[0] + m[3] * pt[1] + m[5]];
}

export class ViewportController {
  constructor({ projectManager, svgRenderer, onChange } = {}) {
    this.pm = projectManager;
    this.renderer = svgRenderer;
    this.onChange = onChange;

    // Camera transform in viewport pixels:
    // screenX = panX + svgX * zoom
    // screenY = panY + svgY * zoom
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;

    // Active tool & selection modifiers
    this.tool = 'pointer'; // 'pointer' | 'hand' | 'zoom' | 'marquee' | 'lasso' | 'eyedropper'
    this.zoomDirection = 'in'; // 'in' | 'out'
    this.selectionMode = 'intersects'; // 'contains' | 'intersects'
    this.selectionOp = 'replace'; // 'replace' | 'add' | 'remove'

    this.viewportEl = null;
    this.transformEl = null;
    this.svgEl = null;
    this._overlaySvg = null;

    // Last overlap cycle tracking
    this.lastOverlapHits = [];
    this._lastTapScreen = null;
    this._lastViewportSize = null;
    this._cachedVpSize = null;
    this._lastAppliedCfgW = null;
    this._lastAppliedCfgH = null;
    this._lastOverlayW = null;
    this._lastOverlayH = null;
    this._resizeObserver = null;
    this._pendingOverlayRaf = null;
  }

  mount({ viewportEl, transformEl, svgEl }) {
    this.viewportEl = viewportEl;
    this.transformEl = transformEl;
    this.svgEl = svgEl;
    this._ensureTransientOverlay();
    this._updateCachedViewportSize();
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (typeof ResizeObserver !== 'undefined' && this.viewportEl) {
      this._resizeObserver = new ResizeObserver(() => {
        this.handleViewportResize();
      });
      this._resizeObserver.observe(this.viewportEl);
    }
    this.applyTransform();
  }

  _ensureTransientOverlay() {
    if (!this.viewportEl || typeof document === 'undefined') return;
    if (this._overlaySvg && this._overlaySvg.parentNode === this.viewportEl) return;
    const existing = this.viewportEl.querySelector('#mvs-interaction-overlay');
    if (existing) {
      this._overlaySvg = existing;
      return;
    }
    const ov = document.createElementNS(SVG_NS, 'svg');
    ov.setAttribute('id', 'mvs-interaction-overlay');
    ov.setAttribute('class', 'mvs-interaction-overlay');
    ov.setAttribute('aria-hidden', 'true');
    this.viewportEl.appendChild(ov);
    this._overlaySvg = ov;
  }

  setTool(tool) {
    this.tool = tool;
    this.clearTransientShape();
    this.onChange?.({ type: 'tool', tool });
  }

  setSelectionMode(mode) {
    this.selectionMode = mode === 'contains' ? 'contains' : 'intersects';
    this.onChange?.({ type: 'selection-mode', mode: this.selectionMode });
  }

  setSelectionOp(op) {
    this.selectionOp = ['replace', 'add', 'remove'].includes(op) ? op : 'replace';
    this.onChange?.({ type: 'selection-op', op: this.selectionOp });
  }

  setZoomDirection(dir) {
    this.zoomDirection = dir === 'out' ? 'out' : 'in';
    this.onChange?.({ type: 'zoom-dir', dir: this.zoomDirection });
  }

  _updateCachedViewportSize() {
    if (!this.viewportEl) {
      this._cachedVpSize = { width: 390, height: 420, left: 0, top: 0 };
      return this._cachedVpSize;
    }
    const r = this.viewportEl.getBoundingClientRect();
    this._cachedVpSize = {
      width: r.width || 390,
      height: r.height || 420,
      left: r.left || 0,
      top: r.top || 0,
    };
    return this._cachedVpSize;
  }

  getViewportSize(forceRefresh = false) {
    if (!this.viewportEl) return { width: 390, height: 420, left: 0, top: 0 };
    if (!forceRefresh && this._cachedVpSize) {
      return this._cachedVpSize;
    }
    return this._updateCachedViewportSize();
  }

  applyTransform() {
    if (!this.transformEl) return;
    const cfg = this.pm.config;
    if (this._lastAppliedCfgW !== cfg.width || this._lastAppliedCfgH !== cfg.height) {
      this.transformEl.style.width = `${cfg.width}px`;
      this.transformEl.style.height = `${cfg.height}px`;
      this.transformEl.style.transformOrigin = '0 0';
      this._lastAppliedCfgW = cfg.width;
      this._lastAppliedCfgH = cfg.height;
    }
    const nextTransform = `translate(${this.panX.toFixed(2)}px, ${this.panY.toFixed(2)}px) scale(${this.zoom})`;
    if (this.transformEl.style.transform !== nextTransform) {
      this.transformEl.style.transform = nextTransform;
    }

    if (this._overlaySvg) {
      const vp = this.getViewportSize();
      const vw = Math.max(1, vp.width);
      const vh = Math.max(1, vp.height);
      if (this._lastOverlayW !== vw || this._lastOverlayH !== vh) {
        this._overlaySvg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
        this._lastOverlayW = vw;
        this._lastOverlayH = vh;
      }
    }

    this.renderer?.setViewportZoom?.(this.zoom);
  }

  /**
   * Preserve center SVG coordinate when the viewport container resizes (e.g. timeline drag).
   */
  handleViewportResize() {
    const vp = this._updateCachedViewportSize();
    if (!this._lastViewportSize) {
      this._lastViewportSize = { width: vp.width, height: vp.height };
      this.applyTransform();
      return;
    }
    const dx = (vp.width - this._lastViewportSize.width) / 2;
    const dy = (vp.height - this._lastViewportSize.height) / 2;
    if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) {
      this.panX += dx;
      this.panY += dy;
      this._lastViewportSize = { width: vp.width, height: vp.height };
      this.applyTransform();
    } else if (this._overlaySvg) {
      const vw = Math.max(1, vp.width);
      const vh = Math.max(1, vp.height);
      if (this._lastOverlayW !== vw || this._lastOverlayH !== vh) {
        this._overlaySvg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
        this._lastOverlayW = vw;
        this._lastOverlayH = vh;
      }
    }
  }

  getZoomPercentLabel() {
    const pct = this.zoom * 100;
    if (pct >= 10) return `${Math.round(pct)}%`;
    return `${pct.toFixed(1)}%`;
  }

  screenToSvg(clientX, clientY) {
    if (this.svgEl && typeof this.svgEl.getScreenCTM === 'function') {
      try {
        const ctm = this.svgEl.getScreenCTM();
        if (ctm && Math.abs(ctm.a) > 1e-9 && Math.abs(ctm.d) > 1e-9) {
          const pt = this.svgEl.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          const out = pt.matrixTransform(ctm.inverse());
          return { x: out.x, y: out.y };
        }
      } catch {
        // fallback to analytical inverse below
      }
    }
    const vp = this.getViewportSize();
    return {
      x: (clientX - vp.left - this.panX) / this.zoom,
      y: (clientY - vp.top - this.panY) / this.zoom,
    };
  }

  svgToViewport(vx, vy) {
    return {
      x: this.panX + vx * this.zoom,
      y: this.panY + vy * this.zoom,
    };
  }

  _scheduleSelectionOverlay() {
    if (!this.renderer?.renderSelectionOnly) return;
    if (typeof requestAnimationFrame !== 'function') {
      this.renderer.renderSelectionOnly(this.pm.currentFrame);
      return;
    }
    if (this._pendingOverlayRaf) return;
    this._pendingOverlayRaf = requestAnimationFrame(() => {
      this._pendingOverlayRaf = null;
      this.renderer?.renderSelectionOnly?.(this.pm.currentFrame);
    });
  }

  /**
   * Zoom camera while keeping `anchorVp` (viewport-local x/y) locked to the exact same SVG coordinate.
   */
  zoomTo(targetZoom, anchorVp = null, renderOverlay = true) {
    const nextZoom = clampZoom(targetZoom);
    const vp = this.getViewportSize();
    const ax = anchorVp ? anchorVp.x : vp.width / 2;
    const ay = anchorVp ? anchorVp.y : vp.height / 2;

    const svgX = (ax - this.panX) / this.zoom;
    const svgY = (ay - this.panY) / this.zoom;

    this.zoom = nextZoom;
    this.panX = ax - svgX * nextZoom;
    this.panY = ay - svgY * nextZoom;
    this._lastViewportSize = { width: vp.width, height: vp.height };

    this.applyTransform();
    if (renderOverlay) this._scheduleSelectionOverlay();
    this.onChange?.({ type: 'zoom', zoom: this.zoom });
  }

  zoomBy(factor, anchorVp = null) {
    this.zoomTo(this.zoom * factor, anchorVp);
  }

  panBy(dxScreen, dyScreen) {
    this.panX += dxScreen;
    this.panY += dyScreen;
    this.applyTransform();
    this.onChange?.({ type: 'pan', panX: this.panX, panY: this.panY });
  }

  fitBox(box, paddingPx = 36) {
    if (!box || box.width <= 0 || box.height <= 0) {
      return this.fitArtboard();
    }
    const vp = this.getViewportSize();
    const availW = Math.max(80, vp.width - paddingPx * 2);
    const availH = Math.max(80, vp.height - paddingPx * 2);
    const nextZoom = clampZoom(Math.min(availW / box.width, availH / box.height));
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    this.zoom = nextZoom;
    this.panX = vp.width / 2 - cx * nextZoom;
    this.panY = vp.height / 2 - cy * nextZoom;
    this._lastViewportSize = { width: vp.width, height: vp.height };

    this.applyTransform();
    this.renderer?.renderSelectionOnly?.(this.pm.currentFrame);
    this.onChange?.({ type: 'zoom', zoom: this.zoom });
  }

  fitArtboard() {
    const cfg = this.pm.config;
    this.fitBox({ x: 0, y: 0, width: cfg.width, height: cfg.height }, 26);
  }

  zoom100() {
    const vp = this.getViewportSize();
    const cfg = this.pm.config;
    this.zoom = 1;
    this.panX = vp.width / 2 - (cfg.width / 2) * this.zoom;
    this.panY = vp.height / 2 - (cfg.height / 2) * this.zoom;
    this._lastViewportSize = { width: vp.width, height: vp.height };
    this.applyTransform();
    this.renderer?.renderSelectionOnly?.(this.pm.currentFrame);
    this.onChange?.({ type: 'zoom', zoom: this.zoom });
  }

  fitAllObjects() {
    const all = this.pm.layerManager.flattenAll().filter((l) => !l.hidden && l.type !== 'group');
    const box = this._computeUnionBox(all);
    if (box) this.fitBox(box, 42);
    else this.fitArtboard();
  }

  fitSelectedObjects() {
    const sel = this.pm.layerManager.getSelectedLayers().filter((l) => !l.hidden);
    const box = this._computeUnionBox(sel);
    if (box) this.fitBox(box, 48);
    else this.fitAllObjects();
  }

  _computeUnionBox(layers) {
    if (!layers || !layers.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const frame = this.pm.currentFrame;

    for (const l of layers) {
      const quad = this.getLayerCompositionQuad(l, frame);
      if (!quad) continue;
      for (const [x, y] of quad) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (!Number.isFinite(minX)) return null;
    return {
      x: minX,
      y: minY,
      width: Math.max(12, maxX - minX),
      height: Math.max(12, maxY - minY),
    };
  }

  /**
   * Compute a layer's 4 bounding box corners in root SVG composition coordinates,
   * accounting accurately for DOM transforms, parent groups, and nested elements.
   */
  getLayerCompositionQuad(layer, frame, parentMatrix = [1, 0, 0, 1, 0, 0]) {
    if (!layer || layer.hidden) return null;

    if (typeof document !== 'undefined' && this.svgEl && this.renderer?._nodeCache) {
      const el = this.renderer._nodeCache.get(layer.id);
      if (el && typeof el.getBBox === 'function' && typeof el.getCTM === 'function') {
        try {
          const bbox = el.getBBox();
          const elCtm = el.getCTM();
          const rootCtm = this.svgEl.getCTM?.() || this.svgEl.getScreenCTM?.();
          if (bbox && elCtm && rootCtm && (bbox.width > 0 || bbox.height > 0)) {
            const rel = rootCtm.inverse().multiply(elCtm);
            const m = [rel.a, rel.b, rel.c, rel.d, rel.e, rel.f];
            return boxToQuad(bbox).map((pt) => applyMatrixToPoint(m, pt));
          }
        } catch {
          // Fallback to analytical evaluation
        }
      }
    }

    // Analytical fallback (used for Node unit tests or unmounted layers)
    const p = this.pm.keyframeEngine.evaluateObject(layer, frame);
    if (layer.type === 'group') {
      const children = layer.children || [];
      const allQuads = [];
      const selfM = evaluateAffineFromProps(p, { x: 0, y: 0, width: this.pm.config.width, height: this.pm.config.height });
      const combinedM = [
        parentMatrix[0] * selfM[0] + parentMatrix[2] * selfM[1],
        parentMatrix[1] * selfM[0] + parentMatrix[3] * selfM[1],
        parentMatrix[0] * selfM[2] + parentMatrix[2] * selfM[3],
        parentMatrix[1] * selfM[2] + parentMatrix[3] * selfM[3],
        parentMatrix[0] * selfM[4] + parentMatrix[2] * selfM[5] + parentMatrix[4],
        parentMatrix[1] * selfM[4] + parentMatrix[3] * selfM[5] + parentMatrix[5],
      ];
      for (const c of children) {
        const q = this.getLayerCompositionQuad(c, frame, combinedM);
        if (q) allQuads.push(...q);
      }
      if (!allQuads.length) return null;
      return boxToQuad(quadToAabb(allQuads));
    }

    const box = this.renderer?._estimateBox?.(layer.type, p) || { x: p.x || 0, y: p.y || 0, width: p.width || 100, height: p.height || 100 };
    const selfM = evaluateAffineFromProps(p, box);
    const combinedM = [
      parentMatrix[0] * selfM[0] + parentMatrix[2] * selfM[1],
      parentMatrix[1] * selfM[0] + parentMatrix[3] * selfM[1],
      parentMatrix[0] * selfM[2] + parentMatrix[2] * selfM[3],
      parentMatrix[1] * selfM[2] + parentMatrix[3] * selfM[3],
      parentMatrix[0] * selfM[4] + parentMatrix[2] * selfM[5] + parentMatrix[4],
      parentMatrix[1] * selfM[4] + parentMatrix[3] * selfM[5] + parentMatrix[5],
    ];
    return boxToQuad(box).map((pt) => applyMatrixToPoint(combinedM, pt));
  }

  /**
   * Collect selectable candidate layers in document order.
   * For expanded groups, returns child drawables; for collapsed groups, tests the group directly.
   */
  getSelectableCandidates() {
    const out = [];
    const walk = (list, parentMatrix = [1, 0, 0, 1, 0, 0]) => {
      for (const layer of list) {
        if (layer.hidden) continue;
        if (layer.type === 'group') {
          if (!layer.expanded || !layer.children?.length) {
            out.push({ layer, parentMatrix });
          } else {
            const p = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);
            const gM = evaluateAffineFromProps(p, { x: 0, y: 0, width: this.pm.config.width, height: this.pm.config.height });
            const nextM = [
              parentMatrix[0] * gM[0] + parentMatrix[2] * gM[1],
              parentMatrix[1] * gM[0] + parentMatrix[3] * gM[1],
              parentMatrix[0] * gM[2] + parentMatrix[2] * gM[3],
              parentMatrix[1] * gM[2] + parentMatrix[3] * gM[3],
              parentMatrix[0] * gM[4] + parentMatrix[2] * gM[5] + parentMatrix[4],
              parentMatrix[1] * gM[4] + parentMatrix[3] * gM[5] + parentMatrix[5],
            ];
            walk(layer.children, nextM);
          }
        } else {
          out.push({ layer, parentMatrix });
        }
      }
    };
    walk(this.pm.layerManager.layers);
    return out;
  }

  /**
   * Find ALL overlapping layers under (clientX, clientY) from frontmost to backmost.
   * Includes ancestor groups so users can select nested elements or their enclosing group.
   */
  hitTestOverlappingAt(clientX, clientY) {
    const hits = [];
    const seenIds = new Set();
    const pushLayer = (layer) => {
      if (!layer || layer.hidden || seenIds.has(layer.id)) return;
      seenIds.add(layer.id);
      hits.push(layer);
    };

    if (typeof document !== 'undefined' && typeof document.elementsFromPoint === 'function') {
      const domStack = document.elementsFromPoint(clientX, clientY);
      for (const node of domStack) {
        let cur = node;
        while (cur && cur !== this.svgEl) {
          const lid = cur.getAttribute?.('data-layer-id');
          if (lid) {
            pushLayer(this.pm.layerManager.findLayer(lid));
          }
          cur = cur.parentElement;
        }
      }
    }

    // Geometric hit-test fallback (catches thin strokes, transparent interiors, and works in headless tests)
    const svgPt = this.screenToSvg(clientX, clientY);
    const frame = this.pm.currentFrame;
    const candidates = this.getSelectableCandidates().reverse(); // frontmost first
    for (const { layer, parentMatrix } of candidates) {
      if (seenIds.has(layer.id)) continue;
      const quad = this.getLayerCompositionQuad(layer, frame, parentMatrix);
      if (quad && pointInPolygon([svgPt.x, svgPt.y], quad)) {
        pushLayer(layer);
      }
    }

    this.lastOverlapHits = hits;
    return hits;
  }

  pickNextOverlappingLayer(clientX, clientY) {
    const hits = this.hitTestOverlappingAt(clientX, clientY);
    if (!hits.length) {
      this._lastTapScreen = null;
      return null;
    }

    const primaryId = this.pm.layerManager.primarySelectedId;
    const sameSpot =
      this._lastTapScreen &&
      Math.hypot(clientX - this._lastTapScreen.x, clientY - this._lastTapScreen.y) < 12;

    this._lastTapScreen = { x: clientX, y: clientY };

    if (sameSpot && hits.length > 1) {
      const idx = hits.findIndex((l) => l.id === primaryId);
      if (idx >= 0) {
        return hits[(idx + 1) % hits.length];
      }
    }
    return hits[0];
  }

  /**
   * Apply region selection (either Marquee rectangle or closed Lasso polygon) in SVG coordinates.
   */
  applyPolygonSelection(polySvg, { mode = this.selectionMode, op = this.selectionOp } = {}) {
    if (!polySvg || polySvg.length < 3) return [];
    const frame = this.pm.currentFrame;
    const candidates = this.getSelectableCandidates();
    const matched = [];

    for (const { layer, parentMatrix } of candidates) {
      const quad = this.getLayerCompositionQuad(layer, frame, parentMatrix);
      if (!quad) continue;
      const isMatch =
        mode === 'contains'
          ? polygonContainsPolygon(polySvg, quad)
          : polygonsIntersect(polySvg, quad);
      if (isMatch) matched.push(layer);
    }

    const lm = this.pm.layerManager;
    if (op === 'replace') {
      lm.selectedIds.clear();
      for (const l of matched) lm.selectedIds.add(l.id);
      lm.primarySelectedId = matched[matched.length - 1]?.id || null;
    } else if (op === 'add') {
      for (const l of matched) {
        lm.selectedIds.add(l.id);
        lm.primarySelectedId = l.id;
      }
    } else if (op === 'remove') {
      for (const l of matched) lm.selectedIds.delete(l.id);
      if (lm.primarySelectedId && !lm.selectedIds.has(lm.primarySelectedId)) {
        lm.primarySelectedId = lm.selectedIds.size ? [...lm.selectedIds][0] : null;
      }
    }

    return matched;
  }

  selectByMarquee(rectSvg, opts = {}) {
    const poly = [
      [rectSvg.x, rectSvg.y],
      [rectSvg.x + rectSvg.width, rectSvg.y],
      [rectSvg.x + rectSvg.width, rectSvg.y + rectSvg.height],
      [rectSvg.x, rectSvg.y + rectSvg.height],
    ];
    return this.applyPolygonSelection(poly, opts);
  }

  selectByLasso(pointsSvg, opts = {}) {
    return this.applyPolygonSelection(pointsSvg, opts);
  }

  // ==================== TRANSIENT MARQUEE / LASSO SVG OVERLAY ====================
  drawMarqueeScreenRect(x1, y1, x2, y2) {
    if (!this._overlaySvg) return;
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const w = Math.abs(x2 - x1);
    const h = Math.abs(y2 - y1);

    this._overlaySvg.innerHTML = '';
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', left.toFixed(1));
    rect.setAttribute('y', top.toFixed(1));
    rect.setAttribute('width', w.toFixed(1));
    rect.setAttribute('height', h.toFixed(1));
    rect.setAttribute('fill', 'var(--accent-vector-dim)');
    rect.setAttribute('stroke', 'var(--accent-vector)');
    rect.setAttribute('stroke-width', '1.5');
    rect.setAttribute('stroke-dasharray', '6 4');
    this._overlaySvg.appendChild(rect);
  }

  drawLassoScreenPath(screenPts) {
    if (!this._overlaySvg || !screenPts || screenPts.length < 2) return;
    const d = screenPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ') + ' Z';
    let pathEl = this._overlaySvg.querySelector('path[data-lasso-preview]');
    if (!pathEl) {
      this._overlaySvg.innerHTML = '';
      pathEl = document.createElementNS(SVG_NS, 'path');
      pathEl.setAttribute('data-lasso-preview', '1');
      pathEl.setAttribute('fill', 'var(--accent-kf-dim)');
      pathEl.setAttribute('stroke', 'var(--accent-kf)');
      pathEl.setAttribute('stroke-width', '1.75');
      pathEl.setAttribute('stroke-dasharray', '5 4');
      pathEl.setAttribute('stroke-linejoin', 'round');
      this._overlaySvg.appendChild(pathEl);
    }
    pathEl.setAttribute('d', d);
  }

  clearTransientShape() {
    if (this._overlaySvg) this._overlaySvg.innerHTML = '';
  }
}
