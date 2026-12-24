/**
 * BezierEditor
 * Visual touch-friendly SVG Cubic Bézier & Interpolation Curve Editor.
 */

import { EASING_PRESETS, INTERPOLATION_MODES } from './interpolation-engine.js';

export class BezierEditor {
  constructor(interpolationEngine, onApply) {
    this.interpolator = interpolationEngine;
    this.onApply = onApply;
    this.mode = 'cubic-bezier';
    this.bezier = [0.42, 0, 0.58, 1];
    this._container = null;
    this._dragging = null;
    this._previewRaf = null;
  }

  mount(container) {
    this._container = container;
    this.render();
  }

  setState(mode, bezier) {
    this.mode = mode || 'ease-in-out';
    if (Array.isArray(bezier) && bezier.length === 4) {
      this.bezier = [...bezier];
    } else if (EASING_PRESETS[this.mode]) {
      this.bezier = [...EASING_PRESETS[this.mode]];
    }
    this.render();
  }

  render() {
    if (!this._container) return;
    const [x1, y1, x2, y2] = this.bezier;

    this._container.innerHTML = `
      <div class="bez-wrap">
        <div class="bez-controls-row">
          <label class="field-label">Método</label>
          <select class="mvs-select" data-bez-mode>
            ${INTERPOLATION_MODES.map(
              (m) => `<option value="${m.id}" ${this.mode === m.id ? 'selected' : ''}>${m.label}</option>`
            ).join('')}
          </select>
        </div>

        <div class="bez-svg-box">
          <svg class="bez-svg" viewBox="-20 -40 240 280">
            <rect x="0" y="0" width="200" height="200" fill="var(--bg-surface-alt)" stroke="var(--border-strong)" />
            <line x1="0" y1="200" x2="200" y2="0" stroke="var(--border-strong)" stroke-dasharray="4 4" />
            <line x1="0" y1="100" x2="200" y2="100" stroke="var(--border-hairline)" />
            <line x1="100" y1="0" x2="100" y2="200" stroke="var(--border-hairline)" />
            <path data-bez-curve fill="none" stroke="var(--accent-primary)" stroke-width="3.5" stroke-linecap="round" />
            <line data-bez-arm1 stroke="var(--accent-vector)" stroke-width="2" />
            <line data-bez-arm2 stroke="var(--accent-vector)" stroke-width="2" />
            <circle cx="0" cy="200" r="5" fill="var(--text-muted)" />
            <circle cx="200" cy="0" r="5" fill="var(--text-muted)" />
            <circle data-bez-p1 r="14" fill="var(--accent-vector)" stroke="var(--handle-stroke)" stroke-width="3" style="cursor:grab; touch-action:none;" />
            <circle data-bez-p2 r="14" fill="var(--accent-vector)" stroke="var(--handle-stroke)" stroke-width="3" style="cursor:grab; touch-action:none;" />
          </svg>
        </div>

        <div class="bez-preview-track">
          <div class="bez-preview-dot" data-bez-dot></div>
        </div>

        <div class="bez-nums-grid">
          <label>X1 <input type="number" step="0.01" min="0" max="1" value="${x1.toFixed(2)}" data-bez-n="0" /></label>
          <label>Y1 <input type="number" step="0.01" min="-0.6" max="1.6" value="${y1.toFixed(2)}" data-bez-n="1" /></label>
          <label>X2 <input type="number" step="0.01" min="0" max="1" value="${x2.toFixed(2)}" data-bez-n="2" /></label>
          <label>Y2 <input type="number" step="0.01" min="-0.6" max="1.6" value="${y2.toFixed(2)}" data-bez-n="3" /></label>
        </div>

        <div class="bez-presets">
          ${Object.entries(EASING_PRESETS)
            .map(
              ([id, vals]) =>
                `<button type="button" class="mvs-chip-btn" data-bez-preset="${id}">${id}</button>`
            )
            .join('')}
        </div>
      </div>
    `;

    this._svg = this._container.querySelector('.bez-svg');
    this._updateGraphics();
    this._bindEvents();
    this._startPreviewAnim();
  }

  _updateGraphics() {
    if (!this._svg) return;
    const [x1, y1, x2, y2] = this.bezier;
    const px1 = x1 * 200;
    const py1 = 200 - y1 * 200;
    const px2 = x2 * 200;
    const py2 = 200 - y2 * 200;

    const curve = this._svg.querySelector('[data-bez-curve]');
    if (this.mode === 'cubic-bezier' || EASING_PRESETS[this.mode]) {
      curve.setAttribute('d', `M 0 200 C ${px1} ${py1}, ${px2} ${py2}, 200 0`);
    } else {
      // Sample non-bezier mode
      let d = 'M 0 200';
      for (let i = 1; i <= 40; i++) {
        const t = i / 40;
        const val = this.interpolator.evaluateEasing(t, this.mode, this.bezier);
        d += ` L ${(t * 200).toFixed(1)} ${(200 - val * 200).toFixed(1)}`;
      }
      curve.setAttribute('d', d);
    }

    const arm1 = this._svg.querySelector('[data-bez-arm1]');
    const arm2 = this._svg.querySelector('[data-bez-arm2]');
    const p1 = this._svg.querySelector('[data-bez-p1]');
    const p2 = this._svg.querySelector('[data-bez-p2]');

    arm1.setAttribute('x1', '0');
    arm1.setAttribute('y1', '200');
    arm1.setAttribute('x2', px1);
    arm1.setAttribute('y2', py1);
    arm2.setAttribute('x1', '200');
    arm2.setAttribute('y1', '0');
    arm2.setAttribute('x2', px2);
    arm2.setAttribute('y2', py2);

    p1.setAttribute('cx', px1);
    p1.setAttribute('cy', py1);
    p2.setAttribute('cx', px2);
    p2.setAttribute('cy', py2);

    this._container.querySelectorAll('[data-bez-n]').forEach((inp) => {
      const idx = Number(inp.getAttribute('data-bez-n'));
      inp.value = this.bezier[idx].toFixed(2);
    });
  }

  _bindEvents() {
    const modeSel = this._container.querySelector('[data-bez-mode]');
    modeSel.addEventListener('change', () => {
      this.mode = modeSel.value;
      if (EASING_PRESETS[this.mode]) {
        this.bezier = [...EASING_PRESETS[this.mode]];
      }
      this._updateGraphics();
      this.onApply?.(this.mode, [...this.bezier]);
    });

    this._container.querySelectorAll('[data-bez-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-bez-preset');
        this.mode = EASING_PRESETS[id] && ['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out'].includes(id) ? id : 'cubic-bezier';
        this.bezier = [...EASING_PRESETS[id]];
        modeSel.value = this.mode;
        this._updateGraphics();
        this.onApply?.(this.mode, [...this.bezier]);
      });
    });

    this._container.querySelectorAll('[data-bez-n]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-bez-n'));
        let v = Number(inp.value) || 0;
        if (idx === 0 || idx === 2) v = Math.max(0, Math.min(1, v));
        else v = Math.max(-0.6, Math.min(1.6, v));
        this.bezier[idx] = v;
        this.mode = 'cubic-bezier';
        modeSel.value = 'cubic-bezier';
        this._updateGraphics();
        this.onApply?.(this.mode, [...this.bezier]);
      });
    });

    const startDrag = (idx, e) => {
      e.preventDefault();
      this._dragging = idx;
    };

    this._svg.querySelector('[data-bez-p1]').addEventListener('pointerdown', (e) => startDrag(1, e));
    this._svg.querySelector('[data-bez-p2]').addEventListener('pointerdown', (e) => startDrag(2, e));

    const onMove = (e) => {
      if (!this._dragging || !this._svg) return;
      const rect = this._svg.getBoundingClientRect();
      // viewBox is -20 -40 240 280
      const vbX = ((e.clientX - rect.left) / rect.width) * 240 - 20;
      const vbY = ((e.clientY - rect.top) / rect.height) * 280 - 40;
      const nx = Math.max(0, Math.min(1, vbX / 200));
      const ny = Math.max(-0.5, Math.min(1.5, (200 - vbY) / 200));
      if (this._dragging === 1) {
        this.bezier[0] = Math.round(nx * 100) / 100;
        this.bezier[1] = Math.round(ny * 100) / 100;
      } else {
        this.bezier[2] = Math.round(nx * 100) / 100;
        this.bezier[3] = Math.round(ny * 100) / 100;
      }
      this.mode = 'cubic-bezier';
      modeSel.value = 'cubic-bezier';
      this._updateGraphics();
      this.onApply?.(this.mode, [...this.bezier]);
    };

    const onUp = () => {
      this._dragging = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  _startPreviewAnim() {
    if (this._previewRaf) cancelAnimationFrame(this._previewRaf);
    const start = performance.now();
    const tick = (now) => {
      const dot = this._container?.querySelector('[data-bez-dot]');
      if (!dot) return;
      const t = ((now - start) % 1600) / 1600;
      const eased = this.interpolator.evaluateEasing(t, this.mode, this.bezier);
      dot.style.left = `${Math.max(0, Math.min(100, eased * 100))}%`;
      this._previewRaf = requestAnimationFrame(tick);
    };
    this._previewRaf = requestAnimationFrame(tick);
  }

  destroy() {
    if (this._previewRaf) cancelAnimationFrame(this._previewRaf);
  }
}
