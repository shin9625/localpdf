import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeImagePageLayout,
  createZipBlob,
  createZipBytes,
  extractTextFromPdf,
  formatExtractedText,
  imagesToPdf,
  reconstructPageText,
  renderPdfThumbnails,
  renderPdfToImages,
  resolveLocalWorkerSrc,
} from '../convert';
import type { TextItem, TextMarkedContent } from 'pdfjs-dist/types/src/display/api';

/* -------------------------------------------------------------------------- */
/* Test Image & PDF Builders (Pure TypeScript, No @types/node Required)       */
/* -------------------------------------------------------------------------- */

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    s1 = (s1 + bytes[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

/**
 * Wraps raw bytes in a valid RFC 1950 zlib stream using uncompressed DEFLATE
 * stored blocks (supports arbitrary input sizes > 65535 bytes).
 */
function zlibStore(data: Uint8Array): Uint8Array {
  const MAX_BLOCK = 65535;
  const blockCount = Math.max(1, Math.ceil(data.length / MAX_BLOCK));
  const out = new Uint8Array(2 + data.length + blockCount * 5 + 4);
  let pos = 0;

  // Zlib header (CM=8, CINFO=7, FCHECK=1 -> 0x7801 % 31 === 0)
  out[pos++] = 0x78;
  out[pos++] = 0x01;

  let offset = 0;
  for (let b = 0; b < blockCount; b += 1) {
    const remaining = data.length - offset;
    const len = Math.min(MAX_BLOCK, remaining);
    const isFinal = b === blockCount - 1 ? 1 : 0;
    const nlen = (~len) & 0xffff;

    out[pos++] = isFinal; // BFINAL | BTYPE=00 (stored)
    out[pos++] = len & 0xff;
    out[pos++] = (len >>> 8) & 0xff;
    out[pos++] = nlen & 0xff;
    out[pos++] = (nlen >>> 8) & 0xff;

    if (len > 0) {
      out.set(data.subarray(offset, offset + len), pos);
      pos += len;
      offset += len;
    }
  }

  const checksum = adler32(data);
  const view = new DataView(out.buffer);
  view.setUint32(pos, checksum, false);
  return out;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(4 + 4 + data.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crcInput = chunk.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(crcInput), false);
  return chunk;
}

/**
 * Generates a minimal valid solid-color RGB PNG buffer of exact width x height.
 */
function createTestPng(width: number, height: number): Uint8Array {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const rowLength = 1 + width * 3;
  const rawScanlines = new Uint8Array(rowLength * height);
  for (let y = 0; y < height; y += 1) {
    const offset = y * rowLength;
    rawScanlines[offset] = 0; // filter type 0
    for (let x = 0; x < width; x += 1) {
      rawScanlines[offset + 1 + x * 3] = 66;
      rawScanlines[offset + 2 + x * 3] = 133;
      rawScanlines[offset + 3 + x * 3] = 244;
    }
  }
  const compressed = zlibStore(rawScanlines);

  const chunks = [
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', new Uint8Array(0)),
  ];

  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLength);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * Valid 1x1 baseline JPEG binary (smallest spec-compliant JFIF).
 */
const TINY_VALID_JPEG = fromBase64(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
);

async function createSampleTextPdf(pageLines: string[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (const lines of pageLines) {
    const page = doc.addPage([595, 842]);
    let y = 780;
    for (const line of lines) {
      if (line === '') {
        y -= 28; // paragraph gap
        continue;
      }
      page.drawText(line, { x: 50, y, size: 12, font });
      y -= 16;
    }
  }

  return doc.save();
}

function makeTextItem(
  str: string,
  x: number,
  y: number,
  width: number,
  fontHeight = 12,
  hasEOL = false,
): TextItem {
  return {
    str,
    dir: 'ltr',
    transform: [fontHeight, 0, 0, fontHeight, x, y],
    width,
    height: fontHeight,
    fontName: 'g_d0_f1',
    hasEOL,
  };
}

/* -------------------------------------------------------------------------- */
/* Tests                                                                      */
/* -------------------------------------------------------------------------- */

describe('pdfjs-dist local worker configuration', () => {
  it('configures a strictly local workerSrc with no external CDN URL', () => {
    const workerSrc = resolveLocalWorkerSrc();
    expect(workerSrc).toBeTruthy();
    expect(workerSrc).not.toMatch(/^https?:\/\//i);
    expect(workerSrc).toContain('pdf.worker.min.mjs');
  });
});

describe('computeImagePageLayout', () => {
  it('selects A4 portrait for portrait images and A4 landscape for landscape images in auto mode', () => {
    const portrait = computeImagePageLayout(200, 400, {
      pageSize: 'A4',
      orientation: 'auto',
      margin: 24,
    });
    expect(portrait.pageWidth).toBeCloseTo(595.28, 2);
    expect(portrait.pageHeight).toBeCloseTo(841.89, 2);
    expect(portrait.drawWidth / portrait.drawHeight).toBeCloseTo(0.5, 4);
    expect(portrait.drawX).toBeGreaterThanOrEqual(24 - 0.01);
    expect(portrait.drawY).toBeGreaterThanOrEqual(24 - 0.01);

    const landscape = computeImagePageLayout(400, 200, {
      pageSize: 'A4',
      orientation: 'auto',
      margin: 24,
    });
    expect(landscape.pageWidth).toBeCloseTo(841.89, 2);
    expect(landscape.pageHeight).toBeCloseTo(595.28, 2);
    expect(landscape.drawWidth / landscape.drawHeight).toBeCloseTo(2.0, 4);
  });

  it('honors explicit portrait and landscape orientation on Letter pages', () => {
    const forcedPortrait = computeImagePageLayout(400, 200, {
      pageSize: 'Letter',
      orientation: 'portrait',
      margin: 36,
    });
    expect(forcedPortrait.pageWidth).toBe(612);
    expect(forcedPortrait.pageHeight).toBe(792);
    expect(forcedPortrait.drawWidth).toBeCloseTo(612 - 72, 2);
    expect(forcedPortrait.drawHeight).toBeCloseTo((612 - 72) / 2, 2);

    const forcedLandscape = computeImagePageLayout(200, 400, {
      pageSize: 'Letter',
      orientation: 'landscape',
      margin: 20,
    });
    expect(forcedLandscape.pageWidth).toBe(792);
    expect(forcedLandscape.pageHeight).toBe(612);
    expect(forcedLandscape.drawHeight).toBeCloseTo(612 - 40, 2);
  });

  it('matches image dimensions exactly in Fit mode with default 0 margin and respects custom margin', () => {
    const tightFit = computeImagePageLayout(320, 180, { pageSize: 'Fit' });
    expect(tightFit).toEqual({
      pageWidth: 320,
      pageHeight: 180,
      drawX: 0,
      drawY: 0,
      drawWidth: 320,
      drawHeight: 180,
    });

    const paddedFit = computeImagePageLayout(320, 180, { pageSize: 'Fit', margin: 15 });
    expect(paddedFit).toEqual({
      pageWidth: 350,
      pageHeight: 210,
      drawX: 15,
      drawY: 15,
      drawWidth: 320,
      drawHeight: 180,
    });
  });

  it('throws on non-positive image dimensions', () => {
    expect(() => computeImagePageLayout(0, 100)).toThrow();
    expect(() => computeImagePageLayout(100, -10)).toThrow();
  });
});

describe('imagesToPdf', () => {
  it('converts mixed PNG and JPEG images into a valid multi-page PDF with expected dimensions', async () => {
    const portraitPng = createTestPng(120, 240);
    const landscapePng = createTestPng(300, 150);

    const pdfBytes = await imagesToPdf(
      [
        { name: 'portrait.png', bytes: portraitPng, mimeType: 'image/png' },
        { name: 'landscape.png', bytes: landscapePng, mimeType: 'image/png' },
        { name: 'pixel.jpg', bytes: TINY_VALID_JPEG, mimeType: 'image/jpeg' },
      ],
      { pageSize: 'A4', orientation: 'auto', margin: 24 },
    );

    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(3);

    const p0 = loaded.getPage(0).getSize();
    expect(p0.width).toBeCloseTo(595.28, 1);
    expect(p0.height).toBeCloseTo(841.89, 1);

    const p1 = loaded.getPage(1).getSize();
    expect(p1.width).toBeCloseTo(841.89, 1);
    expect(p1.height).toBeCloseTo(595.28, 1);

    const p2 = loaded.getPage(2).getSize();
    expect(p2.width).toBeCloseTo(595.28, 1);
    expect(p2.height).toBeCloseTo(841.89, 1);
  });

  it('creates Fit-sized pages matching original image sizes', async () => {
    const img = createTestPng(250, 180);
    const pdfBytes = await imagesToPdf(
      [{ name: 'card.png', bytes: img, mimeType: 'image/png' }],
      { pageSize: 'Fit' },
    );

    const loaded = await PDFDocument.load(pdfBytes);
    const size = loaded.getPage(0).getSize();
    expect(size.width).toBeCloseTo(250, 1);
    expect(size.height).toBeCloseTo(180, 1);
  });

  it('throws clear errors for empty input or unsupported MIME types', async () => {
    await expect(imagesToPdf([])).rejects.toThrow(/At least one image/i);
    await expect(
      imagesToPdf([
        {
          name: 'bad.gif',
          bytes: new Uint8Array([1, 2, 3]),
          mimeType: 'image/gif' as 'image/png',
        },
      ]),
    ).rejects.toThrow(/Unsupported image MIME type/i);
  });
});

describe('reconstructPageText & formatExtractedText', () => {
  it('reconstructs inline spacing, line breaks, and paragraph gaps while ignoring marked content', () => {
    const marked: TextMarkedContent = { type: 'beginMarkedContent', id: 'p1' };
    const items: Array<TextItem | TextMarkedContent> = [
      marked,
      makeTextItem('Hello', 50, 700, 30, 12, false),
      makeTextItem('world!', 86, 700, 34, 12, true),
      makeTextItem('Second line.', 50, 684, 70, 12, true),
      // Large vertical jump -> paragraph break
      makeTextItem('New paragraph.', 50, 640, 80, 12, true),
    ];

    const text = reconstructPageText(items);
    expect(text).toBe('Hello world!\nSecond line.\n\nNew paragraph.');
  });

  it('formats multi-page text into plain text and Markdown with accurate character count', () => {
    const formatted = formatExtractedText([
      { pageNumber: 1, text: 'Alpha' },
      { pageNumber: 2, text: 'Beta' },
    ]);

    expect(formatted.fullText).toBe('Alpha\n\nBeta');
    expect(formatted.markdown).toBe('## Page 1\n\nAlpha\n\n---\n\n## Page 2\n\nBeta');
    expect(formatted.totalCharacters).toBe(9);
  });
});

describe('extractTextFromPdf (end-to-end with pdfjs-dist)', () => {
  it('extracts text page-by-page from a real PDF, reports progress, and preserves caller buffer', async () => {
    const pdfBytes = await createSampleTextPdf([
      ['LocalPDF Privacy First', 'All processing stays offline.', '', 'Second paragraph here.'],
      ['Page Two Heading', 'More extracted content.'],
    ]);
    const originalByteLength = pdfBytes.byteLength;
    const progressCalls: Array<[number, number]> = [];

    const result = await extractTextFromPdf(pdfBytes, {
      onProgress: (current, total) => progressCalls.push([current, total]),
    });

    // Ensure caller's Uint8Array was NOT detached by pdfjs-dist worker transfer
    expect(pdfBytes.byteLength).toBe(originalByteLength);

    expect(result.pages).toHaveLength(2);
    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.pages[0].text).toContain('LocalPDF Privacy First');
    expect(result.pages[0].text).toContain('All processing stays offline.');
    expect(result.pages[0].text).toContain('Second paragraph here.');

    expect(result.pages[1].pageNumber).toBe(2);
    expect(result.pages[1].text).toContain('Page Two Heading');
    expect(result.pages[1].text).toContain('More extracted content.');

    expect(result.markdown).toContain('## Page 1');
    expect(result.markdown).toContain('## Page 2');
    expect(result.totalCharacters).toBe(
      result.pages[0].text.length + result.pages[1].text.length,
    );
    expect(progressCalls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('accepts ArrayBuffer input as well as Uint8Array', async () => {
    const pdfBytes = await createSampleTextPdf([['ArrayBuffer Input Test']]);
    const arrayBuffer: ArrayBuffer = new Uint8Array(pdfBytes).buffer;

    const result = await extractTextFromPdf(arrayBuffer);
    expect(result.pages).toHaveLength(1);
    expect(result.fullText).toContain('ArrayBuffer Input Test');
  });
});

describe('renderPdfThumbnails & renderPdfToImages', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockCanvasInJsdom() {
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      transform: vi.fn(),
      setTransform: vi.fn(),
      resetTransform: vi.fn(),
      getTransform: vi.fn(() => new DOMMatrix()),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      getLineDash: vi.fn(() => []),
      fillText: vi.fn(),
      strokeText: vi.fn(),
      measureText: vi.fn(() => ({ width: 10 })),
      drawImage: vi.fn(),
      createImageData: vi.fn((w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      })),
      putImageData: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      })),
      fillStyle: '#ffffff',
      strokeStyle: '#000000',
      font: '12px sans-serif',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: true,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineWidth: 1,
      miterLimit: 10,
      canvas: null as unknown as HTMLCanvasElement,
    };

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      contextId: string,
    ) {
      if (contextId === '2d') {
        fakeCtx.canvas = this;
        return fakeCtx as unknown as CanvasRenderingContext2D;
      }
      return null;
    } as HTMLCanvasElement['getContext']);

    const pngBase64 = toBase64(createTestPng(4, 4));
    const jpgBase64 = toBase64(TINY_VALID_JPEG);

    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((type?: string) =>
      type === 'image/jpeg'
        ? `data:image/jpeg;base64,${jpgBase64}`
        : `data:image/png;base64,${pngBase64}`,
    );

    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      (callback, type) => {
        const mime = type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        const data = mime === 'image/jpeg' ? TINY_VALID_JPEG : createTestPng(4, 4);
        callback(new Blob([new Uint8Array(data)], { type: mime }));
      },
    );
  }

  it('renders thumbnails incrementally and fires onPageRendered callback', async () => {
    mockCanvasInJsdom();
    const pdfBytes = await createSampleTextPdf([['Page 1'], ['Page 2']]);
    const renderedEvents: number[] = [];

    const thumbs = await renderPdfThumbnails(pdfBytes, {
      scale: 0.3,
      onPageRendered: (pageNumber, dataUrl) => {
        expect(dataUrl).toMatch(/^data:image\/png;base64,/);
        renderedEvents.push(pageNumber);
      },
    });

    expect(thumbs).toHaveLength(2);
    expect(renderedEvents).toEqual([1, 2]);
    expect(thumbs[0].filename).toBe('thumb-01.png');
    expect(thumbs[1].filename).toBe('thumb-02.png');
    expect(thumbs[0].width).toBeGreaterThan(0);
    expect(thumbs[0].height).toBeGreaterThan(0);
  });

  it('renders selected pages to JPEG with blobs and progress callback, and rejects invalid page numbers', async () => {
    mockCanvasInJsdom();
    const pdfBytes = await createSampleTextPdf([['P1'], ['P2'], ['P3']]);
    const progress: Array<[number, number]> = [];

    const images = await renderPdfToImages(pdfBytes, {
      format: 'jpeg',
      scale: 1.5,
      quality: 0.85,
      pageNumbers: [1, 3],
      filenamePrefix: 'report',
      onProgress: (cur, tot) => progress.push([cur, tot]),
    });

    expect(images).toHaveLength(2);
    expect(images[0].pageNumber).toBe(1);
    expect(images[0].filename).toBe('report-01.jpg');
    expect(images[0].mimeType).toBe('image/jpeg');
    expect(images[0].blob).toBeInstanceOf(Blob);
    expect(images[1].pageNumber).toBe(3);
    expect(images[1].filename).toBe('report-03.jpg');
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);

    await expect(
      renderPdfToImages(pdfBytes, { pageNumbers: [4] }),
    ).rejects.toThrow(RangeError);
  });
});

describe('createZipBytes & createZipBlob', () => {
  it('bundles entries into a valid ZIP archive and deduplicates colliding filenames', async () => {
    const bytes = await createZipBytes([
      { filename: 'page-01.png', data: createTestPng(2, 2) },
      { filename: '/notes.txt', data: 'LocalPDF export' },
      { filename: 'notes.txt', data: 'Duplicate name safely renamed' },
    ]);

    expect(bytes.byteLength).toBeGreaterThan(0);

    const archive = await JSZip.loadAsync(bytes);
    const names = Object.keys(archive.files).sort();
    expect(names).toEqual(['notes (2).txt', 'notes.txt', 'page-01.png']);
    expect(await archive.file('notes.txt')?.async('string')).toBe('LocalPDF export');
    expect(await archive.file('notes (2).txt')?.async('string')).toBe(
      'Duplicate name safely renamed',
    );

    const blob = await createZipBlob([{ filename: 'hello.txt', data: 'world' }]);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
  });
});
