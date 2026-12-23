import { describe, expect, it, vi, afterEach } from 'vitest';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import {
  addPageNumbers,
  addWatermark,
  optimizePdf,
  readMetadata,
  scrubMetadata,
  updateMetadata,
} from '../transform';
import type { PageNumberPosition } from '../../types/pdf';

// Valid 1x1 transparent PNG encoded as base64 for testing the Canvas PNG path
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function createSamplePdf(
  pageCount = 3,
  options?: {
    withMetadata?: boolean;
    useObjectStreams?: boolean;
    withXmpMetadata?: boolean;
  },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Sample Page ${i + 1}`, {
      x: 50,
      y: 750,
      size: 16,
      font,
    });
  }

  if (options?.withMetadata) {
    doc.setTitle('Confidential Report');
    doc.setAuthor('Jane Doe');
    doc.setSubject('Q4 Financials');
    doc.setKeywords(['finance', 'confidential', 'q4']);
    doc.setCreator('TestSuite Writer');
    doc.setProducer('TestSuite PDF Engine');
    doc.setCreationDate(new Date('2026-01-15T10:30:00Z'));
    doc.setModificationDate(new Date('2026-02-20T14:45:00Z'));
  }

  if (options?.withXmpMetadata) {
    const xmpStream = doc.context.flateStream(
      '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta>SECRET_XMP_OWNER</x:xmpmeta>',
    );
    const xmpRef = doc.context.register(xmpStream);
    doc.catalog.set(PDFName.of('Metadata'), xmpRef);
  }

  return doc.save({ useObjectStreams: options?.useObjectStreams ?? true });
}

function getPageContentsLength(doc: PDFDocument, pageIndex: number): number {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  if (!contents) {
    return 0;
  }
  return contents.toString().length;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('addWatermark', () => {
  it('adds a diagonal ASCII watermark across all pages by default', async () => {
    const source = await createSamplePdf(3, { withMetadata: true });
    const result = await addWatermark(source, { text: 'CONFIDENTIAL' });

    expect(result).toBeInstanceOf(Uint8Array);
    expect(result.byteLength).toBeGreaterThan(0);

    const loaded = await PDFDocument.load(result, { updateMetadata: false });
    expect(loaded.getPageCount()).toBe(3);
    // Preserves existing metadata
    expect(loaded.getTitle()).toBe('Confidential Report');
    expect(loaded.getAuthor()).toBe('Jane Doe');
  });

  it('supports center and tiled layouts with custom options and ArrayBuffer input', async () => {
    const source = await createSamplePdf(2);
    const arrayBuffer = new ArrayBuffer(source.byteLength);
    new Uint8Array(arrayBuffer).set(source);

    const centered = await addWatermark(arrayBuffer, {
      text: 'DRAFT',
      layout: 'center',
      opacity: 0.4,
      fontSize: 60,
      color: '#f00',
    });
    const tiled = await addWatermark(source, {
      text: 'INTERNAL ONLY',
      layout: 'tiled',
      opacity: 0.15,
      fontSize: 28,
      rotation: 30,
      color: '#1e293b',
    });

    const centeredDoc = await PDFDocument.load(centered, { updateMetadata: false });
    const tiledDoc = await PDFDocument.load(tiled, { updateMetadata: false });
    expect(centeredDoc.getPageCount()).toBe(2);
    expect(tiledDoc.getPageCount()).toBe(2);
    // Tiled draws multiple instances so output should be larger than single center stamp
    expect(tiled.byteLength).toBeGreaterThan(centered.byteLength);
  });

  it('applies watermark only to selected pageIndices and handles invalid/empty indices', async () => {
    const source = await createSamplePdf(3);
    const baseDoc = await PDFDocument.load(source, { updateMetadata: false });
    const basePage1Len = getPageContentsLength(baseDoc, 1);

    const partial = await addWatermark(source, {
      text: 'PAGE 1 & 3 ONLY',
      pageIndices: [0, 2, 2, -1, 99],
    });
    const partialDoc = await PDFDocument.load(partial, { updateMetadata: false });
    expect(partialDoc.getPageCount()).toBe(3);
    // Page index 1 was untouched
    expect(getPageContentsLength(partialDoc, 1)).toBe(basePage1Len);

    // Explicit empty pageIndices returns valid unchanged-page-count PDF
    const none = await addWatermark(source, {
      text: 'NONE',
      pageIndices: [],
    });
    const noneDoc = await PDFDocument.load(none, { updateMetadata: false });
    expect(noneDoc.getPageCount()).toBe(3);
  });

  it('throws when watermark text is empty or whitespace-only', async () => {
    const source = await createSamplePdf(1);
    await expect(addWatermark(source, { text: '' })).rejects.toThrow();
    await expect(addWatermark(source, { text: '   \n\t  ' })).rejects.toThrow();
  });

  it('handles non-ASCII Japanese and mixed Unicode text gracefully without throwing WinAnsi errors', async () => {
    const source = await createSamplePdf(2);

    const jpOnly = await addWatermark(source, {
      text: '社外秘',
      layout: 'diagonal',
      fontSize: 48,
      opacity: 0.25,
    });
    const jpMixed = await addWatermark(source, {
      text: '極秘 CONFIDENTIAL',
      layout: 'tiled',
      color: 'invalid-color',
    });
    const emojiText = await addWatermark(source, {
      text: '🔒 閲覧専用',
      layout: 'center',
    });

    for (const output of [jpOnly, jpMixed, emojiText]) {
      const doc = await PDFDocument.load(output, { updateMetadata: false });
      expect(doc.getPageCount()).toBe(2);
    }
  });

  it('embeds Canvas-rendered PNG when 2D Canvas is available for Japanese watermark text', async () => {
    const source = await createSamplePdf(2);
    const fillTextSpy = vi.fn();
    const fakeCtx = {
      font: '',
      fillStyle: '',
      textAlign: 'center',
      textBaseline: 'middle',
      clearRect: vi.fn(),
      fillText: fillTextSpy,
      measureText: vi.fn(() => ({
        width: 180,
        actualBoundingBoxAscent: 60,
        actualBoundingBoxDescent: 15,
      })),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(TINY_PNG_DATA_URL);

    const output = await addWatermark(source, {
      text: '社外秘',
      layout: 'diagonal',
      fontSize: 44,
      color: '#dc2626',
    });

    expect(fillTextSpy).toHaveBeenCalledWith('社外秘', expect.any(Number), expect.any(Number));
    const doc = await PDFDocument.load(output, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);

    // Verify an image XObject was embedded into page resources
    const page0Resources = doc.getPage(0).node.Resources();
    const xObject = page0Resources?.get(PDFName.of('XObject'));
    expect(xObject).toBeDefined();
  });
});

describe('addPageNumbers', () => {
  it('adds default page numbers to all pages', async () => {
    const source = await createSamplePdf(3, { withMetadata: true });
    const result = await addPageNumbers(source);

    const loaded = await PDFDocument.load(result, { updateMetadata: false });
    expect(loaded.getPageCount()).toBe(3);
    expect(loaded.getTitle()).toBe('Confidential Report');
  });

  it('supports all 6 page number positions, custom format, startNumber, and styling', async () => {
    const source = await createSamplePdf(2);
    const positions: PageNumberPosition[] = [
      'top-left',
      'top-center',
      'top-right',
      'bottom-left',
      'bottom-center',
      'bottom-right',
    ];

    for (const position of positions) {
      const output = await addPageNumbers(source, {
        position,
        format: 'Page {page} of {total}',
        startNumber: 5,
        margin: 24,
        fontSize: 12,
        opacity: 0.9,
        color: '#1e293b',
      });
      const loaded = await PDFDocument.load(output, { updateMetadata: false });
      expect(loaded.getPageCount()).toBe(2);
    }
  });

  it('skips the first page when skipFirstPage is true', async () => {
    const source = await createSamplePdf(3);
    const baseDoc = await PDFDocument.load(source, { updateMetadata: false });
    const basePage0Len = getPageContentsLength(baseDoc, 0);

    const numbered = await addPageNumbers(source, {
      skipFirstPage: true,
      format: '{page} / {total}',
    });
    const numberedDoc = await PDFDocument.load(numbered, { updateMetadata: false });
    expect(numberedDoc.getPageCount()).toBe(3);
    expect(getPageContentsLength(numberedDoc, 0)).toBe(basePage0Len);

    // Also works cleanly on a 1-page PDF with skipFirstPage: true
    const singlePage = await createSamplePdf(1);
    const singleNumbered = await addPageNumbers(singlePage, { skipFirstPage: true });
    const singleDoc = await PDFDocument.load(singleNumbered, { updateMetadata: false });
    expect(singleDoc.getPageCount()).toBe(1);
  });

  it('handles non-ASCII Japanese page number format templates safely without throwing', async () => {
    const source = await createSamplePdf(2);
    const output = await addPageNumbers(source, {
      format: '第 {page} 頁 / 全 {total} 頁',
      position: 'bottom-right',
    });

    const loaded = await PDFDocument.load(output, { updateMetadata: false });
    expect(loaded.getPageCount()).toBe(2);
  });
});

describe('readMetadata, updateMetadata & scrubMetadata', () => {
  it('reads all metadata fields accurately without mutating original metadata', async () => {
    const source = await createSamplePdf(1, { withMetadata: true });
    const meta = await readMetadata(source);

    expect(meta.title).toBe('Confidential Report');
    expect(meta.author).toBe('Jane Doe');
    expect(meta.subject).toBe('Q4 Financials');
    expect(meta.keywords).toEqual(['finance', 'confidential', 'q4']);
    expect(meta.creator).toBe('TestSuite Writer');
    expect(meta.producer).toBe('TestSuite PDF Engine');
    expect(meta.creationDate).toBeInstanceOf(Date);
    expect(meta.creationDate?.toISOString()).toBe('2026-01-15T10:30:00.000Z');
    expect(meta.modificationDate).toBeInstanceOf(Date);
    expect(meta.modificationDate?.toISOString()).toBe('2026-02-20T14:45:00.000Z');
  });

  it('updates specified fields while preserving unspecified fields and supports Japanese/multi-word keywords', async () => {
    const source = await createSamplePdf(2, { withMetadata: true });

    const partialBytes = await updateMetadata(source, {
      title: '日本語ドキュメント',
      author: '山田太郎',
      keywords: ['open source', 'local pdf', 'privacy'],
    });
    const updated = await readMetadata(partialBytes);

    expect(updated.title).toBe('日本語ドキュメント');
    expect(updated.author).toBe('山田太郎');
    expect(updated.subject).toBe('Q4 Financials'); // preserved
    expect(updated.creator).toBe('TestSuite Writer'); // preserved
    expect(updated.producer).toBe('TestSuite PDF Engine'); // preserved
    expect(updated.keywords).toEqual(['open source', 'local pdf', 'privacy']);
    expect(updated.modificationDate).toBeInstanceOf(Date);

    // Clearing keywords with empty array
    const clearedKwBytes = await updateMetadata(partialBytes, { keywords: [] });
    const clearedKw = await readMetadata(clearedKwBytes);
    expect(clearedKw.keywords).toEqual([]);
  });

  it('scrubs all identifying metadata including Info dictionary, dates, and XMP streams', async () => {
    const source = await createSamplePdf(2, {
      withMetadata: true,
      withXmpMetadata: true,
    });

    const scrubbed = await scrubMetadata(source);
    const meta = await readMetadata(scrubbed);

    expect(meta.title).toBe('');
    expect(meta.author).toBe('');
    expect(meta.subject).toBe('');
    expect(meta.keywords).toEqual([]);
    expect(meta.creator).toBe('');
    expect(meta.producer).toBe('');
    expect(meta.creationDate).toBeUndefined();
    expect(meta.modificationDate).toBeUndefined();

    // Ensure sensitive strings and XMP stream are gone from raw PDF bytes
    const rawLatin1 = new TextDecoder('latin1').decode(scrubbed);
    expect(rawLatin1).not.toContain('Confidential Report');
    expect(rawLatin1).not.toContain('Jane Doe');
    expect(rawLatin1).not.toContain('TestSuite Writer');
    expect(rawLatin1).not.toContain('SECRET_XMP_OWNER');

    // Ensure document structure and pages remain intact
    const reloaded = await PDFDocument.load(scrubbed, { updateMetadata: false });
    expect(reloaded.getPageCount()).toBe(2);
    expect(reloaded.catalog.get(PDFName.of('Metadata'))).toBeUndefined();
  });
});

describe('optimizePdf', () => {
  it('re-saves an uncompressed PDF with object streams and reduces size', async () => {
    const uncompressed = await createSamplePdf(10, {
      withMetadata: true,
      useObjectStreams: false,
    });

    const result = await optimizePdf(uncompressed);

    expect(result.bytes).toBeInstanceOf(Uint8Array);
    expect(result.originalSize).toBe(uncompressed.byteLength);
    expect(result.optimizedSize).toBe(result.bytes.byteLength);
    expect(result.savedBytes).toBe(result.originalSize - result.optimizedSize);
    expect(result.optimizedSize).toBeLessThan(result.originalSize);
    expect(result.savedBytes).toBeGreaterThan(0);
    expect(result.savedPercent).toBeGreaterThan(0);

    // Resulting PDF is valid and preserves pages & metadata
    const loaded = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(loaded.getPageCount()).toBe(10);
    expect(loaded.getTitle()).toBe('Confidential Report');
  });

  it('accepts ArrayBuffer input and computes consistent size stats', async () => {
    const source = await createSamplePdf(3, { useObjectStreams: false });
    const ab = new ArrayBuffer(source.byteLength);
    new Uint8Array(ab).set(source);

    const result = await optimizePdf(ab);
    expect(result.originalSize).toBe(ab.byteLength);
    expect(result.optimizedSize).toBe(result.bytes.byteLength);
    expect(result.savedBytes).toBe(result.originalSize - result.optimizedSize);
  });
});
