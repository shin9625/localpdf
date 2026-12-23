import {
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFImage,
  PDFName,
  PDFRef,
  RGB,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import type {
  OptimizeResult,
  PageNumberOptions,
  PageNumberPosition,
  PdfMetadata,
  PdfMetadataUpdate,
  PdfSource,
  WatermarkLayout,
  WatermarkOptions,
} from '../types/pdf';

const DEFAULT_WATERMARK_COLOR = '#64748b';
const DEFAULT_PAGE_NUMBER_COLOR = '#334155';
const DEFAULT_WATERMARK_FALLBACK_TEXT = 'WATERMARK';
const MAX_TILES_PER_PAGE = 200;

/* -------------------------------------------------------------------------- */
/* Internal Helpers                                                           */
/* -------------------------------------------------------------------------- */

function toUint8Array(source: PdfSource): Uint8Array {
  if (source instanceof Uint8Array) {
    return source;
  }
  return new Uint8Array(source);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

interface ParsedColor {
  pdfColor: RGB;
  hex: string;
}

function parseHexColor(color: string | undefined, fallbackHex: string): ParsedColor {
  const tryParse = (input: string): ParsedColor | null => {
    const cleaned = input.trim().replace(/^#/, '');
    let hex6: string | null = null;
    if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
      hex6 = cleaned
        .split('')
        .map((ch) => ch + ch)
        .join('')
        .toLowerCase();
    } else if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
      hex6 = cleaned.toLowerCase();
    }
    if (!hex6) {
      return null;
    }
    const r = parseInt(hex6.slice(0, 2), 16) / 255;
    const g = parseInt(hex6.slice(2, 4), 16) / 255;
    const b = parseInt(hex6.slice(4, 6), 16) / 255;
    return {
      pdfColor: rgb(r, g, b),
      hex: `#${hex6}`,
    };
  };

  if (color) {
    const parsed = tryParse(color);
    if (parsed) {
      return parsed;
    }
  }
  return (
    tryParse(fallbackHex) ?? {
      pdfColor: rgb(0.39, 0.45, 0.55),
      hex: '#64748b',
    }
  );
}

function canEncodeWithFont(font: PDFFont, text: string): boolean {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Produces a WinAnsi-safe ASCII fallback string when the target text contains
 * non-WinAnsi characters (e.g. Japanese/CJK) and no Canvas 2D backend exists.
 */
function toWinAnsiFallback(font: PDFFont, text: string, defaultFallback: string): string {
  let kept = '';
  for (const ch of text) {
    if (canEncodeWithFont(font, ch)) {
      kept += ch;
    }
  }
  const normalized = kept.replace(/\s+/g, ' ').trim();
  if (normalized.length > 0 && canEncodeWithFont(font, normalized)) {
    return normalized;
  }
  return defaultFallback;
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  // Pure-JS RFC 4648 base64 fallback (no Node globals required)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const cleaned = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const outLength = Math.floor((cleaned.length * 3) / 4);
  const bytes = new Uint8Array(outLength);
  let outIdx = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const c1 = alphabet.indexOf(cleaned[i]);
    const c2 = alphabet.indexOf(cleaned[i + 1]);
    const c3 = i + 2 < cleaned.length ? alphabet.indexOf(cleaned[i + 2]) : -1;
    const c4 = i + 3 < cleaned.length ? alphabet.indexOf(cleaned[i + 3]) : -1;
    if (c1 < 0 || c2 < 0) break;
    bytes[outIdx++] = (c1 << 2) | (c2 >> 4);
    if (c3 >= 0 && outIdx < outLength) {
      bytes[outIdx++] = ((c2 & 0x0f) << 4) | (c3 >> 2);
    }
    if (c4 >= 0 && outIdx < outLength) {
      bytes[outIdx++] = ((c3 & 0x03) << 6) | c4;
    }
  }
  return bytes.subarray(0, outIdx);
}

function createCanvas2dContext(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const canvas = document.createElement('canvas');
  if (typeof canvas.getContext !== 'function') {
    return null;
  }

  // Avoid noisy jsdom "Not implemented: HTMLCanvasElement.prototype.getContext" errors
  // unless a test explicitly mocked getContext.
  const isJsdom =
    typeof navigator !== 'undefined' &&
    typeof navigator.userAgent === 'string' &&
    /jsdom/i.test(navigator.userAgent);
  if (isJsdom) {
    const getContextFn = canvas.getContext as unknown as { mock?: unknown };
    const isMocked =
      typeof getContextFn.mock !== 'undefined' ||
      Object.prototype.hasOwnProperty.call(canvas, 'getContext');
    if (!isMocked) {
      return null;
    }
  }

  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  return { canvas, ctx };
}

interface RenderedTextPng {
  pngBytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * Renders arbitrary Unicode text (including Japanese/CJK) to a crisp high-DPI
 * transparent PNG using the browser Canvas 2D API. Returns null when running
 * in an environment without a functional 2D canvas (e.g. Node/unmocked jsdom).
 */
function renderTextToPng(
  text: string,
  fontSize: number,
  hexColor: string,
  bold: boolean,
): RenderedTextPng | null {
  try {
    const scale = 2;
    const scaledFontSize = Math.max(8, fontSize * scale);
    const fontFamily =
      '"Noto Sans JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", system-ui, -apple-system, sans-serif';
    const fontSpec = `${bold ? '700' : '400'} ${scaledFontSize}px ${fontFamily}`;

    const initial = createCanvas2dContext(1, 1);
    if (!initial) {
      return null;
    }

    const { canvas, ctx } = initial;
    ctx.font = fontSpec;
    const metrics = ctx.measureText(text);
    const measuredWidth =
      Number.isFinite(metrics.width) && metrics.width > 0
        ? metrics.width
        : text.length * scaledFontSize;
    const ascent =
      Number.isFinite(metrics.actualBoundingBoxAscent) && metrics.actualBoundingBoxAscent > 0
        ? metrics.actualBoundingBoxAscent
        : scaledFontSize * 0.85;
    const descent =
      Number.isFinite(metrics.actualBoundingBoxDescent) && metrics.actualBoundingBoxDescent > 0
        ? metrics.actualBoundingBoxDescent
        : scaledFontSize * 0.25;

    const paddingX = Math.ceil(scaledFontSize * 0.25);
    const paddingY = Math.ceil(scaledFontSize * 0.25);
    const canvasWidth = Math.max(1, Math.ceil(measuredWidth + paddingX * 2));
    const canvasHeight = Math.max(1, Math.ceil(ascent + descent + paddingY * 2));

    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    ctx.font = fontSpec;
    ctx.fillStyle = hexColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvasWidth / 2, canvasHeight / 2);

    if (typeof canvas.toDataURL !== 'function') {
      return null;
    }
    const dataUrl = canvas.toDataURL('image/png');
    const prefix = 'data:image/png;base64,';
    if (!dataUrl || !dataUrl.startsWith(prefix)) {
      return null;
    }
    const pngBytes = decodeBase64ToUint8Array(dataUrl.slice(prefix.length));
    if (pngBytes.byteLength === 0) {
      return null;
    }

    return {
      pngBytes,
      width: canvasWidth / scale,
      height: canvasHeight / scale,
    };
  } catch {
    return null;
  }
}

/**
 * Computes the bottom-left anchor (x, y) so that an object of dimensions
 * (width, height), rotated counter-clockwise by `angleDeg` around (x, y),
 * has its geometric center at (centerX, centerY).
 */
function computeRotatedOrigin(
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  angleDeg: number,
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const halfW = width / 2;
  const halfH = height / 2;
  const dx = halfW * cos - halfH * sin;
  const dy = halfW * sin + halfH * cos;
  return {
    x: centerX - dx,
    y: centerY - dy,
  };
}

function resolveTargetPageIndices(totalPages: number, pageIndices?: number[]): number[] {
  if (pageIndices === undefined) {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  const seen = new Set<number>();
  const resolved: number[] = [];
  for (const idx of pageIndices) {
    if (Number.isInteger(idx) && idx >= 0 && idx < totalPages && !seen.has(idx)) {
      seen.add(idx);
      resolved.push(idx);
    }
  }
  return resolved;
}

function parseKeywords(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }
  if (/[,;]/.test(trimmed)) {
    return trimmed
      .split(/[,;]+/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  return trimmed.split(/\s+/).filter((item) => item.length > 0);
}

function safeGetDate(getter: () => Date | undefined): Date | undefined {
  try {
    const value = getter();
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Adds a diagonal, centered, or tiled text watermark to a PDF document.
 *
 * For non-WinAnsi characters (e.g. Japanese), embeds a high-DPI PNG rendered via
 * Canvas 2D in browser environments and falls back to WinAnsi-safe ASCII text
 * in headless/non-canvas environments so `WinAnsi cannot encode` is never thrown.
 */
export async function addWatermark(
  source: PdfSource,
  options: WatermarkOptions,
): Promise<Uint8Array> {
  const normalizedText = options.text.replace(/\r?\n/g, ' ').trim();
  if (!normalizedText) {
    throw new Error('Watermark text must not be empty');
  }

  const layout: WatermarkLayout = options.layout ?? 'diagonal';
  const opacity = clamp(options.opacity ?? 0.25, 0, 1);
  const fontSize = Math.max(1, Number.isFinite(options.fontSize) ? (options.fontSize as number) : 48);
  const rotation =
    options.rotation !== undefined && Number.isFinite(options.rotation)
      ? options.rotation
      : layout === 'center'
        ? 0
        : 45;
  const parsedColor = parseHexColor(options.color, DEFAULT_WATERMARK_COLOR);

  const pdfDoc = await PDFDocument.load(toUint8Array(source), {
    updateMetadata: false,
  });
  const pages = pdfDoc.getPages();
  const targetIndices = resolveTargetPageIndices(pages.length, options.pageIndices);

  if (targetIndices.length === 0) {
    return pdfDoc.save();
  }

  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const isWinAnsi = canEncodeWithFont(font, normalizedText);

  let embeddedImage: PDFImage | null = null;
  let drawTextValue: string | null = null;
  let boxWidth = 0;
  let boxHeight = 0;

  if (isWinAnsi) {
    drawTextValue = normalizedText;
    boxWidth = font.widthOfTextAtSize(drawTextValue, fontSize);
    boxHeight = font.heightAtSize(fontSize, { descender: false });
  } else {
    const rendered = renderTextToPng(normalizedText, fontSize, parsedColor.hex, true);
    if (rendered) {
      embeddedImage = await pdfDoc.embedPng(rendered.pngBytes);
      boxWidth = rendered.width;
      boxHeight = rendered.height;
    } else {
      drawTextValue = toWinAnsiFallback(font, normalizedText, DEFAULT_WATERMARK_FALLBACK_TEXT);
      boxWidth = font.widthOfTextAtSize(drawTextValue, fontSize);
      boxHeight = font.heightAtSize(fontSize, { descender: false });
    }
  }

  const drawAtCenter = (
    page: (typeof pages)[number],
    centerX: number,
    centerY: number,
  ): void => {
    const { x, y } = computeRotatedOrigin(centerX, centerY, boxWidth, boxHeight, rotation);
    if (embeddedImage) {
      page.drawImage(embeddedImage, {
        x,
        y,
        width: boxWidth,
        height: boxHeight,
        opacity,
        rotate: degrees(rotation),
      });
    } else if (drawTextValue !== null) {
      page.drawText(drawTextValue, {
        x,
        y,
        size: fontSize,
        font,
        color: parsedColor.pdfColor,
        opacity,
        rotate: degrees(rotation),
      });
    }
  };

  for (const pageIndex of targetIndices) {
    const page = pages[pageIndex];
    const { width, height } = page.getSize();

    if (layout === 'tiled') {
      const rad = (rotation * Math.PI) / 180;
      const absCos = Math.abs(Math.cos(rad));
      const absSin = Math.abs(Math.sin(rad));
      const rotatedW = boxWidth * absCos + boxHeight * absSin;
      const rotatedH = boxWidth * absSin + boxHeight * absCos;

      const stepX = Math.max(rotatedW + Math.max(fontSize * 1.2, 36), 120);
      const stepY = Math.max(rotatedH + Math.max(fontSize * 1.2, 36), 100);

      let drawn = 0;
      let row = 0;
      for (let cy = stepY * 0.5; cy < height + stepY * 0.5 && drawn < MAX_TILES_PER_PAGE; cy += stepY) {
        const offsetX = row % 2 === 1 ? stepX * 0.5 : 0;
        for (
          let cx = stepX * 0.5 - offsetX;
          cx < width + stepX * 0.5 && drawn < MAX_TILES_PER_PAGE;
          cx += stepX
        ) {
          drawAtCenter(page, cx, cy);
          drawn += 1;
        }
        row += 1;
      }
    } else {
      drawAtCenter(page, width / 2, height / 2);
    }
  }

  return pdfDoc.save();
}

/**
 * Stamps customizable page numbers onto a PDF document.
 */
export async function addPageNumbers(
  source: PdfSource,
  options?: PageNumberOptions,
): Promise<Uint8Array> {
  const position: PageNumberPosition = options?.position ?? 'bottom-center';
  const format = options?.format ?? '{page} / {total}';
  const startNumber =
    options?.startNumber !== undefined && Number.isFinite(options.startNumber)
      ? Math.trunc(options.startNumber)
      : 1;
  const margin = Math.max(0, Number.isFinite(options?.margin) ? (options?.margin as number) : 28);
  const fontSize = Math.max(
    1,
    Number.isFinite(options?.fontSize) ? (options?.fontSize as number) : 11,
  );
  const opacity = clamp(options?.opacity ?? 0.85, 0, 1);
  const skipFirstPage = options?.skipFirstPage ?? false;
  const parsedColor = parseHexColor(options?.color, DEFAULT_PAGE_NUMBER_COLOR);

  const pdfDoc = await PDFDocument.load(toUint8Array(source), {
    updateMetadata: false,
  });
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;

  if (totalPages === 0) {
    return pdfDoc.save();
  }

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < totalPages; i += 1) {
    if (skipFirstPage && i === 0) {
      continue;
    }

    const page = pages[i];
    const { width, height } = page.getSize();
    const pageNum = startNumber + i;
    const rawLabel = format
      .replace(/\{page\}/g, String(pageNum))
      .replace(/\{total\}/g, String(totalPages));

    const label = rawLabel.replace(/\r?\n/g, ' ');
    if (!label.trim()) {
      continue;
    }

    const computeCoords = (itemWidth: number, itemHeight: number): { x: number; y: number } => {
      let x: number;
      if (position.endsWith('-left')) {
        x = margin;
      } else if (position.endsWith('-right')) {
        x = width - margin - itemWidth;
      } else {
        x = (width - itemWidth) / 2;
      }

      let y: number;
      if (position.startsWith('top-')) {
        y = height - margin - itemHeight;
      } else {
        y = margin;
      }

      return {
        x: clamp(x, 0, Math.max(0, width - itemWidth)),
        y: clamp(y, 0, Math.max(0, height - itemHeight)),
      };
    };

    if (canEncodeWithFont(font, label)) {
      const textWidth = font.widthOfTextAtSize(label, fontSize);
      const textHeight = font.heightAtSize(fontSize, { descender: false });
      const { x, y } = computeCoords(textWidth, textHeight);
      page.drawText(label, {
        x,
        y,
        size: fontSize,
        font,
        color: parsedColor.pdfColor,
        opacity,
      });
    } else {
      const rendered = renderTextToPng(label, fontSize, parsedColor.hex, false);
      if (rendered) {
        const image = await pdfDoc.embedPng(rendered.pngBytes);
        const { x, y } = computeCoords(rendered.width, rendered.height);
        page.drawImage(image, {
          x,
          y,
          width: rendered.width,
          height: rendered.height,
          opacity,
        });
      } else {
        const fallbackLabel = toWinAnsiFallback(font, label, `${pageNum} / ${totalPages}`);
        const textWidth = font.widthOfTextAtSize(fallbackLabel, fontSize);
        const textHeight = font.heightAtSize(fontSize, { descender: false });
        const { x, y } = computeCoords(textWidth, textHeight);
        page.drawText(fallbackLabel, {
          x,
          y,
          size: fontSize,
          font,
          color: parsedColor.pdfColor,
          opacity,
        });
      }
    }
  }

  return pdfDoc.save();
}

/**
 * Reads document metadata without mutating existing Info fields.
 */
export async function readMetadata(source: PdfSource): Promise<PdfMetadata> {
  const pdfDoc = await PDFDocument.load(toUint8Array(source), {
    updateMetadata: false,
  });

  return {
    title: pdfDoc.getTitle() ?? '',
    author: pdfDoc.getAuthor() ?? '',
    subject: pdfDoc.getSubject() ?? '',
    keywords: parseKeywords(pdfDoc.getKeywords()),
    creator: pdfDoc.getCreator() ?? '',
    producer: pdfDoc.getProducer() ?? '',
    creationDate: safeGetDate(() => pdfDoc.getCreationDate()),
    modificationDate: safeGetDate(() => pdfDoc.getModificationDate()),
  };
}

/**
 * Updates specified document metadata fields while preserving unspecified fields.
 */
export async function updateMetadata(
  source: PdfSource,
  metadata: PdfMetadataUpdate,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(toUint8Array(source), {
    updateMetadata: false,
  });

  if (metadata.title !== undefined) {
    pdfDoc.setTitle(metadata.title);
  }
  if (metadata.author !== undefined) {
    pdfDoc.setAuthor(metadata.author);
  }
  if (metadata.subject !== undefined) {
    pdfDoc.setSubject(metadata.subject);
  }
  if (metadata.keywords !== undefined) {
    const cleaned = metadata.keywords
      .map((kw) => kw.trim())
      .filter((kw) => kw.length > 0);
    if (cleaned.length === 0) {
      pdfDoc.setKeywords([]);
    } else if (cleaned.some((kw) => /\s/.test(kw))) {
      pdfDoc.setKeywords([cleaned.join(', ')]);
    } else {
      pdfDoc.setKeywords(cleaned);
    }
  }
  if (metadata.creator !== undefined) {
    pdfDoc.setCreator(metadata.creator);
  }
  if (metadata.producer !== undefined) {
    pdfDoc.setProducer(metadata.producer);
  }

  pdfDoc.setModificationDate(new Date());

  return pdfDoc.save();
}

/**
 * Removes all identifying metadata from a PDF (Document Info dictionary,
 * XMP `/Metadata` streams on catalog and pages, and private `/PieceInfo`).
 */
export async function scrubMetadata(source: PdfSource): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(toUint8Array(source), {
    updateMetadata: false,
  });

  // Remove Info dictionary entries and its indirect object from the PDF trailer
  const infoRef = pdfDoc.context.trailerInfo.Info;
  if (infoRef) {
    const infoDict = pdfDoc.context.lookupMaybe(infoRef, PDFDict);
    if (infoDict) {
      for (const key of infoDict.keys()) {
        infoDict.delete(key);
      }
    }
    if (infoRef instanceof PDFRef) {
      pdfDoc.context.delete(infoRef);
    }
    delete pdfDoc.context.trailerInfo.Info;
  }

  // Remove XMP Metadata stream and private PieceInfo from catalog
  for (const name of ['Metadata', 'PieceInfo'] as const) {
    const pdfName = PDFName.of(name);
    const ref = pdfDoc.catalog.get(pdfName);
    if (ref) {
      pdfDoc.catalog.delete(pdfName);
      if (ref instanceof PDFRef) {
        pdfDoc.context.delete(ref);
      }
    }
  }

  // Remove per-page XMP Metadata and private PieceInfo if present
  for (const page of pdfDoc.getPages()) {
    for (const name of ['Metadata', 'PieceInfo'] as const) {
      const pdfName = PDFName.of(name);
      const ref = page.node.get(pdfName);
      if (ref) {
        page.node.delete(pdfName);
        if (ref instanceof PDFRef) {
          pdfDoc.context.delete(ref);
        }
      }
    }
  }

  return pdfDoc.save({ useObjectStreams: true });
}

/**
 * Re-saves a PDF using compressed object streams (`useObjectStreams: true`) and
 * a clean xref structure, reporting original vs optimized sizes and savings.
 */
export async function optimizePdf(source: PdfSource): Promise<OptimizeResult> {
  const originalBytes = toUint8Array(source);
  const originalSize = originalBytes.byteLength;

  const pdfDoc = await PDFDocument.load(originalBytes, {
    updateMetadata: false,
  });

  const optimizedBytes = await pdfDoc.save({
    useObjectStreams: true,
    addDefaultPage: false,
    objectsPerTick: Infinity,
  });

  const optimizedSize = optimizedBytes.byteLength;
  const savedBytes = originalSize - optimizedSize;
  const savedPercent =
    originalSize > 0 ? Math.round((savedBytes / originalSize) * 1000) / 10 : 0;

  return {
    bytes: optimizedBytes,
    originalSize,
    optimizedSize,
    savedBytes,
    savedPercent,
  };
}
