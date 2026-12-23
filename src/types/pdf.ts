/**
 * Shared TypeScript contracts for LocalPDF.
 *
 * All core engines, hooks, utilities, and UI components build against these types.
 */

/** Binary PDF input accepted by all core functions */
export type PdfSource = Uint8Array | ArrayBuffer;

/** Supported tool identifiers */
export type ToolId =
  | 'merge'
  | 'split'
  | 'organize'
  | 'watermark'
  | 'page-numbers'
  | 'metadata'
  | 'convert'
  | 'extract-text';

/** Sidebar navigation group */
export type ToolGroup = 'organize' | 'edit' | 'convert';

export interface ToolDefinition {
  id: ToolId;
  group: ToolGroup;
  titleKey: string;
  descriptionKey: string;
}

/* -------------------------------------------------------------------------- */
/* i18n & Toast & Shared UI Contracts                                         */
/* -------------------------------------------------------------------------- */

export type Locale = 'ja' | 'en';

export type TranslationParams = Record<string, string | number>;

export interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (key: string, params?: TranslationParams) => string;
}

export type ToastType = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
}

export interface ToastContextValue {
  toasts: ToastItem[];
  addToast: (type: ToastType, message: string, duration?: number) => string;
  removeToast: (id: string) => void;
  success: (message: string, duration?: number) => string;
  error: (message: string, duration?: number) => string;
  info: (message: string, duration?: number) => string;
}

export interface DropZoneProps {
  /** Comma-separated MIME types or file extensions, e.g. ".pdf,application/pdf" */
  accept: string;
  multiple?: boolean;
  onFilesSelected: (files: File[]) => void;
  title?: string;
  subtitle?: string;
  hint?: string;
  disabled?: boolean;
  compact?: boolean;
  maxFileSizeBytes?: number;
  className?: string;
}

export interface KeyboardShortcut {
  key: string;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  handler: (event: KeyboardEvent) => void;
  description?: string;
  enabled?: boolean;
}

/* -------------------------------------------------------------------------- */
/* PDF Inspection, Files & Page Organization                                  */
/* -------------------------------------------------------------------------- */

export type RotationAngle = 0 | 90 | 180 | 270;

export interface PdfPageInfo {
  /** 1-based page number */
  pageNumber: number;
  /** 0-based page index */
  pageIndex: number;
  width: number;
  height: number;
  rotation: RotationAngle;
}

export interface PdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string[];
  creator: string;
  producer: string;
  creationDate?: Date;
  modificationDate?: Date;
}

export interface PdfMetadataUpdate {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string[];
  creator?: string;
  producer?: string;
}

export interface PdfDocumentInfo {
  pageCount: number;
  fileSize: number;
  pages: PdfPageInfo[];
  metadata: PdfMetadata;
}

export interface PdfFileItem {
  id: string;
  file: File;
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

export interface PageDescriptor {
  /** Stable unique ID for React keys and drag-and-drop */
  id: string;
  /** 0-based index in the source PDF */
  sourcePageIndex: number;
  /** 1-based page number in the source PDF */
  originalPageNumber: number;
  /** Additional clockwise rotation applied (0, 90, 180, 270) */
  rotation: RotationAngle;
  /** Selection state for extract/delete actions */
  selected: boolean;
  /** Optional rendered thumbnail data URL */
  thumbnailUrl?: string;
}

export interface PageRange {
  /** 1-based inclusive start page */
  start: number;
  /** 1-based inclusive end page */
  end: number;
}

export interface ParsedPageRanges {
  ranges: PageRange[];
  /** 1-based deduplicated page numbers in order */
  pages: number[];
}

export type SplitMode = 'ranges' | 'everyN' | 'extractAll';

export interface SplitResultItem {
  filename: string;
  bytes: Uint8Array;
  /** 1-based page numbers included in this split PDF */
  pageNumbers: number[];
  pageCount: number;
}

export interface OrganizePageSpec {
  /** 0-based index in the source PDF */
  sourcePageIndex: number;
  /** Additional clockwise rotation in degrees */
  rotation?: RotationAngle;
}

/* -------------------------------------------------------------------------- */
/* PDF Transform: Watermark, Page Numbers, Metadata & Optimization            */
/* -------------------------------------------------------------------------- */

export type WatermarkLayout = 'diagonal' | 'center' | 'tiled';

export interface WatermarkOptions {
  text: string;
  layout?: WatermarkLayout;
  /** Opacity from 0.0 to 1.0 (default 0.25) */
  opacity?: number;
  /** Font size in points (default 48) */
  fontSize?: number;
  /** Counter-clockwise rotation angle in degrees (default 45 for diagonal/tiled, 0 for center) */
  rotation?: number;
  /** Hex color string, e.g. "#64748b" */
  color?: string;
  /** Optional 0-based page indices (default: all pages) */
  pageIndices?: number[];
}

export type PageNumberPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface PageNumberOptions {
  position?: PageNumberPosition;
  /** Format template supporting {page} and {total}, e.g. "{page} / {total}" */
  format?: string;
  /** Starting page number (default 1) */
  startNumber?: number;
  /** Margin from page edge in points (default 28) */
  margin?: number;
  /** Font size in points (default 11) */
  fontSize?: number;
  /** Opacity from 0.0 to 1.0 (default 0.85) */
  opacity?: number;
  /** Skip numbering page 1 (cover page) */
  skipFirstPage?: boolean;
  /** Hex color string, e.g. "#334155" */
  color?: string;
}

export interface OptimizeResult {
  bytes: Uint8Array;
  originalSize: number;
  optimizedSize: number;
  savedBytes: number;
  savedPercent: number;
}

/* -------------------------------------------------------------------------- */
/* PDF Conversion, Thumbnail Rendering, Text Extraction & ZIP                 */
/* -------------------------------------------------------------------------- */

export type ImageMimeType = 'image/png' | 'image/jpeg';

export interface ImageInput {
  name: string;
  bytes: Uint8Array;
  mimeType: ImageMimeType;
}

export type ImagePageSize = 'A4' | 'Letter' | 'Fit';
export type ImageOrientation = 'portrait' | 'landscape' | 'auto';

export interface ImagesToPdfOptions {
  pageSize?: ImagePageSize;
  orientation?: ImageOrientation;
  /** Margin in PDF points (default 24; 0 for 'Fit' unless specified) */
  margin?: number;
}

export type ExportImageFormat = 'png' | 'jpeg';

export interface PdfToImagesOptions {
  format?: ExportImageFormat;
  /** Render scale (1.0 ≈ 72 DPI, 2.0 ≈ 144 DPI, 3.0 ≈ 216 DPI; default 2.0) */
  scale?: number;
  /** JPEG quality from 0.1 to 1.0 (default 0.92) */
  quality?: number;
  /** Optional 1-based page numbers to render (default: all pages) */
  pageNumbers?: number[];
  /** Optional output filename prefix (default "page") */
  filenamePrefix?: string;
  /** Optional progress callback */
  onProgress?: (current: number, total: number) => void;
}

export interface RenderThumbnailsOptions {
  /** Thumbnail render scale (default 0.4) */
  scale?: number;
  /** Optional 1-based page numbers to render (default: all pages) */
  pageNumbers?: number[];
  /** Optional callback fired as each page thumbnail finishes rendering */
  onPageRendered?: (pageNumber: number, dataUrl: string) => void;
}

export interface RenderedPageImage {
  /** 1-based page number */
  pageNumber: number;
  dataUrl: string;
  blob?: Blob;
  width: number;
  height: number;
  filename: string;
  mimeType: ImageMimeType;
}

export interface ExtractedPageText {
  /** 1-based page number */
  pageNumber: number;
  text: string;
}

export interface ExtractTextOptions {
  onProgress?: (current: number, total: number) => void;
}

export interface ExtractTextResult {
  pages: ExtractedPageText[];
  fullText: string;
  markdown: string;
  totalCharacters: number;
}

export interface ZipEntry {
  filename: string;
  data: Uint8Array | Blob | string;
}
