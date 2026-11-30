/** Raster formats accepted for preparation-fiche pages and transfer packages. */
export type RasterImageMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp'
  | 'image/avif';

const ALLOWED_MIME_TYPES = new Set<RasterImageMimeType>([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif',
]);

const MIME_EXTENSIONS: Record<RasterImageMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
};

/** Normalizes the legacy image/jpg alias and rejects SVG/XML and unknown image types. */
export function normalizeRasterImageMime(value: unknown): RasterImageMimeType | null {
  if (typeof value !== 'string') return null;
  const raw = value.split(';', 1)[0].trim().toLowerCase();
  const normalized = raw === 'image/jpg' ? 'image/jpeg' : raw;
  return ALLOWED_MIME_TYPES.has(normalized as RasterImageMimeType)
    ? normalized as RasterImageMimeType
    : null;
}

export function rasterImageExtension(value: unknown): string | null {
  const mimeType = normalizeRasterImageMime(value);
  return mimeType ? MIME_EXTENSIONS[mimeType] : null;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  if (start < 0 || start + length > bytes.length) return '';
  let result = '';
  for (let index = start; index < start + length; index++) result += String.fromCharCode(bytes[index]);
  return result;
}

/** Identifies supported raster formats from their file signature, never from a name or MIME label. */
export function sniffRasterImageMime(bytes: Uint8Array): RasterImageMimeType | null {
  if (bytes.length >= 8
    && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG'
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a')) {
    return 'image/gif';
  }
  if (bytes.length >= 2 && ascii(bytes, 0, 2) === 'BM') return 'image/bmp';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    return 'image/webp';
  }
  if (bytes.length >= 16 && ascii(bytes, 4, 4) === 'ftyp') {
    const declaredSize = ((bytes[0] * 0x1000000) + (bytes[1] << 16) + (bytes[2] << 8) + bytes[3]) >>> 0;
    const boxEnd = Math.min(bytes.length, declaredSize >= 16 ? declaredSize : bytes.length);
    const isAvifBrand = (offset: number) => {
      const brand = ascii(bytes, offset, 4);
      return brand === 'avif' || brand === 'avis';
    };
    if (isAvifBrand(8)) return 'image/avif';
    // Skip the minor-version field at byte 12 and inspect compatible brands.
    for (let offset = 16; offset + 4 <= boxEnd; offset += 4) {
      if (isAvifBrand(offset)) return 'image/avif';
    }
  }
  return null;
}

export function matchesRasterImageMime(bytes: Uint8Array, declaredMime: unknown): boolean {
  const expected = normalizeRasterImageMime(declaredMime);
  return expected !== null && sniffRasterImageMime(bytes) === expected;
}

/** Decodes only a short base64 prefix so large pages need not be duplicated to inspect their signature. */
export function sniffRasterImageMimeFromBase64(base64: string): RasterImageMimeType | null {
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) return null;
  const prefix = base64.slice(0, 344);
  const completeLength = prefix.length - (prefix.length % 4);
  if (completeLength < 4) return null;
  try {
    const binary = atob(prefix.slice(0, completeLength));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return sniffRasterImageMime(bytes);
  } catch {
    return null;
  }
}
