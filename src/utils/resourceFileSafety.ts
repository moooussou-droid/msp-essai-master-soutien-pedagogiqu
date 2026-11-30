const SAFE_INLINE_IMAGE_TYPES = new Set([
  'image/avif',
  'image/bmp',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/x-icon',
]);

function normalizeMimeType(value: unknown): string {
  return String(value ?? '').split(';', 1)[0].trim().toLowerCase();
}

/** SVG and unknown image formats are download-only, never opened as documents. */
export function canPreviewResourceAsImage(mimeType: unknown): boolean {
  return SAFE_INLINE_IMAGE_TYPES.has(normalizeMimeType(mimeType));
}

/**
 * MIME types allowed to open as a top-level blob URL. Active document types
 * (HTML, XHTML, SVG, XML, script) are deliberately excluded; the download
 * attribute is used for those instead.
 */
export function canOpenResourceInline(mimeType: unknown): boolean {
  const type = normalizeMimeType(mimeType);
  return canPreviewResourceAsImage(type)
    || type === 'application/pdf'
    || type === 'text/plain'
    || type === 'text/csv'
    || /^(?:audio|video)\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(type);
}

/** Normalize an external resource link while rejecting executable schemes. */
export function safeExternalHttpUrl(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > 4096 || /[\u0000-\u0020\u007f]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}
