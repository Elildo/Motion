/**
 * KeyframeEngine
 * Deterministic frame/time keyframe store, per-track timing/loop/ping-pong/reverse/speed,
 * copy/paste/duplicate/multi-select, and cached evaluation.
 */

export class KeyframeEngine {
  constructor(propertyRegistry, interpolationEngine) {
    this.registry = propertyRegistry;
    this.interpolator = interpolationEngine;
    // keyframes: Map<objectId, Map<propertyId, Keyframe[]>>
    this.tracks = new Map();
    this.selectedIds = new Set();
    this.clipboard = [];
    this._idCounter = 1;
    this._evalCache = new Map();
    this._version = 1;
  }

  _nextId() {
    return `kf_${Date.now().toString(36)}_${this._idCounter++}`;
  }

  invalidateCache() {
    this._version++;
    this._evalCache.clear();
  }

  clear() {
    this.tracks.clear();
    this.selectedIds.clear();
    this.invalidateCache();
  }

  _ensurePropList(objectId, propertyId) {
    if (!this.tracks.has(objectId)) {
      this.tracks.set(objectId, new Map());
    }
    const objMap = this.tracks.get(objectId);
    if (!objMap.has(propertyId)) {
      objMap.set(propertyId, []);
    }
    return objMap.get(propertyId);
  }

  _sortList(list) {
    list.sort((a, b) => a.frame - b.frame);
  }

  setKeyframe({
    id = null,
    objectId,
    propertyId,
    frame,
    fps = 60,
    value,
    interpolation = 'ease-in-out',
    bezier = [0.42, 0, 0.58, 1],
  }) {
    const cleanFrame = Math.max(0, Math.round(frame));
    const list = this._ensurePropList(objectId, propertyId);
    const existingIdx = list.findIndex((k) => k.frame === cleanFrame);

    const kf = {
      id: id || (existingIdx >= 0 ? list[existingIdx].id : this._nextId()),
      objectId,
      propertyId,
      frame: cleanFrame,
      time: Math.round((cleanFrame / fps) * 10000) / 10000,
      value: this.interpolator.cloneValue(value),
      interpolation: existingIdx >= 0 && interpolation === undefined ? list[existingIdx].interpolation : interpolation,
      bezier: Array.isArray(bezier) ? [...bezier] : [0.42, 0, 0.58, 1],
    };

    if (existingIdx >= 0) {
      list[existingIdx] = kf;
    } else {
      list.push(kf);
      this._sortList(list);
    }
    this.invalidateCache();
    return kf;
  }

  getKeyframeById(kfId) {
    for (const objMap of this.tracks.values()) {
      for (const list of objMap.values()) {
        const found = list.find((k) => k.id === kfId);
        if (found) return found;
      }
    }
    return null;
  }

  getKeyframesForProperty(objectId, propertyId) {
    return this.tracks.get(objectId)?.get(propertyId) || [];
  }

  getKeyframesForObject(objectId) {
    const objMap = this.tracks.get(objectId);
    if (!objMap) return [];
    const result = [];
    for (const list of objMap.values()) {
      result.push(...list);
    }
    return result.sort((a, b) => a.frame - b.frame);
  }

  getAnimatedPropertiesForObject(objectId) {
    const objMap = this.tracks.get(objectId);
    if (!objMap) return [];
    const props = [];
    for (const [propId, list] of objMap.entries()) {
      if (list.length > 0) props.push(propId);
    }
    return props;
  }

  getAllKeyframes() {
    const all = [];
    for (const objMap of this.tracks.values()) {
      for (const list of objMap.values()) {
        all.push(...list);
      }
    }
    return all;
  }

  deleteKeyframe(kfId) {
    for (const [objId, objMap] of this.tracks.entries()) {
      for (const [propId, list] of objMap.entries()) {
        const idx = list.findIndex((k) => k.id === kfId);
        if (idx >= 0) {
          list.splice(idx, 1);
          this.selectedIds.delete(kfId);
          if (list.length === 0) objMap.delete(propId);
          if (objMap.size === 0) this.tracks.delete(objId);
          this.invalidateCache();
          return true;
        }
      }
    }
    return false;
  }

  deleteSelectedKeyframes() {
    let count = 0;
    for (const id of [...this.selectedIds]) {
      if (this.deleteKeyframe(id)) count++;
    }
    return count;
  }

  deleteKeyframesForObject(objectId) {
    const objMap = this.tracks.get(objectId);
    if (!objMap) return;
    for (const list of objMap.values()) {
      for (const kf of list) this.selectedIds.delete(kf.id);
    }
    this.tracks.delete(objectId);
    this.invalidateCache();
  }

  deleteKeyframesForProperty(objectId, propertyId) {
    const objMap = this.tracks.get(objectId);
    if (!objMap) return 0;
    const list = objMap.get(propertyId);
    if (!list || list.length === 0) return 0;
    const removed = list.length;
    for (const kf of list) this.selectedIds.delete(kf.id);
    objMap.delete(propertyId);
    if (objMap.size === 0) this.tracks.delete(objectId);
    this.invalidateCache();
    return removed;
  }

  duplicateObjectKeyframes(sourceObjectId, targetObjectId) {
    const objMap = this.tracks.get(sourceObjectId);
    if (!objMap) return;
    for (const [propId, list] of objMap.entries()) {
      for (const kf of list) {
        this.setKeyframe({
          objectId: targetObjectId,
          propertyId: propId,
          frame: kf.frame,
          value: kf.value,
          interpolation: kf.interpolation,
          bezier: kf.bezier,
        });
      }
    }
  }

  duplicateSelectedKeyframes(offsetFrames = 15, fps = 60) {
    const created = [];
    const items = [];
    for (const id of this.selectedIds) {
      const kf = this.getKeyframeById(id);
      if (kf) items.push(kf);
    }
    this.selectedIds.clear();
    for (const kf of items) {
      const dup = this.setKeyframe({
        objectId: kf.objectId,
        propertyId: kf.propertyId,
        frame: Math.max(0, kf.frame + offsetFrames),
        fps,
        value: kf.value,
        interpolation: kf.interpolation,
        bezier: kf.bezier,
      });
      this.selectedIds.add(dup.id);
      created.push(dup);
    }
    return created;
  }

  copySelectedKeyframes() {
    const copied = [];
    for (const id of this.selectedIds) {
      const kf = this.getKeyframeById(id);
      if (kf) {
        copied.push({
          objectId: kf.objectId,
          propertyId: kf.propertyId,
          frame: kf.frame,
          value: this.interpolator.cloneValue(kf.value),
          interpolation: kf.interpolation,
          bezier: [...kf.bezier],
        });
      }
    }
    if (copied.length > 0) {
      const minFrame = Math.min(...copied.map((k) => k.frame));
      this.clipboard = copied.map((k) => ({ ...k, relFrame: k.frame - minFrame }));
    }
    return this.clipboard.length;
  }

  pasteKeyframesAt(targetFrame, targetObjectId = null, fps = 60) {
    if (!this.clipboard.length) return [];
    const pasted = [];
    this.selectedIds.clear();
    for (const item of this.clipboard) {
      const kf = this.setKeyframe({
        objectId: targetObjectId || item.objectId,
        propertyId: item.propertyId,
        frame: Math.max(0, Math.round(targetFrame + item.relFrame)),
        fps,
        value: item.value,
        interpolation: item.interpolation,
        bezier: item.bezier,
      });
      this.selectedIds.add(kf.id);
      pasted.push(kf);
    }
    return pasted;
  }

  moveKeyframe(kfId, newFrame, fps = 60) {
    const kf = this.getKeyframeById(kfId);
    if (!kf) return null;
    const clean = Math.max(0, Math.round(newFrame));
    const list = this.getKeyframesForProperty(kf.objectId, kf.propertyId);
    kf.frame = clean;
    kf.time = Math.round((clean / fps) * 10000) / 10000;
    this._sortList(list);
    this.invalidateCache();
    return kf;
  }

  moveSelectedKeyframes(deltaFrames, fps = 60) {
    if (!deltaFrames) return;
    for (const id of this.selectedIds) {
      const kf = this.getKeyframeById(id);
      if (kf) {
        kf.frame = Math.max(0, Math.round(kf.frame + deltaFrames));
        kf.time = Math.round((kf.frame / fps) * 10000) / 10000;
      }
    }
    for (const objMap of this.tracks.values()) {
      for (const list of objMap.values()) {
        this._sortList(list);
      }
    }
    this.invalidateCache();
  }

  moveKeyframesFromOrigins(originsMap, deltaFrames, fps = 60) {
    if (!originsMap || originsMap.size === 0) return;
    let minOrig = Infinity;
    for (const origFrame of originsMap.values()) {
      if (origFrame < minOrig) minOrig = origFrame;
    }
    const clampedDelta = Number.isFinite(minOrig)
      ? Math.max(-minOrig, Math.round(deltaFrames))
      : Math.round(deltaFrames);
    for (const [id, origFrame] of originsMap.entries()) {
      const kf = this.getKeyframeById(id);
      if (kf) {
        const nextFrame = Math.max(0, Math.round(origFrame + clampedDelta));
        kf.frame = nextFrame;
        kf.time = Math.round((nextFrame / fps) * 10000) / 10000;
      }
    }
    for (const objMap of this.tracks.values()) {
      for (const list of objMap.values()) {
        this._sortList(list);
      }
    }
    this.invalidateCache();
  }

  updateKeyframeMeta(kfId, patch, fps = 60) {
    const kf = this.getKeyframeById(kfId);
    if (!kf) return null;
    if (patch.value !== undefined) kf.value = this.interpolator.cloneValue(patch.value);
    if (patch.interpolation !== undefined) kf.interpolation = patch.interpolation;
    if (patch.bezier !== undefined) kf.bezier = [...patch.bezier];
    if (patch.frame !== undefined) {
      kf.frame = Math.max(0, Math.round(patch.frame));
      kf.time = Math.round((kf.frame / fps) * 10000) / 10000;
      this._sortList(this.getKeyframesForProperty(kf.objectId, kf.propertyId));
    }
    this.invalidateCache();
    return kf;
  }

  updateTimesForFps(fps) {
    for (const objMap of this.tracks.values()) {
      for (const list of objMap.values()) {
        for (const kf of list) {
          kf.time = Math.round((kf.frame / fps) * 10000) / 10000;
        }
      }
    }
  }

  getAdjacentKeyframes(objectId, propertyId, frame) {
    const list = this.getKeyframesForProperty(objectId, propertyId);
    let prev = null;
    let next = null;
    let exact = null;
    for (const kf of list) {
      if (kf.frame === frame) exact = kf;
      else if (kf.frame < frame) prev = kf;
      else if (kf.frame > frame && !next) next = kf;
    }
    return { exact, prev, next };
  }

  /**
   * Return sorted unique frame positions matching optional objectId / propertyId scope.
   */
  getKeyframesSummaryFrames(objectId = null, propertyId = null) {
    let source = [];
    if (objectId && propertyId) {
      source = this.getKeyframesForProperty(objectId, propertyId);
    } else if (objectId) {
      source = this.getKeyframesForObject(objectId);
    } else {
      source = this.getAllKeyframes();
    }
    const unique = new Set();
    for (const kf of source) {
      unique.add(kf.frame);
    }
    return [...unique].sort((a, b) => a - b);
  }

  /**
   * Locate exact previous or next keyframe frame relative to currentFrame.
   * Treats multiple keyframes at the same frame as one temporal position.
   * Returns null if no keyframe exists in the chosen direction.
   */
  getAdjacentKeyframeFrame(currentFrame, direction, objectId = null, propertyId = null) {
    const frames = this.getKeyframesSummaryFrames(objectId, propertyId);
    if (!frames.length) return null;
    const eps = 1e-4;
    if (direction < 0) {
      for (let i = frames.length - 1; i >= 0; i--) {
        if (frames[i] < currentFrame - eps) return frames[i];
      }
      return null;
    }
    for (let i = 0; i < frames.length; i++) {
      if (frames[i] > currentFrame + eps) return frames[i];
    }
    return null;
  }

  /**
   * Map global frame to local layer track frame respecting startFrame, endFrame, speed, loop, reverse, ping-pong.
   */
  mapTrackFrame(globalFrame, timing = null) {
    if (!timing) return globalFrame;
    const start = timing.startFrame ?? 0;
    const end = timing.endFrame ?? 180;
    const speed = timing.speed ?? 1;
    const mode = timing.playMode || 'normal'; // 'normal' | 'loop' | 'reverse' | 'pingpong'

    if (globalFrame < start && mode === 'normal') return globalFrame;
    const span = Math.max(1, end - start);
    let elapsed = (globalFrame - start) * speed;

    if (mode === 'loop') {
      elapsed = ((elapsed % span) + span) % span;
      return start + elapsed;
    }
    if (mode === 'reverse') {
      const clamped = Math.max(0, Math.min(span, elapsed));
      return end - clamped;
    }
    if (mode === 'pingpong') {
      const cycle = span * 2;
      const pos = ((elapsed % cycle) + cycle) % cycle;
      return pos <= span ? start + pos : end - (pos - span);
    }
    return start + elapsed;
  }

  /**
   * Evaluate a single property at exact floating-point frame.
   */
  evaluateProperty(objectId, propertyId, globalFrame, baseValue, trackTiming = null) {
    const list = this.getKeyframesForProperty(objectId, propertyId);
    if (!list || list.length === 0) return baseValue;

    const frame = this.mapTrackFrame(globalFrame, trackTiming);
    const cacheKey = `${this._version}|${objectId}|${propertyId}|${frame.toFixed(4)}`;
    if (this._evalCache.has(cacheKey)) {
      return this._evalCache.get(cacheKey);
    }

    const propDef = this.registry.get(propertyId);
    const propType = propDef ? propDef.type : (typeof baseValue === 'number' ? 'number' : 'discrete');

    let result;
    if (frame <= list[0].frame) {
      result = this.interpolator.cloneValue(list[0].value);
    } else if (frame >= list[list.length - 1].frame) {
      result = this.interpolator.cloneValue(list[list.length - 1].value);
    } else {
      // Binary search segment
      let lo = 0;
      let hi = list.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].frame <= frame) lo = mid;
        else hi = mid;
      }
      const k1 = list[lo];
      const k2 = list[hi];
      const span = k2.frame - k1.frame;
      if (span <= 0) {
        result = this.interpolator.cloneValue(k2.value);
      } else {
        const rawT = (frame - k1.frame) / span;
        const eased = propType === 'discrete' && k1.interpolation !== 'step-start'
          ? (rawT >= 1 ? 1 : 0)
          : this.interpolator.evaluateEasing(rawT, k1.interpolation, k1.bezier);
        result = this.interpolator.interpolateValue(propType, k1.value, k2.value, eased, propDef);
      }
    }

    if (this._evalCache.size > 8000) this._evalCache.clear();
    this._evalCache.set(cacheKey, result);
    return result;
  }

  /**
   * Evaluate all properties of a layer object at given frame.
   */
  evaluateObject(layer, globalFrame) {
    const evaluated = { ...layer.props };
    const objMap = this.tracks.get(layer.id);
    if (!objMap) return evaluated;
    for (const propertyId of objMap.keys()) {
      evaluated[propertyId] = this.evaluateProperty(
        layer.id,
        propertyId,
        globalFrame,
        layer.props[propertyId],
        layer.timing
      );
    }
    return evaluated;
  }

  serialize() {
    const data = [];
    for (const [objectId, objMap] of this.tracks.entries()) {
      for (const [propertyId, list] of objMap.entries()) {
        for (const kf of list) {
          data.push({
            id: kf.id,
            objectId,
            propertyId,
            frame: kf.frame,
            time: kf.time,
            value: this.interpolator.cloneValue(kf.value),
            interpolation: kf.interpolation,
            bezier: [...kf.bezier],
          });
        }
      }
    }
    return data;
  }

  deserialize(data, fps = 60) {
    this.clear();
    if (!Array.isArray(data)) return;
    for (const kf of data) {
      if (!kf || !kf.objectId || !kf.propertyId) continue;
      this.setKeyframe({
        id: kf.id,
        objectId: kf.objectId,
        propertyId: kf.propertyId,
        frame: Number(kf.frame) || 0,
        fps,
        value: kf.value,
        interpolation: kf.interpolation || 'ease-in-out',
        bezier: kf.bezier || [0.42, 0, 0.58, 1],
      });
    }
  }
}
