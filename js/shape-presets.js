/**
 * ShapePresets
 * Curated motion-graphics animation presets for geometric SVG shapes,
 * paths, and groups with intensity scaling, timing anchors, and stagger cascades.
 */

import { EASING_PRESETS } from './interpolation-engine.js';

export const SHAPE_PRESET_CATEGORIES = [
  { id: 'in', label: 'Entrada (In)' },
  { id: 'emphasis', label: 'Ênfase & Loop' },
  { id: 'stroke', label: 'Traçado & Geometria' },
  { id: 'out', label: 'Saída (Out)' },
];

export const SHAPE_PRESETS = [
  // ---- Entrada (In) ----
  {
    id: 'fade-in',
    category: 'in',
    label: 'Fade In',
    hint: 'Opacidade suave',
    icon: 'fade-in',
  },
  {
    id: 'pop-in',
    category: 'in',
    label: 'Pop Elástico',
    hint: 'Escala com overshoot',
    icon: 'pop',
  },
  {
    id: 'bounce-drop',
    category: 'in',
    label: 'Queda Bounce',
    hint: 'Quique gravitacional',
    icon: 'bounce',
  },
  {
    id: 'elastic-pop',
    category: 'in',
    label: 'Mola Elástica',
    hint: 'Entrada elástica',
    icon: 'elastic',
  },
  {
    id: 'slide-up',
    category: 'in',
    label: 'Subir Suave',
    hint: 'Deslizar de baixo',
    icon: 'slide-up',
  },
  {
    id: 'slide-left',
    category: 'in',
    label: 'Deslizar Esq.',
    hint: 'Entrar da direita',
    icon: 'slide-left',
  },
  {
    id: 'zoom-blur',
    category: 'in',
    label: 'Zoom Foco',
    hint: 'Aproximação + blur',
    icon: 'zoom-blur',
  },
  {
    id: 'spin-in',
    category: 'in',
    label: 'Giro Entrada',
    hint: 'Rotação + escala',
    icon: 'spin',
  },
  {
    id: 'wipe-reveal',
    category: 'in',
    label: 'Cortina Dir.',
    hint: 'Máscara linear',
    icon: 'wipe',
  },
  {
    id: 'iris-reveal',
    category: 'in',
    label: 'Íris Circular',
    hint: 'Abertura radial',
    icon: 'iris',
  },

  // ---- Ênfase & Loop ----
  {
    id: 'pulse',
    category: 'emphasis',
    label: 'Pulso',
    hint: 'Batimento de escala',
    icon: 'pulse',
  },
  {
    id: 'float',
    category: 'emphasis',
    label: 'Flutuar',
    hint: 'Levitação contínua',
    icon: 'float',
  },
  {
    id: 'spin-360',
    category: 'emphasis',
    label: 'Giro 360°',
    hint: 'Rotação completa',
    icon: 'spin',
  },
  {
    id: 'swing',
    category: 'emphasis',
    label: 'Pêndulo',
    hint: 'Balanço angular',
    icon: 'swing',
  },
  {
    id: 'squash-stretch',
    category: 'emphasis',
    label: 'Squash & Hop',
    hint: 'Salto elástico',
    icon: 'bounce',
  },
  {
    id: 'jelly',
    category: 'emphasis',
    label: 'Gelatina',
    hint: 'Inclinação elástica',
    icon: 'jelly',
  },
  {
    id: 'heartbeat-glow',
    category: 'emphasis',
    label: 'Brilho Neon',
    hint: 'Pulso luminoso',
    icon: 'glow',
    requiresPaintable: true,
  },
  {
    id: 'hue-cycle',
    category: 'emphasis',
    label: 'Ciclo Matiz',
    hint: 'Variação cromática',
    icon: 'hue',
  },

  // ---- Traçado & Geometria ----
  {
    id: 'draw-stroke',
    category: 'stroke',
    label: 'Desenhar Linha',
    hint: 'Traçado progressivo',
    icon: 'draw',
    requiresPaintable: true,
  },
  {
    id: 'dash-flow',
    category: 'stroke',
    label: 'Fluxo Tracejado',
    hint: 'Marcha contínua',
    icon: 'dash',
    requiresPaintable: true,
  },
  {
    id: 'stroke-expand',
    category: 'stroke',
    label: 'Pulso Borda',
    hint: 'Espessura animada',
    icon: 'stroke-pulse',
    requiresPaintable: true,
  },
  {
    id: 'morph-geo',
    category: 'stroke',
    label: 'Morfo Forma',
    hint: 'Cantos / raio / proporção',
    icon: 'morph',
    requiresPaintable: true,
  },

  // ---- Saída (Out) ----
  {
    id: 'fade-out',
    category: 'out',
    label: 'Fade Out',
    hint: 'Desaparecer suave',
    icon: 'fade-out',
  },
  {
    id: 'pop-out',
    category: 'out',
    label: 'Encolher Pop',
    hint: 'Antecipação + sair',
    icon: 'pop-out',
  },
  {
    id: 'slide-out-down',
    category: 'out',
    label: 'Descer & Sair',
    hint: 'Deslizar para baixo',
    icon: 'slide-down',
  },
  {
    id: 'wipe-out',
    category: 'out',
    label: 'Cortina Saída',
    hint: 'Fechamento linear',
    icon: 'wipe-out',
  },
];

export function getShapePresetById(id) {
  return SHAPE_PRESETS.find((p) => p.id === id) || null;
}

function clampFrame(frame, minF, maxF) {
  return Math.max(minF, Math.min(maxF, Math.round(frame)));
}

function getRestingNumber(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Apply a geometric shape animation preset to one or more layers.
 * Preserves resting positions/colors and supports undo history via ProjectManager.
 */
export function applyShapePreset(projectManager, layers, presetId, options = {}) {
  const preset = getShapePresetById(presetId);
  if (!preset || !projectManager) {
    return { appliedCount: 0, skippedCount: 0, preset: null };
  }

  const list = (Array.isArray(layers) ? layers : [layers]).filter(Boolean);
  const targets = list.filter((l) => !l.locked && (!preset.requiresPaintable || l.type !== 'group'));
  const skippedCount = list.length - targets.length;
  if (!targets.length) {
    return { appliedCount: 0, skippedCount, preset };
  }

  const projStart = projectManager.config.startFrame;
  const projEnd = projectManager.config.endFrame;
  const fps = projectManager.config.fps || 60;
  const curF = Math.round(projectManager.currentFrame);
  const kf = projectManager.keyframeEngine;

  const anchor = options.anchor || (preset.category === 'out' ? 'end' : 'playhead');
  const durationSec = options.durationSec ?? 1;
  const cascadeFrames = Math.max(0, Number(options.cascadeFrames) || 0);
  const intensity = Math.max(0.4, Math.min(2, Number(options.intensity) || 1));
  const replaceExisting = options.replaceExisting !== false;

  const rawDur = durationSec === 'full'
    ? Math.max(4, projEnd - projStart)
    : Math.max(4, Math.round((Number(durationSec) || 1) * fps));

  projectManager.pushHistory();

  const setKf = (targetId, propertyId, frame, value, interpolation = 'ease-in-out', bezier = null) => {
    const payload = { objectId: targetId, propertyId, frame, fps, value, interpolation };
    if (bezier) payload.bezier = [...bezier];
    kf.setKeyframe(payload);
  };

  targets.forEach((target, idx) => {
    target.trackCollapsed = false;

    if (replaceExisting) {
      kf.deleteKeyframesForObject(target.id);
      if (target.props) {
        if (target.props.clipType && target.props.clipType !== 'none') {
          target.props.clipType = 'none';
          target.props.maskSizeW = 100;
          target.props.maskSizeH = 100;
        }
        target.props.pathDrawStart = 0;
        target.props.pathDrawProgress = 100;
      }
    }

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

    const p = target.props || {};
    const baseTX = getRestingNumber(p.translateX, 0);
    const baseTY = getRestingNumber(p.translateY, 0);
    const baseRot = getRestingNumber(p.rotate, 0);
    const baseSX = Math.abs(getRestingNumber(p.scaleX, 1)) > 0.05 ? getRestingNumber(p.scaleX, 1) : 1;
    const baseSY = Math.abs(getRestingNumber(p.scaleY, 1)) > 0.05 ? getRestingNumber(p.scaleY, 1) : 1;
    const baseOpacity = getRestingNumber(p.opacity, 1) > 0.05 ? Math.min(1, getRestingNumber(p.opacity, 1)) : 1;

    const slideDist = Math.round(140 * intensity);
    const rotAmp = Math.round(18 * intensity);
    const pulseBoost = 1 + 0.2 * intensity;

    switch (preset.id) {
      case 'fade-in': {
        setKf(target.id, 'opacity', startF, 0, 'ease-out');
        setKf(target.id, 'opacity', endF, baseOpacity, 'ease-in-out');
        break;
      }
      case 'pop-in': {
        const fPeak = Math.max(startF + 1, Math.min(endF - 1, fAt(0.7)));
        const peakMult = 1 + 0.14 * intensity;
        setKf(target.id, 'scaleX', startF, 0, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'scaleX', fPeak, baseSX * peakMult, 'ease-in-out');
        setKf(target.id, 'scaleX', endF, baseSX, 'ease-in-out');

        setKf(target.id, 'scaleY', startF, 0, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'scaleY', fPeak, baseSY * peakMult, 'ease-in-out');
        setKf(target.id, 'scaleY', endF, baseSY, 'ease-in-out');

        setKf(target.id, 'opacity', startF, 0, 'ease-out');
        setKf(target.id, 'opacity', fAt(0.35), baseOpacity, 'ease-out');
        break;
      }
      case 'bounce-drop': {
        const dropDist = Math.round(220 * intensity);
        setKf(target.id, 'translateY', startF, baseTY - dropDist, 'bounce');
        setKf(target.id, 'translateY', endF, baseTY, 'ease-out');
        setKf(target.id, 'opacity', startF, 0, 'ease-out');
        setKf(target.id, 'opacity', fAt(0.28), baseOpacity, 'ease-out');
        break;
      }
      case 'elastic-pop': {
        setKf(target.id, 'scaleX', startF, baseSX * 0.15, 'elastic');
        setKf(target.id, 'scaleX', endF, baseSX, 'ease-out');
        setKf(target.id, 'scaleY', startF, baseSY * 0.15, 'elastic');
        setKf(target.id, 'scaleY', endF, baseSY, 'ease-out');
        setKf(target.id, 'opacity', startF, 0, 'ease-out');
        setKf(target.id, 'opacity', fAt(0.25), baseOpacity, 'ease-out');
        break;
      }
      case 'slide-up': {
        setKf(target.id, 'translateY', startF, baseTY + slideDist, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'translateY', endF, baseTY, 'ease-out');
        setKf(target.id, 'opacity', startF, 0, 'ease-out');
        setKf(target.id, 'opacity', fAt(0.65), baseOpacity, 'ease-out');
        break;
      }
      case 'slide-left': {
        setKf(target.id, 'translateX', startF, baseTX + slideDist, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'translateX', endF, baseTX, 'ease-out');
        setKf(target.id, 'opacity', startF, 0, 'ease-out');
        setKf(target.id, 'opacity', fAt(0.65), baseOpacity, 'ease-out');
        break;
      }
      case 'zoom-blur': {
        const startScale = 1 + 0.55 * intensity;
        setKf(target.id, 'scaleX', startF, baseSX * startScale, 'ease-out');
        setKf(target.id, 'scaleX', endF, baseSX, 'ease-in-out');
        setKf(target.id, 'scaleY', startF, baseSY * startScale, 'ease-out');
        setKf(target.id, 'scaleY', endF, baseSY, 'ease-in-out');
        setKf(target.id, 'filterBlur', startF, Math.round(16 * intensity), 'ease-out');
        setKf(target.id, 'filterBlur', endF, getRestingNumber(p.filterBlur, 0), 'ease-in-out');
        setKf(target.id, 'opacity', startF, 0, 'ease-out');
        setKf(target.id, 'opacity', fAt(0.6), baseOpacity, 'ease-out');
        break;
      }
      case 'spin-in': {
        const spinDeg = Math.round(180 * intensity);
        setKf(target.id, 'rotate', startF, baseRot - spinDeg, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'rotate', endF, baseRot, 'ease-out');
        setKf(target.id, 'scaleX', startF, baseSX * 0.25, 'ease-out');
        setKf(target.id, 'scaleX', endF, baseSX, 'ease-out');
        setKf(target.id, 'scaleY', startF, baseSY * 0.25, 'ease-out');
        setKf(target.id, 'scaleY', endF, baseSY, 'ease-out');
        setKf(target.id, 'opacity', startF, 0, 'ease-out');
        setKf(target.id, 'opacity', fAt(0.45), baseOpacity, 'ease-out');
        break;
      }
      case 'wipe-reveal': {
        p.clipType = 'wipe-right';
        p.maskPositionX = 50;
        p.maskPositionY = 50;
        p.maskSizeH = 100;
        setKf(target.id, 'clipType', startF, 'wipe-right', 'discrete');
        setKf(target.id, 'maskSizeW', startF, 0, 'cubic-bezier', EASING_PRESETS.snappy);
        setKf(target.id, 'maskSizeW', endF, 100, 'ease-out');
        break;
      }
      case 'iris-reveal': {
        p.clipType = 'circle';
        p.maskPositionX = 50;
        p.maskPositionY = 50;
        setKf(target.id, 'clipType', startF, 'circle', 'discrete');
        setKf(target.id, 'maskSizeW', startF, 0, 'ease-out');
        setKf(target.id, 'maskSizeW', endF, 145, 'ease-in-out');
        setKf(target.id, 'maskSizeH', startF, 0, 'ease-out');
        setKf(target.id, 'maskSizeH', endF, 145, 'ease-in-out');
        break;
      }
      case 'pulse': {
        const f1 = fAt(0.25);
        const f3 = fAt(0.75);
        const peak2 = 1 + 0.12 * intensity;
        setKf(target.id, 'scaleX', startF, baseSX, 'ease-out');
        setKf(target.id, 'scaleX', f1, baseSX * pulseBoost, 'ease-in-out');
        setKf(target.id, 'scaleX', midF, baseSX, 'ease-out');
        setKf(target.id, 'scaleX', f3, baseSX * peak2, 'ease-in-out');
        setKf(target.id, 'scaleX', endF, baseSX, 'ease-in-out');

        setKf(target.id, 'scaleY', startF, baseSY, 'ease-out');
        setKf(target.id, 'scaleY', f1, baseSY * pulseBoost, 'ease-in-out');
        setKf(target.id, 'scaleY', midF, baseSY, 'ease-out');
        setKf(target.id, 'scaleY', f3, baseSY * peak2, 'ease-in-out');
        setKf(target.id, 'scaleY', endF, baseSY, 'ease-in-out');
        break;
      }
      case 'float': {
        const lift = Math.round(34 * intensity);
        setKf(target.id, 'translateY', startF, baseTY, 'ease-in-out');
        setKf(target.id, 'translateY', fAt(0.35), baseTY - lift, 'ease-in-out');
        setKf(target.id, 'translateY', fAt(0.72), baseTY + Math.round(lift * 0.55), 'ease-in-out');
        setKf(target.id, 'translateY', endF, baseTY, 'ease-in-out');
        break;
      }
      case 'spin-360': {
        const turns = intensity >= 1.5 ? 720 : 360;
        setKf(target.id, 'rotate', startF, baseRot, 'linear');
        setKf(target.id, 'rotate', endF, baseRot + turns, 'linear');
        break;
      }
      case 'swing': {
        setKf(target.id, 'rotate', startF, baseRot, 'ease-in-out');
        setKf(target.id, 'rotate', fAt(0.22), baseRot - rotAmp, 'ease-in-out');
        setKf(target.id, 'rotate', fAt(0.52), baseRot + rotAmp, 'ease-in-out');
        setKf(target.id, 'rotate', fAt(0.78), baseRot - Math.round(rotAmp * 0.45), 'ease-in-out');
        setKf(target.id, 'rotate', endF, baseRot, 'ease-in-out');
        break;
      }
      case 'squash-stretch': {
        const hop = Math.round(90 * intensity);
        const fSquash = fAt(0.18);
        const fPeak = fAt(0.5);
        const fLand = fAt(0.82);

        setKf(target.id, 'scaleX', startF, baseSX, 'ease-out');
        setKf(target.id, 'scaleX', fSquash, baseSX * (1 + 0.22 * intensity), 'ease-out');
        setKf(target.id, 'scaleX', fPeak, baseSX * (1 - 0.14 * intensity), 'ease-in-out');
        setKf(target.id, 'scaleX', fLand, baseSX * (1 + 0.18 * intensity), 'ease-out');
        setKf(target.id, 'scaleX', endF, baseSX, 'ease-in-out');

        setKf(target.id, 'scaleY', startF, baseSY, 'ease-out');
        setKf(target.id, 'scaleY', fSquash, baseSY * (1 - 0.2 * intensity), 'ease-out');
        setKf(target.id, 'scaleY', fPeak, baseSY * (1 + 0.18 * intensity), 'ease-in-out');
        setKf(target.id, 'scaleY', fLand, baseSY * (1 - 0.16 * intensity), 'ease-out');
        setKf(target.id, 'scaleY', endF, baseSY, 'ease-in-out');

        setKf(target.id, 'translateY', startF, baseTY, 'ease-out');
        setKf(target.id, 'translateY', fSquash, baseTY + Math.round(14 * intensity), 'ease-out');
        setKf(target.id, 'translateY', fPeak, baseTY - hop, 'ease-in');
        setKf(target.id, 'translateY', fLand, baseTY + Math.round(8 * intensity), 'ease-out');
        setKf(target.id, 'translateY', endF, baseTY, 'ease-in-out');
        break;
      }
      case 'jelly': {
        const sk = Math.round(16 * intensity);
        setKf(target.id, 'skewX', startF, 0, 'ease-out');
        setKf(target.id, 'skewX', fAt(0.25), -sk, 'ease-in-out');
        setKf(target.id, 'skewX', fAt(0.55), Math.round(sk * 0.72), 'ease-in-out');
        setKf(target.id, 'skewX', fAt(0.8), -Math.round(sk * 0.32), 'ease-in-out');
        setKf(target.id, 'skewX', endF, 0, 'ease-in-out');
        break;
      }
      case 'heartbeat-glow': {
        if (!p.stroke || p.stroke === 'none') p.stroke = p.fill && p.fill !== 'none' ? p.fill : '#38bdf8';
        if ((p.strokeWidth || 0) === 0) p.strokeWidth = 4;
        const glowPeak = Math.round(22 * intensity);
        setKf(target.id, 'strokeGlow', startF, 2, 'ease-in-out');
        setKf(target.id, 'strokeGlow', fAt(0.28), glowPeak, 'ease-in-out');
        setKf(target.id, 'strokeGlow', midF, 5, 'ease-in-out');
        setKf(target.id, 'strokeGlow', fAt(0.75), Math.round(glowPeak * 0.8), 'ease-in-out');
        setKf(target.id, 'strokeGlow', endF, 2, 'ease-in-out');
        break;
      }
      case 'hue-cycle': {
        const baseHue = getRestingNumber(p.filterHueRotate, 0);
        setKf(target.id, 'filterHueRotate', startF, baseHue, 'linear');
        setKf(target.id, 'filterHueRotate', endF, baseHue + 360, 'linear');
        break;
      }
      case 'draw-stroke': {
        if (!p.stroke || p.stroke === 'none') p.stroke = p.fill && p.fill !== 'none' ? p.fill : '#38bdf8';
        if ((p.strokeWidth || 0) === 0) p.strokeWidth = 8;
        setKf(target.id, 'pathDrawProgress', startF, 0, 'ease-out');
        setKf(target.id, 'pathDrawProgress', endF, 100, 'ease-in-out');
        break;
      }
      case 'dash-flow': {
        if (!p.stroke || p.stroke === 'none') p.stroke = p.fill && p.fill !== 'none' ? p.fill : '#38bdf8';
        if ((p.strokeWidth || 0) === 0) p.strokeWidth = 6;
        if (!p.strokeDasharray) p.strokeDasharray = '24 14';
        setKf(target.id, 'strokeDashoffset', startF, 0, 'linear');
        setKf(target.id, 'strokeDashoffset', endF, -Math.round(280 * intensity), 'linear');
        break;
      }
      case 'stroke-expand': {
        if (!p.stroke || p.stroke === 'none') p.stroke = '#f8fafc';
        const baseSw = getRestingNumber(p.strokeWidth, 4) || 4;
        const peakSw = Math.max(8, Math.round(baseSw + 14 * intensity));
        setKf(target.id, 'strokeWidth', startF, baseSw, 'ease-out');
        setKf(target.id, 'strokeWidth', midF, peakSw, 'ease-in-out');
        setKf(target.id, 'strokeWidth', endF, baseSw, 'ease-in-out');
        break;
      }
      case 'morph-geo': {
        if (target.type === 'rect') {
          const baseRx = getRestingNumber(p.rx, 0);
          const maxR = Math.max(24, Math.round(Math.min(getRestingNumber(p.width, 200), getRestingNumber(p.height, 200)) * 0.5));
          const targetR = baseRx > maxR * 0.6 ? 0 : Math.round(maxR * Math.min(1, intensity));
          setKf(target.id, 'rx', startF, baseRx, 'ease-in-out');
          setKf(target.id, 'rx', midF, targetR, 'ease-in-out');
          setKf(target.id, 'rx', endF, baseRx, 'ease-in-out');
          setKf(target.id, 'ry', startF, getRestingNumber(p.ry, baseRx), 'ease-in-out');
          setKf(target.id, 'ry', midF, targetR, 'ease-in-out');
          setKf(target.id, 'ry', endF, getRestingNumber(p.ry, baseRx), 'ease-in-out');
        } else if (target.type === 'circle') {
          const baseR = getRestingNumber(p.r, 120);
          setKf(target.id, 'r', startF, baseR, 'ease-in-out');
          setKf(target.id, 'r', fAt(0.35), Math.round(baseR * (1 + 0.28 * intensity)), 'ease-in-out');
          setKf(target.id, 'r', fAt(0.7), Math.max(8, Math.round(baseR * (1 - 0.22 * intensity))), 'ease-in-out');
          setKf(target.id, 'r', endF, baseR, 'ease-in-out');
        } else if (target.type === 'ellipse') {
          const baseRx = getRestingNumber(p.rx, 180);
          const baseRy = getRestingNumber(p.ry, 110);
          setKf(target.id, 'rx', startF, baseRx, 'ease-in-out');
          setKf(target.id, 'rx', midF, Math.round(baseRx * (1 - 0.3 * intensity)), 'ease-in-out');
          setKf(target.id, 'rx', endF, baseRx, 'ease-in-out');
          setKf(target.id, 'ry', startF, baseRy, 'ease-in-out');
          setKf(target.id, 'ry', midF, Math.round(baseRy * (1 + 0.45 * intensity)), 'ease-in-out');
          setKf(target.id, 'ry', endF, baseRy, 'ease-in-out');
        } else {
          setKf(target.id, 'scaleX', startF, baseSX, 'ease-in-out');
          setKf(target.id, 'scaleX', fAt(0.35), baseSX * (1 + 0.24 * intensity), 'ease-in-out');
          setKf(target.id, 'scaleX', fAt(0.7), baseSX * (1 - 0.16 * intensity), 'ease-in-out');
          setKf(target.id, 'scaleX', endF, baseSX, 'ease-in-out');

          setKf(target.id, 'scaleY', startF, baseSY, 'ease-in-out');
          setKf(target.id, 'scaleY', fAt(0.35), baseSY * (1 - 0.18 * intensity), 'ease-in-out');
          setKf(target.id, 'scaleY', fAt(0.7), baseSY * (1 + 0.22 * intensity), 'ease-in-out');
          setKf(target.id, 'scaleY', endF, baseSY, 'ease-in-out');
        }
        break;
      }
      case 'fade-out': {
        setKf(target.id, 'opacity', startF, baseOpacity, 'ease-in');
        setKf(target.id, 'opacity', endF, 0, 'ease-in-out');
        break;
      }
      case 'pop-out': {
        const fAnticipate = Math.max(startF + 1, Math.min(endF - 1, fAt(0.28)));
        const peakMult = 1 + 0.14 * intensity;
        setKf(target.id, 'scaleX', startF, baseSX, 'ease-out');
        setKf(target.id, 'scaleX', fAnticipate, baseSX * peakMult, 'ease-in');
        setKf(target.id, 'scaleX', endF, 0, 'ease-in');

        setKf(target.id, 'scaleY', startF, baseSY, 'ease-out');
        setKf(target.id, 'scaleY', fAnticipate, baseSY * peakMult, 'ease-in');
        setKf(target.id, 'scaleY', endF, 0, 'ease-in');

        setKf(target.id, 'opacity', fAt(0.55), baseOpacity, 'ease-in');
        setKf(target.id, 'opacity', endF, 0, 'ease-in');
        break;
      }
      case 'slide-out-down': {
        setKf(target.id, 'translateY', startF, baseTY, 'ease-in');
        setKf(target.id, 'translateY', endF, baseTY + slideDist, 'ease-in');
        setKf(target.id, 'opacity', fAt(0.25), baseOpacity, 'ease-in');
        setKf(target.id, 'opacity', endF, 0, 'ease-in');
        break;
      }
      case 'wipe-out': {
        p.clipType = 'wipe-right';
        p.maskPositionX = 50;
        p.maskPositionY = 50;
        p.maskSizeH = 100;
        setKf(target.id, 'clipType', startF, 'wipe-right', 'discrete');
        setKf(target.id, 'maskSizeW', startF, 100, 'ease-in');
        setKf(target.id, 'maskSizeW', endF, 0, 'ease-in-out');
        break;
      }
      default:
        break;
    }

    if (target.props) {
      target.props._lastShapePreset = preset.id;
    }
  });

  projectManager.emitChange('shape-preset');
  return { appliedCount: targets.length, skippedCount, preset };
}

export function getShapePresetIconSvg(iconName) {
  const attrs = 'viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
  switch (iconName) {
    case 'fade-in':
      return `<svg ${attrs}><circle cx="12" cy="12" r="7" stroke-dasharray="3 2.5"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/></svg>`;
    case 'fade-out':
      return `<svg ${attrs}><circle cx="12" cy="12" r="7" stroke-dasharray="2 3.5" opacity="0.6"/><path d="M5 19L19 5"/></svg>`;
    case 'pop':
      return `<svg ${attrs}><rect x="6" y="6" width="12" height="12" rx="3"/><path d="M4 4l2.5 2.5M20 4l-2.5 2.5M4 20l2.5-2.5M20 20l-2.5-2.5"/></svg>`;
    case 'pop-out':
      return `<svg ${attrs}><rect x="8" y="8" width="8" height="8" rx="2"/><path d="M4 4l3 3M20 4l-3 3M4 20l3-3M20 20l-3-3"/></svg>`;
    case 'bounce':
      return `<svg ${attrs}><circle cx="17" cy="7" r="2.5"/><path d="M4 19c3-8 6-8 8 0 1.5-4.5 3.5-4.5 5 0"/></svg>`;
    case 'elastic':
      return `<svg ${attrs}><path d="M4 12h3l2-6 3 12 3-9 2 3h3"/></svg>`;
    case 'slide-up':
      return `<svg ${attrs}><path d="M12 19V5"/><polyline points="7 10 12 5 17 10"/></svg>`;
    case 'slide-left':
      return `<svg ${attrs}><path d="M19 12H5"/><polyline points="10 7 5 12 10 17"/></svg>`;
    case 'slide-down':
      return `<svg ${attrs}><path d="M12 5v14"/><polyline points="7 14 12 19 17 14"/></svg>`;
    case 'zoom-blur':
      return `<svg ${attrs}><circle cx="11" cy="11" r="6"/><circle cx="11" cy="11" r="2.5"/><path d="M20 20l-4.2-4.2"/></svg>`;
    case 'wipe':
      return `<svg ${attrs}><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M12 5v14"/><path d="M14 12h4"/></svg>`;
    case 'wipe-out':
      return `<svg ${attrs}><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M12 5v14"/><path d="M10 12H6"/></svg>`;
    case 'iris':
      return `<svg ${attrs}><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/></svg>`;
    case 'pulse':
      return `<svg ${attrs}><path d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg>`;
    case 'float':
      return `<svg ${attrs}><path d="M4 9c2.5-2.5 5.5-2.5 8 0s5.5 2.5 8 0"/><path d="M4 15c2.5-2.5 5.5-2.5 8 0s5.5 2.5 8 0"/></svg>`;
    case 'spin':
      return `<svg ${attrs}><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>`;
    case 'swing':
      return `<svg ${attrs}><path d="M12 4v9"/><circle cx="12" cy="16" r="3"/><path d="M6 17c1.5 2 3.5 3 6 3s4.5-1 6-3"/></svg>`;
    case 'jelly':
      return `<svg ${attrs}><polygon points="7 5 19 5 17 19 5 19"/></svg>`;
    case 'glow':
      return `<svg ${attrs}><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/></svg>`;
    case 'hue':
      return `<svg ${attrs}><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 6.9 4H12z" fill="currentColor" opacity="0.5"/><path d="M12 20a8 8 0 0 1-6.9-4H12z" fill="currentColor"/></svg>`;
    case 'draw':
      return `<svg ${attrs}><path d="M4 18c4-11 10 3 16-10"/><circle cx="20" cy="8" r="1.5" fill="currentColor"/></svg>`;
    case 'dash':
      return `<svg ${attrs}><path d="M4 12h4M10 12h4M16 12h4"/></svg>`;
    case 'stroke-pulse':
      return `<svg ${attrs}><rect x="5" y="5" width="14" height="14" rx="3" stroke-width="3"/></svg>`;
    case 'morph':
      return `<svg ${attrs}><rect x="4" y="6" width="10" height="10" rx="1.5"/><circle cx="15" cy="14" r="5"/></svg>`;
    default:
      return `<svg ${attrs}><polygon points="12 4 20 19 4 19"/></svg>`;
  }
}
