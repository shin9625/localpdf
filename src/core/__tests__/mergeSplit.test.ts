import { describe, expect, it } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import {
  extractPages,
  inspectPdf,
  mergePdfs,
  organizePdf,
  parsePageRanges,
  splitPdfByRanges,
  splitPdfEveryN,
  splitPdfExtractAll,
} from '../mergeSplit';
import type { RotationAngle } from '../../types/pdf';

interface SamplePageSpec {
  width: number;
  height: number;
  rotation?: RotationAngle;
}

/**
 * Create a valid in-memory PDF where each page has distinct dimensions (default: 200 + i*50 by 300 + i*20)
 * so tests can verify exact page ordering, extraction, splitting, and rotation persistence.
 */
async function createTestPdf(
  pageCountOrSpecs: number | SamplePageSpec[],
  metadata?: {
    title?: string;
    author?: string;
    subject?: string;
    keywords?: string[];
    creator?: string;
    producer?: string;
  },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();

  const specs: SamplePageSpec[] =
    typeof pageCountOrSpecs === 'number'
      ? Array.from({ length: pageCountOrSpecs }, (_, i) => ({
          width: 200 + i * 50,
          height: 300 + i * 20,
        }))
      : pageCountOrSpecs;

  for (const spec of specs) {
    const page = doc.addPage([spec.width, spec.height]);
    if (spec.rotation) {
      page.setRotation(degrees(spec.rotation));
    }
  }

  if (metadata?.title) doc.setTitle(metadata.title);
  if (metadata?.author) doc.setAuthor(metadata.author);
  if (metadata?.subject) doc.setSubject(metadata.subject);
  if (metadata?.keywords) doc.setKeywords(metadata.keywords);
  if (metadata?.creator) doc.setCreator(metadata.creator);
  if (metadata?.producer) doc.setProducer(metadata.producer);

  return doc.save();
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

describe('mergeSplit core engine', () => {
  describe('inspectPdf', () => {
    it('inspects page count, dimensions, rotation, file size, and metadata', async () => {
      const bytes = await createTestPdf(
        [
          { width: 595, height: 842, rotation: 0 },
          { width: 612, height: 792, rotation: 90 },
          { width: 400, height: 600, rotation: 270 },
        ],
        {
          title: 'LocalPDF Test Doc',
          author: 'Test Author',
          subject: 'Unit Testing',
          keywords: ['pdf', 'local', 'privacy'],
          creator: 'LocalPDF Suite',
          producer: 'pdf-lib',
        },
      );

      const info = await inspectPdf(bytes);

      expect(info.pageCount).toBe(3);
      expect(info.fileSize).toBe(bytes.byteLength);
      expect(info.pages).toEqual([
        { pageNumber: 1, pageIndex: 0, width: 595, height: 842, rotation: 0 },
        { pageNumber: 2, pageIndex: 1, width: 612, height: 792, rotation: 90 },
        { pageNumber: 3, pageIndex: 2, width: 400, height: 600, rotation: 270 },
      ]);
      expect(info.metadata.title).toBe('LocalPDF Test Doc');
      expect(info.metadata.author).toBe('Test Author');
      expect(info.metadata.subject).toBe('Unit Testing');
      expect(info.metadata.keywords).toEqual(['pdf', 'local', 'privacy']);
      expect(info.metadata.creator).toBe('LocalPDF Suite');
      expect(info.metadata.producer).toBe('pdf-lib');
    });

    it('accepts ArrayBuffer input', async () => {
      const bytes = await createTestPdf(2);
      const buffer = toArrayBuffer(bytes);

      const info = await inspectPdf(buffer);
      expect(info.pageCount).toBe(2);
      expect(info.fileSize).toBe(bytes.byteLength);
    });

    it('throws on empty input', async () => {
      await expect(inspectPdf(new Uint8Array(0))).rejects.toThrow(/empty/i);
      await expect(inspectPdf(new ArrayBuffer(0))).rejects.toThrow(/empty/i);
    });

    it('throws on invalid non-PDF bytes', async () => {
      const garbage = new TextEncoder().encode('not a pdf document');
      await expect(inspectPdf(garbage)).rejects.toThrow();
    });
  });

  describe('mergePdfs', () => {
    it('merges multiple PDFs in specified order preserving page counts, dimensions, and rotations', async () => {
      const pdf1 = await createTestPdf([
        { width: 100, height: 200 },
        { width: 150, height: 250, rotation: 90 },
      ]);
      const pdf2 = await createTestPdf([{ width: 300, height: 400 }]);
      const pdf3 = await createTestPdf([
        { width: 500, height: 600, rotation: 180 },
        { width: 550, height: 650 },
        { width: 600, height: 700 },
      ]);

      const pdf2ArrayBuffer = toArrayBuffer(pdf2);

      const merged = await mergePdfs([pdf1, pdf2ArrayBuffer, pdf3]);
      const info = await inspectPdf(merged);

      expect(info.pageCount).toBe(6);
      expect(info.pages.map((p) => p.width)).toEqual([100, 150, 300, 500, 550, 600]);
      expect(info.pages.map((p) => p.rotation)).toEqual([0, 90, 0, 180, 0, 0]);
    });

    it('handles a single PDF source', async () => {
      const pdf = await createTestPdf(2);
      const merged = await mergePdfs([pdf]);
      const info = await inspectPdf(merged);
      expect(info.pageCount).toBe(2);
    });

    it('throws on empty sources array or empty buffer entry', async () => {
      await expect(mergePdfs([])).rejects.toThrow(/at least one/i);
      const valid = await createTestPdf(1);
      await expect(mergePdfs([valid, new Uint8Array(0)])).rejects.toThrow(/empty/i);
    });
  });

  describe('parsePageRanges', () => {
    it('parses ranges, single pages, and "end" keyword', () => {
      const parsed = parsePageRanges('1-3, 5, 7-end', 10);
      expect(parsed.ranges).toEqual([
        { start: 1, end: 3 },
        { start: 5, end: 5 },
        { start: 7, end: 10 },
      ]);
      expect(parsed.pages).toEqual([1, 2, 3, 5, 7, 8, 9, 10]);
    });

    it('supports case-insensitive "END" standalone and Japanese punctuation', () => {
      const parsed = parsePageRanges('1–2、END', 5);
      expect(parsed.ranges).toEqual([
        { start: 1, end: 2 },
        { start: 5, end: 5 },
      ]);
      expect(parsed.pages).toEqual([1, 2, 5]);
    });

    it('deduplicates overlapping pages while preserving first-seen order', () => {
      const parsed = parsePageRanges('3-5, 1-4, 2, 5', 6);
      expect(parsed.ranges).toEqual([
        { start: 3, end: 5 },
        { start: 1, end: 4 },
        { start: 2, end: 2 },
        { start: 5, end: 5 },
      ]);
      expect(parsed.pages).toEqual([3, 4, 5, 1, 2]);
    });

    it('throws clear errors on invalid ranges and out-of-bounds inputs', () => {
      expect(() => parsePageRanges('', 5)).toThrow(/empty/i);
      expect(() => parsePageRanges('   ', 5)).toThrow(/empty/i);
      expect(() => parsePageRanges('1-3', 0)).toThrow(/positive integer/i);
      expect(() => parsePageRanges('0-2', 5)).toThrow(/out of bounds/i);
      expect(() => parsePageRanges('1-6', 5)).toThrow(/out of bounds/i);
      expect(() => parsePageRanges('5-2', 5)).toThrow(/cannot be greater/i);
      expect(() => parsePageRanges('-3', 5)).toThrow(/incomplete/i);
      expect(() => parsePageRanges('3-', 5)).toThrow(/incomplete/i);
      expect(() => parsePageRanges('1,,3', 5)).toThrow(/empty segment/i);
      expect(() => parsePageRanges('1-2,', 5)).toThrow(/empty segment/i);
      expect(() => parsePageRanges('1-2-3', 5)).toThrow(/invalid/i);
      expect(() => parsePageRanges('abc', 5)).toThrow(/invalid/i);
    });
  });

  describe('splitPdfByRanges', () => {
    it('splits a PDF by custom page ranges and preserves exact pages', async () => {
      const pdf = await createTestPdf(8);
      const items = await splitPdfByRanges(pdf, '1-3, 5, 7-end', 'Quarterly Report.pdf');

      expect(items).toHaveLength(3);
      expect(items[0].filename).toBe('Quarterly_Report_p1-3.pdf');
      expect(items[0].pageNumbers).toEqual([1, 2, 3]);
      expect(items[0].pageCount).toBe(3);

      expect(items[1].filename).toBe('Quarterly_Report_p5.pdf');
      expect(items[1].pageNumbers).toEqual([5]);
      expect(items[1].pageCount).toBe(1);

      expect(items[2].filename).toBe('Quarterly_Report_p7-8.pdf');
      expect(items[2].pageNumbers).toEqual([7, 8]);
      expect(items[2].pageCount).toBe(2);

      // Verify actual PDF contents via page widths (200 + i*50)
      const info0 = await inspectPdf(items[0].bytes);
      expect(info0.pages.map((p) => p.width)).toEqual([200, 250, 300]);

      const info1 = await inspectPdf(items[1].bytes);
      expect(info1.pages.map((p) => p.width)).toEqual([400]);

      const info2 = await inspectPdf(items[2].bytes);
      expect(info2.pages.map((p) => p.width)).toEqual([500, 550]);
    });

    it('generates unique filenames when duplicate range segments are provided', async () => {
      const pdf = await createTestPdf(4);
      const items = await splitPdfByRanges(pdf, '1-2, 1-2', 'doc');

      expect(items.map((i) => i.filename)).toEqual(['doc_p1-2.pdf', 'doc_p1-2_2.pdf']);
    });

    it('rejects invalid page ranges', async () => {
      const pdf = await createTestPdf(3);
      await expect(splitPdfByRanges(pdf, '1-5')).rejects.toThrow(/out of bounds/i);
    });
  });

  describe('splitPdfEveryN', () => {
    it('splits a 5-page PDF into chunks of 2 pages', async () => {
      const pdf = await createTestPdf(5);
      const items = await splitPdfEveryN(pdf, 2, 'manual');

      expect(items).toHaveLength(3);
      expect(items.map((i) => i.filename)).toEqual([
        'manual_p1-2.pdf',
        'manual_p3-4.pdf',
        'manual_p5.pdf',
      ]);
      expect(items.map((i) => i.pageNumbers)).toEqual([[1, 2], [3, 4], [5]]);
      expect(items.map((i) => i.pageCount)).toEqual([2, 2, 1]);

      const lastInfo = await inspectPdf(items[2].bytes);
      expect(lastInfo.pageCount).toBe(1);
      expect(lastInfo.pages[0].width).toBe(400);
    });

    it('returns a single PDF when n exceeds total page count', async () => {
      const pdf = await createTestPdf(3);
      const items = await splitPdfEveryN(pdf, 10, 'short');

      expect(items).toHaveLength(1);
      expect(items[0].pageNumbers).toEqual([1, 2, 3]);
      expect(items[0].pageCount).toBe(3);
    });

    it('throws for invalid n values', async () => {
      const pdf = await createTestPdf(3);
      await expect(splitPdfEveryN(pdf, 0)).rejects.toThrow(/positive integer/i);
      await expect(splitPdfEveryN(pdf, -1)).rejects.toThrow(/positive integer/i);
      await expect(splitPdfEveryN(pdf, 1.5)).rejects.toThrow(/positive integer/i);
    });
  });

  describe('splitPdfExtractAll', () => {
    it('extracts every page into an individual PDF with zero-padded filenames', async () => {
      const pdf = await createTestPdf(12);
      const items = await splitPdfExtractAll(pdf, 'slides.pdf');

      expect(items).toHaveLength(12);
      expect(items[0].filename).toBe('slides_page_01.pdf');
      expect(items[11].filename).toBe('slides_page_12.pdf');
      expect(items[0].pageNumbers).toEqual([1]);
      expect(items[11].pageNumbers).toEqual([12]);

      const page12Info = await inspectPdf(items[11].bytes);
      expect(page12Info.pageCount).toBe(1);
      expect(page12Info.pages[0].width).toBe(200 + 11 * 50);
    });
  });

  describe('organizePdf', () => {
    it('reorders, deletes (by omission), and rotates pages with persistent rotation', async () => {
      const pdf = await createTestPdf([
        { width: 200, height: 300, rotation: 0 },
        { width: 250, height: 300, rotation: 90 },
        { width: 300, height: 300, rotation: 270 },
        { width: 350, height: 300, rotation: 0 },
      ]);

      // Drop page index 3, reorder [2, 0, 1], and apply additional clockwise rotations
      const organized = await organizePdf(pdf, [
        { sourcePageIndex: 2, rotation: 90 }, // 270 + 90 -> 0
        { sourcePageIndex: 0, rotation: 180 }, // 0 + 180 -> 180
        { sourcePageIndex: 1, rotation: 90 }, // 90 + 90 -> 180
      ]);

      const info = await inspectPdf(organized);
      expect(info.pageCount).toBe(3);
      expect(info.pages.map((p) => p.width)).toEqual([300, 200, 250]);
      expect(info.pages.map((p) => p.rotation)).toEqual([0, 180, 180]);
    });

    it('supports duplicating the same source page with independent rotations', async () => {
      const pdf = await createTestPdf([{ width: 400, height: 500, rotation: 0 }]);

      const organized = await organizePdf(pdf, [
        { sourcePageIndex: 0, rotation: 0 },
        { sourcePageIndex: 0, rotation: 90 },
        { sourcePageIndex: 0, rotation: 270 },
      ]);

      const info = await inspectPdf(organized);
      expect(info.pageCount).toBe(3);
      expect(info.pages.map((p) => p.rotation)).toEqual([0, 90, 270]);
    });

    it('throws on empty specs, out-of-bounds indices, or invalid rotation', async () => {
      const pdf = await createTestPdf(2);

      await expect(organizePdf(pdf, [])).rejects.toThrow(/at least one/i);
      await expect(organizePdf(pdf, [{ sourcePageIndex: -1 }])).rejects.toThrow(/out of bounds/i);
      await expect(organizePdf(pdf, [{ sourcePageIndex: 2 }])).rejects.toThrow(/out of bounds/i);
      await expect(organizePdf(pdf, [{ sourcePageIndex: 0.5 }])).rejects.toThrow(/out of bounds/i);
      await expect(
        organizePdf(pdf, [{ sourcePageIndex: 0, rotation: 45 as RotationAngle }]),
      ).rejects.toThrow(/invalid rotation/i);
    });
  });

  describe('extractPages', () => {
    it('extracts selected 0-based pages in specified order', async () => {
      const pdf = await createTestPdf(5);
      const extracted = await extractPages(pdf, [4, 1, 2]);

      const info = await inspectPdf(extracted);
      expect(info.pageCount).toBe(3);
      expect(info.pages.map((p) => p.width)).toEqual([400, 250, 300]);
    });

    it('throws on empty pageIndices or out-of-bounds indices', async () => {
      const pdf = await createTestPdf(3);
      await expect(extractPages(pdf, [])).rejects.toThrow(/at least one/i);
      await expect(extractPages(pdf, [0, 3])).rejects.toThrow(/out of bounds/i);
    });
  });
});
