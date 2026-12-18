/**
 * PropertyRegistry
 * Extensible registry of animatable SVG & CSS properties grouped by domain category.
 */

import {
  BUILTIN_FONT_FAMILIES,
  SPAN_PROP_DEFS,
  TEXT_ANIM_DIRECTIONS,
  TEXT_ANIM_EASINGS,
  TEXT_ANIM_UNITS,
  TEXT_CURSOR_STYLES,
  TEXT_REVEAL_MODES,
  parseSpanPropId,
} from './rich-text-engine.js';

export const PROPERTY_CATEGORIES = [
  { id: 'transform', label: 'Transformação' },
  { id: 'geometry', label: 'Geometria' },
  { id: 'fill', label: 'Preenchimento' },
  { id: 'gradient', label: 'Gradientes' },
  { id: 'stroke', label: 'Bordas e Traçados' },
  { id: 'filter', label: 'Filtros e Efeitos' },
  { id: 'opacity', label: 'Opacidade e Visibilidade' },
  { id: 'mask', label: 'Máscaras e Recortes' },
  { id: 'typography', label: 'Tipografia' },
  { id: 'advanced', label: 'Avançado' },
];

export const BUILTIN_PROPERTIES = [
  // 1. Transformação
  { id: 'translateX', label: 'Mover X', category: 'transform', type: 'number', default: 0, min: -4000, max: 4000, step: 1, unit: 'px', slider: [-600, 600] },
  { id: 'translateY', label: 'Mover Y', category: 'transform', type: 'number', default: 0, min: -4000, max: 4000, step: 1, unit: 'px', slider: [-600, 600] },
  { id: 'rotate', label: 'Rotação', category: 'transform', type: 'number', default: 0, min: -3600, max: 3600, step: 0.5, unit: '°', slider: [-360, 360] },
  { id: 'scaleX', label: 'Escala X', category: 'transform', type: 'number', default: 1, min: -20, max: 20, step: 0.01, unit: '', slider: [0, 3] },
  { id: 'scaleY', label: 'Escala Y', category: 'transform', type: 'number', default: 1, min: -20, max: 20, step: 0.01, unit: '', slider: [0, 3] },
  { id: 'skewX', label: 'Inclinação X', category: 'transform', type: 'number', default: 0, min: -89, max: 89, step: 0.5, unit: '°', slider: [-60, 60] },
  { id: 'skewY', label: 'Inclinação Y', category: 'transform', type: 'number', default: 0, min: -89, max: 89, step: 0.5, unit: '°', slider: [-60, 60] },
  { id: 'transformOriginX', label: 'Pivô X (%)', category: 'transform', type: 'number', default: 50, min: -200, max: 300, step: 1, unit: '%', slider: [0, 100] },
  { id: 'transformOriginY', label: 'Pivô Y (%)', category: 'transform', type: 'number', default: 50, min: -200, max: 300, step: 1, unit: '%', slider: [0, 100] },

  // 2. Geometria
  { id: 'x', label: 'Posição X', category: 'geometry', type: 'number', default: 0, min: -4000, max: 4000, step: 1, unit: 'px', shapes: ['rect', 'text', 'image', 'use'], slider: [0, 1080] },
  { id: 'y', label: 'Posição Y', category: 'geometry', type: 'number', default: 0, min: -4000, max: 4000, step: 1, unit: 'px', shapes: ['rect', 'text', 'image', 'use'], slider: [0, 1920] },
  { id: 'width', label: 'Largura', category: 'geometry', type: 'number', default: 200, min: 0, max: 8000, step: 1, unit: 'px', shapes: ['rect', 'image'], slider: [0, 1080] },
  { id: 'height', label: 'Altura', category: 'geometry', type: 'number', default: 200, min: 0, max: 8000, step: 1, unit: 'px', shapes: ['rect', 'image'], slider: [0, 1920] },
  { id: 'cx', label: 'Centro X', category: 'geometry', type: 'number', default: 540, min: -4000, max: 4000, step: 1, unit: 'px', shapes: ['circle', 'ellipse'], slider: [0, 1080] },
  { id: 'cy', label: 'Centro Y', category: 'geometry', type: 'number', default: 540, min: -4000, max: 4000, step: 1, unit: 'px', shapes: ['circle', 'ellipse'], slider: [0, 1920] },
  { id: 'r', label: 'Raio', category: 'geometry', type: 'number', default: 120, min: 0, max: 4000, step: 1, unit: 'px', shapes: ['circle'], slider: [0, 500] },
  { id: 'rx', label: 'Raio Canto X', category: 'geometry', type: 'number', default: 0, min: 0, max: 2000, step: 1, unit: 'px', shapes: ['rect', 'ellipse'], slider: [0, 300] },
  { id: 'ry', label: 'Raio Canto Y', category: 'geometry', type: 'number', default: 0, min: 0, max: 2000, step: 1, unit: 'px', shapes: ['rect', 'ellipse'], slider: [0, 300] },
  { id: 'x1', label: 'Linha X1', category: 'geometry', type: 'number', default: 100, min: -4000, max: 4000, step: 1, unit: 'px', shapes: ['line'], slider: [0, 1080] },
  { id: 'y1', label: 'Linha Y1', category: 'geometry', type: 'number', default: 100, min: -4000, max: 4000, step: 1, unit: 'px', shapes: ['line'], slider: [0, 1920] },
  { id: 'x2', label: 'Linha X2', category: 'geometry', type: 'number', default: 400, min: -4000, max: 4000, step: 1, unit: 'px', shapes: ['line'], slider: [0, 1080] },
  { id: 'y2', label: 'Linha Y2', category: 'geometry', type: 'number', default: 400, min: -4000, max: 4000, step: 1, unit: 'px', shapes: ['line'], slider: [0, 1920] },
  { id: 'd', label: 'Caminho SVG (Morph)', category: 'geometry', type: 'path', default: '', shapes: ['path'] },
  { id: 'points', label: 'Pontos (Polígono)', category: 'geometry', type: 'points', default: '', shapes: ['polygon', 'polyline'] },

  // 3. Preenchimento
  { id: 'fillMode', label: 'Modo de Preenchimento', category: 'fill', type: 'discrete', default: 'solid', options: ['none', 'solid', 'gradient'] },
  { id: 'fill', label: 'Cor de Preenchimento', category: 'fill', type: 'color', default: '#38bdf8' },
  { id: 'fillOpacity', label: 'Opacidade do Fill', category: 'fill', type: 'number', default: 1, min: 0, max: 1, step: 0.01, unit: '', slider: [0, 1] },
  { id: 'fillRule', label: 'Regra de Fill', category: 'fill', type: 'discrete', default: 'nonzero', options: ['nonzero', 'evenodd'] },

  // 4. Gradientes
  { id: 'gradientType', label: 'Tipo de Gradiente', category: 'gradient', type: 'discrete', default: 'linear', options: ['linear', 'radial', 'conic'] },
  { id: 'gradientAngle', label: 'Ângulo', category: 'gradient', type: 'number', default: 45, min: -3600, max: 3600, step: 1, unit: '°', slider: [0, 360] },
  { id: 'gradientCx', label: 'Centro X (%)', category: 'gradient', type: 'number', default: 50, min: -100, max: 200, step: 1, unit: '%', slider: [0, 100] },
  { id: 'gradientCy', label: 'Centro Y (%)', category: 'gradient', type: 'number', default: 50, min: -100, max: 200, step: 1, unit: '%', slider: [0, 100] },
  { id: 'gradientR', label: 'Raio Radial (%)', category: 'gradient', type: 'number', default: 55, min: 1, max: 300, step: 1, unit: '%', slider: [5, 150] },
  { id: 'gradientFx', label: 'Foco X (%)', category: 'gradient', type: 'number', default: 50, min: -100, max: 200, step: 1, unit: '%', slider: [0, 100] },
  { id: 'gradientFy', label: 'Foco Y (%)', category: 'gradient', type: 'number', default: 50, min: -100, max: 200, step: 1, unit: '%', slider: [0, 100] },
  { id: 'gradientStops', label: 'Paradas (Stops)', category: 'gradient', type: 'gradient', default: [{ offset: 0, color: '#38bdf8', opacity: 1 }, { offset: 100, color: '#f59e0b', opacity: 1 }] },

  // 5. Bordas e Traçados
  { id: 'stroke', label: 'Cor do Traçado', category: 'stroke', type: 'color', default: '#f8fafc' },
  { id: 'strokeWidth', label: 'Espessura', category: 'stroke', type: 'number', default: 4, min: 0, max: 200, step: 0.5, unit: 'px', slider: [0, 48] },
  { id: 'strokeOpacity', label: 'Opacidade da Borda', category: 'stroke', type: 'number', default: 1, min: 0, max: 1, step: 0.01, unit: '', slider: [0, 1] },
  { id: 'strokeDasharray', label: 'Dasharray', category: 'stroke', type: 'dasharray', default: '' },
  { id: 'strokeDashoffset', label: 'Dashoffset', category: 'stroke', type: 'number', default: 0, min: -10000, max: 10000, step: 1, unit: 'px', slider: [-500, 500] },
  { id: 'strokeLinecap', label: 'Ponta (Linecap)', category: 'stroke', type: 'discrete', default: 'round', options: ['butt', 'round', 'square'] },
  { id: 'strokeLinejoin', label: 'Junção (Linejoin)', category: 'stroke', type: 'discrete', default: 'round', options: ['miter', 'round', 'bevel'] },
  { id: 'strokeMiterlimit', label: 'Miterlimit', category: 'stroke', type: 'number', default: 4, min: 1, max: 50, step: 0.5, unit: '', slider: [1, 20] },
  { id: 'vectorEffect', label: 'Vector Effect', category: 'stroke', type: 'discrete', default: 'none', options: ['none', 'non-scaling-stroke'] },
  { id: 'pathDrawStart', label: 'Desenho Início (%)', category: 'stroke', type: 'number', default: 0, min: 0, max: 100, step: 0.5, unit: '%', slider: [0, 100] },
  { id: 'pathDrawProgress', label: 'Desenho Fim (%)', category: 'stroke', type: 'number', default: 100, min: 0, max: 100, step: 0.5, unit: '%', slider: [0, 100] },
  { id: 'strokeGlow', label: 'Brilho do Contorno', category: 'stroke', type: 'number', default: 0, min: 0, max: 60, step: 0.5, unit: 'px', slider: [0, 30] },

  // 6. Filtros e Efeitos
  { id: 'filterBlur', label: 'Desfoque (Blur)', category: 'filter', type: 'number', default: 0, min: 0, max: 100, step: 0.2, unit: 'px', slider: [0, 40] },
  { id: 'filterBrightness', label: 'Brilho', category: 'filter', type: 'number', default: 100, min: 0, max: 400, step: 1, unit: '%', slider: [0, 200] },
  { id: 'filterContrast', label: 'Contraste', category: 'filter', type: 'number', default: 100, min: 0, max: 400, step: 1, unit: '%', slider: [0, 200] },
  { id: 'filterSaturate', label: 'Saturação', category: 'filter', type: 'number', default: 100, min: 0, max: 400, step: 1, unit: '%', slider: [0, 200] },
  { id: 'filterGrayscale', label: 'Escala de Cinza', category: 'filter', type: 'number', default: 0, min: 0, max: 100, step: 1, unit: '%', slider: [0, 100] },
  { id: 'filterHueRotate', label: 'Rotação de Matiz', category: 'filter', type: 'number', default: 0, min: -3600, max: 3600, step: 1, unit: '°', slider: [0, 360] },
  { id: 'filterInvert', label: 'Inverter', category: 'filter', type: 'number', default: 0, min: 0, max: 100, step: 1, unit: '%', slider: [0, 100] },
  { id: 'filterSepia', label: 'Sépia', category: 'filter', type: 'number', default: 0, min: 0, max: 100, step: 1, unit: '%', slider: [0, 100] },
  { id: 'dropShadowX', label: 'Sombra X', category: 'filter', type: 'number', default: 0, min: -200, max: 200, step: 1, unit: 'px', slider: [-60, 60] },
  { id: 'dropShadowY', label: 'Sombra Y', category: 'filter', type: 'number', default: 0, min: -200, max: 200, step: 1, unit: 'px', slider: [-60, 60] },
  { id: 'dropShadowBlur', label: 'Sombra Blur', category: 'filter', type: 'number', default: 0, min: 0, max: 100, step: 0.5, unit: 'px', slider: [0, 50] },
  { id: 'dropShadowColor', label: 'Cor da Sombra', category: 'filter', type: 'color', default: 'rgba(0,0,0,0.55)' },
  { id: 'mixBlendMode', label: 'Blend Mode', category: 'filter', type: 'discrete', default: 'normal', options: ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion'] },

  // 7. Opacidade & Visibilidade
  { id: 'opacity', label: 'Opacidade', category: 'opacity', type: 'number', default: 1, min: 0, max: 1, step: 0.01, unit: '', slider: [0, 1] },
  { id: 'visibility', label: 'Visibilidade', category: 'opacity', type: 'discrete', default: 'visible', options: ['visible', 'hidden'] },
  { id: 'display', label: 'Display', category: 'opacity', type: 'discrete', default: 'inline', options: ['inline', 'none'] },

  // 8. Máscaras e Recortes
  { id: 'clipType', label: 'Tipo de Recorte', category: 'mask', type: 'discrete', default: 'none', options: ['none', 'circle', 'rect', 'wipe-right', 'wipe-down'] },
  { id: 'maskPositionX', label: 'Máscara Pos X (%)', category: 'mask', type: 'number', default: 50, min: -100, max: 200, step: 0.5, unit: '%', slider: [0, 100] },
  { id: 'maskPositionY', label: 'Máscara Pos Y (%)', category: 'mask', type: 'number', default: 50, min: -100, max: 200, step: 0.5, unit: '%', slider: [0, 100] },
  { id: 'maskSizeW', label: 'Máscara Largura (%)', category: 'mask', type: 'number', default: 100, min: 0, max: 300, step: 0.5, unit: '%', slider: [0, 150] },
  { id: 'maskSizeH', label: 'Máscara Altura (%)', category: 'mask', type: 'number', default: 100, min: 0, max: 300, step: 0.5, unit: '%', slider: [0, 150] },

  // 9. Tipografia
  { id: 'textContent', label: 'Texto', category: 'typography', type: 'discrete', default: 'MOTION', shapes: ['text'] },
  { id: 'fontFamily', label: 'Família da Fonte', category: 'typography', type: 'discrete', default: 'system-ui, -apple-system, sans-serif', shapes: ['text'], options: BUILTIN_FONT_FAMILIES },
  { id: 'fontSize', label: 'Tamanho Fonte', category: 'typography', type: 'number', default: 64, min: 4, max: 800, step: 1, unit: 'px', shapes: ['text'], slider: [12, 220] },
  { id: 'fontWeight', label: 'Peso da Fonte', category: 'typography', type: 'number', default: 700, min: 100, max: 900, step: 100, unit: '', shapes: ['text'], slider: [100, 900] },
  { id: 'fontStyle', label: 'Estilo da Fonte', category: 'typography', type: 'discrete', default: 'normal', shapes: ['text'], options: ['normal', 'italic', 'oblique'] },
  { id: 'textDecoration', label: 'Decoração', category: 'typography', type: 'discrete', default: 'none', shapes: ['text'], options: ['none', 'underline', 'line-through', 'underline line-through'] },
  { id: 'textTransform', label: 'Transformação Caixa', category: 'typography', type: 'discrete', default: 'none', shapes: ['text'], options: ['none', 'uppercase', 'lowercase', 'capitalize'] },
  { id: 'letterSpacing', label: 'Espaçamento Letras', category: 'typography', type: 'number', default: 0, min: -40, max: 200, step: 0.5, unit: 'px', shapes: ['text'], slider: [-10, 60] },
  { id: 'wordSpacing', label: 'Espaçamento Palavras', category: 'typography', type: 'number', default: 0, min: -40, max: 200, step: 0.5, unit: 'px', shapes: ['text'], slider: [-10, 80] },
  { id: 'lineHeight', label: 'Altura da Linha', category: 'typography', type: 'number', default: 1.2, min: 0.5, max: 4, step: 0.05, unit: 'em', shapes: ['text'], slider: [0.8, 2.5] },
  { id: 'textAnchor', label: 'Alinhamento Horizontal', category: 'typography', type: 'discrete', default: 'middle', shapes: ['text'], options: ['start', 'middle', 'end'] },
  { id: 'dominantBaseline', label: 'Alinhamento Vertical', category: 'typography', type: 'discrete', default: 'auto', shapes: ['text'], options: ['auto', 'middle', 'central', 'hanging', 'alphabetic'] },
  { id: 'direction', label: 'Direção do Texto', category: 'typography', type: 'discrete', default: 'ltr', shapes: ['text'], options: ['ltr', 'rtl'] },
  { id: 'writingMode', label: 'Modo de Escrita', category: 'typography', type: 'discrete', default: 'horizontal-tb', shapes: ['text'], options: ['horizontal-tb', 'vertical-rl', 'vertical-lr'] },
  { id: 'textDx', label: 'Deslocamento dX', category: 'typography', type: 'number-list', default: '', shapes: ['text'] },
  { id: 'textDy', label: 'Deslocamento dY', category: 'typography', type: 'number-list', default: '', shapes: ['text'] },
  { id: 'charRotate', label: 'Rotação por Caractere', category: 'typography', type: 'number-list', default: '', shapes: ['text'] },
  { id: 'textRevealMode', label: 'Animação Tipográfica', category: 'typography', type: 'discrete', default: 'none', shapes: ['text'], options: TEXT_REVEAL_MODES.map((m) => m.id) },
  { id: 'textRevealProgress', label: 'Progresso Revelação (%)', category: 'typography', type: 'number', default: 100, min: 0, max: 100, step: 0.5, unit: '%', shapes: ['text'], slider: [0, 100] },
  { id: 'textAnimUnit', label: 'Unidade da Animação', category: 'typography', type: 'discrete', default: 'auto', shapes: ['text'], options: TEXT_ANIM_UNITS },
  { id: 'textAnimDirection', label: 'Direção do Movimento', category: 'typography', type: 'discrete', default: 'up', shapes: ['text'], options: TEXT_ANIM_DIRECTIONS },
  { id: 'textAnimEasing', label: 'Curva por Unidade', category: 'typography', type: 'discrete', default: 'ease-out', shapes: ['text'], options: TEXT_ANIM_EASINGS },
  { id: 'textAnimReverse', label: 'Ordem Reversa', category: 'typography', type: 'discrete', default: 'false', shapes: ['text'], options: ['false', 'true'] },
  { id: 'textCursor', label: 'Cursor Digitação', category: 'typography', type: 'discrete', default: 'bar', shapes: ['text'], options: TEXT_CURSOR_STYLES },
  { id: 'textWaveFreq', label: 'Frequência Onda (Hz)', category: 'typography', type: 'number', default: 1, min: 0.1, max: 6, step: 0.1, unit: 'Hz', shapes: ['text'], slider: [0.2, 4] },
  { id: 'textHighlightColor', label: 'Cor Destaque Karaoke', category: 'typography', type: 'color', default: '#f59e0b', shapes: ['text'] },
  { id: 'textCharStagger', label: 'Suavidade Stagger (%)', category: 'typography', type: 'number', default: 65, min: 0, max: 100, step: 1, unit: '%', shapes: ['text'], slider: [0, 100] },
  { id: 'textCharScatter', label: 'Amplitude Movimento Chars', category: 'typography', type: 'number', default: 0, min: -250, max: 250, step: 1, unit: 'px', shapes: ['text'], slider: [-80, 80] },
  { id: 'textCharRotateAmp', label: 'Amplitude Rotação Chars', category: 'typography', type: 'number', default: 0, min: -360, max: 360, step: 1, unit: '°', shapes: ['text'], slider: [-90, 90] },

  // 10. Avançado
  { id: 'customFilterCss', label: 'Filtro CSS Extra', category: 'advanced', type: 'discrete', default: '' },
];

export class PropertyRegistry {
  constructor() {
    this._map = new Map();
    this._categories = [...PROPERTY_CATEGORIES];
    for (const prop of BUILTIN_PROPERTIES) {
      this._map.set(prop.id, { ...prop });
    }
  }

  register(propDef) {
    if (!propDef || !propDef.id) {
      throw new Error('Property definition requires an id.');
    }
    const normalized = {
      label: propDef.label || propDef.id,
      category: propDef.category || 'advanced',
      type: propDef.type || 'number',
      default: propDef.default !== undefined ? propDef.default : 0,
      min: propDef.min,
      max: propDef.max,
      step: propDef.step || 1,
      unit: propDef.unit || '',
      slider: propDef.slider || null,
      options: propDef.options || null,
      shapes: propDef.shapes || null,
      custom: true,
      targetAttr: propDef.targetAttr || propDef.id,
      targetStyle: propDef.targetStyle || false,
    };
    this._map.set(propDef.id, normalized);
    return normalized;
  }

  get(id) {
    if (this._map.has(id)) return this._map.get(id);
    const parsedSpan = parseSpanPropId(id);
    if (parsedSpan && SPAN_PROP_DEFS[parsedSpan.field]) {
      const def = SPAN_PROP_DEFS[parsedSpan.field];
      return {
        id,
        label: `Trecho · ${def.label}`,
        category: 'typography',
        ...def,
      };
    }
    return null;
  }

  getAll() {
    return Array.from(this._map.values());
  }

  getCategories() {
    return this._categories;
  }

  supportsProperty(layer, propId) {
    if (!layer || !propId) return false;
    const type = layer.type || 'rect';
    const parsedSpan = parseSpanPropId(propId);
    if (parsedSpan) {
      return type === 'text' && Boolean(SPAN_PROP_DEFS[parsedSpan.field]);
    }
    const def = this._map.get(propId);
    if (!def) return false;
    if (type === 'group') {
      return ['transform', 'filter', 'opacity', 'mask', 'advanced'].includes(def.category) || Boolean(def.custom);
    }
    if (Array.isArray(def.shapes)) {
      return def.shapes.includes(type);
    }
    return true;
  }

  getForLayer(layer) {
    if (!layer) return [];
    return this.getAll().filter((p) => this.supportsProperty(layer, p.id));
  }

  getCommonForLayers(layers) {
    if (!Array.isArray(layers) || layers.length === 0) return [];
    if (layers.length === 1) return this.getForLayer(layers[0]);
    return this.getAll().filter((p) => layers.every((layer) => this.supportsProperty(layer, p.id)));
  }

  getCustomProperties() {
    return this.getAll().filter((p) => p.custom);
  }

  exportCustomDefinitions() {
    return this.getCustomProperties();
  }

  importCustomDefinitions(defs) {
    if (!Array.isArray(defs)) return;
    for (const def of defs) {
      if (def && def.id && !this._map.has(def.id)) {
        this.register(def);
      }
    }
  }
}
