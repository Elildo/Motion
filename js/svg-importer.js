/**
 * SVGImporter
 * Converts sanitized SVG DOM trees into editable Motion Vector Studio layers,
 * preserving groups, nested <svg>, <use>/<symbol>, CSS <style> rules,
 * affine matrix transforms, gradients (with href inheritance), filters, masks,
 * Rich Text (<text> + <tspan>) typography, and IDs.
 */

import { createRichRun, fontCompatibilityManager } from './rich-text-engine.js';

export class SVGImporter {
  constructor(xmlParser, layerManager) {
    this.xmlParser = xmlParser;
    this.layerManager = layerManager;
  }

  importSVGString(svgText) {
    const doc = this.xmlParser.parse(svgText, 'image/svg+xml');
    let svgEl = doc.documentElement;
    if (!svgEl || svgEl.localName.toLowerCase() !== 'svg') {
      svgEl = doc.querySelector('svg');
    }
    if (!svgEl || svgEl.localName.toLowerCase() !== 'svg') {
      throw new Error('O arquivo não possui um elemento raiz <svg>.');
    }

    const viewBox = this._parseViewBox(svgEl);
    const defsMap = this._extractDefs(svgEl);
    const cssRules = this._extractStyleRules(svgEl);
    const symbols = this._extractReusableElements(svgEl);

    const rootInherited = {
      color: svgEl.getAttribute('color') ?? undefined,
      fill: svgEl.getAttribute('fill') ?? undefined,
      stroke: svgEl.getAttribute('stroke') ?? undefined,
      'stroke-width': svgEl.getAttribute('stroke-width') ?? undefined,
      'stroke-linecap': svgEl.getAttribute('stroke-linecap') ?? undefined,
      'stroke-linejoin': svgEl.getAttribute('stroke-linejoin') ?? undefined,
      'fill-opacity': svgEl.getAttribute('fill-opacity') ?? undefined,
      'stroke-opacity': svgEl.getAttribute('stroke-opacity') ?? undefined,
      'font-family': svgEl.getAttribute('font-family') ?? undefined,
      'font-size': svgEl.getAttribute('font-size') ?? undefined,
      'font-weight': svgEl.getAttribute('font-weight') ?? undefined,
      'font-style': svgEl.getAttribute('font-style') ?? undefined,
      'text-decoration': svgEl.getAttribute('text-decoration') ?? undefined,
      'letter-spacing': svgEl.getAttribute('letter-spacing') ?? undefined,
      'word-spacing': svgEl.getAttribute('word-spacing') ?? undefined,
      'line-height': svgEl.getAttribute('line-height') ?? undefined,
      'text-anchor': svgEl.getAttribute('text-anchor') ?? undefined,
      'dominant-baseline': svgEl.getAttribute('dominant-baseline') ?? undefined,
      direction: svgEl.getAttribute('direction') ?? undefined,
      'writing-mode': svgEl.getAttribute('writing-mode') ?? undefined,
      'text-transform': svgEl.getAttribute('text-transform') ?? undefined,
      'xml:space': svgEl.getAttribute('xml:space') ?? undefined,
    };

    const ctx = { defsMap, cssRules, symbols, depth: 0, warnings: [] };
    const importedLayers = [];

    for (const child of svgEl.children) {
      const tag = (child.localName || '').toLowerCase();
      if (['defs', 'title', 'desc', 'metadata', 'style', 'symbol'].includes(tag)) continue;
      const layer = this._nodeToLayer(child, ctx, rootInherited);
      if (layer) importedLayers.push(layer);
    }

    // Offset root layers if SVG viewBox origin is non-zero
    if ((viewBox.x !== 0 || viewBox.y !== 0) && importedLayers.length > 0) {
      for (const l of importedLayers) {
        l.props.translateX = (l.props.translateX || 0) - viewBox.x;
        l.props.translateY = (l.props.translateY || 0) - viewBox.y;
      }
    }

    if (importedLayers.length === 0) {
      throw new Error('Nenhum elemento vetorial editável encontrado dentro do <svg>.');
    }

    // Collect missing font diagnostics across imported text layers without altering names
    const missingFonts = new Set();
    const checkFonts = (list) => {
      for (const l of list) {
        if (l.type === 'text') {
          const info = fontCompatibilityManager.inspectLayerFonts(l);
          for (const m of info.missing) missingFonts.add(m.primary);
        }
        if (l.children?.length) checkFonts(l.children);
      }
    };
    checkFonts(importedLayers);

    return {
      viewBox,
      layers: importedLayers,
      missingFonts: [...missingFonts],
      warnings: [...new Set(ctx.warnings)],
    };
  }

  _parseLength(raw, fallback = null, baseSize = 16) {
    if (raw === null || raw === undefined || raw === '') return fallback;
    const str = String(raw).trim();
    if (str === 'normal' || str === 'auto') return fallback;
    const num = parseFloat(str);
    if (Number.isNaN(num)) return fallback;
    if (str.endsWith('%')) return (num / 100) * baseSize;
    if (str.endsWith('em') || str.endsWith('rem')) return num * baseSize;
    if (str.endsWith('pt')) return num * 1.3333;
    if (str.endsWith('pc')) return num * 16;
    if (str.endsWith('mm')) return num * 3.7795;
    if (str.endsWith('cm')) return num * 37.795;
    if (str.endsWith('in')) return num * 96;
    return num;
  }

  _parseViewBox(svgEl) {
    const vb = svgEl.getAttribute('viewBox');
    if (vb) {
      const nums = vb.trim().split(/[\s,]+/).map(Number);
      if (nums.length === 4 && nums.every((n) => !Number.isNaN(n))) {
        return {
          x: nums[0],
          y: nums[1],
          width: Math.max(1, nums[2]),
          height: Math.max(1, nums[3]),
        };
      }
    }
    const w = this._parseLength(svgEl.getAttribute('width'), 1080);
    const h = this._parseLength(svgEl.getAttribute('height'), 1920);
    return { x: 0, y: 0, width: Math.max(1, w), height: Math.max(1, h) };
  }

  _parseOpacity(raw, fallback = 1) {
    if (raw === null || raw === undefined || raw === '') return fallback;
    const s = String(raw).trim();
    if (s.endsWith('%')) {
      const n = parseFloat(s);
      return Number.isNaN(n) ? fallback : Math.max(0, Math.min(1, n / 100));
    }
    const n = Number(s);
    return Number.isNaN(n) ? fallback : Math.max(0, Math.min(1, n));
  }

  _parseUrlId(val) {
    if (!val) return null;
    const m = String(val).match(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/i);
    return m ? m[1] : null;
  }

  _parseHrefId(el) {
    const href = el.getAttribute('href') || el.getAttribute('xlink:href') || '';
    const trimmed = href.trim();
    return trimmed.startsWith('#') ? trimmed.slice(1) : null;
  }

  _extractStyleRules(svgEl) {
    const rules = [];
    for (const styleEl of svgEl.querySelectorAll('style')) {
      const css = (styleEl.textContent || '').replace(/\/\*[\s\S]*?\*\//g, '');
      const blockRe = /([^{}]+)\{([^}]+)\}/g;
      let m;
      while ((m = blockRe.exec(css)) !== null) {
        const selectors = m[1].split(',').map((s) => s.trim()).filter(Boolean);
        const decls = this._parseStyleAttr(m[2]);
        for (const sel of selectors) {
          rules.push({ sel, decls });
        }
      }
    }
    return rules;
  }

  _matchesSimpleSelector(el, sel) {
    if (!el || !sel) return false;
    const tag = (el.localName || '').toLowerCase();
    const id = el.getAttribute?.('id');
    const classList = (el.getAttribute?.('class') || '').trim().split(/\s+/).filter(Boolean);
    const s = sel.trim();
    if (!s) return false;
    if (s === '*') return true;
    if (s === tag) return true;
    if (id && s === `#${id}`) return true;
    if (s.startsWith('.') && classList.includes(s.slice(1))) return true;
    if (s.includes('.') && !s.startsWith('.')) {
      const [tPart, cPart] = s.split('.');
      if (tPart === tag && classList.includes(cPart)) return true;
    }
    return false;
  }

  _matchStyleRules(el, cssRules) {
    if (!cssRules.length) return {};
    const out = {};

    for (const rule of cssRules) {
      const s = rule.sel.trim();
      let matched = false;
      if (!s.includes(' ') && !s.includes('>')) {
        matched = this._matchesSimpleSelector(el, s);
      } else {
        const parts = s.replace(/\s*>\s*/g, ' ').split(/\s+/).filter(Boolean);
        if (parts.length >= 2 && this._matchesSimpleSelector(el, parts[parts.length - 1])) {
          let cur = el.parentElement;
          let idx = parts.length - 2;
          while (cur && idx >= 0) {
            if (this._matchesSimpleSelector(cur, parts[idx])) idx--;
            cur = cur.parentElement;
          }
          matched = idx < 0;
        }
      }
      if (matched) Object.assign(out, rule.decls);
    }
    return out;
  }

  _extractReusableElements(svgEl) {
    const map = new Map();
    for (const el of svgEl.querySelectorAll('[id]')) {
      const id = el.getAttribute('id');
      if (id) map.set(id, el);
    }
    return map;
  }

  _extractDefs(svgEl) {
    const gradients = new Map();
    const rawGradNodes = new Map();
    const filters = new Map();

    const gradNodes = svgEl.querySelectorAll('linearGradient, radialGradient');
    for (const g of gradNodes) {
      const id = g.getAttribute('id');
      if (id) rawGradNodes.set(id, g);
    }

    const resolvePercentCoord = (raw, fallback) => {
      if (raw === null || raw === undefined || raw === '') return fallback;
      const s = String(raw).trim();
      const n = parseFloat(s);
      if (Number.isNaN(n)) return fallback;
      if (s.endsWith('%')) return n;
      // Unitless values in [0, 1.5] represent objectBoundingBox fractions
      if (Math.abs(n) <= 1.5) return n * 100;
      return n;
    };

    const resolveGradient = (g, visited = new Set()) => {
      const id = g.getAttribute('id') || '';
      if (id && visited.has(id)) return null;
      if (id) visited.add(id);

      let parentGrad = null;
      const refId = this._parseHrefId(g);
      if (refId && rawGradNodes.has(refId)) {
        parentGrad = resolveGradient(rawGradNodes.get(refId), visited);
      }

      const isRadial = g.localName.toLowerCase() === 'radialgradient';
      const stops = [];
      for (const stop of g.querySelectorAll('stop')) {
        let offsetRaw = stop.getAttribute('offset') || '0';
        let offset = offsetRaw.endsWith('%') ? parseFloat(offsetRaw) : parseFloat(offsetRaw) * 100;
        if (Number.isNaN(offset)) offset = 0;
        const styleObj = this._parseStyleAttr(stop.getAttribute('style') || '');
        const color = stop.getAttribute('stop-color') || styleObj['stop-color'] || '#000000';
        const opacityRaw = stop.getAttribute('stop-opacity') ?? styleObj['stop-opacity'];
        stops.push({
          offset: Math.max(0, Math.min(100, offset)),
          color,
          opacity: this._parseOpacity(opacityRaw, 1),
        });
      }

      const finalStops = stops.length
        ? stops
        : parentGrad?.stops || [
            { offset: 0, color: '#38bdf8', opacity: 1 },
            { offset: 100, color: '#f59e0b', opacity: 1 },
          ];

      let angle = parentGrad?.angle ?? 0;
      if (!isRadial) {
        const hasCoords = g.hasAttribute('x1') || g.hasAttribute('y1') || g.hasAttribute('x2') || g.hasAttribute('y2');
        if (hasCoords || !parentGrad) {
          const x1 = resolvePercentCoord(g.getAttribute('x1'), 0);
          const y1 = resolvePercentCoord(g.getAttribute('y1'), 0);
          const x2 = resolvePercentCoord(g.getAttribute('x2'), 100);
          const y2 = resolvePercentCoord(g.getAttribute('y2'), 0);
          angle = Math.round((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI);
        }
      }

      return {
        type: isRadial ? 'radial' : 'linear',
        angle,
        cx: resolvePercentCoord(g.getAttribute('cx'), parentGrad?.cx ?? 50),
        cy: resolvePercentCoord(g.getAttribute('cy'), parentGrad?.cy ?? 50),
        r: resolvePercentCoord(g.getAttribute('r'), parentGrad?.r ?? 50),
        fx: resolvePercentCoord(g.getAttribute('fx'), resolvePercentCoord(g.getAttribute('cx'), parentGrad?.fx ?? 50)),
        fy: resolvePercentCoord(g.getAttribute('fy'), resolvePercentCoord(g.getAttribute('cy'), parentGrad?.fy ?? 50)),
        stops: finalStops,
      };
    };

    for (const [id, g] of rawGradNodes.entries()) {
      const resolved = resolveGradient(g);
      if (resolved) gradients.set(id, resolved);
    }

    for (const f of svgEl.querySelectorAll('filter')) {
      const id = f.getAttribute('id');
      if (!id) continue;
      const blur = f.querySelector('feGaussianBlur');
      const drop = f.querySelector('feDropShadow');
      filters.set(id, {
        blur: blur ? parseFloat(blur.getAttribute('stdDeviation')) || 0 : 0,
        dx: drop ? parseFloat(drop.getAttribute('dx')) || 0 : 0,
        dy: drop ? parseFloat(drop.getAttribute('dy')) || 0 : 0,
        shadowBlur: drop ? parseFloat(drop.getAttribute('stdDeviation')) || 0 : 0,
        shadowColor: drop ? drop.getAttribute('flood-color') || 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.5)',
      });
    }

    return { gradients, filters };
  }

  _parseStyleAttr(styleStr) {
    const out = {};
    if (!styleStr) return out;
    for (const decl of styleStr.split(';')) {
      const idx = decl.indexOf(':');
      if (idx > 0) {
        const key = decl.slice(0, idx).trim().toLowerCase();
        const val = decl.slice(idx + 1).trim();
        out[key] = val;
        if (key === 'font') {
          this._expandFontShorthand(val, out);
        }
      }
    }
    return out;
  }

  _expandFontShorthand(val, out) {
    const m = String(val).match(/^\s*(?:(italic|oblique|normal)\s+)?(?:(bold|bolder|lighter|[1-9]00|normal)\s+)?([\d.]+(?:px|pt|em|rem|%))(?:\s*\/\s*([\d.]+(?:px|pt|em|%)?))?\s+(.+)$/i);
    if (!m) return;
    if (m[1]) out['font-style'] = out['font-style'] || m[1];
    if (m[2]) out['font-weight'] = out['font-weight'] || m[2];
    if (m[3]) out['font-size'] = out['font-size'] || m[3];
    if (m[4]) out['line-height'] = out['line-height'] || m[4];
    if (m[5]) out['font-family'] = out['font-family'] || m[5].trim();
  }

  /**
   * Parse full SVG transform chain into a 2D affine matrix [a, b, c, d, e, f].
   */
  _parseTransformMatrix(tfStr) {
    let m = [1, 0, 0, 1, 0, 0];
    if (!tfStr) return m;

    const mul = (m1, m2) => [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
    ];

    const regex = /([a-zA-Z]+)\s*\(([^)]+)\)/g;
    let match;
    while ((match = regex.exec(tfStr)) !== null) {
      const fn = match[1].toLowerCase();
      const args = (match[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []).map(Number);
      if (!args.length) continue;

      if (fn === 'matrix' && args.length >= 6) {
        m = mul(m, args.slice(0, 6));
      } else if (fn === 'translate') {
        m = mul(m, [1, 0, 0, 1, args[0] || 0, args[1] || 0]);
      } else if (fn === 'translatex') {
        m = mul(m, [1, 0, 0, 1, args[0] || 0, 0]);
      } else if (fn === 'translatey') {
        m = mul(m, [1, 0, 0, 1, 0, args[0] || 0]);
      } else if (fn === 'scale') {
        const sx = args[0] ?? 1;
        const sy = args[1] ?? sx;
        m = mul(m, [sx, 0, 0, sy, 0, 0]);
      } else if (fn === 'scalex') {
        m = mul(m, [args[0] ?? 1, 0, 0, 1, 0, 0]);
      } else if (fn === 'scaley') {
        m = mul(m, [1, 0, 0, args[0] ?? 1, 0, 0]);
      } else if (fn === 'rotate') {
        const rad = ((args[0] || 0) * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const cx = args[1] || 0;
        const cy = args[2] || 0;
        if (cx || cy) {
          m = mul(m, [1, 0, 0, 1, cx, cy]);
          m = mul(m, [cos, sin, -sin, cos, 0, 0]);
          m = mul(m, [1, 0, 0, 1, -cx, -cy]);
        } else {
          m = mul(m, [cos, sin, -sin, cos, 0, 0]);
        }
      } else if (fn === 'skewx') {
        const t = Math.tan(((args[0] || 0) * Math.PI) / 180);
        m = mul(m, [1, 0, t, 1, 0, 0]);
      } else if (fn === 'skewy') {
        const t = Math.tan(((args[0] || 0) * Math.PI) / 180);
        m = mul(m, [1, t, 0, 1, 0, 0]);
      }
    }
    return m;
  }

  /**
   * Decompose matrix [a, b, c, d, e, f] into SVGRenderer parameters centered at local (ox, oy).
   */
  _matrixToProps(m, ox, oy) {
    const [a, b, c, d, e, f] = m;
    if (a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0) return {};

    // Center displacement
    const oxPrime = a * ox + c * oy + e;
    const oyPrime = b * ox + d * oy + f;
    const translateX = Math.round((oxPrime - ox) * 1000) / 1000;
    const translateY = Math.round((oyPrime - oy) * 1000) / 1000;

    // QR decomposition of 2x2 linear matrix [a c; b d] into Rotate(r) * SkewX(kx) * Scale(sx, sy)
    const sx = Math.hypot(a, b);
    let rotate = 0;
    let sy = 1;
    let skewX = 0;

    if (sx > 1e-6) {
      rotate = (Math.atan2(b, a) * 180) / Math.PI;
      const u1x = a / sx;
      const u1y = b / sx;
      const shear = u1x * c + u1y * d;
      const p2x = c - shear * u1x;
      const p2y = d - shear * u1y;
      sy = Math.hypot(p2x, p2y);
      if (u1x * p2y - u1y * p2x < 0) sy = -sy;
      if (Math.abs(sy) > 1e-6) {
        skewX = (Math.atan(shear / sy) * 180) / Math.PI;
      }
    }

    const out = {};
    if (Math.abs(translateX) > 1e-4) out.translateX = translateX;
    if (Math.abs(translateY) > 1e-4) out.translateY = translateY;
    if (Math.abs(rotate) > 1e-3) out.rotate = Math.round(rotate * 1000) / 1000;
    if (Math.abs(sx - 1) > 1e-4) out.scaleX = Math.round(sx * 10000) / 10000;
    if (Math.abs(sy - 1) > 1e-4) out.scaleY = Math.round(sy * 10000) / 10000;
    if (Math.abs(skewX) > 1e-3) out.skewX = Math.round(skewX * 1000) / 1000;
    return out;
  }

  _estimateLocalCenter(type, props) {
    if (type === 'rect') return [(props.x || 0) + (props.width || 0) / 2, (props.y || 0) + (props.height || 0) / 2];
    if (type === 'circle' || type === 'ellipse') return [props.cx || 0, props.cy || 0];
    if (type === 'line') return [((props.x1 || 0) + (props.x2 || 0)) / 2, ((props.y1 || 0) + (props.y2 || 0)) / 2];
    if (type === 'text') return [props.x || 0, (props.y || 0) - (props.fontSize || 48) * 0.4];
    if (type === 'path' || type === 'polygon' || type === 'polyline') {
      const src = type === 'path' ? String(props.d || '') : String(props.points || '');
      const nums = (src.match(/-?\d*\.?\d+/g) || []).map(Number);
      if (nums.length >= 2) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i + 1 < nums.length; i += 2) {
          minX = Math.min(minX, nums[i]);
          maxX = Math.max(maxX, nums[i]);
          minY = Math.min(minY, nums[i + 1]);
          maxY = Math.max(maxY, nums[i + 1]);
        }
        return [(minX + maxX) / 2, (minY + maxY) / 2];
      }
    }
    return [0, 0];
  }

  _nodeToLayer(el, ctx, inherited) {
    if (ctx.depth > 25) return null;
    const tag = (el.localName || '').toLowerCase();

    // Handle <use href="#id"> by cloning referenced element
    if (tag === 'use') {
      const refId = this._parseHrefId(el);
      const target = refId ? ctx.symbols.get(refId) : null;
      if (!target) return null;
      const ux = this._parseLength(el.getAttribute('x'), 0);
      const uy = this._parseLength(el.getAttribute('y'), 0);
      const clone = target.cloneNode(true);
      const baseTf = el.getAttribute('transform') || '';
      const targetTf = clone.getAttribute('transform') || '';
      const useTf = `${baseTf} ${ux || uy ? `translate(${ux} ${uy})` : ''} ${targetTf}`.trim();
      if (useTf) clone.setAttribute('transform', useTf);
      if (clone.localName.toLowerCase() === 'symbol') {
        // Convert symbol to group
        const gEl = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
        while (clone.firstChild) gEl.appendChild(clone.firstChild);
        if (useTf) gEl.setAttribute('transform', useTf);
        return this._nodeToLayer(gEl, { ...ctx, depth: ctx.depth + 1 }, inherited);
      }
      return this._nodeToLayer(clone, { ...ctx, depth: ctx.depth + 1 }, inherited);
    }

    // Handle nested <svg> or <switch> as group
    const isNestedSvg = tag === 'svg';
    const isSwitch = tag === 'switch';
    const supported = ['g', 'rect', 'circle', 'ellipse', 'path', 'polygon', 'polyline', 'line', 'text'];
    if (!supported.includes(tag) && !isNestedSvg && !isSwitch) return null;

    const cssObj = this._matchStyleRules(el, ctx.cssRules);
    const styleObj = this._parseStyleAttr(el.getAttribute('style') || '');
    const getAttr = (k, fallback = undefined) =>
      styleObj[k] ?? el.getAttribute(k) ?? cssObj[k] ?? inherited[k] ?? fallback;

    const props = {};
    const currentColor = getAttr('color') || '#000000';
    const fillRaw = getAttr('fill');
    const layerType = tag === 'g' || isNestedSvg || isSwitch ? 'group' : tag;

    if (fillRaw !== undefined) {
      const cleanFill = fillRaw.trim();
      if (cleanFill === 'none' || cleanFill === 'transparent') {
        props.fillMode = 'none';
      } else {
        const gradId = this._parseUrlId(cleanFill);
        if (gradId && ctx.defsMap.gradients.has(gradId)) {
          const grad = ctx.defsMap.gradients.get(gradId);
          props.fillMode = 'gradient';
          props.gradientType = grad.type;
          props.gradientAngle = grad.angle;
          props.gradientCx = grad.cx;
          props.gradientCy = grad.cy;
          props.gradientR = grad.r;
          props.gradientFx = grad.fx;
          props.gradientFy = grad.fy;
          props.gradientStops = grad.stops;
        } else if (!gradId) {
          props.fillMode = 'solid';
          props.fill = cleanFill === 'currentColor' ? currentColor : cleanFill;
        }
      }
    } else if (layerType === 'line') {
      props.fillMode = 'none';
    } else if (layerType !== 'group') {
      // SVG default fill is black (#000000)
      props.fillMode = 'solid';
      props.fill = '#000000';
    }

    const fillOp = getAttr('fill-opacity');
    if (fillOp !== undefined) props.fillOpacity = this._parseOpacity(fillOp, 1);
    const fillRule = getAttr('fill-rule');
    if (fillRule !== undefined) props.fillRule = fillRule;

    const strokeRaw = getAttr('stroke');
    if (strokeRaw !== undefined) {
      const cleanStroke = strokeRaw.trim();
      if (cleanStroke === 'none' || cleanStroke === 'transparent') {
        props.stroke = 'transparent';
        props.strokeWidth = 0;
      } else {
        props.stroke = cleanStroke === 'currentColor' ? currentColor : cleanStroke;
      }
    }

    const sw = getAttr('stroke-width');
    if (sw !== undefined) props.strokeWidth = this._parseLength(sw, 0);
    else if (strokeRaw && strokeRaw !== 'none' && strokeRaw !== 'transparent') props.strokeWidth = 1;

    const so = getAttr('stroke-opacity');
    if (so !== undefined) props.strokeOpacity = this._parseOpacity(so, 1);
    const sda = getAttr('stroke-dasharray');
    if (sda !== undefined && sda !== 'none') props.strokeDasharray = sda;
    const sdo = getAttr('stroke-dashoffset');
    if (sdo !== undefined) props.strokeDashoffset = this._parseLength(sdo, 0);
    const slc = getAttr('stroke-linecap');
    if (slc !== undefined) props.strokeLinecap = slc;
    const slj = getAttr('stroke-linejoin');
    if (slj !== undefined) props.strokeLinejoin = slj;
    const sml = getAttr('stroke-miterlimit');
    if (sml !== undefined) props.strokeMiterlimit = parseFloat(sml) || 4;
    const ve = getAttr('vector-effect');
    if (ve !== undefined) props.vectorEffect = ve;

    const op = getAttr('opacity');
    if (op !== undefined) props.opacity = this._parseOpacity(op, 1);
    const vis = getAttr('visibility');
    if (vis !== undefined) props.visibility = vis;
    const disp = getAttr('display');
    if (disp !== undefined) props.display = disp;
    const blend = getAttr('mix-blend-mode');
    if (blend !== undefined) props.mixBlendMode = blend;

    const filterAttr = getAttr('filter');
    const filterId = this._parseUrlId(filterAttr);
    if (filterId && ctx.defsMap.filters.has(filterId)) {
      const fDef = ctx.defsMap.filters.get(filterId);
      props.filterBlur = fDef.blur;
      props.dropShadowX = fDef.dx;
      props.dropShadowY = fDef.dy;
      props.dropShadowBlur = fDef.shadowBlur;
      props.dropShadowColor = fDef.shadowColor;
    } else if (filterAttr && filterAttr !== 'none') {
      this._applyCssFilterString(filterAttr, props);
    }

    const textShadowAttr = getAttr('text-shadow');
    if (textShadowAttr && textShadowAttr !== 'none') {
      this._applyCssShadowString(textShadowAttr, props);
    }

    const numAttr = (k, def = 0) => this._parseLength(el.getAttribute(k), def);

    if (layerType === 'rect') {
      props.x = numAttr('x', 0);
      props.y = numAttr('y', 0);
      props.width = numAttr('width', 0);
      props.height = numAttr('height', 0);
      props.rx = numAttr('rx', 0);
      props.ry = el.hasAttribute('ry') ? numAttr('ry', 0) : props.rx;
    } else if (layerType === 'circle') {
      props.cx = numAttr('cx', 0);
      props.cy = numAttr('cy', 0);
      props.r = numAttr('r', 0);
    } else if (layerType === 'ellipse') {
      props.cx = numAttr('cx', 0);
      props.cy = numAttr('cy', 0);
      props.rx = numAttr('rx', 0);
      props.ry = numAttr('ry', 0);
    } else if (layerType === 'line') {
      props.x1 = numAttr('x1', 0);
      props.y1 = numAttr('y1', 0);
      props.x2 = numAttr('x2', 0);
      props.y2 = numAttr('y2', 0);
    } else if (layerType === 'polygon' || layerType === 'polyline') {
      props.points = (el.getAttribute('points') || '').trim();
    } else if (layerType === 'path') {
      props.d = (el.getAttribute('d') || '').trim();
    } else if (layerType === 'text') {
      this._extractRichTextProps(el, ctx, getAttr, inherited, currentColor, props);
    }

    // Transform matrix decomposition centered on local element center
    const tfStr = styleObj['transform'] || el.getAttribute('transform') || '';
    const extraX = isNestedSvg ? numAttr('x', 0) : 0;
    const extraY = isNestedSvg ? numAttr('y', 0) : 0;
    if (tfStr || extraX || extraY) {
      const m = this._parseTransformMatrix(`${extraX || extraY ? `translate(${extraX} ${extraY}) ` : ''}${tfStr}`);
      const [cx, cy] = this._estimateLocalCenter(layerType, props);
      Object.assign(props, this._matrixToProps(m, cx, cy));
    }

    const idAttr = el.getAttribute('id') || el.getAttribute('data-name') || el.getAttribute('aria-label');
    const nextInherited = {
      color: currentColor,
      fill: fillRaw ?? inherited.fill,
      stroke: strokeRaw ?? inherited.stroke,
      'stroke-width': sw ?? inherited['stroke-width'],
      'stroke-linecap': slc ?? inherited['stroke-linecap'],
      'stroke-linejoin': slj ?? inherited['stroke-linejoin'],
      'fill-opacity': fillOp ?? inherited['fill-opacity'],
      'stroke-opacity': so ?? inherited['stroke-opacity'],
      'font-family': getAttr('font-family') ?? inherited['font-family'],
      'font-size': getAttr('font-size') ?? inherited['font-size'],
      'font-weight': getAttr('font-weight') ?? inherited['font-weight'],
      'font-style': getAttr('font-style') ?? inherited['font-style'],
      'text-decoration': getAttr('text-decoration') ?? getAttr('text-decoration-line') ?? inherited['text-decoration'],
      'letter-spacing': getAttr('letter-spacing') ?? inherited['letter-spacing'],
      'word-spacing': getAttr('word-spacing') ?? inherited['word-spacing'],
      'line-height': getAttr('line-height') ?? inherited['line-height'],
      'text-anchor': getAttr('text-anchor') ?? inherited['text-anchor'],
      'dominant-baseline': getAttr('dominant-baseline') ?? inherited['dominant-baseline'],
      direction: getAttr('direction') ?? inherited.direction,
      'writing-mode': getAttr('writing-mode') ?? inherited['writing-mode'],
      'text-transform': getAttr('text-transform') ?? inherited['text-transform'],
      'xml:space': el.getAttribute('xml:space') ?? inherited['xml:space'],
    };

    const children = [];
    if (layerType === 'group') {
      for (const child of el.children) {
        const cTag = (child.localName || '').toLowerCase();
        if (['defs', 'title', 'desc', 'metadata', 'style', 'symbol'].includes(cTag)) continue;
        const sub = this._nodeToLayer(child, { ...ctx, depth: ctx.depth + 1 }, nextInherited);
        if (sub) children.push(sub);
      }
    }

    return this.layerManager.createLayer({
      name: idAttr || undefined,
      type: layerType,
      props,
      children,
    });
  }

  _parseFontWeight(raw, fallback = 400) {
    if (raw === undefined || raw === null || raw === '') return fallback;
    const s = String(raw).trim().toLowerCase();
    if (s === 'bold' || s === 'bolder') return 700;
    if (s === 'normal' || s === 'lighter') return 400;
    const n = parseInt(s, 10);
    return Number.isNaN(n) ? fallback : Math.max(100, Math.min(900, n));
  }

  _normalizeTextDecoration(raw) {
    if (!raw) return 'none';
    const s = String(raw).toLowerCase();
    const hasUnder = s.includes('underline');
    const hasThrough = s.includes('line-through');
    if (hasUnder && hasThrough) return 'underline line-through';
    if (hasUnder) return 'underline';
    if (hasThrough) return 'line-through';
    return 'none';
  }

  _applyCssFilterString(str, props) {
    const blurM = String(str).match(/blur\(\s*([\d.]+)px\s*\)/i);
    if (blurM) props.filterBlur = parseFloat(blurM[1]) || 0;
    const dsM = String(str).match(/drop-shadow\(\s*([^)]+)\)/i);
    if (dsM) this._applyCssShadowString(dsM[1], props);
  }

  _applyCssShadowString(str, props) {
    const nums = (String(str).match(/-?\d*\.?\d+(?=px|$|\s)/gi) || []).map(Number);
    const colM = String(str).match(/(rgba?\([^)]+\)|hsla?\([^)]+\)|#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,})/);
    if (nums.length >= 2) {
      props.dropShadowX = nums[0] || 0;
      props.dropShadowY = nums[1] || 0;
      props.dropShadowBlur = nums[2] || 0;
      if (colM) props.dropShadowColor = colM[1];
    }
  }

  _extractRichTextProps(el, ctx, getAttr, inherited, currentColor, props) {
    const rawX = (el.getAttribute('x') || '').trim();
    const rawY = (el.getAttribute('y') || '').trim();
    const firstX = rawX ? this._parseLength(rawX.split(/[\s,]+/)[0], 0) : 0;
    const firstY = rawY ? this._parseLength(rawY.split(/[\s,]+/)[0], 0) : 0;
    props.x = firstX;
    props.y = firstY;
    if (rawX && /[\s,]/.test(rawX)) props.textXList = rawX;
    if (rawY && /[\s,]/.test(rawY)) props.textYList = rawY;
    if (el.hasAttribute('dx')) props.textDx = el.getAttribute('dx').trim();
    if (el.hasAttribute('dy')) props.textDy = el.getAttribute('dy').trim();
    if (el.hasAttribute('rotate')) props.charRotate = el.getAttribute('rotate').trim();

    const parentFontSize = this._parseLength(inherited['font-size'], 48) || 48;
    const fs = this._parseLength(getAttr('font-size'), parentFontSize, parentFontSize) || 48;
    props.fontSize = fs;
    props.fontWeight = this._parseFontWeight(getAttr('font-weight'), 400);
    props.fontStyle = (getAttr('font-style') || 'normal').trim().toLowerCase();
    props.fontFamily = (getAttr('font-family') || 'system-ui, -apple-system, sans-serif').trim();

    const decRaw = getAttr('text-decoration') || getAttr('text-decoration-line') || 'none';
    props.textDecoration = this._normalizeTextDecoration(decRaw);
    props.textTransform = (getAttr('text-transform') || 'none').trim().toLowerCase();
    props.letterSpacing = this._parseLength(getAttr('letter-spacing'), 0, fs) ?? 0;
    props.wordSpacing = this._parseLength(getAttr('word-spacing'), 0, fs) ?? 0;

    const lhRaw = getAttr('line-height');
    if (lhRaw !== undefined) {
      const s = String(lhRaw).trim();
      if (s.endsWith('%')) props.lineHeight = Math.max(0.5, parseFloat(s) / 100 || 1.2);
      else if (s.endsWith('px') || s.endsWith('pt')) props.lineHeight = Math.max(0.5, (this._parseLength(s, fs * 1.2, fs) || fs * 1.2) / fs);
      else props.lineHeight = Math.max(0.5, parseFloat(s) || 1.2);
    } else {
      props.lineHeight = 1.2;
    }

    const alignCss = (getAttr('text-align') || '').trim().toLowerCase();
    const anchorFallback = alignCss === 'center' ? 'middle' : alignCss === 'right' ? 'end' : 'start';
    props.textAnchor = (getAttr('text-anchor') || anchorFallback).trim();
    props.dominantBaseline = (getAttr('dominant-baseline') || getAttr('alignment-baseline') || 'auto').trim();
    props.direction = (getAttr('direction') || 'ltr').trim();
    props.writingMode = (getAttr('writing-mode') || 'horizontal-tb').trim();

    const preserveSpace = (el.getAttribute('xml:space') || inherited['xml:space'] || '').trim() === 'preserve' ||
      /pre/i.test(getAttr('white-space') || '');

    const unsupported = [];
    const checkUnsupported = (node, labelPrefix) => {
      for (const attrName of ['textLength', 'lengthAdjust', 'font-variant', 'font-stretch', 'kerning', 'glyph-orientation-vertical']) {
        if (node.hasAttribute(attrName)) {
          unsupported.push(`${labelPrefix}: ${attrName}="${node.getAttribute(attrName)}"`);
        }
      }
    };
    checkUnsupported(el, '<text>');

    const runs = [];
    const resolveSpanOverrides = (node, inheritedSpanStyle = {}) => {
      const cssObj = this._matchStyleRules(node, ctx.cssRules);
      const styleObj = this._parseStyleAttr(node.getAttribute('style') || '');
      const getSpanAttr = (k) => styleObj[k] ?? node.getAttribute(k) ?? cssObj[k];
      const patch = { ...inheritedSpanStyle };

      const spanColor = getSpanAttr('color') || currentColor;
      const ff = getSpanAttr('font-family');
      if (ff !== undefined) patch.fontFamily = ff.trim();
      const fsize = getSpanAttr('font-size');
      if (fsize !== undefined) patch.fontSize = this._parseLength(fsize, inheritedSpanStyle.fontSize || fs, inheritedSpanStyle.fontSize || fs);
      const fw = getSpanAttr('font-weight');
      if (fw !== undefined) patch.fontWeight = this._parseFontWeight(fw, props.fontWeight);
      const fst = getSpanAttr('font-style');
      if (fst !== undefined) patch.fontStyle = fst.trim().toLowerCase();

      const dec = getSpanAttr('text-decoration') || getSpanAttr('text-decoration-line');
      if (dec !== undefined) patch.textDecoration = this._normalizeTextDecoration(dec);
      const tt = getSpanAttr('text-transform');
      if (tt !== undefined) patch.textTransform = tt.trim().toLowerCase();

      const ls = getSpanAttr('letter-spacing');
      if (ls !== undefined) patch.letterSpacing = this._parseLength(ls, 0, patch.fontSize || fs);
      const ws = getSpanAttr('word-spacing');
      if (ws !== undefined) patch.wordSpacing = this._parseLength(ws, 0, patch.fontSize || fs);
      const bs = getSpanAttr('baseline-shift');
      if (bs !== undefined) patch.baselineShift = bs.trim();

      const fill = getSpanAttr('fill');
      if (fill !== undefined) {
        const clean = fill.trim();
        if (clean === 'none' || clean === 'transparent') {
          patch.fillMode = 'none';
        } else {
          const gradId = this._parseUrlId(clean);
          if (gradId && ctx.defsMap.gradients.has(gradId)) {
            const grad = ctx.defsMap.gradients.get(gradId);
            patch.fillMode = 'gradient';
            patch.gradientType = grad.type;
            patch.gradientAngle = grad.angle;
            patch.gradientCx = grad.cx;
            patch.gradientCy = grad.cy;
            patch.gradientR = grad.r;
            patch.gradientFx = grad.fx;
            patch.gradientFy = grad.fy;
            patch.gradientStops = grad.stops;
          } else if (!gradId) {
            patch.fillMode = 'solid';
            patch.fill = clean === 'currentColor' ? spanColor : clean;
          }
        }
      }

      const fop = getSpanAttr('fill-opacity');
      if (fop !== undefined) patch.fillOpacity = this._parseOpacity(fop, 1);

      const stroke = getSpanAttr('stroke');
      if (stroke !== undefined) {
        const cleanS = stroke.trim();
        patch.stroke = cleanS === 'none' || cleanS === 'transparent' ? 'transparent' : cleanS === 'currentColor' ? spanColor : cleanS;
        if (cleanS === 'none' || cleanS === 'transparent') patch.strokeWidth = 0;
      }
      const sw = getSpanAttr('stroke-width');
      if (sw !== undefined) patch.strokeWidth = this._parseLength(sw, 0);
      const so = getSpanAttr('stroke-opacity');
      if (so !== undefined) patch.strokeOpacity = this._parseOpacity(so, 1);
      const op = getSpanAttr('opacity');
      if (op !== undefined) patch.opacity = this._parseOpacity(op, 1);

      const sFilt = getSpanAttr('filter');
      const sFiltId = this._parseUrlId(sFilt);
      if (sFiltId && ctx.defsMap.filters.has(sFiltId)) {
        const fd = ctx.defsMap.filters.get(sFiltId);
        patch.dropShadowX = fd.dx;
        patch.dropShadowY = fd.dy;
        patch.dropShadowBlur = fd.shadowBlur;
        patch.dropShadowColor = fd.shadowColor;
      } else if (sFilt && sFilt !== 'none') {
        this._applyCssFilterString(sFilt, patch);
      }
      const sShadow = getSpanAttr('text-shadow');
      if (sShadow && sShadow !== 'none') {
        this._applyCssShadowString(sShadow, patch);
      }

      for (const posKey of ['x', 'y', 'dx', 'dy', 'rotate']) {
        if (node.hasAttribute(posKey)) {
          patch[posKey] = node.getAttribute(posKey).trim();
        }
      }

      const uAttrs = {};
      for (const attr of node.attributes || []) {
        const an = attr.name.toLowerCase();
        if (['textlength', 'lengthadjust', 'font-variant', 'font-stretch', 'kerning'].includes(an)) {
          uAttrs[attr.name] = attr.value;
          unsupported.push(`<tspan>: ${attr.name}="${attr.value}"`);
        }
      }

      patch.xmlId = node.getAttribute('id') || '';
      patch.cssClass = node.getAttribute('class') || '';
      patch.unsupportedAttrs = uAttrs;
      return patch;
    };

    const normalizeTextSegment = (raw, preserve) => {
      if (preserve) return raw;
      // Ignore pure indentation whitespace between tags containing newlines
      if (/^[\r\n\t ]+$/.test(raw) && /[\r\n]/.test(raw)) return '';
      return raw.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
    };

    const walkTextNodes = (parentNode, spanStyle, isDirectChildOfText) => {
      for (const child of parentNode.childNodes) {
        if (child.nodeType === 3) {
          const cleanTxt = normalizeTextSegment(child.nodeValue || '', preserveSpace);
          if (!cleanTxt) continue;
          runs.push(
            createRichRun(cleanTxt, {
              ...spanStyle,
              tag: isDirectChildOfText ? '#text' : 'tspan',
            })
          );
          // Consume single-use positional offsets after applying to first run
          if (!isDirectChildOfText) {
            spanStyle = { ...spanStyle, x: '', y: '', dx: '', dy: '', rotate: '' };
          }
        } else if (child.nodeType === 1) {
          const cTag = (child.localName || '').toLowerCase();
          if (cTag === 'tspan') {
            const nextStyle = resolveSpanOverrides(child, spanStyle);
            walkTextNodes(child, nextStyle, false);
          } else if (cTag === 'textpath') {
            unsupported.push('<textPath> (caminho de texto convertido para linear preservando estilos)');
            ctx.warnings.push('Elemento <textPath> detectado: texto e formatações preservados em linha.');
            walkTextNodes(child, spanStyle, false);
          } else if (cTag === 'a') {
            walkTextNodes(child, spanStyle, false);
          }
        }
      }
    };

    walkTextNodes(el, {}, true);

    if (runs.length === 0) {
      const fallbackText = (el.textContent || '').replace(/\s+/g, ' ').trim();
      runs.push(createRichRun(fallbackText || ''));
    } else {
      // Trim only leading whitespace on first run and trailing whitespace on last run (unless xml:space="preserve")
      if (!preserveSpace) {
        runs[0].text = runs[0].text.replace(/^ +/, '');
        runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/ +$/, '');
      }
      // Remove runs that became empty after boundary trim unless they carry explicit coordinates
      for (let i = runs.length - 1; i >= 0; i--) {
        if (!runs[i].text && !runs[i].x && !runs[i].y && !runs[i].dx && !runs[i].dy) {
          runs.splice(i, 1);
        }
      }
      if (runs.length === 0) runs.push(createRichRun(''));
    }

    props.richRuns = runs;
    props.textContent = runs.map((r) => r.text).join('');
    props.unsupportedProps = [...new Set(unsupported)];
    props.originalTextSnapshot = JSON.parse(
      JSON.stringify({
        x: props.x,
        y: props.y,
        textXList: props.textXList || '',
        textYList: props.textYList || '',
        textDx: props.textDx || '',
        textDy: props.textDy || '',
        charRotate: props.charRotate || '',
        fontFamily: props.fontFamily,
        fontSize: props.fontSize,
        fontWeight: props.fontWeight,
        fontStyle: props.fontStyle,
        textDecoration: props.textDecoration,
        textTransform: props.textTransform,
        letterSpacing: props.letterSpacing,
        wordSpacing: props.wordSpacing,
        lineHeight: props.lineHeight,
        textAnchor: props.textAnchor,
        dominantBaseline: props.dominantBaseline,
        direction: props.direction,
        writingMode: props.writingMode,
        fillMode: props.fillMode,
        fill: props.fill,
        fillOpacity: props.fillOpacity,
        gradientType: props.gradientType,
        gradientAngle: props.gradientAngle,
        gradientStops: props.gradientStops,
        stroke: props.stroke,
        strokeWidth: props.strokeWidth,
        strokeOpacity: props.strokeOpacity,
        opacity: props.opacity,
        richRuns: runs,
      })
    );
  }
}
