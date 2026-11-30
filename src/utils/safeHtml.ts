const ALLOWED_BODY_TAGS = new Set([
  'a', 'address', 'article', 'b', 'blockquote', 'br', 'caption', 'code', 'del', 'div',
  'em', 'figcaption', 'figure', 'font', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hr', 'i', 'img', 'ins', 'li', 'main', 'ol', 'p', 'pre', 'section', 'small',
  'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr',
  'u', 'ul',
]);

const DROP_WITH_CONTENT = new Set([
  'applet', 'audio', 'button', 'canvas', 'embed', 'form', 'iframe', 'input', 'math',
  'object', 'option', 'script', 'select', 'svg', 'template', 'textarea', 'video',
]);

const SAFE_CSS_PROPERTIES = new Set([
  'background-color', 'border', 'border-bottom', 'border-collapse', 'border-color',
  'border-left', 'border-radius', 'border-right', 'border-spacing', 'border-style',
  'border-top', 'border-width', 'color', 'display', 'font-size', 'font-style',
  'font-weight', 'height', 'line-height', 'list-style-type', 'margin', 'margin-bottom',
  'margin-left', 'margin-right', 'margin-top', 'max-height', 'max-width', 'min-height',
  'min-width', 'opacity', 'padding', 'padding-bottom', 'padding-left', 'padding-right',
  'padding-top', 'text-align', 'text-decoration', 'text-indent', 'text-transform',
  'vertical-align', 'white-space', 'width',
]);

const CSS_LENGTH = '(?:0|auto|(?:-?\\d+(?:\\.\\d+)?)(?:px|pt|em|rem|%))';
const CSS_COLOR = '(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\\([0-9.,%\\s/+\\-]+\\)|[a-z]{1,24}|transparent|currentcolor)';
const UNSAFE_CSS = /url\s*\(|expression\s*\(|@import|javascript\s*:|vbscript\s*:|-moz-binding|behavior\s*:/i;

function parser(): DOMParser | null {
  return typeof DOMParser === 'undefined' ? null : new DOMParser();
}

function safeStyleValue(property: string, value: string): boolean {
  if (!value || value.length > 160 || UNSAFE_CSS.test(value) || /[{};]/.test(value)) return false;
  switch (property) {
    case 'color':
    case 'background-color':
    case 'border-color':
      return new RegExp(`^${CSS_COLOR}$`, 'i').test(value);
    case 'font-size':
      return /^(?:\d+(?:\.\d+)?(?:px|pt|em|rem|%)|xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger)$/i.test(value);
    case 'font-weight':
      return /^(?:normal|bold|bolder|lighter|[1-9]00)$/i.test(value);
    case 'font-style':
      return /^(?:normal|italic|oblique)$/i.test(value);
    case 'text-align':
      return /^(?:left|right|center|justify|start|end)$/i.test(value);
    case 'text-decoration':
      return /^(?:none|underline|overline|line-through)(?:\s+(?:solid|double|dotted|dashed|wavy))?$/i.test(value);
    case 'text-transform':
      return /^(?:none|capitalize|uppercase|lowercase)$/i.test(value);
    case 'line-height':
      return /^(?:normal|\d+(?:\.\d+)?|\d+(?:\.\d+)?(?:px|pt|em|rem|%))$/i.test(value);
    case 'width': case 'height': case 'min-width': case 'min-height': case 'max-width': case 'max-height':
      return new RegExp(`^${CSS_LENGTH}$`, 'i').test(value);
    case 'margin': case 'margin-top': case 'margin-right': case 'margin-bottom': case 'margin-left':
      return new RegExp(`^(?:${CSS_LENGTH})(?:\\s+${CSS_LENGTH}){0,3}$`, 'i').test(value);
    case 'padding': case 'padding-top': case 'padding-right': case 'padding-bottom': case 'padding-left':
      return new RegExp(`^(?:0|(?:\\d+(?:\\.\\d+)?)(?:px|pt|em|rem|%))(?:\\s+(?:0|(?:\\d+(?:\\.\\d+)?)(?:px|pt|em|rem|%))){0,3}$`, 'i').test(value);
    case 'border': case 'border-top': case 'border-right': case 'border-bottom': case 'border-left':
      return /^(?:none|(?:(?:\d+(?:\.\d+)?)(?:px|pt)\s+)?(?:solid|dashed|dotted|double)\s+(?:#[0-9a-f]{3,8}|[a-z]{1,24}|(?:rgb|rgba)\([0-9.,%\s/+\-]+\))?)$/i.test(value);
    case 'border-width': case 'border-spacing':
      return new RegExp(`^(?:${CSS_LENGTH})(?:\\s+${CSS_LENGTH})?$`, 'i').test(value);
    case 'border-style':
      return /^(?:none|solid|dashed|dotted|double)(?:\s+(?:none|solid|dashed|dotted|double)){0,3}$/i.test(value);
    case 'border-collapse':
      return /^(?:collapse|separate)$/i.test(value);
    case 'border-radius':
      return /^(?:\d+(?:\.\d+)?(?:px|pt|em|rem|%))(?:\s+\d+(?:\.\d+)?(?:px|pt|em|rem|%)){0,3}$/i.test(value);
    case 'display':
      return /^(?:block|inline|inline-block|table|table-row|table-cell|list-item)$/i.test(value);
    case 'vertical-align':
      return /^(?:baseline|sub|super|top|text-top|middle|bottom|text-bottom|\d+(?:\.\d+)?(?:px|pt|em|rem|%))$/i.test(value);
    case 'white-space':
      return /^(?:normal|nowrap|pre|pre-wrap|pre-line|break-spaces)$/i.test(value);
    case 'list-style-type':
      return /^(?:disc|circle|square|decimal|decimal-leading-zero|lower-roman|upper-roman|lower-alpha|upper-alpha|none)$/i.test(value);
    case 'text-indent':
      return new RegExp(`^${CSS_LENGTH}$`, 'i').test(value);
    case 'opacity':
      return /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value);
    default:
      return false;
  }
}

function sanitizeStyle(raw: string): string {
  if (raw.length > 2000) return '';
  const docParser = parser();
  if (!docParser) return '';
  const doc = docParser.parseFromString('<!doctype html><html><body></body></html>', 'text/html');
  const style = doc.createElement('span').style;
  style.cssText = raw;
  const clean: string[] = [];
  for (let index = 0; index < style.length; index++) {
    const property = style.item(index).toLowerCase();
    const value = style.getPropertyValue(property).trim();
    if (SAFE_CSS_PROPERTIES.has(property) && safeStyleValue(property, value)) {
      clean.push(`${property}: ${value}`);
    }
  }
  return clean.join('; ');
}

function safeLink(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw.length > 2048 || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  const compact = raw.replace(/[\u0000-\u0020\u007f]/g, '').toLowerCase();
  if (/^(?:javascript|vbscript|data|file|blob):/.test(compact)) return null;
  try {
    const url = new URL(raw, 'https://msp.invalid/');
    if (!['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)) return null;
    return raw;
  } catch {
    return null;
  }
}

function safeImageSource(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw.length > 5_000_000 || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  if (/^blob:https?:\/\//i.test(raw)) return raw;
  // Only inert raster formats are allowed from untrusted HTML. SVG data URLs
  // are deliberately excluded, even in <img>, to avoid viewer-dependent active
  // content or external-resource behavior in imported/pasted documents.
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(raw)) return raw;
  return null;
}

function cleanTextAttribute(value: string, maxLength = 500): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maxLength);
}

export function escapeHtmlText(input: unknown): string {
  return String(input ?? '').replace(/[&<>\"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;',
  }[character] || character));
}

function applySafeAttributes(element: Element): void {
  const tag = element.tagName.toLowerCase();
  const allowed = new Set(['align', 'class', 'dir', 'height', 'lang', 'style', 'title', 'width']);
  if (tag === 'a') ['href', 'rel', 'target'].forEach((attribute) => allowed.add(attribute));
  if (tag === 'img') ['alt', 'src'].forEach((attribute) => allowed.add(attribute));
  if (tag === 'table') ['border', 'cellpadding', 'cellspacing'].forEach((attribute) => allowed.add(attribute));
  if (tag === 'td' || tag === 'th') ['colspan', 'rowspan', 'scope'].forEach((attribute) => allowed.add(attribute));
  if (tag === 'font') ['color', 'size'].forEach((attribute) => allowed.add(attribute));
  if (tag === 'ol') ['start', 'type'].forEach((attribute) => allowed.add(attribute));
  if (tag === 'li') allowed.add('value');

  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase();
    const value = attribute.value;
    if (!allowed.has(name) || name.startsWith('on') || name === 'srcdoc') {
      element.removeAttribute(attribute.name);
      continue;
    }

    if (name === 'class') {
      const tokens = value.split(/\s+/).map((token) => token.replace(/[^a-z0-9_-]/gi, '')).filter(Boolean);
      if (tokens.length) element.setAttribute('class', tokens.join(' ').slice(0, 300));
      else element.removeAttribute('class');
    } else if (name === 'style') {
      const sanitized = sanitizeStyle(value);
      if (sanitized) element.setAttribute('style', sanitized);
      else element.removeAttribute('style');
    } else if (name === 'href') {
      const safe = safeLink(value);
      if (safe) element.setAttribute('href', safe);
      else element.removeAttribute('href');
    } else if (name === 'src') {
      const safe = safeImageSource(value);
      if (safe) element.setAttribute('src', safe);
      else element.removeAttribute('src');
    } else if (name === 'target') {
      if (tag !== 'a' || (value !== '_blank' && value !== '_self')) element.removeAttribute('target');
    } else if (name === 'rel') {
      if (tag !== 'a') element.removeAttribute('rel');
      else element.setAttribute('rel', 'noopener noreferrer');
    } else if (name === 'dir') {
      if (!/^(?:ltr|rtl|auto)$/i.test(value)) element.removeAttribute('dir');
    } else if (name === 'align') {
      if (!/^(?:left|right|center|justify)$/i.test(value)) element.removeAttribute('align');
    } else if (name === 'lang' || name === 'title' || name === 'alt') {
      element.setAttribute(name, cleanTextAttribute(value, name === 'title' ? 300 : 500));
    } else if (name === 'width' || name === 'height') {
      if (!/^(?:\d{1,4}|\d{1,3}%)$/.test(value)) element.removeAttribute(name);
    } else if (name === 'border' || name === 'cellpadding' || name === 'cellspacing'
      || name === 'colspan' || name === 'rowspan' || name === 'start' || name === 'value') {
      if (!/^\d{1,4}$/.test(value)) element.removeAttribute(name);
    } else if (name === 'scope') {
      if (!/^(?:row|col|rowgroup|colgroup)$/i.test(value)) element.removeAttribute(name);
    } else if (name === 'type' && tag === 'ol') {
      if (!/^[1aAiI]$/.test(value)) element.removeAttribute(name);
    } else if (name === 'color' && tag === 'font') {
      if (!new RegExp(`^${CSS_COLOR}$`, 'i').test(value.trim())) element.removeAttribute(name);
    } else if (name === 'size' && tag === 'font') {
      if (!/^[1-7]$/.test(value)) element.removeAttribute(name);
    }
  }

  if (tag === 'a' && element.getAttribute('target') === '_blank') {
    element.setAttribute('rel', 'noopener noreferrer');
  }
}

function sanitizeChildren(parent: ParentNode, inHead = false): void {
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === 3) continue; // TEXT_NODE
    if (child.nodeType !== 1) { // ELEMENT_NODE
      child.parentNode?.removeChild(child);
      continue;
    }
    const element = child as Element;
    const tag = element.tagName.toLowerCase();

    if (tag === 'script' || (tag === 'style' && !inHead) || DROP_WITH_CONTENT.has(tag)
      || (inHead && !['meta', 'title', 'style'].includes(tag))) {
      element.remove();
      continue;
    }

    if (inHead && tag === 'meta') {
      if (!element.hasAttribute('charset')) element.remove();
      else {
        for (const attribute of Array.from(element.attributes)) {
          if (attribute.name.toLowerCase() !== 'charset') element.removeAttribute(attribute.name);
        }
      }
      continue;
    }

    if (inHead && tag === 'title') {
      element.textContent = cleanTextAttribute(element.textContent || '', 300);
      continue;
    }

    if (inHead && tag === 'style') {
      const css = element.textContent || '';
      // Remove comments before checking so token splitting such as `u/**/rl`
      // cannot hide a network-loading CSS function. Reject escapes rather
      // than trying to decode obfuscated at-rules/properties.
      const normalizedCss = css.replace(/\/\*[\s\S]*?\*\//g, '');
      const unsafeCss = css.length > 100_000
        || /\\/.test(normalizedCss)
        || UNSAFE_CSS.test(normalizedCss)
        || /(?:image|image-set|cross-fade)\s*\(/i.test(normalizedCss);
      if (unsafeCss) element.remove();
      continue;
    }

    if (!inHead && !ALLOWED_BODY_TAGS.has(tag)) {
      const fragment = element.ownerDocument.createDocumentFragment();
      while (element.firstChild) fragment.appendChild(element.firstChild);
      element.replaceWith(fragment);
      sanitizeChildren(parent, inHead);
      continue;
    }

    applySafeAttributes(element);
    if (tag === 'img' && !element.hasAttribute('src')) {
      const alt = element.getAttribute('alt') || '';
      if (alt) element.replaceWith(element.ownerDocument.createTextNode(alt));
      else element.remove();
      continue;
    }
    sanitizeChildren(element, inHead);
  }
}

/** Sanitizes an HTML fragment for rich-text display, storage, and printing. */
export function sanitizeHtmlFragment(input: unknown): string {
  const html = String(input ?? '');
  const docParser = parser();
  if (!docParser) return html.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] || character));
  const doc = docParser.parseFromString(html, 'text/html');
  sanitizeChildren(doc.body);
  return doc.body.innerHTML;
}

/** Sanitizes a complete printable document before it is passed to document.write. */
export function sanitizePrintDocument(input: unknown): string {
  const html = String(input ?? '');
  const docParser = parser();
  if (!docParser) return `<!doctype html><html><head><meta charset="utf-8"></head><body>${sanitizeHtmlFragment(html)}</body></html>`;
  const doc = docParser.parseFromString(html, 'text/html');
  sanitizeChildren(doc.head, true);
  sanitizeChildren(doc.body);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}
