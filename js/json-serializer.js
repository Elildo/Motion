/**
 * JSONSerializer
 * Validates, serializes, and parses native Motion Vector Studio JSON & XML projects.
 */

import { createDefaultLayerProps } from './layer-manager.js';

export class JSONSerializer {
  constructor(propertyRegistry) {
    this.registry = propertyRegistry;
  }

  serializeProject(projectState) {
    return JSON.stringify(
      {
        format: 'motion-vector-studio',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        config: { ...projectState.config },
        background: projectState.background,
        layers: projectState.layers,
        keyframes: projectState.keyframes,
        customProperties: this.registry.exportCustomDefinitions(),
      },
      null,
      2
    );
  }

  _normalizeLayers(layers) {
    if (!Array.isArray(layers)) return [];
    return layers
      .filter((l) => l && typeof l === 'object')
      .map((l, idx) => {
        const type = l.type || 'rect';
        return {
          id: String(l.id || `layer_imp_${Date.now().toString(36)}_${idx}`),
          name: String(l.name || `Camada ${idx + 1}`),
          type,
          hidden: Boolean(l.hidden),
          locked: Boolean(l.locked),
          expanded: l.expanded !== undefined ? Boolean(l.expanded) : true,
          trackCollapsed: Boolean(l.trackCollapsed),
          timing: {
            startFrame: Number(l.timing?.startFrame ?? 0),
            endFrame: Math.max(1, Number(l.timing?.endFrame ?? 180)),
            playMode: l.timing?.playMode || 'normal',
            speed: Number(l.timing?.speed ?? 1) || 1,
          },
          props: createDefaultLayerProps(type, l.props && typeof l.props === 'object' ? l.props : {}),
          children: this._normalizeLayers(l.children),
        };
      });
  }

  parseProjectJSON(jsonText) {
    const cleanText = String(jsonText || '').replace(/^\uFEFF/, '').trim();
    let data;
    try {
      data = JSON.parse(cleanText);
    } catch {
      throw new Error('Arquivo JSON inválido.');
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Estrutura de projeto JSON irreconhecível.');
    }
    if (!Array.isArray(data.layers)) {
      throw new Error('O projeto JSON não contém uma lista válida de camadas.');
    }

    return {
      config: {
        name: String(data.config?.name || 'Projeto Importado').slice(0, 80),
        width: Math.max(1, Math.min(8192, Number(data.config?.width) || 1080)),
        height: Math.max(1, Math.min(8192, Number(data.config?.height) || 1920)),
        fps: Math.max(1, Math.min(120, Number(data.config?.fps) || 60)),
        startFrame: Math.max(0, Number(data.config?.startFrame) || 0),
        endFrame: Math.max(1, Number(data.config?.endFrame) || 180),
        aspectRatio: String(data.config?.aspectRatio || '9:16'),
      },
      background: data.background || null,
      layers: this._normalizeLayers(data.layers),
      keyframes: Array.isArray(data.keyframes) ? data.keyframes : [],
      customProperties: Array.isArray(data.customProperties) ? data.customProperties : [],
    };
  }

  serializeProjectXML(projectState) {
    const esc = (s) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const jsonPayload = this.serializeProject(projectState);
    const c = projectState.config;
    return `<?xml version="1.0" encoding="UTF-8"?>
<mvs-project version="1" name="${esc(c.name)}" width="${c.width}" height="${c.height}" fps="${c.fps}" startFrame="${c.startFrame}" endFrame="${c.endFrame}">
  <payload><![CDATA[${jsonPayload.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]></payload>
</mvs-project>`;
  }

  parseProjectXML(xmlDoc) {
    const root = xmlDoc.documentElement;
    if (!root || root.localName.toLowerCase() !== 'mvs-project') {
      return null;
    }
    const payload = root.querySelector('payload');
    if (!payload || !payload.textContent) {
      throw new Error('Arquivo XML Motion Vector Studio sem dados de projeto.');
    }
    return this.parseProjectJSON(payload.textContent);
  }
}
