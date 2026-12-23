import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileArchive,
  FileOutput,
  FileText,
  Loader2,
  Minus,
  Plus,
  Scissors,
  X,
} from 'lucide-react';
import {
  createZipBlob,
  inspectPdf,
  parsePageRanges,
  splitPdfByRanges,
  splitPdfEveryN,
  splitPdfExtractAll,
} from '../../core';
import { useI18n } from '../../i18n/useI18n';
import type {
  PageDescriptor,
  ParsedPageRanges,
  PdfDocumentInfo,
  SplitMode,
  SplitResultItem,
  TranslationParams,
} from '../../types/pdf';
import { downloadBlob, downloadBytes, sanitizeFilename } from '../../utils/download';
import { formatFileSize } from '../../utils/fileSize';
import { DropZone } from '../DropZone';
import { PageThumbnailGrid, type PageBadgeInfo } from '../PageThumbnailGrid';
import { useToast } from '../Toast';

const GROUP_BADGE_COLORS = [
  'rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300',
  'rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300',
  'rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/80 dark:text-amber-300',
  'rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-950/80 dark:text-violet-300',
  'rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-950/80 dark:text-sky-300',
  'rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/80 dark:text-rose-300',
];

function stripPdfExtension(filename: string): string {
  return filename.replace(/\.pdf$/i, '') || 'document';
}

function formatRangeLabel(start: number, end: number): string {
  return start === end ? `p.${start}` : `p.${start}–${end}`;
}

function togglePageInRangeText(
  currentText: string,
  pageNumber: number,
  totalPages: number
): string {
  const trimmed = currentText.trim();
  if (!trimmed) {
    return String(pageNumber);
  }

  try {
    const parsed = parsePageRanges(trimmed, totalPages);
    const hasPage = parsed.pages.includes(pageNumber);
    if (!hasPage) {
      return `${trimmed}, ${pageNumber}`;
    }

    // Remove the clicked page from any matching range
    const nextParts: string[] = [];
    for (const r of parsed.ranges) {
      if (pageNumber < r.start || pageNumber > r.end) {
        nextParts.push(r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`);
      } else {
        if (r.start <= pageNumber - 1) {
          const leftEnd = pageNumber - 1;
          nextParts.push(r.start === leftEnd ? `${r.start}` : `${r.start}-${leftEnd}`);
        }
        if (pageNumber + 1 <= r.end) {
          const rightStart = pageNumber + 1;
          nextParts.push(rightStart === r.end ? `${rightStart}` : `${rightStart}-${r.end}`);
        }
      }
    }
    return nextParts.join(', ');
  } catch {
    return `${trimmed}, ${pageNumber}`;
  }
}

export function SplitTool() {
  const { t, locale } = useI18n();
  const toast = useToast();

  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [docInfo, setDocInfo] = useState<PdfDocumentInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [mode, setMode] = useState<SplitMode>('ranges');
  const [rangeText, setRangeText] = useState('');
  const [everyN, setEveryN] = useState(1);

  const [isSplitting, setIsSplitting] = useState(false);
  const [results, setResults] = useState<SplitResultItem[]>([]);

  const tr = (
    key: string,
    jaFallback: string,
    enFallback: string,
    params?: TranslationParams
  ): string => {
    const translated = t(key, params);
    if (translated !== key) return translated;
    let text = locale === 'ja' ? jaFallback : enFallback;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  };

  const pages: PageDescriptor[] = useMemo(() => {
    if (!docInfo) return [];
    return docInfo.pages.map((p) => ({
      id: `split-page-${p.pageIndex}`,
      sourcePageIndex: p.pageIndex,
      originalPageNumber: p.pageNumber,
      rotation: 0,
      selected: false,
    }));
  }, [docInfo]);

  const rangeValidation = useMemo((): {
    parsed: ParsedPageRanges | null;
    error: string | null;
  } => {
    if (!docInfo || mode !== 'ranges') {
      return { parsed: null, error: null };
    }
    if (!rangeText.trim()) {
      return {
        parsed: null,
        error: tr(
          'split.rangeEmpty',
          'ページ範囲を入力してください（例: 1-3, 5-end）',
          'Enter page ranges (e.g. 1-3, 5-end)'
        ),
      };
    }
    try {
      const parsed = parsePageRanges(rangeText, docInfo.pageCount);
      if (parsed.ranges.length === 0) {
        return {
          parsed: null,
          error: tr('split.rangeNoMatch', '有効なページ範囲がありません', 'No valid page ranges found'),
        };
      }
      return { parsed, error: null };
    } catch (err) {
      return {
        parsed: null,
        error:
          err instanceof Error
            ? err.message
            : tr('split.rangeInvalid', 'ページ範囲の形式が正しくありません', 'Invalid page range syntax'),
      };
    }
  }, [docInfo, mode, rangeText, locale, t]);

  const everyNPreview = useMemo(() => {
    if (!docInfo) return [];
    const step = Math.max(1, Math.min(everyN, docInfo.pageCount));
    const groups: Array<{ index: number; start: number; end: number }> = [];
    let part = 1;
    for (let start = 1; start <= docInfo.pageCount; start += step) {
      const end = Math.min(start + step - 1, docInfo.pageCount);
      groups.push({ index: part++, start, end });
    }
    return groups;
  }, [docInfo, everyN]);

  // Map 1-based page number -> 1-based output part index (for visual thumbnail badges)
  const pageGroupMap = useMemo(() => {
    const map = new Map<number, number>();
    if (!docInfo) return map;

    if (mode === 'ranges' && rangeValidation.parsed) {
      rangeValidation.parsed.ranges.forEach((r, idx) => {
        for (let p = r.start; p <= r.end; p++) {
          if (!map.has(p)) {
            map.set(p, idx + 1);
          }
        }
      });
    } else if (mode === 'everyN') {
      everyNPreview.forEach((group) => {
        for (let p = group.start; p <= group.end; p++) {
          map.set(p, group.index);
        }
      });
    } else if (mode === 'extractAll') {
      for (let p = 1; p <= docInfo.pageCount; p++) {
        map.set(p, p);
      }
    }

    return map;
  }, [docInfo, mode, rangeValidation.parsed, everyNPreview]);

  const handleFilesSelected = async (selectedFiles: File[]) => {
    const selected = selectedFiles[0];
    if (!selected) return;

    setIsLoading(true);
    setResults([]);
    try {
      const buffer = await selected.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const info = await inspectPdf(bytes);

      setFile(selected);
      setPdfBytes(bytes);
      setDocInfo(info);

      // Sensible initial range & everyN defaults
      if (info.pageCount >= 2) {
        const mid = Math.ceil(info.pageCount / 2);
        setRangeText(`1-${mid}, ${mid + 1}-${info.pageCount}`);
        setEveryN(Math.min(2, info.pageCount));
      } else {
        setRangeText('1');
        setEveryN(1);
      }
    } catch {
      toast.error(
        tr(
          'errors.loadPdf',
          'PDFファイルの読み込みに失敗しました。破損しているか、パスワード保護されている可能性があります。',
          'Failed to load PDF. The file may be corrupted or password-protected.'
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  const resetFile = () => {
    setFile(null);
    setPdfBytes(null);
    setDocInfo(null);
    setRangeText('');
    setResults([]);
  };

  const handleModeChange = (nextMode: SplitMode) => {
    setMode(nextMode);
    setResults([]);
  };

  const handleThumbnailClick = (page: PageDescriptor) => {
    if (mode !== 'ranges' || !docInfo) return;
    setRangeText((prev) => togglePageInRangeText(prev, page.originalPageNumber, docInfo.pageCount));
    setResults([]);
  };

  const getPageBadge = (page: PageDescriptor): PageBadgeInfo | null => {
    const groupIdx = pageGroupMap.get(page.originalPageNumber);
    if (!groupIdx) return null;
    const colorClass = GROUP_BADGE_COLORS[(groupIdx - 1) % GROUP_BADGE_COLORS.length];
    const label =
      mode === 'extractAll'
        ? `#${groupIdx}`
        : tr('split.partBadge', `分割 ${groupIdx}`, `Part ${groupIdx}`, { part: groupIdx });
    return { label, colorClass };
  };

  const isPageHighlighted = (page: PageDescriptor): boolean => {
    return mode === 'ranges' && pageGroupMap.has(page.originalPageNumber);
  };

  const isPageDimmed = (page: PageDescriptor): boolean => {
    return (
      mode === 'ranges' &&
      Boolean(rangeValidation.parsed) &&
      !pageGroupMap.has(page.originalPageNumber)
    );
  };

  const downloadResultsAsZip = async (items: SplitResultItem[], baseName: string, suffix: string) => {
    const zipBlob = await createZipBlob(
      items.map((item) => ({
        filename: item.filename,
        data: item.bytes,
      }))
    );
    const zipName = sanitizeFilename(`${baseName}_${suffix}.zip`);
    downloadBlob(zipBlob, zipName);
  };

  const handleSplit = async () => {
    if (!pdfBytes || !docInfo || !file) return;

    if (mode === 'ranges' && (!rangeValidation.parsed || rangeValidation.error)) {
      toast.error(
        rangeValidation.error ??
          tr('split.rangeInvalid', 'ページ範囲の形式が正しくありません', 'Invalid page range')
      );
      return;
    }

    setIsSplitting(true);
    setResults([]);

    try {
      const baseName = sanitizeFilename(stripPdfExtension(file.name));
      let splitItems: SplitResultItem[] = [];

      if (mode === 'ranges') {
        splitItems = await splitPdfByRanges(pdfBytes, rangeText, baseName);
      } else if (mode === 'everyN') {
        const clampedN = Math.max(1, Math.min(everyN, docInfo.pageCount));
        splitItems = await splitPdfEveryN(pdfBytes, clampedN, baseName);
      } else {
        splitItems = await splitPdfExtractAll(pdfBytes, baseName);
      }

      setResults(splitItems);

      if (splitItems.length === 1 && mode !== 'extractAll') {
        downloadBytes(splitItems[0].bytes, splitItems[0].filename, 'application/pdf');
        toast.success(
          tr('split.success', `PDFを${splitItems.length}件のファイルに分割しました`, `Split PDF into ${splitItems.length} file(s)`, {
            count: splitItems.length,
          })
        );
      } else if (splitItems.length > 0) {
        const suffix = mode === 'extractAll' ? 'pages' : 'split';
        await downloadResultsAsZip(splitItems, baseName, suffix);
        toast.success(
          tr('split.success', `PDFを${splitItems.length}件のファイルに分割しました`, `Split PDF into ${splitItems.length} file(s)`, {
            count: splitItems.length,
          })
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast.error(
        tr('errors.generic', `処理中にエラーが発生しました: ${message}`, `An error occurred: ${message}`, {
          message,
        })
      );
    } finally {
      setIsSplitting(false);
    }
  };

  const canSplit =
    Boolean(pdfBytes && docInfo) &&
    !isSplitting &&
    (mode !== 'ranges' || Boolean(rangeValidation.parsed && !rangeValidation.error));

  const baseNameForZip = file ? sanitizeFilename(stripPdfExtension(file.name)) : 'document';

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
            <Scissors className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {tr('split.title', 'PDF分割', 'Split PDF')}
          </h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {tr(
            'split.subtitle',
            '指定したページ範囲、固定ページ数ごと、または全ページ個別でPDFを分割します。',
            'Split a PDF by custom page ranges, every N pages, or extract every page.'
          )}
        </p>
      </div>

      {/* Upload or Workspace */}
      {!docInfo || !file ? (
        <div className="flex flex-col gap-4">
          <DropZone
            accept=".pdf,application/pdf"
            multiple={false}
            disabled={isLoading}
            onFilesSelected={handleFilesSelected}
            title={tr('dropzone.titlePdf', 'PDFファイルをここにドラッグ＆ドロップ', 'Drag & drop a PDF file here')}
            subtitle={tr('dropzone.subtitle', 'またはクリックしてファイルを選択', 'or click to browse from your device')}
            hint={tr(
              'dropzone.hintPdf',
              'PDF形式に対応・ブラウザ内のみで処理されます',
              'PDF files only — processed locally in your browser'
            )}
          />
          {isLoading && (
            <div className="flex items-center justify-center gap-2 py-4 text-sm text-indigo-600 dark:text-indigo-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              {tr('common.loading', '読み込み中...', 'Loading...')}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* File summary bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {file.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="tabular-nums">
                    {tr('common.pages', `${docInfo.pageCount} ページ`, `${docInfo.pageCount} pages`, {
                      count: docInfo.pageCount,
                    })}
                  </span>
                  <span className="mx-1.5 text-slate-300 dark:text-slate-700">•</span>
                  <span className="tabular-nums">{formatFileSize(docInfo.fileSize)}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={resetFile}
              disabled={isSplitting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
              {tr('common.changeFile', '別のファイルを選択', 'Choose Another File')}
            </button>
          </div>

          {/* Split Mode Configuration Card */}
          <section className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            {/* Mode Tabs */}
            <div
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
              role="tablist"
              aria-label={tr('split.title', 'PDF分割', 'Split PDF')}
            >
              {(
                [
                  {
                    id: 'ranges' as const,
                    icon: Scissors,
                    title: tr('split.mode.ranges', 'ページ範囲で分割', 'Custom Ranges'),
                    desc: tr('split.rangesPlaceholder', '例: 1-3, 5, 7-end', 'e.g. 1-3, 5, 7-end'),
                  },
                  {
                    id: 'everyN' as const,
                    icon: FileOutput,
                    title: tr('split.mode.everyN', '指定ページごとに分割', 'Every N Pages'),
                    desc: tr('split.everyNLabel', '分割するページ数', 'Pages per Split'),
                  },
                  {
                    id: 'extractAll' as const,
                    icon: FileArchive,
                    title: tr('split.mode.extractAll', '全ページを個別に抽出', 'Extract All Pages'),
                    desc: tr('common.downloadZip', 'ZIPでダウンロード', 'Download as ZIP'),
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleModeChange(tab.id)}
                    className={[
                      'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all',
                      active
                        ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/40 dark:border-indigo-400 dark:bg-indigo-950/40'
                        : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-slate-700 dark:hover:bg-slate-800/50',
                    ].join(' ')}
                  >
                    <Icon
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        active
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold ${
                          active
                            ? 'text-indigo-950 dark:text-indigo-100'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {tab.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{tab.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Mode-specific Controls */}
            {mode === 'ranges' && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="split-range-input"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {tr('split.rangesLabel', 'ページ範囲（カンマ区切り）', 'Page Ranges (comma-separated)')}
                  </label>

                  {/* Quick Presets */}
                  {docInfo.pageCount >= 2 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const mid = Math.ceil(docInfo.pageCount / 2);
                          setRangeText(`1-${mid}, ${mid + 1}-${docInfo.pageCount}`);
                          setResults([]);
                        }}
                        className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        {tr('split.presetHalf', '前後で2分割', 'Split in half')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRangeText(`1, 2-end`);
                          setResults([]);
                        }}
                        className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        {tr('split.presetCover', '表紙を分離 (1, 2-end)', 'Separate cover (1, 2-end)')}
                      </button>
                    </div>
                  )}
                </div>

                <input
                  id="split-range-input"
                  type="text"
                  value={rangeText}
                  onChange={(e) => {
                    setRangeText(e.target.value);
                    setResults([]);
                  }}
                  placeholder={tr('split.rangesPlaceholder', '例: 1-3, 5, 7-end', 'e.g. 1-3, 5, 7-end')}
                  className={[
                    'w-full rounded-lg border bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 shadow-2xs transition-colors focus:outline-none focus:ring-2 dark:bg-slate-950 dark:text-slate-100',
                    rangeValidation.error
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20 dark:border-rose-600'
                      : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-500/20 dark:border-slate-700 dark:focus:border-indigo-400',
                  ].join(' ')}
                />

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'split.rangesHelp',
                    '「1-3, 5-end」のように指定できます。各範囲ごとに1つのPDFが作成されます。',
                    'Specify ranges like "1-3, 5-end". Each range creates a separate PDF.'
                  )}
                </p>

                {/* Live Validation Preview */}
                {rangeValidation.error ? (
                  <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{rangeValidation.error}</span>
                  </div>
                ) : (
                  rangeValidation.parsed && (
                    <div className="flex flex-col gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>
                          {tr(
                            'split.rangesPreview',
                            `${rangeValidation.parsed.ranges.length}個のPDFを作成（対象: ${rangeValidation.parsed.pages.length}ページ）`,
                            `Will create ${rangeValidation.parsed.ranges.length} PDF(s) covering ${rangeValidation.parsed.pages.length} page(s)`,
                            {
                              count: rangeValidation.parsed.ranges.length,
                              pages: rangeValidation.parsed.pages.length,
                            }
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {rangeValidation.parsed.ranges.map((r, idx) => (
                          <span
                            key={`${r.start}-${r.end}-${idx}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                              #{idx + 1}
                            </span>
                            <span className="tabular-nums">{formatRangeLabel(r.start, r.end)}</span>
                            <span className="text-[11px] text-slate-400">
                              ({r.end - r.start + 1}p)
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            {mode === 'everyN' && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <label
                    htmlFor="split-every-n"
                    className="text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    {tr('split.everyNLabel', '分割するページ数', 'Pages per Split')}
                  </label>
                  <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950">
                    <button
                      type="button"
                      disabled={everyN <= 1}
                      onClick={() => {
                        setEveryN((prev) => Math.max(1, prev - 1));
                        setResults([]);
                      }}
                      aria-label={tr('split.decreaseN', 'ページ数を減らす', 'Decrease pages per file')}
                      className="px-2.5 py-2 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      id="split-every-n"
                      type="number"
                      min={1}
                      max={docInfo.pageCount}
                      value={everyN}
                      onChange={(e) => {
                        const val = Number.parseInt(e.target.value, 10);
                        if (!Number.isNaN(val)) {
                          setEveryN(Math.max(1, Math.min(val, docInfo.pageCount)));
                          setResults([]);
                        }
                      }}
                      className="w-16 border-x border-slate-200 bg-transparent py-1.5 text-center text-sm font-semibold tabular-nums text-slate-900 focus:outline-none dark:border-slate-700 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={everyN >= docInfo.pageCount}
                      onClick={() => {
                        setEveryN((prev) => Math.min(docInfo.pageCount, prev + 1));
                        setResults([]);
                      }}
                      aria-label={tr('split.increaseN', 'ページ数を増やす', 'Increase pages per file')}
                      className="px-2.5 py-2 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Live chunk preview */}
                <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tr(
                      'split.everyNPreview',
                      `${everyN}ページごとに ${everyNPreview.length} 個のPDFを作成します`,
                      `Will split into ${everyNPreview.length} PDF file(s) of up to ${everyN} pages each`,
                      { n: everyN, count: everyNPreview.length }
                    )}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {everyNPreview.slice(0, 12).map((chunk) => (
                      <span
                        key={chunk.index}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                          #{chunk.index}
                        </span>
                        <span className="tabular-nums">
                          {formatRangeLabel(chunk.start, chunk.end)}
                        </span>
                      </span>
                    ))}
                    {everyNPreview.length > 12 && (
                      <span className="px-1.5 py-0.5 text-xs text-slate-500 dark:text-slate-400">
                        +{everyNPreview.length - 12} more
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {mode === 'extractAll' && (
              <div className="flex items-center gap-3 rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/30">
                <FileArchive className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  {tr(
                    'split.extractAllDesc',
                    `全 ${docInfo.pageCount} ページを1ページずつ個別のPDFに分割し、ZIPアーカイブとしてダウンロードします。`,
                    `Splits all ${docInfo.pageCount} pages into individual PDF files bundled as a ZIP archive.`,
                    { count: docInfo.pageCount }
                  )}
                </p>
              </div>
            )}

            {/* Primary Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {mode === 'ranges'
                  ? tr(
                      'split.clickHint',
                      'ヒント: 下のページサムネイルをクリックして範囲に追加・除外できます',
                      'Tip: Click page thumbnails below to toggle pages in your range'
                    )
                  : tr(
                      'app.privacyShort',
                      '100% ローカル処理',
                      '100% Local'
                    )}
              </p>

              <button
                type="button"
                onClick={handleSplit}
                disabled={!canSplit}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:focus:ring-offset-slate-900"
              >
                {isSplitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {tr('common.processing', '処理中...', 'Processing...')}
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    {mode === 'extractAll'
                      ? tr('split.actionZip', '分割してZIPダウンロード', 'Split & Download ZIP')
                      : tr('split.action', '分割してダウンロード', 'Split & Download')}
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Split Output Results Panel */}
          {results.length > 0 && (
            <section className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {tr(
                      'split.results',
                      `分割結果（${results.length}ファイル）`,
                      `Split Results (${results.length} files)`,
                      { count: results.length }
                    )}
                  </span>
                </div>
                {results.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadResultsAsZip(
                        results,
                        baseNameForZip,
                        mode === 'extractAll' ? 'pages' : 'split'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400"
                  >
                    <FileArchive className="h-3.5 w-3.5" />
                    {tr('common.downloadZip', 'ZIPでダウンロード', 'Download as ZIP')}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {results.map((item, idx) => (
                  <div
                    key={`${item.filename}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/70 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {item.filename}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="tabular-nums">
                          {tr('common.pages', `${item.pageCount} ページ`, `${item.pageCount} pages`, {
                            count: item.pageCount,
                          })}
                        </span>
                        <span className="mx-1 text-slate-300 dark:text-slate-700">•</span>
                        <span className="tabular-nums">{formatFileSize(item.bytes.byteLength)}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadBytes(item.bytes, item.filename, 'application/pdf')}
                      title={tr('common.download', 'ダウンロード', 'Download')}
                      aria-label={`${item.filename} — ${tr('common.download', 'ダウンロード', 'Download')}`}
                      className="shrink-0 rounded-lg p-1.5 text-indigo-600 transition-colors hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Visual Thumbnail Preview Grid */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {tr('common.preview', 'プレビュー', 'Preview')}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {tr('common.pages', `${docInfo.pageCount} ページ`, `${docInfo.pageCount} pages`, {
                  count: docInfo.pageCount,
                })}
              </span>
            </div>

            <PageThumbnailGrid
              pdfSource={pdfBytes}
              pages={pages}
              onPageClick={mode === 'ranges' ? handleThumbnailClick : undefined}
              getPageBadge={getPageBadge}
              isPageHighlighted={isPageHighlighted}
              isPageDimmed={isPageDimmed}
            />
          </section>
        </>
      )}
    </div>
  );
}
