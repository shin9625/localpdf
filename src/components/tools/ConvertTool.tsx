import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Download,
  FileImage,
  FileText,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { createZipBlob, imagesToPdf, inspectPdf, renderPdfToImages } from '../../core';
import { useI18n } from '../../i18n/useI18n';
import type {
  ExportImageFormat,
  ImageInput,
  ImageMimeType,
  ImageOrientation,
  ImagePageSize,
  PdfDocumentInfo,
  RenderedPageImage,
  ZipEntry,
} from '../../types/pdf';
import { createOutputFilename, downloadBlob, downloadBytes } from '../../utils/download';
import { formatFileSize } from '../../utils/fileSize';
import { DropZone } from '../DropZone';
import { useToast } from '../Toast';

type ConvertTab = 'images-to-pdf' | 'pdf-to-images';

interface UploadedImageItem {
  id: string;
  file: File;
  name: string;
  size: number;
  mimeType: ImageMimeType;
  bytes: Uint8Array;
  previewUrl: string;
}

interface LoadedPdf {
  file: File;
  bytes: Uint8Array;
  info: PdfDocumentInfo;
}

const SCALE_PRESETS = [
  { scale: 1.0, dpi: 72, labelJa: '72 DPI（軽量）', labelEn: '72 DPI (Compact)' },
  { scale: 1.5, dpi: 108, labelJa: '108 DPI（標準）', labelEn: '108 DPI (Standard)' },
  { scale: 2.0, dpi: 144, labelJa: '144 DPI（高画質）', labelEn: '144 DPI (High)' },
  { scale: 3.0, dpi: 216, labelJa: '216 DPI（印刷向け）', labelEn: '216 DPI (Print)' },
];

const MARGIN_PRESETS = [0, 12, 24, 36, 48];

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const parts = dataUrl.split(',');
  const base64 = parts[1] ?? '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function detectImageMimeType(file: File): ImageMimeType | null {
  if (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')) {
    return 'image/png';
  }
  if (
    file.type === 'image/jpeg' ||
    file.name.toLowerCase().endsWith('.jpg') ||
    file.name.toLowerCase().endsWith('.jpeg')
  ) {
    return 'image/jpeg';
  }
  return null;
}

export function ConvertTool() {
  const { locale, t } = useI18n();
  const toast = useToast();

  const tr = useCallback(
    (key: string, ja: string, en: string, params?: Record<string, string | number>) => {
      const resolved = t(key, params);
      if (resolved !== key) return resolved;
      const fallback = locale === 'ja' ? ja : en;
      if (!params) return fallback;
      return Object.entries(params).reduce(
        (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
        fallback,
      );
    },
    [locale, t],
  );

  const [activeTab, setActiveTab] = useState<ConvertTab>('images-to-pdf');

  /* -------------------- Tab 1: Images -> PDF state -------------------- */
  const [images, setImages] = useState<UploadedImageItem[]>([]);
  const [pageSize, setPageSize] = useState<ImagePageSize>('A4');
  const [orientation, setOrientation] = useState<ImageOrientation>('auto');
  const [margin, setMargin] = useState<number>(24);
  const [isBuildingPdf, setIsBuildingPdf] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const imagesRef = useRef<UploadedImageItem[]>([]);
  imagesRef.current = images;

  useEffect(() => {
    return () => {
      for (const img of imagesRef.current) {
        URL.revokeObjectURL(img.previewUrl);
      }
    };
  }, []);

  const handleImagesSelected = useCallback(
    async (files: File[]) => {
      const added: UploadedImageItem[] = [];
      let skipped = 0;

      for (const file of files) {
        const mimeType = detectImageMimeType(file);
        if (!mimeType) {
          skipped += 1;
          continue;
        }
        try {
          const buffer = await file.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          const previewUrl = URL.createObjectURL(file);
          added.push({
            id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            file,
            name: file.name,
            size: file.size,
            mimeType,
            bytes,
            previewUrl,
          });
        } catch {
          skipped += 1;
        }
      }

      if (added.length > 0) {
        setImages((prev) => [...prev, ...added]);
      }
      if (skipped > 0) {
        toast.info(
          tr(
            'convert.skippedUnsupported',
            `PNG/JPEG以外の ${skipped} 件のファイルをスキップしました`,
            `Skipped ${skipped} unsupported file(s) (PNG/JPEG only)`,
            { count: skipped },
          ),
        );
      }
    },
    [toast, tr],
  );

  const handleMoveImage = (index: number, delta: -1 | 1) => {
    setImages((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleRemoveImage = (id: string) => {
    setImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleClearImages = () => {
    for (const img of images) {
      URL.revokeObjectURL(img.previewUrl);
    }
    setImages([]);
  };

  const handleDropReorder = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) {
      setDragIndex(null);
      setDragOverIndex(null);
      return;
    }
    setImages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handlePageSizeChange = (nextSize: ImagePageSize) => {
    setPageSize(nextSize);
    if (nextSize === 'Fit') {
      setMargin(0);
    } else if (margin === 0) {
      setMargin(24);
    }
  };

  const handleExportImagesToPdf = async () => {
    if (images.length === 0) return;
    setIsBuildingPdf(true);
    try {
      const inputs: ImageInput[] = images.map((item) => ({
        name: item.name,
        bytes: item.bytes.slice(),
        mimeType: item.mimeType,
      }));
      const pdfBytes = await imagesToPdf(inputs, {
        pageSize,
        orientation,
        margin,
      });
      const baseName = images.length === 1 ? images[0].name : 'images';
      const outputName = createOutputFilename(baseName, 'converted', 'pdf');
      downloadBytes(pdfBytes, outputName);
      toast.success(
        tr(
          'convert.imagesToPdfSuccess',
          `${images.length}枚の画像から「${outputName}」を作成しました`,
          `Created "${outputName}" from ${images.length} image(s)`,
          { count: images.length, filename: outputName },
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(
        tr(
          'convert.imagesToPdfError',
          `PDF変換に失敗しました: ${msg}`,
          `Failed to convert images to PDF: ${msg}`,
        ),
      );
    } finally {
      setIsBuildingPdf(false);
    }
  };

  /* -------------------- Tab 2: PDF -> Images state -------------------- */
  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [imageFormat, setImageFormat] = useState<ExportImageFormat>('png');
  const [renderScale, setRenderScale] = useState<number>(2.0);
  const [jpegQuality, setJpegQuality] = useState<number>(0.92);
  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState<{ current: number; total: number } | null>(
    null,
  );
  const [renderedImages, setRenderedImages] = useState<RenderedPageImage[]>([]);
  const [isZipping, setIsZipping] = useState(false);

  const handlePdfSelected = useCallback(
    async (files: File[]) => {
      const file = files[0];
      if (!file) return;
      setIsLoadingPdf(true);
      setRenderedImages([]);
      setRenderProgress(null);
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const info = await inspectPdf(bytes.slice());
        setPdf({ file, bytes, info });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(
          tr(
            'convert.pdfLoadError',
            `PDFの読み込みに失敗しました: ${msg}`,
            `Failed to load PDF: ${msg}`,
          ),
        );
      } finally {
        setIsLoadingPdf(false);
      }
    },
    [toast, tr],
  );

  const handleRenderPdfToImages = async () => {
    if (!pdf) return;
    setIsRendering(true);
    setRenderedImages([]);
    setRenderProgress({ current: 0, total: pdf.info.pageCount });
    try {
      const prefix = pdf.file.name.replace(/\.pdf$/i, '') || 'page';
      const results = await renderPdfToImages(pdf.bytes.slice(), {
        format: imageFormat,
        scale: renderScale,
        quality: jpegQuality,
        filenamePrefix: prefix,
        onProgress: (current, total) => {
          setRenderProgress({ current, total });
        },
      });
      setRenderedImages(results);
      toast.success(
        tr(
          'convert.renderSuccess',
          `${results.length}ページを画像に変換しました`,
          `Rendered ${results.length} page(s) to images`,
          { count: results.length },
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(
        tr(
          'convert.renderError',
          `画像変換に失敗しました: ${msg}`,
          `Failed to render PDF to images: ${msg}`,
        ),
      );
    } finally {
      setIsRendering(false);
    }
  };

  const handleDownloadSingleImage = (item: RenderedPageImage) => {
    if (item.blob) {
      downloadBlob(item.blob, item.filename);
      return;
    }
    const bytes = dataUrlToUint8Array(item.dataUrl);
    downloadBytes(bytes, item.filename, item.mimeType);
  };

  const handleDownloadAllZip = async () => {
    if (!pdf || renderedImages.length === 0) return;
    setIsZipping(true);
    try {
      const entries: ZipEntry[] = renderedImages.map((img) => ({
        filename: img.filename,
        data: img.blob ?? dataUrlToUint8Array(img.dataUrl),
      }));
      const zipBlob = await createZipBlob(entries);
      const zipName = createOutputFilename(pdf.file.name, 'images', 'zip');
      downloadBlob(zipBlob, zipName);
      toast.success(
        tr(
          'convert.zipSuccess',
          `全${renderedImages.length}枚の画像を「${zipName}」として保存しました`,
          `Downloaded all ${renderedImages.length} images as "${zipName}"`,
          { count: renderedImages.length, filename: zipName },
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(
        tr(
          'convert.zipError',
          `ZIP作成に失敗しました: ${msg}`,
          `Failed to create ZIP archive: ${msg}`,
        ),
      );
    } finally {
      setIsZipping(false);
    }
  };

  const progressPercent =
    renderProgress && renderProgress.total > 0
      ? Math.round((renderProgress.current / renderProgress.total) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Mode Tabs */}
      <div
        role="tablist"
        aria-label={tr('convert.modeTabs', '変換モード切替', 'Conversion mode')}
        className="inline-flex w-full rounded-2xl border border-slate-200 bg-slate-100/80 p-1 sm:w-auto dark:border-slate-800 dark:bg-slate-950"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'images-to-pdf'}
          onClick={() => setActiveTab('images-to-pdf')}
          className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition sm:flex-initial ${
            activeTab === 'images-to-pdf'
              ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-400'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <ImageIcon className="h-4 w-4" />
          {tr('convert.tab.imagesToPdf', '画像 → PDF', 'Images → PDF')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'pdf-to-images'}
          onClick={() => setActiveTab('pdf-to-images')}
          className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition sm:flex-initial ${
            activeTab === 'pdf-to-images'
              ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-400'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Layers className="h-4 w-4" />
          {tr('convert.tab.pdfToImages', 'PDF → 画像', 'PDF → Images')}
        </button>
      </div>

      {/* ==================== TAB 1: IMAGES -> PDF ==================== */}
      {activeTab === 'images-to-pdf' && (
        <div className="space-y-6">
          <DropZone
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            multiple={true}
            compact={images.length > 0}
            onFilesSelected={handleImagesSelected}
            title={
              images.length > 0
                ? tr('convert.addMoreImages', '画像を追加ドロップまたは選択', 'Drop or select more images')
                : tr('dropzone.titleImages', '画像ファイル（PNG / JPEG）をドラッグ＆ドロップ', 'Drag & drop images (PNG / JPEG) here')
            }
            subtitle={tr('dropzone.subtitle', 'またはクリックしてファイルを選択', 'or click to browse from your device')}
            hint={tr('dropzone.hintImages', 'PNG / JPEG に対応・ブラウザ内のみで処理されます', 'PNG & JPEG supported — processed locally in your browser')}
          />

          {images.length > 0 && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Reorderable Image List */}
              <div className="space-y-3 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {tr(
                      'convert.selectedImagesCount',
                      `選択中の画像（${images.length}枚）`,
                      `Selected Images (${images.length})`,
                      { count: images.length },
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={handleClearImages}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {tr('common.clearAll', 'すべてクリア', 'Clear all')}
                  </button>
                </div>

                <ul className="space-y-2">
                  {images.map((item, idx) => (
                    <li
                      key={item.id}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverIndex(idx);
                      }}
                      onDragLeave={() => {
                        if (dragOverIndex === idx) setDragOverIndex(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropReorder(idx);
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`flex items-center gap-3 rounded-xl border bg-white p-2.5 shadow-sm transition dark:bg-slate-900 ${
                        dragOverIndex === idx
                          ? 'border-indigo-500 ring-2 ring-indigo-500/25'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <span
                        className="cursor-grab text-slate-400 active:cursor-grabbing dark:text-slate-500"
                        title={tr('convert.dragToReorder', 'ドラッグして並べ替え', 'Drag to reorder')}
                      >
                        <GripVertical className="h-4 w-4" />
                      </span>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {idx + 1}
                      </span>
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-cover dark:border-slate-700 dark:bg-slate-950"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {item.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatFileSize(item.size)} · {item.mimeType === 'image/png' ? 'PNG' : 'JPEG'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMoveImage(idx, -1)}
                          disabled={idx === 0}
                          aria-label={tr('common.moveUp', '上へ移動', 'Move up')}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveImage(idx, 1)}
                          disabled={idx === images.length - 1}
                          aria-label={tr('common.moveDown', '下へ移動', 'Move down')}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(item.id)}
                          aria-label={tr('common.remove', '削除', 'Remove')}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {/* PDF Page Settings Panel */}
              <div className="lg:col-span-5">
                <div className="sticky top-6 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {tr('convert.pdfSettings', '出力PDF設定', 'PDF Layout Settings')}
                  </h3>

                  {/* Page Size */}
                  <div className="space-y-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {tr('convert.pageSize', 'ページサイズ', 'Page Size')}
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {(['A4', 'Letter', 'Fit'] as ImagePageSize[]).map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => handlePageSizeChange(size)}
                          className={`cursor-pointer rounded-xl border px-3 py-2 text-xs font-medium transition ${
                            pageSize === size
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {size === 'Fit'
                            ? tr('convert.pageSize.Fit', '画像サイズに合わせる', 'Fit to Image')
                            : size}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Orientation */}
                  <div className="space-y-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {tr('convert.orientation', 'ページの向き', 'Orientation')}
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'auto', ja: '自動', en: 'Auto' },
                          { id: 'portrait', ja: '縦向き', en: 'Portrait' },
                          { id: 'landscape', ja: '横向き', en: 'Landscape' },
                        ] as { id: ImageOrientation; ja: string; en: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={pageSize === 'Fit'}
                          onClick={() => setOrientation(opt.id)}
                          className={`cursor-pointer rounded-xl border px-3 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                            orientation === opt.id
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {tr(`convert.orientation.${opt.id}`, opt.ja, opt.en)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Margin */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="convert-margin"
                        className="text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        {tr('convert.margin', '余白（pt）', 'Margin (pt)')}
                      </label>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {margin} pt
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {MARGIN_PRESETS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMargin(m)}
                          className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-xs transition ${
                            margin === m
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {m === 0 ? tr('convert.marginNone', 'なし', 'None') : `${m}pt`}
                        </button>
                      ))}
                    </div>
                    <input
                      id="convert-margin"
                      type="range"
                      min={0}
                      max={72}
                      step={4}
                      value={margin}
                      onChange={(e) => setMargin(Number(e.target.value))}
                      className="h-2 w-full cursor-pointer accent-indigo-600"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleExportImagesToPdf}
                    disabled={isBuildingPdf || images.length === 0}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-indigo-400 dark:disabled:bg-indigo-800"
                  >
                    {isBuildingPdf ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {tr('common.processing', '処理中...', 'Processing...')}
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4" />
                        {tr('convert.imagesToPdfAction', 'PDFを作成してダウンロード', 'Create & Download PDF')}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: PDF -> IMAGES ==================== */}
      {activeTab === 'pdf-to-images' && (
        <div className="space-y-6">
          {!pdf ? (
            <DropZone
              accept=".pdf,application/pdf"
              multiple={false}
              disabled={isLoadingPdf}
              onFilesSelected={handlePdfSelected}
              title={tr('dropzone.titlePdf', 'PDFファイルをここにドラッグ＆ドロップ', 'Drag & drop a PDF file here')}
              subtitle={tr('dropzone.subtitle', 'またはクリックしてファイルを選択', 'or click to browse from your device')}
              hint={tr('dropzone.hintPdf', 'PDF形式に対応・ブラウザ内のみで処理されます', 'PDF files only — processed locally in your browser')}
            />
          ) : (
            <>
              {/* Loaded PDF Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {pdf.file.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatFileSize(pdf.file.size)} ·{' '}
                      {tr('common.pages', `${pdf.info.pageCount} ページ`, `${pdf.info.pageCount} pages`, {
                        count: pdf.info.pageCount,
                      })}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPdf(null);
                    setRenderedImages([]);
                    setRenderProgress(null);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs ring-1 ring-slate-200 transition hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                  {tr('common.changeFile', '別のファイルを選択', 'Choose Another File')}
                </button>
              </div>

              {/* Render Options Card */}
              <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  {/* Output Format */}
                  <div className="space-y-2">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      {tr('convert.format', '画像形式', 'Image Format')}
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['png', 'jpeg'] as ExportImageFormat[]).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setImageFormat(fmt)}
                          className={`cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold uppercase transition ${
                            imageFormat === fmt
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {fmt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* DPI / Scale Selector */}
                  <div className="space-y-2 md:col-span-2">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      {tr('convert.quality', '解像度（DPI）', 'Resolution (DPI)')}
                    </span>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {SCALE_PRESETS.map((preset) => (
                        <button
                          key={preset.scale}
                          type="button"
                          onClick={() => setRenderScale(preset.scale)}
                          className={`cursor-pointer rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                            renderScale === preset.scale
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {locale === 'ja' ? preset.labelJa : preset.labelEn}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* JPEG Quality Slider */}
                {imageFormat === 'jpeg' && (
                  <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="jpeg-quality"
                        className="text-sm font-medium text-slate-700 dark:text-slate-200"
                      >
                        {tr('convert.jpegQuality', 'JPEG品質', 'JPEG Quality')}
                      </label>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {Math.round(jpegQuality * 100)}%
                      </span>
                    </div>
                    <input
                      id="jpeg-quality"
                      type="range"
                      min={0.5}
                      max={1.0}
                      step={0.02}
                      value={jpegQuality}
                      onChange={(e) => setJpegQuality(Number(e.target.value))}
                      className="h-2 w-full cursor-pointer accent-indigo-600"
                    />
                  </div>
                )}

                {/* Progress Bar */}
                {isRendering && renderProgress && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        {tr(
                          'common.progress',
                          `${renderProgress.current} / ${renderProgress.total} ページ処理中...`,
                          `Processing page ${renderProgress.current} of ${renderProgress.total}...`,
                          { current: renderProgress.current, total: renderProgress.total },
                        )}
                      </span>
                      <span className="font-mono font-medium">{progressPercent}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all duration-200"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleRenderPdfToImages}
                    disabled={isRendering}
                    className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-indigo-400 dark:disabled:bg-indigo-800"
                  >
                    {isRendering ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {tr('common.processing', '処理中...', 'Processing...')}
                      </>
                    ) : (
                      <>
                        <FileImage className="h-4 w-4" />
                        {tr('convert.renderAction', '画像に変換', 'Convert to Images')}
                      </>
                    )}
                  </button>

                  {renderedImages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadAllZip}
                      disabled={isZipping}
                      className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400"
                    >
                      {isZipping ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {tr('common.processing', '処理中...', 'Processing...')}
                        </>
                      ) : (
                        <>
                          <Archive className="h-4 w-4" />
                          {tr('common.downloadZip', 'ZIPでダウンロード', 'Download as ZIP')} ({renderedImages.length})
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Preview Gallery */}
              {renderedImages.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {tr(
                      'convert.galleryTitle',
                      `変換結果（${renderedImages.length}枚）`,
                      `Converted Images (${renderedImages.length})`,
                      { count: renderedImages.length },
                    )}
                  </h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {renderedImages.map((img) => (
                      <div
                        key={img.pageNumber}
                        className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-indigo-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/40"
                      >
                        <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-slate-100 p-3 dark:bg-slate-950">
                          <img
                            src={img.dataUrl}
                            alt={`Page ${img.pageNumber}`}
                            className="max-h-full max-w-full rounded object-contain shadow-sm"
                          />
                          <span className="absolute top-2.5 left-2.5 rounded-lg bg-slate-900/75 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                            P.{img.pageNumber}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                              {img.filename}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {img.width} × {img.height} px
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDownloadSingleImage(img)}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-indigo-600 hover:text-white dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-indigo-600 dark:hover:text-white"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {tr('common.save', '保存', 'Save')}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
