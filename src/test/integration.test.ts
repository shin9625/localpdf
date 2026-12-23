import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  addPageNumbers,
  addWatermark,
  createZipBytes,
  extractPages,
  extractTextFromPdf,
  imagesToPdf,
  inspectPdf,
  mergePdfs,
  optimizePdf,
  organizePdf,
  readMetadata,
  scrubMetadata,
  splitPdfByRanges,
  splitPdfEveryN,
  splitPdfExtractAll,
  updateMetadata,
} from '../core';
import type { ImageInput, ToolId } from '../types/pdf';

/* -------------------------------------------------------------------------- */
/* Real PDF & Image Fixture Builders                                          */
/* -------------------------------------------------------------------------- */

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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

function zlibStore(data: Uint8Array): Uint8Array {
  const MAX_BLOCK = 65535;
  const blockCount = Math.max(1, Math.ceil(data.length / MAX_BLOCK));
  const out = new Uint8Array(2 + data.length + blockCount * 5 + 4);
  let pos = 0;
  out[pos++] = 0x78;
  out[pos++] = 0x01;

  let offset = 0;
  for (let b = 0; b < blockCount; b += 1) {
    const remaining = data.length - offset;
    const len = Math.min(MAX_BLOCK, remaining);
    const isFinal = b === blockCount - 1 ? 1 : 0;
    const nlen = (~len) & 0xffff;

    out[pos++] = isFinal;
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

  const view = new DataView(out.buffer);
  view.setUint32(pos, adler32(data), false);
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
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)), false);
  return chunk;
}

function createSolidPng(width: number, height: number): Uint8Array {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB

  const rowLength = 1 + width * 3;
  const raw = new Uint8Array(rowLength * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowLength;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[rowStart + 1 + x * 3] = 79;
      raw[rowStart + 2 + x * 3] = 70;
      raw[rowStart + 3 + x * 3] = 229;
    }
  }

  const chunks = [
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', zlibStore(raw)),
    makePngChunk('IEND', new Uint8Array(0)),
  ];
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

const VALID_TINY_JPEG = fromBase64(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
);

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface PageDef {
  width: number;
  height: number;
  text: string;
}

async function buildRealPdf(pages: PageDef[], title?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (const def of pages) {
    const page = doc.addPage([def.width, def.height]);
    page.drawText(def.text, {
      x: 40,
      y: def.height - 60,
      size: 14,
      font,
    });
  }

  if (title) {
    doc.setTitle(title);
  }

  return doc.save({ useObjectStreams: false });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, '', '#');
  document.documentElement.classList.remove('dark');
  document.documentElement.lang = 'ja';
});

/* -------------------------------------------------------------------------- */
/* 1. End-to-End Multi-Step PDF Workflow                                      */
/* -------------------------------------------------------------------------- */

describe('Integration: Full PDF editing pipeline', () => {
  it('merges, organizes, watermarks (ASCII & Japanese), numbers, edits metadata, optimizes, and scrubs cleanly', async () => {
    // Step 1: Create 3 distinct source PDFs (2 + 2 + 1 = 5 pages total)
    const pdfA = await buildRealPdf(
      [
        { width: 595, height: 842, text: 'DocA Page 1' },
        { width: 595, height: 842, text: 'DocA Page 2' },
      ],
      'Source Document A',
    );
    const pdfB = await buildRealPdf(
      [
        { width: 612, height: 792, text: 'DocB Page 1' },
        { width: 612, height: 792, text: 'DocB Page 2' },
      ],
      'Source Document B',
    );
    const pdfC = await buildRealPdf(
      [{ width: 500, height: 700, text: 'DocC Appendix' }],
      'Source Document C',
    );

    // Step 2: Merge all 3 PDFs
    const merged = await mergePdfs([pdfA, pdfB, pdfC]);
    const mergedInfo = await inspectPdf(merged);
    expect(mergedInfo.pageCount).toBe(5);
    expect(mergedInfo.pages.map((p) => Math.round(p.width))).toEqual([595, 595, 612, 612, 500]);

    // Step 3: Organize — reorder, rotate, and delete page index 3 (DocB Page 2)
    const organized = await organizePdf(merged, [
      { sourcePageIndex: 4, rotation: 90 },
      { sourcePageIndex: 0, rotation: 0 },
      { sourcePageIndex: 2, rotation: 180 },
      { sourcePageIndex: 1, rotation: 270 },
    ]);
    const organizedInfo = await inspectPdf(organized);
    expect(organizedInfo.pageCount).toBe(4);
    expect(organizedInfo.pages.map((p) => p.rotation)).toEqual([90, 0, 180, 270]);
    expect(organizedInfo.pages.map((p) => Math.round(p.width))).toEqual([500, 595, 612, 595]);

    // Step 4: Watermark (ASCII diagonal)
    const asciiWatermarked = await addWatermark(organized, {
      text: 'CONFIDENTIAL',
      layout: 'diagonal',
      opacity: 0.25,
      fontSize: 48,
      rotation: 45,
      color: '#64748b',
    });
    const asciiInfo = await inspectPdf(asciiWatermarked);
    expect(asciiInfo.pageCount).toBe(4);

    // Step 5: Watermark (Japanese tiled — exercises non-WinAnsi path safely)
    const jpWatermarked = await addWatermark(asciiWatermarked, {
      text: '社外秘・LocalPDF',
      layout: 'tiled',
      opacity: 0.2,
      fontSize: 32,
      color: '#4f46e5',
    });
    const jpInfo = await inspectPdf(jpWatermarked);
    expect(jpInfo.pageCount).toBe(4);

    // Also verify Japanese watermark with mocked Canvas 2D PNG embedding path
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        const canvas = el as HTMLCanvasElement;
        vi.spyOn(canvas, 'getContext').mockReturnValue({
          font: '',
          fillStyle: '',
          textAlign: 'center',
          textBaseline: 'middle',
          globalAlpha: 1,
          clearRect: vi.fn(),
          fillText: vi.fn(),
          measureText: vi.fn().mockReturnValue({ width: 140 }),
          scale: vi.fn(),
          save: vi.fn(),
          restore: vi.fn(),
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(canvas, 'toDataURL').mockReturnValue(TINY_PNG_DATA_URL);
      }
      return el;
    }) as typeof document.createElement);

    const jpCanvasWatermarked = await addWatermark(jpWatermarked, {
      text: '極秘ドキュメント',
      layout: 'center',
      opacity: 0.3,
    });
    vi.restoreAllMocks();
    expect((await inspectPdf(jpCanvasWatermarked)).pageCount).toBe(4);

    // Step 6: Add page numbers (skip cover page)
    const numbered = await addPageNumbers(jpCanvasWatermarked, {
      position: 'bottom-center',
      format: '{page} / {total}',
      startNumber: 1,
      skipFirstPage: true,
      fontSize: 11,
      margin: 28,
      color: '#334155',
    });
    expect((await inspectPdf(numbered)).pageCount).toBe(4);

    // Step 7: Update metadata (including Unicode/Japanese fields) and verify
    const withMetadata = await updateMetadata(numbered, {
      title: '統合テスト報告書 LocalPDF',
      author: 'LocalPDF QA Team',
      subject: 'End-to-End Verification',
      keywords: ['localpdf', 'privacy', 'integration'],
      creator: 'LocalPDF Studio',
      producer: 'LocalPDF Core',
    });
    const readBack = await readMetadata(withMetadata);
    expect(readBack.title).toBe('統合テスト報告書 LocalPDF');
    expect(readBack.author).toBe('LocalPDF QA Team');
    expect(readBack.subject).toBe('End-to-End Verification');
    expect(readBack.keywords).toEqual(['localpdf', 'privacy', 'integration']);
    expect(readBack.creator).toBe('LocalPDF Studio');
    expect(readBack.producer).toBe('LocalPDF Core');

    // Step 8: Optimize PDF and confirm metadata + page count survive intact
    const optimized = await optimizePdf(withMetadata);
    expect(optimized.originalSize).toBe(withMetadata.byteLength);
    expect(optimized.optimizedSize).toBe(optimized.bytes.byteLength);
    expect(optimized.optimizedSize).toBeGreaterThan(0);

    const optInfo = await inspectPdf(optimized.bytes);
    expect(optInfo.pageCount).toBe(4);
    expect(optInfo.metadata.title).toBe('統合テスト報告書 LocalPDF');
    expect(optInfo.metadata.author).toBe('LocalPDF QA Team');

    // Step 9: Privacy scrub removes all document metadata while preserving pages
    const scrubbed = await scrubMetadata(optimized.bytes);
    const scrubbedDoc = await PDFDocument.load(scrubbed, { updateMetadata: false });
    expect(scrubbedDoc.getPageCount()).toBe(4);

    const scrubbedMeta = await readMetadata(scrubbed);
    expect(scrubbedMeta.title).toBe('');
    expect(scrubbedMeta.author).toBe('');
    expect(scrubbedMeta.subject).toBe('');
    expect(scrubbedMeta.keywords).toEqual([]);
    expect(scrubbedMeta.creator).toBe('');
    expect(scrubbedMeta.producer).toBe('');
    expect(scrubbedMeta.creationDate).toBeUndefined();
    expect(scrubbedMeta.modificationDate).toBeUndefined();

    // Step 10: Verify text extraction runs cleanly on the final scrubbed PDF
    const extracted = await extractTextFromPdf(scrubbed);
    expect(extracted.pages).toHaveLength(4);
    expect(extracted.fullText).toContain('DocC Appendix');
    expect(extracted.fullText).toContain('DocA Page 1');
    expect(extracted.fullText).toContain('DocB Page 1');
    expect(extracted.fullText).toContain('DocA Page 2');
    expect(extracted.fullText).not.toContain('DocB Page 2');
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Images → PDF → Inspect Page Count & Dimensions                          */
/* -------------------------------------------------------------------------- */

describe('Integration: Images to PDF conversion and inspection', () => {
  it('converts PNG and JPEG images into a valid PDF and preserves Fit/A4/Letter page dimensions', async () => {
    const landscapePng = createSolidPng(160, 80);
    const portraitPng = createSolidPng(90, 180);

    const images: ImageInput[] = [
      { name: 'wide.png', bytes: landscapePng, mimeType: 'image/png' },
      { name: 'tall.png', bytes: portraitPng, mimeType: 'image/png' },
      { name: 'tiny.jpg', bytes: VALID_TINY_JPEG, mimeType: 'image/jpeg' },
    ];

    // Fit mode (zero margin): pages match each image's exact pixel dimensions
    const fitPdf = await imagesToPdf(images, { pageSize: 'Fit', margin: 0 });
    const fitInfo = await inspectPdf(fitPdf);
    expect(fitInfo.pageCount).toBe(3);
    expect(Math.round(fitInfo.pages[0].width)).toBe(160);
    expect(Math.round(fitInfo.pages[0].height)).toBe(80);
    expect(Math.round(fitInfo.pages[1].width)).toBe(90);
    expect(Math.round(fitInfo.pages[1].height)).toBe(180);
    expect(Math.round(fitInfo.pages[2].width)).toBe(1);
    expect(Math.round(fitInfo.pages[2].height)).toBe(1);

    // A4 auto-orientation: wide image -> landscape A4, tall image -> portrait A4
    const a4AutoPdf = await imagesToPdf(images.slice(0, 2), {
      pageSize: 'A4',
      orientation: 'auto',
      margin: 24,
    });
    const a4Info = await inspectPdf(a4AutoPdf);
    expect(a4Info.pageCount).toBe(2);
    expect(a4Info.pages[0].width).toBeCloseTo(841.89, 1);
    expect(a4Info.pages[0].height).toBeCloseTo(595.28, 1);
    expect(a4Info.pages[1].width).toBeCloseTo(595.28, 1);
    expect(a4Info.pages[1].height).toBeCloseTo(841.89, 1);

    // Letter portrait mode
    const letterPdf = await imagesToPdf([images[0], images[2]], {
      pageSize: 'Letter',
      orientation: 'portrait',
    });
    const letterInfo = await inspectPdf(letterPdf);
    expect(letterInfo.pageCount).toBe(2);
    expect(letterInfo.pages[0].width).toBeCloseTo(612, 1);
    expect(letterInfo.pages[0].height).toBeCloseTo(792, 1);
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Split by Ranges, Every-N-Pages, Extract All & ZIP Packaging             */
/* -------------------------------------------------------------------------- */

describe('Integration: PDF splitting & extraction workflows', () => {
  it('splits by ranges, every-N pages, extract-all, and packages outputs cleanly into ZIP', async () => {
    const source6 = await buildRealPdf(
      Array.from({ length: 6 }, (_, i) => ({
        width: 400 + i * 30,
        height: 600,
        text: `Split Test Page ${i + 1}`,
      })),
      'Six Page Source',
    );

    // Split by custom ranges: 1-2, 4, 5-end
    const byRanges = await splitPdfByRanges(source6, '1-2, 4, 5-end', 'quarterly');
    expect(byRanges).toHaveLength(3);
    expect(byRanges.map((item) => item.pageNumbers)).toEqual([
      [1, 2],
      [4],
      [5, 6],
    ]);

    const range0Info = await inspectPdf(byRanges[0].bytes);
    expect(range0Info.pageCount).toBe(2);
    expect(range0Info.pages.map((p) => Math.round(p.width))).toEqual([400, 430]);

    const range1Info = await inspectPdf(byRanges[1].bytes);
    expect(range1Info.pageCount).toBe(1);
    expect(Math.round(range1Info.pages[0].width)).toBe(490);

    const range2Info = await inspectPdf(byRanges[2].bytes);
    expect(range2Info.pageCount).toBe(2);
    expect(range2Info.pages.map((p) => Math.round(p.width))).toEqual([520, 550]);

    // Split every N pages (N = 2 on 6 pages -> 3 parts of 2 pages each)
    const every2 = await splitPdfEveryN(source6, 2, 'batch');
    expect(every2).toHaveLength(3);
    expect(every2.map((item) => item.pageNumbers)).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ]);
    for (const part of every2) {
      const info = await inspectPdf(part.bytes);
      expect(info.pageCount).toBe(2);
    }

    // Split extract-all + ZIP bundle roundtrip
    const allPages = await splitPdfExtractAll(source6, 'single');
    expect(allPages).toHaveLength(6);

    const zipBytes = await createZipBytes(
      allPages.map((item) => ({ filename: item.filename, data: item.bytes })),
    );
    const zip = await JSZip.loadAsync(zipBytes);
    const zipEntries = Object.keys(zip.files);
    expect(zipEntries).toHaveLength(6);

    const firstFileBytes = await zip.file(allPages[0].filename)!.async('uint8array');
    const firstFileInfo = await inspectPdf(firstFileBytes);
    expect(firstFileInfo.pageCount).toBe(1);
    expect(Math.round(firstFileInfo.pages[0].width)).toBe(400);

    // Direct 0-based page extraction sanity check
    const extractedSubset = await extractPages(source6, [0, 5]);
    const subsetInfo = await inspectPdf(extractedSubset);
    expect(subsetInfo.pageCount).toBe(2);
    expect(subsetInfo.pages.map((p) => Math.round(p.width))).toEqual([400, 550]);
  });
});

/* -------------------------------------------------------------------------- */
/* 4. React <App /> Smoke Render, Tool Switching, i18n & Dark Mode            */
/* -------------------------------------------------------------------------- */

describe('Integration: React App smoke render and navigation', () => {
  it('renders cleanly, switches across all 8 tools without crashing, and toggles i18n and dark mode', () => {
    render(createElement(App));

    // Initial render defaults to Japanese and Merge tool with privacy guarantee badge
    expect(document.documentElement.lang).toBe('ja');
    expect(screen.getAllByText(/100% ローカル処理/).length).toBeGreaterThan(0);

    const allTools: ReadonlyArray<{ id: ToolId; jaLabel: string; enLabel: string }> = [
      { id: 'merge', jaLabel: 'PDF結合', enLabel: 'Merge PDF' },
      { id: 'split', jaLabel: 'PDF分割', enLabel: 'Split PDF' },
      { id: 'organize', jaLabel: 'ページ整理', enLabel: 'Organize Pages' },
      { id: 'watermark', jaLabel: '透かし追加', enLabel: 'Watermark' },
      { id: 'page-numbers', jaLabel: 'ページ番号', enLabel: 'Page Numbers' },
      { id: 'metadata', jaLabel: 'メタデータ・最適化', enLabel: 'Metadata & Optimize' },
      { id: 'convert', jaLabel: 'PDF ⇄ 画像変換', enLabel: 'PDF ⇄ Images' },
      { id: 'extract-text', jaLabel: 'テキスト抽出', enLabel: 'Extract Text' },
    ];

    // Switch through all 8 tools and verify active nav state, hash sync, and zero error boundary alerts
    for (const tool of allTools) {
      const navButton = screen.getByRole('button', { name: tool.jaLabel });
      fireEvent.click(navButton);

      expect(navButton.getAttribute('aria-current')).toBe('page');
      expect(window.location.hash).toBe(`#${tool.id}`);
      expect(screen.queryByText('予期しないエラーが発生しました')).toBeNull();
      expect(document.querySelector('#main-content')).not.toBeNull();
    }

    // Toggle language JA -> EN and verify labels & html[lang] update
    const langButton = screen.getByRole('button', { name: '言語を切り替え' });
    fireEvent.click(langButton);
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('button', { name: 'Merge PDF' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Extract Text' }).getAttribute('aria-current')).toBe(
      'page',
    );

    // Toggle dark mode on and off
    const themeButton = screen.getByRole('button', { name: 'Toggle theme' });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    fireEvent.click(themeButton);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(themeButton.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(themeButton);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(themeButton.getAttribute('aria-pressed')).toBe('false');
  });
});
