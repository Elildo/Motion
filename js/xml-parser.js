/**
 * XMLParser
 * Safe DOMParser wrapper with strict sanitization against embedded scripts,
 * event handlers, and unsafe external references.
 */

const BLOCKED_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'link',
  'meta',
  'base',
  'foreignobject',
]);

export class XMLParser {
  parse(xmlString, mimeType = 'image/svg+xml') {
    if (!xmlString || typeof xmlString !== 'string') {
      throw new Error('Conteúdo XML/SVG vazio ou inválido.');
    }

    const cleaned = xmlString.replace(/^\uFEFF/, '').trim();
    if (!cleaned) {
      throw new Error('Conteúdo XML/SVG vazio.');
    }

    const parser = new DOMParser();
    let doc = parser.parseFromString(cleaned, mimeType);
    let parseError = doc.getElementsByTagName('parsererror')[0];

    // Fallback: if text/xml failed on SVG entities/DOCTYPE or image/svg+xml failed, try text/html SVG extraction
    if (parseError && mimeType === 'image/svg+xml') {
      const htmlDoc = parser.parseFromString(cleaned, 'text/html');
      const foundSvg = htmlDoc.querySelector('svg');
      if (foundSvg) {
        const serialized = new XMLSerializer().serializeToString(foundSvg);
        doc = parser.parseFromString(serialized, 'image/svg+xml');
        parseError = doc.getElementsByTagName('parsererror')[0];
      }
    }

    if (parseError) {
      throw new Error('Erro de sintaxe XML/SVG: ' + (parseError.textContent || '').trim().slice(0, 140));
    }

    this.sanitizeElement(doc.documentElement);
    return doc;
  }

  sanitizeElement(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    const toRemove = [];

    let node = walker.currentNode;
    while (node) {
      const tag = (node.localName || node.tagName || '').toLowerCase();
      if (BLOCKED_TAGS.has(tag)) {
        toRemove.push(node);
      } else if (node.attributes) {
        const attrsToRemove = [];
        for (const attr of node.attributes) {
          const name = attr.name.toLowerCase();
          const val = attr.value.trim();
          if (name.startsWith('on')) {
            attrsToRemove.push(attr.name);
          } else if (
            (name === 'href' || name === 'xlink:href' || name === 'src') &&
            (/^(javascript|vbscript|data:text\/html)/i.test(val) || /^https?:\/\//i.test(val))
          ) {
            attrsToRemove.push(attr.name);
          } else if (name === 'style' && /expression\s*\(|javascript:/i.test(val)) {
            attrsToRemove.push(attr.name);
          }
        }
        attrsToRemove.forEach((a) => node.removeAttribute(a));
      }
      node = walker.nextNode();
    }

    for (const el of toRemove) {
      el.parentNode?.removeChild(el);
    }
  }
}
