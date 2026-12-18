/**
 * ProjectManager
 * Coordinates project configuration, Undo/Redo history, state snapshots,
 * and builds the rich Demo Project showcasing all core animation features.
 */

import { PropertyRegistry } from './property-registry.js';
import { InterpolationEngine } from './interpolation-engine.js';
import { KeyframeEngine } from './keyframe-engine.js';
import { LayerManager } from './layer-manager.js';
import { BackgroundManager, BACKGROUND_OBJECT_ID } from './background-manager.js';
import { XMLParser } from './xml-parser.js';
import { SVGImporter } from './svg-importer.js';
import { JSONSerializer } from './json-serializer.js';
import { StorageManager } from './storage-manager.js';

export class ProjectManager {
  constructor() {
    this.propertyRegistry = new PropertyRegistry();
    this.interpolationEngine = new InterpolationEngine();
    this.keyframeEngine = new KeyframeEngine(this.propertyRegistry, this.interpolationEngine);
    this.layerManager = new LayerManager(this.keyframeEngine);
    this.backgroundManager = new BackgroundManager(this.keyframeEngine);
    this.xmlParser = new XMLParser();
    this.svgImporter = new SVGImporter(this.xmlParser, this.layerManager);
    this.jsonSerializer = new JSONSerializer(this.propertyRegistry);
    this.storageManager = new StorageManager();

    this.projectId = 'active_project_default';
    this.config = {
      name: 'Pulso Vetorial Demo',
      width: 1080,
      height: 1920,
      aspectRatio: '9:16',
      fps: 60,
      startFrame: 0,
      endFrame: 180,
    };

    this.currentFrame = 0;
    this.autoKey = true;
    this.undoStack = [];
    this.redoStack = [];
    this._listeners = new Set();
    this._saveTimer = null;
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  emitChange(reason = 'update') {
    for (const fn of this._listeners) {
      fn(reason);
    }
    this.scheduleAutoSave();
  }

  getSnapshot() {
    return {
      config: { ...this.config },
      background: this.backgroundManager.serialize(),
      layers: this.layerManager.serialize(),
      keyframes: this.keyframeEngine.serialize(),
      selectedIds: [...this.layerManager.selectedIds],
      primarySelectedId: this.layerManager.primarySelectedId,
    };
  }

  restoreSnapshot(snap) {
    this.config = { ...snap.config };
    this.backgroundManager.deserialize(snap.background);
    this.layerManager.deserialize(snap.layers);
    this.keyframeEngine.deserialize(snap.keyframes, this.config.fps);
    this.layerManager.selectedIds = new Set(snap.selectedIds || []);
    this.layerManager.primarySelectedId = snap.primarySelectedId || null;
  }

  pushHistory() {
    this.undoStack.push(this.getSnapshot());
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.getSnapshot());
    const prev = this.undoStack.pop();
    this.restoreSnapshot(prev);
    this.emitChange('undo');
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.getSnapshot());
    const next = this.redoStack.pop();
    this.restoreSnapshot(next);
    this.emitChange('redo');
    return true;
  }

  hasObjectAnimation(layer) {
    if (!layer) return false;
    if (this.keyframeEngine.getKeyframesForObject(layer.id).length > 0) return true;
    if (layer.type === 'text') {
      const mode = layer.props?.textRevealMode;
      if (mode && mode !== 'none') return true;
      if (Number(layer.props?.textCharScatter || 0) !== 0) return true;
      if (Number(layer.props?.textCharRotateAmp || 0) !== 0) return true;
    }
    if (layer.timing?.playMode && layer.timing.playMode !== 'normal') return true;
    return false;
  }

  clearObjectAnimations(layers = null) {
    const selected = Array.isArray(layers) ? layers : this.layerManager.getSelectedLayers();
    const unlocked = selected.filter((l) => l && !l.locked);
    const lockedCount = selected.filter((l) => l && l.locked).length;
    const targets = unlocked.filter((l) => this.hasObjectAnimation(l));

    if (!targets.length) {
      return {
        clearedObjects: 0,
        removedKeyframes: 0,
        lockedCount,
        selectedCount: selected.length,
      };
    }

    this.pushHistory();
    let removedKeyframes = 0;

    for (const layer of targets) {
      removedKeyframes += this.keyframeEngine.getKeyframesForObject(layer.id).length;
      this.keyframeEngine.deleteKeyframesForObject(layer.id);
      if (layer.props) {
        if (layer.type === 'text') {
          layer.props.textRevealMode = 'none';
          layer.props.textRevealProgress = 100;
          layer.props.textCharScatter = 0;
          layer.props.textCharRotateAmp = 0;
          layer.props.textAnimReverse = 'false';
        }
        if (layer.props._lastShapePreset) {
          if (['wipe-reveal', 'iris-reveal', 'wipe-out'].includes(layer.props._lastShapePreset)) {
            layer.props.clipType = 'none';
            layer.props.maskSizeW = 100;
            layer.props.maskSizeH = 100;
          }
          if (layer.props._lastShapePreset === 'draw-stroke') {
            layer.props.pathDrawStart = 0;
            layer.props.pathDrawProgress = 100;
          }
          delete layer.props._lastShapePreset;
        }
        if (layer.props._lastStrokePreset || layer.props._strokePresetDashAuto) {
          layer.props.pathDrawStart = 0;
          layer.props.pathDrawProgress = 100;
          layer.props.strokeGlow = 0;
          if (layer.props._strokePresetDashAuto) {
            layer.props.strokeDasharray = '';
            layer.props.strokeDashoffset = 0;
            delete layer.props._strokePresetDashAuto;
          }
          delete layer.props._lastStrokePreset;
        }
      }
      if (layer.timing && layer.timing.playMode && layer.timing.playMode !== 'normal') {
        layer.timing.playMode = 'normal';
        layer.timing.repeatCount = 1;
        layer.timing.speed = 1;
      }
    }

    this.emitChange('clear-object-anim');
    return {
      clearedObjects: targets.length,
      removedKeyframes,
      lockedCount,
      selectedCount: selected.length,
    };
  }

  updateConfig(patch) {
    this.pushHistory();
    Object.assign(this.config, patch);
    if (patch.fps) {
      this.keyframeEngine.updateTimesForFps(this.config.fps);
    }
    this.config.endFrame = Math.max(this.config.startFrame + 1, this.config.endFrame);
    this.currentFrame = Math.max(this.config.startFrame, Math.min(this.config.endFrame, this.currentFrame));
    this.emitChange('config');
  }

  setFrame(frame) {
    const clean = Math.max(this.config.startFrame, Math.min(this.config.endFrame, frame));
    this.currentFrame = clean;
    for (const fn of this._listeners) fn('frame');
  }

  setFrameSilent(frame) {
    this.currentFrame = Math.max(this.config.startFrame, Math.min(this.config.endFrame, frame));
  }

  _serializeActiveJSON() {
    return this.jsonSerializer.serializeProject({
      config: this.config,
      background: this.backgroundManager.serialize(),
      layers: this.layerManager.serialize(),
      keyframes: this.keyframeEngine.serialize(),
    });
  }

  saveSyncBackup() {
    const json = this._serializeActiveJSON();
    return this.storageManager.saveSyncSnapshot(
      this.projectId,
      this.config.name,
      json,
      this.currentFrame
    );
  }

  async saveNow() {
    clearTimeout(this._saveTimer);
    const json = this._serializeActiveJSON();
    await this.storageManager.saveProject(
      this.projectId,
      this.config.name,
      json,
      this.currentFrame
    );
    return true;
  }

  scheduleAutoSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this.saveSyncBackup();
      this.saveNow().catch(() => {});
    }, 420);
  }

  async restoreLastSession() {
    try {
      const saved = await this.storageManager.getLatestSession();
      if (!saved || !saved.json) return false;
      const parsed = this.jsonSerializer.parseProjectJSON(saved.json);
      this.projectId = saved.id || this.projectId;
      this.config = { ...parsed.config };
      this.propertyRegistry.importCustomDefinitions(parsed.customProperties);
      this.backgroundManager.deserialize(parsed.background);
      this.layerManager.deserialize(parsed.layers);
      this.keyframeEngine.deserialize(parsed.keyframes, this.config.fps);
      const savedFrame = Number(saved.currentFrame);
      this.currentFrame = Number.isFinite(savedFrame)
        ? Math.max(this.config.startFrame, Math.min(this.config.endFrame, savedFrame))
        : this.config.startFrame;
      this.undoStack = [];
      this.redoStack = [];
      return true;
    } catch {
      return false;
    }
  }

  loadProjectObject(parsed) {
    this.pushHistory();
    this.config = { ...parsed.config };
    this.propertyRegistry.importCustomDefinitions(parsed.customProperties);
    this.backgroundManager.deserialize(parsed.background);
    this.layerManager.deserialize(parsed.layers);
    this.keyframeEngine.deserialize(parsed.keyframes, this.config.fps);
    this.currentFrame = this.config.startFrame;
    this.emitChange('load');
  }

  createNewProject() {
    this.pushHistory();
    this.projectId = `proj_${Date.now().toString(36)}`;
    this.config = {
      name: 'Novo Projeto Vetorial',
      width: 1080,
      height: 1920,
      aspectRatio: '9:16',
      fps: 60,
      startFrame: 0,
      endFrame: 180,
    };
    this.backgroundManager.reset();
    this.layerManager.clear();
    this.keyframeEngine.clear();
    this.layerManager.addLayer({ type: 'circle', name: 'Círculo Inicial' });
    this.currentFrame = 0;
    this.emitChange('new');
  }

  loadDemoProject() {
    this.projectId = 'demo_motion_vector_studio';
    this.config = {
      name: 'Pulso Vetorial Demo',
      width: 1080,
      height: 1920,
      aspectRatio: '9:16',
      fps: 60,
      startFrame: 0,
      endFrame: 180,
    };
    this.backgroundManager.reset();
    this.layerManager.clear();
    this.keyframeEngine.clear();
    this.undoStack = [];
    this.redoStack = [];

    const fps = 60;
    const kf = this.keyframeEngine;

    // Animated Background Gradient
    kf.setKeyframe({
      objectId: BACKGROUND_OBJECT_ID,
      propertyId: 'bgGradientStops',
      frame: 0,
      fps,
      value: [
        { offset: 0, color: '#1e293b', opacity: 1 },
        { offset: 100, color: '#090d16', opacity: 1 },
      ],
      interpolation: 'ease-in-out',
    });
    kf.setKeyframe({
      objectId: BACKGROUND_OBJECT_ID,
      propertyId: 'bgGradientStops',
      frame: 90,
      fps,
      value: [
        { offset: 0, color: '#172554', opacity: 1 },
        { offset: 100, color: '#0b1120', opacity: 1 },
      ],
      interpolation: 'ease-in-out',
    });
    kf.setKeyframe({
      objectId: BACKGROUND_OBJECT_ID,
      propertyId: 'bgGradientStops',
      frame: 180,
      fps,
      value: [
        { offset: 0, color: '#1e293b', opacity: 1 },
        { offset: 100, color: '#090d16', opacity: 1 },
      ],
      interpolation: 'ease-in-out',
    });

    // 1. Retângulo com gradiente animado, cantos arredondados e rotação
    const rect = this.layerManager.addLayer(
      {
        name: 'Cartão Gradiente',
        type: 'rect',
        props: {
          x: 290,
          y: 660,
          width: 500,
          height: 500,
          rx: 48,
          ry: 48,
          fillMode: 'gradient',
          gradientType: 'linear',
          gradientAngle: 45,
          gradientStops: [
            { offset: 0, color: '#0ea5e9', opacity: 1 },
            { offset: 100, color: '#f59e0b', opacity: 1 },
          ],
          stroke: '#f8fafc',
          strokeWidth: 4,
          strokeOpacity: 0.35,
          dropShadowY: 24,
          dropShadowBlur: 40,
          dropShadowColor: 'rgba(14,165,233,0.35)',
        },
      },
      null,
      false
    );

    kf.setKeyframe({ objectId: rect.id, propertyId: 'rotate', frame: 0, fps, value: 0, interpolation: 'cubic-bezier', bezier: [0.16, 1, 0.3, 1] });
    kf.setKeyframe({ objectId: rect.id, propertyId: 'rotate', frame: 90, fps, value: 45, interpolation: 'cubic-bezier', bezier: [0.68, -0.55, 0.265, 1.55] });
    kf.setKeyframe({ objectId: rect.id, propertyId: 'rotate', frame: 180, fps, value: 0, interpolation: 'ease-in-out' });

    kf.setKeyframe({ objectId: rect.id, propertyId: 'rx', frame: 0, fps, value: 48, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: rect.id, propertyId: 'rx', frame: 90, fps, value: 180, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: rect.id, propertyId: 'rx', frame: 180, fps, value: 48, interpolation: 'ease-in-out' });

    kf.setKeyframe({ objectId: rect.id, propertyId: 'ry', frame: 0, fps, value: 48, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: rect.id, propertyId: 'ry', frame: 90, fps, value: 180, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: rect.id, propertyId: 'ry', frame: 180, fps, value: 48, interpolation: 'ease-in-out' });

    kf.setKeyframe({ objectId: rect.id, propertyId: 'gradientAngle', frame: 0, fps, value: 35, interpolation: 'linear' });
    kf.setKeyframe({ objectId: rect.id, propertyId: 'gradientAngle', frame: 180, fps, value: 395, interpolation: 'linear' });

    kf.setKeyframe({
      objectId: rect.id,
      propertyId: 'gradientStops',
      frame: 0,
      fps,
      value: [
        { offset: 0, color: '#0284c7', opacity: 1 },
        { offset: 50, color: '#38bdf8', opacity: 1 },
        { offset: 100, color: '#f59e0b', opacity: 1 },
      ],
      interpolation: 'ease-in-out',
    });
    kf.setKeyframe({
      objectId: rect.id,
      propertyId: 'gradientStops',
      frame: 90,
      fps,
      value: [
        { offset: 0, color: '#f59e0b', opacity: 1 },
        { offset: 50, color: '#fb7185', opacity: 1 },
        { offset: 100, color: '#38bdf8', opacity: 1 },
      ],
      interpolation: 'ease-in-out',
    });
    kf.setKeyframe({
      objectId: rect.id,
      propertyId: 'gradientStops',
      frame: 180,
      fps,
      value: [
        { offset: 0, color: '#0284c7', opacity: 1 },
        { offset: 50, color: '#38bdf8', opacity: 1 },
        { offset: 100, color: '#f59e0b', opacity: 1 },
      ],
      interpolation: 'ease-in-out',
    });

    // 2. Círculo orbital com borda tracejada animada
    const circle = this.layerManager.addLayer(
      {
        name: 'Órbita Tracejada',
        type: 'circle',
        props: {
          cx: 540,
          cy: 910,
          r: 340,
          fillMode: 'none',
          stroke: '#38bdf8',
          strokeWidth: 10,
          strokeDasharray: '42 28',
          strokeDashoffset: 0,
          strokeLinecap: 'round',
          strokeGlow: 10,
        },
      },
      null,
      false
    );

    kf.setKeyframe({ objectId: circle.id, propertyId: 'strokeDashoffset', frame: 0, fps, value: 0, interpolation: 'linear' });
    kf.setKeyframe({ objectId: circle.id, propertyId: 'strokeDashoffset', frame: 180, fps, value: -420, interpolation: 'linear' });
    kf.setKeyframe({ objectId: circle.id, propertyId: 'scaleX', frame: 0, fps, value: 0.92, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: circle.id, propertyId: 'scaleX', frame: 90, fps, value: 1.08, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: circle.id, propertyId: 'scaleX', frame: 180, fps, value: 0.92, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: circle.id, propertyId: 'scaleY', frame: 0, fps, value: 0.92, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: circle.id, propertyId: 'scaleY', frame: 90, fps, value: 1.08, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: circle.id, propertyId: 'scaleY', frame: 180, fps, value: 0.92, interpolation: 'ease-in-out' });

    // 3. Caminho SVG com desenho progressivo + Morphing de curva
    const wavePath = this.layerManager.addLayer(
      {
        name: 'Onda Vetorial (Morph)',
        type: 'path',
        props: {
          d: 'M 180 1380 C 360 1240, 720 1520, 900 1380',
          fillMode: 'none',
          stroke: '#f59e0b',
          strokeWidth: 14,
          strokeLinecap: 'round',
          pathDrawStart: 0,
          pathDrawProgress: 100,
          strokeGlow: 8,
        },
      },
      null,
      false
    );

    kf.setKeyframe({ objectId: wavePath.id, propertyId: 'pathDrawProgress', frame: 0, fps, value: 0, interpolation: 'ease-out' });
    kf.setKeyframe({ objectId: wavePath.id, propertyId: 'pathDrawProgress', frame: 75, fps, value: 100, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: wavePath.id, propertyId: 'pathDrawProgress', frame: 150, fps, value: 100, interpolation: 'ease-in' });
    kf.setKeyframe({ objectId: wavePath.id, propertyId: 'pathDrawProgress', frame: 180, fps, value: 0, interpolation: 'ease-in' });

    kf.setKeyframe({
      objectId: wavePath.id,
      propertyId: 'd',
      frame: 0,
      fps,
      value: 'M 180 1380 C 360 1220, 720 1540, 900 1380',
      interpolation: 'ease-in-out',
    });
    kf.setKeyframe({
      objectId: wavePath.id,
      propertyId: 'd',
      frame: 90,
      fps,
      value: 'M 180 1380 C 360 1560, 720 1200, 900 1380',
      interpolation: 'ease-in-out',
    });
    kf.setKeyframe({
      objectId: wavePath.id,
      propertyId: 'd',
      frame: 180,
      fps,
      value: 'M 180 1380 C 360 1220, 720 1540, 900 1380',
      interpolation: 'ease-in-out',
    });

    // 4. Texto tipográfico animado
    const title = this.layerManager.addLayer(
      {
        name: 'Título Studio',
        type: 'text',
        props: {
          x: 540,
          y: 420,
          textContent: 'MOTION',
          fontSize: 108,
          fontWeight: 800,
          letterSpacing: 6,
          textAnchor: 'middle',
          fillMode: 'solid',
          fill: '#f8fafc',
          stroke: '#38bdf8',
          strokeWidth: 0,
        },
      },
      null,
      true
    );

    kf.setKeyframe({ objectId: title.id, propertyId: 'letterSpacing', frame: 0, fps, value: 36, interpolation: 'ease-out' });
    kf.setKeyframe({ objectId: title.id, propertyId: 'letterSpacing', frame: 60, fps, value: 8, interpolation: 'ease-in-out' });
    kf.setKeyframe({ objectId: title.id, propertyId: 'letterSpacing', frame: 180, fps, value: 36, interpolation: 'ease-in-out' });

    kf.setKeyframe({ objectId: title.id, propertyId: 'opacity', frame: 0, fps, value: 0.15, interpolation: 'ease-out' });
    kf.setKeyframe({ objectId: title.id, propertyId: 'opacity', frame: 40, fps, value: 1, interpolation: 'linear' });
    kf.setKeyframe({ objectId: title.id, propertyId: 'opacity', frame: 150, fps, value: 1, interpolation: 'ease-in' });
    kf.setKeyframe({ objectId: title.id, propertyId: 'opacity', frame: 180, fps, value: 0.15, interpolation: 'ease-in' });

    kf.setKeyframe({ objectId: title.id, propertyId: 'fill', frame: 0, fps, value: '#f8fafc', interpolation: 'linear' });
    kf.setKeyframe({ objectId: title.id, propertyId: 'fill', frame: 90, fps, value: '#fde68a', interpolation: 'linear' });
    kf.setKeyframe({ objectId: title.id, propertyId: 'fill', frame: 180, fps, value: '#f8fafc', interpolation: 'linear' });

    this.currentFrame = 0;
    this.emitChange('demo');
  }
}
