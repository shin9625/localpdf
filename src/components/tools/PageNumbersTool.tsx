import { useCallback, useMemo, useState } from 'react';
import {
  Download,
  FileText,
  Loader2,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { addPageNumbers, inspectPdf } from '../../core';
import { useI18n } from '../../i18n/useI18n';
import type {
  PageNumberOptions,
  PageNumberPosition,
  PdfDocumentInfo,
} from '../../types/pdf';
import { createOutputFilename, downloadBytes } from '../../utils/download';
import { formatFileSize } from '../../utils/fileSize';
import { DropZone } from '../DropZone';
import { useToast } from '../Toast';

interface LoadedPdf {
  file: File;
  bytes: Uint8Array;
  info: PdfDocumentInfo;
}

const FORMAT_PRESETS = [
  { value: '{page} / {total}', sample: '1 / 12' },
  { value: '{page}', sample: '1' },
  { value: '- {page} -', sample: '- 1 -' },
  { value: 'Page {page} of {total}', sample: 'Page 1 of 12' },
];

const COLOR_PRESETS = ['#334155', '#0f172a', '#64748b', '#4f46e5', '#1d4ed8'];

const POSITION_GRID: { id: PageNumberPosition; row: 'top' | 'bottom'; col: 'left' | 'center' | 'right' }[] = [
  { id: 'top-left', row: 'top', col: 'left' },
  { id: 'top-center', row: 'top', col: 'center' },
  { id: 'top-right', row: 'top', col: 'right' },
  { id: 'bottom-left', row: 'bottom', col: 'left' },
  { id: 'bottom-center', row: 'bottom', col: 'center' },
  { id: 'bottom-right', row: 'bottom', col: 'right' },
];

export function PageNumbersTool() {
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

  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const [position, setPosition] = useState<PageNumberPosition>('bottom-center');
  const [format, setFormat] = useState('{page} / {total}');
  const [startNumber, setStartNumber] = useState(1);
  const [skipFirstPage, setSkipFirstPage] = useState(false);
  const [fontSize, setFontSize] = useState(11);
  const [margin, setMargin] = useState(28);
  const [color, setColor] = useState('#334155');
  const [previewPageIndex, setPreviewPageIndex] = useState<0 | 1>(0);

  const handleFilesSelected = useCallback(
    async (files: File[]) => {
      const file = files[0];
      if (!file) return;
      setIsLoadingFile(true);
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const info = await inspectPdf(bytes.slice());
        setPdf({ file, bytes, info });
        setPreviewPageIndex(0);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(
          tr(
            'errors.loadPdf',
            `PDFの読み込みに失敗しました: ${msg}`,
            `Failed to load PDF: ${msg}`,
          ),
        );
      } finally {
        setIsLoadingFile(false);
      }
    },
    [toast, tr],
  );

  const handleExport = async () => {
    if (!pdf) return;
    setIsExporting(true);
    try {
      const options: PageNumberOptions = {
        position,
        format: format.trim() || '{page} / {total}',
        startNumber,
        skipFirstPage,
        fontSize,
        margin,
        color,
      };
      const resultBytes = await addPageNumbers(pdf.bytes.slice(), options);
      const outputName = createOutputFilename(pdf.file.name, 'numbered', 'pdf');
      downloadBytes(resultBytes, outputName);
      toast.success(
        tr(
          'pageNumbers.success',
          'ページ番号を追加してダウンロードしました',
          'Page numbers added and downloaded',
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(tr('errors.generic', `処理中にエラーが発生しました: ${msg}`, `An error occurred: ${msg}`, { message: msg }));
    } finally {
      setIsExporting(false);
    }
  };

  const positionLabel = (pos: PageNumberPosition) => {
    const map: Record<PageNumberPosition, [string, string]> = {
      'top-left': ['左上', 'Top Left'],
      'top-center': ['中央上', 'Top Center'],
      'top-right': ['右上', 'Top Right'],
      'bottom-left': ['左下', 'Bottom Left'],
      'bottom-center': ['中央下', 'Bottom Center'],
      'bottom-right': ['右下', 'Bottom Right'],
    };
    const [ja, en] = map[pos];
    return tr(`pageNumbers.pos.${pos}`, ja, en);
  };

  const totalPages = pdf?.info.pageCount ?? 10;
  const effectivePreviewIndex = totalPages <= 1 ? 0 : previewPageIndex;
  const isPreviewSkipped = skipFirstPage && effectivePreviewIndex === 0;

  const formattedPreviewLabel = useMemo(() => {
    const numberedTotal = skipFirstPage ? Math.max(1, totalPages - 1) : totalPages;
    const displayPageNum = skipFirstPage
      ? startNumber + Math.max(0, effectivePreviewIndex - 1)
      : startNumber + effectivePreviewIndex;
    const totalDisplay = startNumber + numberedTotal - 1;
    const template = format.trim() || '{page} / {total}';
    return template
      .replaceAll('{page}', String(displayPageNum))
      .replaceAll('{total}', String(totalDisplay));
  }, [effectivePreviewIndex, format, skipFirstPage, startNumber, totalPages]);

  const previewPositionClasses = useMemo(() => {
    const vertical = position.startsWith('top') ? 'top-3' : 'bottom-3';
    const horizontal = position.endsWith('left')
      ? 'left-4 text-left'
      : position.endsWith('right')
        ? 'right-4 text-right'
        : 'left-1/2 -translate-x-1/2 text-center';
    return `${vertical} ${horizontal}`;
  }, [position]);

  return (
    <div className="space-y-6">
      {!pdf ? (
        <DropZone
          accept=".pdf,application/pdf"
          multiple={false}
          onFilesSelected={handleFilesSelected}
          disabled={isLoadingFile}
          title={tr('dropzone.titlePdf', 'PDFファイルをここにドラッグ＆ドロップ', 'Drag & drop a PDF file here')}
          subtitle={tr('dropzone.subtitle', 'またはクリックしてファイルを選択', 'or click to browse from your device')}
          hint={tr('dropzone.hintPdf', 'PDF形式に対応・ブラウザ内のみで処理されます', 'PDF files only — processed locally in your browser')}
        />
      ) : (
        <>
          {/* File Info Bar */}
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
              onClick={() => setPdf(null)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs ring-1 ring-slate-200 transition hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              {tr('common.changeFile', '別のファイルを選択', 'Choose Another File')}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Controls */}
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              {/* 6-Point Position Grid */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {tr('pageNumbers.positionLabel', '配置位置（6ポイント）', 'Position (6-Point Grid)')}
                  </span>
                  <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                    {positionLabel(position)}
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="grid grid-cols-3 gap-2">
                    {POSITION_GRID.slice(0, 3).map((cell) => {
                      const active = position === cell.id;
                      return (
                        <button
                          key={cell.id}
                          type="button"
                          onClick={() => setPosition(cell.id)}
                          className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border px-2.5 py-2.5 text-xs font-medium transition ${
                            active
                              ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-500/50'
                          }`}
                        >
                          {positionLabel(cell.id)}
                        </button>
                      );
                    })}
                  </div>
                  <div className="my-2.5 flex items-center justify-center rounded-lg border border-dashed border-slate-200 py-3 text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
                    {tr('pageNumbers.pageBodyArea', 'ページ本文エリア', 'Document content area')}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {POSITION_GRID.slice(3, 6).map((cell) => {
                      const active = position === cell.id;
                      return (
                        <button
                          key={cell.id}
                          type="button"
                          onClick={() => setPosition(cell.id)}
                          className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border px-2.5 py-2.5 text-xs font-medium transition ${
                            active
                              ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-500/50'
                          }`}
                        >
                          {positionLabel(cell.id)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Format Preset + Custom Input */}
              <div className="space-y-2">
                <label
                  htmlFor="page-number-format"
                  className="text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  {tr('pageNumbers.formatLabel', '表示フォーマット', 'Number Format')}
                </label>
                <div className="flex flex-wrap gap-2">
                  {FORMAT_PRESETS.map((preset) => {
                    const active = format === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => setFormat(preset.value)}
                        className={`cursor-pointer rounded-xl border px-3 py-1.5 font-mono text-xs font-medium transition ${
                          active
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {preset.value}
                      </button>
                    );
                  })}
                </div>
                <input
                  id="page-number-format"
                  type="text"
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'pageNumbers.formatHint',
                    '{page} は現在のページ番号、{total} は総ページ数に置換されます',
                    'Use {page} for current page number and {total} for total page count',
                  )}
                </p>
              </div>

              {/* Start Number & Skip Cover Page */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="page-number-start"
                    className="text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    {tr('pageNumbers.startNumberLabel', '開始番号', 'Start Number')}
                  </label>
                  <input
                    id="page-number-start"
                    type="number"
                    min={0}
                    max={9999}
                    value={startNumber}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setStartNumber(Number.isNaN(val) ? 1 : Math.max(0, val));
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="pr-3">
                    <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      {tr('pageNumbers.skipFirstPage', '1ページ目（表紙）をスキップ', 'Skip first page (cover)')}
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {tr('pageNumbers.skipFirstDesc', '1ページ目には番号を振らない', 'Omit number on page 1')}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={skipFirstPage}
                    onClick={() => {
                      const next = !skipFirstPage;
                      setSkipFirstPage(next);
                      if (next && totalPages > 1) {
                        setPreviewPageIndex(1);
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      skipFirstPage ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                        skipFirstPage ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Font Size & Margin */}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="page-number-fontsize"
                      className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                      {tr('pageNumbers.fontSizeLabel', '文字サイズ', 'Font Size')}
                    </label>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {fontSize} pt
                    </span>
                  </div>
                  <input
                    id="page-number-fontsize"
                    type="range"
                    min={8}
                    max={36}
                    step={1}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-indigo-600"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="page-number-margin"
                      className="text-sm font-medium text-slate-700 dark:text-slate-200"
                    >
                      {tr('pageNumbers.marginLabel', '余白（pt）', 'Margin (pt)')}
                    </label>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {margin} pt
                    </span>
                  </div>
                  <input
                    id="page-number-margin"
                    type="range"
                    min={12}
                    max={72}
                    step={2}
                    value={margin}
                    onChange={(e) => setMargin(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-indigo-600"
                  />
                </div>
              </div>

              {/* Color Picker */}
              <div className="space-y-2">
                <label
                  htmlFor="page-number-color"
                  className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  <Palette className="h-4 w-4 text-slate-400" />
                  {tr('pageNumbers.colorLabel', '文字色', 'Color')}
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                    <input
                      id="page-number-color"
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-xs uppercase text-slate-700 dark:text-slate-300">
                      {color}
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {COLOR_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setColor(hex)}
                        aria-label={hex}
                        className={`h-6 w-6 cursor-pointer rounded-full border-2 transition ${
                          color.toLowerCase() === hex
                            ? 'scale-110 border-indigo-600 dark:border-indigo-400'
                            : 'border-white shadow-sm hover:scale-105 dark:border-slate-800'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setPosition('bottom-center');
                    setFormat('{page} / {total}');
                    setStartNumber(1);
                    setSkipFirstPage(false);
                    setFontSize(11);
                    setMargin(28);
                    setColor('#334155');
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {tr('common.reset', 'リセット', 'Reset')}
                </button>
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={isExporting}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-indigo-400 dark:disabled:bg-indigo-800"
                >
                  {isExporting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {tr('common.processing', '処理中...', 'Processing...')}
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" />
                      {tr('pageNumbers.action', 'ページ番号を追加してダウンロード', 'Add Page Numbers & Download')}
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Live Preview Card */}
            <div className="lg:col-span-5">
              <div className="sticky top-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {tr('pageNumbers.previewTitle', '配置プレビュー', 'Layout Preview')}
                  </span>
                  {totalPages > 1 && (
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setPreviewPageIndex(0)}
                        className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition ${
                          effectivePreviewIndex === 0
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        P.1
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewPageIndex(1)}
                        className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition ${
                          effectivePreviewIndex === 1
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        P.2
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-center rounded-xl bg-slate-100/90 p-5 dark:bg-slate-950/70">
                  <div className="relative aspect-[595/842] w-full max-w-[270px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
                    {/* Skeleton Page Body */}
                    <div className="pointer-events-none flex h-full flex-col justify-center gap-3 px-6 py-10 select-none">
                      <div className="h-3 w-1/2 rounded bg-slate-200" />
                      <div className="space-y-1.5">
                        <div className="h-2 w-full rounded bg-slate-100" />
                        <div className="h-2 w-11/12 rounded bg-slate-100" />
                        <div className="h-2 w-4/5 rounded bg-slate-100" />
                      </div>
                      <div className="space-y-1.5 pt-2">
                        <div className="h-2 w-full rounded bg-slate-100" />
                        <div className="h-2 w-9/12 rounded bg-slate-100" />
                        <div className="h-2 w-full rounded bg-slate-100" />
                      </div>
                    </div>

                    {/* Page Number Indicator */}
                    {isPreviewSkipped ? (
                      <div className="absolute inset-x-4 bottom-3 text-center">
                        <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-medium text-amber-800">
                          {tr('pageNumbers.coverSkippedBadge', '表紙（スキップ）', 'Cover page (skipped)')}
                        </span>
                      </div>
                    ) : (
                      <span
                        className={`absolute whitespace-nowrap font-medium ${previewPositionClasses}`}
                        style={{
                          color,
                          fontSize: `${Math.max(9, Math.min(20, Math.round(fontSize * 0.85)))}px`,
                        }}
                      >
                        {formattedPreviewLabel}
                      </span>
                    )}
                  </div>
                </div>

                <p className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'pageNumbers.previewCaption',
                    `出力例: ${formattedPreviewLabel}`,
                    `Sample output: ${formattedPreviewLabel}`,
                  )}
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
