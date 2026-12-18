/**
 * StrokePresets
 * Curated SVG stroke / contour animation presets covering progressive drawing,
 * dash/marching flows, width/opacity pulses, neon glow, and stroke color shifts.
 */

import { EASING_PRESETS } from './interpolation-engine.js';

export const STROKE_ANIM_PROP_IDS = [
  'pathDrawStart',
  'pathDrawProgress',
  'strokeDasharray',
  'strokeDashoffset',
  'strokeWidth',
  'strokeOpacity',
  'strokeGlow',
  'stroke',
];

export const STROKE_PRESET_CATEGORIES = [
  { id: 'draw', label: 'Desenho & Revelação de Contorno' },
  { id: 'dash', label: 'Tracejado & Fluxo Contínuo' },
  { id: 'style', label: 'Espessura, Brilho & Cor' },
];

export const STROKE_PRESETS = [
  // ---- Desenho & Revelação ----
  {
    id: 'draw-in',
    category: 'draw',
    label: 'Desenhar Contorno',
    hint: 'Traçado 0% → 100%',
    icon: 'draw-in',
  },
  {
    id: 'draw-center',
    category: 'draw',
    label: 'Abrir do Centro',
    hint: 'Expansão simétrica',
    icon: 'draw-center',
  },
  {
    id: 'snake-trim',
    category: 'draw',
    label: 'Trim Viajante',
    hint: 'Feixe percorrendo borda',
    icon: 'snake-trim',
  },
  {
    id: 'draw-loop',
    category: 'draw',
    label: 'Desenhar & Apagar',
    hint: 'Entrada e saída contínua',
    icon: 'draw-loop',
  },
  {
    id: 'draw-out',
    category: 'draw',
    label: 'Apagar Contorno',
    hint: 'Início 0% → 100%',
    icon: 'draw-out',
  },
  {
    id: 'draw-reverse',
    category: 'draw',
    label: 'Recolher Reverso',
    hint: 'Fim 100% → 0%',
    icon: 'draw-reverse',
  },

  // ---- Tracejado & Fluxo ----
  {
    id: 'marching-ants',
    category: 'dash',
    label: 'Marcha Contínua',
    hint: 'Dashoffset avançando',
    icon: 'marching',
  },
  {
    id: 'marching-reverse',
    category: 'dash',
    label: 'Fluxo Reverso',
    hint: 'Dashoffset invertido',
    icon: 'marching-rev',
  },
  {
    id: 'laser-beam',
    category: 'dash',
    label: 'Feixe Luminoso',
    hint: 'Traço longo + brilho',
    icon: 'laser',
  },
  {
    id: 'dash-expand',
    category: 'dash',
    label: 'Expandir Traços',
    hint: 'Pontilhado → tracejado',
    icon: 'dash-expand',
  },
  {
    id: 'dash-morph',
    category: 'dash',
    label: 'Pontilhado → Sólido',
    hint: 'Fechamento de lacunas',
    icon: 'dash-morph',
  },

  // ---- Espessura, Brilho & Cor ----
  {
    id: 'stroke-pulse',
    category: 'style',
    label: 'Pulsação Espessura',
    hint: 'Aumenta e retorna',
    icon: 'pulse',
  },
  {
    id: 'stroke-breathe',
    category: 'style',
    label: 'Respiração Suave',
    hint: 'Espessura + opacidade',
    icon: 'breathe',
  },
  {
    id: 'stroke-glow',
    category: 'style',
    label: 'Neon Pulsante',
    hint: 'Brilho externo no contorno',
    icon: 'glow',
  },
  {
    id: 'stroke-flash',
    category: 'style',
    label: 'Alerta Flash',
    hint: 'Piscada dupla de borda',
    icon: 'flash',
  },
  {
    id: 'stroke-color-cycle',
    category: 'style',
    label: 'Ciclo de Cores',
    hint: 'Transição cromática',
    icon: 'color-cycle',
  },
  {
    id: 'stroke-fade-in',
    category: 'style',
    label: 'Surgir Contorno',
    hint: 'Opacidade + espessura',
    icon: 'fade-in',
  },
  {
    id: 'stroke-fade-out',
    category: 'style',
    label: 'Sumir Contorno',
    hint: 'Desaparecer suave',
    icon: 'fade-out',
  },
];

export function getStrokePresetById(id) {
  return STROKE_PRESETS.find((p) => p.id === id) || null;
}

function clampFrame(frame, minF, maxF) {
  return Math.max(minF, Math.min(maxF, Math.round(frame)));
}

function getRestingNumber(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function resolveStrokeTargets(layers) {
  const list = Array.isArray(layers) ? layers : [layers];
  const out = [];
  const seen = new Set();
  const visit = (item) => {
    if (!item || seen.has(item.id)) return;
    if (item.type === 'group' && Array.isArray(item.children)) {
      for (const child of item.children) visit(child);
      return;
    }
    seen.add(item.id);
    out.push(item);
  };
  for (const item of list) visit(item);
  return out;
}

export function clearStrokeAnimations(projectManager, layers = null) {
  if (!projectManager) return { clearedObjects: 0, removedKeyframes: 0 };
  const raw = layers ? (Array.isArray(layers) ? layers : [layers]) : projectManager.layerManager.getSelectedLayers();
  const resolved = resolveStrokeTargets(raw).filter((l) => l && !l.locked);
  const kf = projectManager.keyframeEngine;

  let clearedObjects = 0;
  let removedKeyframes = 0;
  let historyPushed = false;

  for (const target of resolved) {
    const kfs = kf.getKeyframesForObject(target.id).filter((k) => STROKE_ANIM_PROP_IDS.includes(k.propertyId));
    const hasPreset = Boolean(target.props?._lastStrokePreset);
    if (!kfs.length && !hasPreset) continue;

    if (!historyPushed) {
      projectManager.pushHistory();
      historyPushed = true;
    }

    for (const pid of STROKE_ANIM_PROP_IDS) {
      removedKeyframes += kf.deleteKeyframesForProperty(target.id, pid);
    }

    if (target.props) {
      target.props.pathDrawStart = 0;
      target.props.pathDrawProgress = 100;
      target.props.strokeGlow = 0;
      if (target.props._strokePresetDashAuto) {
        target.props.strokeDasharray = '';
        target.props.strokeDashoffset = 0;
        delete target.props._strokePresetDashAuto;
      }
      delete target.props._lastStrokePreset;
    }
    clearedObjects += 1;
  }

  if (clearedObjects > 0) {
    projectManager.emitChange('clear-stroke-anim');
  }
  return { clearedObjects, removedKeyframes };
}

export function hasStrokeAnimation(projectManager, layers = null) {
  if (!projectManager) return false;
  const raw = layers ? (Array.isArray(layers) ? layers : [layers]) : projectManager.layerManager.getSelectedLayers();
  const resolved = resolveStrokeTargets(raw).filter((l) => l && !l.locked);
  const kf = projectManager.keyframeEngine;
  return resolved.some(
    (target) =>
      Boolean(target.props?._lastStrokePreset) ||
      kf.getKeyframesForObject(target.id).some((k) => STROKE_ANIM_PROP_IDS.includes(k.propertyId))
  );
}

/**
 * Apply a contour/stroke animation preset to selected paintable layers.
 * Preserves non-stroke animations (e.g. translate/rotate) when replacing only contour animations.
 */
export function applyStrokePreset(projectManager, layers, presetId, options = {}) {
  const preset = getStrokePresetById(presetId);
  if (!preset || !projectManager) {
    return { appliedCount: 0, skippedCount: 0, preset: null };
  }

  const raw = Array.isArray(layers) ? layers : [layers];
  const resolved = resolveStrokeTargets(raw);
  const targets = resolved.filter((l) => l && !l.locked && l.type !== 'group');
  const skippedCount = resolved.length - targets.length;
  if (!targets.length) {
    return { appliedCount: 0, skippedCount, preset };
  }

  const projStart = projectManager.config.startFrame;
  const projEnd = projectManager.config.endFrame;
  const fps = projectManager.config.fps || 60;
  const curF = Math.round(projectManager.currentFrame);
  const kf = projectManager.keyframeEngine;

  const anchor = options.anchor || (preset.id === 'draw-out' || preset.id === 'draw-reverse' || preset.id === 'stroke-fade-out' ? 'end' : 'playhead');
  const durationSec = options.durationSec ?? 1.5;
  const cascadeFrames = Math.max(0, Number(options.cascadeFrames) || 0);
  const intensity = Math.max(0.4, Math.min(2, Number(options.intensity) || 1));
  const replaceExisting = options.replaceExisting !== false;

  const rawDur = durationSec === 'full'
    ? Math.max(4, projEnd - projStart)
    : Math.max(4, Math.round((Number(durationSec) || 1.5) * fps));

  projectManager.pushHistory();

  const setKf = (targetId, propertyId, frame, value, interpolation = 'ease-in-out', bezier = null) => {
    const payload = { objectId: targetId, propertyId, frame, fps, value, interpolation };
    if (bezier) payload.bezier = [...bezier];
    kf.setKeyframe(payload);
  };

  targets.forEach((target, idx) => {
    target.trackCollapsed = false;
    const p = target.props || (target.props = {});

    if (replaceExisting) {
      for (const pid of STROKE_ANIM_PROP_IDS) {
        kf.deleteKeyframesForProperty(target.id, pid);
      }
      p.pathDrawStart = 0;
      p.pathDrawProgress = 100;
      p.strokeGlow = 0;
      p.strokeDashoffset = 0;
      if (p._strokePresetDashAuto) {
        p.strokeDasharray = '';
        delete p._strokePresetDashAuto;
      }
    }

    // Ensure contour is visible
    if (!p.stroke || p.stroke === 'none') {
      p.stroke = p.fill && p.fill !== 'none' && p.fill !== 'transparent' ? p.fill : '#38bdf8';
    }
    const baseWidth = getRestingNumber(p.strokeWidth, 0) > 0.2 ? getRestingNumber(p.strokeWidth, 6) : 6;
    p.strokeWidth = baseWidth;
    const baseOpacity = getRestingNumber(p.strokeOpacity, 1) > 0.05 ? Math.min(1, getRestingNumber(p.strokeOpacity, 1)) : 1;

    const cascade = targets.length > 1 ? cascadeFrames : 0;
    let startF = projStart;
    let endF = projEnd;

    if (anchor === 'start') {
      startF = Math.min(projEnd - 4, projStart + idx * cascade);
      endF = Math.min(projEnd, startF + rawDur);
    } else if (anchor === 'end') {
      endF = Math.max(projStart + 4, projEnd - (targets.length - 1 - idx) * cascade);
      startF = Math.max(projStart, endF - rawDur);
    } else {
      const baseStart = Math.max(projStart, Math.min(projEnd - 4, curF));
      startF = Math.min(projEnd - 4, baseStart + idx * cascade);
      endF = Math.min(projEnd, startF + rawDur);
    }
    if (endF <= startF) endF = Math.min(projEnd, startF + 4);

    const span = Math.max(4, endF - startF);
    const fAt = (ratio) => clampFrame(startF + span * ratio, startF, endF);
    const midF = fAt(0.5);

    switch (preset.id) {
      case 'draw-in': {
        setKf(target.id, 'pathDrawProgress', startF, 0, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'pathDrawProgress', endF, 100, 'ease-out');
        break;
      }
      case 'draw-center': {
        setKf(target.id, 'pathDrawStart', startF, 50, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'pathDrawStart', endF, 0, 'ease-out');
        setKf(target.id, 'pathDrawProgress', startF, 50, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'pathDrawProgress', endF, 100, 'ease-out');
        break;
      }
      case 'snake-trim': {
        const segLen = Math.round(Math.max(16, Math.min(45, 28 * intensity)));
        setKf(target.id, 'pathDrawStart', startF, 0, 'ease-in');
        setKf(target.id, 'pathDrawStart', fAt(0.28), 0, 'linear');
        setKf(target.id, 'pathDrawStart', fAt(0.75), 100 - segLen, 'ease-out');
        setKf(target.id, 'pathDrawStart', endF, 100, 'ease-out');

        setKf(target.id, 'pathDrawProgress', startF, 0, 'ease-out');
        setKf(target.id, 'pathDrawProgress', fAt(0.28), segLen, 'linear');
        setKf(target.id, 'pathDrawProgress', fAt(0.75), 100, 'ease-out');
        setKf(target.id, 'pathDrawProgress', endF, 100, 'ease-out');
        break;
      }
      case 'draw-loop': {
        setKf(target.id, 'pathDrawProgress', startF, 0, 'ease-out');
        setKf(target.id, 'pathDrawProgress', midF, 100, 'ease-in-out');
        setKf(target.id, 'pathDrawStart', startF, 0, 'ease-in');
        setKf(target.id, 'pathDrawStart', midF, 0, 'ease-in');
        setKf(target.id, 'pathDrawStart', endF, 100, 'ease-in-out');
        break;
      }
      case 'draw-out': {
        setKf(target.id, 'pathDrawStart', startF, 0, 'ease-in');
        setKf(target.id, 'pathDrawStart', endF, 100, 'ease-in-out');
        break;
      }
      case 'draw-reverse': {
        setKf(target.id, 'pathDrawProgress', startF, 100, 'ease-in');
        setKf(target.id, 'pathDrawProgress', endF, 0, 'ease-in-out');
        break;
      }
      case 'marching-ants': {
        if (!p.strokeDasharray) {
          p.strokeDasharray = '24 14';
          p._strokePresetDashAuto = true;
        }
        setKf(target.id, 'strokeDashoffset', startF, 0, 'linear');
        setKf(target.id, 'strokeDashoffset', endF, -Math.round(320 * intensity), 'linear');
        break;
      }
      case 'marching-reverse': {
        if (!p.strokeDasharray) {
          p.strokeDasharray = '24 14';
          p._strokePresetDashAuto = true;
        }
        setKf(target.id, 'strokeDashoffset', startF, 0, 'linear');
        setKf(target.id, 'strokeDashoffset', endF, Math.round(320 * intensity), 'linear');
        break;
      }
      case 'laser-beam': {
        p.strokeDasharray = '90 160';
        p._strokePresetDashAuto = true;
        setKf(target.id, 'strokeDashoffset', startF, 0, 'linear');
        setKf(target.id, 'strokeDashoffset', endF, -Math.round(500 * intensity), 'linear');
        setKf(target.id, 'strokeGlow', startF, Math.round(10 * intensity), 'ease-in-out');
        setKf(target.id, 'strokeGlow', midF, Math.round(18 * intensity), 'ease-in-out');
        setKf(target.id, 'strokeGlow', endF, Math.round(10 * intensity), 'ease-in-out');
        break;
      }
      case 'dash-expand': {
        const dashMax = Math.round(48 * intensity);
        p._strokePresetDashAuto = true;
        setKf(target.id, 'strokeDasharray', startF, '2 26', 'ease-in-out');
        setKf(target.id, 'strokeDasharray', midF, `${dashMax} 12`, 'ease-in-out');
        setKf(target.id, 'strokeDasharray', endF, '2 26', 'ease-in-out');
        break;
      }
      case 'dash-morph': {
        p._strokePresetDashAuto = true;
        setKf(target.id, 'strokeDasharray', startF, '3 24', 'ease-out');
        setKf(target.id, 'strokeDasharray', endF, '120 0', 'ease-in-out');
        break;
      }
      case 'stroke-pulse': {
        const peakW = Math.round((baseWidth + 10 * intensity) * 10) / 10;
        setKf(target.id, 'strokeWidth', startF, baseWidth, 'ease-out');
        setKf(target.id, 'strokeWidth', midF, peakW, 'ease-in-out');
        setKf(target.id, 'strokeWidth', endF, baseWidth, 'ease-in-out');
        break;
      }
      case 'stroke-breathe': {
        const minW = Math.max(1, Math.round(baseWidth * 0.45 * 10) / 10);
        const maxW = Math.round(baseWidth * (1 + 0.8 * intensity) * 10) / 10;
        setKf(target.id, 'strokeWidth', startF, minW, 'ease-in-out');
        setKf(target.id, 'strokeWidth', midF, maxW, 'ease-in-out');
        setKf(target.id, 'strokeWidth', endF, minW, 'ease-in-out');
        setKf(target.id, 'strokeOpacity', startF, 0.35, 'ease-in-out');
        setKf(target.id, 'strokeOpacity', midF, baseOpacity, 'ease-in-out');
        setKf(target.id, 'strokeOpacity', endF, 0.35, 'ease-in-out');
        break;
      }
      case 'stroke-glow': {
        const peakGlow = Math.round(22 * intensity);
        setKf(target.id, 'strokeGlow', startF, 2, 'ease-in-out');
        setKf(target.id, 'strokeGlow', fAt(0.28), peakGlow, 'ease-in-out');
        setKf(target.id, 'strokeGlow', midF, 5, 'ease-in-out');
        setKf(target.id, 'strokeGlow', fAt(0.76), Math.round(peakGlow * 0.85), 'ease-in-out');
        setKf(target.id, 'strokeGlow', endF, 2, 'ease-in-out');
        break;
      }
      case 'stroke-flash': {
        const lowOp = Math.max(0.05, 1 - 0.85 * Math.min(1.1, intensity));
        setKf(target.id, 'strokeOpacity', startF, baseOpacity, 'ease-in-out');
        setKf(target.id, 'strokeOpacity', fAt(0.2), lowOp, 'ease-in-out');
        setKf(target.id, 'strokeOpacity', fAt(0.42), baseOpacity, 'ease-in-out');
        setKf(target.id, 'strokeOpacity', fAt(0.68), lowOp, 'ease-in-out');
        setKf(target.id, 'strokeOpacity', endF, baseOpacity, 'ease-in-out');
        break;
      }
      case 'stroke-color-cycle': {
        const baseColor = p.stroke || '#f8fafc';
        setKf(target.id, 'stroke', startF, baseColor, 'linear');
        setKf(target.id, 'stroke', fAt(0.33), '#38bdf8', 'linear');
        setKf(target.id, 'stroke', fAt(0.66), '#f59e0b', 'linear');
        setKf(target.id, 'stroke', endF, baseColor, 'linear');
        break;
      }
      case 'stroke-fade-in': {
        setKf(target.id, 'strokeOpacity', startF, 0, 'ease-out');
        setKf(target.id, 'strokeOpacity', endF, baseOpacity, 'ease-in-out');
        setKf(target.id, 'strokeWidth', startF, 0, 'ease-out');
        setKf(target.id, 'strokeWidth', endF, baseWidth, 'ease-in-out');
        break;
      }
      case 'stroke-fade-out': {
        setKf(target.id, 'strokeOpacity', startF, baseOpacity, 'ease-in');
        setKf(target.id, 'strokeOpacity', endF, 0, 'ease-in-out');
        break;
      }
      default:
        break;
    }

    p._lastStrokePreset = preset.id;
  });

  projectManager.emitChange('stroke-preset');
  return { appliedCount: targets.length, skippedCount, preset };
}

export function getStrokePresetIconSvg(iconName) {
  const attrs = 'viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
  switch (iconName) {
    case 'draw-in':
      return `<svg ${attrs}><path d="M4 18c4-11 10 3 16-10"/><circle cx="20" cy="8" r="1.6" fill="currentColor"/></svg>`;
    case 'draw-center':
      return `<svg ${attrs}><path d="M4 12h16"/><polyline points="7 9 4 12 7 15"/><polyline points="17 9 20 12 17 15"/></svg>`;
    case 'snake-trim':
      return `<svg ${attrs}><rect x="4" y="6" width="16" height="12" rx="4" stroke-dasharray="14 30"/><circle cx="17" cy="6" r="1.5" fill="currentColor"/></svg>`;
    case 'draw-loop':
      return `<svg ${attrs}><path d="M4 14a8 8 0 0 1 14-5"/><polyline points="15 5 19 9 14 10"/><path d="M20 12a8 8 0 0 1-14 5" opacity="0.5"/></svg>`;
    case 'draw-out':
      return `<svg ${attrs}><path d="M4 17c4-9 10 2 16-9" stroke-dasharray="6 4"/><path d="M4 5l4 4M8 5l-4 4"/></svg>`;
    case 'draw-reverse':
      return `<svg ${attrs}><path d="M20 17c-4-9-10 2-16-9"/><polyline points="8 6 4 8 6 12"/></svg>`;
    case 'marching':
      return `<svg ${attrs}><path d="M4 12h4M10 12h4M16 12h4"/><polyline points="17 9 20 12 17 15"/></svg>`;
    case 'marching-rev':
      return `<svg ${attrs}><path d="M4 12h4M10 12h4M16 12h4"/><polyline points="7 9 4 12 7 15"/></svg>`;
    case 'laser':
      return `<svg ${attrs}><path d="M3 12h12" stroke-width="2.6"/><path d="M18 12h3" stroke-dasharray="1 2"/><circle cx="15" cy="12" r="2" fill="currentColor"/></svg>`;
    case 'dash-expand':
      return `<svg ${attrs}><path d="M3 8h2M8 8h2M13 8h2M18 8h3" opacity="0.55"/><path d="M3 16h8M14 16h7"/></svg>`;
    case 'dash-morph':
      return `<svg ${attrs}><path d="M4 8h2M9 8h2M14 8h2M19 8h1" opacity="0.55"/><path d="M4 16h16"/></svg>`;
    case 'pulse':
      return `<svg ${attrs}><rect x="5" y="5" width="14" height="14" rx="3" stroke-width="3"/></svg>`;
    case 'breathe':
      return `<svg ${attrs}><circle cx="12" cy="12" r="7" stroke-width="2.5"/><circle cx="12" cy="12" r="3.5" opacity="0.55"/></svg>`;
    case 'glow':
      return `<svg ${attrs}><circle cx="12" cy="12" r="5"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/></svg>`;
    case 'flash':
      return `<svg ${attrs}><polygon points="13 3 6 14 12 14 11 21 18 10 12 10 13 3"/></svg>`;
    case 'color-cycle':
      return `<svg ${attrs}><circle cx="12" cy="12" r="7" stroke-dasharray="14 6"/><circle cx="17.5" cy="7.5" r="2" fill="currentColor"/></svg>`;
    case 'fade-in':
      return `<svg ${attrs}><rect x="5" y="5" width="14" height="14" rx="3" stroke-dasharray="3 2.5"/></svg>`;
    case 'fade-out':
      return `<svg ${attrs}><rect x="5" y="5" width="14" height="14" rx="3" opacity="0.45"/><path d="M5 19L19 5"/></svg>`;
    default:
      return `<svg ${attrs}><path d="M4 12h16"/></svg>`;
  }
}
