/**
 * TimelineManager
 * Horizontal touch-friendly Timeline with ruler (frames/seconds), zoom, snapping,
 * collapsible layer tracks & animated property sub-tracks, diamond keyframes,
 * multi-select, drag-to-move, and playhead scrubbing.
 */

import { BACKGROUND_OBJECT_ID } from './background-manager.js';
import { LAYER_TYPE_META, LAYER_TYPE_GROUPS } from './layer-manager.js';
import { parseSpanPropId } from './rich-text-engine.js';
import { EASING_PRESETS } from './interpolation-engine.js';

export class TimelineManager {
  constructor(projectManager, previewEngine, callbacks = {}) {
    this.pm = projectManager;
    this.preview = previewEngine;
    this.callbacks = callbacks;

    this.pxPerFrame = 8;
    this.timeUnit = 'frames'; // 'frames' | 'seconds'
    this.snapToFrames = true;
    this.headerWidth = 148;
    this.selectedTrack = null; // { objectId, propertyId } | null
    this.isMinimized = false;

    this._root = null;
    this._rulerCanvas = null;
    this._tracksScroll = null;
    this._playheadEl = null;
    this._playheadLineEl = null;

    this._dragState = null;
    this._lastLaneAddAt = 0;
    this._lastTouchTap = null;
    this._lastPlayheadX = null;
    this._lastRulerSig = '';
    this._pendingScrubRaf = null;
    this._pendingScrubClientX = 0;
  }

  mount(container) {
    this._root = container;
    this._renderShell();
    this._bindGlobalPointer();
    this.render();
  }

  setSelectedTrack(objectId, propertyId = null, silent = false) {
    if (!objectId) {
      this.selectedTrack = null;
    } else {
      this.selectedTrack = { objectId, propertyId: propertyId || null };
    }
    this.render();
    if (!silent) this.callbacks.onTrackSelected?.(this.selectedTrack);
  }

  clearSelectedTrack(silent = false) {
    this.selectedTrack = null;
    this.render();
    if (!silent) this.callbacks.onTrackSelected?.(null);
  }

  getSelectedTrack() {
    return this.selectedTrack ? { ...this.selectedTrack } : null;
  }

  setMinimized(minimized) {
    const next = Boolean(minimized);
    if (this.isMinimized === next) return;
    this.isMinimized = next;
    this.render();
  }

  setZoom(pxPerFrame) {
    this.pxPerFrame = Math.max(2, Math.min(36, pxPerFrame));
    this.render();
  }

  toggleTimeUnit() {
    this.timeUnit = this.timeUnit === 'frames' ? 'seconds' : 'frames';
    this.render();
  }

  toggleSnap() {
    this.snapToFrames = !this.snapToFrames;
    this.render();
  }

  _frameToX(frame) {
    return (frame - this.pm.config.startFrame) * this.pxPerFrame;
  }

  _xToFrame(x) {
    const raw = this.pm.config.startFrame + x / this.pxPerFrame;
    const clamped = Math.max(this.pm.config.startFrame, Math.min(this.pm.config.endFrame + 120, raw));
    return this.snapToFrames ? Math.round(clamped) : Math.round(clamped * 10) / 10;
  }

  _renderShell() {
    this._root.innerHTML = `
      <div class="tl-toolbar">
        <div class="tl-toolbar-group">
          <button type="button" class="tl-btn ${this.pm.autoKey ? 'active' : ''}" data-tl-action="auto-key" title="Criar keyframe automaticamente ao editar">◆ Auto-Key</button>
          <button type="button" class="tl-btn tl-target-btn" data-tl-action="clear-track" title="Alvo da navegação de keyframes (toque para limpar filtro)">Alvo: Projeto</button>
          <select class="tl-btn tl-type-select" data-tl-type-select aria-label="Selecionar objetos por tipo" title="Selecionar todos os objetos de um tipo"></select>
          <button type="button" class="tl-btn" data-tl-action="unit" title="Alternar Frames / Segundos">
            <span data-tl-unit-label>Frames</span>
          </button>
          <button type="button" class="tl-btn active" data-tl-action="snap" title="Snap nos Frames">Snap</button>
          <button type="button" class="tl-btn" data-tl-action="zoom-out" aria-label="Reduzir zoom">−</button>
          <button type="button" class="tl-btn" data-tl-action="zoom-in" aria-label="Aumentar zoom">+</button>
        </div>
        <div class="tl-toolbar-group">
          <button type="button" class="tl-btn" data-tl-action="kf-copy" title="Copiar Keyframes">Copiar</button>
          <button type="button" class="tl-btn" data-tl-action="kf-paste" title="Colar Keyframes">Colar</button>
          <button type="button" class="tl-btn" data-tl-action="kf-dup" title="Duplicar Keyframes">Duplicar</button>
          <button type="button" class="tl-btn" data-tl-action="kf-curve" title="Editar Curva Bézier">Curva</button>
          <button type="button" class="tl-btn tl-btn-danger" data-tl-action="kf-del" title="Excluir Keyframes Selecionados">Excluir</button>
          <button type="button" class="tl-btn tl-btn-danger" data-tl-action="clear-obj-anim" title="Remover todas as animações dos objetos selecionados">Sem Anim.</button>
        </div>
      </div>
      <div class="tl-curve-strip" aria-label="Curvas de Interpolação Rápidas">
        <span class="tl-curve-label">Curva:</span>
        <button type="button" class="tl-btn" data-tl-interp="linear">Linear</button>
        <button type="button" class="tl-btn" data-tl-interp="ease">Ease</button>
        <button type="button" class="tl-btn" data-tl-interp="ease-in">Ease-In</button>
        <button type="button" class="tl-btn" data-tl-interp="ease-out">Ease-Out</button>
        <button type="button" class="tl-btn" data-tl-interp="ease-in-out">Ease-In-Out</button>
        <button type="button" class="tl-btn" data-tl-interp="step-end">Step</button>
        <button type="button" class="tl-btn" data-tl-action="kf-curve">Editar Curva ∿</button>
      </div>
      <div class="tl-body">
        <div class="tl-ruler-row">
          <div class="tl-corner">
            <span class="tl-corner-title" data-tl-sel-title>Objetos</span>
            <div class="tl-corner-actions">
              <button type="button" class="tl-corner-btn" data-tl-action="toggle-select-all" title="Selecionar todos os objetos na timeline">Todos</button>
              <button type="button" class="tl-corner-btn is-clear" data-tl-action="clear-multi-select" title="Manter apenas 1 objeto selecionado" hidden>1×</button>
            </div>
          </div>
          <div class="tl-ruler-viewport">
            <div class="tl-ruler-track">
              <canvas class="tl-ruler-canvas"></canvas>
              <div class="tl-playhead-handle" title="Arraste para navegar"></div>
            </div>
          </div>
        </div>
        <div class="tl-tracks-scroll">
          <div class="tl-tracks-inner">
            <div class="tl-labels-col"></div>
            <div class="tl-lanes-col">
              <div class="tl-playhead-line"></div>
              <div class="tl-lanes-list"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    this._rulerViewport = this._root.querySelector('.tl-ruler-viewport');
    this._rulerTrack = this._root.querySelector('.tl-ruler-track');
    this._rulerCanvas = this._root.querySelector('.tl-ruler-canvas');
    this._playheadEl = this._root.querySelector('.tl-playhead-handle');
    this._playheadLineEl = this._root.querySelector('.tl-playhead-line');
    this._tracksScroll = this._root.querySelector('.tl-tracks-scroll');
    this._labelsCol = this._root.querySelector('.tl-labels-col');
    this._lanesCol = this._root.querySelector('.tl-lanes-col');
    this._lanesList = this._root.querySelector('.tl-lanes-list');

    // Sync horizontal scroll between ruler & lanes
    this._tracksScroll.addEventListener('scroll', () => {
      this._rulerViewport.scrollLeft = this._tracksScroll.scrollLeft;
    });

    // Toolbar actions
    this._root.querySelectorAll('[data-tl-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-tl-action');
        if (act === 'auto-key') {
          this.pm.autoKey = !this.pm.autoKey;
          btn.classList.toggle('active', this.pm.autoKey);
          this.callbacks.onToast?.(this.pm.autoKey ? 'Auto-Key ativado: edições criam keyframes' : 'Auto-Key desativado');
        } else if (act === 'clear-track') {
          if (this.selectedTrack) {
            this.clearSelectedTrack();
            this.callbacks.onToast?.('Navegação de keyframes: Projeto inteiro');
          }
        } else if (act === 'toggle-select-all') {
          const lm = this.pm.layerManager;
          const flat = lm.flatten();
          if (!flat.length) return;
          const allSelected = flat.every((it) => lm.selectedIds.has(it.layer.id));
          if (allSelected && lm.selectedIds.size > 1) {
            lm.keepOnlyPrimary();
            const primary = lm.primarySelectedId;
            this.selectedTrack = primary ? { objectId: primary, propertyId: null } : null;
            this.pm.emitChange('selection');
            this.callbacks.onToast?.('Seleção reduzida ao objeto principal');
          } else {
            const count = lm.selectAll(true);
            const primary = lm.primarySelectedId;
            if (primary) this.selectedTrack = { objectId: primary, propertyId: null };
            this.pm.emitChange('selection');
            this.callbacks.onToast?.(`${count} objeto(s) selecionado(s) na timeline`);
          }
        } else if (act === 'clear-multi-select') {
          const lm = this.pm.layerManager;
          if (lm.selectedIds.size > 1) {
            lm.keepOnlyPrimary();
            const primary = lm.primarySelectedId;
            this.selectedTrack = primary ? { objectId: primary, propertyId: null } : null;
            this.pm.emitChange('selection');
            this.callbacks.onToast?.('Seleção múltipla limpa');
          }
        } else if (act === 'unit') this.toggleTimeUnit();
        else if (act === 'snap') {
          this.toggleSnap();
          btn.classList.toggle('active', this.snapToFrames);
        } else if (act === 'zoom-in') this.setZoom(this.pxPerFrame * 1.25);
        else if (act === 'zoom-out') this.setZoom(this.pxPerFrame / 1.25);
        else if (act === 'kf-copy') {
          const n = this.pm.keyframeEngine.copySelectedKeyframes();
          this.callbacks.onToast?.(n ? `${n} keyframe(s) copiado(s)` : 'Selecione ao menos 1 keyframe');
        } else if (act === 'kf-paste') {
          const kfEngine = this.pm.keyframeEngine;
          if (!kfEngine.clipboard.length) {
            this.callbacks.onToast?.('Copie keyframes antes de colar');
            return;
          }
          const selectedLayers = this.pm.layerManager.getSelectedLayers().filter((l) => !l.locked);
          if (!selectedLayers.length) {
            this.pm.pushHistory();
            const pasted = kfEngine.pasteKeyframesAt(
              Math.round(this.pm.currentFrame),
              this.pm.layerManager.primarySelectedId,
              this.pm.config.fps
            );
            if (pasted.length) {
              this.pm.emitChange('timeline');
              this.callbacks.onToast?.(`${pasted.length} keyframe(s) colado(s)`);
            }
            return;
          }
          this.pm.pushHistory();
          kfEngine.selectedIds.clear();
          const targetFrame = Math.round(this.pm.currentFrame);
          const fps = this.pm.config.fps;
          let pastedCount = 0;
          let skippedCount = 0;
          const appliedIds = new Set();
          for (const targetLayer of selectedLayers) {
            for (const item of kfEngine.clipboard) {
              if (!this.pm.propertyRegistry.supportsProperty(targetLayer, item.propertyId)) {
                skippedCount++;
                continue;
              }
              const kf = kfEngine.setKeyframe({
                objectId: targetLayer.id,
                propertyId: item.propertyId,
                frame: Math.max(0, Math.round(targetFrame + item.relFrame)),
                fps,
                value: item.value,
                interpolation: item.interpolation,
                bezier: item.bezier,
              });
              kfEngine.selectedIds.add(kf.id);
              targetLayer.trackCollapsed = false;
              pastedCount++;
              appliedIds.add(targetLayer.id);
            }
          }
          if (pastedCount > 0) {
            this.pm.emitChange('timeline');
            const skipMsg = skippedCount > 0 ? ` (${skippedCount} prop. incompatível ignorada)` : '';
            this.callbacks.onToast?.(`${pastedCount} keyframe(s) colado(s) em ${appliedIds.size} objeto(s)${skipMsg}`);
          } else {
            this.callbacks.onToast?.('Nenhum keyframe compatível com os objetos selecionados');
          }
        } else if (act === 'kf-dup') {
          this.pm.pushHistory();
          const dups = this.pm.keyframeEngine.duplicateSelectedKeyframes(15, this.pm.config.fps);
          if (dups.length) this.pm.emitChange('timeline');
        } else if (act === 'kf-del') {
          if (this.pm.keyframeEngine.selectedIds.size > 0) {
            this.pm.pushHistory();
            this.pm.keyframeEngine.deleteSelectedKeyframes();
            this.pm.emitChange('timeline');
          }
        } else if (act === 'clear-obj-anim') {
          const selected = this.pm.layerManager.getSelectedLayers();
          if (this.selectedTrack && selected.some((l) => l.id === this.selectedTrack.objectId)) {
            this.selectedTrack = { objectId: this.selectedTrack.objectId, propertyId: null };
          }
          const res = this.pm.clearObjectAnimations(selected);
          if (res.clearedObjects > 0) {
            const kfPart = res.removedKeyframes > 0 ? ` (${res.removedKeyframes} keyframe(s))` : '';
            this.callbacks.onToast?.(`Animações removidas de ${res.clearedObjects} objeto(s)${kfPart}`);
          } else if (res.lockedCount > 0 && res.selectedCount === res.lockedCount) {
            this.callbacks.onToast?.('Os objetos selecionados estão bloqueados');
          } else {
            this.callbacks.onToast?.('Nenhuma animação ativa nos objetos selecionados');
          }
        } else if (act === 'kf-curve') {
          this.callbacks.onOpenCurveEditor?.();
        }
      });
    });

    this._root.querySelector('[data-tl-type-select]')?.addEventListener('change', (e) => {
      const sel = e.currentTarget;
      const typeKey = sel.value;
      if (!typeKey) return;
      const lm = this.pm.layerManager;
      const res = lm.selectByType(typeKey, { op: 'replace' });
      const primary = lm.primarySelectedId;
      this.selectedTrack = primary ? { objectId: primary, propertyId: null } : null;
      sel.value = '';
      this.pm.emitChange('selection');
      const label = LAYER_TYPE_GROUPS[typeKey]?.label || LAYER_TYPE_META[typeKey]?.plural || typeKey;
      this.callbacks.onToast?.(`${res.selectedCount} objeto(s) selecionado(s) (${label})`);
    });

    this._root.querySelectorAll('[data-tl-interp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-tl-interp');
        const selIds = [...this.pm.keyframeEngine.selectedIds];
        if (!selIds.length) {
          this.callbacks.onToast?.('Selecione um keyframe na Timeline para aplicar a curva');
          return;
        }
        this.pm.pushHistory();
        const bezier = EASING_PRESETS[mode] ? [...EASING_PRESETS[mode]] : undefined;
        for (const kfId of selIds) {
          const patch = bezier ? { interpolation: mode, bezier } : { interpolation: mode };
          this.pm.keyframeEngine.updateKeyframeMeta(kfId, patch, this.pm.config.fps);
        }
        this.pm.emitChange('timeline');
        this.callbacks.onToast?.(`Interpolação "${mode}" aplicada a ${selIds.length} keyframe(s)`);
      });
    });

    // Ruler scrubbing
    const startScrub = (e) => {
      e.preventDefault();
      this._dragState = { type: 'scrub', pointerId: e.pointerId };
      this._handleScrubMove(e);
    };
    this._rulerTrack.addEventListener('pointerdown', startScrub);
    this._playheadEl.addEventListener('pointerdown', startScrub);
  }

  _bindGlobalPointer() {
    window.addEventListener('pointermove', (e) => {
      if (!this._dragState) return;
      if (this._dragState.type === 'scrub') {
        this._handleScrubMove(e);
      } else if (this._dragState.type === 'keyframe') {
        const dx = e.clientX - this._dragState.startX;
        if (Math.abs(dx) >= 4) this._dragState.moved = true;
        const deltaFrames = Math.round(dx / this.pxPerFrame);
        if (deltaFrames !== this._dragState.lastDelta && this._dragState.origins?.size > 0) {
          if (!this._dragState.pushedHistory) {
            this.pm.pushHistory();
            this._dragState.pushedHistory = true;
          }
          this._dragState.lastDelta = deltaFrames;
          this.pm.keyframeEngine.moveKeyframesFromOrigins(
            this._dragState.origins,
            deltaFrames,
            this.pm.config.fps
          );
          this.pm.emitChange('keyframe-move');
        }
      }
    });

    window.addEventListener('pointerup', () => {
      if (this._pendingScrubRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._pendingScrubRaf);
        this._pendingScrubRaf = null;
        if (this._dragState?.type === 'scrub') {
          this._flushScrub(this._pendingScrubClientX);
        }
      }
      if (this._dragState) {
        const drag = this._dragState;
        this._dragState = null;
        if (drag.type === 'keyframe') {
          if (drag.isSummary && !drag.moved && Number.isFinite(drag.summaryFrame)) {
            this.preview.scrubTo(drag.summaryFrame);
          } else if (drag.pushedHistory && drag.movedObjCount > 1) {
            this.callbacks.onToast?.(
              `${drag.origins.size} keyframe(s) movido(s) em ${drag.movedObjCount} objeto(s)`
            );
          }
        }
      }
    });
  }

  _flushScrub(clientX) {
    if (!this._rulerTrack) return;
    const rect = this._rulerTrack.getBoundingClientRect();
    const x = clientX - rect.left;
    const frame = Math.max(this.pm.config.startFrame, Math.min(this.pm.config.endFrame, this._xToFrame(x)));
    this.preview.scrubTo(frame);
  }

  _handleScrubMove(e) {
    this._pendingScrubClientX = e.clientX;
    if (typeof requestAnimationFrame !== 'function') {
      this._flushScrub(e.clientX);
      return;
    }
    if (this._pendingScrubRaf) return;
    this._pendingScrubRaf = requestAnimationFrame(() => {
      this._pendingScrubRaf = null;
      this._flushScrub(this._pendingScrubClientX);
    });
  }

  updatePlayhead() {
    if (!this._playheadEl || !this._playheadLineEl) return;
    const x = Math.round(this._frameToX(this.pm.currentFrame) * 100) / 100;
    if (this._lastPlayheadX === x) return;
    this._lastPlayheadX = x;
    const tx = `translateX(${x}px)`;
    this._playheadEl.style.transform = tx;
    this._playheadLineEl.style.transform = tx;
  }

  render() {
    if (!this._root) return;
    const cfg = this.pm.config;
    const totalFrames = Math.max(60, cfg.endFrame - cfg.startFrame + 30);
    const trackWidth = Math.max(600, totalFrames * this.pxPerFrame + 80);

    const unitLabel = this._root.querySelector('[data-tl-unit-label]');
    if (unitLabel) unitLabel.textContent = this.timeUnit === 'frames' ? 'Frames' : 'Segundos';

    const autoKeyBtn = this._root.querySelector('[data-tl-action="auto-key"]');
    if (autoKeyBtn) autoKeyBtn.classList.toggle('active', this.pm.autoKey);

    const snapBtn = this._root.querySelector('[data-tl-action="snap"]');
    if (snapBtn) snapBtn.classList.toggle('active', this.snapToFrames);

    const firstSelId = [...this.pm.keyframeEngine.selectedIds][0];
    const firstKf = firstSelId ? this.pm.keyframeEngine.getKeyframeById(firstSelId) : null;
    this._root.querySelectorAll('[data-tl-interp]').forEach((btn) => {
      btn.classList.toggle('active', Boolean(firstKf && firstKf.interpolation === btn.getAttribute('data-tl-interp')));
    });

    this._updateSelectionCorner();
    this._updateTargetButton();
    this._updateTypeSelect();

    const clearObjAnimBtn = this._root.querySelector('[data-tl-action="clear-obj-anim"]');
    if (clearObjAnimBtn) {
      const hasSelAnim = this.pm.layerManager
        .getSelectedLayers()
        .some((l) => l && !l.locked && this.pm.hasObjectAnimation(l));
      clearObjAnimBtn.disabled = !hasSelAnim;
    }

    this._rulerTrack.style.width = `${trackWidth}px`;
    this._lanesCol.style.width = `${trackWidth}px`;

    this._drawRuler(trackWidth, totalFrames);
    if (this.isMinimized) {
      this._renderMinimizedSummary(trackWidth);
    } else {
      this._renderTracks(trackWidth);
    }
    this.updatePlayhead();
  }

  _updateSelectionCorner() {
    if (!this._root) return;
    const lm = this.pm.layerManager;
    const selCount = lm.selectedIds.size;
    const flat = lm.flatten();
    const allSelected = flat.length > 0 && flat.every((it) => lm.selectedIds.has(it.layer.id));

    const titleEl = this._root.querySelector('[data-tl-sel-title]');
    if (titleEl) {
      titleEl.textContent = selCount > 1 ? `Sel: ${selCount}` : 'Objetos';
    }
    const allBtn = this._root.querySelector('[data-tl-action="toggle-select-all"]');
    if (allBtn) {
      allBtn.classList.toggle('active', allSelected && flat.length > 1);
      allBtn.disabled = flat.length === 0;
    }
    const clearBtn = this._root.querySelector('[data-tl-action="clear-multi-select"]');
    if (clearBtn) {
      clearBtn.hidden = selCount <= 1;
    }
  }

  _updateTargetButton() {
    const targetBtn = this._root?.querySelector('.tl-target-btn');
    if (!targetBtn) return;
    const lm = this.pm.layerManager;
    const selCount = lm.selectedIds.size;
    if (!this.selectedTrack) {
      targetBtn.textContent = selCount > 1 ? `Alvo: ${selCount} objetos` : 'Alvo: Projeto';
      targetBtn.classList.toggle('active', selCount > 1);
      return;
    }
    targetBtn.classList.add('active');
    if (!this.selectedTrack.propertyId && selCount > 1 && lm.selectedIds.has(this.selectedTrack.objectId)) {
      targetBtn.textContent = `Alvo: ${selCount} objetos ✕`;
      return;
    }
    const objName =
      this.selectedTrack.objectId === BACKGROUND_OBJECT_ID
        ? 'Fundo'
        : lm.findLayer(this.selectedTrack.objectId)?.name || 'Objeto';
    if (this.selectedTrack.propertyId) {
      const def = this.pm.propertyRegistry.get(this.selectedTrack.propertyId);
      const propLabel = def ? def.label : this.selectedTrack.propertyId;
      targetBtn.textContent = `Alvo: ${propLabel} ✕`;
    } else {
      targetBtn.textContent = `Alvo: ${objName} ✕`;
    }
  }

  _updateTypeSelect() {
    const sel = this._root?.querySelector('[data-tl-type-select]');
    if (!sel) return;
    const types = this.pm.layerManager.getAvailableLayerTypes({ includeHidden: true });
    const sig = types.map((t) => `${t.type}:${t.count}`).join('|');
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    sel.disabled = types.length === 0;
    sel.innerHTML = `<option value="">Tipo ▾</option>${types
      .map((t) => `<option value="${t.type}">${t.plural} (${t.count})</option>`)
      .join('')}`;
  }

  _renderMinimizedSummary(trackWidth) {
    const labelsFrag = document.createDocumentFragment();
    const lanesFrag = document.createDocumentFragment();

    const trackScope = this.selectedTrack;
    const summaryLabel = document.createElement('div');
    summaryLabel.className = 'tl-label-row is-layer selected-track';
    summaryLabel.style.paddingLeft = '10px';
    const labelText = trackScope
      ? trackScope.propertyId
        ? this.pm.propertyRegistry.get(trackScope.propertyId)?.label || trackScope.propertyId
        : this.pm.layerManager.findLayer(trackScope.objectId)?.name || 'Objeto'
      : 'Todos Keyframes';
    const span = document.createElement('span');
    span.className = 'tl-label-name';
    span.textContent = labelText;
    summaryLabel.appendChild(span);
    labelsFrag.appendChild(summaryLabel);

    const laneEl = document.createElement('div');
    laneEl.className = 'tl-lane-row is-layer selected-track';
    laneEl.style.width = `${trackWidth}px`;

    const frames = this.pm.keyframeEngine.getKeyframesSummaryFrames(
      trackScope?.objectId || null,
      trackScope?.propertyId || null
    );
    for (const f of frames) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'tl-kf-diamond track-highlight';
      dot.style.left = `${this._frameToX(f)}px`;
      dot.title = `Frame ${f} — toque para ir`;
      dot.addEventListener('click', () => this.preview.scrubTo(f));
      laneEl.appendChild(dot);
    }
    lanesFrag.appendChild(laneEl);

    this._labelsCol.innerHTML = '';
    this._lanesList.innerHTML = '';
    this._labelsCol.appendChild(labelsFrag);
    this._lanesList.appendChild(lanesFrag);
  }

  invalidateRuler() {
    this._lastRulerSig = '';
    this.render();
  }

  _drawRuler(trackWidth, totalFrames) {
    const canvas = this._rulerCanvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cfg = this.pm.config;
    const theme = document.documentElement.getAttribute('data-theme') || 'light';
    const sig = `${theme}|${trackWidth}|${totalFrames}|${cfg.startFrame}|${cfg.endFrame}|${cfg.fps}|${this.pxPerFrame}|${this.timeUnit}|${dpr}`;
    if (this._lastRulerSig === sig) return;
    this._lastRulerSig = sig;

    const cs = getComputedStyle(document.documentElement);
    const rulerRange = cs.getPropertyValue('--ruler-range').trim() || 'rgba(91, 176, 224, 0.16)';
    const rulerEnd = cs.getPropertyValue('--ruler-end').trim() || 'rgba(46, 132, 184, 0.55)';
    const rulerMajor = cs.getPropertyValue('--ruler-major').trim() || 'rgba(92, 83, 71, 0.38)';
    const rulerMinor = cs.getPropertyValue('--ruler-minor').trim() || 'rgba(92, 83, 71, 0.16)';
    const rulerText = cs.getPropertyValue('--ruler-text').trim() || '#6e6354';

    const height = 34;
    canvas.width = trackWidth * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${trackWidth}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, trackWidth, height);

    const endX = this._frameToX(cfg.endFrame);
    ctx.fillStyle = rulerRange;
    ctx.fillRect(0, 0, endX, height);

    // End frame marker
    ctx.strokeStyle = rulerEnd;
    ctx.beginPath();
    ctx.moveTo(endX, 0);
    ctx.lineTo(endX, height);
    ctx.stroke();

    // Tick intervals
    const minLabelPx = 56;
    const stepCandidates = [1, 2, 5, 10, 15, 30, 60, 120, 300];
    const majorStep = stepCandidates.find((s) => s * this.pxPerFrame >= minLabelPx) || 300;
    const minorStep = Math.max(1, Math.floor(majorStep / 5));

    ctx.font = '500 10px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'top';

    for (let f = cfg.startFrame; f <= cfg.startFrame + totalFrames; f += minorStep) {
      const x = Math.round(this._frameToX(f)) + 0.5;
      const isMajor = (f - cfg.startFrame) % majorStep === 0;
      ctx.strokeStyle = isMajor ? rulerMajor : rulerMinor;
      ctx.beginPath();
      ctx.moveTo(x, isMajor ? 14 : 24);
      ctx.lineTo(x, height);
      ctx.stroke();

      if (isMajor) {
        ctx.fillStyle = rulerText;
        const label =
          this.timeUnit === 'frames'
            ? `${f}`
            : `${(f / cfg.fps).toFixed(2)}s`;
        const textX = x < 4 ? x + 7 : x + 4;
        ctx.fillText(label, textX, 4);
      }
    }
  }

  _renderTracks(trackWidth) {
    const labelsFrag = document.createDocumentFragment();
    const lanesFrag = document.createDocumentFragment();

    const kfEngine = this.pm.keyframeEngine;
    const rows = [];

    // Optional Background animation track if background has keyframes
    const bgProps = kfEngine.getAnimatedPropertiesForObject(BACKGROUND_OBJECT_ID);
    if (bgProps.length > 0) {
      rows.push({
        id: BACKGROUND_OBJECT_ID,
        name: 'Fundo da Tela',
        isLayer: true,
        isBg: true,
        depth: 0,
        collapsed: false,
        timing: null,
        animProps: bgProps,
      });
      for (const propId of bgProps) {
        rows.push({
          id: `${BACKGROUND_OBJECT_ID}:${propId}`,
          objectId: BACKGROUND_OBJECT_ID,
          propertyId: propId,
          name: propId,
          isLayer: false,
          depth: 1,
        });
      }
    }

    const flat = this.pm.layerManager.flatten();
    for (const { layer, depth } of flat) {
      const animProps = kfEngine.getAnimatedPropertiesForObject(layer.id);
      rows.push({
        id: layer.id,
        layer,
        name: layer.name,
        isLayer: true,
        depth,
        collapsed: layer.trackCollapsed,
        timing: layer.timing,
        animProps,
      });

      if (!layer.trackCollapsed) {
        for (const propId of animProps) {
          const def = this.pm.propertyRegistry.get(propId);
          let label = def ? def.label : propId;
          const spanInfo = parseSpanPropId(propId);
          if (spanInfo && Array.isArray(layer.props?.richRuns)) {
            const rIdx = layer.props.richRuns.findIndex((r) => r.id === spanInfo.runId);
            const runObj = rIdx >= 0 ? layer.props.richRuns[rIdx] : null;
            const snippet = runObj ? String(runObj.text || '').trim().slice(0, 12) : '';
            const fieldLabel = def ? def.label.replace(/^Trecho\s*·\s*/, '') : spanInfo.field;
            label = rIdx >= 0
              ? `Trecho ${rIdx + 1}${snippet ? ` (${snippet})` : ''} · ${fieldLabel}`
              : label;
          }
          rows.push({
            id: `${layer.id}:${propId}`,
            objectId: layer.id,
            propertyId: propId,
            name: label,
            isLayer: false,
            depth: depth + 1,
          });
        }
      }
    }

    for (const row of rows) {
      const isTrackActive =
        this.selectedTrack &&
        ((row.isLayer &&
          this.selectedTrack.objectId === row.id &&
          !this.selectedTrack.propertyId) ||
          (!row.isLayer &&
            this.selectedTrack.objectId === row.objectId &&
            this.selectedTrack.propertyId === row.propertyId));

      const isObjHighlight =
        this.selectedTrack &&
        row.isLayer &&
        this.selectedTrack.objectId === row.id;

      // Label cell
      const labelEl = document.createElement('div');
      labelEl.className = `tl-label-row ${row.isLayer ? 'is-layer' : 'is-prop'} ${
        row.isLayer && this.pm.layerManager.selectedIds.has(row.id) ? 'selected' : ''
      } ${isTrackActive || isObjHighlight ? 'selected-track' : ''}`;
      labelEl.style.paddingLeft = `${10 + row.depth * 12}px`;

      if (row.isLayer) {
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'tl-collapse-btn';
        toggleBtn.textContent = row.animProps.length ? (row.collapsed ? '▸' : '▾') : '·';
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (row.layer) {
            row.layer.trackCollapsed = !row.layer.trackCollapsed;
            this.render();
          }
        });
        labelEl.appendChild(toggleBtn);

        if (row.layer) {
          const isLayerSelected = this.pm.layerManager.selectedIds.has(row.layer.id);
          const selBtn = document.createElement('button');
          selBtn.type = 'button';
          selBtn.className = `tl-select-btn ${isLayerSelected ? 'selected' : ''}`;
          selBtn.setAttribute('aria-pressed', String(isLayerSelected));
          selBtn.dataset.tlSelectLayer = row.layer.id;
          selBtn.title = isLayerSelected
            ? `Remover "${row.name}" da seleção múltipla`
            : `Selecionar "${row.name}" junto com outros objetos`;
          selBtn.innerHTML = isLayerSelected
            ? `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5"/><path d="M4.5 8.2 7 10.6 11.6 5.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
            : `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3" stroke="currentColor" stroke-width="1.4"/></svg>`;
          selBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const lm = this.pm.layerManager;
            lm.toggleSelect(row.layer.id);
            const primaryId = lm.primarySelectedId;
            this.selectedTrack = primaryId ? { objectId: primaryId, propertyId: null } : null;
            this.pm.emitChange('selection');
          });
          labelEl.appendChild(selBtn);
        }

        const nameSpan = document.createElement('span');
        nameSpan.className = 'tl-label-name';
        nameSpan.textContent = row.name;
        labelEl.appendChild(nameSpan);

        labelEl.addEventListener('click', (e) => {
          if (row.layer) {
            const lm = this.pm.layerManager;
            if (e.shiftKey || e.ctrlKey || e.metaKey) {
              lm.toggleSelect(row.layer.id);
            } else {
              lm.selectOnly(row.layer.id);
            }
            const primaryId = lm.primarySelectedId;
            this.selectedTrack = primaryId ? { objectId: primaryId, propertyId: null } : null;
            this.pm.emitChange('selection');
          } else if (row.isBg) {
            this.setSelectedTrack(BACKGROUND_OBJECT_ID, null);
          }
        });
      } else {
        const propSpan = document.createElement('span');
        propSpan.className = 'tl-label-prop';
        propSpan.textContent = row.name;
        labelEl.appendChild(propSpan);

        labelEl.style.cursor = 'pointer';
        labelEl.addEventListener('click', () => {
          if (row.objectId !== BACKGROUND_OBJECT_ID && !this.pm.layerManager.selectedIds.has(row.objectId)) {
            this.pm.layerManager.selectOnly(row.objectId);
          }
          this.selectedTrack = { objectId: row.objectId, propertyId: row.propertyId };
          this.callbacks.onTrackSelected?.(this.selectedTrack);
          this.render();
        });
      }
      labelsFrag.appendChild(labelEl);

      // Lane cell
      const laneEl = document.createElement('div');
      laneEl.className = `tl-lane-row ${row.isLayer ? 'is-layer' : 'is-prop'} ${
        isTrackActive ? 'selected-track' : ''
      }`;
      laneEl.style.width = `${trackWidth}px`;
      laneEl.title = 'Clique duplo para adicionar keyframe';

      if (row.isLayer && row.timing) {
        // Duration span bar
        const startX = this._frameToX(row.timing.startFrame ?? 0);
        const endX = this._frameToX(row.timing.endFrame ?? this.pm.config.endFrame);
        const spanBar = document.createElement('div');
        spanBar.className = 'tl-duration-bar';
        spanBar.style.left = `${startX}px`;
        spanBar.style.width = `${Math.max(12, endX - startX)}px`;
        if (row.timing.playMode && row.timing.playMode !== 'normal') {
          spanBar.dataset.mode = row.timing.playMode;
        }
        laneEl.appendChild(spanBar);

        // Summary diamonds on layer row (tap to scrub, drag to move all keys at frame across selected objects)
        const allKfs = kfEngine.getKeyframesForObject(row.id);
        const uniqueFrames = [...new Set(allKfs.map((k) => k.frame))];
        for (const f of uniqueFrames) {
          const hasSelectedAtFrame = allKfs.some((k) => k.frame === f && kfEngine.selectedIds.has(k.id));
          const dot = document.createElement('button');
          dot.type = 'button';
          dot.className = `tl-kf-summary ${hasSelectedAtFrame ? 'selected' : ''} ${isObjHighlight ? 'track-highlight' : ''}`;
          dot.style.left = `${this._frameToX(f)}px`;
          dot.title = `Frame ${f} — toque para ir ou arraste para mover keyframes`;
          dot.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            const isLocked = row.isBg
              ? this.pm.backgroundManager.state.locked
              : Boolean(row.layer?.locked);
            if (isLocked) {
              this.preview.scrubTo(f);
              this.callbacks.onToast?.(row.isBg ? 'Fundo bloqueado' : 'Camada bloqueada');
              return;
            }
            const matchingIds = this._collectSummaryFrameKeyframes(row, f);
            if (!e.shiftKey) {
              kfEngine.selectedIds.clear();
            }
            for (const id of matchingIds) {
              kfEngine.selectedIds.add(id);
            }
            this._dragState = this._buildKeyframeDragState(e.clientX, {
              isSummary: true,
              summaryFrame: f,
            });
            this.render();
          });
          dot.addEventListener('dblclick', (e) => e.stopPropagation());
          laneEl.appendChild(dot);
        }
      } else if (!row.isLayer) {
        const list = kfEngine.getKeyframesForProperty(row.objectId, row.propertyId);
        // Connecting interpolation bars
        for (let i = 0; i < list.length - 1; i++) {
          const x1 = this._frameToX(list[i].frame);
          const x2 = this._frameToX(list[i + 1].frame);
          const seg = document.createElement('div');
          seg.className = 'tl-interp-bar';
          seg.style.left = `${x1}px`;
          seg.style.width = `${Math.max(2, x2 - x1)}px`;
          laneEl.appendChild(seg);
        }

        for (const kf of list) {
          const diamond = document.createElement('button');
          diamond.type = 'button';
          diamond.className = `tl-kf-diamond ${kfEngine.selectedIds.has(kf.id) ? 'selected' : ''} ${
            isTrackActive ? 'track-highlight' : ''
          }`;
          diamond.style.left = `${this._frameToX(kf.frame)}px`;
          diamond.title = `${row.name} @ Frame ${kf.frame} (${kf.interpolation})`;

          diamond.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            const lm = this.pm.layerManager;
            const rowLayer = row.objectId === BACKGROUND_OBJECT_ID ? null : lm.findLayer(row.objectId);
            const isLocked = row.objectId === BACKGROUND_OBJECT_ID
              ? this.pm.backgroundManager.state.locked
              : Boolean(rowLayer?.locked);

            if (e.shiftKey) {
              if (kfEngine.selectedIds.has(kf.id)) {
                kfEngine.selectedIds.delete(kf.id);
              } else {
                kfEngine.selectedIds.add(kf.id);
              }
            } else {
              const selectedKfs = [...kfEngine.selectedIds]
                .map((id) => kfEngine.getKeyframeById(id))
                .filter(Boolean);
              const isSingleFramePropSelection =
                kfEngine.selectedIds.has(kf.id) &&
                selectedKfs.every((sk) => sk.frame === kf.frame && sk.propertyId === kf.propertyId);

              if (!kfEngine.selectedIds.has(kf.id) || isSingleFramePropSelection) {
                kfEngine.selectedIds.clear();
                for (const id of this._collectMatchingSelectionKeyframes(kf)) {
                  kfEngine.selectedIds.add(id);
                }
              }
            }

            this.selectedTrack = { objectId: row.objectId, propertyId: row.propertyId };
            if (isLocked) {
              this._dragState = null;
              this.callbacks.onToast?.(row.objectId === BACKGROUND_OBJECT_ID ? 'Fundo bloqueado' : 'Camada bloqueada');
            } else {
              this._dragState = this._buildKeyframeDragState(e.clientX);
            }
            this.render();
            this.callbacks.onTrackSelected?.(this.selectedTrack);
            this.callbacks.onKeyframeSelected?.(kf);
          });

          diamond.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            kfEngine.selectedIds.clear();
            kfEngine.selectedIds.add(kf.id);
            this.callbacks.onOpenCurveEditor?.(kf);
          });

          laneEl.appendChild(diamond);
        }
      }

      this._bindLaneDoubleClick(laneEl, row);
      lanesFrag.appendChild(laneEl);
    }

    this._labelsCol.innerHTML = '';
    this._lanesList.innerHTML = '';
    this._labelsCol.appendChild(labelsFrag);
    this._lanesList.appendChild(lanesFrag);
  }

  _bindLaneDoubleClick(laneEl, row) {
    laneEl.addEventListener('dblclick', (e) => {
      if (e.target.closest('.tl-kf-diamond, .tl-kf-summary')) return;
      e.preventDefault();
      this._triggerLaneDoubleAdd(row, e.clientX, laneEl);
    });

    let tapStart = null;
    laneEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      if (e.target.closest('.tl-kf-diamond, .tl-kf-summary')) return;
      tapStart = { x: e.clientX, y: e.clientY, time: performance.now() };
    });

    laneEl.addEventListener('pointerup', (e) => {
      if ((e.pointerType !== 'touch' && e.pointerType !== 'pen') || !tapStart) return;
      const dx = Math.abs(e.clientX - tapStart.x);
      const dy = Math.abs(e.clientY - tapStart.y);
      const dt = performance.now() - tapStart.time;
      tapStart = null;
      if (dx > 16 || dy > 16 || dt > 300) return;

      const now = performance.now();
      const prev = this._lastTouchTap;
      if (
        prev &&
        prev.rowId === row.id &&
        now - prev.time < 340 &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 32
      ) {
        this._lastTouchTap = null;
        this._triggerLaneDoubleAdd(row, e.clientX, laneEl);
      } else {
        this._lastTouchTap = { rowId: row.id, x: e.clientX, y: e.clientY, time: now };
      }
    });
  }

  _collectMatchingSelectionKeyframes(primaryKf) {
    if (!primaryKf) return [];
    const ids = [primaryKf.id];
    const lm = this.pm.layerManager;
    const kfEngine = this.pm.keyframeEngine;

    if (lm.selectedIds.size > 1 && lm.selectedIds.has(primaryKf.objectId)) {
      for (const target of lm.getSelectedLayers()) {
        if (!target || target.locked || target.id === primaryKf.objectId) continue;
        const list = kfEngine.getKeyframesForProperty(target.id, primaryKf.propertyId);
        for (const k of list) {
          if (k.frame === primaryKf.frame) {
            ids.push(k.id);
          }
        }
      }
    }
    return ids;
  }

  _collectSummaryFrameKeyframes(row, frame) {
    const kfEngine = this.pm.keyframeEngine;
    const lm = this.pm.layerManager;
    const primaryKfs = kfEngine.getKeyframesForObject(row.id).filter((k) => k.frame === frame);
    if (!primaryKfs.length) return [];

    const ids = primaryKfs.map((k) => k.id);
    if (row.isBg) return ids;

    if (lm.selectedIds.size > 1 && lm.selectedIds.has(row.id)) {
      const propSet = new Set(primaryKfs.map((k) => k.propertyId));
      for (const target of lm.getSelectedLayers()) {
        if (!target || target.locked || target.id === row.id) continue;
        const targetKfs = kfEngine.getKeyframesForObject(target.id);
        for (const k of targetKfs) {
          if (k.frame === frame && propSet.has(k.propertyId)) {
            ids.push(k.id);
          }
        }
      }
    }
    return ids;
  }

  _buildKeyframeDragState(startX, extra = {}) {
    const kfEngine = this.pm.keyframeEngine;
    const lm = this.pm.layerManager;
    const origins = new Map();
    const objectIds = new Set();

    for (const id of kfEngine.selectedIds) {
      const kf = kfEngine.getKeyframeById(id);
      if (!kf) continue;
      if (kf.objectId === BACKGROUND_OBJECT_ID) {
        if (this.pm.backgroundManager.state.locked) continue;
      } else {
        const layer = lm.findLayer(kf.objectId);
        if (layer?.locked) continue;
      }
      origins.set(kf.id, kf.frame);
      objectIds.add(kf.objectId);
    }

    return {
      type: 'keyframe',
      startX,
      lastDelta: 0,
      moved: false,
      pushedHistory: false,
      origins,
      movedObjCount: objectIds.size,
      ...extra,
    };
  }

  _triggerLaneDoubleAdd(row, clientX, laneEl) {
    const now = performance.now();
    if (now - this._lastLaneAddAt < 380) return;
    this._lastLaneAddAt = now;
    this._addKeyframeAtLaneX(row, clientX, laneEl);
  }

  _evaluatePropertyAtFrame(objectId, propertyId, frame) {
    if (objectId === BACKGROUND_OBJECT_ID) {
      const bgEval = this.pm.backgroundManager.evaluateAt(frame);
      if (propertyId === 'bgColor') return bgEval.color;
      if (propertyId === 'bgGradientAngle') return bgEval.gradientAngle;
      if (propertyId === 'bgGradientStops') return bgEval.gradientStops;
      if (propertyId === 'bgOpacity') return bgEval.opacity;
      return undefined;
    }
    const layer = this.pm.layerManager.findLayer(objectId);
    if (!layer) return undefined;
    let baseVal = layer.props[propertyId];
    const spanInfo = parseSpanPropId(propertyId);
    if (spanInfo && Array.isArray(layer.props?.richRuns)) {
      const runObj = layer.props.richRuns.find((r) => r.id === spanInfo.runId);
      if (runObj) {
        baseVal = runObj[spanInfo.field] !== null && runObj[spanInfo.field] !== undefined
          ? runObj[spanInfo.field]
          : layer.props[spanInfo.field];
      }
    }
    return this.pm.keyframeEngine.evaluateProperty(
      objectId,
      propertyId,
      frame,
      baseVal,
      layer.timing
    );
  }

  _getInheritedEasing(objectId, propertyId, frame) {
    const list = this.pm.keyframeEngine.getKeyframesForProperty(objectId, propertyId);
    const ref = [...list].reverse().find((k) => k.frame < frame) || list[0];
    return {
      interpolation: ref ? ref.interpolation : 'ease-in-out',
      bezier: ref && Array.isArray(ref.bezier) ? [...ref.bezier] : [0.42, 0, 0.58, 1],
    };
  }

  _addKeyframeAtLaneX(row, clientX, laneEl) {
    const rect = laneEl.getBoundingClientRect();
    const x = Math.max(0, clientX - rect.left);
    const frame = Math.max(this.pm.config.startFrame, Math.round(this._xToFrame(x)));
    if (this.preview.playing) this.preview.pause();

    const kfEngine = this.pm.keyframeEngine;

    if (!row.isLayer) {
      if (row.objectId === BACKGROUND_OBJECT_ID) {
        if (this.pm.backgroundManager.state.locked) {
          this.callbacks.onToast?.('Fundo bloqueado');
          return;
        }
      } else {
        const layer = this.pm.layerManager.findLayer(row.objectId);
        if (!layer) return;
        if (layer.locked) {
          this.callbacks.onToast?.('Camada bloqueada');
          return;
        }
        const lm = this.pm.layerManager;
        const isMultiTarget = lm.selectedIds.size > 1 && lm.selectedIds.has(layer.id);
        if (!isMultiTarget) {
          lm.selectOnly(layer.id);
        } else {
          const targets = lm.getSelectedLayers().filter(
            (l) => !l.locked && this.pm.propertyRegistry.supportsProperty(l, row.propertyId)
          );
          if (targets.length > 0) {
            const missingTargets = targets.filter(
              (t) => !kfEngine.getKeyframesForProperty(t.id, row.propertyId).some((k) => k.frame === frame)
            );
            if (missingTargets.length === 0) {
              kfEngine.selectedIds.clear();
              for (const t of targets) {
                const ex = kfEngine.getKeyframesForProperty(t.id, row.propertyId).find((k) => k.frame === frame);
                if (ex) kfEngine.selectedIds.add(ex.id);
              }
              this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
              this.pm.emitChange('timeline');
              this.callbacks.onToast?.(`Keyframes "${row.name}" de ${targets.length} objeto(s) selecionados`);
              return;
            }
            this.pm.pushHistory();
            kfEngine.selectedIds.clear();
            for (const t of missingTargets) {
              const value = this._evaluatePropertyAtFrame(t.id, row.propertyId, frame);
              if (value === undefined) continue;
              const { interpolation, bezier } = this._getInheritedEasing(t.id, row.propertyId, frame);
              const kf = kfEngine.setKeyframe({
                objectId: t.id,
                propertyId: row.propertyId,
                frame,
                fps: this.pm.config.fps,
                value,
                interpolation,
                bezier,
              });
              kfEngine.selectedIds.add(kf.id);
              t.trackCollapsed = false;
            }
            this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
            this.pm.emitChange('timeline');
            this.callbacks.onToast?.(`Keyframe "${row.name}" adicionado em ${missingTargets.length} objeto(s) no frame ${frame}`);
            return;
          }
        }
      }

      const existing = kfEngine
        .getKeyframesForProperty(row.objectId, row.propertyId)
        .find((k) => k.frame === frame);
      if (existing) {
        kfEngine.selectedIds.clear();
        kfEngine.selectedIds.add(existing.id);
        this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
        this.pm.emitChange('timeline');
        this.callbacks.onKeyframeSelected?.(existing);
        this.callbacks.onToast?.(`Keyframe "${row.name}" no frame ${frame} selecionado`);
        return;
      }

      const value = this._evaluatePropertyAtFrame(row.objectId, row.propertyId, frame);
      if (value === undefined) return;
      const { interpolation, bezier } = this._getInheritedEasing(row.objectId, row.propertyId, frame);

      this.pm.pushHistory();
      const kf = kfEngine.setKeyframe({
        objectId: row.objectId,
        propertyId: row.propertyId,
        frame,
        fps: this.pm.config.fps,
        value,
        interpolation,
        bezier,
      });

      kfEngine.selectedIds.clear();
      kfEngine.selectedIds.add(kf.id);
      this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
      this.pm.emitChange('timeline');
      this.callbacks.onKeyframeSelected?.(kf);
      this.callbacks.onToast?.(`Keyframe "${row.name}" adicionado no frame ${frame}`);
      return;
    }

    // Layer or Background header track double-click
    if (row.isBg) {
      if (this.pm.backgroundManager.state.locked) {
        this.callbacks.onToast?.('Fundo bloqueado');
        return;
      }
      const targetProps = row.animProps.length > 0 ? row.animProps : ['bgColor', 'bgOpacity'];
      const missing = targetProps.filter(
        (propId) => !kfEngine.getKeyframesForProperty(BACKGROUND_OBJECT_ID, propId).some((k) => k.frame === frame)
      );
      if (missing.length === 0) {
        this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
        this.pm.emitChange('timeline');
        this.callbacks.onToast?.(`Keyframes do fundo já existem no frame ${frame}`);
        return;
      }
      this.pm.pushHistory();
      kfEngine.selectedIds.clear();
      for (const propId of missing) {
        const value = this._evaluatePropertyAtFrame(BACKGROUND_OBJECT_ID, propId, frame);
        const { interpolation, bezier } = this._getInheritedEasing(BACKGROUND_OBJECT_ID, propId, frame);
        const kf = kfEngine.setKeyframe({
          objectId: BACKGROUND_OBJECT_ID,
          propertyId: propId,
          frame,
          fps: this.pm.config.fps,
          value,
          interpolation,
          bezier,
        });
        kfEngine.selectedIds.add(kf.id);
      }
      this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
      this.pm.emitChange('timeline');
      this.callbacks.onToast?.(`${missing.length} keyframe(s) do fundo adicionado(s) no frame ${frame}`);
      return;
    }

    if (!row.layer) return;
    if (row.layer.locked) {
      this.callbacks.onToast?.('Camada bloqueada');
      return;
    }

    const lm = this.pm.layerManager;
    const isMultiLayer = lm.selectedIds.size > 1 && lm.selectedIds.has(row.layer.id);
    if (isMultiLayer) {
      const targets = lm.getSelectedLayers().filter((l) => !l.locked);
      const baseProps = row.animProps.length > 0 ? row.animProps : ['translateX', 'translateY'];
      const commonProps = baseProps.filter((propId) =>
        targets.every((t) => this.pm.propertyRegistry.supportsProperty(t, propId))
      );
      const propsToUse = commonProps.length > 0 ? commonProps : ['translateX', 'translateY'];

      this.pm.pushHistory();
      kfEngine.selectedIds.clear();
      let createdCount = 0;
      const touchedTargets = new Set();
      for (const target of targets) {
        target.trackCollapsed = false;
        for (const propId of propsToUse) {
          if (!this.pm.propertyRegistry.supportsProperty(target, propId)) continue;
          const existing = kfEngine.getKeyframesForProperty(target.id, propId).find((k) => k.frame === frame);
          if (existing) {
            kfEngine.selectedIds.add(existing.id);
            continue;
          }
          const value = this._evaluatePropertyAtFrame(target.id, propId, frame);
          if (value === undefined) continue;
          const { interpolation, bezier } = this._getInheritedEasing(target.id, propId, frame);
          const kf = kfEngine.setKeyframe({
            objectId: target.id,
            propertyId: propId,
            frame,
            fps: this.pm.config.fps,
            value,
            interpolation,
            bezier,
          });
          kfEngine.selectedIds.add(kf.id);
          createdCount++;
          touchedTargets.add(target.id);
        }
      }
      this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
      this.pm.emitChange('timeline');
      if (createdCount > 0) {
        this.callbacks.onToast?.(`${createdCount} keyframe(s) em comum adicionado(s) em ${touchedTargets.size} objeto(s) no frame ${frame}`);
      } else {
        this.callbacks.onToast?.(`Keyframes de ${targets.length} objeto(s) selecionados no frame ${frame}`);
      }
      return;
    }

    lm.selectOnly(row.layer.id);
    row.layer.trackCollapsed = false;

    const targetProps = row.animProps.length > 0 ? row.animProps : ['translateX', 'translateY'];
    const missing = targetProps.filter(
      (propId) => !kfEngine.getKeyframesForProperty(row.layer.id, propId).some((k) => k.frame === frame)
    );

    if (missing.length === 0) {
      kfEngine.selectedIds.clear();
      for (const propId of targetProps) {
        const existing = kfEngine
          .getKeyframesForProperty(row.layer.id, propId)
          .find((k) => k.frame === frame);
        if (existing) kfEngine.selectedIds.add(existing.id);
      }
      this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
      this.pm.emitChange('timeline');
      this.callbacks.onToast?.(`Keyframes de "${row.layer.name}" no frame ${frame} selecionados`);
      return;
    }

    this.pm.pushHistory();
    kfEngine.selectedIds.clear();
    for (const propId of missing) {
      const value = this._evaluatePropertyAtFrame(row.layer.id, propId, frame);
      if (value === undefined) continue;
      const { interpolation, bezier } = this._getInheritedEasing(row.layer.id, propId, frame);
      const kf = kfEngine.setKeyframe({
        objectId: row.layer.id,
        propertyId: propId,
        frame,
        fps: this.pm.config.fps,
        value,
        interpolation,
        bezier,
      });
      kfEngine.selectedIds.add(kf.id);
    }

    this.pm.currentFrame = Math.min(this.pm.config.endFrame, frame);
    this.pm.emitChange('timeline');
    this.callbacks.onToast?.(`${missing.length} keyframe(s) adicionado(s) em "${row.layer.name}" no frame ${frame}`);
  }
}
