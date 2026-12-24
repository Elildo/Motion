/**
 * MobileInterface
 * Full mobile-first & desktop-adaptive studio interface controller.
 */

import { BACKGROUND_OBJECT_ID } from './background-manager.js';
import { LAYER_TYPE_META, LAYER_TYPE_GROUPS } from './layer-manager.js';
import { SHAPE_PRESET_CATEGORIES, SHAPE_PRESETS, applyShapePreset, getShapePresetIconSvg } from './shape-presets.js';
import {
  STROKE_PRESET_CATEGORIES,
  STROKE_PRESETS,
  resolveStrokeTargets,
  applyStrokePreset,
  clearStrokeAnimations,
  hasStrokeAnimation,
  getStrokePresetIconSvg,
} from './stroke-presets.js';
import { INTERPOLATION_MODES } from './interpolation-engine.js';
import {
  TEXT_REVEAL_MODES,
  TEXT_ANIM_UNITS,
  TEXT_ANIM_DIRECTIONS,
  TEXT_ANIM_EASINGS,
  TEXT_CURSOR_STYLES,
  SPAN_PROP_DEFS,
  makeSpanPropId,
  parseSpanPropId,
  createRichRun,
  ensureRichRuns,
  syncTextContentFromRuns,
  splitRunSelection,
  splitRunsByGranularity,
  resetRunFormatting,
  evaluateRunAtFrame,
  fontCompatibilityManager,
  TextToPathConverter,
} from './rich-text-engine.js';

const DISCRETE_OPTION_LABELS = {
  textRevealMode: Object.fromEntries(TEXT_REVEAL_MODES.map((m) => [m.id, m.label])),
  textAnimUnit: {
    auto: 'Automático',
    char: 'Por Caractere',
    word: 'Por Palavra',
    span: 'Por Trecho (<tspan>)',
  },
  textAnimDirection: {
    up: 'De Baixo ↑',
    down: 'De Cima ↓',
    left: 'Da Direita ←',
    right: 'Da Esquerda →',
    alternate: 'Alternada ⇅',
  },
  textAnimEasing: {
    'ease-out': 'Suave (Ease Out)',
    linear: 'Linear',
    'back-out': 'Elástica (Overshoot)',
    bounce: 'Quique (Bounce)',
  },
  textAnimReverse: {
    false: 'Direta (Início → Fim)',
    true: 'Reversa (Fim → Início)',
  },
  textCursor: {
    bar: 'Barra (|)',
    block: 'Bloco (▌)',
    underscore: 'Sublinhado (_)',
    none: 'Sem Cursor',
  },
};

const TEXT_ANIM_PROP_IDS = [
  'textRevealMode',
  'textRevealProgress',
  'textAnimUnit',
  'textAnimDirection',
  'textAnimEasing',
  'textAnimReverse',
  'textCursor',
  'textWaveFreq',
  'textHighlightColor',
  'textCharStagger',
  'textCharScatter',
  'textCharRotateAmp',
];

import { ViewportController, clampZoom } from './viewport-controller.js';
import {
  parseColorToRgb,
  rgbToHex,
  rgbToHsv,
  hsvToHex,
  normalizePastedColor,
  getComplementaryColor,
  paintColorWheelCanvas,
  computeSymmetricHandlePositions,
  CompositionSampler,
} from './color-tools.js';

export class MobileInterface {
  constructor({ projectManager, svgRenderer, previewEngine, timelineManager, exportEngine, bezierEditor }) {
    this.pm = projectManager;
    this.renderer = svgRenderer;
    this.preview = previewEngine;
    this.timeline = timelineManager;
    this.exporter = exportEngine;
    this.bezierEditor = bezierEditor;

    this.activeInspectorTab = 'properties'; // 'properties' | 'color' | 'stroke'
    this.propsSheetState = 'closed'; // 'closed' | 'compact' | 'expanded'
    this.layersOpen = false;
    this.layersSearchQuery = '';
    this.layersAddMenuOpen = false;
    this._layersScrollTop = 0;

    this.textStudioOpen = false;
    this.projectDrawerOpen = false;
    this.createMenuOpen = false;
    this.colorEditTarget = 'fill'; // 'fill' | 'stroke'
    this.eyedropperTarget = 'fill'; // 'fill' | 'stroke'
    this.eyedropperReturnTool = null;
    this.eyedropperReturnSheet = null;
    this.lastPickedColor = '#38bdf8';
    this.wheelSymmetric = true;
    this._wheelHueCache = null;

    this.desktopRightTab = 'properties'; // 'properties' | 'color' | 'text' | 'stroke' | 'project'
    this.tlSize = 'compact'; // 'compact' | 'expanded' | 'mini'
    this.openAccordions = new Set(['transform', 'geometry', 'fill', 'stroke', 'opacity', 'typography']);
    this.multiSelectLayersMode = false;

    this.selectedRunIdx = 0;
    this.textEditScope = 'run'; // 'run' | 'object'
    this.textPanelTab = 'content'; // 'content' | 'style' | 'animation' | 'fonts'
    this.textAnimOptions = { anchor: 'playhead', durationSec: 1.5, cascadeFrames: 8 };
    this.shapeAnimOptions = { anchor: 'playhead', durationSec: 1, cascadeFrames: 6, intensity: 1, replaceExisting: true };
    this.strokeAnimOptions = { anchor: 'playhead', durationSec: 1.5, cascadeFrames: 6, intensity: 1, replaceExisting: true };
    this._textSelectionRange = { start: 0, end: 0 };
    this.textToPathConverter = new TextToPathConverter(fontCompatibilityManager);

    this._zoomMenuOpen = false;
    this._toastTimer = null;
    this._dirtyPanels = new Set(['properties', 'anim', 'color', 'text', 'layers', 'stroke', 'project']);
    this._pendingInspectorRaf = null;
    this._lastFrameReadout = '';
    this._lastDimsReadout = '';
    this._lastFpsLabel = '';
    this._lastTapCanvasLayer = null;

    this.viewport = new ViewportController({
      projectManager,
      svgRenderer,
      onChange: (ev) => this._handleViewportChange(ev),
    });
    this.sampler = new CompositionSampler(projectManager, svgRenderer, this.viewport);
  }

  init() {
    this._cacheElements();
    this.renderer.mount(this.svgEl);
    this.viewport.mount({
      viewportEl: this.canvasViewport,
      transformEl: this.canvasTransform,
      svgEl: this.svgEl,
    });

    this.timeline.callbacks.onTrackSelected = (track) => this._onTimelineTrackSelected(track);
    this.timeline.mount(this.panels.timeline);

    this._bindTopBar();
    this._bindNavigationTools();
    this._bindCanvasTools();
    this._bindCanvasInteractions();
    this._bindTransport();
    this._bindDockAndResponsive();
    this._bindModal();

    this.pm.onChange((reason) => {
      this.sampler.invalidate();
      if (reason === 'frame') {
        this.timeline.updatePlayhead();
        this._updateReadouts();
        if (!this.preview.playing) {
          this._syncInspectorOnFrameChange();
        }
        return;
      }
      this.refreshAll();
    });

    this.viewport.fitArtboard();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => this.viewport.fitArtboard());
    }
    this.refreshAll();
  }

  _cacheElements() {
    this.appEl = document.getElementById('mvs-app');
    this.inputProjectName = document.getElementById('input-project-name');
    this.svgEl = document.getElementById('mvs-svg-canvas');
    this.canvasViewport = document.getElementById('canvas-viewport');
    this.canvasTransform = document.getElementById('canvas-transform');
    this.stageDimsMeta = document.getElementById('stage-dims-meta');
    this.stageFpsMeta = document.getElementById('stage-fps-meta');
    this.btnZoomIndicator = document.getElementById('btn-zoom-indicator');
    this.transportReadout = document.getElementById('transport-readout');

    this.selControlsBar = document.getElementById('mvs-sel-controls');
    this.zoomControlsBar = document.getElementById('mvs-zoom-controls');
    this.eyedropControlsBar = document.getElementById('mvs-eyedropper-controls');
    this.eyedropLiveSwatch = document.getElementById('eyedrop-live-swatch');
    this.eyedropLiveHex = document.getElementById('eyedrop-live-hex');
    this.btnEyedropNative = document.getElementById('btn-eyedrop-native');
    this.eyedropLoupe = document.getElementById('mvs-eyedrop-loupe');
    this.eyedropLoupeRing = document.getElementById('eyedrop-loupe-ring');
    this.eyedropLoupeCanvas = document.getElementById('eyedrop-loupe-canvas');
    this.eyedropLoupeHex = document.getElementById('eyedrop-loupe-hex');
    this.eyedropLoupeOpp = document.getElementById('eyedrop-loupe-opp');
    this.overlapPickerBar = document.getElementById('mvs-overlap-picker');

    this.btnUndo = document.getElementById('btn-undo');
    this.btnRedo = document.getElementById('btn-redo');
    this.btnThemeToggle = document.getElementById('btn-theme-toggle');
    this.btnPlayPause = document.getElementById('btn-play-pause');
    this.btnKfPrev = document.getElementById('btn-kf-prev');
    this.btnKfNext = document.getElementById('btn-kf-next');
    this.btnLoop = document.getElementById('btn-loop');
    this.btnReverse = document.getElementById('btn-reverse');
    this.btnPingPong = document.getElementById('btn-pingpong');
    this.selectSpeed = document.getElementById('select-speed');
    this.btnPathEdit = document.getElementById('btn-path-edit');

    // Floating Canvas Controls & Context Bar
    this.createFloating = document.getElementById('mvs-create-floating');
    this.btnCreateToggle = document.getElementById('btn-create-toggle');
    this.createPopover = document.getElementById('mvs-create-popover');
    this.contextBar = document.getElementById('mvs-context-bar');
    this.btnCtxProps = document.getElementById('btn-ctx-props');
    this.btnCtxAnim = document.getElementById('btn-ctx-anim');
    this.btnCtxText = document.getElementById('btn-ctx-text');
    this.btnCtxPath = document.getElementById('btn-ctx-path');
    this.btnCtxColor = document.getElementById('btn-ctx-color');
    this.btnCtxKey = document.getElementById('btn-ctx-key');
    this.btnCtxClearAnim = document.getElementById('btn-ctx-clear-anim');

    // Independent 3-State Layers System
    this.btnLayersFab = document.getElementById('btn-layers-fab');
    this.layersFabCount = document.getElementById('layers-fab-count');
    this.layersDrawerCount = document.getElementById('layers-drawer-count');
    this.layersBackdrop = document.getElementById('mvs-layers-backdrop');
    this.layersDrawer = document.getElementById('mvs-layers-drawer');
    this.btnLayersAddToggle = document.getElementById('btn-layers-add-toggle');
    this.layersAddMenu = document.getElementById('mvs-layers-add-menu');
    this.btnLayersClose = document.getElementById('btn-layers-close');

    // Left Project Drawer
    this.btnProjectMenu = document.getElementById('btn-project-menu');
    this.projectBackdrop = document.getElementById('mvs-project-backdrop');
    this.projectDrawer = document.getElementById('mvs-project-drawer');
    this.btnProjectClose = document.getElementById('btn-project-close');

    // Contextual Properties Bottom Sheet
    this.propsBackdrop = document.getElementById('mvs-props-backdrop');
    this.propsSheet = document.getElementById('mvs-props-sheet');
    this.propsSheetHandle = document.getElementById('props-sheet-handle');
    this.btnPropsToggleSize = document.getElementById('btn-props-toggle-size');
    this.btnCloseInspector = document.getElementById('btn-close-inspector');
    this.inspectorBody = document.getElementById('mvs-inspector-body');

    // Dedicated Typography Studio
    this.textBackdrop = document.getElementById('mvs-text-backdrop');
    this.textStudio = document.getElementById('mvs-text-studio');
    this.textStudioBody = this.textStudio?.querySelector('.mvs-text-studio-body');
    this.textStudioLayerName = document.getElementById('text-studio-layer-name');
    this.btnTextDone = document.getElementById('btn-text-done');

    // Desktop Slots & Timeline
    this.desktopLeft = document.getElementById('desktop-layers-slot');
    this.desktopRight = document.getElementById('desktop-inspector-slot');
    this.timelineDock = document.getElementById('mvs-timeline-dock');
    this.tlStateLabel = document.getElementById('tl-state-label');

    this.panels = {
      timeline: document.getElementById('panel-timeline'),
      properties: document.getElementById('panel-properties'),
      anim: document.getElementById('panel-anim'),
      color: document.getElementById('panel-color'),
      text: document.getElementById('panel-text'),
      layers: document.getElementById('panel-layers'),
      stroke: document.getElementById('panel-stroke'),
      project: document.getElementById('panel-project'),
    };

    this.modalBackdrop = document.getElementById('mvs-modal-backdrop');
    this.modalTitle = document.getElementById('mvs-modal-title');
    this.modalBody = document.getElementById('mvs-modal-body');
    this.toastEl = document.getElementById('mvs-toast');
  }

  showToast(msg) {
    if (!this.toastEl) return;
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toastEl.hidden = true;
    }, 2800);
  }

  _handleViewportChange(ev) {
    if (!ev) return;
    if (ev.type === 'zoom') {
      this._updateZoomIndicator();
    } else if (ev.type === 'tool') {
      if (ev.tool === 'eyedropper') {
        this.sampler.prepareSnapshot();
      } else if (this.eyedropLoupe) {
        this.eyedropLoupe.hidden = true;
      }
      this._syncNavToolbarUI();
    } else if (ev.type === 'selection-mode' || ev.type === 'selection-op') {
      this._syncNavToolbarUI();
    }
  }

  _updateZoomIndicator() {
    if (this.btnZoomIndicator) {
      this.btnZoomIndicator.textContent = this.viewport.getZoomPercentLabel();
      this.btnZoomIndicator.classList.toggle('active', this._zoomMenuOpen || this.viewport.tool === 'zoom');
    }
  }

  _syncNavToolbarUI() {
    const tool = this.viewport.tool;
    if (this.canvasViewport) {
      this.canvasViewport.setAttribute('data-nav-tool', tool);
      if (tool !== 'hand') this.canvasViewport.classList.remove('is-panning');
    }
    document.querySelectorAll('[data-nav-tool]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-nav-tool') === tool);
    });
    if (this.selControlsBar) {
      this.selControlsBar.hidden = !(tool === 'marquee' || tool === 'lasso');
      this.selControlsBar.querySelectorAll('[data-sel-mode]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-sel-mode') === this.viewport.selectionMode);
      });
      this.selControlsBar.querySelectorAll('[data-sel-op]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-sel-op') === this.viewport.selectionOp);
      });
      if (this.selByTypePicker) {
        const types = this.pm.layerManager.getAvailableLayerTypes({ includeHidden: true });
        const sig = types.map((t) => `${t.type}:${t.count}`).join('|');
        if (this.selByTypePicker.dataset.sig !== sig) {
          this.selByTypePicker.dataset.sig = sig;
          this.selByTypePicker.innerHTML = `<option value="">Por tipo...</option>${types
            .map((t) => `<option value="${this._esc(t.type)}">${this._esc(t.plural)} (${t.count})</option>`)
            .join('')}`;
        }
        this.selByTypePicker.disabled = types.length === 0;
      }
    }
    if (this.zoomControlsBar) {
      this.zoomControlsBar.hidden = !(tool === 'zoom' || this._zoomMenuOpen);
    }
    if (this.eyedropControlsBar) {
      this.eyedropControlsBar.hidden = tool !== 'eyedropper';
      this.eyedropControlsBar.querySelectorAll('[data-eyedrop-target]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-eyedrop-target') === this.eyedropperTarget);
      });
      if (this.eyedropLiveSwatch) this.eyedropLiveSwatch.style.background = this.lastPickedColor;
      if (this.eyedropLiveHex) this.eyedropLiveHex.textContent = this.lastPickedColor.toUpperCase();
      if (this.btnEyedropNative) {
        this.btnEyedropNative.hidden = !(typeof window !== 'undefined' && 'EyeDropper' in window);
      }
    }
    if (this.overlapPickerBar && tool !== 'pointer') {
      this.overlapPickerBar.hidden = true;
    }
    this._updateZoomIndicator();
  }

  _isDesktop() {
    return typeof window !== 'undefined' && window.innerWidth >= 960;
  }

  _isPanelVisible(name) {
    if (this._isDesktop()) {
      if (name === 'layers') return true;
      return this.desktopRightTab === name;
    }
    if (name === 'layers') return this.layersOpen;
    if (name === 'text') return this.textStudioOpen;
    if (name === 'project') return this.projectDrawerOpen;
    return this.propsSheetState !== 'closed' && this.activeInspectorTab === name;
  }

  _renderPanelByName(name) {
    this._dirtyPanels.delete(name);
    if (name === 'properties') this._renderPropertiesPanel();
    else if (name === 'anim') this._renderAnimPanel();
    else if (name === 'color') this._renderColorPanel();
    else if (name === 'text') this._renderTextPanel();
    else if (name === 'layers') this._renderLayersPanel();
    else if (name === 'stroke') this._renderStrokePanel();
    else if (name === 'project') this._renderProjectPanel();
  }

  _markAndRenderVisiblePanels(names = ['properties', 'anim', 'color', 'text', 'layers', 'stroke', 'project']) {
    for (const n of names) this._dirtyPanels.add(n);
    for (const n of names) {
      if (this._isPanelVisible(n)) {
        this._renderPanelByName(n);
      }
    }
  }

  _flushDirtyTab(name) {
    if (name && this._dirtyPanels.has(name) && this._isPanelVisible(name)) {
      this._renderPanelByName(name);
    }
  }

  _syncInspectorOnFrameChange() {
    this._dirtyPanels.add('properties');
    this._dirtyPanels.add('anim');
    this._dirtyPanels.add('color');
    this._dirtyPanels.add('text');
    this._dirtyPanels.add('stroke');

    const run = () => {
      this._pendingInspectorRaf = null;
      const active = document.activeElement;
      const isEditingField = active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
      for (const pName of ['properties', 'anim', 'color', 'text', 'stroke']) {
        const panelEl = this.panels[pName];
        if (this._isPanelVisible(pName) && (!isEditingField || !panelEl?.contains(active))) {
          this._renderPanelByName(pName);
        }
      }
    };

    if (typeof requestAnimationFrame !== 'function') {
      run();
      return;
    }
    if (this._pendingInspectorRaf) return;
    this._pendingInspectorRaf = requestAnimationFrame(run);
  }

  _onTimelineTrackSelected() {
    const active = document.activeElement;
    const isEditing = active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
    this._dirtyPanels.add('properties');
    this._dirtyPanels.add('anim');
    this._dirtyPanels.add('color');
    this._dirtyPanels.add('text');
    this._dirtyPanels.add('stroke');
    if (!isEditing) {
      for (const pName of ['properties', 'anim', 'color', 'text', 'stroke']) {
        if (this._isPanelVisible(pName)) this._renderPanelByName(pName);
      }
    }
    this._syncContextBar();
  }

  _syncLayersCounts() {
    const allCount = this.pm.layerManager.flattenAll().length;
    const selCount = this.pm.layerManager.selectedIds.size;
    if (this.layersFabCount) {
      this.layersFabCount.textContent = String(allCount);
    }
    if (this.layersDrawerCount) {
      this.layersDrawerCount.textContent = selCount > 1
        ? `${allCount} objetos · ${selCount} sel.`
        : `${allCount} ${allCount === 1 ? 'objeto' : 'objetos'}`;
    }
  }

  _syncContextBar() {
    const primary = this.pm.layerManager.getPrimarySelected();
    const selectedLayers = this.pm.layerManager.getSelectedLayers();
    const selCount = selectedLayers.length;
    const allText = selCount > 0 && selectedLayers.every((l) => l.type === 'text');
    const singlePath = selCount === 1 && primary?.type === 'path';
    const allPaintable = selCount > 0 && selectedLayers.every((l) => l.type !== 'group');
    if (this.textStudioLayerName) {
      this.textStudioLayerName.textContent = allText
        ? (selCount > 1 ? `${selCount} textos selecionados` : primary.name)
        : 'Nenhum texto selecionado';
    }
    if (!this.contextBar) return;
    if (!primary || this._isDesktop()) {
      this.contextBar.hidden = true;
      return;
    }
    this.contextBar.hidden = false;
    if (this.btnCtxAnim) this.btnCtxAnim.hidden = allText;
    if (this.btnCtxText) this.btnCtxText.hidden = !allText;
    if (this.btnCtxPath) this.btnCtxPath.hidden = !singlePath;
    if (this.btnCtxColor) this.btnCtxColor.hidden = !allPaintable;
    if (this.btnCtxProps) {
      const lbl = this.btnCtxProps.querySelector('span');
      if (lbl) lbl.textContent = selCount > 1 ? `Propriedades (${selCount})` : 'Propriedades';
    }
    if (this.btnCtxClearAnim) {
      const hasAnim = selectedLayers.some((l) => l && !l.locked && this.pm.hasObjectAnimation(l));
      this.btnCtxClearAnim.hidden = !hasAnim;
    }
  }

  refreshAll() {
    const cfg = this.pm.config;
    if (this.inputProjectName && this.inputProjectName.value !== cfg.name) {
      this.inputProjectName.value = cfg.name;
    }
    if (this.btnUndo) this.btnUndo.disabled = this.pm.undoStack.length === 0;
    if (this.btnRedo) this.btnRedo.disabled = this.pm.redoStack.length === 0;

    this.viewport.applyTransform();
    this._syncNavToolbarUI();
    this._syncLayersCounts();
    this._syncContextBar();
    this.renderer.renderFrame(this.pm.currentFrame, !this.preview.playing);
    this.timeline.render();
    this._updateReadouts();
    this._markAndRenderVisiblePanels(['properties', 'anim', 'color', 'text', 'layers', 'stroke', 'project']);
  }

  _updateReadouts() {
    const cfg = this.pm.config;
    const f = Math.round(this.pm.currentFrame);
    const sec = (f / cfg.fps).toFixed(2);
    const frameText = `F ${String(f).padStart(4, '0')} · ${sec}s`;
    if (frameText !== this._lastFrameReadout && this.transportReadout) {
      this._lastFrameReadout = frameText;
      this.transportReadout.textContent = frameText;
    }
    const totalSec = ((cfg.endFrame - cfg.startFrame) / cfg.fps).toFixed(2);
    const dimsText = `${cfg.width} × ${cfg.height} · ${cfg.fps} fps · ${totalSec}s`;
    if (dimsText !== this._lastDimsReadout && this.stageDimsMeta) {
      this._lastDimsReadout = dimsText;
      this.stageDimsMeta.textContent = dimsText;
    }
  }

  updatePlaybackTick(info) {
    this.timeline.updatePlayhead();
    this._updateReadouts();
    const playLabel = info.playing ? '❚❚' : '▶';
    if (this.btnPlayPause && this.btnPlayPause.textContent !== playLabel) {
      this.btnPlayPause.textContent = playLabel;
    }
    const fpsLabel = info.playing && info.measuredFps > 0 ? `${info.measuredFps} fps real` : 'Pronto';
    if (fpsLabel !== this._lastFpsLabel && this.stageFpsMeta) {
      this._lastFpsLabel = fpsLabel;
      this.stageFpsMeta.textContent = fpsLabel;
    }
  }

  getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  _syncThemeToggleAria() {
    const theme = this.getTheme();
    if (this.btnThemeToggle) {
      const label = theme === 'dark' ? 'Alternar para tema claro (Creme)' : 'Alternar para tema escuro (Creme)';
      this.btnThemeToggle.setAttribute('title', label);
      this.btnThemeToggle.setAttribute('aria-label', label);
      this.btnThemeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
    }
    document.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-set-theme') === theme);
    });
  }

  setTheme(nextTheme) {
    const theme = nextTheme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#221f1b' : '#faf7f0');
    try {
      localStorage.setItem('mvs-theme', theme);
    } catch {
      // ignore storage quota/privacy mode errors
    }
    this._syncThemeToggleAria();
    this.timeline?.invalidateRuler();
    this.showToast(theme === 'dark' ? 'Tema escuro ativado' : 'Tema claro ativado');
  }

  _bindTopBar() {
    this.inputProjectName?.addEventListener('change', () => {
      const val = this.inputProjectName.value.trim();
      if (val) this.pm.updateConfig({ name: val });
    });
    this.btnUndo?.addEventListener('click', () => {
      if (this.pm.undo()) this.showToast('Desfeito');
    });
    this.btnRedo?.addEventListener('click', () => {
      if (this.pm.redo()) this.showToast('Refeito');
    });
    this.btnThemeToggle?.addEventListener('click', () => {
      const next = this.getTheme() === 'dark' ? 'light' : 'dark';
      this.setTheme(next);
    });
    this._syncThemeToggleAria();
    document.getElementById('btn-save')?.addEventListener('click', async () => {
      try {
        await this.pm.saveNow();
        this.showToast('Progresso salvo no navegador');
      } catch {
        this.showToast('Erro ao salvar no navegador');
      }
    });
    document.getElementById('btn-export')?.addEventListener('click', () => this.openExportModal());

    // Left Project & Studio Drawer triggers
    this.btnProjectMenu?.addEventListener('click', () => {
      if (this._isDesktop()) {
        this._selectDockTab('project');
        return;
      }
      this._setProjectDrawerOpen(!this.projectDrawerOpen);
    });
    this.btnProjectClose?.addEventListener('click', () => this._setProjectDrawerOpen(false));
    this.projectBackdrop?.addEventListener('click', () => this._setProjectDrawerOpen(false));

    document.getElementById('btn-import')?.addEventListener('click', () => {
      this._setProjectDrawerOpen(false);
      this.openImportModal();
    });
    document.getElementById('btn-drawer-projects')?.addEventListener('click', () => {
      this._setProjectDrawerOpen(false);
      this.openProjectsModal();
    });
    document.getElementById('btn-drawer-export')?.addEventListener('click', () => {
      this._setProjectDrawerOpen(false);
      this.openExportModal();
    });
  }

  _bindNavigationTools() {
    document.querySelectorAll('[data-nav-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tool = btn.getAttribute('data-nav-tool');
        if (tool !== 'zoom') this._zoomMenuOpen = false;
        if (tool === 'eyedropper') {
          this.eyedropperReturnTool = null;
          this.eyedropperReturnSheet = null;
          this.eyedropperTarget = this.colorEditTarget || 'fill';
        }
        this.viewport.setTool(tool);
      });
    });

    this.btnZoomIndicator?.addEventListener('click', () => {
      this._zoomMenuOpen = !this._zoomMenuOpen;
      this._syncNavToolbarUI();
    });

    this.selControlsBar?.querySelectorAll('[data-sel-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.viewport.setSelectionMode(btn.getAttribute('data-sel-mode'));
      });
    });

    this.selControlsBar?.querySelectorAll('[data-sel-op]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.viewport.setSelectionOp(btn.getAttribute('data-sel-op'));
      });
    });

    this.selByTypePicker?.addEventListener('change', () => {
      const val = this.selByTypePicker.value;
      if (!val) return;
      this._selectObjectsByType(val, this.viewport.selectionOp || 'replace');
      this.selByTypePicker.value = '';
    });

    this.zoomControlsBar?.querySelectorAll('[data-zoom-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-zoom-action');
        if (act === 'in') this.viewport.zoomBy(1.35);
        else if (act === 'out') this.viewport.zoomBy(1 / 1.35);
        else if (act === '100') this.viewport.zoom100();
        else if (act === 'fit-artboard') this.viewport.fitArtboard();
        else if (act === 'fit-all') this.viewport.fitAllObjects();
        else if (act === 'fit-selected') this.viewport.fitSelectedObjects();
      });
    });

    this.eyedropControlsBar?.querySelectorAll('[data-eyedrop-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.eyedropperTarget = btn.getAttribute('data-eyedrop-target') === 'stroke' ? 'stroke' : 'fill';
        this.colorEditTarget = this.eyedropperTarget;
        this._syncNavToolbarUI();
      });
    });

    this.btnEyedropNative?.addEventListener('click', async () => {
      if (typeof window === 'undefined' || !('EyeDropper' in window)) return;
      try {
        const dropper = new window.EyeDropper();
        const res = await dropper.open();
        if (res?.sRGBHex) {
          this._commitEyedropperColor(res.sRGBHex);
        }
      } catch {
        // User cancelled OS eyedropper
      }
    });

    this._syncNavToolbarUI();
  }

  _activateEyedropperFromPanel(target = this.colorEditTarget) {
    this.eyedropperTarget = target === 'stroke' ? 'stroke' : 'fill';
    this.eyedropperReturnTool = this.viewport.tool !== 'eyedropper' ? this.viewport.tool : 'pointer';
    this.eyedropperReturnSheet = !this._isDesktop() && this.propsSheetState !== 'closed' ? this.propsSheetState : null;
    if (this.eyedropperReturnSheet) {
      this._setPropsSheetState('closed');
    }
    this.viewport.setTool('eyedropper');
    this.showToast('Toque ou arraste no canvas para capturar uma cor');
  }

  _updateEyedropperLoupe(clientX, clientY, sample) {
    if (!sample) return;
    this.lastPickedColor = sample.hex;
    if (this.eyedropLiveSwatch) this.eyedropLiveSwatch.style.background = sample.hex;
    if (this.eyedropLiveHex) this.eyedropLiveHex.textContent = sample.hex.toUpperCase();

    if (!this.eyedropLoupe) return;
    const vp = this.viewport.getViewportSize();
    const localX = Math.max(48, Math.min(vp.width - 48, clientX - vp.left));
    const localY = Math.max(114, Math.min(vp.height - 24, clientY - vp.top - 22));
    this.eyedropLoupe.style.left = `${localX}px`;
    this.eyedropLoupe.style.top = `${localY}px`;
    this.eyedropLoupe.hidden = false;

    if (this.eyedropLoupeRing) this.eyedropLoupeRing.style.background = sample.hex;
    if (this.eyedropLoupeHex) this.eyedropLoupeHex.textContent = sample.hex.toUpperCase();
    if (this.eyedropLoupeOpp) {
      const hsv = rgbToHsv(sample.r, sample.g, sample.b);
      const opp = getComplementaryColor(hsv.h, hsv.s, hsv.v);
      this.eyedropLoupeOpp.style.background = opp.hex;
    }
    this.sampler.drawLoupeGrid(this.eyedropLoupeCanvas, sample);
  }

  _commitEyedropperColor(hex) {
    const parsed = parseColorToRgb(hex);
    this.lastPickedColor = parsed.hex;
    if (this.eyedropLiveSwatch) this.eyedropLiveSwatch.style.background = parsed.hex;
    if (this.eyedropLiveHex) this.eyedropLiveHex.textContent = parsed.hex.toUpperCase();

    const selectedPaintable = this.pm.layerManager.getSelectedLayers().filter((l) => !l.locked && l.type !== 'group');
    const frame = Math.round(this.pm.currentFrame);

    if (selectedPaintable.length > 0 && !this.pm.layerManager.getSelectedLayers().some((l) => l.type === 'group')) {
      const isStroke = this.eyedropperTarget === 'stroke';
      const propId = isStroke ? 'stroke' : 'fill';
      this.pm.pushHistory();
      for (const target of selectedPaintable) {
        const evalProps = this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame);
        if (!isStroke && evalProps.fillMode !== 'solid') {
          this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
        }
        if (isStroke && (evalProps.strokeWidth || 0) <= 0) {
          this._applyPropertyEdit(target, 'strokeWidth', 4, frame, false);
        }
        this._applyPropertyEdit(target, propId, parsed.hex, frame, false);
      }
      this.pm.emitChange('color');
      this.colorEditTarget = this.eyedropperTarget;
      const scopeTxt = selectedPaintable.length > 1 ? ` em ${selectedPaintable.length} objetos` : '';
      this.showToast(`Cor ${parsed.hex.toUpperCase()} aplicada em ${isStroke ? 'Contorno' : 'Preenchimento'}${scopeTxt}`);
    } else {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(parsed.hex).catch(() => {});
      }
      this.showToast(`Cor capturada: ${parsed.hex.toUpperCase()} (selecione objetos compatíveis para aplicar)`);
    }

    if (this.eyedropperReturnSheet) {
      const sheetState = this.eyedropperReturnSheet;
      const retTool = this.eyedropperReturnTool || 'pointer';
      this.eyedropperReturnSheet = null;
      this.eyedropperReturnTool = null;
      this.viewport.setTool(retTool);
      this.activeInspectorTab = 'color';
      this._setPropsSheetState(sheetState);
    }
  }

  _renderOverlapPicker(hits) {
    if (!this.overlapPickerBar) return;
    if (!hits || hits.length <= 1) {
      this.overlapPickerBar.hidden = true;
      this.overlapPickerBar.innerHTML = '';
      return;
    }

    this.overlapPickerBar.innerHTML = '';
    const lbl = document.createElement('span');
    lbl.className = 'mvs-overlap-label';
    lbl.textContent = 'Sobrepostos:';
    this.overlapPickerBar.appendChild(lbl);

    const primaryId = this.pm.layerManager.primarySelectedId;
    for (const layer of hits.slice(0, 6)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `mvs-sub-btn ${layer.id === primaryId ? 'active' : ''}`;
      b.textContent = layer.name;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pm.layerManager.selectOnly(layer.id);
        this.timeline.setSelectedTrack(layer.id, null, true);
        this.refreshAll();
        this._renderOverlapPicker(hits);
      });
      this.overlapPickerBar.appendChild(b);
    }
    this.overlapPickerBar.hidden = false;
  }

  _addShapeLayer(type) {
    this.pm.pushHistory();
    const cx = Math.round(this.pm.config.width / 2);
    const cy = Math.round(this.pm.config.height / 2);
    const defaults = {};
    if (type === 'circle' || type === 'ellipse') { defaults.cx = cx; defaults.cy = cy; }
    else if (type === 'rect') { defaults.x = cx - 180; defaults.y = cy - 180; defaults.width = 360; defaults.height = 360; }
    else if (type === 'text') { defaults.x = cx; defaults.y = cy; }
    else if (type === 'polygon') { defaults.points = `${cx},${cy - 180} ${cx + 180},${cy + 140} ${cx - 180},${cy + 140}`; }
    else if (type === 'line') { defaults.x1 = cx - 220; defaults.y1 = cy; defaults.x2 = cx + 220; defaults.y2 = cy; }
    else if (type === 'path') { defaults.d = `M ${cx - 240} ${cy} C ${cx - 100} ${cy - 220}, ${cx + 100} ${cy + 220}, ${cx + 240} ${cy}`; }
    const created = this.pm.layerManager.addLayer({ type, props: defaults });
    this.pm.emitChange('add-layer');
    this.showToast(`Camada ${type} adicionada`);
    return created;
  }

  _setCreateMenuOpen(open) {
    this.createMenuOpen = Boolean(open);
    if (this.createPopover) this.createPopover.hidden = !this.createMenuOpen;
    if (this.btnCreateToggle) {
      this.btnCreateToggle.classList.toggle('active', this.createMenuOpen);
      this.btnCreateToggle.setAttribute('aria-expanded', this.createMenuOpen ? 'true' : 'false');
    }
  }

  _bindCanvasTools() {
    this.btnCreateToggle?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._setCreateMenuOpen(!this.createMenuOpen);
    });

    document.querySelectorAll('[data-add-shape]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const type = btn.getAttribute('data-add-shape');
        this._addShapeLayer(type);
        this._setCreateMenuOpen(false);
      });
    });

    document.addEventListener('pointerdown', (e) => {
      if (this.createMenuOpen && this.createFloating && !this.createFloating.contains(e.target)) {
        this._setCreateMenuOpen(false);
      }
    });

    this.btnPathEdit?.addEventListener('click', () => {
      this.renderer.editPathPointsMode = !this.renderer.editPathPointsMode;
      this.btnPathEdit.classList.toggle('active', this.renderer.editPathPointsMode);
      this.renderer.renderFrame(this.pm.currentFrame, true);
    });

    document.getElementById('btn-zoom-fit')?.addEventListener('click', () => {
      this.fitCanvasToViewport();
    });

    // Contextual Selected-Object Bar actions
    this.btnCtxProps?.addEventListener('click', () => {
      this.activeInspectorTab = 'properties';
      this._setPropsSheetState(this.propsSheetState === 'closed' ? 'compact' : this.propsSheetState);
    });
    this.btnCtxAnim?.addEventListener('click', () => {
      this.activeInspectorTab = 'anim';
      this._setPropsSheetState(this.propsSheetState === 'closed' ? 'compact' : this.propsSheetState);
    });
    this.btnCtxColor?.addEventListener('click', () => {
      this.activeInspectorTab = 'color';
      this._setPropsSheetState(this.propsSheetState === 'closed' ? 'compact' : this.propsSheetState);
    });
    this.btnCtxPath?.addEventListener('click', () => {
      this.renderer.editPathPointsMode = true;
      this.btnPathEdit?.classList.add('active');
      this.renderer.renderFrame(this.pm.currentFrame, true);
      this.activeInspectorTab = 'stroke';
      this._setPropsSheetState(this.propsSheetState === 'closed' ? 'compact' : this.propsSheetState);
    });
    this.btnCtxText?.addEventListener('click', () => {
      this._setTextStudioOpen(true);
    });
    this.btnCtxKey?.addEventListener('click', () => {
      const layer = this.pm.layerManager.getPrimarySelected();
      if (!layer) return;
      const frame = Math.round(this.pm.currentFrame);
      const evalProps = this.pm.keyframeEngine.evaluateObject(layer, frame);
      const kfEngine = this.pm.keyframeEngine;
      this.pm.pushHistory();
      for (const pid of ['translateX', 'translateY']) {
        kfEngine.setKeyframe({
          objectId: layer.id,
          propertyId: pid,
          frame,
          fps: this.pm.config.fps,
          value: evalProps[pid] ?? 0,
          interpolation: 'ease-in-out',
        });
      }
      layer.trackCollapsed = false;
      this.pm.emitChange('ctx-keyframe');
      this.showToast(`Keyframe de posição criado no frame ${frame}`);
    });
    this.btnCtxClearAnim?.addEventListener('click', () => {
      this._handleClearSelectedAnimations();
    });
  }

  _handleClearSelectedAnimations() {
    const selected = this.pm.layerManager.getSelectedLayers();
    if (!selected.length) {
      this.showToast('Selecione um ou mais objetos primeiro');
      return;
    }
    const selTrack = this.timeline.getSelectedTrack();
    if (selTrack && selected.some((l) => l.id === selTrack.objectId)) {
      this.timeline.setSelectedTrack(selTrack.objectId, null, true);
    }
    const res = this.pm.clearObjectAnimations(selected);
    if (res.clearedObjects > 0) {
      const kfPart = res.removedKeyframes > 0 ? ` (${res.removedKeyframes} keyframe(s))` : '';
      this.showToast(`Animações removidas de ${res.clearedObjects} objeto(s)${kfPart}`);
    } else if (res.lockedCount > 0 && res.selectedCount === res.lockedCount) {
      this.showToast('Os objetos selecionados estão bloqueados');
    } else {
      this.showToast('Nenhuma animação ativa nos objetos selecionados');
    }
  }

  _selectObjectsByType(typeKey, op = 'replace') {
    const lm = this.pm.layerManager;
    const res = lm.selectByType(typeKey, { op });
    const primary = lm.primarySelectedId;
    if (primary) {
      this.timeline.setSelectedTrack(primary, null, true);
    } else {
      this.timeline.clearSelectedTrack(true);
    }
    this.pm.emitChange('selection');
    const label = LAYER_TYPE_GROUPS[typeKey]?.label || LAYER_TYPE_META[typeKey]?.plural || typeKey;
    if (op === 'remove') {
      this.showToast(`Removido(s) ${res.matchedCount} (${label}) da seleção · ${res.selectedCount} restante(s)`);
    } else if (op === 'add') {
      this.showToast(`Adicionado(s) ${res.matchedCount} (${label}) · ${res.selectedCount} selecionado(s)`);
    } else {
      this.showToast(`${res.selectedCount} objeto(s) selecionado(s) (${label})`);
    }
    return res;
  }

  fitCanvasToViewport() {
    this.viewport.fitArtboard();
  }

  _bindCanvasInteractions() {
    window.addEventListener('resize', () => this.viewport.handleViewportResize());

    this.canvasViewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const vp = this.viewport.getViewportSize();
        const anchor = { x: e.clientX - vp.left, y: e.clientY - vp.top };
        const rawFactor = Math.exp(-e.deltaY * 0.0018);
        const factor = Math.max(0.55, Math.min(1.8, rawFactor));
        this.viewport.zoomBy(factor, anchor);
      },
      { passive: false }
    );

    const activePointers = new Map();
    let gesture = null;
    let pendingMoveClient = null;
    let moveRafId = null;

    const getVpLocal = (clientX, clientY) => {
      const vp = this.viewport.getViewportSize();
      return { x: clientX - vp.left, y: clientY - vp.top };
    };

    const startPinchFromPointers = () => {
      const pts = [...activePointers.values()];
      if (pts.length < 2) return;
      if (this.eyedropLoupe) this.eyedropLoupe.hidden = true;
      const p1 = getVpLocal(pts[0].clientX, pts[0].clientY);
      const p2 = getVpLocal(pts[1].clientX, pts[1].clientY);
      const dist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const startZoom = this.viewport.zoom;
      const startSvgMid = {
        x: (mid.x - this.viewport.panX) / startZoom,
        y: (mid.y - this.viewport.panY) / startZoom,
      };
      this.viewport.clearTransientShape();
      gesture = {
        type: 'pinch',
        startDist: dist,
        startZoom,
        startSvgMid,
      };
    };

    const roundCoord = (val) => (this.viewport.zoom >= 2 ? Math.round(val * 100) / 100 : Math.round(val));

    const refreshSelectionOnlyUI = () => {
      this._syncLayersCounts();
      this._syncContextBar();
      this.renderer.renderSelectionOnly(this.pm.currentFrame);
      this.timeline.render();
      this._markAndRenderVisiblePanels(['properties', 'color', 'text', 'layers', 'stroke']);
    };

    const flushPointerMove = () => {
      moveRafId = null;
      if (!gesture || !pendingMoveClient) return;
      const { clientX, clientY } = pendingMoveClient;
      pendingMoveClient = null;

      if (gesture.type === 'pinch') {
        const pts = [...activePointers.values()];
        if (pts.length < 2) return;
        const p1 = getVpLocal(pts[0].clientX, pts[0].clientY);
        const p2 = getVpLocal(pts[1].clientX, pts[1].clientY);
        const curDist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const curMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };

        const nextZoom = clampZoom(gesture.startZoom * (curDist / gesture.startDist));
        this.viewport.zoom = nextZoom;
        this.viewport.panX = curMid.x - gesture.startSvgMid.x * nextZoom;
        this.viewport.panY = curMid.y - gesture.startSvgMid.y * nextZoom;
        this.viewport.applyTransform();
        this._updateZoomIndicator();
        return;
      }

      if (gesture.type === 'pan') {
        const dx = clientX - gesture.lastX;
        const dy = clientY - gesture.lastY;
        gesture.lastX = clientX;
        gesture.lastY = clientY;
        this.viewport.panBy(dx, dy);
        return;
      }

      if (gesture.type === 'empty-or-pan') {
        const totalDist = Math.hypot(clientX - gesture.startX, clientY - gesture.startY);
        if (!gesture.moved && totalDist >= 5) {
          gesture.moved = true;
          this.canvasViewport.classList.add('is-panning');
        }
        if (gesture.moved) {
          const dx = clientX - gesture.lastX;
          const dy = clientY - gesture.lastY;
          gesture.lastX = clientX;
          gesture.lastY = clientY;
          this.viewport.panBy(dx, dy);
        }
        return;
      }

      if (gesture.type === 'zoom-tool') {
        const totalDist = Math.hypot(clientX - gesture.startX, clientY - gesture.startY);
        if (!gesture.moved && totalDist >= 5) gesture.moved = true;
        if (gesture.moved) {
          const dx = clientX - gesture.lastX;
          gesture.lastX = clientX;
          this.viewport.zoomBy(Math.exp(dx * 0.008), gesture.anchorVp);
        }
        return;
      }

      if (gesture.type === 'marquee') {
        gesture.curVp = getVpLocal(clientX, clientY);
        gesture.curSvg = this.viewport.screenToSvg(clientX, clientY);
        this.viewport.drawMarqueeScreenRect(
          gesture.startVp.x,
          gesture.startVp.y,
          gesture.curVp.x,
          gesture.curVp.y
        );
        return;
      }

      if (gesture.type === 'lasso') {
        const dist = Math.hypot(clientX - gesture.lastClientX, clientY - gesture.lastClientY);
        if (dist < 4) return;
        gesture.lastClientX = clientX;
        gesture.lastClientY = clientY;
        const vpPt = getVpLocal(clientX, clientY);
        const svgPt = this.viewport.screenToSvg(clientX, clientY);
        gesture.screenPts.push([vpPt.x, vpPt.y]);
        gesture.svgPts.push([svgPt.x, svgPt.y]);
        this.viewport.drawLassoScreenPath(gesture.screenPts);
        return;
      }

      if (gesture.type === 'eyedropper') {
        const sample = this.sampler.sampleAtClient(clientX, clientY);
        gesture.lastSample = sample;
        this._updateEyedropperLoupe(clientX, clientY, sample);
        return;
      }

      const pt = this.viewport.screenToSvg(clientX, clientY);
      const frame = Math.round(this.pm.currentFrame);

      if (gesture.type === 'move') {
        const screenDist = Math.hypot(clientX - gesture.clientX, clientY - gesture.clientY);
        if (!gesture.moved && screenDist < 5) return;
        gesture.moved = true;
        if (!gesture.dragItems.length) return;

        if (!gesture.pushed) {
          this.pm.pushHistory();
          gesture.pushed = true;
        }
        const dx = roundCoord(pt.x - gesture.startPt.x);
        const dy = roundCoord(pt.y - gesture.startPt.y);
        for (const item of gesture.dragItems) {
          this._applyPropertyEdit(item.layer, 'translateX', item.startTx + dx, frame, false);
          this._applyPropertyEdit(item.layer, 'translateY', item.startTy + dy, frame, false);
        }
        this.renderer.renderFrame(this.pm.currentFrame, true);
      } else if (gesture.type === 'rotate') {
        const ang = Math.atan2(pt.y - gesture.cy, pt.x - gesture.cx);
        const deltaDeg = ((ang - gesture.startAngle) * 180) / Math.PI;
        for (const item of gesture.items || [{ layer: gesture.layer, startRotate: gesture.startRotate }]) {
          this._applyPropertyEdit(item.layer, 'rotate', Math.round((item.startRotate + deltaDeg) * 10) / 10, frame, false);
        }
        this.renderer.renderFrame(this.pm.currentFrame, true);
      } else if (gesture.type === 'scale') {
        const dist = Math.max(2, Math.hypot(pt.x - gesture.cx, pt.y - gesture.cy));
        const ratio = dist / gesture.startDist;
        for (const item of gesture.items || [{ layer: gesture.layer, startScaleX: gesture.startScaleX, startScaleY: gesture.startScaleY }]) {
          this._applyPropertyEdit(item.layer, 'scaleX', Math.round(item.startScaleX * ratio * 100) / 100, frame, false);
          this._applyPropertyEdit(item.layer, 'scaleY', Math.round(item.startScaleY * ratio * 100) / 100, frame, false);
        }
        this.renderer.renderFrame(this.pm.currentFrame, true);
      } else if (gesture.type === 'path-handle') {
        const parsed = gesture.parsed;
        const nx = roundCoord(pt.x);
        const ny = roundCoord(pt.y);
        if (gesture.kind === 'start') parsed.start = [nx, ny];
        else if (parsed.cubics[gesture.idx]) parsed.cubics[gesture.idx][gesture.kind] = [nx, ny];
        let pathStr = `M ${parsed.start[0]} ${parsed.start[1]}`;
        for (const c of parsed.cubics) {
          pathStr += ` C ${c.c1[0]} ${c.c1[1]} ${c.c2[0]} ${c.c2[1]} ${c.end[0]} ${c.end[1]}`;
        }
        if (parsed.closed) pathStr += ' Z';
        this._applyPropertyEdit(gesture.layer, 'd', pathStr, frame, false);
        this.renderer.renderFrame(this.pm.currentFrame, true);
      }
    };

    this.canvasViewport.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.mvs-nav-floating, .mvs-create-floating, .mvs-context-bar, .mvs-layers-fab, .mvs-canvas-tools')) return;

      try {
        this.canvasViewport.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore in synthetic environments
      }
      activePointers.set(e.pointerId, {
        id: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
      });

      // Multi-touch arbitration: 2+ fingers immediately switch to pinch-to-zoom + two-finger pan
      if (activePointers.size >= 2) {
        if (gesture && gesture.type === 'move' && gesture.pushed) {
          this.pm.undo();
        }
        startPinchFromPointers();
        return;
      }

      // Middle mouse button always pans
      if (e.button === 1) {
        e.preventDefault();
        this.canvasViewport.classList.add('is-panning');
        gesture = {
          type: 'pan',
          lastX: e.clientX,
          lastY: e.clientY,
        };
        return;
      }

      const tool = this.viewport.tool;
      const vpPt = getVpLocal(e.clientX, e.clientY);
      const svgPt = this.viewport.screenToSvg(e.clientX, e.clientY);

      if (tool === 'hand') {
        this.canvasViewport.classList.add('is-panning');
        gesture = { type: 'pan', lastX: e.clientX, lastY: e.clientY };
        return;
      }

      if (tool === 'zoom') {
        gesture = {
          type: 'zoom-tool',
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          anchorVp: vpPt,
          moved: false,
        };
        return;
      }

      if (tool === 'marquee') {
        gesture = {
          type: 'marquee',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startVp: vpPt,
          curVp: vpPt,
          startSvg: svgPt,
          curSvg: svgPt,
          shiftKey: e.shiftKey,
        };
        return;
      }

      if (tool === 'lasso') {
        gesture = {
          type: 'lasso',
          screenPts: [[vpPt.x, vpPt.y]],
          svgPts: [[svgPt.x, svgPt.y]],
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          shiftKey: e.shiftKey,
        };
        return;
      }

      if (tool === 'eyedropper') {
        const sample = this.sampler.sampleAtClient(e.clientX, e.clientY);
        gesture = { type: 'eyedropper', lastSample: sample };
        this._updateEyedropperLoupe(e.clientX, e.clientY, sample);
        return;
      }

      // Default 'pointer' selection/transform tool
      const pathHandle = e.target.getAttribute?.('data-path-handle');
      if (pathHandle) {
        const layer = this.pm.layerManager.getPrimarySelected();
        if (!layer || layer.locked || layer.type !== 'path') return;
        const [kind, idxStr] = pathHandle.split(':');
        const evalProps = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);
        this.pm.pushHistory();
        gesture = {
          type: 'path-handle',
          layer,
          kind,
          idx: Number(idxStr),
          parsed: this.pm.interpolationEngine.parsePathToCubics(evalProps.d),
        };
        return;
      }

      const gizmo = e.target.getAttribute?.('data-gizmo');
      if (gizmo) {
        const layer = this.pm.layerManager.getPrimarySelected();
        if (!layer || layer.locked) return;
        const evalProps = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);
        const box = this.renderer._estimateBox(layer.type, evalProps);
        const cx = box.x + (box.width * (evalProps.transformOriginX ?? 50)) / 100 + (evalProps.translateX || 0);
        const cy = box.y + (box.height * (evalProps.transformOriginY ?? 50)) / 100 + (evalProps.translateY || 0);
        const items = this.pm.layerManager.getSelectedLayers()
          .filter((l) => !l.locked)
          .map((l) => {
            const ev = this.pm.keyframeEngine.evaluateObject(l, this.pm.currentFrame);
            return {
              layer: l,
              startScaleX: ev.scaleX ?? 1,
              startScaleY: ev.scaleY ?? 1,
              startRotate: ev.rotate ?? 0,
            };
          });
        this.pm.pushHistory();
        gesture = {
          type: gizmo.startsWith('scale') ? 'scale' : 'rotate',
          layer,
          items,
          startPt: svgPt,
          cx,
          cy,
          startScaleX: evalProps.scaleX ?? 1,
          startScaleY: evalProps.scaleY ?? 1,
          startRotate: evalProps.rotate ?? 0,
          startAngle: Math.atan2(svgPt.y - cy, svgPt.x - cx),
          startDist: Math.max(4, Math.hypot(svgPt.x - cx, svgPt.y - cy)),
        };
        return;
      }

      // Hit-test overlapping layers accurately at tapped/clicked coordinate
      const hits = this.viewport.hitTestOverlappingAt(e.clientX, e.clientY);
      if (hits.length > 0) {
        const lm = this.pm.layerManager;
        const primary = lm.getPrimarySelected();
        const primaryHit = primary && hits.some((h) => h.id === primary.id) ? primary : null;

        let targetLayer;
        if (e.shiftKey) {
          lm.toggleSelect(hits[0].id);
          targetLayer = lm.getPrimarySelected();
        } else if (primaryHit) {
          targetLayer = primaryHit;
        } else {
          targetLayer = hits[0];
          lm.selectOnly(targetLayer.id);
        }

        if (targetLayer) {
          this.timeline.setSelectedTrack(targetLayer.id, null, true);
        }
        refreshSelectionOnlyUI();
        this._renderOverlapPicker(hits);

        // Build multi-selection drag targets
        const dragLayers = lm.getSelectedLayers().filter((l) => !l.locked);
        const dragItems = dragLayers.map((l) => {
          const ev = this.pm.keyframeEngine.evaluateObject(l, this.pm.currentFrame);
          return { layer: l, startTx: ev.translateX || 0, startTy: ev.translateY || 0 };
        });

        gesture = {
          type: 'move',
          clientX: e.clientX,
          clientY: e.clientY,
          startPt: svgPt,
          dragItems,
          hits,
          hadPrimaryInHits: Boolean(primaryHit),
          shiftKey: e.shiftKey,
          moved: false,
          pushed: false,
        };
        return;
      }

      // Empty background pointerdown -> tap clears selection, drag pans freely without mutating objects
      this._renderOverlapPicker([]);
      gesture = {
        type: 'empty-or-pan',
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
        shiftKey: e.shiftKey,
      };
    });

    this.canvasViewport.addEventListener('pointermove', (e) => {
      if (activePointers.has(e.pointerId)) {
        const ptr = activePointers.get(e.pointerId);
        ptr.clientX = e.clientX;
        ptr.clientY = e.clientY;
      }

      if (!gesture) return;
      pendingMoveClient = { clientX: e.clientX, clientY: e.clientY };

      if (typeof requestAnimationFrame !== 'function') {
        flushPointerMove();
        return;
      }
      if (!moveRafId) {
        moveRafId = requestAnimationFrame(flushPointerMove);
      }
    });

    const endPointer = (e) => {
      if (moveRafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(moveRafId);
        moveRafId = null;
      }
      if (gesture && pendingMoveClient) {
        flushPointerMove();
      }
      pendingMoveClient = null;
      activePointers.delete(e.pointerId);

      if (gesture?.type === 'pinch') {
        if (activePointers.size < 2) {
          this.renderer.renderSelectionOnly(this.pm.currentFrame);
          gesture = null;
        }
        return;
      }

      if (!gesture || activePointers.size > 0) return;

      const g = gesture;
      gesture = null;
      this.canvasViewport.classList.remove('is-panning');

      if (g.type === 'zoom-tool' && !g.moved) {
        const factor = e.altKey ? 1 / 1.5 : 1.5;
        this.viewport.zoomBy(factor, g.anchorVp);
        return;
      }

      if (g.type === 'empty-or-pan' && !g.moved && !g.shiftKey) {
        this.pm.layerManager.selectedIds.clear();
        this.pm.layerManager.primarySelectedId = null;
        this.timeline.clearSelectedTrack(true);
        refreshSelectionOnlyUI();
        return;
      }

      if (g.type === 'marquee') {
        this.viewport.clearTransientShape();
        const op = g.shiftKey ? 'add' : this.viewport.selectionOp;
        const w = Math.abs(g.curVp.x - g.startVp.x);
        const h = Math.abs(g.curVp.y - g.startVp.y);
        if (w < 6 && h < 6) {
          const hit = this.viewport.pickNextOverlappingLayer(e.clientX, e.clientY);
          if (hit) this.pm.layerManager.selectOnly(hit.id);
          else if (op === 'replace') {
            this.pm.layerManager.selectedIds.clear();
            this.pm.layerManager.primarySelectedId = null;
          }
        } else {
          const rx = Math.min(g.startSvg.x, g.curSvg.x);
          const ry = Math.min(g.startSvg.y, g.curSvg.y);
          const rw = Math.abs(g.curSvg.x - g.startSvg.x);
          const rh = Math.abs(g.curSvg.y - g.startSvg.y);
          const matched = this.viewport.selectByMarquee({ x: rx, y: ry, width: rw, height: rh }, { op });
          this.showToast(`${matched.length} objeto(s) selecionado(s)`);
        }
        refreshSelectionOnlyUI();
        return;
      }

      if (g.type === 'lasso') {
        this.viewport.clearTransientShape();
        const op = g.shiftKey ? 'add' : this.viewport.selectionOp;
        if (g.svgPts.length < 3) {
          const hit = this.viewport.pickNextOverlappingLayer(e.clientX, e.clientY);
          if (hit) this.pm.layerManager.selectOnly(hit.id);
          else if (op === 'replace') {
            this.pm.layerManager.selectedIds.clear();
            this.pm.layerManager.primarySelectedId = null;
          }
        } else {
          const matched = this.viewport.selectByLasso(g.svgPts, { op });
          this.showToast(`${matched.length} objeto(s) selecionado(s)`);
        }
        refreshSelectionOnlyUI();
        return;
      }

      if (g.type === 'eyedropper') {
        if (this.eyedropLoupe) this.eyedropLoupe.hidden = true;
        if (e.type !== 'pointercancel' && g.lastSample) {
          this._commitEyedropperColor(g.lastSample.hex);
        }
        return;
      }

      if (g.type === 'move') {
        if (!g.moved && !g.shiftKey) {
          const primaryNow = this.pm.layerManager.getPrimarySelected();
          const nowTs = performance.now();
          if (
            primaryNow &&
            primaryNow.type === 'text' &&
            this._lastTapCanvasLayer &&
            this._lastTapCanvasLayer.id === primaryNow.id &&
            nowTs - this._lastTapCanvasLayer.time < 340
          ) {
            this._lastTapCanvasLayer = null;
            this._setTextStudioOpen(true);
            return;
          }
          if (primaryNow) {
            this._lastTapCanvasLayer = { id: primaryNow.id, time: nowTs };
          }
          if (g.hadPrimaryInHits && g.hits.length > 1) {
            const nextLayer = this.viewport.pickNextOverlappingLayer(e.clientX, e.clientY);
            if (nextLayer) {
              this.pm.layerManager.selectOnly(nextLayer.id);
              this.timeline.setSelectedTrack(nextLayer.id, null, true);
              refreshSelectionOnlyUI();
              this._renderOverlapPicker(g.hits);
              return;
            }
          }
        }
        if (g.pushed) {
          this.pm.emitChange('canvas-edit');
        }
        return;
      }

      if (['scale', 'rotate', 'path-handle'].includes(g.type)) {
        this.pm.emitChange('canvas-edit');
      }
    };

    this.canvasViewport.addEventListener('pointerup', endPointer);
    this.canvasViewport.addEventListener('pointercancel', endPointer);
  }

  _applyPropertyEdit(layer, propId, value, frame, emit = true) {
    if (!layer || !this.pm.propertyRegistry.supportsProperty(layer, propId)) {
      return false;
    }
    const kfEngine = this.pm.keyframeEngine;
    const fps = this.pm.config.fps;
    const startFrame = this.pm.config.startFrame;
    const kfs = kfEngine.getKeyframesForProperty(layer.id, propId);
    const exact = kfs.find((k) => k.frame === frame);
    const spanInfo = parseSpanPropId(propId);
    const targetRun = spanInfo && Array.isArray(layer.props?.richRuns)
      ? layer.props.richRuns.find((r) => r.id === spanInfo.runId)
      : null;

    const getBaseVal = () => {
      if (targetRun) {
        return targetRun[spanInfo.field] !== null && targetRun[spanInfo.field] !== undefined
          ? targetRun[spanInfo.field]
          : layer.props[spanInfo.field];
      }
      return layer.props[propId];
    };

    const setBaseVal = (val) => {
      if (targetRun) {
        targetRun[spanInfo.field] = val;
        if (spanInfo.field === 'text') syncTextContentFromRuns(layer);
      } else {
        layer.props[propId] = val;
        if (
          propId === 'textContent' &&
          layer.type === 'text' &&
          Array.isArray(layer.props.richRuns) &&
          layer.props.richRuns.length === 1
        ) {
          layer.props.richRuns[0].text = String(val ?? '');
        }
      }
    };

    if (exact) {
      kfEngine.updateKeyframeMeta(exact.id, { value }, fps);
      if (kfs.length === 1 && frame === startFrame) {
        setBaseVal(value);
      }
    } else if (kfs.length > 0 || this.pm.autoKey) {
      const prevVal = getBaseVal();
      if (kfs.length === 0 && frame > startFrame && prevVal !== undefined) {
        if (JSON.stringify(prevVal) !== JSON.stringify(value)) {
          kfEngine.setKeyframe({
            objectId: layer.id,
            propertyId: propId,
            frame: startFrame,
            fps,
            value: prevVal,
            interpolation: 'ease-in-out',
          });
        }
      }
      const prevKf = kfs.filter((k) => k.frame < frame).pop() || kfs[0];
      kfEngine.setKeyframe({
        objectId: layer.id,
        propertyId: propId,
        frame,
        fps,
        value,
        interpolation: prevKf?.interpolation || 'ease-in-out',
        bezier: prevKf?.bezier || [0.42, 0, 0.58, 1],
      });
      if (kfs.length === 0 && frame === startFrame) {
        setBaseVal(value);
      }
      layer.trackCollapsed = false;
    } else {
      setBaseVal(value);
    }
    if (emit) this.pm.emitChange('prop-edit');
    return true;
  }

  _getEditableTargetsForProp(propId, fallbackLayer = null) {
    const selected = this.pm.layerManager.getSelectedLayers();
    const pool = selected.length > 0 ? selected : (fallbackLayer ? [fallbackLayer] : []);
    return pool.filter((l) => !l.locked && this.pm.propertyRegistry.supportsProperty(l, propId));
  }

  _applySelectionPropertyEdit(propId, value, frame, emit = true, fallbackLayer = null) {
    const targets = this._getEditableTargetsForProp(propId, fallbackLayer);
    if (!targets.length) return false;
    let changed = false;
    for (const target of targets) {
      if (this._applyPropertyEdit(target, propId, value, frame, false)) {
        changed = true;
      }
    }
    if (changed && emit) this.pm.emitChange('prop-edit');
    return changed;
  }

  _toggleSelectionKeyframe(propId, fallbackValue, frame, interpolation = 'ease-in-out', bezier = [0.42, 0, 0.58, 1], fallbackLayer = null) {
    const targets = this._getEditableTargetsForProp(propId, fallbackLayer);
    if (!targets.length) return false;
    const kfEngine = this.pm.keyframeEngine;
    const primary = fallbackLayer && targets.includes(fallbackLayer) ? fallbackLayer : targets[0];
    const primaryExact = kfEngine.getAdjacentKeyframes(primary.id, propId, frame).exact;

    this.pm.pushHistory();
    if (primaryExact) {
      for (const target of targets) {
        const ex = kfEngine.getAdjacentKeyframes(target.id, propId, frame).exact;
        if (ex) kfEngine.deleteKeyframe(ex.id);
      }
    } else {
      for (const target of targets) {
        const evalObj = kfEngine.evaluateObject(target, frame);
        const val = evalObj[propId] !== undefined ? evalObj[propId] : fallbackValue;
        const { prev } = kfEngine.getAdjacentKeyframes(target.id, propId, frame);
        kfEngine.setKeyframe({
          objectId: target.id,
          propertyId: propId,
          frame,
          fps: this.pm.config.fps,
          value: val,
          interpolation: prev?.interpolation || interpolation,
          bezier: prev?.bezier || bezier,
        });
        target.trackCollapsed = false;
      }
    }
    this.pm.emitChange('kf-toggle');
    return true;
  }

  jumpToKeyframe(direction) {
    if (this.preview.playing) this.preview.pause();
    const curFrame = Math.round(this.pm.currentFrame);
    const track = this.timeline.getSelectedTrack();
    const targetFrame = this.pm.keyframeEngine.getAdjacentKeyframeFrame(
      curFrame,
      direction,
      track?.objectId || null,
      track?.propertyId || null
    );
    if (targetFrame === null) {
      this.showToast(direction < 0 ? 'Nenhum keyframe anterior' : 'Nenhum próximo keyframe');
      return;
    }
    this.preview.scrubTo(targetFrame);
  }

  _bindTransport() {
    this.btnPlayPause.addEventListener('click', () => this.preview.togglePlay());
    document.getElementById('btn-stop').addEventListener('click', () => this.preview.stop());
    document.getElementById('btn-prev-frame').addEventListener('click', () => this.preview.stepFrame(-1));
    document.getElementById('btn-next-frame').addEventListener('click', () => this.preview.stepFrame(1));
    this.btnKfPrev?.addEventListener('click', () => this.jumpToKeyframe(-1));
    this.btnKfNext?.addEventListener('click', () => this.jumpToKeyframe(1));
    document.getElementById('btn-go-start').addEventListener('click', () => this.preview.goToStart());
    document.getElementById('btn-go-end').addEventListener('click', () => this.preview.goToEnd());

    this.btnLoop.addEventListener('click', () => {
      this.preview.loop = !this.preview.loop;
      this.btnLoop.classList.toggle('active', this.preview.loop);
    });
    this.btnReverse.addEventListener('click', () => {
      this.preview.reverse = !this.preview.reverse;
      this.btnReverse.classList.toggle('active', this.preview.reverse);
    });
    this.btnPingPong.addEventListener('click', () => {
      this.preview.pingPong = !this.preview.pingPong;
      this.btnPingPong.classList.toggle('active', this.preview.pingPong);
    });
    this.selectSpeed.addEventListener('change', () => {
      this.preview.speed = Number(this.selectSpeed.value) || 1;
    });
  }

  _setLayersOpen(open) {
    if (this.layersOpen && !open && this.panels.layers) {
      this._layersScrollTop = this.panels.layers.scrollTop || 0;
    }
    this.layersOpen = Boolean(open);
    if (this.layersOpen) {
      this._setCreateMenuOpen(false);
    } else {
      this.layersAddMenuOpen = false;
      if (this.layersAddMenu) this.layersAddMenu.hidden = true;
    }
    if (this.appEl) this.appEl.setAttribute('data-layers-open', this.layersOpen ? 'true' : 'false');
    if (this.layersBackdrop) this.layersBackdrop.hidden = !this.layersOpen;
    if (this.layersDrawer) this.layersDrawer.setAttribute('aria-hidden', this.layersOpen ? 'false' : 'true');
    if (this.btnLayersFab) this.btnLayersFab.setAttribute('aria-expanded', this.layersOpen ? 'true' : 'false');

    if (this.layersOpen) {
      this._flushDirtyTab('layers');
      if (this.panels.layers && this._layersScrollTop > 0) {
        this.panels.layers.scrollTop = this._layersScrollTop;
      }
    }
  }

  _setProjectDrawerOpen(open) {
    this.projectDrawerOpen = Boolean(open);
    if (this.projectDrawerOpen) this._setCreateMenuOpen(false);
    if (this.appEl) this.appEl.setAttribute('data-project-open', this.projectDrawerOpen ? 'true' : 'false');
    if (this.projectBackdrop) this.projectBackdrop.hidden = !this.projectDrawerOpen;
    if (this.projectDrawer) this.projectDrawer.setAttribute('aria-hidden', this.projectDrawerOpen ? 'false' : 'true');
    if (this.projectDrawerOpen) this._flushDirtyTab('project');
  }

  _setPropsSheetState(state) {
    const valid = ['closed', 'compact', 'expanded'].includes(state) ? state : 'closed';
    this.propsSheetState = valid;
    if (valid !== 'closed') {
      this._setCreateMenuOpen(false);
    }
    if (this.appEl) this.appEl.setAttribute('data-props-state', valid);
    if (this.propsBackdrop) this.propsBackdrop.hidden = valid === 'closed';
    if (this.propsSheet) this.propsSheet.setAttribute('aria-hidden', valid === 'closed' ? 'true' : 'false');
    if (this.btnPropsToggleSize) {
      this.btnPropsToggleSize.textContent = valid === 'expanded' ? '▾' : '⇕';
      this.btnPropsToggleSize.title = valid === 'expanded' ? 'Modo Compacto' : 'Expandir Painel';
    }
    this._syncInspectorDrawerUI();
  }

  _setTextStudioOpen(open) {
    this.textStudioOpen = Boolean(open);
    if (this.textStudioOpen) {
      this._setCreateMenuOpen(false);
      this._setPropsSheetState('closed');
    }
    if (this.appEl) this.appEl.setAttribute('data-text-open', this.textStudioOpen ? 'true' : 'false');
    if (this.textBackdrop) this.textBackdrop.hidden = !this.textStudioOpen;
    if (this.textStudio) this.textStudio.setAttribute('aria-hidden', this.textStudioOpen ? 'false' : 'true');
    this._syncContextBar();
    if (this.textStudioOpen) this._flushDirtyTab('text');
  }

  _syncTimelineStateLabel() {
    if (!this.tlStateLabel) return;
    const names = { mini: 'TIMELINE · MINI', compact: 'TIMELINE · COMPACTA', expanded: 'TIMELINE · EXPANDIDA' };
    this.tlStateLabel.textContent = names[this.tlSize] || 'TIMELINE · COMPACTA';
  }

  _bindDockAndResponsive() {
    const syncDesktopSlots = () => {
      const isDesktop = this._isDesktop();
      if (isDesktop) {
        this._setLayersOpen(false);
        this._setPropsSheetState('closed');
        this._setTextStudioOpen(false);
        this._setProjectDrawerOpen(false);

        if (this.desktopLeft && !this.desktopLeft.contains(this.panels.layers)) {
          this.panels.layers.classList.add('active');
          this.desktopLeft.appendChild(this.panels.layers);
        }
        if (this.desktopRight && !this.desktopRight.querySelector('.mvs-desktop-right-tabs')) {
          const bar = document.createElement('div');
          bar.className = 'mvs-dock-tabs mvs-desktop-right-tabs';
          bar.style.borderBottom = '1px solid var(--border-hairline)';
          bar.style.padding = '4px 6px';
          bar.style.display = 'flex';
          bar.style.overflowX = 'auto';
          bar.innerHTML = `
            <button type="button" class="mvs-dock-tab active" data-dr-tab="properties">Propriedades</button>
            <button type="button" class="mvs-dock-tab" data-dr-tab="anim">Animação</button>
            <button type="button" class="mvs-dock-tab" data-dr-tab="color">Cores</button>
            <button type="button" class="mvs-dock-tab" data-dr-tab="text">Texto</button>
            <button type="button" class="mvs-dock-tab" data-dr-tab="stroke">Traçado</button>
            <button type="button" class="mvs-dock-tab" data-dr-tab="project">Projeto</button>
          `;
          this.desktopRight.appendChild(bar);
          bar.querySelectorAll('[data-dr-tab]').forEach((b) => {
            b.addEventListener('click', () => {
              this.desktopRightTab = b.getAttribute('data-dr-tab');
              bar.querySelectorAll('[data-dr-tab]').forEach((x) => x.classList.toggle('active', x === b));
              ['properties', 'anim', 'color', 'text', 'stroke', 'project'].forEach((k) => {
                this.panels[k]?.classList.toggle('active', k === this.desktopRightTab);
              });
              this._flushDirtyTab(this.desktopRightTab);
            });
          });
        }
        ['properties', 'anim', 'color', 'text', 'stroke', 'project'].forEach((k) => {
          if (this.desktopRight && this.panels[k] && !this.desktopRight.contains(this.panels[k])) {
            this.desktopRight.appendChild(this.panels[k]);
          }
          this.panels[k]?.classList.toggle('active', k === this.desktopRightTab);
        });
        this._flushDirtyTab('layers');
        this._flushDirtyTab(this.desktopRightTab);
      } else {
        if (this.layersDrawer && this.panels.layers && !this.layersDrawer.contains(this.panels.layers)) {
          this.layersDrawer.appendChild(this.panels.layers);
          this.panels.layers.classList.add('active');
        }
        if (this.projectDrawer && this.panels.project && !this.projectDrawer.contains(this.panels.project)) {
          this.projectDrawer.appendChild(this.panels.project);
          this.panels.project.classList.add('active');
        }
        if (this.textStudioBody && this.panels.text && !this.textStudioBody.contains(this.panels.text)) {
          this.textStudioBody.appendChild(this.panels.text);
          this.panels.text.classList.add('active');
        }
        ['properties', 'anim', 'color', 'stroke'].forEach((k) => {
          if (this.inspectorBody && this.panels[k] && !this.inspectorBody.contains(this.panels[k])) {
            this.inspectorBody.appendChild(this.panels[k]);
          }
          this.panels[k]?.classList.toggle('active', k === this.activeInspectorTab);
        });
        this._syncInspectorDrawerUI();
      }
      this._syncContextBar();
      this.panels.timeline.classList.add('active');
      this.viewport.handleViewportResize();
    };

    // Independent 3-State Layers System bindings
    this.btnLayersFab?.addEventListener('click', () => {
      this._setLayersOpen(true);
    });
    this.btnLayersClose?.addEventListener('click', () => {
      this._setLayersOpen(false);
    });
    this.layersBackdrop?.addEventListener('click', () => {
      this._setLayersOpen(false);
    });
    this.btnLayersAddToggle?.addEventListener('click', () => {
      this.layersAddMenuOpen = !this.layersAddMenuOpen;
      if (this.layersAddMenu) this.layersAddMenu.hidden = !this.layersAddMenuOpen;
      this.btnLayersAddToggle.classList.toggle('active', this.layersAddMenuOpen);
    });
    this.layersAddMenu?.querySelectorAll('[data-layer-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.getAttribute('data-layer-add');
        this._addShapeLayer(type);
        this.layersAddMenuOpen = false;
        if (this.layersAddMenu) this.layersAddMenu.hidden = true;
        this.btnLayersAddToggle?.classList.remove('active');
      });
    });
    this.panels.layers?.addEventListener('scroll', () => {
      this._layersScrollTop = this.panels.layers.scrollTop;
    });

    // Dedicated Typography Studio bindings
    this.btnTextDone?.addEventListener('click', () => {
      this._setTextStudioOpen(false);
    });
    this.textBackdrop?.addEventListener('click', () => {
      this._setTextStudioOpen(false);
    });

    // Contextual Properties Bottom Sheet tabs, size toggle, backdrop, and drag gesture
    document.querySelectorAll('[data-inspector-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.activeInspectorTab = tab.getAttribute('data-inspector-tab');
        if (this.propsSheetState === 'closed') {
          this._setPropsSheetState('compact');
        } else {
          this._syncInspectorDrawerUI();
        }
      });
    });

    this.btnPropsToggleSize?.addEventListener('click', () => {
      this._setPropsSheetState(this.propsSheetState === 'expanded' ? 'compact' : 'expanded');
    });

    this.btnCloseInspector?.addEventListener('click', () => {
      this._setPropsSheetState('closed');
    });
    this.propsBackdrop?.addEventListener('click', () => {
      this._setPropsSheetState('closed');
    });

    if (this.propsSheetHandle) {
      let sheetDrag = null;
      this.propsSheetHandle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.propsSheetHandle.setPointerCapture?.(e.pointerId);
        sheetDrag = { startY: e.clientY, startState: this.propsSheetState };
      });
      this.propsSheetHandle.addEventListener('pointerup', (e) => {
        if (!sheetDrag) return;
        const dy = e.clientY - sheetDrag.startY;
        const prevState = sheetDrag.startState;
        sheetDrag = null;
        if (dy < -42) {
          this._setPropsSheetState('expanded');
        } else if (dy > 48) {
          this._setPropsSheetState(prevState === 'expanded' ? 'compact' : 'closed');
        } else if (Math.abs(dy) < 10) {
          this._setPropsSheetState(prevState === 'expanded' ? 'compact' : 'expanded');
        }
      });
      this.propsSheetHandle.addEventListener('pointercancel', () => { sheetDrag = null; });
    }

    // Persistent 3-state Timeline toggle & vertical drag resize
    document.getElementById('btn-toggle-tl-size')?.addEventListener('click', () => {
      const order = ['compact', 'expanded', 'mini'];
      this.tlSize = order[(order.indexOf(this.tlSize) + 1) % order.length];
      this.timelineDock.style.removeProperty('--tl-custom-height');
      this.appEl.setAttribute('data-tl-size', this.tlSize);
      this._syncTimelineStateLabel();
      this.timeline.setMinimized(this.tlSize === 'mini');
      this.viewport.handleViewportResize();
    });

    const resizeHandle = document.getElementById('tl-resize-handle');
    if (resizeHandle) {
      let dragResize = null;
      let resizeRaf = null;
      let pendingNextH = null;
      resizeHandle.addEventListener('pointerdown', (e) => {
        if (e.target.closest('#btn-toggle-tl-size')) return;
        e.preventDefault();
        resizeHandle.setPointerCapture?.(e.pointerId);
        dragResize = {
          startY: e.clientY,
          startHeight: this.timelineDock.getBoundingClientRect().height,
        };
      });
      resizeHandle.addEventListener('pointermove', (e) => {
        if (!dragResize) return;
        const delta = dragResize.startY - e.clientY;
        const minH = 148;
        const maxH = Math.round(window.innerHeight * 0.68);
        pendingNextH = Math.max(minH, Math.min(maxH, Math.round(dragResize.startHeight + delta)));
        if (resizeRaf) return;
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          if (pendingNextH === null) return;
          if (this.tlSize === 'mini') {
            this.tlSize = 'compact';
            this.appEl.setAttribute('data-tl-size', 'compact');
            this._syncTimelineStateLabel();
            this.timeline.setMinimized(false);
          }
          this.timelineDock.style.setProperty('--tl-custom-height', `${pendingNextH}px`);
          this.viewport.handleViewportResize();
        });
      });
      const stopResize = () => { dragResize = null; pendingNextH = null; };
      resizeHandle.addEventListener('pointerup', stopResize);
      resizeHandle.addEventListener('pointercancel', stopResize);
    }

    this._syncTimelineStateLabel();
    window.addEventListener('resize', syncDesktopSlots);
    syncDesktopSlots();
  }

  _syncInspectorDrawerUI() {
    document.querySelectorAll('[data-inspector-tab]').forEach((b) => {
      const isCur = b.getAttribute('data-inspector-tab') === this.activeInspectorTab;
      b.classList.toggle('active', isCur);
    });
    if (!this._isDesktop()) {
      ['properties', 'anim', 'color', 'stroke'].forEach((k) => {
        this.panels[k]?.classList.toggle('active', k === this.activeInspectorTab);
      });
      if (this.propsSheetState !== 'closed') {
        this._flushDirtyTab(this.activeInspectorTab);
      }
    }
  }

  _selectDockTab(id) {
    if (id === 'timeline') {
      if (this.tlSize === 'mini') {
        this.tlSize = 'compact';
        this.appEl.setAttribute('data-tl-size', 'compact');
        this._syncTimelineStateLabel();
        this.timeline.setMinimized(false);
        this.viewport.handleViewportResize();
      }
      return;
    }
    if (this._isDesktop() && ['properties', 'anim', 'color', 'text', 'stroke', 'project'].includes(id)) {
      this.desktopRightTab = id;
      const bar = this.desktopRight?.querySelector('.mvs-desktop-right-tabs');
      bar?.querySelectorAll('[data-dr-tab]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-dr-tab') === id);
      });
      ['properties', 'anim', 'color', 'text', 'stroke', 'project'].forEach((k) => {
        this.panels[k]?.classList.toggle('active', k === id);
      });
      this._flushDirtyTab(id);
      return;
    }
    if (id === 'layers') {
      this._setLayersOpen(true);
      return;
    }
    if (id === 'text') {
      this._setTextStudioOpen(true);
      return;
    }
    if (id === 'project') {
      this._setProjectDrawerOpen(true);
      return;
    }
    this.activeInspectorTab = ['properties', 'anim', 'color', 'stroke'].includes(id) ? id : 'properties';
    this._setPropsSheetState(this.propsSheetState === 'closed' ? 'compact' : this.propsSheetState);
  }

  // ==================== PROPERTIES PANEL (CONTEXTUAL STUDIO GROUPS) ====================
  _renderPropertiesPanel() {
    const container = this.panels.properties;
    const selectedLayers = this.pm.layerManager.getSelectedLayers();
    const layer = this.pm.layerManager.getPrimarySelected() || selectedLayers[0];
    if (!layer) {
      container.innerHTML = `<div class="panel-section"><p class="field-label">Toque em um objeto no canvas ou selecione na Timeline para editar propriedades e criar animações.</p></div>`;
      return;
    }

    const isMulti = selectedLayers.length > 1;
    const frame = Math.round(this.pm.currentFrame);
    const evalProps = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);
    const layerProps = isMulti
      ? this.pm.propertyRegistry.getCommonForLayers(selectedLayers)
      : this.pm.propertyRegistry.getForLayer(layer);
    const categories = this.pm.propertyRegistry.getCategories();

    const allPaintable = selectedLayers.every((l) => l.type !== 'group');
    const allText = selectedLayers.every((l) => l.type === 'text');
    const singlePath = !isMulti && layer.type === 'path';
    const hasMixedTypes = isMulti && new Set(selectedLayers.map((l) => l.type)).size > 1;

    const frag = document.createDocumentFragment();

    const header = document.createElement('div');
    header.className = 'panel-section';
    const animSelCount = selectedLayers.filter((l) => l && !l.locked && this.pm.hasObjectAnimation(l)).length;
    const sameTypeCount = !isMulti
      ? this.pm.layerManager.flattenAll().filter((l) => l.type === layer.type).length
      : 0;
    const typeMeta = LAYER_TYPE_META[layer.type] || { singular: layer.type, plural: layer.type };
    header.innerHTML = `
      <div class="panel-section-header" style="margin-bottom:${isMulti ? '4px' : '8px'};">
        <span class="panel-section-title">${isMulti ? `${selectedLayers.length} objetos selecionados` : `${this._esc(layer.name)} · ${this._esc(typeMeta.singular)}`}</span>
        <span class="field-label tabular-nums">Frame ${frame}</span>
      </div>
      ${
        isMulti
          ? `<p class="field-label" style="margin:0 0 8px;">${
              hasMixedTypes
                ? `Editando apenas ${layerProps.length} propriedades em comum (editáveis exclusivos de texto ou forma ocultos).`
                : `Editando ${layerProps.length} propriedades em comum nos ${selectedLayers.length} objetos.`
            }</p>`
          : ''
      }
      <div style="display:flex; flex-wrap:wrap; gap:6px;">
        ${!allText ? `<button type="button" class="mvs-chip-btn mvs-btn-primary-soft" data-jump-tab="anim">Presets de Animação</button>` : ''}
        ${allPaintable ? `<button type="button" class="mvs-chip-btn" data-jump-tab="color">Cores &amp; Gradiente</button>` : ''}
        ${allPaintable ? `<button type="button" class="mvs-chip-btn" data-jump-tab="stroke">${singlePath ? 'Nós Bézier &amp; Traçado' : 'Traçado &amp; Borda'}</button>` : ''}
        ${allText ? `<button type="button" class="mvs-chip-btn mvs-btn-primary-soft" data-jump-tab="text">Estúdio Tipográfico</button>` : ''}
        ${!isMulti && sameTypeCount > 1 ? `<button type="button" class="mvs-chip-btn" id="btn-props-same-type" title="Selecionar todos os objetos do tipo ${this._esc(typeMeta.singular)}">Todos ${this._esc(typeMeta.plural)} (${sameTypeCount})</button>` : ''}
        ${animSelCount > 0 ? `<button type="button" class="mvs-chip-btn mvs-btn-danger" id="btn-props-clear-anim">${animSelCount > 1 ? `Remover Animações (${animSelCount})` : 'Remover Animação'}</button>` : ''}
      </div>
    `;
    header.querySelectorAll('[data-jump-tab]').forEach((b) => {
      b.addEventListener('click', () => this._selectDockTab(b.getAttribute('data-jump-tab')));
    });
    header.querySelector('#btn-props-same-type')?.addEventListener('click', () => {
      this._selectObjectsByType(layer.type, 'replace');
    });
    header.querySelector('#btn-props-clear-anim')?.addEventListener('click', () => {
      this._handleClearSelectedAnimations();
    });
    frag.appendChild(header);

    for (const cat of categories) {
      // Contextual filtering: show gradient section only when at least one selected object uses gradient
      const hasGradientTarget = isMulti
        ? selectedLayers.some((l) => this.pm.keyframeEngine.evaluateObject(l, this.pm.currentFrame).fillMode === 'gradient')
        : evalProps.fillMode === 'gradient';
      if (cat.id === 'gradient' && !hasGradientTarget) continue;

      const catProps = layerProps.filter((p) => p.category === cat.id);
      if (!catProps.length && cat.id !== 'advanced') continue;

      const acc = document.createElement('div');
      acc.className = 'prop-group-accordion';
      const isOpen = this.openAccordions.has(cat.id);

      const trig = document.createElement('button');
      trig.type = 'button';
      trig.className = 'prop-group-trigger';
      trig.innerHTML = `<span>${cat.label}</span><span>${isOpen ? '▾' : '▸'}</span>`;
      trig.addEventListener('click', () => {
        if (this.openAccordions.has(cat.id)) this.openAccordions.delete(cat.id);
        else this.openAccordions.add(cat.id);
        this._renderPropertiesPanel();
      });
      acc.appendChild(trig);

      if (isOpen) {
        const body = document.createElement('div');
        body.className = 'prop-group-body';

        if (cat.id === 'typography' && allText) {
          const quickBar = document.createElement('div');
          quickBar.className = 'rt-quick-actions';
          quickBar.innerHTML = isMulti
            ? `
              <button type="button" class="mvs-btn mvs-btn-primary" data-go-anim>Animar Textos (${selectedLayers.length})</button>
              <button type="button" class="mvs-btn" data-go-rt>Estúdio Tipográfico</button>
            `
            : `
              <button type="button" class="mvs-btn mvs-btn-primary" data-go-anim>Animar Texto</button>
              <button type="button" class="mvs-btn" data-go-rt>Editor Rico</button>
              <button type="button" class="mvs-btn" data-go-paths>Vetorizar</button>
            `;
          quickBar.querySelector('[data-go-anim]')?.addEventListener('click', () => {
            this.textPanelTab = 'animation';
            this._selectDockTab('text');
          });
          quickBar.querySelector('[data-go-rt]')?.addEventListener('click', () => {
            this.textPanelTab = 'content';
            this._selectDockTab('text');
          });
          quickBar.querySelector('[data-go-paths]')?.addEventListener('click', () => this.openConvertTextToPathModal(layer));
          body.appendChild(quickBar);
        }

        for (const propDef of catProps) {
          if (isMulti && propDef.id === 'textContent') continue;
          body.appendChild(this._buildPropertyControl(layer, propDef, evalProps[propDef.id], frame));
        }

        if (cat.id === 'advanced') {
          body.appendChild(this._buildCustomPropertyRegistrar());
        }

        acc.appendChild(body);
      }
      frag.appendChild(acc);
    }

    container.innerHTML = '';
    container.appendChild(frag);
  }

  _buildPropertyControl(layer, propDef, currentVal, frame) {
    const kfEngine = this.pm.keyframeEngine;
    const { exact, prev, next } = kfEngine.getAdjacentKeyframes(layer.id, propDef.id, frame);
    const list = kfEngine.getKeyframesForProperty(layer.id, propDef.id);
    const isAnimated = list.length > 0;

    const selectedTrack = this.timeline.getSelectedTrack();
    const isTrackFocused =
      selectedTrack &&
      selectedTrack.objectId === layer.id &&
      selectedTrack.propertyId === propDef.id;

    const row = document.createElement('div');
    row.className = `prop-row ${isAnimated ? 'is-animated' : ''}`;
    if (isTrackFocused) {
      row.style.borderColor = 'var(--accent-vector)';
    }

    const head = document.createElement('div');
    head.className = 'prop-row-head';

    const label = document.createElement('span');
    label.className = 'prop-label';
    label.style.cursor = 'pointer';
    label.title = 'Toque para focar esta trilha na Timeline';
    label.textContent = propDef.label + (propDef.unit ? ` (${propDef.unit})` : '');
    label.addEventListener('click', () => {
      this.timeline.setSelectedTrack(layer.id, propDef.id);
    });
    head.appendChild(label);

    const kfCtrls = document.createElement('div');
    kfCtrls.className = 'prop-kf-controls';

    if (isAnimated) {
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'kf-nav-btn';
      prevBtn.textContent = '‹';
      prevBtn.disabled = !prev;
      prevBtn.title = 'Keyframe anterior';
      prevBtn.addEventListener('click', () => prev && this.preview.scrubTo(prev.frame));

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'kf-nav-btn';
      nextBtn.textContent = '›';
      nextBtn.disabled = !next;
      nextBtn.title = 'Próximo keyframe';
      nextBtn.addEventListener('click', () => next && this.preview.scrubTo(next.frame));

      kfCtrls.append(prevBtn, nextBtn);
    }

    const toggleKfBtn = document.createElement('button');
    toggleKfBtn.type = 'button';
    toggleKfBtn.className = `kf-toggle-btn ${exact ? 'has-kf' : isAnimated ? 'is-animated-elsewhere' : ''}`;
    toggleKfBtn.textContent = '◆';
    toggleKfBtn.title = exact ? 'Remover keyframe neste frame' : 'Adicionar keyframe neste frame';
    toggleKfBtn.addEventListener('click', () => {
      this._toggleSelectionKeyframe(
        propDef.id,
        currentVal,
        frame,
        prev?.interpolation || 'ease-in-out',
        prev?.bezier || [0.42, 0, 0.58, 1],
        layer
      );
    });
    kfCtrls.appendChild(toggleKfBtn);

    if (exact || prev) {
      const activeKf = exact || prev;
      const curveBtn = document.createElement('button');
      curveBtn.type = 'button';
      curveBtn.className = 'kf-nav-btn';
      curveBtn.textContent = '∿';
      curveBtn.title = `Curva: ${activeKf.interpolation}`;
      curveBtn.addEventListener('click', () => this.openCurveEditorModal(activeKf));
      kfCtrls.appendChild(curveBtn);
    }

    head.appendChild(kfCtrls);
    row.appendChild(head);

    // Input area
    const inputLine = document.createElement('div');
    inputLine.className = 'prop-inputs-line';

    if (propDef.type === 'number') {
      const val = Number(currentVal ?? propDef.default ?? 0);
      if (propDef.slider) {
        const range = document.createElement('input');
        range.type = 'range';
        range.className = 'prop-slider';
        range.min = propDef.slider[0];
        range.max = propDef.slider[1];
        range.step = propDef.step || 1;
        range.value = val;
        range.addEventListener('pointerdown', () => this.pm.pushHistory());
        range.addEventListener('input', () => {
          const nv = Number(range.value);
          num.value = nv;
          this._applySelectionPropertyEdit(propDef.id, nv, frame, false, layer);
          this.renderer.renderFrame(this.pm.currentFrame, true);
        });
        range.addEventListener('change', () => {
          this.pm.emitChange('prop-slider');
        });
        inputLine.appendChild(range);
      }
      const num = document.createElement('input');
      num.type = 'number';
      num.className = 'mvs-input mvs-num-input';
      num.step = propDef.step || 1;
      if (propDef.min !== undefined) num.min = propDef.min;
      if (propDef.max !== undefined) num.max = propDef.max;
      num.value = Math.round(val * 1000) / 1000;
      num.addEventListener('change', () => {
        this.pm.pushHistory();
        this._applySelectionPropertyEdit(propDef.id, Number(num.value), frame, true, layer);
      });
      inputLine.appendChild(num);
    } else if (propDef.type === 'color') {
      const parsedColor = parseColorToRgb(currentVal || '#38bdf8');
      const colorInp = document.createElement('input');
      colorInp.type = 'color';
      colorInp.className = 'mvs-color-input';
      colorInp.value = parsedColor.hex;
      const textInp = document.createElement('input');
      textInp.type = 'text';
      textInp.className = 'mvs-input tabular-nums';
      textInp.style.flex = '1';
      textInp.placeholder = '#38bdf8';
      textInp.spellcheck = false;
      textInp.autocomplete = 'off';
      textInp.title = 'Colar cor (#HEX, HEX, RGB, RGBA)';
      textInp.value = currentVal || '#38bdf8';

      colorInp.addEventListener('pointerdown', () => this.pm.pushHistory());
      colorInp.addEventListener('input', () => {
        textInp.value = colorInp.value;
        this._applySelectionPropertyEdit(propDef.id, colorInp.value, frame, false, layer);
        this.renderer.renderFrame(this.pm.currentFrame, true);
      });
      colorInp.addEventListener('change', () => {
        this.pm.emitChange('color');
      });
      textInp.addEventListener('input', () => {
        const norm = normalizePastedColor(textInp.value, true);
        if (!norm.valid) return;
        colorInp.value = norm.hex;
        this._applySelectionPropertyEdit(propDef.id, norm.value, frame, false, layer);
        this.renderer.renderFrame(this.pm.currentFrame, true);
      });
      textInp.addEventListener('change', () => {
        const norm = normalizePastedColor(textInp.value, true);
        if (!norm.valid) {
          textInp.value = currentVal || colorInp.value || '#38bdf8';
          return;
        }
        colorInp.value = norm.hex;
        textInp.value = norm.value;
        this.pm.pushHistory();
        this._applySelectionPropertyEdit(propDef.id, norm.value, frame, true, layer);
      });
      inputLine.append(colorInp, textInp);
    } else if (propDef.type === 'discrete' && propDef.options) {
      const sel = document.createElement('select');
      sel.className = 'mvs-select';
      sel.style.flex = '1';
      const labelMap = DISCRETE_OPTION_LABELS[propDef.id];
      for (const opt of propDef.options) {
        const o = document.createElement('option');
        o.value = String(opt);
        o.textContent = labelMap?.[String(opt)] || String(opt);
        if (String(currentVal) === String(opt)) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener('change', () => {
        this.pm.pushHistory();
        this._applySelectionPropertyEdit(propDef.id, sel.value, frame, true, layer);
      });
      inputLine.appendChild(sel);
    } else if (propDef.type === 'gradient') {
      return this._buildGradientStopsControl(row, layer, propDef.id, currentVal, frame);
    } else {
      const txt = document.createElement('input');
      txt.type = 'text';
      txt.className = 'mvs-input';
      txt.style.flex = '1';
      txt.value = String(currentVal ?? '');
      txt.addEventListener('change', () => {
        this.pm.pushHistory();
        this._applySelectionPropertyEdit(propDef.id, txt.value, frame, true, layer);
      });
      inputLine.appendChild(txt);
    }

    row.appendChild(inputLine);
    return row;
  }

  _buildGradientStopsControl(row, layer, propId, stopsVal, frame) {
    const stops = Array.isArray(stopsVal) ? stopsVal.map((s) => ({ ...s })) : [
      { offset: 0, color: '#38bdf8', opacity: 1 },
      { offset: 100, color: '#f59e0b', opacity: 1 },
    ];
    const listEl = document.createElement('div');
    listEl.className = 'grad-stops-list';

    const preview = (updated) => {
      this._applySelectionPropertyEdit(propId, updated, frame, false, layer);
      this.renderer.renderFrame(this.pm.currentFrame, true);
    };
    const commit = (updated) => {
      this.pm.pushHistory();
      this._applySelectionPropertyEdit(propId, updated, frame, true, layer);
    };

    stops.forEach((stop, idx) => {
      const sRow = document.createElement('div');
      sRow.className = 'grad-stop-row';

      const parsedStop = parseColorToRgb(stop.color || '#38bdf8');
      const col = document.createElement('input');
      col.type = 'color';
      col.className = 'mvs-color-input';
      col.value = parsedStop.hex;

      const colText = document.createElement('input');
      colText.type = 'text';
      colText.className = 'mvs-input tabular-nums grad-stop-hex';
      colText.placeholder = '#38bdf8';
      colText.spellcheck = false;
      colText.autocomplete = 'off';
      colText.title = 'Colar cor do stop (#HEX, HEX, RGB)';
      colText.value = stop.color || parsedStop.hex;

      col.addEventListener('pointerdown', () => this.pm.pushHistory());
      col.addEventListener('input', () => {
        stops[idx].color = col.value;
        colText.value = col.value;
        preview(stops.map((s) => ({ ...s })));
      });
      col.addEventListener('change', () => {
        stops[idx].color = col.value;
        colText.value = col.value;
        this._applySelectionPropertyEdit(propId, stops.map((s) => ({ ...s })), frame, true, layer);
      });

      colText.addEventListener('input', () => {
        const norm = normalizePastedColor(colText.value, false);
        if (!norm.valid) return;
        col.value = norm.hex;
        stops[idx].color = norm.value;
        preview(stops.map((s) => ({ ...s })));
      });
      colText.addEventListener('change', () => {
        const norm = normalizePastedColor(colText.value, false);
        if (!norm.valid) {
          colText.value = stops[idx].color || col.value;
          return;
        }
        col.value = norm.hex;
        colText.value = norm.value;
        stops[idx].color = norm.value;
        commit(stops.map((s) => ({ ...s })));
      });

      const off = document.createElement('input');
      off.type = 'number';
      off.className = 'mvs-input mvs-num-input';
      off.style.width = '60px';
      off.min = 0;
      off.max = 100;
      off.value = Math.round(stop.offset);
      off.title = 'Posição (%)';
      off.addEventListener('change', () => {
        stops[idx].offset = Math.max(0, Math.min(100, Number(off.value) || 0));
        commit(stops);
      });

      const op = document.createElement('input');
      op.type = 'number';
      op.className = 'mvs-input mvs-num-input';
      op.style.width = '56px';
      op.min = 0;
      op.max = 1;
      op.step = 0.05;
      op.value = stop.opacity ?? 1;
      op.title = 'Opacidade (0-1)';
      op.addEventListener('change', () => {
        stops[idx].opacity = Math.max(0, Math.min(1, Number(op.value) || 0));
        commit(stops);
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'layer-mini-btn';
      del.textContent = '✕';
      del.disabled = stops.length <= 2;
      del.addEventListener('click', () => {
        stops.splice(idx, 1);
        commit(stops);
      });

      sRow.append(col, colText, off, op, del);
      listEl.appendChild(sRow);
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mvs-chip-btn';
    addBtn.textContent = '+ Adicionar Stop';
    addBtn.addEventListener('click', () => {
      stops.push({ offset: 50, color: '#ffffff', opacity: 1 });
      commit(stops);
    });

    row.append(listEl, addBtn);
    return row;
  }

  _buildCustomPropertyRegistrar() {
    const wrap = document.createElement('div');
    wrap.className = 'prop-row';
    wrap.innerHTML = `
      <div class="prop-label">Registrar Nova Propriedade SVG/CSS</div>
      <div class="mvs-grid-2">
        <input type="text" class="mvs-input" id="custom-prop-id" placeholder="Atributo (ex: stroke-alignment)" />
        <select class="mvs-select" id="custom-prop-type">
          <option value="number">Numérica</option>
          <option value="color">Cor</option>
          <option value="discrete">Texto / Discreta</option>
        </select>
      </div>
      <button type="button" class="mvs-btn" id="btn-register-custom-prop">Registrar Propriedade</button>
    `;
    wrap.querySelector('#btn-register-custom-prop').addEventListener('click', () => {
      const id = wrap.querySelector('#custom-prop-id').value.trim();
      const type = wrap.querySelector('#custom-prop-type').value;
      if (!id) return;
      this.pm.propertyRegistry.register({
        id,
        label: id,
        category: 'advanced',
        type,
        default: type === 'number' ? 0 : type === 'color' ? '#ffffff' : '',
        slider: type === 'number' ? [0, 100] : null,
      });
      this.showToast(`Propriedade "${id}" registrada`);
      this._renderPropertiesPanel();
    });
    return wrap;
  }

  // ==================== RICH TEXT & TYPOGRAPHY PANEL ====================
  _renderTextPanel() {
    const container = this.panels.text;
    if (!container) return;

    const findAllTextLayers = (list, out = []) => {
      for (const l of list) {
        if (l.type === 'text') out.push(l);
        if (l.children?.length) findAllTextLayers(l.children, out);
      }
      return out;
    };

    const selectedLayers = this.pm.layerManager.getSelectedLayers();
    const layer = this.pm.layerManager.getPrimarySelected() || selectedLayers[0];
    const hasNonText = selectedLayers.some((l) => l.type !== 'text');
    if (selectedLayers.length > 1 && hasNonText) {
      const textOnlyIds = selectedLayers.filter((l) => l.type === 'text').map((l) => l.id);
      container.innerHTML = `
        <div class="panel-section">
          <div class="panel-section-header">
            <span class="panel-section-title">Editor de Texto Rico</span>
            <span class="field-label">${selectedLayers.length} objetos</span>
          </div>
          <div class="mvs-notice warn" style="margin-bottom:10px;">
            A seleção atual mistura objetos de texto com formas geométricas ou grupos. Para impedir alterações incompatíveis, editáveis tipográficos estão bloqueados enquanto houver não-textos selecionados.
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="mvs-btn mvs-btn-primary" id="rt-go-common-props">Editar Propriedades em Comum</button>
            ${textOnlyIds.length > 0 ? `<button type="button" class="mvs-btn" id="rt-filter-texts">Selecionar só Textos (${textOnlyIds.length})</button>` : ''}
          </div>
        </div>
      `;
      container.querySelector('#rt-go-common-props')?.addEventListener('click', () => this._selectDockTab('properties'));
      container.querySelector('#rt-filter-texts')?.addEventListener('click', () => {
        this.pm.layerManager.selectMultiple(textOnlyIds);
        this.pm.emitChange('selection');
      });
      return;
    }

    if (!layer || layer.type !== 'text') {
      const textLayers = findAllTextLayers(this.pm.layerManager.layers);
      container.innerHTML = `
        <div class="panel-section">
          <div class="panel-section-header">
            <span class="panel-section-title">Editor de Texto Rico</span>
            <button type="button" class="mvs-btn mvs-btn-primary" id="rt-new-text-btn">+ Novo Texto</button>
          </div>
          <p class="field-label" style="margin:0 0 10px;">Selecione um objeto de texto no canvas ou na lista abaixo para editar trechos (&lt;tspan&gt;), fontes, gradientes, animações por caractere e conversão em caminhos SVG.</p>
          <div id="rt-pick-list" style="display:flex; flex-direction:column; gap:6px;"></div>
        </div>
      `;
      container.querySelector('#rt-new-text-btn').addEventListener('click', () => {
        this.pm.pushHistory();
        const cx = Math.round(this.pm.config.width / 2);
        const cy = Math.round(this.pm.config.height / 2);
        const nl = this.pm.layerManager.addLayer({ type: 'text', props: { x: cx, y: cy } });
        this.pm.emitChange('add-layer');
        this.showToast(`Texto "${nl.name}" adicionado`);
      });
      const pickList = container.querySelector('#rt-pick-list');
      for (const tl of textLayers) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mvs-btn';
        b.style.textAlign = 'left';
        b.textContent = `${tl.name} — "${String(tl.props.textContent || '').slice(0, 28)}"`;
        b.addEventListener('click', () => {
          this.pm.layerManager.selectOnly(tl.id);
          this.refreshAll();
        });
        pickList.appendChild(b);
      }
      return;
    }

    const isMultiText = selectedLayers.length > 1;
    if (isMultiText) {
      this.textEditScope = 'object';
      if (this.textPanelTab === 'content') {
        this.textPanelTab = 'animation';
      }
    }

    const runs = ensureRichRuns(layer);
    this.selectedRunIdx = Math.max(0, Math.min(runs.length - 1, this.selectedRunIdx));
    const activeRun = runs[this.selectedRunIdx];
    const frame = Math.round(this.pm.currentFrame);
    const evalObj = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);
    const evalRuns = runs.map((r) => evaluateRunAtFrame(layer, r, this.pm.currentFrame, this.pm.keyframeEngine, evalObj, layer.timing));
    const activeEvalRun = evalRuns[this.selectedRunIdx] || evalRuns[0];
    const activeTab = this.textPanelTab || 'content';

    const frag = document.createDocumentFragment();

    // Compact Studio Header + Quick 1-Tap Tabs
    const navSec = document.createElement('div');
    navSec.className = 'panel-section rt-studio-nav-sec';
    const curModeObj = TEXT_REVEAL_MODES.find((m) => m.id === (evalObj.textRevealMode || 'none'));
    const modeSummary = curModeObj && curModeObj.id !== 'none'
      ? `${curModeObj.label} · ${Math.round(Number(evalObj.textRevealProgress ?? 100))}%`
      : 'Sem efeito ativo';

    navSec.innerHTML = `
      <div class="rt-studio-summary">
        <span class="rt-summary-name">${isMultiText ? `${selectedLayers.length} Textos Selecionados` : this._esc(layer.name)}</span>
        <span class="rt-summary-meta tabular-nums">${this._esc(modeSummary)}</span>
      </div>
      <div class="rt-tab-bar" role="tablist">
        ${!isMultiText ? `<button type="button" class="rt-tab-btn ${activeTab === 'content' ? 'active' : ''}" data-rt-tab="content">Trechos</button>` : ''}
        <button type="button" class="rt-tab-btn ${activeTab === 'animation' ? 'active' : ''}" data-rt-tab="animation">Animação</button>
        <button type="button" class="rt-tab-btn ${activeTab === 'style' ? 'active' : ''}" data-rt-tab="style">Estilo</button>
        <button type="button" class="rt-tab-btn ${activeTab === 'fonts' ? 'active' : ''}" data-rt-tab="fonts">Fontes</button>
      </div>
    `;
    navSec.querySelectorAll('[data-rt-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.textPanelTab = btn.getAttribute('data-rt-tab');
        this._renderTextPanel();
      });
    });
    frag.appendChild(navSec);

    if (isMultiText) {
      const multiSec = document.createElement('div');
      multiSec.className = 'panel-section';
      multiSec.innerHTML = `
        <div class="panel-section-header">
          <span class="panel-section-title">Modo Multi-Texto (${selectedLayers.length} textos)</span>
          <span class="field-label tabular-nums">Frame ${frame}</span>
        </div>
        <p class="field-label" style="margin:0;">As edições de estilo tipográfico, cor e animação de texto abaixo serão aplicadas aos ${selectedLayers.length} objetos de texto selecionados.</p>
      `;
      frag.appendChild(multiSec);
    }

    // 1. Font Compatibility & Local Font Section
    const fontCheck = fontCompatibilityManager.inspectLayerFonts(layer);
    const hasMissingOrSub = fontCheck.missing.length > 0 || Object.keys(layer.props.fontSubstitutions || {}).length > 0;
    const fontSec = document.createElement('div');
    fontSec.className = 'panel-section';
    fontSec.innerHTML = `
      <div class="panel-section-header">
        <span class="panel-section-title">Fontes e Compatibilidade</span>
        <span class="field-label">${fontCheck.missing.length ? `${fontCheck.missing.length} ausente(s)` : 'OK'}</span>
      </div>
      <div id="rt-font-alerts" style="display:flex; flex-direction:column; gap:8px; margin-bottom:8px;"></div>
      <div class="rt-actions-row">
        <label class="mvs-chip-btn" style="display:inline-flex; align-items:center; cursor:pointer;">
          Carregar Fonte (.ttf/.otf/.woff)
          <input type="file" accept=".ttf,.otf,.woff,.woff2" id="rt-font-file" hidden />
        </label>
        <button type="button" class="mvs-chip-btn" id="rt-local-fonts-btn">Fontes do Dispositivo</button>
      </div>
    `;

    const alertsBox = fontSec.querySelector('#rt-font-alerts');
    if (hasMissingOrSub) {
      const allOpts = fontCompatibilityManager.getAllFontOptions(fontCheck.declared.map((d) => d.raw));
      for (const item of fontCheck.declared) {
        const isMissing = fontCheck.missing.some((m) => m.primary.toLowerCase() === item.primary.toLowerCase());
        const hasSub = Boolean(item.substitutedWith);
        if (!isMissing && !hasSub) continue;

        const row = document.createElement('div');
        row.className = 'rt-font-row';
        row.innerHTML = `
          <div class="rt-font-row-head">
            <span>Fonte original: <strong>${this._esc(item.primary)}</strong> ${isMissing && !hasSub ? '(não instalada)' : '(substituída)'}</span>
            ${hasSub ? `<button type="button" class="mvs-chip-btn" data-clear-sub>Reverter</button>` : ''}
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <span class="field-label" style="white-space:nowrap;">Substituir por:</span>
            <select class="mvs-select" style="flex:1;" data-sub-select>
              <option value="">Manter original (${this._esc(item.primary)})</option>
              ${allOpts.map((opt) => `<option value="${this._esc(opt)}" ${item.substitutedWith === opt ? 'selected' : ''}>${this._esc(opt)}</option>`).join('')}
            </select>
          </div>
        `;
        row.querySelector('[data-sub-select]').addEventListener('change', (e) => {
          this.pm.pushHistory();
          if (!layer.props.fontSubstitutions) layer.props.fontSubstitutions = {};
          if (e.target.value) layer.props.fontSubstitutions[item.primary] = e.target.value;
          else delete layer.props.fontSubstitutions[item.primary];
          this.pm.emitChange('font-sub');
        });
        row.querySelector('[data-clear-sub]')?.addEventListener('click', () => {
          this.pm.pushHistory();
          if (layer.props.fontSubstitutions) delete layer.props.fontSubstitutions[item.primary];
          this.pm.emitChange('font-sub');
        });
        alertsBox.appendChild(row);
      }
    }

    fontSec.querySelector('#rt-font-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const entry = await fontCompatibilityManager.loadFontFromFile(file);
        this.showToast(`Fonte "${entry.family}" carregada!`);
        this.refreshAll();
      } catch (err) {
        this.showToast(err?.message || 'Não foi possível carregar o arquivo de fonte.');
      }
    });

    fontSec.querySelector('#rt-local-fonts-btn').addEventListener('click', async () => {
      try {
        const list = await fontCompatibilityManager.loadDeviceLocalFonts();
        this.showToast(`${list.length} família(s) do sistema listada(s)`);
        this._renderTextPanel();
      } catch (err) {
        this.showToast(err?.message || 'Acesso às fontes do dispositivo indisponível.');
      }
    });
    if (activeTab === 'fonts') {
      frag.appendChild(fontSec);
    }

    // 2. Unsupported SVG / CSS Attributes Report
    const unsupportedSet = new Set(Array.isArray(layer.props.unsupportedProps) ? layer.props.unsupportedProps : []);
    for (const r of runs) {
      if (r.unsupportedAttrs) {
        Object.keys(r.unsupportedAttrs).forEach((k) => unsupportedSet.add(k));
      }
    }
    if (unsupportedSet.size > 0 && (activeTab === 'fonts' || activeTab === 'content')) {
      const warnSec = document.createElement('div');
      warnSec.className = 'panel-section';
      warnSec.innerHTML = `
        <div class="mvs-notice warn">
          Propriedades SVG/CSS preservadas sem remoção silenciosa (${unsupportedSet.size}): <strong>${this._esc([...unsupportedSet].join(', '))}</strong>
        </div>
      `;
      frag.appendChild(warnSec);
    }

    // 3. Rich Text Spans Overview & Content Editor
    const structSec = document.createElement('div');
    structSec.className = 'panel-section';
    structSec.innerHTML = `
      <div class="panel-section-header">
        <span class="panel-section-title">Trechos Rich Text (${runs.length}) · Frame ${frame}</span>
        <span class="field-label">${this._esc(layer.name)}</span>
      </div>
      <div class="rt-preview-strip" id="rt-preview-strip"></div>
      <div class="rt-scope-bar" style="margin:10px 0;">
        <button type="button" class="rt-scope-btn ${this.textEditScope === 'run' ? 'active' : ''}" data-scope="run">Trecho ${this.selectedRunIdx + 1} (${runs.length})</button>
        <button type="button" class="rt-scope-btn ${this.textEditScope === 'object' ? 'active' : ''}" data-scope="object">Objeto Completo</button>
      </div>
      <div class="field-stack" style="margin-bottom:8px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span class="field-label">${this.textEditScope === 'run' ? `Conteúdo do Trecho ${this.selectedRunIdx + 1}` : 'Texto Completo do Objeto'}</span>
          ${
            this.textEditScope === 'run'
              ? `<button type="button" class="kf-toggle-btn ${this.pm.keyframeEngine.getAdjacentKeyframes(layer.id, makeSpanPropId(activeRun.id, 'text'), frame).exact ? 'has-kf' : ''}" id="rt-kf-run-text" title="Keyframe conteúdo do trecho">◆</button>`
              : ''
          }
        </div>
        <textarea class="mvs-textarea rt-textarea" id="rt-content-input"></textarea>
      </div>
      <div class="rt-actions-row">
        <button type="button" class="mvs-chip-btn" id="rt-split-sel" title="Selecione parte do texto acima para isolar como novo tspan">Criar Trecho da Seleção</button>
        <button type="button" class="mvs-chip-btn" id="rt-split-words">Dividir Palavras</button>
        <button type="button" class="mvs-chip-btn" id="rt-split-chars">Dividir Chars</button>
        <button type="button" class="mvs-chip-btn" id="rt-add-run">+ Trecho</button>
        <button type="button" class="mvs-chip-btn" id="rt-dup-run">Duplicar</button>
        ${runs.length > 1 ? `<button type="button" class="mvs-chip-btn mvs-btn-danger" id="rt-del-run">Remover</button>` : ''}
        <button type="button" class="mvs-chip-btn" id="rt-reset-run">Limpar Estilo</button>
        ${layer.props.originalTextSnapshot ? `<button type="button" class="mvs-chip-btn" id="rt-restore-orig">Restaurar Original</button>` : ''}
      </div>
    `;

    const strip = structSec.querySelector('#rt-preview-strip');
    evalRuns.forEach((er, idx) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `rt-span-chip ${idx === this.selectedRunIdx && this.textEditScope === 'run' ? 'active' : ''}`;
      const resolvedFont = fontCompatibilityManager.resolveRenderFont(layer, er.fontFamily);
      const sample = document.createElement('span');
      sample.className = 'rt-span-sample';
      sample.textContent = er.rawText || '(vazio)';
      sample.style.fontFamily = resolvedFont;
      sample.style.fontWeight = String(er.fontWeight || 700);
      sample.style.fontStyle = er.fontStyle || 'normal';
      sample.style.textDecoration = er.textDecoration && er.textDecoration !== 'none' ? er.textDecoration : 'none';
      sample.style.fontSize = `${Math.max(12, Math.min(20, Math.round(er.fontSize * 0.34)))}px`;
      if (er.fillMode === 'gradient' && er.gradientStops?.length >= 2) {
        sample.style.backgroundImage = `linear-gradient(${er.gradientAngle || 45}deg, ${er.gradientStops.map((s) => `${s.color} ${s.offset}%`).join(', ')})`;
        sample.style.webkitBackgroundClip = 'text';
        sample.style.backgroundClip = 'text';
        sample.style.color = 'transparent';
      } else {
        sample.style.color = er.fillMode === 'none' ? 'var(--text-secondary)' : (er.fill || '#f8fafc');
      }
      const idxTag = document.createElement('span');
      idxTag.className = 'rt-span-index';
      idxTag.textContent = `${idx + 1}`;
      chip.append(idxTag, sample);
      chip.addEventListener('click', () => {
        this.selectedRunIdx = idx;
        this.textEditScope = 'run';
        this._renderTextPanel();
      });
      strip.appendChild(chip);
    });

    structSec.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.textEditScope = btn.getAttribute('data-scope');
        this._renderTextPanel();
      });
    });

    const textArea = structSec.querySelector('#rt-content-input');
    textArea.value = this.textEditScope === 'run'
      ? String(activeEvalRun?.rawText ?? '')
      : runs.map((r) => r.text || '').join('');

    const saveSelectionRange = () => {
      this._textSelectionRange = {
        start: textArea.selectionStart || 0,
        end: textArea.selectionEnd || 0,
      };
    };
    textArea.addEventListener('select', saveSelectionRange);
    textArea.addEventListener('keyup', saveSelectionRange);
    textArea.addEventListener('mouseup', saveSelectionRange);
    textArea.addEventListener('touchend', saveSelectionRange);

    textArea.addEventListener('change', () => {
      this.pm.pushHistory();
      if (this.textEditScope === 'run') {
        const pid = makeSpanPropId(activeRun.id, 'text');
        this._applyPropertyEdit(layer, pid, textArea.value, frame, true);
      } else {
        if (runs.length <= 1) {
          this._applyPropertyEdit(layer, 'textContent', textArea.value, frame, true);
        } else {
          // Distribute edits across a unified run if edited as whole object
          layer.props.richRuns = [createRichRun(textArea.value, { ...runs[0], id: runs[0].id })];
          syncTextContentFromRuns(layer);
          this.selectedRunIdx = 0;
          this.pm.emitChange('prop-edit');
        }
      }
    });

    structSec.querySelector('#rt-kf-run-text')?.addEventListener('click', () => {
      const pid = makeSpanPropId(activeRun.id, 'text');
      const kfEngine = this.pm.keyframeEngine;
      const { exact, prev } = kfEngine.getAdjacentKeyframes(layer.id, pid, frame);
      this.pm.pushHistory();
      if (exact) kfEngine.deleteKeyframe(exact.id);
      else {
        kfEngine.setKeyframe({
          objectId: layer.id,
          propertyId: pid,
          frame,
          fps: this.pm.config.fps,
          value: textArea.value,
          interpolation: 'discrete',
        });
      }
      this.pm.emitChange('kf-toggle');
    });

    structSec.querySelector('#rt-split-sel').addEventListener('click', () => {
      const a = Math.min(textArea.selectionStart ?? this._textSelectionRange.start, textArea.selectionEnd ?? this._textSelectionRange.end);
      const b = Math.max(textArea.selectionStart ?? this._textSelectionRange.start, textArea.selectionEnd ?? this._textSelectionRange.end);
      if (a === b || (a === 0 && b === textArea.value.length)) {
        this.showToast('Selecione parte do texto na caixa acima para isolar em um novo trecho');
        return;
      }
      this.pm.pushHistory();
      if (this.textEditScope === 'object' && runs.length > 1) {
        // Locate which run owns selection start
        let cursor = 0;
        let targetIdx = 0;
        for (let i = 0; i < runs.length; i++) {
          const len = (runs[i].text || '').length;
          if (a < cursor + len || i === runs.length - 1) {
            targetIdx = i;
            break;
          }
          cursor += len;
        }
        const localA = Math.max(0, a - cursor);
        const localB = Math.min((runs[targetIdx].text || '').length, b - cursor);
        const resSplit = splitRunSelection(runs, targetIdx, localA, localB, {});
        layer.props.richRuns = resSplit.runs;
        this.selectedRunIdx = resSplit.focusIndex;
      } else {
        const resSplit = splitRunSelection(runs, this.selectedRunIdx, a, b, {});
        layer.props.richRuns = resSplit.runs;
        this.selectedRunIdx = resSplit.focusIndex;
      }
      this.textEditScope = 'run';
      syncTextContentFromRuns(layer);
      this.pm.emitChange('rt-split');
      this.showToast('Trecho criado da seleção');
    });

    structSec.querySelector('#rt-split-words').addEventListener('click', () => {
      this.pm.pushHistory();
      layer.props.richRuns = splitRunsByGranularity(runs, 'words');
      syncTextContentFromRuns(layer);
      this.selectedRunIdx = 0;
      this.textEditScope = 'run';
      this.pm.emitChange('rt-split');
      this.showToast(`${layer.props.richRuns.length} trechos por palavra`);
    });

    structSec.querySelector('#rt-split-chars').addEventListener('click', () => {
      this.pm.pushHistory();
      layer.props.richRuns = splitRunsByGranularity(runs, 'chars');
      syncTextContentFromRuns(layer);
      this.selectedRunIdx = 0;
      this.textEditScope = 'run';
      this.pm.emitChange('rt-split');
      this.showToast(`${layer.props.richRuns.length} trechos por caractere`);
    });

    structSec.querySelector('#rt-add-run').addEventListener('click', () => {
      this.pm.pushHistory();
      const newRun = createRichRun(' Trecho');
      runs.splice(this.selectedRunIdx + 1, 0, newRun);
      this.selectedRunIdx += 1;
      this.textEditScope = 'run';
      syncTextContentFromRuns(layer);
      this.pm.emitChange('rt-add');
    });

    structSec.querySelector('#rt-dup-run').addEventListener('click', () => {
      this.pm.pushHistory();
      const clone = JSON.parse(JSON.stringify(activeRun));
      delete clone.id;
      delete clone.xmlId;
      const dupRun = createRichRun(activeRun.text, clone);
      runs.splice(this.selectedRunIdx + 1, 0, dupRun);
      this.selectedRunIdx += 1;
      syncTextContentFromRuns(layer);
      this.pm.emitChange('rt-dup');
    });

    structSec.querySelector('#rt-del-run')?.addEventListener('click', () => {
      if (runs.length <= 1) return;
      this.pm.pushHistory();
      runs.splice(this.selectedRunIdx, 1);
      this.selectedRunIdx = Math.max(0, this.selectedRunIdx - 1);
      syncTextContentFromRuns(layer);
      this.pm.emitChange('rt-del');
    });

    structSec.querySelector('#rt-reset-run').addEventListener('click', () => {
      this.pm.pushHistory();
      if (this.textEditScope === 'run') {
        runs[this.selectedRunIdx] = resetRunFormatting(activeRun);
      } else {
        layer.props.richRuns = runs.map((r) => resetRunFormatting(r));
      }
      this.pm.emitChange('rt-reset');
      this.showToast('Formatação limpa');
    });

    structSec.querySelector('#rt-restore-orig')?.addEventListener('click', () => {
      const snap = layer.props.originalTextSnapshot;
      if (!snap) return;
      this.pm.pushHistory();
      const copy = JSON.parse(JSON.stringify(snap));
      for (const [k, v] of Object.entries(copy)) {
        layer.props[k] = v;
      }
      this.selectedRunIdx = 0;
      this.pm.emitChange('rt-restore');
      this.showToast('Formatação original restaurada');
    });

    if (!isMultiText && activeTab === 'content') {
      frag.appendChild(structSec);
    }

    // 4. Typographic Formatting & Keyframing Controls (Scoped to Run or Whole Object)
    const isRunScope = this.textEditScope === 'run';
    const styleSec = document.createElement('div');
    styleSec.className = 'panel-section';
    styleSec.innerHTML = `
      <div class="panel-section-header">
        <span class="panel-section-title">${isRunScope ? `Estilo do Trecho ${this.selectedRunIdx + 1}` : 'Estilo Base do Objeto'}</span>
        ${isRunScope ? `<span class="field-label">Herança ativa quando nulo</span>` : ''}
      </div>
      <div class="prop-group-body" style="padding:0;" id="rt-style-mount"></div>
    `;
    const styleMount = styleSec.querySelector('#rt-style-mount');

    const getScopedPropId = (field) => (isRunScope ? makeSpanPropId(activeRun.id, field) : field);
    const getScopedValue = (field) => (isRunScope ? activeEvalRun[field] : evalObj[field]);

    const addScopedControl = (field, overrideDef = null) => {
      const pid = getScopedPropId(field);
      const baseDef = this.pm.propertyRegistry.get(pid) || SPAN_PROP_DEFS[field];
      if (!baseDef) return;
      const def = overrideDef ? { ...baseDef, ...overrideDef, id: pid } : { ...baseDef, id: pid };
      const val = getScopedValue(field);
      const ctrl = this._buildPropertyControl(layer, def, val, frame);

      if (isRunScope && activeRun[field] !== null && activeRun[field] !== undefined && activeRun[field] !== '') {
        const kfCtrls = ctrl.querySelector('.prop-kf-controls');
        if (kfCtrls) {
          const inheritBtn = document.createElement('button');
          inheritBtn.type = 'button';
          inheritBtn.className = 'kf-nav-btn';
          inheritBtn.title = 'Herdar do objeto pai';
          inheritBtn.textContent = '↺';
          inheritBtn.addEventListener('click', () => {
            this.pm.pushHistory();
            activeRun[field] = field === 'x' || field === 'y' || field === 'dx' || field === 'dy' || field === 'rotate' ? '' : null;
            this.pm.emitChange('prop-edit');
          });
          kfCtrls.prepend(inheritBtn);
        }
      }
      styleMount.appendChild(ctrl);
    };

    if (activeTab === 'style') {
      styleMount.appendChild(
        this._buildFontFamilyControl(
          layer,
          getScopedPropId('fontFamily'),
          getScopedValue('fontFamily'),
          fontCheck.declared.map((d) => d.raw),
          frame
        )
      );
      addScopedControl('fontSize', { slider: [8, 280], step: 1 });
      addScopedControl('fontWeight', { slider: [100, 900], step: 100 });
      addScopedControl('fontStyle', { type: 'discrete', options: ['normal', 'italic', 'oblique'] });
      addScopedControl('textDecoration', {
        type: 'discrete',
        options: ['none', 'underline', 'line-through', 'underline line-through'],
      });
      addScopedControl('textTransform', {
        type: 'discrete',
        options: ['none', 'uppercase', 'lowercase', 'capitalize'],
      });
      addScopedControl('fillMode', { type: 'discrete', options: ['solid', 'gradient', 'none'] });

      const curFillMode = getScopedValue('fillMode');
      if (curFillMode === 'gradient') {
        addScopedControl('gradientType', { type: 'discrete', options: ['linear', 'radial'] });
        addScopedControl('gradientAngle', { slider: [0, 360], step: 1 });
        addScopedControl('gradientStops', { type: 'gradient' });
      } else if (curFillMode !== 'none') {
        addScopedControl('fill', { type: 'color' });
      }
      addScopedControl('fillOpacity', { slider: [0, 1], step: 0.02 });
      addScopedControl('stroke', { type: 'color' });
      addScopedControl('strokeWidth', { slider: [0, 40], step: 0.5 });
      addScopedControl('strokeOpacity', { slider: [0, 1], step: 0.02 });
      addScopedControl('opacity', { slider: [0, 1], step: 0.02 });
      addScopedControl('letterSpacing', { slider: [-20, 80], step: 0.5 });
      addScopedControl('wordSpacing', { slider: [-20, 80], step: 0.5 });

      if (isRunScope) {
        addScopedControl('baselineShift', { type: 'discrete', options: ['', 'super', 'sub', 'baseline'] });
        addScopedControl('x', { type: 'text', label: 'Posição X (lista por char)' });
        addScopedControl('y', { type: 'text', label: 'Posição Y (lista por char)' });
        addScopedControl('dx', { type: 'text', label: 'Desloc. dX (lista por char)' });
        addScopedControl('dy', { type: 'text', label: 'Desloc. dY (lista por char)' });
        addScopedControl('rotate', { type: 'text', label: 'Rotação por char (°)' });
      } else {
        addScopedControl('lineHeight', { slider: [0.6, 3], step: 0.05 });
        addScopedControl('textAnchor', { type: 'discrete', options: ['start', 'middle', 'end'] });
        addScopedControl('dominantBaseline', { type: 'discrete', options: ['auto', 'middle', 'central', 'hanging', 'alphabetic'] });
        addScopedControl('direction', { type: 'discrete', options: ['ltr', 'rtl'] });
        addScopedControl('writingMode', { type: 'discrete', options: ['horizontal-tb', 'vertical-rl', 'vertical-lr'] });
      }
      addScopedControl('dropShadowX', { slider: [-50, 50], step: 1 });
      addScopedControl('dropShadowY', { slider: [-50, 50], step: 1 });
      addScopedControl('dropShadowBlur', { slider: [0, 50], step: 0.5 });
      addScopedControl('dropShadowColor', { type: 'color' });

      frag.appendChild(styleSec);
    }

    // 5. Keyframed Typographic Effects & Upgraded Preset Studio
    if (activeTab === 'animation') {
      frag.appendChild(this._buildTextAnimationSection(layer, selectedLayers, evalObj, frame));
    }

    // 6. Optional Vector Conversion Tool (Single text layer only, in Fonts/Tools tab)
    if (!isMultiText && activeTab === 'fonts') {
      const vecSec = document.createElement('div');
      vecSec.className = 'panel-section';
      vecSec.innerHTML = `
        <div class="panel-section-header">
          <span class="panel-section-title">Vetorização Avançada</span>
        </div>
        <p class="field-label" style="margin:0 0 8px;">Converte cada caractere e trecho formatado em caminhos SVG puros (&lt;path&gt;) para morphing ou edição de nós.</p>
        <button type="button" class="mvs-btn mvs-btn-primary" style="width:100%;" id="rt-convert-paths-btn">Converter texto em caminhos</button>
      `;
      vecSec.querySelector('#rt-convert-paths-btn').addEventListener('click', () => {
        this.openConvertTextToPathModal(layer);
      });
      frag.appendChild(vecSec);
    }

    container.innerHTML = '';
    container.appendChild(frag);
  }

  _buildTextAnimationSection(layer, selectedLayers, evalObj, frame) {
    const animSec = document.createElement('div');
    animSec.className = 'panel-section rt-anim-sec';
    const isMulti = selectedLayers.length > 1;
    const opts = this.textAnimOptions;
    const curMode = evalObj.textRevealMode || 'none';
    const curUnit = evalObj.textAnimUnit || 'auto';
    const curDir = evalObj.textAnimDirection || 'up';
    const curEasing = evalObj.textAnimEasing || 'ease-out';
    const isRev = evalObj.textAnimReverse === true || evalObj.textAnimReverse === 'true';
    const curCursor = evalObj.textCursor || 'bar';

    animSec.innerHTML = `
      <div class="panel-section-header">
        <span class="panel-section-title">Animação Tipográfica</span>
        <button type="button" class="mvs-chip-btn mvs-btn-danger" id="rt-clear-anim-btn" title="Remover keyframes de animação de texto">Limpar</button>
      </div>

      <div class="rt-timing-box">
        <div class="rt-timing-row">
          <span class="field-label">Início</span>
          <div class="rt-seg-group" data-timing-anchor>
            <button type="button" class="rt-seg-btn ${opts.anchor === 'playhead' ? 'active' : ''}" data-anchor="playhead">Playhead</button>
            <button type="button" class="rt-seg-btn ${opts.anchor === 'start' ? 'active' : ''}" data-anchor="start">Início</button>
            <button type="button" class="rt-seg-btn ${opts.anchor === 'end' ? 'active' : ''}" data-anchor="end">Fim (Out)</button>
          </div>
        </div>
        <div class="rt-timing-row">
          <span class="field-label">Duração</span>
          <div class="rt-seg-group" data-timing-dur>
            <button type="button" class="rt-seg-btn ${opts.durationSec === 0.5 ? 'active' : ''}" data-dur="0.5">0.5s</button>
            <button type="button" class="rt-seg-btn ${opts.durationSec === 1 ? 'active' : ''}" data-dur="1">1.0s</button>
            <button type="button" class="rt-seg-btn ${opts.durationSec === 1.5 ? 'active' : ''}" data-dur="1.5">1.5s</button>
            <button type="button" class="rt-seg-btn ${opts.durationSec === 2 ? 'active' : ''}" data-dur="2">2.0s</button>
            <button type="button" class="rt-seg-btn ${opts.durationSec === 'full' ? 'active' : ''}" data-dur="full">Tudo</button>
          </div>
        </div>
        ${isMulti ? `
          <div class="rt-timing-row">
            <span class="field-label">Cascata (${selectedLayers.length})</span>
            <div class="rt-seg-group" data-timing-cascade>
              <button type="button" class="rt-seg-btn ${opts.cascadeFrames === 0 ? 'active' : ''}" data-cascade="0">Simultâneo</button>
              <button type="button" class="rt-seg-btn ${opts.cascadeFrames === 6 ? 'active' : ''}" data-cascade="6">+6f</button>
              <button type="button" class="rt-seg-btn ${opts.cascadeFrames === 12 ? 'active' : ''}" data-cascade="12">+12f</button>
            </div>
          </div>
        ` : ''}
      </div>

      <div class="rt-preset-group">
        <div class="field-label">Entrada & Revelação</div>
        <div class="rt-preset-grid">
          <button type="button" class="rt-preset-btn ${curMode === 'typing' ? 'active' : ''}" data-rt-preset="typing">Digitação</button>
          <button type="button" class="rt-preset-btn ${curMode === 'chars-fade' ? 'active' : ''}" data-rt-preset="chars-fade">Fade Suave</button>
          <button type="button" class="rt-preset-btn ${curMode === 'chars-slide' ? 'active' : ''}" data-rt-preset="chars-slide">Deslizar</button>
          <button type="button" class="rt-preset-btn ${curMode === 'pop-bounce' ? 'active' : ''}" data-rt-preset="pop-bounce">Pop Elástico</button>
          <button type="button" class="rt-preset-btn ${curMode === 'blur-tracking' ? 'active' : ''}" data-rt-preset="blur-tracking">Foco Tracking</button>
          <button type="button" class="rt-preset-btn ${curMode === 'glitch-decode' ? 'active' : ''}" data-rt-preset="glitch-decode">Decodificar</button>
          <button type="button" class="rt-preset-btn ${curMode === 'words-reveal' ? 'active' : ''}" data-rt-preset="words-reveal">Palavras</button>
          <button type="button" class="rt-preset-btn ${curMode === 'spans-reveal' ? 'active' : ''}" data-rt-preset="spans-reveal">Trechos</button>
        </div>
      </div>

      <div class="rt-preset-group">
        <div class="field-label">Ritmo & Destaque</div>
        <div class="rt-preset-grid rt-preset-grid-2">
          <button type="button" class="rt-preset-btn ${curMode === 'char-wave' ? 'active' : ''}" data-rt-preset="char-wave">Onda Contínua</button>
          <button type="button" class="rt-preset-btn ${curMode === 'karaoke-fill' ? 'active' : ''}" data-rt-preset="karaoke-fill">Karaoke Cor</button>
        </div>
      </div>

      <div class="rt-preset-group">
        <div class="field-label">Saída & Transformação</div>
        <div class="rt-preset-grid">
          <button type="button" class="rt-preset-btn" data-rt-preset="fade-out">Desaparecer</button>
          <button type="button" class="rt-preset-btn" data-rt-preset="expand-space">Expandir Espaço</button>
          <button type="button" class="rt-preset-btn" data-rt-preset="contract-space">Contrair</button>
          <button type="button" class="rt-preset-btn" data-rt-preset="color-shift">Mudar Cor</button>
          <button type="button" class="rt-preset-btn" data-rt-preset="stroke-anim">Contorno Vivo</button>
          <button type="button" class="rt-preset-btn" data-rt-preset="fill-prog">Fill Gradiente</button>
          <button type="button" class="rt-preset-btn" data-rt-preset="deform-svg">Deformar SVG</button>
        </div>
      </div>

      <div class="prop-group-body" style="padding:4px 0 0;" id="rt-anim-props"></div>
    `;

    animSec.querySelector('#rt-clear-anim-btn')?.addEventListener('click', () => {
      this._clearTypographicAnimation(layer);
    });

    animSec.querySelectorAll('[data-anchor]').forEach((b) => {
      b.addEventListener('click', () => {
        this.textAnimOptions.anchor = b.getAttribute('data-anchor');
        this._renderTextPanel();
      });
    });
    animSec.querySelectorAll('[data-dur]').forEach((b) => {
      b.addEventListener('click', () => {
        const raw = b.getAttribute('data-dur');
        this.textAnimOptions.durationSec = raw === 'full' ? 'full' : Number(raw);
        this._renderTextPanel();
      });
    });
    animSec.querySelectorAll('[data-cascade]').forEach((b) => {
      b.addEventListener('click', () => {
        this.textAnimOptions.cascadeFrames = Number(b.getAttribute('data-cascade')) || 0;
        this._renderTextPanel();
      });
    });

    animSec.querySelectorAll('[data-rt-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._applyTypographicPreset(layer, btn.getAttribute('data-rt-preset'));
      });
    });

    const animMount = animSec.querySelector('#rt-anim-props');
    for (const pid of ['textRevealMode', 'textRevealProgress']) {
      const def = this.pm.propertyRegistry.get(pid);
      if (def) {
        animMount.appendChild(this._buildPropertyControl(layer, def, evalObj[pid], frame));
      }
    }

    const buildSegmentedAnimRow = (propId, label, items, currentValue) => {
      const row = document.createElement('div');
      const kfExact = this.pm.keyframeEngine.getAdjacentKeyframes(layer.id, propId, frame).exact;
      const isAnim = this.pm.keyframeEngine.getKeyframesForProperty(layer.id, propId).length > 0;
      row.className = `prop-row ${isAnim ? 'is-animated' : ''}`;
      row.innerHTML = `
        <div class="prop-row-head">
          <span class="prop-label">${label}</span>
          <div class="prop-kf-controls">
            <button type="button" class="kf-toggle-btn ${kfExact ? 'has-kf' : isAnim ? 'is-animated-elsewhere' : ''}" title="Keyframe ${label}">◆</button>
          </div>
        </div>
        <div class="rt-seg-group">
          ${items.map((it) => `<button type="button" class="rt-seg-btn ${String(currentValue) === String(it.value) ? 'active' : ''}" data-seg-val="${this._esc(String(it.value))}">${this._esc(it.label)}</button>`).join('')}
        </div>
      `;
      row.querySelector('.kf-toggle-btn').addEventListener('click', () => {
        this._toggleSelectionKeyframe(propId, currentValue, frame, 'discrete', [0.42, 0, 0.58, 1], layer);
      });
      row.querySelectorAll('[data-seg-val]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.pm.pushHistory();
          this._applySelectionPropertyEdit(propId, btn.getAttribute('data-seg-val'), frame, true, layer);
        });
      });
      return row;
    };

    animMount.appendChild(
      buildSegmentedAnimRow('textAnimUnit', 'Unidade', [
        { value: 'auto', label: 'Auto' },
        { value: 'char', label: 'Chars' },
        { value: 'word', label: 'Palavras' },
        { value: 'span', label: 'Trechos' },
      ], curUnit)
    );

    animMount.appendChild(
      buildSegmentedAnimRow('textAnimDirection', 'Direção', [
        { value: 'up', label: '↑' },
        { value: 'down', label: '↓' },
        { value: 'left', label: '←' },
        { value: 'right', label: '→' },
        { value: 'alternate', label: '⇅' },
      ], curDir)
    );

    animMount.appendChild(
      buildSegmentedAnimRow('textAnimEasing', 'Curva da Unidade', [
        { value: 'ease-out', label: 'Suave' },
        { value: 'linear', label: 'Linear' },
        { value: 'back-out', label: 'Elástica' },
        { value: 'bounce', label: 'Bounce' },
      ], curEasing)
    );

    animMount.appendChild(
      buildSegmentedAnimRow('textAnimReverse', 'Ordem de Execução', [
        { value: 'false', label: 'Direta (Início → Fim)' },
        { value: 'true', label: 'Reversa (Fim → Início)' },
      ], isRev ? 'true' : 'false')
    );

    if (curMode === 'typing') {
      animMount.appendChild(
        buildSegmentedAnimRow('textCursor', 'Cursor de Digitação', [
          { value: 'bar', label: '| Barra' },
          { value: 'block', label: '▌ Bloco' },
          { value: 'underscore', label: '_ Linha' },
          { value: 'none', label: 'Sem' },
        ], curCursor)
      );
    }
    if (curMode === 'char-wave') {
      const freqDef = this.pm.propertyRegistry.get('textWaveFreq');
      if (freqDef) animMount.appendChild(this._buildPropertyControl(layer, freqDef, evalObj.textWaveFreq, frame));
    }
    if (curMode === 'karaoke-fill') {
      const hiDef = this.pm.propertyRegistry.get('textHighlightColor');
      if (hiDef) animMount.appendChild(this._buildPropertyControl(layer, hiDef, evalObj.textHighlightColor, frame));
    }

    for (const pid of ['textCharStagger', 'textCharScatter', 'textCharRotateAmp']) {
      const def = this.pm.propertyRegistry.get(pid);
      if (def) animMount.appendChild(this._buildPropertyControl(layer, def, evalObj[pid], frame));
    }

    return animSec;
  }

  _buildFontFamilyControl(layer, propId, currentVal, extraFonts, frame) {
    const kfEngine = this.pm.keyframeEngine;
    const { exact, prev, next } = kfEngine.getAdjacentKeyframes(layer.id, propId, frame);
    const isAnimated = kfEngine.getKeyframesForProperty(layer.id, propId).length > 0;

    const row = document.createElement('div');
    row.className = `prop-row ${isAnimated ? 'is-animated' : ''}`;
    row.innerHTML = `
      <div class="prop-row-head">
        <span class="prop-label">Família Tipográfica</span>
        <div class="prop-kf-controls"></div>
      </div>
      <div class="prop-inputs-line" style="flex-direction:column; align-items:stretch; gap:6px;">
        <select class="mvs-select" id="rt-font-sel"></select>
        <input type="text" class="mvs-input" id="rt-font-custom" placeholder="Ou digite o nome exato da fonte" />
      </div>
    `;

    const kfCtrls = row.querySelector('.prop-kf-controls');
    if (isAnimated) {
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = 'kf-nav-btn';
      pBtn.textContent = '‹';
      pBtn.disabled = !prev;
      pBtn.addEventListener('click', () => prev && this.preview.scrubTo(prev.frame));
      const nBtn = document.createElement('button');
      nBtn.type = 'button';
      nBtn.className = 'kf-nav-btn';
      nBtn.textContent = '›';
      nBtn.disabled = !next;
      nBtn.addEventListener('click', () => next && this.preview.scrubTo(next.frame));
      kfCtrls.append(pBtn, nBtn);
    }

    const kfBtn = document.createElement('button');
    kfBtn.type = 'button';
    kfBtn.className = `kf-toggle-btn ${exact ? 'has-kf' : isAnimated ? 'is-animated-elsewhere' : ''}`;
    kfBtn.textContent = '◆';
    kfBtn.addEventListener('click', () => {
      this._toggleSelectionKeyframe(propId, currentVal, frame, 'discrete', [0.42, 0, 0.58, 1], layer);
    });
    kfCtrls.appendChild(kfBtn);

    const sel = row.querySelector('#rt-font-sel');
    const customInp = row.querySelector('#rt-font-custom');
    const options = fontCompatibilityManager.getAllFontOptions([currentVal, ...extraFonts]);
    for (const opt of options) {
      const o = document.createElement('option');
      o.value = opt;
      o.textContent = opt;
      if (String(currentVal || '').trim() === opt) o.selected = true;
      sel.appendChild(o);
    }
    customInp.value = String(currentVal || '');

    sel.addEventListener('change', () => {
      this.pm.pushHistory();
      this._applySelectionPropertyEdit(propId, sel.value, frame, true, layer);
    });
    customInp.addEventListener('change', () => {
      const val = customInp.value.trim();
      if (!val) return;
      this.pm.pushHistory();
      this._applySelectionPropertyEdit(propId, val, frame, true, layer);
    });
    return row;
  }

  _clearTypographicAnimation(layer) {
    const selected = this.pm.layerManager.getSelectedLayers();
    const targets = (selected.length > 0 ? selected : [layer]).filter((l) => l && !l.locked && l.type === 'text');
    if (!targets.length) return;
    const kf = this.pm.keyframeEngine;
    this.pm.pushHistory();

    for (const target of targets) {
      for (const pid of TEXT_ANIM_PROP_IDS) {
        const list = kf.getKeyframesForProperty(target.id, pid);
        for (const k of [...list]) {
          kf.deleteKeyframe(k.id);
        }
      }
      target.props.textRevealMode = 'none';
      target.props.textRevealProgress = 100;
      target.props.textCharScatter = 0;
      target.props.textCharRotateAmp = 0;
      target.props.textAnimReverse = 'false';
      target.props.textAnimUnit = 'auto';
      target.props.textAnimDirection = 'up';
      target.props.textAnimEasing = 'ease-out';
    }

    this.pm.emitChange('rt-clear-anim');
    this.showToast(`Animação de texto limpa em ${targets.length} objeto(s)`);
  }

  _applyTypographicPreset(layer, presetId, customTiming = null) {
    const projStart = this.pm.config.startFrame;
    const projEnd = this.pm.config.endFrame;
    const fps = this.pm.config.fps || 60;
    const curF = Math.round(this.pm.currentFrame);
    const kf = this.pm.keyframeEngine;
    const timing = { ...this.textAnimOptions, ...(customTiming || {}) };

    const selected = this.pm.layerManager.getSelectedLayers();
    const targets = (selected.length > 0 ? selected : [layer]).filter((l) => l && !l.locked && l.type === 'text');
    if (!targets.length) return;

    const rawDur = timing.durationSec === 'full'
      ? Math.max(2, projEnd - projStart)
      : Math.max(2, Math.round((Number(timing.durationSec) || 1.5) * fps));

    this.pm.pushHistory();

    targets.forEach((target, idx) => {
      target.trackCollapsed = false;
      const cascade = targets.length > 1 ? (Number(timing.cascadeFrames) || 0) : 0;
      let startF = projStart;
      let endF = projEnd;

      if (timing.anchor === 'start') {
        startF = Math.min(projEnd - 2, projStart + idx * cascade);
        endF = Math.min(projEnd, startF + rawDur);
      } else if (timing.anchor === 'end') {
        endF = Math.max(projStart + 2, projEnd - (targets.length - 1 - idx) * cascade);
        startF = Math.max(projStart, endF - rawDur);
      } else {
        const baseStart = Math.max(projStart, Math.min(projEnd - 2, curF));
        startF = Math.min(projEnd - 2, baseStart + idx * cascade);
        endF = Math.min(projEnd, startF + rawDur);
      }
      if (endF <= startF) endF = Math.min(projEnd, startF + 2);
      const midF = Math.round((startF + endF) / 2);

      if (['typing', 'chars-fade', 'chars-slide', 'pop-bounce', 'blur-tracking', 'glitch-decode', 'words-reveal', 'spans-reveal', 'karaoke-fill'].includes(presetId)) {
        target.props.textRevealMode = presetId;
        kf.setKeyframe({ objectId: target.id, propertyId: 'textRevealMode', frame: startF, fps, value: presetId, interpolation: 'discrete' });
        const linearProg = presetId === 'typing' || presetId === 'glitch-decode' || presetId === 'karaoke-fill';
        kf.setKeyframe({ objectId: target.id, propertyId: 'textRevealProgress', frame: startF, fps, value: 0, interpolation: linearProg ? 'linear' : 'ease-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'textRevealProgress', frame: endF, fps, value: 100, interpolation: 'ease-in-out' });

        if (presetId === 'typing') {
          target.props.textCursor = target.props.textCursor || 'bar';
        } else if (presetId === 'chars-slide') {
          target.props.textCharScatter = 32;
          target.props.textAnimEasing = target.props.textAnimEasing || 'ease-out';
        } else if (presetId === 'pop-bounce') {
          target.props.textAnimEasing = 'back-out';
          target.props.textCharStagger = 72;
        } else if (presetId === 'blur-tracking') {
          target.props.textCharScatter = 24;
          target.props.textAnimEasing = 'ease-out';
        } else if (presetId === 'glitch-decode') {
          target.props.textCharStagger = 68;
          target.props.textCharScatter = 12;
        } else if (presetId === 'karaoke-fill') {
          target.props.textAnimUnit = 'word';
          target.props.textHighlightColor = target.props.textHighlightColor || '#f59e0b';
        }
      } else if (presetId === 'char-wave') {
        target.props.textRevealMode = 'char-wave';
        target.props.textWaveFreq = target.props.textWaveFreq || 1.2;
        kf.setKeyframe({ objectId: target.id, propertyId: 'textRevealMode', frame: startF, fps, value: 'char-wave', interpolation: 'discrete' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'textCharScatter', frame: startF, fps, value: 0, interpolation: 'ease-in-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'textCharScatter', frame: midF, fps, value: 24, interpolation: 'ease-in-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'textCharScatter', frame: endF, fps, value: 0, interpolation: 'ease-in-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'textRevealProgress', frame: startF, fps, value: 0, interpolation: 'linear' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'textRevealProgress', frame: endF, fps, value: 100, interpolation: 'linear' });
      } else if (presetId === 'fade-out') {
        kf.setKeyframe({ objectId: target.id, propertyId: 'opacity', frame: startF, fps, value: 1, interpolation: 'ease-in' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'opacity', frame: endF, fps, value: 0, interpolation: 'ease-in-out' });
      } else if (presetId === 'expand-space') {
        kf.setKeyframe({ objectId: target.id, propertyId: 'letterSpacing', frame: startF, fps, value: 0, interpolation: 'ease-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'letterSpacing', frame: endF, fps, value: 28, interpolation: 'ease-in-out' });
      } else if (presetId === 'contract-space') {
        kf.setKeyframe({ objectId: target.id, propertyId: 'letterSpacing', frame: startF, fps, value: 32, interpolation: 'ease-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'letterSpacing', frame: endF, fps, value: 0, interpolation: 'ease-in-out' });
      } else if (presetId === 'color-shift') {
        const runs = ensureRichRuns(target);
        const targetRun = targets.length === 1 && this.textEditScope === 'run' ? runs[this.selectedRunIdx] : null;
        const pid = targetRun ? makeSpanPropId(targetRun.id, 'fill') : 'fill';
        const c0 = (targetRun?.fill || target.props.fill || '#f8fafc');
        kf.setKeyframe({ objectId: target.id, propertyId: pid, frame: startF, fps, value: c0, interpolation: 'linear' });
        kf.setKeyframe({ objectId: target.id, propertyId: pid, frame: midF, fps, value: '#38bdf8', interpolation: 'linear' });
        kf.setKeyframe({ objectId: target.id, propertyId: pid, frame: endF, fps, value: '#f59e0b', interpolation: 'linear' });
      } else if (presetId === 'deform-svg') {
        kf.setKeyframe({ objectId: target.id, propertyId: 'skewX', frame: startF, fps, value: -16, interpolation: 'ease-in-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'skewX', frame: midF, fps, value: 12, interpolation: 'ease-in-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'skewX', frame: endF, fps, value: 0, interpolation: 'ease-in-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'scaleY', frame: startF, fps, value: 0.8, interpolation: 'ease-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'scaleY', frame: endF, fps, value: 1, interpolation: 'ease-in-out' });
      } else if (presetId === 'stroke-anim') {
        if (!target.props.stroke || target.props.stroke === 'none') target.props.stroke = '#38bdf8';
        kf.setKeyframe({ objectId: target.id, propertyId: 'strokeWidth', frame: startF, fps, value: 0, interpolation: 'ease-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'strokeWidth', frame: midF, fps, value: 6, interpolation: 'ease-in-out' });
        kf.setKeyframe({ objectId: target.id, propertyId: 'strokeWidth', frame: endF, fps, value: 2, interpolation: 'ease-in-out' });
      } else if (presetId === 'fill-prog') {
        target.props.fillMode = 'gradient';
        kf.setKeyframe({
          objectId: target.id,
          propertyId: 'gradientStops',
          frame: startF,
          fps,
          value: [
            { offset: 0, color: '#38bdf8', opacity: 1 },
            { offset: 1, color: '#38bdf8', opacity: 0.1 },
          ],
          interpolation: 'ease-in-out',
        });
        kf.setKeyframe({
          objectId: target.id,
          propertyId: 'gradientStops',
          frame: endF,
          fps,
          value: [
            { offset: 99, color: '#38bdf8', opacity: 1 },
            { offset: 100, color: '#f59e0b', opacity: 1 },
          ],
          interpolation: 'ease-in-out',
        });
      }
    });

    this.pm.emitChange('rt-preset');
    const modeLabel = TEXT_REVEAL_MODES.find((m) => m.id === presetId)?.label || presetId;
    this.showToast(`"${modeLabel}" aplicado em ${targets.length} texto(s)`);
  }

  openConvertTextToPathModal(layer) {
    if (!layer || layer.type !== 'text') return;
    this._openModal('Converter Texto em Caminhos SVG', (body) => {
      body.innerHTML = `
        <div class="mvs-notice">
          Extrai contornos vetoriais puros (&lt;path&gt;) preservando fonte, escala, espaçamento, rotação por caractere, preenchimentos, gradientes, contornos e formatação de cada trecho (&lt;tspan&gt;).
        </div>
        <label class="field-stack">
          <span class="field-label">Como tratar o texto original:</span>
          <select class="mvs-select" id="ctp-keep-mode">
            <option value="hide-original" selected>Manter texto em camada oculta (Recomendado)</option>
            <option value="duplicate-first">Duplicar camada original antes de converter</option>
          </select>
        </label>
        <button type="button" class="mvs-btn mvs-btn-primary" id="ctp-run-btn">Converter Agora</button>
      `;

      body.querySelector('#ctp-run-btn').addEventListener('click', () => {
        const keepMode = body.querySelector('#ctp-keep-mode').value;
        try {
          const prevReveal = layer.props.textRevealMode;
          const prevProg = layer.props.textRevealProgress;
          if (prevReveal && prevReveal !== 'none') {
            layer.props.textRevealMode = 'none';
            layer.props.textRevealProgress = 100;
          }
          this.renderer.renderFrame(this.pm.currentFrame, false);
          const svgTextEl = this.renderer._nodeCache.get(layer.id);

          if (prevReveal && prevReveal !== 'none') {
            layer.props.textRevealMode = prevReveal;
            layer.props.textRevealProgress = prevProg;
          }

          this.pm.pushHistory();
          const vecGroup = this.textToPathConverter.convertLayerToVectorGroup(
            layer,
            svgTextEl,
            this.pm.keyframeEngine,
            this.pm.layerManager,
            this.pm.currentFrame,
            { keepMode }
          );
          this._closeModal();
          this.pm.emitChange('text-to-path');
          this.showToast(`Convertido em ${vecGroup.children.length} caminho(s) vetorial(is)`);
        } catch (err) {
          this.showToast(err?.message || 'Falha ao converter texto em caminhos');
        }
      });
    });
  }

  // ==================== COLOR, SYMMETRIC WHEEL & GRADIENT STUDIO ====================
  _parseColorToRgb(colorStr) {
    return parseColorToRgb(colorStr);
  }

  _rgbToHex(r, g, b) {
    return rgbToHex(r, g, b);
  }

  _buildColorPreviewCss(p, target) {
    if (target === 'stroke') {
      return !p.stroke || p.stroke === 'none'
        ? 'repeating-conic-gradient(var(--checker-a) 0% 25%, var(--checker-b) 0% 50%) 50% / 14px 14px'
        : p.stroke;
    }
    if (p.fillMode === 'none') {
      return 'repeating-conic-gradient(var(--checker-a) 0% 25%, var(--checker-b) 0% 50%) 50% / 14px 14px';
    }
    if (p.fillMode === 'gradient') {
      const stops = Array.isArray(p.gradientStops) && p.gradientStops.length >= 2
        ? p.gradientStops
        : [{ offset: 0, color: '#38bdf8', opacity: 1 }, { offset: 100, color: '#f59e0b', opacity: 1 }];
      const stopsStr = stops.map((s) => `${s.color} ${Math.round(s.offset)}%`).join(', ');
      if (p.gradientType === 'radial') return `radial-gradient(circle at ${p.gradientCx ?? 50}% ${p.gradientCy ?? 50}%, ${stopsStr})`;
      if (p.gradientType === 'conic') return `conic-gradient(from ${p.gradientAngle ?? 0}deg at ${p.gradientCx ?? 50}% ${p.gradientCy ?? 50}%, ${stopsStr})`;
      return `linear-gradient(${p.gradientAngle ?? 45}deg, ${stopsStr})`;
    }
    return p.fill || '#38bdf8';
  }

  _renderAnimPanel() {
    const container = this.panels.anim;
    if (!container) return;
    const selectedLayers = this.pm.layerManager.getSelectedLayers();
    const layer = this.pm.layerManager.getPrimarySelected() || selectedLayers[0];
    if (!layer) {
      container.innerHTML = `<div class="panel-section"><p class="field-label">Selecione uma ou mais formas geométricas (retângulo, círculo, elipse, polígono, caminho ou grupo) para aplicar presets de animação.</p></div>`;
      return;
    }

    const targets = selectedLayers.length > 0 ? selectedLayers : [layer];
    const isMulti = targets.length > 1;
    const allText = targets.every((l) => l.type === 'text');
    const allGroups = targets.every((l) => l.type === 'group');
    const allLocked = targets.every((l) => l.locked);
    const hasAnim = targets.some((l) => !l.locked && this.pm.hasObjectAnimation(l));
    const opts = this.shapeAnimOptions;
    const activePresetId = !isMulti ? (layer.props?._lastShapePreset || '') : '';
    const typeMeta = LAYER_TYPE_META[layer.type] || { singular: layer.type, plural: layer.type };

    container.innerHTML = `
      <div class="panel-section">
        <div class="panel-section-header">
          <span class="panel-section-title">${isMulti ? `Presets para ${targets.length} objetos` : `Presets · ${this._esc(layer.name)} (${this._esc(typeMeta.singular)})`}</span>
          <div style="display:flex; gap:6px; align-items:center;">
            ${!allGroups ? `<button type="button" class="mvs-chip-btn" id="sp-jump-stroke-presets" title="Abrir presets específicos de contorno e traçado">Contorno</button>` : ''}
            <button type="button" class="mvs-chip-btn mvs-btn-danger" id="sp-clear-anim" ${hasAnim ? '' : 'disabled'}>Limpar</button>
          </div>
        </div>
        ${allLocked ? `<p class="field-label" style="margin:0 0 8px;">Os objetos selecionados estão bloqueados para edição.</p>` : ''}
        ${allText ? `
          <div class="rt-actions-row" style="margin-bottom:8px;">
            <span class="field-label">Para animações por letra/palavra:</span>
            <button type="button" class="mvs-chip-btn mvs-btn-primary-soft" id="sp-open-text-anim">Animação Tipográfica</button>
          </div>
        ` : ''}

        <div class="rt-timing-box" style="margin-bottom:10px;">
          <div class="rt-timing-row">
            <span class="field-label">Início</span>
            <div class="rt-seg-group">
              <button type="button" class="rt-seg-btn ${opts.anchor === 'playhead' ? 'active' : ''}" data-sp-anchor="playhead">Playhead</button>
              <button type="button" class="rt-seg-btn ${opts.anchor === 'start' ? 'active' : ''}" data-sp-anchor="start">Início</button>
              <button type="button" class="rt-seg-btn ${opts.anchor === 'end' ? 'active' : ''}" data-sp-anchor="end">Fim (Out)</button>
            </div>
          </div>
          <div class="rt-timing-row">
            <span class="field-label">Duração</span>
            <div class="rt-seg-group">
              <button type="button" class="rt-seg-btn ${opts.durationSec === 0.5 ? 'active' : ''}" data-sp-dur="0.5">0.5s</button>
              <button type="button" class="rt-seg-btn ${opts.durationSec === 1 ? 'active' : ''}" data-sp-dur="1">1.0s</button>
              <button type="button" class="rt-seg-btn ${opts.durationSec === 1.5 ? 'active' : ''}" data-sp-dur="1.5">1.5s</button>
              <button type="button" class="rt-seg-btn ${opts.durationSec === 2 ? 'active' : ''}" data-sp-dur="2">2.0s</button>
              <button type="button" class="rt-seg-btn ${opts.durationSec === 'full' ? 'active' : ''}" data-sp-dur="full">Tudo</button>
            </div>
          </div>
          <div class="rt-timing-row">
            <span class="field-label">Intensidade</span>
            <div class="rt-seg-group">
              <button type="button" class="rt-seg-btn ${opts.intensity === 0.65 ? 'active' : ''}" data-sp-intensity="0.65">Sutil</button>
              <button type="button" class="rt-seg-btn ${opts.intensity === 1 ? 'active' : ''}" data-sp-intensity="1">Normal</button>
              <button type="button" class="rt-seg-btn ${opts.intensity === 1.5 ? 'active' : ''}" data-sp-intensity="1.5">Intenso</button>
            </div>
          </div>
          <div class="rt-timing-row">
            <span class="field-label">Aplicação</span>
            <div class="rt-seg-group">
              <button type="button" class="rt-seg-btn ${opts.replaceExisting ? 'active' : ''}" data-sp-replace="true">Substituir</button>
              <button type="button" class="rt-seg-btn ${!opts.replaceExisting ? 'active' : ''}" data-sp-replace="false">Combinar</button>
            </div>
          </div>
          ${isMulti ? `
            <div class="rt-timing-row">
              <span class="field-label">Cascata (${targets.length})</span>
              <div class="rt-seg-group">
                <button type="button" class="rt-seg-btn ${opts.cascadeFrames === 0 ? 'active' : ''}" data-sp-cascade="0">Simultâneo</button>
                <button type="button" class="rt-seg-btn ${opts.cascadeFrames === 4 ? 'active' : ''}" data-sp-cascade="4">+4f</button>
                <button type="button" class="rt-seg-btn ${opts.cascadeFrames === 8 ? 'active' : ''}" data-sp-cascade="8">+8f</button>
                <button type="button" class="rt-seg-btn ${opts.cascadeFrames === 15 ? 'active' : ''}" data-sp-cascade="15">+15f</button>
              </div>
            </div>
          ` : ''}
        </div>
      </div>

      ${SHAPE_PRESET_CATEGORIES.map((cat) => {
        const items = SHAPE_PRESETS.filter((p) => p.category === cat.id);
        return `
          <div class="panel-section">
            <div class="panel-section-header">
              <span class="panel-section-title">${this._esc(cat.label)}</span>
            </div>
            <div class="sp-preset-grid">
              ${items.map((preset) => {
                const disabled = allLocked || (preset.requiresPaintable && allGroups);
                const isActive = activePresetId === preset.id;
                return `
                  <button type="button" class="sp-preset-card ${isActive ? 'active' : ''}" data-shape-preset="${this._esc(preset.id)}" ${disabled ? 'disabled' : ''}>
                    <span class="sp-preset-icon">${getShapePresetIconSvg(preset.icon)}</span>
                    <span class="sp-preset-meta">
                      <span class="sp-preset-title">${this._esc(preset.label)}</span>
                      <span class="sp-preset-hint">${this._esc(preset.hint)}</span>
                    </span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        `;
      }).join('')}
    `;

    container.querySelector('#sp-clear-anim')?.addEventListener('click', () => {
      this._handleClearSelectedAnimations();
    });
    container.querySelector('#sp-jump-stroke-presets')?.addEventListener('click', () => {
      this._selectDockTab('stroke');
    });
    container.querySelector('#sp-open-text-anim')?.addEventListener('click', () => {
      this.textPanelTab = 'animation';
      this._selectDockTab('text');
    });

    container.querySelectorAll('[data-sp-anchor]').forEach((b) => {
      b.addEventListener('click', () => {
        this.shapeAnimOptions.anchor = b.getAttribute('data-sp-anchor');
        this._renderAnimPanel();
      });
    });
    container.querySelectorAll('[data-sp-dur]').forEach((b) => {
      b.addEventListener('click', () => {
        const raw = b.getAttribute('data-sp-dur');
        this.shapeAnimOptions.durationSec = raw === 'full' ? 'full' : Number(raw);
        this._renderAnimPanel();
      });
    });
    container.querySelectorAll('[data-sp-intensity]').forEach((b) => {
      b.addEventListener('click', () => {
        this.shapeAnimOptions.intensity = Number(b.getAttribute('data-sp-intensity')) || 1;
        this._renderAnimPanel();
      });
    });
    container.querySelectorAll('[data-sp-replace]').forEach((b) => {
      b.addEventListener('click', () => {
        this.shapeAnimOptions.replaceExisting = b.getAttribute('data-sp-replace') === 'true';
        this._renderAnimPanel();
      });
    });
    container.querySelectorAll('[data-sp-cascade]').forEach((b) => {
      b.addEventListener('click', () => {
        this.shapeAnimOptions.cascadeFrames = Number(b.getAttribute('data-sp-cascade')) || 0;
        this._renderAnimPanel();
      });
    });

    container.querySelectorAll('[data-shape-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const presetId = btn.getAttribute('data-shape-preset');
        const res = applyShapePreset(this.pm, targets, presetId, this.shapeAnimOptions);
        if (res.appliedCount > 0) {
          const skipMsg = res.skippedCount > 0 ? ` (${res.skippedCount} ignorado(s))` : '';
          this.showToast(`"${res.preset.label}" aplicado em ${res.appliedCount} objeto(s)${skipMsg}`);
        } else {
          this.showToast('Nenhum objeto elegível para este preset');
        }
      });
    });
  }

  _renderColorPanel() {
    const container = this.panels.color;
    if (!container) return;
    const selectedLayers = this.pm.layerManager.getSelectedLayers();
    const layer = this.pm.layerManager.getPrimarySelected() || selectedLayers[0];
    const hasGroup = selectedLayers.some((l) => l.type === 'group');
    if (!layer || hasGroup) {
      const paintableIds = selectedLayers.filter((l) => l.type !== 'group').map((l) => l.id);
      container.innerHTML = `
        <div class="panel-section">
          <p class="field-label" style="margin:0 0 8px;">${
            hasGroup
              ? 'Grupos não possuem preenchimento ou contorno direto em comum. Selecione apenas formas geométricas ou textos.'
              : 'Selecione um objeto vetorial ou texto para editar cores, círculo cromático, RGB/HEX e gradientes.'
          }</p>
          ${paintableIds.length > 0 ? `<button type="button" class="mvs-btn mvs-btn-primary" id="col-filter-paintable">Selecionar só formas e textos (${paintableIds.length})</button>` : ''}
        </div>
      `;
      container.querySelector('#col-filter-paintable')?.addEventListener('click', () => {
        this.pm.layerManager.selectMultiple(paintableIds);
        this.pm.emitChange('selection');
      });
      return;
    }

    const isMulti = selectedLayers.length > 1;
    const frame = Math.round(this.pm.currentFrame);
    const p = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);
    const isStroke = this.colorEditTarget === 'stroke';
    const propId = isStroke ? 'stroke' : 'fill';
    const opPropId = isStroke ? 'strokeOpacity' : 'fillOpacity';
    const activeColor = isStroke ? (p.stroke && p.stroke !== 'none' ? p.stroke : '#f8fafc') : (p.fill && p.fill !== 'none' ? p.fill : '#38bdf8');
    const rgb = this._parseColorToRgb(activeColor);
    const initialHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    if (initialHsv.s < 2 && this._wheelHueCache !== null) {
      initialHsv.h = this._wheelHueCache;
    } else if (initialHsv.s >= 2) {
      this._wheelHueCache = initialHsv.h;
    }

    const frag = document.createDocumentFragment();

    // Target Switch, Eyedropper Trigger & Mode Selector
    const topSec = document.createElement('div');
    topSec.className = 'panel-section';
    const curModeKey = p.fillMode === 'gradient' ? (p.gradientType || 'linear') : (p.fillMode || 'solid');
    topSec.innerHTML = `
      <div class="panel-section-header">
        <span class="panel-section-title">Cores e Gradientes (${isMulti ? `${selectedLayers.length} objetos` : this._esc(layer.name)})</span>
        <div style="display:flex; align-items:center; gap:6px;">
          <button type="button" class="mvs-chip-btn mvs-btn-primary-soft" id="btn-col-eyedropper" title="Capturar cor diretamente do canvas">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>
            Conta-Gotas
          </button>
          <span class="field-label tabular-nums">F${frame}</span>
        </div>
      </div>
      <div class="rt-scope-bar" style="margin-bottom:10px;">
        <button type="button" class="rt-scope-btn ${!isStroke ? 'active' : ''}" data-color-target="fill">Preenchimento</button>
        <button type="button" class="rt-scope-btn ${isStroke ? 'active' : ''}" data-color-target="stroke">Contorno</button>
      </div>
      <div class="color-preview-bar" id="col-preview-bar" style="background:${this._esc(this._buildColorPreviewCss(p, this.colorEditTarget))};"></div>
      ${
        !isStroke
          ? `<div class="bez-presets" style="margin-top:8px;">
              <button type="button" class="mvs-chip-btn ${curModeKey === 'solid' ? 'active' : ''}" data-fill-preset="solid">Sólida</button>
              <button type="button" class="mvs-chip-btn ${curModeKey === 'linear' ? 'active' : ''}" data-fill-preset="linear">Linear</button>
              <button type="button" class="mvs-chip-btn ${curModeKey === 'radial' ? 'active' : ''}" data-fill-preset="radial">Radial</button>
              <button type="button" class="mvs-chip-btn ${curModeKey === 'conic' ? 'active' : ''}" data-fill-preset="conic">Cônico</button>
              <button type="button" class="mvs-chip-btn ${curModeKey === 'none' ? 'active' : ''}" data-fill-preset="none">Nenhuma</button>
            </div>`
          : `<div class="bez-presets" style="margin-top:8px;">
              <button type="button" class="mvs-chip-btn ${p.stroke !== 'none' && (p.strokeWidth || 0) > 0 ? 'active' : ''}" data-stroke-enable="on">Contorno Ativo</button>
              <button type="button" class="mvs-chip-btn ${p.stroke === 'none' || (p.strokeWidth || 0) === 0 ? 'active' : ''}" data-stroke-enable="off">Sem Contorno</button>
            </div>`
      }
    `;

    topSec.querySelector('#btn-col-eyedropper')?.addEventListener('click', () => {
      this._activateEyedropperFromPanel(this.colorEditTarget);
    });

    topSec.querySelectorAll('[data-color-target]').forEach((b) => {
      b.addEventListener('click', () => {
        this.colorEditTarget = b.getAttribute('data-color-target');
        this._renderColorPanel();
      });
    });

    topSec.querySelectorAll('[data-fill-preset]').forEach((b) => {
      b.addEventListener('click', () => {
        const mode = b.getAttribute('data-fill-preset');
        this.pm.pushHistory();
        if (mode === 'solid' || mode === 'none') {
          this._applySelectionPropertyEdit('fillMode', mode, frame, true, layer);
        } else {
          this._applySelectionPropertyEdit('fillMode', 'gradient', frame, false, layer);
          this._applySelectionPropertyEdit('gradientType', mode, frame, true, layer);
        }
      });
    });

    topSec.querySelectorAll('[data-stroke-enable]').forEach((b) => {
      b.addEventListener('click', () => {
        const on = b.getAttribute('data-stroke-enable') === 'on';
        this.pm.pushHistory();
        if (on) {
          for (const target of this._getEditableTargetsForProp('strokeWidth', layer)) {
            const ev = this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame);
            if (!ev.stroke || ev.stroke === 'none') this._applyPropertyEdit(target, 'stroke', '#f8fafc', frame, false);
            if ((ev.strokeWidth || 0) <= 0) this._applyPropertyEdit(target, 'strokeWidth', 6, frame, false);
          }
          this.pm.emitChange('color');
        } else {
          this._applySelectionPropertyEdit('strokeWidth', 0, frame, true, layer);
        }
      });
    });
    frag.appendChild(topSec);

    // Symmetric Complementary Color Wheel + Synchronized HEX & RGB Inputs
    if (isStroke || p.fillMode !== 'gradient') {
      const solidSec = document.createElement('div');
      solidSec.className = 'panel-section';
      const kfEngine = this.pm.keyframeEngine;
      const { exact, prev, next } = kfEngine.getAdjacentKeyframes(layer.id, propId, frame);
      const isAnim = kfEngine.getKeyframesForProperty(layer.id, propId).length > 0;
      const oppInit = getComplementaryColor(initialHsv.h, initialHsv.s, initialHsv.v);
      const wheelSize = 212;
      const wheelCenter = wheelSize / 2;
      const wheelRadius = wheelCenter - 10;
      const handlesInit = computeSymmetricHandlePositions(initialHsv.h, initialHsv.s, wheelCenter, wheelRadius);

      solidSec.innerHTML = `
        <div class="prop-row color-wheel-card" style="margin-bottom:8px;">
          <div class="prop-row-head">
            <span class="prop-label">Círculo Cromático &amp; Oposta</span>
            <button type="button" class="mvs-chip-btn ${this.wheelSymmetric ? 'active' : ''}" id="col-sym-toggle" title="Vincular alça oposta simetricamente em 180°">Simetria 180°</button>
          </div>
          <div class="color-wheel-stage" id="col-wheel-stage">
            <canvas class="color-wheel-canvas" id="col-wheel-canvas" width="${wheelSize}" height="${wheelSize}"></canvas>
            <svg class="color-wheel-overlay" id="col-wheel-svg" viewBox="0 0 ${wheelSize} ${wheelSize}">
              <circle cx="${wheelCenter}" cy="${wheelCenter}" r="${wheelRadius}" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1" />
              <line id="col-wheel-axis" x1="${handlesInit.primary.x.toFixed(1)}" y1="${handlesInit.primary.y.toFixed(1)}" x2="${handlesInit.opposite.x.toFixed(1)}" y2="${handlesInit.opposite.y.toFixed(1)}" stroke="rgba(255,255,255,0.65)" stroke-width="1.5" stroke-dasharray="4 3" />
              <circle cx="${wheelCenter}" cy="${wheelCenter}" r="2.5" fill="rgba(255,255,255,0.5)" />
              <g id="col-handle-opp" class="color-wheel-handle">
                <circle id="col-handle-opp-halo" cx="${handlesInit.opposite.x.toFixed(1)}" cy="${handlesInit.opposite.y.toFixed(1)}" r="10" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-dasharray="3 2" />
                <circle id="col-handle-opp-dot" cx="${handlesInit.opposite.x.toFixed(1)}" cy="${handlesInit.opposite.y.toFixed(1)}" r="7" fill="${oppInit.hex}" stroke="#090b10" stroke-width="2" />
              </g>
              <g id="col-handle-pri" class="color-wheel-handle">
                <circle id="col-handle-pri-halo" cx="${handlesInit.primary.x.toFixed(1)}" cy="${handlesInit.primary.y.toFixed(1)}" r="12" fill="none" stroke="#ffffff" stroke-width="2.5" />
                <circle id="col-handle-pri-dot" cx="${handlesInit.primary.x.toFixed(1)}" cy="${handlesInit.primary.y.toFixed(1)}" r="8.5" fill="${rgb.hex}" stroke="#090b10" stroke-width="2" />
              </g>
            </svg>
          </div>
          <div class="color-wheel-val-row">
            <span class="field-label" style="min-width:44px;">Brilho</span>
            <input type="range" min="0" max="100" step="1" class="color-val-slider" id="col-val-slider" value="${Math.round(initialHsv.v)}" />
            <span class="field-label tabular-nums" id="col-val-readout" style="min-width:34px; text-align:right;">${Math.round(initialHsv.v)}%</span>
          </div>
          <div class="color-harmony-pair">
            <div class="color-harmony-card">
              <div class="color-harmony-head">
                <span>Principal</span>
                <span class="tabular-nums" id="col-pri-deg">${Math.round(initialHsv.h)}°</span>
              </div>
              <div class="color-harmony-swatch-row">
                <span class="color-harmony-swatch" id="col-pri-swatch" style="background:${rgb.hex};"></span>
                <span class="color-harmony-hex" id="col-pri-hex">${rgb.hex.toUpperCase()}</span>
              </div>
            </div>
            <button type="button" class="color-harmony-swap" id="btn-col-swap-opp" title="Trocar para a cor oposta simétrica (180°)">⇄</button>
            <div class="color-harmony-card is-opposite">
              <div class="color-harmony-head">
                <span>Oposta 180°</span>
                <span class="tabular-nums" id="col-opp-deg">${Math.round(oppInit.h)}°</span>
              </div>
              <div class="color-harmony-swatch-row">
                <span class="color-harmony-swatch" id="col-opp-swatch" style="background:${oppInit.hex};"></span>
                <span class="color-harmony-hex" id="col-opp-hex">${oppInit.hex.toUpperCase()}</span>
              </div>
              <button type="button" class="mvs-chip-btn" id="btn-col-apply-opp-other" style="margin-top:2px; min-height:26px; font-size:10px; padding:0 6px;">
                ${isStroke ? 'Aplicar no Preench.' : 'Aplicar no Contorno'}
              </button>
            </div>
          </div>
        </div>

        <div class="prop-row ${isAnim ? 'is-animated' : ''}" style="margin-bottom:8px;">
          <div class="prop-row-head">
            <span class="prop-label">${isStroke ? 'Cor do Contorno (HEX &amp; RGB)' : 'Cor Sólida (HEX &amp; RGB)'}</span>
            <div class="prop-kf-controls" id="col-kf-Mount"></div>
          </div>
          <div class="prop-inputs-line">
            <input type="color" class="mvs-color-input" id="col-picker" value="${rgb.hex}" />
            <input type="text" class="mvs-input tabular-nums" style="flex:1;" id="col-hex" value="${this._esc(activeColor)}" placeholder="#38bdf8" spellcheck="false" autocomplete="off" />
          </div>
          <div class="color-rgb-grid">
            <label class="field-stack"><span class="field-label">R (0-255)</span>
              <input type="number" min="0" max="255" class="mvs-input mvs-num-input" style="width:100%;" id="col-r" value="${rgb.r}" />
            </label>
            <label class="field-stack"><span class="field-label">G (0-255)</span>
              <input type="number" min="0" max="255" class="mvs-input mvs-num-input" style="width:100%;" id="col-g" value="${rgb.g}" />
            </label>
            <label class="field-stack"><span class="field-label">B (0-255)</span>
              <input type="number" min="0" max="255" class="mvs-input mvs-num-input" style="width:100%;" id="col-b" value="${rgb.b}" />
            </label>
          </div>
        </div>
        <div id="col-opacity-mount"></div>
      `;

      const kfMount = solidSec.querySelector('#col-kf-Mount');
      if (isAnim) {
        const pBtn = document.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'kf-nav-btn';
        pBtn.textContent = '‹';
        pBtn.disabled = !prev;
        pBtn.addEventListener('click', () => prev && this.preview.scrubTo(prev.frame));
        const nBtn = document.createElement('button');
        nBtn.type = 'button';
        nBtn.className = 'kf-nav-btn';
        nBtn.textContent = '›';
        nBtn.disabled = !next;
        nBtn.addEventListener('click', () => next && this.preview.scrubTo(next.frame));
        kfMount.append(pBtn, nBtn);
      }
      const kfBtn = document.createElement('button');
      kfBtn.type = 'button';
      kfBtn.className = `kf-toggle-btn ${exact ? 'has-kf' : isAnim ? 'is-animated-elsewhere' : ''}`;
      kfBtn.textContent = '◆';
      kfBtn.title = exact ? 'Remover keyframe de cor' : 'Adicionar keyframe de cor';
      kfBtn.addEventListener('click', () => {
        this._toggleSelectionKeyframe(propId, activeColor, frame, prev?.interpolation || 'linear', prev?.bezier || [0.42, 0, 0.58, 1], layer);
      });
      kfMount.appendChild(kfBtn);

      const picker = solidSec.querySelector('#col-picker');
      const hexInp = solidSec.querySelector('#col-hex');
      const rInp = solidSec.querySelector('#col-r');
      const gInp = solidSec.querySelector('#col-g');
      const bInp = solidSec.querySelector('#col-b');
      const previewEl = topSec.querySelector('#col-preview-bar');

      const wheelCanvas = solidSec.querySelector('#col-wheel-canvas');
      const wheelSvg = solidSec.querySelector('#col-wheel-svg');
      const wheelAxis = solidSec.querySelector('#col-wheel-axis');
      const priHalo = solidSec.querySelector('#col-handle-pri-halo');
      const priDot = solidSec.querySelector('#col-handle-pri-dot');
      const oppGroup = solidSec.querySelector('#col-handle-opp');
      const oppHalo = solidSec.querySelector('#col-handle-opp-halo');
      const oppDot = solidSec.querySelector('#col-handle-opp-dot');
      const valSlider = solidSec.querySelector('#col-val-slider');
      const valReadout = solidSec.querySelector('#col-val-readout');
      const priDegEl = solidSec.querySelector('#col-pri-deg');
      const priSwatchEl = solidSec.querySelector('#col-pri-swatch');
      const priHexEl = solidSec.querySelector('#col-pri-hex');
      const oppDegEl = solidSec.querySelector('#col-opp-deg');
      const oppSwatchEl = solidSec.querySelector('#col-opp-swatch');
      const oppHexEl = solidSec.querySelector('#col-opp-hex');
      const symToggle = solidSec.querySelector('#col-sym-toggle');

      let curHsv = { ...initialHsv };

      const syncWheelVisuals = (redrawSpectrum = false) => {
        if (redrawSpectrum) {
          paintColorWheelCanvas(wheelCanvas, wheelSize, curHsv.v);
        }
        const priHex = hsvToHex(curHsv.h, curHsv.s, curHsv.v);
        const opp = getComplementaryColor(curHsv.h, curHsv.s, curHsv.v);
        const pos = computeSymmetricHandlePositions(curHsv.h, curHsv.s, wheelCenter, wheelRadius);

        priHalo?.setAttribute('cx', pos.primary.x.toFixed(1));
        priHalo?.setAttribute('cy', pos.primary.y.toFixed(1));
        priDot?.setAttribute('cx', pos.primary.x.toFixed(1));
        priDot?.setAttribute('cy', pos.primary.y.toFixed(1));
        priDot?.setAttribute('fill', priHex);

        oppHalo?.setAttribute('cx', pos.opposite.x.toFixed(1));
        oppHalo?.setAttribute('cy', pos.opposite.y.toFixed(1));
        oppDot?.setAttribute('cx', pos.opposite.x.toFixed(1));
        oppDot?.setAttribute('cy', pos.opposite.y.toFixed(1));
        oppDot?.setAttribute('fill', opp.hex);

        if (wheelAxis) {
          wheelAxis.setAttribute('x1', pos.primary.x.toFixed(1));
          wheelAxis.setAttribute('y1', pos.primary.y.toFixed(1));
          wheelAxis.setAttribute('x2', pos.opposite.x.toFixed(1));
          wheelAxis.setAttribute('y2', pos.opposite.y.toFixed(1));
          wheelAxis.style.display = this.wheelSymmetric ? '' : 'none';
        }
        if (oppGroup) {
          oppGroup.style.opacity = this.wheelSymmetric ? '1' : '0.45';
        }

        if (valSlider) {
          const fullBrightHex = hsvToHex(curHsv.h, curHsv.s, 100);
          valSlider.value = String(Math.round(curHsv.v));
          valSlider.style.background = `linear-gradient(90deg, #000000 0%, ${fullBrightHex} 100%)`;
        }
        if (valReadout) valReadout.textContent = `${Math.round(curHsv.v)}%`;

        if (priDegEl) priDegEl.textContent = `${Math.round(curHsv.h)}°`;
        if (priSwatchEl) priSwatchEl.style.background = priHex;
        if (priHexEl) priHexEl.textContent = priHex.toUpperCase();

        if (oppDegEl) oppDegEl.textContent = `${Math.round(opp.h)}°`;
        if (oppSwatchEl) oppSwatchEl.style.background = opp.hex;
        if (oppHexEl) oppHexEl.textContent = opp.hex.toUpperCase();
      };

      const syncUiFromHex = (hexVal, updateHsvFromHex = true) => {
        const parsed = this._parseColorToRgb(hexVal);
        picker.value = parsed.hex;
        hexInp.value = hexVal;
        rInp.value = parsed.r;
        gInp.value = parsed.g;
        bInp.value = parsed.b;
        if (previewEl) previewEl.style.background = hexVal;
        if (updateHsvFromHex) {
          const nextHsv = rgbToHsv(parsed.r, parsed.g, parsed.b);
          if (nextHsv.s < 2) nextHsv.h = curHsv.h;
          else this._wheelHueCache = nextHsv.h;
          const valChanged = Math.abs(nextHsv.v - curHsv.v) > 0.5;
          curHsv = nextHsv;
          syncWheelVisuals(valChanged);
        } else {
          syncWheelVisuals(false);
        }
      };

      // Initial canvas paint
      paintColorWheelCanvas(wheelCanvas, wheelSize, curHsv.v);
      syncWheelVisuals(false);

      // Symmetric Color Wheel Pointer Dragging
      let wheelDrag = null;
      const updateFromWheelPointer = (clientX, clientY) => {
        if (!wheelSvg || !wheelDrag) return;
        const rect = wheelSvg.getBoundingClientRect();
        const scaleX = wheelSize / Math.max(1, rect.width);
        const scaleY = wheelSize / Math.max(1, rect.height);
        const lx = (clientX - rect.left) * scaleX - wheelCenter;
        const ly = (clientY - rect.top) * scaleY - wheelCenter;
        let deg = (Math.atan2(ly, lx) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        const sat = Math.max(0, Math.min(100, (Math.hypot(lx, ly) / wheelRadius) * 100));

        if (wheelDrag.handle === 'opposite' && this.wheelSymmetric) {
          curHsv.h = (deg + 180) % 360;
          curHsv.s = sat;
        } else {
          curHsv.h = deg;
          curHsv.s = sat;
        }
        this._wheelHueCache = curHsv.h;
        const nextHex = hsvToHex(curHsv.h, curHsv.s, curHsv.v);
        syncUiFromHex(nextHex, false);
        const ensurePaintableState = () => {
          for (const target of this._getEditableTargetsForProp(propId, layer)) {
            const ev = this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame);
            if (!isStroke && ev.fillMode === 'none') this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
            if (isStroke && (ev.strokeWidth || 0) <= 0) this._applyPropertyEdit(target, 'strokeWidth', 4, frame, false);
          }
        };

        ensurePaintableState();
        this._applySelectionPropertyEdit(propId, nextHex, frame, false, layer);
        this.renderer.renderFrame(this.pm.currentFrame, true);
      };

      wheelSvg?.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        wheelSvg.setPointerCapture?.(e.pointerId);
        const rect = wheelSvg.getBoundingClientRect();
        const scaleX = wheelSize / Math.max(1, rect.width);
        const scaleY = wheelSize / Math.max(1, rect.height);
        const px = (e.clientX - rect.left) * scaleX;
        const py = (e.clientY - rect.top) * scaleY;
        const pos = computeSymmetricHandlePositions(curHsv.h, curHsv.s, wheelCenter, wheelRadius);
        const dPri = Math.hypot(px - pos.primary.x, py - pos.primary.y);
        const dOpp = Math.hypot(px - pos.opposite.x, py - pos.opposite.y);
        const handle = this.wheelSymmetric && dOpp < dPri && dOpp < 26 ? 'opposite' : 'primary';

        this.pm.pushHistory();
        wheelDrag = { pointerId: e.pointerId, handle };
        updateFromWheelPointer(e.clientX, e.clientY);
      });
      wheelSvg?.addEventListener('pointermove', (e) => {
        if (!wheelDrag) return;
        updateFromWheelPointer(e.clientX, e.clientY);
      });
      const stopWheelDrag = () => {
        if (!wheelDrag) return;
        wheelDrag = null;
        this.pm.emitChange('color');
      };
      wheelSvg?.addEventListener('pointerup', stopWheelDrag);
      wheelSvg?.addEventListener('pointercancel', stopWheelDrag);

      valSlider?.addEventListener('pointerdown', () => this.pm.pushHistory());
      valSlider?.addEventListener('input', () => {
        curHsv.v = Math.max(0, Math.min(100, Number(valSlider.value) || 0));
        const nextHex = hsvToHex(curHsv.h, curHsv.s, curHsv.v);
        syncUiFromHex(nextHex, false);
        paintColorWheelCanvas(wheelCanvas, wheelSize, curHsv.v);
        if (!isStroke) {
          for (const target of this._getEditableTargetsForProp('fillMode', layer)) {
            if (this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame).fillMode === 'none') {
              this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
            }
          }
        }
        this._applySelectionPropertyEdit(propId, nextHex, frame, false, layer);
        this.renderer.renderFrame(this.pm.currentFrame, true);
      });
      valSlider?.addEventListener('change', () => this.pm.emitChange('color'));

      symToggle?.addEventListener('click', () => {
        this.wheelSymmetric = !this.wheelSymmetric;
        symToggle.classList.toggle('active', this.wheelSymmetric);
        syncWheelVisuals(false);
      });

      solidSec.querySelector('#btn-col-swap-opp')?.addEventListener('click', () => {
        const opp = getComplementaryColor(curHsv.h, curHsv.s, curHsv.v);
        this.pm.pushHistory();
        curHsv.h = opp.h;
        this._wheelHueCache = opp.h;
        for (const target of this._getEditableTargetsForProp(propId, layer)) {
          const ev = this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame);
          if (!isStroke && ev.fillMode === 'none') this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
          if (isStroke && (ev.strokeWidth || 0) <= 0) this._applyPropertyEdit(target, 'strokeWidth', 4, frame, false);
        }
        this._applySelectionPropertyEdit(propId, opp.hex, frame, true, layer);
        this.showToast(`Cor oposta selecionada: ${opp.hex.toUpperCase()}`);
      });

      solidSec.querySelector('#btn-col-apply-opp-other')?.addEventListener('click', () => {
        const opp = getComplementaryColor(curHsv.h, curHsv.s, curHsv.v);
        const otherProp = isStroke ? 'fill' : 'stroke';
        this.pm.pushHistory();
        for (const target of this._getEditableTargetsForProp(otherProp, layer)) {
          const ev = this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame);
          if (otherProp === 'fill' && ev.fillMode !== 'solid') {
            this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
          }
          if (otherProp === 'stroke' && (ev.strokeWidth || 0) <= 0) {
            this._applyPropertyEdit(target, 'strokeWidth', 6, frame, false);
          }
        }
        this._applySelectionPropertyEdit(otherProp, opp.hex, frame, true, layer);
        this.showToast(`Oposta ${opp.hex.toUpperCase()} aplicada no ${isStroke ? 'Preenchimento' : 'Contorno'}`);
      });

      picker.addEventListener('pointerdown', () => this.pm.pushHistory());
      picker.addEventListener('input', () => {
        syncUiFromHex(picker.value, true);
        if (!isStroke) {
          for (const target of this._getEditableTargetsForProp('fillMode', layer)) {
            if (this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame).fillMode === 'none') {
              this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
            }
          }
        }
        this._applySelectionPropertyEdit(propId, picker.value, frame, false, layer);
        this.renderer.renderFrame(this.pm.currentFrame, true);
      });
      picker.addEventListener('change', () => this.pm.emitChange('color'));

      hexInp.addEventListener('input', () => {
        const norm = normalizePastedColor(hexInp.value, !isStroke);
        if (!norm.valid) return;
        const parsed = this._parseColorToRgb(norm.value);
        picker.value = norm.hex;
        rInp.value = parsed.r;
        gInp.value = parsed.g;
        bInp.value = parsed.b;
        if (previewEl) previewEl.style.background = norm.value;
        const nextHsv = rgbToHsv(parsed.r, parsed.g, parsed.b);
        if (nextHsv.s < 2) nextHsv.h = curHsv.h;
        else this._wheelHueCache = nextHsv.h;
        const valChanged = Math.abs(nextHsv.v - curHsv.v) > 0.5;
        curHsv = nextHsv;
        syncWheelVisuals(valChanged);
        if (!isStroke) {
          for (const target of this._getEditableTargetsForProp('fillMode', layer)) {
            if (this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame).fillMode === 'none') {
              this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
            }
          }
        }
        this._applySelectionPropertyEdit(propId, norm.value, frame, false, layer);
        this.renderer.renderFrame(this.pm.currentFrame, true);
      });

      hexInp.addEventListener('change', () => {
        const norm = normalizePastedColor(hexInp.value, !isStroke);
        if (!norm.valid) {
          hexInp.value = activeColor;
          return;
        }
        this.pm.pushHistory();
        if (!isStroke) {
          for (const target of this._getEditableTargetsForProp('fillMode', layer)) {
            if (this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame).fillMode === 'none') {
              this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
            }
          }
        }
        syncUiFromHex(norm.value, true);
        this._applySelectionPropertyEdit(propId, norm.value, frame, true, layer);
      });

      const onRgbChange = () => {
        const hex = this._rgbToHex(rInp.value, gInp.value, bInp.value);
        this.pm.pushHistory();
        if (!isStroke) {
          for (const target of this._getEditableTargetsForProp('fillMode', layer)) {
            if (this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame).fillMode === 'none') {
              this._applyPropertyEdit(target, 'fillMode', 'solid', frame, false);
            }
          }
        }
        syncUiFromHex(hex, true);
        this._applySelectionPropertyEdit(propId, hex, frame, true, layer);
      };
      rInp.addEventListener('change', onRgbChange);
      gInp.addEventListener('change', onRgbChange);
      bInp.addEventListener('change', onRgbChange);

      const opDef = this.pm.propertyRegistry.get(opPropId);
      if (opDef) {
        solidSec.querySelector('#col-opacity-mount').appendChild(
          this._buildPropertyControl(layer, opDef, p[opPropId], frame)
        );
      }
      frag.appendChild(solidSec);
    }

    // Gradient Controls (Linear / Radial / Conic + Stops + Opacity)
    if (!isStroke && p.fillMode === 'gradient') {
      const gradSec = document.createElement('div');
      gradSec.className = 'panel-section';
      gradSec.innerHTML = `<div class="panel-section-header"><span class="panel-section-title">Configuração do Gradiente (${this._esc(p.gradientType || 'linear')})</span></div><div class="prop-group-body" style="padding:0;" id="col-grad-mount"></div>`;
      const gradMount = gradSec.querySelector('#col-grad-mount');
      const gradPropIds = p.gradientType === 'radial'
        ? ['gradientCx', 'gradientCy', 'gradientR', 'gradientFx', 'gradientFy', 'gradientStops', 'fillOpacity']
        : p.gradientType === 'conic'
        ? ['gradientAngle', 'gradientCx', 'gradientCy', 'gradientStops', 'fillOpacity']
        : ['gradientAngle', 'gradientStops', 'fillOpacity'];
      for (const gid of gradPropIds) {
        const def = this.pm.propertyRegistry.get(gid);
        if (def) gradMount.appendChild(this._buildPropertyControl(layer, def, p[gid], frame));
      }
      frag.appendChild(gradSec);
    }

    container.innerHTML = '';
    container.appendChild(frag);
  }

  // ==================== STROKE, PATH & BEZIER NODES LAB ====================
  _serializeParsedPath(parsed) {
    let str = `M ${Math.round(parsed.start[0] * 100) / 100} ${Math.round(parsed.start[1] * 100) / 100}`;
    for (const c of parsed.cubics) {
      const fmt = (pt) => `${Math.round(pt[0] * 100) / 100} ${Math.round(pt[1] * 100) / 100}`;
      str += ` C ${fmt(c.c1)} ${fmt(c.c2)} ${fmt(c.end)}`;
    }
    if (parsed.closed) str += ' Z';
    return str;
  }

  _cloneParsedPath(d) {
    const raw = this.pm.interpolationEngine.parsePathToCubics(d);
    return {
      start: [...(raw.start || [0, 0])],
      cubics: (raw.cubics || []).map((c) => ({
        c1: [...c.c1],
        c2: [...c.c2],
        end: [...c.end],
      })),
      closed: Boolean(raw.closed),
    };
  }

  _renderStrokePanel() {
    const container = this.panels.stroke;
    const selectedLayers = this.pm.layerManager.getSelectedLayers();
    const layer = this.pm.layerManager.getPrimarySelected() || selectedLayers[0];
    const hasGroup = selectedLayers.some((l) => l.type === 'group');
    if (!layer || hasGroup) {
      const paintableIds = selectedLayers.filter((l) => l.type !== 'group').map((l) => l.id);
      const innerIds = resolveStrokeTargets(selectedLayers).filter((l) => l.type !== 'group').map((l) => l.id);
      container.innerHTML = `
        <div class="panel-section">
          <p class="field-label" style="margin:0 0 8px;">${
            hasGroup
              ? 'Grupos não possuem traçado direto. Selecione apenas formas/textos ou extraia os objetos de dentro do grupo para animar seus contornos.'
              : 'Selecione um objeto vetorial para editar nós Bézier, curvas e animações de contorno.'
          }</p>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            ${paintableIds.length > 0 ? `<button type="button" class="mvs-btn mvs-btn-primary" id="sp-filter-paintable">Só formas/textos (${paintableIds.length})</button>` : ''}
            ${innerIds.length > 0 ? `<button type="button" class="mvs-btn mvs-btn-primary-soft" id="sp-select-inner-paintable">Selecionar objetos internos (${innerIds.length})</button>` : ''}
          </div>
        </div>
      `;
      container.querySelector('#sp-filter-paintable')?.addEventListener('click', () => {
        this.pm.layerManager.selectMultiple(paintableIds);
        this.pm.emitChange('selection');
      });
      container.querySelector('#sp-select-inner-paintable')?.addEventListener('click', () => {
        this.pm.layerManager.selectMultiple(innerIds);
        this.pm.emitChange('selection');
      });
      return;
    }

    const isMulti = selectedLayers.length > 1;
    const frame = Math.round(this.pm.currentFrame);
    const p = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);

    let pathSectionHtml = '';
    let parsedPath = null;
    if (!isMulti && layer.type === 'path') {
      parsedPath = this._cloneParsedPath(p.d);
      pathSectionHtml = `
        <div class="panel-section" id="path-nodes-section">
          <div class="panel-section-header">
            <span class="panel-section-title">Caminho e Curvas Bézier (${parsedPath.cubics.length + 1} pontos)</span>
            <button type="button" class="mvs-chip-btn ${this.renderer.editPathPointsMode ? 'active' : ''}" id="sp-toggle-canvas-nodes">Nós no Canvas</button>
          </div>
          <div class="rt-actions-row" style="margin-bottom:8px;">
            <button type="button" class="mvs-chip-btn ${parsedPath.closed ? 'active' : ''}" id="sp-toggle-close">${parsedPath.closed ? 'Caminho Fechado (Z)' : 'Fechar Caminho (Z)'}</button>
            <button type="button" class="mvs-chip-btn mvs-btn-primary-soft" id="sp-add-node">+ Adicionar Ponto</button>
          </div>
          <div id="sp-d-prop-mount" style="margin-bottom:8px;"></div>
          <div id="sp-nodes-list" style="display:flex; flex-direction:column; gap:8px;"></div>
        </div>
      `;
    }

    container.innerHTML = `
      ${pathSectionHtml}
      <div class="panel-section">
        <div class="panel-section-header">
          <span class="panel-section-title">Estilos de Borda (${isMulti ? `${selectedLayers.length} objetos` : this._esc(layer.name)})</span>
        </div>
        <div class="bez-presets">
          <button type="button" class="mvs-chip-btn" data-stroke-style="">Sólida</button>
          <button type="button" class="mvs-chip-btn" data-stroke-style="2 14">Pontilhada</button>
          <button type="button" class="mvs-chip-btn" data-stroke-style="24 16">Tracejada</button>
          <button type="button" class="mvs-chip-btn" data-stroke-style="40 12 8 12">Alternada</button>
          <button type="button" class="mvs-chip-btn" data-stroke-style="60 20">Traço Longo</button>
        </div>
      </div>

      <div class="panel-section" id="stroke-presets-section">
        <div class="panel-section-header">
          <span class="panel-section-title">Presets de Animação de Contorno</span>
          <button type="button" class="mvs-chip-btn mvs-btn-danger" id="sk-clear-anim" ${hasStrokeAnimation(this.pm, selectedLayers) ? '' : 'disabled'}>Limpar Contorno</button>
        </div>
        ${(() => {
          const sOpts = this.strokeAnimOptions;
          const activeStrokeId = !isMulti ? (layer.props?._lastStrokePreset || '') : '';
          const strokeTargets = resolveStrokeTargets(selectedLayers).filter((l) => !l.locked && l.type !== 'group');
          return `
            <div class="rt-timing-box" style="margin-bottom:10px;">
              <div class="rt-timing-row">
                <span class="field-label">Início</span>
                <div class="rt-seg-group">
                  <button type="button" class="rt-seg-btn ${sOpts.anchor === 'playhead' ? 'active' : ''}" data-sk-anchor="playhead">Playhead</button>
                  <button type="button" class="rt-seg-btn ${sOpts.anchor === 'start' ? 'active' : ''}" data-sk-anchor="start">Início</button>
                  <button type="button" class="rt-seg-btn ${sOpts.anchor === 'end' ? 'active' : ''}" data-sk-anchor="end">Fim (Out)</button>
                </div>
              </div>
              <div class="rt-timing-row">
                <span class="field-label">Duração</span>
                <div class="rt-seg-group">
                  <button type="button" class="rt-seg-btn ${sOpts.durationSec === 0.5 ? 'active' : ''}" data-sk-dur="0.5">0.5s</button>
                  <button type="button" class="rt-seg-btn ${sOpts.durationSec === 1 ? 'active' : ''}" data-sk-dur="1">1.0s</button>
                  <button type="button" class="rt-seg-btn ${sOpts.durationSec === 1.5 ? 'active' : ''}" data-sk-dur="1.5">1.5s</button>
                  <button type="button" class="rt-seg-btn ${sOpts.durationSec === 2 ? 'active' : ''}" data-sk-dur="2">2.0s</button>
                  <button type="button" class="rt-seg-btn ${sOpts.durationSec === 'full' ? 'active' : ''}" data-sk-dur="full">Tudo</button>
                </div>
              </div>
              <div class="rt-timing-row">
                <span class="field-label">Intensidade</span>
                <div class="rt-seg-group">
                  <button type="button" class="rt-seg-btn ${sOpts.intensity === 0.65 ? 'active' : ''}" data-sk-intensity="0.65">Sutil</button>
                  <button type="button" class="rt-seg-btn ${sOpts.intensity === 1 ? 'active' : ''}" data-sk-intensity="1">Normal</button>
                  <button type="button" class="rt-seg-btn ${sOpts.intensity === 1.5 ? 'active' : ''}" data-sk-intensity="1.5">Intenso</button>
                </div>
              </div>
              <div class="rt-timing-row">
                <span class="field-label">Aplicação</span>
                <div class="rt-seg-group">
                  <button type="button" class="rt-seg-btn ${sOpts.replaceExisting ? 'active' : ''}" data-sk-replace="true">Substituir</button>
                  <button type="button" class="rt-seg-btn ${!sOpts.replaceExisting ? 'active' : ''}" data-sk-replace="false">Combinar</button>
                </div>
              </div>
              ${strokeTargets.length > 1 ? `
                <div class="rt-timing-row">
                  <span class="field-label">Cascata (${strokeTargets.length})</span>
                  <div class="rt-seg-group">
                    <button type="button" class="rt-seg-btn ${sOpts.cascadeFrames === 0 ? 'active' : ''}" data-sk-cascade="0">Simultâneo</button>
                    <button type="button" class="rt-seg-btn ${sOpts.cascadeFrames === 4 ? 'active' : ''}" data-sk-cascade="4">+4f</button>
                    <button type="button" class="rt-seg-btn ${sOpts.cascadeFrames === 8 ? 'active' : ''}" data-sk-cascade="8">+8f</button>
                    <button type="button" class="rt-seg-btn ${sOpts.cascadeFrames === 15 ? 'active' : ''}" data-sk-cascade="15">+15f</button>
                  </div>
                </div>
              ` : ''}
            </div>
            ${STROKE_PRESET_CATEGORIES.map((cat) => {
              const items = STROKE_PRESETS.filter((item) => item.category === cat.id);
              return `
                <div style="margin-bottom:10px;">
                  <div class="field-label" style="margin-bottom:6px; font-weight:600;">${this._esc(cat.label)}</div>
                  <div class="sp-preset-grid">
                    ${items.map((preset) => `
                      <button type="button" class="sp-preset-card ${activeStrokeId === preset.id ? 'active' : ''}" data-stroke-preset="${this._esc(preset.id)}" ${strokeTargets.length === 0 ? 'disabled' : ''}>
                        <span class="sp-preset-icon">${getStrokePresetIconSvg(preset.icon)}</span>
                        <span class="sp-preset-meta">
                          <span class="sp-preset-title">${this._esc(preset.label)}</span>
                          <span class="sp-preset-hint">${this._esc(preset.hint)}</span>
                        </span>
                      </button>
                    `).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          `;
        })()}
      </div>

      <div class="panel-section" id="stroke-props-mount"></div>
    `;

    // Bind Path & Bezier Nodes Editor
    if (!isMulti && layer.type === 'path' && parsedPath) {
      const dDef = this.pm.propertyRegistry.get('d');
      if (dDef) {
        container.querySelector('#sp-d-prop-mount')?.appendChild(
          this._buildPropertyControl(layer, dDef, p.d, frame)
        );
      }

      container.querySelector('#sp-toggle-canvas-nodes')?.addEventListener('click', () => {
        this.renderer.editPathPointsMode = !this.renderer.editPathPointsMode;
        this.btnPathEdit?.classList.toggle('active', this.renderer.editPathPointsMode);
        this.renderer.renderFrame(this.pm.currentFrame, true);
        this._renderStrokePanel();
      });

      container.querySelector('#sp-toggle-close')?.addEventListener('click', () => {
        parsedPath.closed = !parsedPath.closed;
        this.pm.pushHistory();
        this._applyPropertyEdit(layer, 'd', this._serializeParsedPath(parsedPath), frame, true);
      });

      container.querySelector('#sp-add-node')?.addEventListener('click', () => {
        const lastIdx = parsedPath.cubics.length - 1;
        const prevAnchor = lastIdx >= 0 ? parsedPath.cubics[lastIdx].end : parsedPath.start;
        const nx = Math.round(prevAnchor[0] + 120);
        const ny = Math.round(prevAnchor[1]);
        parsedPath.cubics.push({
          c1: [Math.round(prevAnchor[0] + 40), ny - 40],
          c2: [nx - 40, ny + 40],
          end: [nx, ny],
        });
        this.pm.pushHistory();
        this._applyPropertyEdit(layer, 'd', this._serializeParsedPath(parsedPath), frame, true);
        this.showToast('Novo ponto Bézier adicionado');
      });

      const nodesList = container.querySelector('#sp-nodes-list');
      const commitParsed = () => {
        this.pm.pushHistory();
        this._applyPropertyEdit(layer, 'd', this._serializeParsedPath(parsedPath), frame, true);
      };

      const startCard = document.createElement('div');
      startCard.className = 'path-node-card';
      startCard.innerHTML = `
        <div class="prop-row-head">
          <span class="prop-label">Ponto Inicial (M)</span>
        </div>
        <div class="path-node-coords">
          <label class="field-stack"><span class="field-label">X</span>
            <input type="number" class="mvs-input mvs-num-input" style="width:100%;" data-start="0" value="${Math.round(parsedPath.start[0] * 10) / 10}" />
          </label>
          <label class="field-stack"><span class="field-label">Y</span>
            <input type="number" class="mvs-input mvs-num-input" style="width:100%;" data-start="1" value="${Math.round(parsedPath.start[1] * 10) / 10}" />
          </label>
        </div>
      `;
      startCard.querySelectorAll('[data-start]').forEach((inp) => {
        inp.addEventListener('change', () => {
          parsedPath.start[Number(inp.getAttribute('data-start'))] = Number(inp.value) || 0;
          commitParsed();
        });
      });
      nodesList.appendChild(startCard);

      parsedPath.cubics.forEach((seg, idx) => {
        const card = document.createElement('div');
        card.className = 'path-node-card';
        card.innerHTML = `
          <div class="prop-row-head">
            <span class="prop-label">Ponto ${idx + 1} · Âncora e Alças Bézier</span>
            <div style="display:flex; gap:4px;">
              <button type="button" class="mvs-chip-btn" data-line-seg="${idx}" title="Converter segmento em reta">Reta</button>
              ${parsedPath.cubics.length > 1 ? `<button type="button" class="mvs-chip-btn mvs-btn-danger" data-del-seg="${idx}" title="Remover ponto">✕</button>` : ''}
            </div>
          </div>
          <div class="path-node-coords">
            <label class="field-stack"><span class="field-label">Âncora X</span>
              <input type="number" class="mvs-input mvs-num-input" style="width:100%;" data-pt="end:0" value="${Math.round(seg.end[0] * 10) / 10}" />
            </label>
            <label class="field-stack"><span class="field-label">Âncora Y</span>
              <input type="number" class="mvs-input mvs-num-input" style="width:100%;" data-pt="end:1" value="${Math.round(seg.end[1] * 10) / 10}" />
            </label>
            <label class="field-stack"><span class="field-label">Alça C1 X</span>
              <input type="number" class="mvs-input mvs-num-input" style="width:100%;" data-pt="c1:0" value="${Math.round(seg.c1[0] * 10) / 10}" />
            </label>
            <label class="field-stack"><span class="field-label">Alça C1 Y</span>
              <input type="number" class="mvs-input mvs-num-input" style="width:100%;" data-pt="c1:1" value="${Math.round(seg.c1[1] * 10) / 10}" />
            </label>
            <label class="field-stack"><span class="field-label">Alça C2 X</span>
              <input type="number" class="mvs-input mvs-num-input" style="width:100%;" data-pt="c2:0" value="${Math.round(seg.c2[0] * 10) / 10}" />
            </label>
            <label class="field-stack"><span class="field-label">Alça C2 Y</span>
              <input type="number" class="mvs-input mvs-num-input" style="width:100%;" data-pt="c2:1" value="${Math.round(seg.c2[1] * 10) / 10}" />
            </label>
          </div>
        `;
        card.querySelectorAll('[data-pt]').forEach((inp) => {
          inp.addEventListener('change', () => {
            const [key, axis] = inp.getAttribute('data-pt').split(':');
            seg[key][Number(axis)] = Number(inp.value) || 0;
            commitParsed();
          });
        });
        card.querySelector(`[data-line-seg="${idx}"]`)?.addEventListener('click', () => {
          const prevEnd = idx === 0 ? parsedPath.start : parsedPath.cubics[idx - 1].end;
          seg.c1 = [prevEnd[0] + (seg.end[0] - prevEnd[0]) / 3, prevEnd[1] + (seg.end[1] - prevEnd[1]) / 3];
          seg.c2 = [prevEnd[0] + (2 * (seg.end[0] - prevEnd[0])) / 3, prevEnd[1] + (2 * (seg.end[1] - prevEnd[1])) / 3];
          commitParsed();
        });
        card.querySelector(`[data-del-seg="${idx}"]`)?.addEventListener('click', () => {
          parsedPath.cubics.splice(idx, 1);
          commitParsed();
        });
        nodesList.appendChild(card);
      });
    }

    container.querySelectorAll('[data-stroke-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dash = btn.getAttribute('data-stroke-style');
        this.pm.pushHistory();
        for (const target of this._getEditableTargetsForProp('strokeDasharray', layer)) {
          const ev = this.pm.keyframeEngine.evaluateObject(target, this.pm.currentFrame);
          if ((ev.strokeWidth || 0) === 0) this._applyPropertyEdit(target, 'strokeWidth', 6, frame, false);
        }
        this._applySelectionPropertyEdit('strokeDasharray', dash, frame, true, layer);
      });
    });

    container.querySelector('#sk-clear-anim')?.addEventListener('click', () => {
      const res = clearStrokeAnimations(this.pm, selectedLayers);
      if (res.clearedObjects > 0) {
        this.showToast(`Animação de contorno removida em ${res.clearedObjects} objeto(s)`);
      } else {
        this.showToast('Nenhuma animação de contorno ativa');
      }
    });
    container.querySelectorAll('[data-sk-anchor]').forEach((b) => {
      b.addEventListener('click', () => {
        this.strokeAnimOptions.anchor = b.getAttribute('data-sk-anchor');
        this._renderStrokePanel();
      });
    });
    container.querySelectorAll('[data-sk-dur]').forEach((b) => {
      b.addEventListener('click', () => {
        const raw = b.getAttribute('data-sk-dur');
        this.strokeAnimOptions.durationSec = raw === 'full' ? 'full' : Number(raw);
        this._renderStrokePanel();
      });
    });
    container.querySelectorAll('[data-sk-intensity]').forEach((b) => {
      b.addEventListener('click', () => {
        this.strokeAnimOptions.intensity = Number(b.getAttribute('data-sk-intensity')) || 1;
        this._renderStrokePanel();
      });
    });
    container.querySelectorAll('[data-sk-replace]').forEach((b) => {
      b.addEventListener('click', () => {
        this.strokeAnimOptions.replaceExisting = b.getAttribute('data-sk-replace') === 'true';
        this._renderStrokePanel();
      });
    });
    container.querySelectorAll('[data-sk-cascade]').forEach((b) => {
      b.addEventListener('click', () => {
        this.strokeAnimOptions.cascadeFrames = Number(b.getAttribute('data-sk-cascade')) || 0;
        this._renderStrokePanel();
      });
    });

    container.querySelectorAll('[data-stroke-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const presetId = btn.getAttribute('data-stroke-preset');
        const res = applyStrokePreset(this.pm, selectedLayers, presetId, this.strokeAnimOptions);
        if (res.appliedCount > 0) {
          this.showToast(`"${res.preset.label}" aplicado em ${res.appliedCount} objeto(s)`);
        } else {
          this.showToast('Nenhum objeto elegível para animação de contorno');
        }
      });
    });

    const mount = container.querySelector('#stroke-props-mount');
    const strokeDefs = this.pm.propertyRegistry.getCommonForLayers(selectedLayers).filter((d) => d.category === 'stroke');
    for (const def of strokeDefs) {
      mount.appendChild(this._buildPropertyControl(layer, def, p[def.id], frame));
    }
  }

  // ==================== INDEPENDENT LAYERS PANEL ====================
  _buildLayerThumbnailSVG(layer) {
    const evalP = this.pm.keyframeEngine.evaluateObject(layer, this.pm.currentFrame);
    const fill = evalP.fillMode === 'none'
      ? 'none'
      : evalP.fillMode === 'gradient'
      ? (evalP.gradientStops?.[0]?.color || '#38bdf8')
      : (evalP.fill || '#38bdf8');
    const stroke = evalP.stroke && evalP.stroke !== 'none' && (evalP.strokeWidth || 0) > 0
      ? evalP.stroke
      : (fill === 'none' ? 'var(--text-muted)' : 'none');

    if (layer.type === 'group') {
      return `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="var(--accent-kf)" stroke-width="1.6" stroke-linejoin="round"><path d="M2.5 5.5h5l1.5 2h8.5v8.5h-15z"/></svg>`;
    }
    if (layer.type === 'circle') {
      return `<svg viewBox="0 0 20 20" width="16" height="16"><circle cx="10" cy="10" r="6.5" fill="${this._esc(fill)}" stroke="${this._esc(stroke)}" stroke-width="1.5"/></svg>`;
    }
    if (layer.type === 'ellipse') {
      return `<svg viewBox="0 0 20 20" width="16" height="16"><ellipse cx="10" cy="10" rx="7.5" ry="5" fill="${this._esc(fill)}" stroke="${this._esc(stroke)}" stroke-width="1.5"/></svg>`;
    }
    if (layer.type === 'rect') {
      return `<svg viewBox="0 0 20 20" width="16" height="16"><rect x="3.5" y="4.5" width="13" height="11" rx="2" fill="${this._esc(fill)}" stroke="${this._esc(stroke)}" stroke-width="1.5"/></svg>`;
    }
    if (layer.type === 'polygon') {
      return `<svg viewBox="0 0 20 20" width="16" height="16"><polygon points="10,3 17,16 3,16" fill="${this._esc(fill)}" stroke="${this._esc(stroke)}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
    }
    if (layer.type === 'line') {
      return `<svg viewBox="0 0 20 20" width="16" height="16"><line x1="3.5" y1="16.5" x2="16.5" y2="3.5" stroke="${this._esc(stroke !== 'none' ? stroke : 'var(--text-primary)')}" stroke-width="2" stroke-linecap="round"/></svg>`;
    }
    if (layer.type === 'path' || layer.type === 'polyline') {
      return `<svg viewBox="0 0 20 20" width="16" height="16" fill="none"><path d="M3 14 C6.5 4, 13.5 16, 17 6" stroke="${this._esc(stroke !== 'none' ? stroke : fill)}" stroke-width="2" stroke-linecap="round"/></svg>`;
    }
    if (layer.type === 'text') {
      return `<svg viewBox="0 0 20 20" width="16" height="16"><text x="10" y="15" text-anchor="middle" font-size="13" font-weight="700" fill="${this._esc(fill !== 'none' ? fill : 'var(--text-primary)')}">T</text></svg>`;
    }
    return `<svg viewBox="0 0 20 20" width="16" height="16"><rect x="4" y="4" width="12" height="12" fill="${this._esc(fill)}"/></svg>`;
  }

  _collectFilteredLayers(query) {
    const lm = this.pm.layerManager;
    const flat = lm.flatten();
    const q = String(query || '').trim().toLowerCase();
    if (!q) return flat;

    const matchingIds = new Set();
    const matchRecursive = (list, ancestors = []) => {
      for (const item of list) {
        const selfMatch = item.name.toLowerCase().includes(q) || item.type.toLowerCase().includes(q);
        if (selfMatch) {
          matchingIds.add(item.id);
          ancestors.forEach((aid) => matchingIds.add(aid));
        }
        if (item.children?.length) {
          matchRecursive(item.children, [...ancestors, item.id]);
        }
      }
    };
    matchRecursive(lm.layers);

    const out = [];
    const walkFiltered = (list, depth = 0) => {
      for (const item of list) {
        if (!matchingIds.has(item.id)) continue;
        out.push({ layer: item, depth });
        if (item.children?.length) walkFiltered(item.children, depth + 1);
      }
    };
    walkFiltered(lm.layers);
    return out;
  }

  _renderLayersPanel() {
    const container = this.panels.layers;
    const lm = this.pm.layerManager;
    const rows = this._collectFilteredLayers(this.layersSearchQuery);
    this._syncLayersCounts();

    const activeEl = document.activeElement;
    const wasSearchFocused = activeEl?.id === 'layers-search-inp';
    const searchSelStart = wasSearchFocused ? activeEl.selectionStart : null;
    const prevScroll = this._layersScrollTop || container.scrollTop || 0;

    container.innerHTML = `
      <div class="layers-search-wrap">
        <input type="search" id="layers-search-inp" class="mvs-input layers-search-input" placeholder="Buscar camada ou tipo..." value="${this._esc(this.layersSearchQuery)}" aria-label="Buscar camadas" />
        ${this.layersSearchQuery ? `<button type="button" class="layer-mini-btn" id="layers-search-clear" title="Limpar busca">✕</button>` : ''}
      </div>
      <div class="layers-toolbar">
        <button type="button" class="mvs-chip-btn ${this.multiSelectLayersMode ? 'active' : ''}" id="btn-layer-multi">Multi-sel.</button>
        <button type="button" class="mvs-chip-btn" id="btn-layer-group">Agrupar</button>
        <button type="button" class="mvs-chip-btn" id="btn-layer-ungroup">Desagrupar</button>
        <button type="button" class="mvs-chip-btn" id="btn-layer-dup-sel">Duplicar</button>
        <button type="button" class="mvs-chip-btn mvs-btn-danger" id="btn-layer-clear-anim" title="Remover animações dos objetos selecionados" ${lm.getSelectedLayers().some((l) => l && !l.locked && this.pm.hasObjectAnimation(l)) ? '' : 'disabled'}>Sem Anim.</button>
        <button type="button" class="mvs-chip-btn mvs-btn-danger" id="btn-layer-del-sel">Excluir</button>
      </div>
      <div class="layers-type-bar">
        <select class="mvs-select layers-type-select" id="layers-select-type" aria-label="Selecionar camadas por tipo">
          <option value="">Selecionar por tipo...</option>
          ${lm.getAvailableLayerTypes({ includeHidden: true })
            .map((t) => `<option value="${this._esc(t.type)}">${this._esc(t.plural)} (${t.count})</option>`)
            .join('')}
        </select>
        <button type="button" class="mvs-chip-btn" id="btn-layer-same-type" title="Selecionar todos do mesmo tipo que o objeto ativo" ${lm.getPrimarySelected() ? '' : 'disabled'}>Mesmo Tipo</button>
      </div>
      <div id="layers-list-body"></div>
      <div id="layer-timing-box"></div>
    `;

    const searchInp = container.querySelector('#layers-search-inp');
    searchInp.addEventListener('input', () => {
      this.layersSearchQuery = searchInp.value;
      this._renderLayersPanel();
    });
    container.querySelector('#layers-search-clear')?.addEventListener('click', () => {
      this.layersSearchQuery = '';
      this._renderLayersPanel();
    });

    if (wasSearchFocused) {
      searchInp.focus();
      if (searchSelStart !== null) {
        try { searchInp.setSelectionRange(searchSelStart, searchSelStart); } catch {}
      }
    }

    container.querySelector('#btn-layer-multi').addEventListener('click', () => {
      this.multiSelectLayersMode = !this.multiSelectLayersMode;
      this._renderLayersPanel();
    });

    container.querySelector('#layers-select-type')?.addEventListener('change', (e) => {
      const val = e.currentTarget.value;
      if (!val) return;
      this._selectObjectsByType(val, 'replace');
    });

    container.querySelector('#btn-layer-same-type')?.addEventListener('click', () => {
      const primary = lm.getPrimarySelected();
      if (!primary) return;
      this._selectObjectsByType(primary.type, 'replace');
    });

    container.querySelector('#btn-layer-group').addEventListener('click', () => {
      this.pm.pushHistory();
      if (lm.groupSelected()) {
        this.pm.emitChange('group');
        this.showToast('Camadas agrupadas');
      }
    });

    container.querySelector('#btn-layer-ungroup').addEventListener('click', () => {
      const sel = lm.getPrimarySelected();
      if (sel && sel.type === 'group') {
        this.pm.pushHistory();
        lm.ungroup(sel.id);
        this.pm.emitChange('ungroup');
      }
    });

    container.querySelector('#btn-layer-dup-sel').addEventListener('click', () => {
      const sel = lm.getSelectedLayers();
      if (!sel.length) return;
      this.pm.pushHistory();
      sel.forEach((l) => lm.duplicateLayer(l.id));
      this.pm.emitChange('dup-layer');
    });

    container.querySelector('#btn-layer-clear-anim')?.addEventListener('click', () => {
      this._handleClearSelectedAnimations();
    });

    container.querySelector('#btn-layer-del-sel').addEventListener('click', () => {
      const sel = lm.getSelectedLayers();
      if (!sel.length) return;
      this.pm.pushHistory();
      sel.forEach((l) => lm.deleteLayer(l.id));
      this.pm.emitChange('del-layer');
    });

    const listBody = container.querySelector('#layers-list-body');
    const rowMap = new Map();
    let dragReorder = null;

    const clearDropIndicators = () => {
      listBody.querySelectorAll('.layer-row').forEach((el) => {
        el.classList.remove('is-drag-source', 'drag-over-before', 'drag-over-after', 'drag-over-inside');
      });
    };

    const eyeOnSvg = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>`;
    const eyeOffSvg = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a13 13 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;
    const lockClosedSvg = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
    const lockOpenSvg = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></svg>`;
    const dragGripSvg = `<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><circle cx="5" cy="4" r="1.2"/><circle cx="11" cy="4" r="1.2"/><circle cx="5" cy="8" r="1.2"/><circle cx="11" cy="8" r="1.2"/><circle cx="5" cy="12" r="1.2"/><circle cx="11" cy="12" r="1.2"/></svg>`;

    if (rows.length === 0) {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'panel-section';
      emptyEl.innerHTML = `<p class="field-label">${this.layersSearchQuery ? 'Nenhuma camada encontrada para essa busca.' : 'Nenhuma camada no projeto. Use + Adicionar para criar.'}</p>`;
      listBody.appendChild(emptyEl);
    }

    for (const { layer, depth } of rows) {
      const row = document.createElement('div');
      row.className = `layer-row ${lm.selectedIds.has(layer.id) ? 'selected' : ''}`;
      row.dataset.layerId = layer.id;
      row.dataset.layerType = layer.type;
      row.style.paddingLeft = `${8 + depth * 14}px`;
      rowMap.set(layer.id, row);

      const dragHandle = document.createElement('button');
      dragHandle.type = 'button';
      dragHandle.className = 'layer-drag-handle';
      dragHandle.title = 'Arrastar para reordenar camada';
      dragHandle.innerHTML = dragGripSvg;
      dragHandle.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        dragHandle.setPointerCapture?.(e.pointerId);
        dragReorder = { sourceId: layer.id, targetId: null, position: 'before' };
        row.classList.add('is-drag-source');
      });
      dragHandle.addEventListener('pointermove', (e) => {
        if (!dragReorder) return;
        clearDropIndicators();
        row.classList.add('is-drag-source');
        const hitEl = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.layer-row');
        if (!hitEl || hitEl.dataset.layerId === dragReorder.sourceId) {
          dragReorder.targetId = null;
          return;
        }
        const rect = hitEl.getBoundingClientRect();
        const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
        const isGroupTarget = hitEl.dataset.layerType === 'group';
        let pos = relY < 0.48 ? 'before' : 'after';
        if (isGroupTarget && relY > 0.28 && relY < 0.72) pos = 'inside';
        dragReorder.targetId = hitEl.dataset.layerId;
        dragReorder.position = pos;
        hitEl.classList.add(`drag-over-${pos}`);
      });
      const finishReorder = () => {
        if (!dragReorder) return;
        const { sourceId, targetId, position } = dragReorder;
        dragReorder = null;
        clearDropIndicators();
        if (targetId && targetId !== sourceId) {
          this.pm.pushHistory();
          if (lm.reorderLayer(sourceId, targetId, position)) {
            this.pm.emitChange('reorder');
            this.showToast('Ordem das camadas atualizada');
          }
        }
      };
      dragHandle.addEventListener('pointerup', finishReorder);
      dragHandle.addEventListener('pointercancel', finishReorder);
      row.appendChild(dragHandle);

      if (layer.type === 'group') {
        const exp = document.createElement('button');
        exp.type = 'button';
        exp.className = 'layer-mini-btn';
        exp.style.minWidth = '24px';
        exp.textContent = layer.expanded ? '▾' : '▸';
        exp.addEventListener('click', (e) => {
          e.stopPropagation();
          lm.toggleExpanded(layer.id);
          this._renderLayersPanel();
          this.timeline.render();
        });
        row.appendChild(exp);
      }

      const thumb = document.createElement('span');
      thumb.className = 'layer-thumb';
      thumb.innerHTML = this._buildLayerThumbnailSVG(layer);
      row.appendChild(thumb);

      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'layer-name-btn';
      nameBtn.textContent = layer.name;
      nameBtn.addEventListener('click', () => {
        if (this.multiSelectLayersMode) lm.toggleSelect(layer.id);
        else lm.selectOnly(layer.id);
        this.timeline.setSelectedTrack(layer.id, null, true);
        this.refreshAll();
      });
      nameBtn.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this._openRenameSheet(layer);
      });

      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'layer-mini-btn';
      renameBtn.textContent = '✎';
      renameBtn.title = 'Renomear';
      renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._openRenameSheet(layer);
      });

      const visBtn = document.createElement('button');
      visBtn.type = 'button';
      visBtn.className = `layer-mini-btn ${layer.hidden ? '' : 'is-active'}`;
      visBtn.innerHTML = layer.hidden ? eyeOffSvg : eyeOnSvg;
      visBtn.title = layer.hidden ? 'Mostrar camada' : 'Ocultar camada';
      visBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pm.pushHistory();
        lm.toggleHidden(layer.id);
        this.pm.emitChange('vis');
      });

      const lockBtn = document.createElement('button');
      lockBtn.type = 'button';
      lockBtn.className = `layer-mini-btn ${layer.locked ? 'is-active' : ''}`;
      lockBtn.innerHTML = layer.locked ? lockClosedSvg : lockOpenSvg;
      lockBtn.title = layer.locked ? 'Desbloquear' : 'Bloquear';
      lockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        lm.toggleLocked(layer.id);
        this._renderLayersPanel();
      });

      row.append(nameBtn, renameBtn, visBtn, lockBtn);
      listBody.appendChild(row);
    }

    // Per-layer track timing controls
    const selectedTimingTargets = lm.getSelectedLayers();
    const primary = lm.getPrimarySelected() || selectedTimingTargets[0];
    if (primary) {
      const isMultiTiming = selectedTimingTargets.length > 1;
      const timingTargets = selectedTimingTargets.filter((l) => !l.locked);
      const timingBox = container.querySelector('#layer-timing-box');
      timingBox.className = 'panel-section';
      timingBox.innerHTML = `
        <div class="panel-section-header">
          <span class="panel-section-title">Tempo da Trilha (${isMultiTiming ? `${selectedTimingTargets.length} objetos` : this._esc(primary.name)})</span>
        </div>
        <div class="mvs-grid-2">
          <label class="field-stack"><span class="field-label">Início (Frame)</span>
            <input type="number" class="mvs-input" id="lt-start" value="${primary.timing.startFrame}" />
          </label>
          <label class="field-stack"><span class="field-label">Fim (Frame)</span>
            <input type="number" class="mvs-input" id="lt-end" value="${primary.timing.endFrame}" />
          </label>
          <label class="field-stack"><span class="field-label">Modo Trilha</span>
            <select class="mvs-select" id="lt-mode">
              <option value="normal" ${primary.timing.playMode === 'normal' ? 'selected' : ''}>Normal</option>
              <option value="loop" ${primary.timing.playMode === 'loop' ? 'selected' : ''}>Loop Infinito</option>
              <option value="reverse" ${primary.timing.playMode === 'reverse' ? 'selected' : ''}>Reverso</option>
              <option value="pingpong" ${primary.timing.playMode === 'pingpong' ? 'selected' : ''}>Ping-Pong</option>
            </select>
          </label>
          <label class="field-stack"><span class="field-label">Velocidade Trilha</span>
            <input type="number" step="0.1" min="0.1" max="5" class="mvs-input" id="lt-speed" value="${primary.timing.speed}" />
          </label>
        </div>
      `;
      timingBox.querySelector('#lt-start').addEventListener('change', (e) => {
        this.pm.pushHistory();
        const nextStart = Math.max(0, Number(e.target.value) || 0);
        for (const t of timingTargets) t.timing.startFrame = nextStart;
        this.pm.emitChange('timing');
      });
      timingBox.querySelector('#lt-end').addEventListener('change', (e) => {
        this.pm.pushHistory();
        const rawEnd = Number(e.target.value) || 180;
        for (const t of timingTargets) t.timing.endFrame = Math.max(t.timing.startFrame + 1, rawEnd);
        this.pm.emitChange('timing');
      });
      timingBox.querySelector('#lt-mode').addEventListener('change', (e) => {
        this.pm.pushHistory();
        for (const t of timingTargets) t.timing.playMode = e.target.value;
        this.pm.emitChange('timing');
      });
      timingBox.querySelector('#lt-speed').addEventListener('change', (e) => {
        this.pm.pushHistory();
        const nextSpeed = Math.max(0.1, Number(e.target.value) || 1);
        for (const t of timingTargets) t.timing.speed = nextSpeed;
        this.pm.emitChange('timing');
      });
    }

    container.scrollTop = prevScroll;
    this._layersScrollTop = prevScroll;
  }

  _openRenameSheet(layer) {
    this._openModal(`Renomear Camada`, (body) => {
      body.innerHTML = `
        <label class="field-stack">
          <span class="field-label">Novo nome</span>
          <input type="text" class="mvs-input" id="rename-layer-inp" value="${this._esc(layer.name)}" />
        </label>
        <button type="button" class="mvs-btn mvs-btn-primary" id="rename-layer-save">Salvar Nome</button>
      `;
      body.querySelector('#rename-layer-save').addEventListener('click', () => {
        this.pm.pushHistory();
        this.pm.layerManager.renameLayer(layer.id, body.querySelector('#rename-layer-inp').value);
        this._closeModal();
        this.pm.emitChange('rename');
      });
    });
  }

  // ==================== PROJECT, BACKGROUND & STUDIO PREFERENCES PANEL ====================
  _renderProjectPanel() {
    const container = this.panels.project;
    const cfg = this.pm.config;
    const bg = this.pm.backgroundManager.state;
    const frame = Math.round(this.pm.currentFrame);

    container.innerHTML = `
      <div class="panel-section">
        <div class="panel-section-header">
          <span class="panel-section-title">Composição e Tempo</span>
          <button type="button" class="mvs-chip-btn" id="btn-swap-orient">Inverter Orientação</button>
        </div>
        <div class="bez-presets" style="margin-bottom:10px;">
          <button type="button" class="mvs-chip-btn" data-ratio="1080x1920">9:16 Vertical</button>
          <button type="button" class="mvs-chip-btn" data-ratio="1080x1080">1:1 Quadrado</button>
          <button type="button" class="mvs-chip-btn" data-ratio="1920x1080">16:9 Horizontal</button>
          <button type="button" class="mvs-chip-btn" data-ratio="1080x1350">4:5 Retrato</button>
        </div>
        <div class="mvs-grid-2">
          <label class="field-stack"><span class="field-label">Largura (px)</span>
            <input type="number" class="mvs-input" id="cfg-width" value="${cfg.width}" />
          </label>
          <label class="field-stack"><span class="field-label">Altura (px)</span>
            <input type="number" class="mvs-input" id="cfg-height" value="${cfg.height}" />
          </label>
          <label class="field-stack"><span class="field-label">FPS</span>
            <select class="mvs-select" id="cfg-fps">
              <option value="24" ${cfg.fps === 24 ? 'selected' : ''}>24 fps</option>
              <option value="30" ${cfg.fps === 30 ? 'selected' : ''}>30 fps</option>
              <option value="60" ${cfg.fps === 60 ? 'selected' : ''}>60 fps</option>
            </select>
          </label>
          <label class="field-stack"><span class="field-label">Duração (segundos)</span>
            <input type="number" step="0.1" min="0.5" class="mvs-input" id="cfg-dur" value="${((cfg.endFrame - cfg.startFrame) / cfg.fps).toFixed(2)}" />
          </label>
          <label class="field-stack"><span class="field-label">Frame Inicial</span>
            <input type="number" min="0" class="mvs-input" id="cfg-start" value="${cfg.startFrame}" />
          </label>
          <label class="field-stack"><span class="field-label">Frame Final</span>
            <input type="number" min="1" class="mvs-input" id="cfg-end" value="${cfg.endFrame}" />
          </label>
        </div>
      </div>

      <div class="panel-section">
        <div class="panel-section-header">
          <span class="panel-section-title">Fundo da Tela</span>
          <button type="button" class="mvs-chip-btn ${bg.locked ? 'active' : ''}" id="bg-lock">${bg.locked ? 'Bloqueado' : 'Desbloqueado'}</button>
        </div>
        <div class="mvs-grid-2" style="margin-bottom:8px;">
          <label class="field-stack"><span class="field-label">Tipo de Fundo</span>
            <select class="mvs-select" id="bg-mode">
              <option value="solid" ${bg.mode === 'solid' ? 'selected' : ''}>Cor Sólida</option>
              <option value="gradient" ${bg.mode === 'gradient' ? 'selected' : ''}>Gradiente</option>
              <option value="transparent" ${bg.mode === 'transparent' ? 'selected' : ''}>Transparente</option>
              <option value="image" ${bg.mode === 'image' ? 'selected' : ''}>Imagem</option>
            </select>
          </label>
          <label class="field-stack"><span class="field-label">Cor Base</span>
            <div style="display:flex; gap:6px; align-items:center;">
              <input type="color" class="mvs-color-input" id="bg-color" value="${parseColorToRgb(bg.color).hex}" />
              <input type="text" class="mvs-input tabular-nums" style="flex:1; min-width:0;" id="bg-color-text" value="${this._esc(bg.color)}" placeholder="#090d16" spellcheck="false" autocomplete="off" />
              <button type="button" class="kf-toggle-btn" id="bg-kf-color" title="Keyframe Cor do Fundo">◆</button>
            </div>
          </label>
        </div>
        ${
          bg.mode === 'gradient'
            ? `<div class="mvs-grid-2" style="margin-bottom:8px;">
                <label class="field-stack"><span class="field-label">Tipo Gradiente</span>
                  <select class="mvs-select" id="bg-grad-type">
                    <option value="linear" ${bg.gradientType === 'linear' ? 'selected' : ''}>Linear</option>
                    <option value="radial" ${bg.gradientType === 'radial' ? 'selected' : ''}>Radial</option>
                  </select>
                </label>
                <label class="field-stack"><span class="field-label">Ângulo (°)</span>
                  <div style="display:flex; gap:6px;">
                    <input type="number" class="mvs-input" style="flex:1;" id="bg-grad-angle" value="${bg.gradientAngle}" />
                    <button type="button" class="kf-toggle-btn" id="bg-kf-angle" title="Keyframe Ângulo do Fundo">◆</button>
                  </div>
                </label>
              </div>
              <div class="bg-stops-grid">
                <div class="bg-stop-pair">
                  <input type="color" class="mvs-color-input" id="bg-stop-0" value="${parseColorToRgb(bg.gradientStops[0]?.color || '#1e293b').hex}" />
                  <input type="text" class="mvs-input tabular-nums" id="bg-stop-0-text" value="${this._esc(bg.gradientStops[0]?.color || '#1e293b')}" placeholder="#1e293b" spellcheck="false" autocomplete="off" />
                </div>
                <div class="bg-stop-pair">
                  <input type="color" class="mvs-color-input" id="bg-stop-1" value="${parseColorToRgb(bg.gradientStops[1]?.color || '#090d16').hex}" />
                  <input type="text" class="mvs-input tabular-nums" id="bg-stop-1-text" value="${this._esc(bg.gradientStops[1]?.color || '#090d16')}" placeholder="#090d16" spellcheck="false" autocomplete="off" />
                </div>
              </div>
              <div style="display:flex; justify-content:flex-end; margin-bottom:8px;">
                <button type="button" class="mvs-chip-btn" id="bg-kf-stops">◆ Keyframe Gradiente</button>
              </div>`
            : ''
        }
        ${
          bg.mode === 'image'
            ? `<div style="margin-bottom:8px;">
                <input type="file" accept="image/*" id="bg-image-file" class="mvs-input" style="width:100%;" />
              </div>`
            : ''
        }
        <div style="display:flex; flex-direction:column; gap:6px;">
          <label style="display:flex; align-items:center; gap:8px; font-size:12px;">
            <input type="checkbox" id="bg-hide-export" ${bg.hideOnExport ? 'checked' : ''} /> Ocultar fundo na exportação
          </label>
          <label style="display:flex; align-items:center; gap:8px; font-size:12px;">
            <input type="checkbox" id="bg-exp-alpha" ${bg.exportTransparent ? 'checked' : ''} /> Exportar com transparência (quando suportado)
          </label>
        </div>
      </div>

      <div class="panel-section">
        <div class="panel-section-header">
          <span class="panel-section-title">Preferências do Estúdio</span>
        </div>
        <div class="field-stack" style="margin-bottom:10px;">
          <span class="field-label">Tema da Interface</span>
          <div class="mvs-theme-segmented" role="group" aria-label="Tema da Interface">
            <button type="button" class="mvs-theme-opt ${this.getTheme() === 'light' ? 'active' : ''}" data-set-theme="light">Claro · Creme</button>
            <button type="button" class="mvs-theme-opt ${this.getTheme() === 'dark' ? 'active' : ''}" data-set-theme="dark">Escuro · Creme</button>
          </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          <label style="display:flex; align-items:center; gap:8px; font-size:12px;">
            <input type="checkbox" id="pref-autokey" ${this.pm.autoKey ? 'checked' : ''} /> Criar keyframe automaticamente ao editar
          </label>
          <label style="display:flex; align-items:center; gap:8px; font-size:12px;">
            <input type="checkbox" id="pref-snap" ${this.timeline.snapToFrames ? 'checked' : ''} /> Snap nos frames da Timeline
          </label>
          <label class="field-stack"><span class="field-label">Unidade da Timeline</span>
            <select class="mvs-select" id="pref-tl-unit">
              <option value="frames" ${this.timeline.timeUnit === 'frames' ? 'selected' : ''}>Frames</option>
              <option value="seconds" ${this.timeline.timeUnit === 'seconds' ? 'selected' : ''}>Segundos</option>
            </select>
          </label>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-ratio]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [w, h] = btn.getAttribute('data-ratio').split('x').map(Number);
        this.pm.updateConfig({ width: w, height: h });
        this.fitCanvasToViewport();
      });
    });

    container.querySelector('#btn-swap-orient').addEventListener('click', () => {
      this.pm.updateConfig({ width: cfg.height, height: cfg.width });
      this.fitCanvasToViewport();
    });

    container.querySelector('#cfg-width').addEventListener('change', (e) => {
      this.pm.updateConfig({ width: Math.max(64, Number(e.target.value) || 1080) });
      this.fitCanvasToViewport();
    });
    container.querySelector('#cfg-height').addEventListener('change', (e) => {
      this.pm.updateConfig({ height: Math.max(64, Number(e.target.value) || 1920) });
      this.fitCanvasToViewport();
    });
    container.querySelector('#cfg-fps').addEventListener('change', (e) => {
      this.pm.updateConfig({ fps: Number(e.target.value) || 60 });
    });
    container.querySelector('#cfg-dur').addEventListener('change', (e) => {
      const dur = Math.max(0.2, Number(e.target.value) || 3);
      this.pm.updateConfig({ endFrame: cfg.startFrame + Math.round(dur * cfg.fps) });
    });
    container.querySelector('#cfg-start').addEventListener('change', (e) => {
      this.pm.updateConfig({ startFrame: Math.max(0, Number(e.target.value) || 0) });
    });
    container.querySelector('#cfg-end').addEventListener('change', (e) => {
      this.pm.updateConfig({ endFrame: Math.max(cfg.startFrame + 1, Number(e.target.value) || 180) });
    });

    // Background handlers
    container.querySelector('#bg-lock').addEventListener('click', () => {
      this.pm.backgroundManager.setProperty('locked', !bg.locked);
      this._renderProjectPanel();
    });
    container.querySelector('#bg-mode').addEventListener('change', (e) => {
      this.pm.pushHistory();
      this.pm.backgroundManager.setProperty('mode', e.target.value);
      this.pm.emitChange('bg');
    });
    const setBgKeyframe = (propId, val, oldVal) => {
      const kfs = this.pm.keyframeEngine.getKeyframesForProperty(BACKGROUND_OBJECT_ID, propId);
      if (kfs.length === 0 && frame > cfg.startFrame && oldVal !== undefined && JSON.stringify(oldVal) !== JSON.stringify(val)) {
        this.pm.keyframeEngine.setKeyframe({
          objectId: BACKGROUND_OBJECT_ID,
          propertyId: propId,
          frame: cfg.startFrame,
          fps: cfg.fps,
          value: oldVal,
        });
      }
      this.pm.keyframeEngine.setKeyframe({
        objectId: BACKGROUND_OBJECT_ID,
        propertyId: propId,
        frame,
        fps: cfg.fps,
        value: val,
      });
    };

    const bgColorInp = container.querySelector('#bg-color');
    const bgColorText = container.querySelector('#bg-color-text');
    bgColorInp.addEventListener('pointerdown', () => this.pm.pushHistory());
    bgColorInp.addEventListener('input', (e) => {
      bgColorText.value = e.target.value;
      this.pm.backgroundManager.setProperty('color', e.target.value);
      this.renderer.renderFrame(this.pm.currentFrame, true);
    });
    bgColorInp.addEventListener('change', (e) => {
      const oldColor = bg.color;
      bgColorText.value = e.target.value;
      this.pm.backgroundManager.setProperty('color', e.target.value);
      if (this.pm.autoKey) setBgKeyframe('bgColor', e.target.value, oldColor);
      this.pm.emitChange('bg');
    });
    bgColorText.addEventListener('input', () => {
      const norm = normalizePastedColor(bgColorText.value, false);
      if (!norm.valid) return;
      bgColorInp.value = norm.hex;
      this.pm.backgroundManager.setProperty('color', norm.value);
      this.renderer.renderFrame(this.pm.currentFrame, true);
    });
    bgColorText.addEventListener('change', () => {
      const norm = normalizePastedColor(bgColorText.value, false);
      if (!norm.valid) {
        bgColorText.value = bg.color || bgColorInp.value;
        return;
      }
      this.pm.pushHistory();
      const oldColor = bg.color;
      bgColorInp.value = norm.hex;
      bgColorText.value = norm.value;
      this.pm.backgroundManager.setProperty('color', norm.value);
      if (this.pm.autoKey) setBgKeyframe('bgColor', norm.value, oldColor);
      this.pm.emitChange('bg');
    });
    container.querySelector('#bg-kf-color').addEventListener('click', () => {
      this.pm.pushHistory();
      const norm = normalizePastedColor(bgColorText.value, false);
      const colorVal = norm.valid ? norm.value : bgColorInp.value;
      setBgKeyframe('bgColor', colorVal, bg.color);
      this.pm.emitChange('bg-kf');
    });
    container.querySelector('#bg-grad-type')?.addEventListener('change', (e) => {
      this.pm.backgroundManager.setProperty('gradientType', e.target.value);
      this.pm.emitChange('bg');
    });
    container.querySelector('#bg-grad-angle')?.addEventListener('change', (e) => {
      this.pm.pushHistory();
      const oldAngle = bg.gradientAngle;
      const newAngle = Number(e.target.value) || 0;
      this.pm.backgroundManager.setProperty('gradientAngle', newAngle);
      if (this.pm.autoKey) setBgKeyframe('bgGradientAngle', newAngle, oldAngle);
      this.pm.emitChange('bg');
    });
    container.querySelector('#bg-kf-angle')?.addEventListener('click', () => {
      this.pm.pushHistory();
      setBgKeyframe('bgGradientAngle', Number(container.querySelector('#bg-grad-angle').value) || 0, bg.gradientAngle);
      this.pm.emitChange('bg-kf');
    });
    const bgStop0 = container.querySelector('#bg-stop-0');
    const bgStop0Text = container.querySelector('#bg-stop-0-text');
    const bgStop1 = container.querySelector('#bg-stop-1');
    const bgStop1Text = container.querySelector('#bg-stop-1-text');
    const getBgStopValues = () => {
      const n0 = normalizePastedColor(bgStop0Text?.value || '', false);
      const n1 = normalizePastedColor(bgStop1Text?.value || '', false);
      const c0 = n0.valid ? n0.value : (bgStop0?.value || '#1e293b');
      const c1 = n1.valid ? n1.value : (bgStop1?.value || '#090d16');
      return [{ offset: 0, color: c0, opacity: 1 }, { offset: 100, color: c1, opacity: 1 }];
    };
    const previewBgStops = () => {
      this.pm.backgroundManager.setProperty('gradientStops', getBgStopValues());
      this.renderer.renderFrame(this.pm.currentFrame, true);
    };
    const syncBgStops = (addKf = false) => {
      const oldStops = bg.gradientStops;
      const stops = getBgStopValues();
      this.pm.backgroundManager.setProperty('gradientStops', stops);
      if (addKf || this.pm.autoKey) {
        setBgKeyframe('bgGradientStops', stops, oldStops);
      }
      this.pm.emitChange('bg');
    };
    bgStop0?.addEventListener('pointerdown', () => this.pm.pushHistory());
    bgStop0?.addEventListener('input', () => {
      if (bgStop0Text) bgStop0Text.value = bgStop0.value;
      previewBgStops();
    });
    bgStop0?.addEventListener('change', () => {
      if (bgStop0Text) bgStop0Text.value = bgStop0.value;
      syncBgStops(false);
    });
    bgStop1?.addEventListener('pointerdown', () => this.pm.pushHistory());
    bgStop1?.addEventListener('input', () => {
      if (bgStop1Text) bgStop1Text.value = bgStop1.value;
      previewBgStops();
    });
    bgStop1?.addEventListener('change', () => {
      if (bgStop1Text) bgStop1Text.value = bgStop1.value;
      syncBgStops(false);
    });
    bgStop0Text?.addEventListener('input', () => {
      const norm = normalizePastedColor(bgStop0Text.value, false);
      if (!norm.valid) return;
      if (bgStop0) bgStop0.value = norm.hex;
      previewBgStops();
    });
    bgStop0Text?.addEventListener('change', () => {
      const norm = normalizePastedColor(bgStop0Text.value, false);
      if (!norm.valid) {
        bgStop0Text.value = bg.gradientStops[0]?.color || bgStop0?.value || '#1e293b';
        return;
      }
      this.pm.pushHistory();
      if (bgStop0) bgStop0.value = norm.hex;
      bgStop0Text.value = norm.value;
      syncBgStops(false);
    });
    bgStop1Text?.addEventListener('input', () => {
      const norm = normalizePastedColor(bgStop1Text.value, false);
      if (!norm.valid) return;
      if (bgStop1) bgStop1.value = norm.hex;
      previewBgStops();
    });
    bgStop1Text?.addEventListener('change', () => {
      const norm = normalizePastedColor(bgStop1Text.value, false);
      if (!norm.valid) {
        bgStop1Text.value = bg.gradientStops[1]?.color || bgStop1?.value || '#090d16';
        return;
      }
      this.pm.pushHistory();
      if (bgStop1) bgStop1.value = norm.hex;
      bgStop1Text.value = norm.value;
      syncBgStops(false);
    });
    container.querySelector('#bg-kf-stops')?.addEventListener('click', () => {
      this.pm.pushHistory();
      syncBgStops(true);
      this.showToast('Keyframe de gradiente do fundo criado');
    });
    container.querySelector('#bg-image-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        this.pm.backgroundManager.setProperty('imageDataUrl', reader.result);
        this.pm.emitChange('bg');
      };
      reader.readAsDataURL(file);
    });
    container.querySelector('#bg-hide-export').addEventListener('change', (e) => {
      this.pm.backgroundManager.setProperty('hideOnExport', e.target.checked);
    });
    container.querySelector('#bg-exp-alpha').addEventListener('change', (e) => {
      this.pm.backgroundManager.setProperty('exportTransparent', e.target.checked);
    });

    // Studio preferences
    container.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetTheme = btn.getAttribute('data-set-theme');
        if (targetTheme && targetTheme !== this.getTheme()) {
          this.setTheme(targetTheme);
        }
      });
    });
    container.querySelector('#pref-autokey')?.addEventListener('change', (e) => {
      this.pm.autoKey = e.target.checked;
      this.timeline.render();
    });
    container.querySelector('#pref-snap')?.addEventListener('change', (e) => {
      this.timeline.snapToFrames = e.target.checked;
      this.timeline.render();
    });
    container.querySelector('#pref-tl-unit')?.addEventListener('change', (e) => {
      this.timeline.timeUnit = e.target.value;
      this.timeline.render();
    });
  }

  // ==================== MODALS: CURVE, IMPORT, EXPORT, PROJECTS ====================
  _bindModal() {
    document.getElementById('mvs-modal-close').addEventListener('click', () => this._closeModal());
    this.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.modalBackdrop) this._closeModal();
    });
  }

  _openModal(title, renderFn) {
    this.modalTitle.textContent = title;
    this.modalBody.innerHTML = '';
    this.modalBackdrop.hidden = false;
    renderFn(this.modalBody);
  }

  _closeModal() {
    this.bezierEditor.destroy();
    this.modalBackdrop.hidden = true;
  }

  openCurveEditorModal(targetKf = null) {
    let kf = targetKf;
    if (!kf) {
      const firstId = [...this.pm.keyframeEngine.selectedIds][0];
      kf = firstId ? this.pm.keyframeEngine.getKeyframeById(firstId) : null;
    }
    if (!kf) {
      this.showToast('Selecione um keyframe na Timeline para editar a curva');
      return;
    }
    this._openModal(`Curva de Interpolação · Frame ${kf.frame}`, (body) => {
      const mount = document.createElement('div');
      body.appendChild(mount);
      this.bezierEditor.onApply = (mode, bezier) => {
        this.pm.keyframeEngine.updateKeyframeMeta(kf.id, { interpolation: mode, bezier }, this.pm.config.fps);
        this.renderer.renderFrame(this.pm.currentFrame, true);
      };
      this.bezierEditor.mount(mount);
      this.bezierEditor.setState(kf.interpolation, kf.bezier);
    });
  }

  openImportModal() {
    this._openModal('Importar SVG, JSON ou XML', (body) => {
      let loadedFileContent = null;
      let loadedFileName = '';

      body.innerHTML = `
        <div class="mvs-notice">
          Importe arquivos SVG (preservando grupos, caminhos, gradientes, estilos e filtros sem rasterizar), XML ou Projetos JSON nativos. Scripts embutidos são removidos automaticamente.
        </div>
        <label class="field-stack">
          <span class="field-label">Selecionar arquivo (.svg, .json, .xml)</span>
          <input type="file" accept=".svg,.json,.xml,image/svg+xml,application/json,text/xml,application/xml,text/plain" id="imp-file" class="mvs-input" />
        </label>
        <div class="mvs-notice" id="imp-status" hidden></div>
        <label class="field-stack">
          <span class="field-label">Ou colar código SVG / JSON / XML</span>
          <textarea id="imp-text" class="mvs-textarea" rows="6" placeholder="<svg ...> ou { ... }"></textarea>
        </label>
        <div class="mvs-grid-2">
          <button type="button" class="mvs-btn" id="imp-merge-svg">Adicionar SVG ao Projeto</button>
          <button type="button" class="mvs-btn mvs-btn-primary" id="imp-load-btn">Importar</button>
        </div>
      `;

      const statusEl = body.querySelector('#imp-status');
      const textArea = body.querySelector('#imp-text');
      const fileInp = body.querySelector('#imp-file');

      const setStatus = (msg, isWarn = false) => {
        statusEl.hidden = false;
        statusEl.className = `mvs-notice ${isWarn ? 'warn' : ''}`;
        statusEl.textContent = msg;
      };

      const handleContent = (rawText, mergeMode = false) => {
        const trimmed = String(rawText || '').replace(/^\uFEFF/, '').trim();
        if (!trimmed) {
          setStatus('Selecione um arquivo ou cole o código SVG, JSON ou XML antes de importar.', true);
          return;
        }
        try {
          if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            const parsed = this.pm.jsonSerializer.parseProjectJSON(trimmed);
            this.pm.loadProjectObject(parsed);
            this.renderer._nodeCache.clear();
            this.renderer._lastStateCache.clear();
            this.fitCanvasToViewport();
            this._closeModal();
            this.showToast('Projeto JSON importado');
            return;
          }

          // Detect <mvs-project> XML vs SVG
          const isMvsXml = /<mvs-project[\s>]/i.test(trimmed);
          if (isMvsXml) {
            const xmlDoc = this.pm.xmlParser.parse(trimmed, 'text/xml');
            const parsed = this.pm.jsonSerializer.parseProjectXML(xmlDoc);
            if (!parsed) throw new Error('Estrutura XML do projeto inválida.');
            this.pm.loadProjectObject(parsed);
            this.renderer._nodeCache.clear();
            this.renderer._lastStateCache.clear();
            this.fitCanvasToViewport();
            this._closeModal();
            this.showToast('Projeto XML importado');
            return;
          }

          // SVG or XML containing <svg>
          const hasSvgTag = /<svg[\s>]/i.test(trimmed);
          if (hasSvgTag) {
            const res = this.pm.svgImporter.importSVGString(trimmed);
            this.pm.pushHistory();

            if (!mergeMode) {
              this.pm.layerManager.clear();
              this.pm.keyframeEngine.clear();
              this.pm.config.width = res.viewBox.width;
              this.pm.config.height = res.viewBox.height;
              if (loadedFileName) {
                this.pm.config.name = loadedFileName.replace(/\.(svg|xml)$/i, '');
              }
              for (const l of res.layers) {
                this.pm.layerManager.layers.push(l);
              }
              if (res.layers[0]) this.pm.layerManager.selectOnly(res.layers[0].id);
            } else {
              // Auto-fit imported SVG into a centered group if dimensions differ noticeably
              const cw = this.pm.config.width;
              const ch = this.pm.config.height;
              const vw = res.viewBox.width || cw;
              const vh = res.viewBox.height || ch;
              const targetScale = Math.min((cw * 0.65) / vw, (ch * 0.65) / vh);
              const needsFit = targetScale > 1.5 || targetScale < 0.65;

              const groupLayer = this.pm.layerManager.createLayer({
                name: loadedFileName ? loadedFileName.replace(/\.(svg|xml)$/i, '') : 'SVG Importado',
                type: 'group',
                props: needsFit
                  ? {
                      transformOriginX: 0,
                      transformOriginY: 0,
                      scaleX: Math.round(targetScale * 1000) / 1000,
                      scaleY: Math.round(targetScale * 1000) / 1000,
                      translateX: Math.round((cw - vw * targetScale) / 2),
                      translateY: Math.round((ch - vh * targetScale) / 2),
                    }
                  : {},
                children: res.layers,
              });
              this.pm.layerManager.layers.push(groupLayer);
              this.pm.layerManager.selectOnly(groupLayer.id);
            }

            this.renderer._nodeCache.clear();
            this.renderer._lastStateCache.clear();
            this.pm.emitChange('import-svg');
            this.fitCanvasToViewport();
            this._closeModal();

            const missingList = res.missingFonts || [];
            const warnList = res.warnings || [];
            if (missingList.length > 0) {
              const firstText = res.layers.find((l) => l.type === 'text') || res.layers[0];
              if (firstText) this.pm.layerManager.selectOnly(firstText.id);
              this._selectDockTab('text');
              this.refreshAll();
              this.showToast(`SVG importado (${res.layers.length} camada(s)). Fonte ausente: ${missingList.join(', ')}`);
            } else if (warnList.length > 0) {
              this.showToast(`SVG importado com ${warnList.length} aviso(s) de compatibilidade`);
            } else {
              this.showToast(`SVG importado (${res.layers.length} camada(s) vetorial)`);
            }
            return;
          }

          throw new Error('Formato não reconhecido. Use um arquivo .svg, .json ou .xml válido.');
        } catch (err) {
          const msg = err?.message || 'Erro ao importar arquivo.';
          setStatus(msg, true);
          this.showToast(msg);
        }
      };

      fileInp.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        loadedFileName = file.name || '';
        const reader = new FileReader();
        reader.onload = () => {
          loadedFileContent = String(reader.result || '');
          // Preview in textarea without hanging mobile browsers on multi-megabyte files
          textArea.value = loadedFileContent.length > 120000
            ? loadedFileContent.slice(0, 120000)
            : loadedFileContent;
          const kb = (file.size / 1024).toFixed(1);
          setStatus(`Arquivo pronto: ${file.name} (${kb} KB). Toque em "Importar" ou "Adicionar SVG ao Projeto".`);
        };
        reader.onerror = () => {
          setStatus('Não foi possível ler o arquivo selecionado.', true);
        };
        reader.readAsText(file);
      });

      textArea.addEventListener('input', () => {
        loadedFileContent = null;
      });

      body.querySelector('#imp-load-btn').addEventListener('click', () => {
        handleContent(loadedFileContent !== null ? loadedFileContent : textArea.value, false);
      });
      body.querySelector('#imp-merge-svg').addEventListener('click', () => {
        handleContent(loadedFileContent !== null ? loadedFileContent : textArea.value, true);
      });
    });
  }

  async openExportModal() {
    this._openModal('Exportar Vídeo e Projeto', async (body) => {
      const caps = await this.exporter.detectCapabilities('1080p', 60);
      const mp4Ok = caps.webCodecsAvc || caps.mediaRecorderMp4;

      body.innerHTML = `
        <div class="mvs-notice ${mp4Ok ? '' : 'warn'}" id="exp-cap-notice">
          ${
            mp4Ok
              ? `Codificador MP4 (H.264) nativo detectado (${caps.webCodecsAvc ? 'WebCodecs VideoEncoder' : 'MediaRecorder MP4'}). Renderização determinística quadro a quadro.`
              : `Este navegador não possui codificador MP4 (H.264) nativo via WebCodecs/MediaRecorder. Selecione WebM ou Sequência de Imagens PNG (.zip) para exportar sem perda de qualidade.`
          }
        </div>
        <div class="mvs-grid-2">
          <label class="field-stack"><span class="field-label">Formato</span>
            <select class="mvs-select" id="exp-format">
              <option value="mp4" ${mp4Ok ? 'selected' : ''}>Vídeo MP4 (H.264)</option>
              <option value="webm" ${!mp4Ok && caps.mediaRecorderWebm ? 'selected' : ''}>Vídeo WebM (VP9/VP8)</option>
              <option value="png-seq">Sequência PNG (.zip)</option>
              <option value="png">Imagem PNG (Frame Atual)</option>
              <option value="svg">SVG Vetorial</option>
              <option value="xml">XML Projeto</option>
              <option value="json">JSON Nativo</option>
            </select>
          </label>
          <label class="field-stack"><span class="field-label">Resolução</span>
            <select class="mvs-select" id="exp-res">
              <option value="720p">720p</option>
              <option value="1080p" selected>1080p (Full HD)</option>
              <option value="1440p">1440p (2K)</option>
              <option value="4k">4K (2160p)</option>
            </select>
          </label>
          <label class="field-stack"><span class="field-label">Taxa de Quadros</span>
            <select class="mvs-select" id="exp-fps">
              <option value="30">30 FPS</option>
              <option value="60" selected>60 FPS Reais</option>
            </select>
          </label>
          <label class="field-stack"><span class="field-label">Bitrate (Mbps)</span>
            <input type="number" min="2" max="50" value="12" id="exp-bitrate" class="mvs-input" />
          </label>
        </div>

        <label style="display:flex; align-items:center; gap:8px; font-size:12px;">
          <input type="checkbox" id="exp-transparent" ${this.pm.backgroundManager.state.exportTransparent ? 'checked' : ''} />
          Fundo transparente (PNG / WebM / SVG)
        </label>

        <div id="exp-progress-wrap" hidden>
          <div class="mvs-progress-bar"><div class="mvs-progress-fill" id="exp-progress-fill"></div></div>
          <div style="display:flex; justify-content:space-between; font-size:11px; margin-top:6px; color:var(--text-secondary);" class="tabular-nums">
            <span id="exp-progress-text">0 / 0 frames</span>
            <span id="exp-eta-text">Estimando...</span>
          </div>
        </div>

        <div class="mvs-grid-2">
          <button type="button" class="mvs-btn" id="exp-cancel-btn" disabled>Cancelar</button>
          <button type="button" class="mvs-btn mvs-btn-primary" id="exp-start-btn">Iniciar Exportação</button>
        </div>
      `;

      const startBtn = body.querySelector('#exp-start-btn');
      const cancelBtn = body.querySelector('#exp-cancel-btn');
      const progWrap = body.querySelector('#exp-progress-wrap');
      const progFill = body.querySelector('#exp-progress-fill');
      const progText = body.querySelector('#exp-progress-text');
      const etaText = body.querySelector('#exp-eta-text');

      cancelBtn.addEventListener('click', () => {
        this.exporter.cancel();
        cancelBtn.disabled = true;
      });

      startBtn.addEventListener('click', async () => {
        const format = body.querySelector('#exp-format').value;
        const resolution = body.querySelector('#exp-res').value;
        const fps = Number(body.querySelector('#exp-fps').value) || 60;
        const bitrateMbps = Number(body.querySelector('#exp-bitrate').value) || 12;
        const transparent = body.querySelector('#exp-transparent').checked;
        const safeName = (this.pm.config.name || 'projeto').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();

        try {
          if (format === 'json') {
            const json = this.pm.jsonSerializer.serializeProject({
              config: this.pm.config,
              background: this.pm.backgroundManager.serialize(),
              layers: this.pm.layerManager.serialize(),
              keyframes: this.pm.keyframeEngine.serialize(),
            });
            this.exporter.downloadBlob(new Blob([json], { type: 'application/json' }), `${safeName}.mvs.json`);
            this.showToast('JSON exportado');
            return;
          }
          if (format === 'xml') {
            const xml = this.pm.jsonSerializer.serializeProjectXML({
              config: this.pm.config,
              background: this.pm.backgroundManager.serialize(),
              layers: this.pm.layerManager.serialize(),
              keyframes: this.pm.keyframeEngine.serialize(),
            });
            this.exporter.downloadBlob(new Blob([xml], { type: 'application/xml' }), `${safeName}.mvs.xml`);
            this.showToast('XML exportado');
            return;
          }
          if (format === 'svg') {
            const svg = this.renderer.buildStandaloneSVG(this.pm.currentFrame, { includeBackground: !transparent });
            this.exporter.downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${safeName}.svg`);
            this.showToast('SVG exportado');
            return;
          }
          if (format === 'png') {
            const blob = await this.exporter.exportSinglePNG({ resolution, transparent });
            this.exporter.downloadBlob(blob, `${safeName}_f${Math.round(this.pm.currentFrame)}.png`);
            this.showToast('PNG exportado');
            return;
          }

          startBtn.disabled = true;
          cancelBtn.disabled = false;
          progWrap.hidden = false;

          const onProgress = ({ current, total, etaSeconds }) => {
            const pct = Math.round((current / total) * 100);
            progFill.style.width = `${pct}%`;
            progText.textContent = `${current} / ${total} frames (${pct}%)`;
            etaText.textContent = `Restante: ${etaSeconds.toFixed(1)}s`;
          };

          if (format === 'png-seq') {
            const zipBlob = await this.exporter.exportPNGSequenceZip({ resolution, fps, transparent, onProgress });
            this.exporter.downloadBlob(zipBlob, `${safeName}_png_${fps}fps.zip`);
            this.showToast('Sequência PNG (.zip) exportada');
          } else {
            const videoBlob = await this.exporter.exportVideo({ format, resolution, fps, bitrateMbps, transparent, onProgress });
            this.exporter.downloadBlob(videoBlob, `${safeName}_${resolution}_${fps}fps.${format}`);
            this.showToast(`Vídeo ${format.toUpperCase()} exportado!`);
          }
        } catch (err) {
          this.showToast(err.message || 'Erro na exportação');
        } finally {
          startBtn.disabled = false;
          cancelBtn.disabled = true;
        }
      });
    });
  }

  async openProjectsModal() {
    this._openModal('Projetos e Recuperação (Navegador)', async (body) => {
      body.innerHTML = `
        <button type="button" class="mvs-btn mvs-btn-primary" id="proj-save-now">Salvar Projeto Atual no Navegador</button>
        <div class="mvs-grid-2">
          <button type="button" class="mvs-btn" id="proj-new">Novo Projeto</button>
          <button type="button" class="mvs-btn" id="proj-demo">Carregar Projeto Demo</button>
        </div>
        <div class="field-label">Projetos salvos automaticamente neste dispositivo</div>
        <div id="proj-saved-list" style="display:flex; flex-direction:column; gap:8px;">Carregando...</div>
      `;

      const renderSavedList = async () => {
        const listEl = body.querySelector('#proj-saved-list');
        try {
          const items = await this.pm.storageManager.listProjects();
          if (!items.length) {
            listEl.innerHTML = `<div class="mvs-notice">Nenhum projeto salvo ainda.</div>`;
            return;
          }
          listEl.innerHTML = '';
          for (const item of items) {
            const card = document.createElement('div');
            card.className = 'prop-row';
            card.style.flexDirection = 'row';
            card.style.alignItems = 'center';
            card.style.justifyContent = 'space-between';
            const dateStr = new Date(item.updatedAt).toLocaleString();
            const isActive = item.id === this.pm.projectId;
            card.innerHTML = `
              <div style="min-width:0;">
                <div style="font-weight:600; font-size:13px;">${this._esc(item.name)}${isActive ? ' · Atual' : ''}</div>
                <div class="field-label">${dateStr}</div>
              </div>
              <div style="display:flex; gap:6px;">
                <button type="button" class="mvs-chip-btn" data-load-id="${item.id}">Abrir</button>
                <button type="button" class="mvs-chip-btn mvs-btn-danger" data-del-id="${item.id}">✕</button>
              </div>
            `;
            card.querySelector('[data-load-id]').addEventListener('click', () => {
              const parsed = this.pm.jsonSerializer.parseProjectJSON(item.json);
              this.pm.projectId = item.id;
              this.pm.loadProjectObject(parsed);
              this._closeModal();
              this.fitCanvasToViewport();
              this.showToast('Projeto recuperado');
            });
            card.querySelector('[data-del-id]').addEventListener('click', async () => {
              await this.pm.storageManager.deleteProject(item.id);
              card.remove();
            });
            listEl.appendChild(card);
          }
        } catch {
          listEl.innerHTML = `<div class="mvs-notice warn">IndexedDB indisponível neste modo de navegação.</div>`;
        }
      };

      body.querySelector('#proj-save-now').addEventListener('click', async () => {
        try {
          await this.pm.saveNow();
          this.showToast('Projeto salvo no navegador');
          await renderSavedList();
        } catch {
          this.showToast('Erro ao salvar no navegador');
        }
      });

      body.querySelector('#proj-new').addEventListener('click', () => {
        this.pm.createNewProject();
        this._closeModal();
        this.fitCanvasToViewport();
      });
      body.querySelector('#proj-demo').addEventListener('click', () => {
        this.pm.loadDemoProject();
        this._closeModal();
        this.fitCanvasToViewport();
      });

      await renderSavedList();
    });
  }

  _esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
