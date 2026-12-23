import { PDFDocument, degrees } from 'pdf-lib';
import type {
  OrganizePageSpec,
  PageRange,
  ParsedPageRanges,
  PdfDocumentInfo,
  PdfMetadata,
  PdfPageInfo,
  PdfSource,
  RotationAngle,
  SplitResultItem,
} from '../types/pdf';

const VALID_ROTATIONS: ReadonlySet<number> = new Set([0, 90, 180, 270]);

/**
 * Normalize a PdfSource (Uint8Array or ArrayBuffer) into a non-empty Uint8Array.
 */
function toUint8Array(source: PdfSource, label = 'PDF input'): Uint8Array {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  if (bytes.byteLength === 0) {
    throw new Error(`${label} is empty.`);
  }
  return bytes;
}

/**
 * Normalize any rotation angle (in degrees) into one of 0 | 90 | 180 | 270.
 */
function normalizeRotation(angle: number): RotationAngle {
  const snapped = Math.round(angle / 90) * 90;
  const normalized = ((snapped % 360) + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

/**
 * Parse raw PDF keywords string into a trimmed non-empty string array.
 */
function parseKeywords(raw: string | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const parts = trimmed.includes(',') ? trimmed.split(',') : trimmed.split(/\s+/);
  return parts.map((item) => item.trim()).filter(Boolean);
}

/**
 * Safely extract a Date field from a PDFDocument without throwing on malformed date metadata.
 */
function safeGetDate(getter: () => Date | undefined): Date | undefined {
  try {
    const value = getter();
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value;
    }
  } catch {
    // Ignore malformed date metadata in source PDFs
  }
  return undefined;
}

/**
 * Clean a base filename for split output files (strip trailing `.pdf` and invalid path chars).
 */
function cleanBaseFilename(baseName?: string): string {
  const raw = (baseName ?? '').trim().replace(/\.pdf$/i, '');
  const sanitized = raw
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '');
  return sanitized || 'document';
}

/**
 * Ensure unique filenames when generating multiple split PDFs (e.g. overlapping/duplicate ranges).
 */
function ensureUniqueFilename(candidate: string, usedNames: Set<string>): string {
  if (!usedNames.has(candidate)) {
    usedNames.add(candidate);
    return candidate;
  }
  const stem = candidate.replace(/\.pdf$/i, '');
  let counter = 2;
  while (usedNames.has(`${stem}_${counter}.pdf`)) {
    counter += 1;
  }
  const unique = `${stem}_${counter}.pdf`;
  usedNames.add(unique);
  return unique;
}

/**
 * Inspect a PDF document and return page count, dimensions, rotations, file size, and metadata.
 */
export async function inspectPdf(source: PdfSource): Promise<PdfDocumentInfo> {
  const bytes = toUint8Array(source);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pdfPages = doc.getPages();

  const pages: PdfPageInfo[] = pdfPages.map((page, index) => {
    const { width, height } = page.getSize();
    return {
      pageNumber: index + 1,
      pageIndex: index,
      width,
      height,
      rotation: normalizeRotation(page.getRotation().angle),
    };
  });

  const metadata: PdfMetadata = {
    title: doc.getTitle() ?? '',
    author: doc.getAuthor() ?? '',
    subject: doc.getSubject() ?? '',
    keywords: parseKeywords(doc.getKeywords()),
    creator: doc.getCreator() ?? '',
    producer: doc.getProducer() ?? '',
    creationDate: safeGetDate(() => doc.getCreationDate()),
    modificationDate: safeGetDate(() => doc.getModificationDate()),
  };

  return {
    pageCount: pages.length,
    fileSize: bytes.byteLength,
    pages,
    metadata,
  };
}

/**
 * Merge multiple PDF documents in the provided order into a single PDF.
 */
export async function mergePdfs(sources: PdfSource[]): Promise<Uint8Array> {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new Error('At least one PDF is required to merge.');
  }

  const mergedDoc = await PDFDocument.create();

  for (let i = 0; i < sources.length; i += 1) {
    const bytes = toUint8Array(sources[i], `PDF input #${i + 1}`);
    const srcDoc = await PDFDocument.load(bytes, { updateMetadata: false });
    const indices = srcDoc.getPageIndices();

    if (indices.length > 0) {
      const copiedPages = await mergedDoc.copyPages(srcDoc, indices);
      for (const page of copiedPages) {
        mergedDoc.addPage(page);
      }
    }
  }

  return mergedDoc.save();
}

/**
 * Parse a single page endpoint token (positive integer or "end") within [1, totalPages].
 */
function parsePageEndpoint(value: string, totalPages: number, rawSegment: string): number {
  const trimmed = value.trim();
  if (/^end$/i.test(trimmed)) {
    return totalPages;
  }
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid page number "${trimmed}" in segment "${rawSegment}".`);
  }
  const pageNumber = Number.parseInt(trimmed, 10);
  if (pageNumber < 1 || pageNumber > totalPages) {
    throw new Error(
      `Page number ${pageNumber} is out of bounds (document has ${totalPages} page${totalPages === 1 ? '' : 's'}).`,
    );
  }
  return pageNumber;
}

/**
 * Parse a flexible page range string (e.g., "1-3, 5, 7-end") into validated ranges and
 * deduplicated 1-based page numbers preserving first-seen order.
 */
export function parsePageRanges(rangeText: string, totalPages: number): ParsedPageRanges {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error('Total page count must be a positive integer.');
  }

  const normalizedInput = (rangeText ?? '')
    .replace(/、/g, ',')
    .replace(/[–—－]/g, '-')
    .trim();

  if (!normalizedInput) {
    throw new Error('Page range cannot be empty.');
  }

  const rawSegments = normalizedInput.split(',');
  const ranges: PageRange[] = [];
  const pages: number[] = [];
  const seen = new Set<number>();

  for (const rawSegment of rawSegments) {
    const segment = rawSegment.trim();
    if (!segment) {
      throw new Error('Page range contains an empty segment.');
    }

    const parts = segment.split('-');
    if (parts.length > 2) {
      throw new Error(`Invalid page range segment "${segment}".`);
    }

    let start: number;
    let end: number;

    if (parts.length === 1) {
      start = parsePageEndpoint(parts[0], totalPages, segment);
      end = start;
    } else {
      const startToken = parts[0].trim();
      const endToken = parts[1].trim();
      if (!startToken || !endToken) {
        throw new Error(`Incomplete page range "${segment}". Expected format like "1-3" or "5-end".`);
      }
      start = parsePageEndpoint(startToken, totalPages, segment);
      end = parsePageEndpoint(endToken, totalPages, segment);
      if (start > end) {
        throw new Error(
          `Invalid page range "${segment}": start page (${start}) cannot be greater than end page (${end}).`,
        );
      }
    }

    ranges.push({ start, end });
    for (let page = start; page <= end; page += 1) {
      if (!seen.has(page)) {
        seen.add(page);
        pages.push(page);
      }
    }
  }

  return { ranges, pages };
}

/**
 * Helper to create a new PDF containing the given 1-based page numbers from an already loaded PDFDocument.
 */
async function buildSubDocument(srcDoc: PDFDocument, pageNumbers: number[]): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  const pageIndices = pageNumbers.map((pageNumber) => pageNumber - 1);
  const copiedPages = await outDoc.copyPages(srcDoc, pageIndices);
  for (const page of copiedPages) {
    outDoc.addPage(page);
  }
  return outDoc.save();
}

/**
 * Split a PDF into multiple PDFs according to a page range string (e.g., "1-3, 5, 7-end").
 * Each comma-separated range segment produces one output PDF.
 */
export async function splitPdfByRanges(
  source: PdfSource,
  rangeText: string,
  baseName?: string,
): Promise<SplitResultItem[]> {
  const bytes = toUint8Array(source);
  const srcDoc = await PDFDocument.load(bytes, { updateMetadata: false });
  const totalPages = srcDoc.getPageCount();

  if (totalPages === 0) {
    throw new Error('Source PDF has no pages.');
  }

  const { ranges } = parsePageRanges(rangeText, totalPages);
  const cleanBase = cleanBaseFilename(baseName);
  const usedFilenames = new Set<string>();
  const results: SplitResultItem[] = [];

  for (const range of ranges) {
    const pageNumbers: number[] = [];
    for (let page = range.start; page <= range.end; page += 1) {
      pageNumbers.push(page);
    }

    const splitBytes = await buildSubDocument(srcDoc, pageNumbers);
    const candidateName =
      range.start === range.end
        ? `${cleanBase}_p${range.start}.pdf`
        : `${cleanBase}_p${range.start}-${range.end}.pdf`;
    const filename = ensureUniqueFilename(candidateName, usedFilenames);

    results.push({
      filename,
      bytes: splitBytes,
      pageNumbers,
      pageCount: pageNumbers.length,
    });
  }

  return results;
}

/**
 * Split a PDF into consecutive chunks of at most `n` pages each.
 */
export async function splitPdfEveryN(
  source: PdfSource,
  n: number,
  baseName?: string,
): Promise<SplitResultItem[]> {
  if (!Number.isInteger(n) || n < 1) {
    throw new Error('Pages per split (n) must be a positive integer.');
  }

  const bytes = toUint8Array(source);
  const srcDoc = await PDFDocument.load(bytes, { updateMetadata: false });
  const totalPages = srcDoc.getPageCount();

  if (totalPages === 0) {
    throw new Error('Source PDF has no pages.');
  }

  const cleanBase = cleanBaseFilename(baseName);
  const results: SplitResultItem[] = [];

  for (let start = 1; start <= totalPages; start += n) {
    const end = Math.min(start + n - 1, totalPages);
    const pageNumbers: number[] = [];
    for (let page = start; page <= end; page += 1) {
      pageNumbers.push(page);
    }

    const splitBytes = await buildSubDocument(srcDoc, pageNumbers);
    const filename =
      start === end
        ? `${cleanBase}_p${start}.pdf`
        : `${cleanBase}_p${start}-${end}.pdf`;

    results.push({
      filename,
      bytes: splitBytes,
      pageNumbers,
      pageCount: pageNumbers.length,
    });
  }

  return results;
}

/**
 * Extract every page of a PDF as an individual single-page PDF.
 */
export async function splitPdfExtractAll(
  source: PdfSource,
  baseName?: string,
): Promise<SplitResultItem[]> {
  const bytes = toUint8Array(source);
  const srcDoc = await PDFDocument.load(bytes, { updateMetadata: false });
  const totalPages = srcDoc.getPageCount();

  if (totalPages === 0) {
    throw new Error('Source PDF has no pages.');
  }

  const cleanBase = cleanBaseFilename(baseName);
  const padWidth = String(totalPages).length;
  const results: SplitResultItem[] = [];

  for (let page = 1; page <= totalPages; page += 1) {
    const splitBytes = await buildSubDocument(srcDoc, [page]);
    const paddedPage = String(page).padStart(padWidth, '0');
    const filename = `${cleanBase}_page_${paddedPage}.pdf`;

    results.push({
      filename,
      bytes: splitBytes,
      pageNumbers: [page],
      pageCount: 1,
    });
  }

  return results;
}

/**
 * Reorganize a PDF by selecting, reordering, duplicating, deleting (by omission),
 * and/or rotating pages according to `specs`.
 */
export async function organizePdf(
  source: PdfSource,
  specs: OrganizePageSpec[],
): Promise<Uint8Array> {
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new Error('At least one page specification is required to organize a PDF.');
  }

  const bytes = toUint8Array(source);
  const srcDoc = await PDFDocument.load(bytes, { updateMetadata: false });
  const totalPages = srcDoc.getPageCount();

  for (const spec of specs) {
    if (
      !Number.isInteger(spec.sourcePageIndex) ||
      spec.sourcePageIndex < 0 ||
      spec.sourcePageIndex >= totalPages
    ) {
      throw new Error(
        `Page index ${spec.sourcePageIndex} is out of bounds (document has ${totalPages} page${totalPages === 1 ? '' : 's'}).`,
      );
    }

    if (spec.rotation !== undefined && !VALID_ROTATIONS.has(spec.rotation)) {
      throw new Error(
        `Invalid rotation angle ${String(spec.rotation)}. Allowed values are 0, 90, 180, or 270.`,
      );
    }
  }

  const outDoc = await PDFDocument.create();
  const sourceIndices = specs.map((spec) => spec.sourcePageIndex);
  const copiedPages = await outDoc.copyPages(srcDoc, sourceIndices);

  for (let i = 0; i < specs.length; i += 1) {
    const page = copiedPages[i];
    const additionalRotation = specs[i].rotation ?? 0;

    if (additionalRotation !== 0) {
      const existingAngle = page.getRotation().angle;
      const nextAngle = normalizeRotation(existingAngle + additionalRotation);
      page.setRotation(degrees(nextAngle));
    }

    outDoc.addPage(page);
  }

  return outDoc.save();
}

/**
 * Extract specific pages (by 0-based page indices) into a new PDF, preserving order.
 */
export async function extractPages(
  source: PdfSource,
  pageIndices: number[],
): Promise<Uint8Array> {
  if (!Array.isArray(pageIndices) || pageIndices.length === 0) {
    throw new Error('At least one page index is required to extract pages.');
  }

  const specs: OrganizePageSpec[] = pageIndices.map((sourcePageIndex) => ({
    sourcePageIndex,
  }));

  return organizePdf(source, specs);
}
