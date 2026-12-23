import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import type * as PdfJsNamespace from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  PDFDocumentProxy,
  TextItem,
  TextMarkedContent,
} from 'pdfjs-dist/types/src/display/api';
import type {
  ExportImageFormat,
  ExtractedPageText,
  ExtractTextOptions,
  ExtractTextResult,
  ImageInput,
  ImageMimeType,
  ImageOrientation,
  ImagePageSize,
  ImagesToPdfOptions,
  PdfSource,
  PdfToImagesOptions,
  RenderedPageImage,
  RenderThumbnailsOptions,
  ZipEntry,
} from '../types/pdf';

/* -------------------------------------------------------------------------- */
/* Local-First pdfjs-dist Worker Configuration (Zero External CDN)            */
/* -------------------------------------------------------------------------- */

const NODE_WORKER_SPECIFIER = 'pdfjs-dist/build/pdf.worker.min.mjs';

/**
 * Resolves the strictly local pdfjs-dist worker source:
 * - In browsers (where `Worker` exists), returns Vite's locally bundled `?url` asset.
 * - In Node / Vitest / jsdom environments (where `Worker` is undefined), returns
 *   the local `node_modules` package specifier for pdfjs-dist's fake worker.
 */
export function resolveLocalWorkerSrc(): string {
  return typeof Worker !== 'undefined' ? pdfWorkerUrl : NODE_WORKER_SPECIFIER;
}

/**
 * Ensures runtime APIs required by pdfjs-dist v5 (`Promise.try`,
 * `Map/WeakMap.prototype.getOrInsertComputed`, and in jsdom/Node `DOMMatrix` /
 * `Path2D`) exist before dynamically loading `pdfjs-dist`.
 * All shims are guarded and no-op when natively provided by the browser.
 */
function ensurePdfJsRuntimeSupport(): void {
  const g = globalThis as Record<string, unknown>;

  if (typeof (Promise as unknown as Record<string, unknown>).try !== 'function') {
    (Promise as unknown as Record<string, unknown>).try = function <T, A extends unknown[]>(
      fn: (...args: A) => T | PromiseLike<T>,
      ...args: A
    ): Promise<T> {
      return new Promise<T>((resolve) => {
        resolve(fn(...args));
      });
    };
  }

  if (
    typeof (Map.prototype as unknown as Record<string, unknown>).getOrInsertComputed !== 'function'
  ) {
    Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
      configurable: true,
      writable: true,
      value: function <K, V>(this: Map<K, V>, key: K, callbackfn: (key: K) => V): V {
        if (this.has(key)) {
          return this.get(key) as V;
        }
        const value = callbackfn(key);
        this.set(key, value);
        return value;
      },
    });
  }

  if (
    typeof (WeakMap.prototype as unknown as Record<string, unknown>).getOrInsertComputed !==
    'function'
  ) {
    Object.defineProperty(WeakMap.prototype, 'getOrInsertComputed', {
      configurable: true,
      writable: true,
      value: function <K extends WeakKey, V>(
        this: WeakMap<K, V>,
        key: K,
        callbackfn: (key: K) => V,
      ): V {
        if (this.has(key)) {
          return this.get(key) as V;
        }
        const value = callbackfn(key);
        this.set(key, value);
        return value;
      },
    });
  }

  if (typeof (Uint8Array.prototype as unknown as Record<string, unknown>).toHex !== 'function') {
    Object.defineProperty(Uint8Array.prototype, 'toHex', {
      configurable: true,
      writable: true,
      value: function (this: Uint8Array): string {
        let hex = '';
        for (let i = 0; i < this.length; i += 1) {
          hex += this[i].toString(16).padStart(2, '0');
        }
        return hex;
      },
    });
  }

  if (typeof (Uint8Array.prototype as unknown as Record<string, unknown>).toBase64 !== 'function') {
    Object.defineProperty(Uint8Array.prototype, 'toBase64', {
      configurable: true,
      writable: true,
      value: function (this: Uint8Array): string {
        let binary = '';
        for (let i = 0; i < this.length; i += 1) {
          binary += String.fromCharCode(this[i]);
        }
        return btoa(binary);
      },
    });
  }

  if (typeof (Uint8Array as unknown as Record<string, unknown>).fromBase64 !== 'function') {
    Object.defineProperty(Uint8Array, 'fromBase64', {
      configurable: true,
      writable: true,
      value: function (base64: string): Uint8Array {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
      },
    });
  }

  if (typeof (Uint8Array as unknown as Record<string, unknown>).fromHex !== 'function') {
    Object.defineProperty(Uint8Array, 'fromHex', {
      configurable: true,
      writable: true,
      value: function (hex: string): Uint8Array {
        const len = Math.floor(hex.length / 2);
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i += 1) {
          bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        }
        return bytes;
      },
    });
  }

  if (typeof g.DOMMatrix === 'undefined') {
    class MinimalDOMMatrix {
      a = 1;
      b = 0;
      c = 0;
      d = 1;
      e = 0;
      f = 0;

      constructor(init?: number[] | Float32Array | Float64Array) {
        if (init && init.length >= 6) {
          this.a = init[0];
          this.b = init[1];
          this.c = init[2];
          this.d = init[3];
          this.e = init[4];
          this.f = init[5];
        }
      }

      multiplySelf(other: MinimalDOMMatrix): this {
        const a = this.a * other.a + this.c * other.b;
        const b = this.b * other.a + this.d * other.b;
        const c = this.a * other.c + this.c * other.d;
        const d = this.b * other.c + this.d * other.d;
        const e = this.a * other.e + this.c * other.f + this.e;
        const f = this.b * other.e + this.d * other.f + this.f;
        this.a = a;
        this.b = b;
        this.c = c;
        this.d = d;
        this.e = e;
        this.f = f;
        return this;
      }

      preMultiplySelf(other: MinimalDOMMatrix): this {
        const a = other.a * this.a + other.c * this.b;
        const b = other.b * this.a + other.d * this.b;
        const c = other.a * this.c + other.c * this.d;
        const d = other.b * this.c + other.d * this.d;
        const e = other.a * this.e + other.c * this.f + other.e;
        const f = other.b * this.e + other.d * this.f + other.f;
        this.a = a;
        this.b = b;
        this.c = c;
        this.d = d;
        this.e = e;
        this.f = f;
        return this;
      }

      translate(tx = 0, ty = 0): MinimalDOMMatrix {
        return new MinimalDOMMatrix([this.a, this.b, this.c, this.d, this.e, this.f]).multiplySelf(
          new MinimalDOMMatrix([1, 0, 0, 1, tx, ty]),
        );
      }

      scale(sx = 1, sy = sx): MinimalDOMMatrix {
        return new MinimalDOMMatrix([this.a, this.b, this.c, this.d, this.e, this.f]).multiplySelf(
          new MinimalDOMMatrix([sx, 0, 0, sy, 0, 0]),
        );
      }

      invertSelf(): this {
        const det = this.a * this.d - this.b * this.c;
        if (!det) {
          return this;
        }
        const a = this.d / det;
        const b = -this.b / det;
        const c = -this.c / det;
        const d = this.a / det;
        const e = (this.c * this.f - this.d * this.e) / det;
        const f = (this.b * this.e - this.a * this.f) / det;
        this.a = a;
        this.b = b;
        this.c = c;
        this.d = d;
        this.e = e;
        this.f = f;
        return this;
      }
    }

    g.DOMMatrix = MinimalDOMMatrix;
  }

  if (typeof g.Path2D === 'undefined') {
    class MinimalPath2D {
      addPath(): void {}
      moveTo(): void {}
      lineTo(): void {}
      bezierCurveTo(): void {}
      quadraticCurveTo(): void {}
      closePath(): void {}
      rect(): void {}
    }

    g.Path2D = MinimalPath2D;
  }
}

let pdfjsPromise: Promise<typeof PdfJsNamespace> | null = null;

async function loadPdfJs(): Promise<typeof PdfJsNamespace> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      ensurePdfJsRuntimeSupport();
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = resolveLocalWorkerSrc();
      return pdfjsLib;
    })();
  }
  const pdfjsLib = await pdfjsPromise;
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = resolveLocalWorkerSrc();
  }
  return pdfjsLib;
}

/* -------------------------------------------------------------------------- */
/* Internal Helpers                                                           */
/* -------------------------------------------------------------------------- */

/** Standard PDF page sizes in points (1 inch = 72 pt), portrait orientation. */
const PAGE_DIMENSIONS: Record<Exclude<ImagePageSize, 'Fit'>, readonly [number, number]> = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
};

/**
 * Clones a PdfSource into a fresh Uint8Array so pdfjs-dist worker transfer
 * never detaches/neuters the caller's underlying ArrayBuffer.
 */
function toClonedUint8Array(source: PdfSource): Uint8Array {
  if (source instanceof Uint8Array) {
    return source.slice();
  }
  return new Uint8Array(source.slice(0));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolvePageNumbers(requested: number[] | undefined, totalPages: number): number[] {
  if (requested === undefined) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const seen = new Set<number>();
  const result: number[] = [];
  for (const pageNum of requested) {
    if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > totalPages) {
      throw new RangeError(
        `Invalid page number ${pageNum}. Document has ${totalPages} page(s).`,
      );
    }
    if (!seen.has(pageNum)) {
      seen.add(pageNum);
      result.push(pageNum);
    }
  }
  return result;
}

function formatPageFilename(
  prefix: string,
  pageNumber: number,
  totalPages: number,
  format: ExportImageFormat,
): string {
  const cleanPrefix = prefix.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'page';
  const digits = Math.max(2, String(totalPages).length);
  const padded = String(pageNumber).padStart(digits, '0');
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  return `${cleanPrefix}-${padded}.${ext}`;
}

function dataUrlToBlob(dataUrl: string, fallbackMimeType: ImageMimeType): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return new Blob([], { type: fallbackMimeType });
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /data:([^;]+);/i.exec(header);
  const mimeType = mimeMatch?.[1] || fallbackMimeType;
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: ImageMimeType,
  quality?: number,
): Promise<Blob> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (result) => resolve(result),
        mimeType,
        mimeType === 'image/jpeg' ? quality : undefined,
      );
    });
    if (blob) {
      return blob;
    }
  }
  const dataUrl =
    mimeType === 'image/jpeg'
      ? canvas.toDataURL(mimeType, quality)
      : canvas.toDataURL(mimeType);
  return dataUrlToBlob(dataUrl, mimeType);
}

/* -------------------------------------------------------------------------- */
/* Page Layout Computation & Images -> PDF                                    */
/* -------------------------------------------------------------------------- */

export interface ComputedImagePageLayout {
  pageWidth: number;
  pageHeight: number;
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
}

/**
 * Computes PDF page size and centered aspect-preserving image placement
 * for a given image dimension and layout options.
 */
export function computeImagePageLayout(
  imageWidth: number,
  imageHeight: number,
  options?: ImagesToPdfOptions,
): ComputedImagePageLayout {
  if (imageWidth <= 0 || imageHeight <= 0) {
    throw new Error('Image dimensions must be positive numbers.');
  }

  const pageSize: ImagePageSize = options?.pageSize ?? 'A4';
  const orientation: ImageOrientation = options?.orientation ?? 'auto';
  const rawMargin = options?.margin ?? (pageSize === 'Fit' ? 0 : 24);
  const margin = Math.max(0, rawMargin);

  if (pageSize === 'Fit') {
    return {
      pageWidth: imageWidth + margin * 2,
      pageHeight: imageHeight + margin * 2,
      drawX: margin,
      drawY: margin,
      drawWidth: imageWidth,
      drawHeight: imageHeight,
    };
  }

  const [shortSide, longSide] = PAGE_DIMENSIONS[pageSize];
  const useLandscape =
    orientation === 'landscape' ||
    (orientation === 'auto' && imageWidth > imageHeight);

  const pageWidth = useLandscape ? longSide : shortSide;
  const pageHeight = useLandscape ? shortSide : longSide;

  const maxAllowedMargin = Math.max(0, Math.min(pageWidth, pageHeight) / 2 - 1);
  const safeMargin = Math.min(margin, maxAllowedMargin);
  const availWidth = Math.max(1, pageWidth - safeMargin * 2);
  const availHeight = Math.max(1, pageHeight - safeMargin * 2);

  const scale = Math.min(availWidth / imageWidth, availHeight / imageHeight);
  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;
  const drawX = (pageWidth - drawWidth) / 2;
  const drawY = (pageHeight - drawHeight) / 2;

  return {
    pageWidth,
    pageHeight,
    drawX,
    drawY,
    drawWidth,
    drawHeight,
  };
}

/**
 * Converts one or more PNG/JPEG images into a single PDF document using `pdf-lib`.
 */
export async function imagesToPdf(
  images: ImageInput[],
  options?: ImagesToPdfOptions,
): Promise<Uint8Array> {
  if (!images || images.length === 0) {
    throw new Error('At least one image is required to create a PDF.');
  }

  const pdfDoc = await PDFDocument.create();

  for (const image of images) {
    if (!image.bytes || image.bytes.byteLength === 0) {
      throw new Error(`Image "${image.name}" has empty binary data.`);
    }

    let embedded;
    if (image.mimeType === 'image/png') {
      embedded = await pdfDoc.embedPng(image.bytes);
    } else if (image.mimeType === 'image/jpeg') {
      embedded = await pdfDoc.embedJpg(image.bytes);
    } else {
      throw new Error(
        `Unsupported image MIME type "${String(image.mimeType)}" for "${image.name}". Expected image/png or image/jpeg.`,
      );
    }

    const layout = computeImagePageLayout(embedded.width, embedded.height, options);
    const page = pdfDoc.addPage([layout.pageWidth, layout.pageHeight]);
    page.drawImage(embedded, {
      x: layout.drawX,
      y: layout.drawY,
      width: layout.drawWidth,
      height: layout.drawHeight,
    });
  }

  return pdfDoc.save();
}

/* -------------------------------------------------------------------------- */
/* PDF -> Images & Page Thumbnails (pdfjs-dist)                               */
/* -------------------------------------------------------------------------- */

async function openPdfJsDocument(source: PdfSource): Promise<PDFDocumentProxy> {
  const pdfjsLib = await loadPdfJs();
  const loadingTask = pdfjsLib.getDocument({
    data: toClonedUint8Array(source),
    useSystemFonts: true,
  });
  return loadingTask.promise;
}

async function renderSinglePageToCanvas(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  scale: number,
  format: ExportImageFormat,
  quality: number,
  filenamePrefix: string,
  includeBlob: boolean,
): Promise<RenderedPageImage> {
  if (typeof document === 'undefined') {
    throw new Error('PDF rendering requires a browser DOM environment with HTMLCanvasElement.');
  }

  const page = await pdfDoc.getPage(pageNumber);
  const canvas = document.createElement('canvas');

  try {
    const viewport = page.getViewport({ scale });
    const width = Math.max(1, Math.floor(viewport.width));
    const height = Math.max(1, Math.floor(viewport.height));

    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Failed to acquire 2D canvas context for PDF page rendering.');
    }

    // Paint an opaque white paper background so both JPEG and PNG outputs render cleanly
    context.save();
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.restore();

    await page.render({
      canvas,
      canvasContext: context,
      viewport,
    }).promise;

    const mimeType: ImageMimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const dataUrl =
      mimeType === 'image/jpeg'
        ? canvas.toDataURL(mimeType, quality)
        : canvas.toDataURL(mimeType);
    const blob = includeBlob ? await canvasToBlob(canvas, mimeType, quality) : undefined;
    const filename = formatPageFilename(filenamePrefix, pageNumber, pdfDoc.numPages, format);

    return {
      pageNumber,
      dataUrl,
      blob,
      width,
      height,
      filename,
      mimeType,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}

/**
 * Renders low-resolution PNG page thumbnails for visual page grids.
 * Fires `options.onPageRendered` incrementally as each page finishes.
 */
export async function renderPdfThumbnails(
  source: PdfSource,
  options?: RenderThumbnailsOptions,
): Promise<RenderedPageImage[]> {
  const scale = clamp(options?.scale ?? 0.4, 0.1, 4.0);
  const pdfDoc = await openPdfJsDocument(source);

  try {
    const targetPages = resolvePageNumbers(options?.pageNumbers, pdfDoc.numPages);
    const results: RenderedPageImage[] = [];

    for (const pageNumber of targetPages) {
      const rendered = await renderSinglePageToCanvas(
        pdfDoc,
        pageNumber,
        scale,
        'png',
        0.92,
        'thumb',
        false,
      );
      results.push(rendered);
      options?.onPageRendered?.(pageNumber, rendered.dataUrl);
    }

    return results;
  } finally {
    await pdfDoc.destroy();
  }
}

/**
 * Renders specified PDF pages (or all pages) to PNG or JPEG images with both
 * Data URLs and Blobs suitable for previewing and downloading.
 */
export async function renderPdfToImages(
  source: PdfSource,
  options?: PdfToImagesOptions,
): Promise<RenderedPageImage[]> {
  const format: ExportImageFormat = options?.format ?? 'png';
  const scale = clamp(options?.scale ?? 2.0, 0.25, 5.0);
  const quality = clamp(options?.quality ?? 0.92, 0.1, 1.0);
  const filenamePrefix = options?.filenamePrefix ?? 'page';

  const pdfDoc = await openPdfJsDocument(source);

  try {
    const targetPages = resolvePageNumbers(options?.pageNumbers, pdfDoc.numPages);
    const total = targetPages.length;
    const results: RenderedPageImage[] = [];

    for (let idx = 0; idx < total; idx += 1) {
      const pageNumber = targetPages[idx];
      const rendered = await renderSinglePageToCanvas(
        pdfDoc,
        pageNumber,
        scale,
        format,
        quality,
        filenamePrefix,
        true,
      );
      results.push(rendered);
      options?.onProgress?.(idx + 1, total);
    }

    return results;
  } finally {
    await pdfDoc.destroy();
  }
}

/* -------------------------------------------------------------------------- */
/* Text Extraction & Line/Paragraph Reconstruction                            */
/* -------------------------------------------------------------------------- */

function isTextItem(item: TextItem | TextMarkedContent): item is TextItem {
  return typeof (item as TextItem).str === 'string';
}

interface PositionedTextChunk {
  str: string;
  x: number;
  y: number;
  width: number;
  fontHeight: number;
  hasEOL: boolean;
}

/**
 * Reconstructs readable lines and paragraphs from raw pdfjs-dist text content items.
 */
export function reconstructPageText(items: ReadonlyArray<TextItem | TextMarkedContent>): string {
  const chunks: PositionedTextChunk[] = [];

  for (const item of items) {
    if (!isTextItem(item)) {
      continue;
    }
    const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 12, 0, 0];
    const scaleY = Math.hypot(Number(transform[2]) || 0, Number(transform[3]) || 0);
    const fontHeight = scaleY > 0 ? scaleY : item.height > 0 ? item.height : 12;

    chunks.push({
      str: item.str,
      x: Number(transform[4]) || 0,
      y: Number(transform[5]) || 0,
      width: Number(item.width) || 0,
      fontHeight,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  if (chunks.length === 0) {
    return '';
  }

  interface LineBuffer {
    text: string;
    y: number;
    fontHeight: number;
    endX: number;
    explicitBreakAfter: boolean;
  }

  const lines: LineBuffer[] = [];
  let current: LineBuffer | null = null;

  for (const chunk of chunks) {
    // Handle empty EOL markers emitted by pdf.js as explicit line breaks
    if (chunk.str === '') {
      if (chunk.hasEOL && current) {
        current.explicitBreakAfter = true;
      }
      continue;
    }

    if (!current) {
      current = {
        text: chunk.str,
        y: chunk.y,
        fontHeight: chunk.fontHeight,
        endX: chunk.x + chunk.width,
        explicitBreakAfter: chunk.hasEOL,
      };
      continue;
    }

    const refHeight = Math.max(current.fontHeight, chunk.fontHeight, 6);
    const yDelta = Math.abs(current.y - chunk.y);
    const startsNewLine = current.explicitBreakAfter || yDelta > refHeight * 0.5;

    if (startsNewLine) {
      lines.push(current);
      current = {
        text: chunk.str,
        y: chunk.y,
        fontHeight: chunk.fontHeight,
        endX: chunk.x + chunk.width,
        explicitBreakAfter: chunk.hasEOL,
      };
    } else {
      const gap = chunk.x - current.endX;
      const needsSpace =
        gap > refHeight * 0.18 &&
        !/\s$/.test(current.text) &&
        !/^\s/.test(chunk.str);

      current.text += (needsSpace ? ' ' : '') + chunk.str;
      current.endX = Math.max(current.endX, chunk.x + chunk.width);
      current.fontHeight = Math.max(current.fontHeight, chunk.fontHeight);
      if (chunk.hasEOL) {
        current.explicitBreakAfter = true;
      }
    }
  }

  if (current) {
    lines.push(current);
  }

  const outputParts: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i].text.trimEnd();
    if (i === 0) {
      outputParts.push(lineText);
      continue;
    }

    const prev = lines[i - 1];
    const curr = lines[i];
    const refHeight = Math.max(prev.fontHeight, curr.fontHeight, 6);
    const verticalGap = Math.abs(prev.y - curr.y);
    const isParagraphBreak = verticalGap > refHeight * 1.65;

    outputParts.push(isParagraphBreak ? `\n\n${lineText}` : `\n${lineText}`);
  }

  return outputParts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Formats extracted per-page text into combined plain text and Markdown representations.
 */
export function formatExtractedText(pages: ExtractedPageText[]): ExtractTextResult {
  const fullText = pages
    .map((p) => p.text)
    .filter((text) => text.length > 0)
    .join('\n\n');

  const markdown = pages
    .map((p) => (p.text.length > 0 ? `## Page ${p.pageNumber}\n\n${p.text}` : `## Page ${p.pageNumber}`))
    .join('\n\n---\n\n');

  const totalCharacters = pages.reduce((sum, page) => sum + page.text.length, 0);

  return {
    pages,
    fullText,
    markdown,
    totalCharacters,
  };
}

/**
 * Extracts text page-by-page from a PDF using `pdfjs-dist` with line and
 * paragraph reconstruction, returning structured per-page text, plain text,
 * and Markdown output.
 */
export async function extractTextFromPdf(
  source: PdfSource,
  options?: ExtractTextOptions,
): Promise<ExtractTextResult> {
  const pdfDoc = await openPdfJsDocument(source);

  try {
    const totalPages = pdfDoc.numPages;
    const pages: ExtractedPageText[] = [];

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const page = await pdfDoc.getPage(pageNumber);
      try {
        const textContent = await page.getTextContent();
        const text = reconstructPageText(textContent.items);
        pages.push({ pageNumber, text });
      } finally {
        page.cleanup();
      }
      options?.onProgress?.(pageNumber, totalPages);
    }

    return formatExtractedText(pages);
  } finally {
    await pdfDoc.destroy();
  }
}

/* -------------------------------------------------------------------------- */
/* ZIP Bundling Helpers (jszip)                                               */
/* -------------------------------------------------------------------------- */

function buildZipArchive(entries: ZipEntry[]): JSZip {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const entry of entries) {
    const baseClean = entry.filename.replace(/^[/\\]+/, '').trim() || 'file';
    const count = usedNames.get(baseClean) ?? 0;
    usedNames.set(baseClean, count + 1);

    let uniqueName = baseClean;
    if (count > 0) {
      const dotIdx = baseClean.lastIndexOf('.');
      if (dotIdx > 0) {
        uniqueName = `${baseClean.slice(0, dotIdx)} (${count + 1})${baseClean.slice(dotIdx)}`;
      } else {
        uniqueName = `${baseClean} (${count + 1})`;
      }
    }

    zip.file(uniqueName, entry.data);
  }

  return zip;
}

/**
 * Bundles multiple files into a ZIP archive returned as a `Blob`.
 */
export async function createZipBlob(entries: ZipEntry[]): Promise<Blob> {
  const zip = buildZipArchive(entries);
  return zip.generateAsync({ type: 'blob' });
}

/**
 * Bundles multiple files into a ZIP archive returned as a `Uint8Array`.
 */
export async function createZipBytes(entries: ZipEntry[]): Promise<Uint8Array> {
  const zip = buildZipArchive(entries);
  return zip.generateAsync({ type: 'uint8array' });
}
