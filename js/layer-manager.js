/**
 * LayerManager
 * Hierarchical SVG object and group layer manager with multi-select,
 * grouping/ungrouping, reordering, locking, visibility, and independent track timing.
 */

import { createRichRun } from './rich-text-engine.js';

export const LAYER_TYPE_META = {
  text: { singular: 'Texto', plural: 'Textos' },
  path: { singular: 'Caminho', plural: 'Caminhos' },
  rect: { singular: 'Retângulo', plural: 'Retângulos' },
  circle: { singular: 'Círculo', plural: 'Círculos' },
  ellipse: { singular: 'Elipse', plural: 'Elipses' },
  polygon: { singular: 'Polígono', plural: 'Polígonos' },
  polyline: { singular: 'Polilinha', plural: 'Polilinhas' },
  line: { singular: 'Linha', plural: 'Linhas' },
  group: { singular: 'Grupo', plural: 'Grupos' },
};

export const LAYER_TYPE_GROUPS = {
  shapes: {
    label: 'Formas Geométricas',
    types: ['rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line'],
  },
  vectors: {
    label: 'Todos Vetores',
    types: ['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line'],
  },
};

export function createDefaultLayerProps(type, defaults = {}) {
  const base = {
    translateX: 0,
    translateY: 0,
    rotate: 0,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0,
    transformOriginX: 50,
    transformOriginY: 50,
    fillMode: 'solid',
    fill: '#38bdf8',
    fillOpacity: 1,
    fillRule: 'nonzero',
    gradientType: 'linear',
    gradientAngle: 45,
    gradientCx: 50,
    gradientCy: 50,
    gradientR: 55,
    gradientFx: 50,
    gradientFy: 50,
    gradientStops: [
      { offset: 0, color: '#38bdf8', opacity: 1 },
      { offset: 100, color: '#f59e0b', opacity: 1 },
    ],
    stroke: '#f8fafc',
    strokeWidth: 0,
    strokeOpacity: 1,
    strokeDasharray: '',
    strokeDashoffset: 0,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeMiterlimit: 4,
    vectorEffect: 'none',
    pathDrawStart: 0,
    pathDrawProgress: 100,
    strokeGlow: 0,
    filterBlur: 0,
    filterBrightness: 100,
    filterContrast: 100,
    filterSaturate: 100,
    filterGrayscale: 0,
    filterHueRotate: 0,
    filterInvert: 0,
    filterSepia: 0,
    dropShadowX: 0,
    dropShadowY: 0,
    dropShadowBlur: 0,
    dropShadowColor: 'rgba(0,0,0,0.55)',
    mixBlendMode: 'normal',
    opacity: 1,
    visibility: 'visible',
    display: 'inline',
    clipType: 'none',
    maskPositionX: 50,
    maskPositionY: 50,
    maskSizeW: 100,
    maskSizeH: 100,
    customFilterCss: '',
  };

  if (type === 'rect') {
    Object.assign(base, { x: 340, y: 760, width: 400, height: 400, rx: 32, ry: 32 });
  } else if (type === 'circle') {
    Object.assign(base, { cx: 540, cy: 960, r: 160 });
  } else if (type === 'ellipse') {
    Object.assign(base, { cx: 540, cy: 960, rx: 200, ry: 120 });
  } else if (type === 'line') {
    Object.assign(base, { x1: 240, y1: 960, x2: 840, y2: 960, fillMode: 'none', strokeWidth: 8 });
  } else if (type === 'polygon') {
    Object.assign(base, { points: '540,760 720,1080 360,1080' });
  } else if (type === 'polyline') {
    Object.assign(base, { points: '240,1020 440,860 640,1040 840,840', fillMode: 'none', strokeWidth: 8 });
  } else if (type === 'path') {
    Object.assign(base, {
      d: 'M 240 960 C 360 740, 720 1180, 840 960',
      fillMode: 'none',
      stroke: '#f59e0b',
      strokeWidth: 10,
    });
  } else if (type === 'text') {
    Object.assign(base, {
      x: 540,
      y: 960,
      textContent: 'MOTION',
      fontSize: 96,
      letterSpacing: 4,
      wordSpacing: 0,
      lineHeight: 1.2,
      fontWeight: 700,
      fontStyle: 'normal',
      textDecoration: 'none',
      textTransform: 'none',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      textAnchor: 'middle',
      dominantBaseline: 'auto',
      direction: 'ltr',
      writingMode: 'horizontal-tb',
      textDx: '',
      textDy: '',
      charRotate: '',
      textRevealMode: 'none',
      textRevealProgress: 100,
      textCharStagger: 65,
      textCharScatter: 0,
      textCharRotateAmp: 0,
      textAnimUnit: 'auto',
      textAnimDirection: 'up',
      textAnimEasing: 'ease-out',
      textAnimReverse: 'false',
      textCursor: 'bar',
      textWaveFreq: 1,
      textHighlightColor: '#f59e0b',
      fill: '#f8fafc',
      richRuns: null,
      fontSubstitutions: {},
      unsupportedProps: [],
      originalTextSnapshot: null,
    });
  }

  const merged = { ...base, ...defaults };
  if (type === 'text' && (!Array.isArray(merged.richRuns) || merged.richRuns.length === 0)) {
    merged.richRuns = [createRichRun(merged.textContent ?? 'MOTION')];
  }
  return merged;
}

export class LayerManager {
  constructor(keyframeEngine) {
    this.keyframeEngine = keyframeEngine;
    this.layers = []; // flat storage? No, tree of layer nodes!
    this.selectedIds = new Set();
    this.primarySelectedId = null;
    this._idSeq = 1;
  }

  _nextId(prefix = 'layer') {
    return `${prefix}_${Date.now().toString(36)}_${this._idSeq++}`;
  }

  clear() {
    this.layers = [];
    this.selectedIds.clear();
    this.primarySelectedId = null;
  }

  createLayer({ id = null, name = null, type = 'rect', props = {}, timing = {}, children = [] }) {
    const labelMap = {
      rect: 'Retângulo',
      circle: 'Círculo',
      ellipse: 'Elipse',
      path: 'Caminho Vetorial',
      polygon: 'Polígono',
      polyline: 'Polilinha',
      line: 'Linha',
      text: 'Texto',
      group: 'Grupo',
    };
    const layerId = id || this._nextId(type);
    return {
      id: layerId,
      name: name || `${labelMap[type] || 'Camada'} ${this._idSeq}`,
      type,
      hidden: false,
      locked: false,
      expanded: true,
      trackCollapsed: false,
      timing: {
        startFrame: 0,
        endFrame: 180,
        playMode: 'normal', // 'normal' | 'loop' | 'reverse' | 'pingpong'
        speed: 1,
        ...timing,
      },
      props: createDefaultLayerProps(type, props),
      children: Array.isArray(children) ? children : [],
    };
  }

  addLayer(config, parentId = null, select = true) {
    const layer = this.createLayer(config);
    if (parentId) {
      const parent = this.findLayer(parentId);
      if (parent && parent.type === 'group') {
        parent.children.push(layer);
        parent.expanded = true;
      } else {
        this.layers.push(layer);
      }
    } else {
      this.layers.push(layer);
    }
    if (select) {
      this.selectOnly(layer.id);
    }
    return layer;
  }

  findLayer(id, list = this.layers, parent = null) {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item.id === id) return item;
      if (item.children && item.children.length) {
        const found = this.findLayer(id, item.children, item);
        if (found) return found;
      }
    }
    return null;
  }

  findLayerLocation(id, list = this.layers, parent = null) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return { list, index: i, parent, layer: list[i] };
      if (list[i].children && list[i].children.length) {
        const res = this.findLayerLocation(id, list[i].children, list[i]);
        if (res) return res;
      }
    }
    return null;
  }

  flatten(list = this.layers, depth = 0, out = []) {
    for (const layer of list) {
      out.push({ layer, depth });
      if (layer.type === 'group' && layer.expanded && layer.children.length) {
        this.flatten(layer.children, depth + 1, out);
      }
    }
    return out;
  }

  flattenAll(list = this.layers, out = []) {
    for (const layer of list) {
      out.push(layer);
      if (layer.children && layer.children.length) {
        this.flattenAll(layer.children, out);
      }
    }
    return out;
  }

  selectOnly(id) {
    this.selectedIds.clear();
    if (id && this.findLayer(id)) {
      this.selectedIds.add(id);
      this.primarySelectedId = id;
    } else {
      this.primarySelectedId = null;
    }
  }

  toggleSelect(id) {
    if (!id || !this.findLayer(id)) return;
    if (this.selectedIds.has(id)) {
      this.selectedIds.delete(id);
      if (this.primarySelectedId === id) {
        this.primarySelectedId = this.selectedIds.size ? [...this.selectedIds][0] : null;
      }
    } else {
      this.selectedIds.add(id);
      this.primarySelectedId = id;
    }
  }

  selectMultiple(ids, primaryId = null) {
    this.selectedIds.clear();
    if (Array.isArray(ids)) {
      for (const id of ids) {
        if (id && this.findLayer(id)) this.selectedIds.add(id);
      }
    }
    if (primaryId && this.selectedIds.has(primaryId)) {
      this.primarySelectedId = primaryId;
    } else {
      this.primarySelectedId = this.selectedIds.size ? [...this.selectedIds][0] : null;
    }
  }

  selectAll(visibleOnly = true) {
    const list = visibleOnly ? this.flatten().map((item) => item.layer) : this.flattenAll();
    const prevPrimary = this.primarySelectedId;
    this.selectedIds.clear();
    for (const l of list) {
      this.selectedIds.add(l.id);
    }
    if (prevPrimary && this.selectedIds.has(prevPrimary)) {
      this.primarySelectedId = prevPrimary;
    } else {
      this.primarySelectedId = list[0]?.id || null;
    }
    return this.selectedIds.size;
  }

  keepOnlyPrimary() {
    const targetId = this.primarySelectedId && this.findLayer(this.primarySelectedId)
      ? this.primarySelectedId
      : [...this.selectedIds][0] || null;
    this.selectOnly(targetId);
  }

  getAvailableLayerTypes({ includeHidden = true } = {}) {
    const all = this.flattenAll().filter((l) => includeHidden || !l.hidden);
    const counts = new Map();
    for (const layer of all) {
      counts.set(layer.type, (counts.get(layer.type) || 0) + 1);
    }

    const order = ['text', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'group'];
    const result = [];
    for (const type of order) {
      const count = counts.get(type) || 0;
      if (count > 0) {
        const meta = LAYER_TYPE_META[type] || { singular: type, plural: type };
        result.push({ type, label: meta.singular, plural: meta.plural, count });
        counts.delete(type);
      }
    }
    for (const [type, count] of counts.entries()) {
      result.push({ type, label: type, plural: type, count });
    }

    const shapeSet = new Set(LAYER_TYPE_GROUPS.shapes.types);
    const shapeTypesPresent = result.filter((r) => shapeSet.has(r.type));
    const shapesCount = shapeTypesPresent.reduce((sum, r) => sum + r.count, 0);
    if (shapesCount > 0 && (shapeTypesPresent.length > 1 || result.some((r) => !shapeSet.has(r.type)))) {
      result.push({
        type: 'shapes',
        label: LAYER_TYPE_GROUPS.shapes.label,
        plural: LAYER_TYPE_GROUPS.shapes.label,
        count: shapesCount,
        isGroupFilter: true,
      });
    }

    return result;
  }

  selectByType(typeKey, { op = 'replace', includeHidden = true, includeLocked = true } = {}) {
    if (!typeKey) return { matchedCount: 0, selectedCount: this.selectedIds.size, matchedIds: [], typeKey };

    let typeList;
    if (Array.isArray(typeKey)) {
      typeList = typeKey;
    } else if (LAYER_TYPE_GROUPS[typeKey]) {
      typeList = LAYER_TYPE_GROUPS[typeKey].types;
    } else {
      typeList = [String(typeKey)];
    }
    const typeSet = new Set(typeList);

    const matched = this.flattenAll().filter(
      (l) => typeSet.has(l.type) && (includeHidden || !l.hidden) && (includeLocked || !l.locked)
    );
    const matchedIds = matched.map((l) => l.id);
    const matchedSet = new Set(matchedIds);
    const prevPrimary = this.primarySelectedId;

    if (op === 'add') {
      for (const id of matchedIds) this.selectedIds.add(id);
    } else if (op === 'remove') {
      for (const id of matchedIds) this.selectedIds.delete(id);
    } else if (op === 'intersect') {
      for (const id of [...this.selectedIds]) {
        if (!matchedSet.has(id)) this.selectedIds.delete(id);
      }
    } else {
      this.selectedIds.clear();
      for (const id of matchedIds) this.selectedIds.add(id);
    }

    if (prevPrimary && this.selectedIds.has(prevPrimary)) {
      this.primarySelectedId = prevPrimary;
    } else {
      this.primarySelectedId = this.selectedIds.size ? [...this.selectedIds][0] : null;
    }

    return {
      matchedCount: matchedIds.length,
      selectedCount: this.selectedIds.size,
      matchedIds,
      typeKey,
    };
  }

  getPrimarySelected() {
    if (!this.primarySelectedId) return null;
    return this.findLayer(this.primarySelectedId);
  }

  getSelectedLayers() {
    return [...this.selectedIds].map((id) => this.findLayer(id)).filter(Boolean);
  }

  renameLayer(id, newName) {
    const layer = this.findLayer(id);
    if (!layer) return false;
    const trimmed = String(newName || '').trim();
    if (trimmed) layer.name = trimmed;
    return true;
  }

  toggleHidden(id) {
    const layer = this.findLayer(id);
    if (!layer) return false;
    layer.hidden = !layer.hidden;
    return layer.hidden;
  }

  toggleLocked(id) {
    const layer = this.findLayer(id);
    if (!layer) return false;
    layer.locked = !layer.locked;
    return layer.locked;
  }

  toggleExpanded(id) {
    const layer = this.findLayer(id);
    if (!layer) return false;
    layer.expanded = !layer.expanded;
    return layer.expanded;
  }

  deleteLayer(id) {
    const loc = this.findLayerLocation(id);
    if (!loc) return false;
    const removeRecursive = (node) => {
      this.keyframeEngine.deleteKeyframesForObject(node.id);
      this.selectedIds.delete(node.id);
      if (node.children) node.children.forEach(removeRecursive);
    };
    removeRecursive(loc.layer);
    loc.list.splice(loc.index, 1);
    if (this.primarySelectedId === id || !this.findLayer(this.primarySelectedId)) {
      const all = this.flattenAll();
      this.primarySelectedId = all.length ? all[0].id : null;
      if (this.primarySelectedId) this.selectedIds.add(this.primarySelectedId);
    }
    return true;
  }

  duplicateLayer(id) {
    const loc = this.findLayerLocation(id);
    if (!loc) return null;

    const cloneTree = (src) => {
      const newId = this._nextId(src.type);
      const clone = {
        ...JSON.parse(JSON.stringify(src)),
        id: newId,
        name: `${src.name} (Cópia)`,
        children: [],
      };
      this.keyframeEngine.duplicateObjectKeyframes(src.id, newId);
      if (src.children && src.children.length) {
        clone.children = src.children.map(cloneTree);
      }
      return clone;
    };

    const dup = cloneTree(loc.layer);
    loc.list.splice(loc.index + 1, 0, dup);
    this.selectOnly(dup.id);
    return dup;
  }

  moveLayer(id, direction) {
    const loc = this.findLayerLocation(id);
    if (!loc) return false;
    const { list, index } = loc;
    if (direction === 'up' && index > 0) {
      [list[index - 1], list[index]] = [list[index], list[index - 1]];
      return true;
    }
    if (direction === 'down' && index < list.length - 1) {
      [list[index + 1], list[index]] = [list[index], list[index + 1]];
      return true;
    }
    return false;
  }

  reorderLayer(sourceId, targetId, position = 'before') {
    if (sourceId === targetId) return false;
    const srcLoc = this.findLayerLocation(sourceId);
    const dstLoc = this.findLayerLocation(targetId);
    if (!srcLoc || !dstLoc) return false;

    // Prevent dropping parent into its own descendant
    let check = dstLoc.parent;
    while (check) {
      if (check.id === sourceId) return false;
      const pLoc = this.findLayerLocation(check.id);
      check = pLoc ? pLoc.parent : null;
    }

    const [node] = srcLoc.list.splice(srcLoc.index, 1);
    const updatedDst = this.findLayerLocation(targetId);
    if (position === 'inside' && updatedDst.layer.type === 'group') {
      updatedDst.layer.children.push(node);
      updatedDst.layer.expanded = true;
    } else {
      const insertIdx = position === 'after' ? updatedDst.index + 1 : updatedDst.index;
      updatedDst.list.splice(insertIdx, 0, node);
    }
    return true;
  }

  groupSelected() {
    if (this.selectedIds.size < 1) return null;
    const selected = this.getSelectedLayers();
    if (selected.length === 0) return null;

    const firstLoc = this.findLayerLocation(selected[0].id);
    if (!firstLoc) return null;

    const group = this.createLayer({
      type: 'group',
      name: `Grupo ${this._idSeq}`,
      children: [],
    });

    const insertList = firstLoc.list;
    const insertIndex = firstLoc.index;

    for (const item of selected) {
      const loc = this.findLayerLocation(item.id);
      if (loc) {
        const [removed] = loc.list.splice(loc.index, 1);
        group.children.push(removed);
      }
    }

    const safeIdx = Math.min(insertIndex, insertList.length);
    insertList.splice(safeIdx, 0, group);
    this.selectOnly(group.id);
    return group;
  }

  ungroup(groupId) {
    const loc = this.findLayerLocation(groupId);
    if (!loc || loc.layer.type !== 'group') return false;
    const group = loc.layer;
    const children = [...group.children];
    loc.list.splice(loc.index, 1, ...children);
    this.keyframeEngine.deleteKeyframesForObject(group.id);
    this.selectedIds.clear();
    children.forEach((c) => this.selectedIds.add(c.id));
    this.primarySelectedId = children[0]?.id || null;
    return true;
  }

  serialize() {
    return JSON.parse(JSON.stringify(this.layers));
  }

  deserialize(layers) {
    this.clear();
    if (!Array.isArray(layers)) return;
    this.layers = JSON.parse(JSON.stringify(layers));
    const all = this.flattenAll();
    if (all.length > 0) {
      this.selectOnly(all[0].id);
    }
  }
}
