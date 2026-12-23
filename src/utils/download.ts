const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001F\u007F]/g;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_FILENAME_LENGTH = 200;
const FALLBACK_BASENAME = 'document';

/**
 * Split a filename into its base name and extension (including leading dot).
 */
function splitFilename(filename: string): { base: string; ext: string } {
  const trimmed = filename.trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmed.length - 1) {
    return { base: trimmed, ext: '' };
  }
  return {
    base: trimmed.slice(0, lastDot),
    ext: trimmed.slice(lastDot),
  };
}

/**
 * Sanitize a filename segment (preserving Unicode/Japanese characters) so it is
 * safe across Windows, macOS, and Linux filesystems.
 */
export function sanitizeFilename(name: string): string {
  const raw = name.trim();
  if (!raw) {
    return FALLBACK_BASENAME;
  }

  // Strip path traversal sequences and illegal characters
  let cleaned = raw
    .replace(/\.\.+/g, '.')
    .replace(ILLEGAL_FILENAME_CHARS, '_')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove leading/trailing dots and spaces that are unsafe on Windows/Unix
  cleaned = cleaned.replace(/^[.\s]+|[.\s]+$/g, '');

  // Collapse runs of underscores while preserving single underscores
  cleaned = cleaned.replace(/_+/g, '_').replace(/^_+|_+$/g, '');

  if (!cleaned) {
    return FALLBACK_BASENAME;
  }

  // Guard against Windows reserved device names (with or without extension)
  const { base, ext } = splitFilename(cleaned);
  let safeBase = base.replace(/^[_.\s]+|[_.\s]+$/g, '') || FALLBACK_BASENAME;
  const safeExt = ext.replace(ILLEGAL_FILENAME_CHARS, '');

  if (WINDOWS_RESERVED_NAMES.test(safeBase)) {
    safeBase = `${safeBase}_file`;
  }

  const maxBaseLen = Math.max(1, MAX_FILENAME_LENGTH - safeExt.length);
  if (safeBase.length > maxBaseLen) {
    safeBase = safeBase.slice(0, maxBaseLen).replace(/[.\s_]+$/g, '') || FALLBACK_BASENAME;
  }

  return `${safeBase}${safeExt}`;
}

/**
 * Build a clean output filename from an original filename, a descriptive suffix,
 * and an optional target extension (defaults to the original extension or `.pdf`).
 */
export function createOutputFilename(
  originalName: string,
  suffix: string,
  ext?: string,
): string {
  const sanitizedOriginal = sanitizeFilename(originalName);
  const { base, ext: originalExt } = splitFilename(sanitizedOriginal);

  const normalizedExt =
    ext === undefined
      ? originalExt || '.pdf'
      : ext.trim() === ''
        ? ''
        : ext.trim().startsWith('.')
          ? ext.trim()
          : `.${ext.trim()}`;

  const cleanExt = normalizedExt.replace(ILLEGAL_FILENAME_CHARS, '');
  const cleanSuffix = suffix
    .trim()
    .replace(ILLEGAL_FILENAME_CHARS, '_')
    .replace(/^[_-]+|[_-]+$/g, '');

  const combinedBase = cleanSuffix ? `${base}_${cleanSuffix}` : base;
  return sanitizeFilename(`${combinedBase}${cleanExt}`);
}

/**
 * Trigger a browser download for a Blob with a sanitized filename.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const safeName = sanitizeFilename(filename);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  // Delay revocation slightly so browsers have time to initiate the download
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * Trigger a browser download for binary bytes (defaults to `application/pdf`).
 */
export function downloadBytes(
  bytes: Uint8Array,
  filename: string,
  mimeType = 'application/pdf',
): void {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: mimeType });
  downloadBlob(blob, filename);
}

/**
 * Trigger a browser download for UTF-8 text content (e.g. `.txt`, `.md`).
 */
export function downloadText(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mimeType });
  downloadBlob(blob, filename);
}
