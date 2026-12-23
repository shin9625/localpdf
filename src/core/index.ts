/**
 * Central re-export barrel for LocalPDF core engines:
 * - `./mergeSplit` — inspection, merging, splitting, and page organization
 * - `./transform`  — watermarks, page numbers, metadata, scrubbing, and optimization
 * - `./convert`    — image/PDF conversion, thumbnail rendering, text extraction, and ZIP bundling
 */

export {
  inspectPdf,
  mergePdfs,
  parsePageRanges,
  splitPdfByRanges,
  splitPdfEveryN,
  splitPdfExtractAll,
  organizePdf,
  extractPages,
} from './mergeSplit';

export {
  addWatermark,
  addPageNumbers,
  readMetadata,
  updateMetadata,
  scrubMetadata,
  optimizePdf,
} from './transform';

export {
  imagesToPdf,
  renderPdfThumbnails,
  renderPdfToImages,
  extractTextFromPdf,
  createZipBlob,
  createZipBytes,
} from './convert';
