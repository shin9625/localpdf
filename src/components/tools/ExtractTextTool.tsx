import { Fragment, useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileCode,
  FileText,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { extractTextFromPdf } from '../../core';
import { useI18n } from '../../i18n/useI18n';
import type { ExtractTextResult } from '../../types/pdf';
import { createOutputFilename, downloadText } from '../../utils/download';
import { formatFileSize } from '../../utils/fileSize';
import { DropZone } from '../DropZone';
import { useToast } from '../Toast';

type TextViewFormat = 'plain' | 'markdown';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed) {
    return <>{text}</>;
  }
  const regex = new RegExp(`(${escapeRegExp(trimmed)})`, 'gi');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className="rounded bg-amber-200 px-0.5 text-slate-900 dark:bg-amber-400/35 dark:text-amber-100"
          >
            {part}
          </mark>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function ExtractTextTool() {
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

  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ExtractTextResult | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);

  const [selectedPage, setSelectedPage] = useState<'all' | number>('all');
  const [viewFormat, setViewFormat] = useState<TextViewFormat>('plain');
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const handleFilesSelected = useCallback(
    async (files: File[]) => {
      const selected = files[0];
      if (!selected) return;
      setFile(selected);
      setResult(null);
      setSelectedPage('all');
      setSearchQuery('');
      setIsExtracting(true);
      setProgress(null);

      try {
        const buffer = await selected.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const extracted = await extractTextFromPdf(bytes.slice(), {
          onProgress: (current, total) => {
            setProgress({ current, total });
          },
        });
        setResult(extracted);
        toast.success(
          tr(
            'extractText.success',
            `${extracted.pages.length}ページから ${extracted.totalCharacters.toLocaleString()} 文字を抽出しました`,
            `Extracted ${extracted.totalCharacters.toLocaleString()} characters from ${extracted.pages.length} page(s)`,
            { pages: extracted.pages.length, chars: extracted.totalCharacters.toLocaleString() },
          ),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(tr('errors.generic', `処理中にエラーが発生しました: ${msg}`, `An error occurred: ${msg}`, { message: msg }));
        setFile(null);
      } finally {
        setIsExtracting(false);
      }
    },
    [toast, tr],
  );

  const displayedText = useMemo(() => {
    if (!result) return '';
    if (selectedPage === 'all') {
      return viewFormat === 'markdown' ? result.markdown : result.fullText;
    }
    const pageObj = result.pages.find((p) => p.pageNumber === selectedPage);
    if (!pageObj) return '';
    return viewFormat === 'markdown'
      ? `## Page ${pageObj.pageNumber}\n\n${pageObj.text}`
      : pageObj.text;
  }, [result, selectedPage, viewFormat]);

  const matchCountsByPage = useMemo(() => {
    const map = new Map<number, number>();
    const trimmed = searchQuery.trim();
    if (!result || !trimmed) return map;
    const regex = new RegExp(escapeRegExp(trimmed), 'gi');
    for (const page of result.pages) {
      const matches = page.text.match(regex);
      if (matches && matches.length > 0) {
        map.set(page.pageNumber, matches.length);
      }
    }
    return map;
  }, [result, searchQuery]);

  const totalMatches = useMemo(() => {
    let sum = 0;
    for (const count of matchCountsByPage.values()) {
      sum += count;
    }
    return sum;
  }, [matchCountsByPage]);

  const handleCopy = async () => {
    if (!displayedText) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(displayedText);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = displayedText;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      toast.success(
        tr('extractText.copySuccess', 'クリップボードにコピーしました', 'Copied to clipboard'),
      );
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(
        tr('errors.clipboard', 'クリップボードへのコピーに失敗しました。', 'Failed to copy to clipboard.'),
      );
    }
  };

  const handleDownloadTxt = () => {
    if (!file || !result) return;
    const outputName = createOutputFilename(file.name, 'extracted', 'txt');
    downloadText(result.fullText, outputName, 'text/plain;charset=utf-8');
    toast.success(
      tr('extractText.downloadTxtSuccess', `「${outputName}」をダウンロードしました`, `Downloaded "${outputName}"`),
    );
  };

  const handleDownloadMd = () => {
    if (!file || !result) return;
    const outputName = createOutputFilename(file.name, 'extracted', 'md');
    downloadText(result.markdown, outputName, 'text/markdown;charset=utf-8');
    toast.success(
      tr('extractText.downloadMdSuccess', `「${outputName}」をダウンロードしました`, `Downloaded "${outputName}"`),
    );
  };

  const progressPercent =
    progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <div className="space-y-6">
      {!file ? (
        <DropZone
          accept=".pdf,application/pdf"
          multiple={false}
          disabled={isExtracting}
          onFilesSelected={handleFilesSelected}
          title={tr('dropzone.titlePdf', 'PDFファイルをここにドラッグ＆ドロップ', 'Drag & drop a PDF file here')}
          subtitle={tr('dropzone.subtitle', 'またはクリックしてファイルを選択', 'or click to browse from your device')}
          hint={tr('dropzone.hintPdf', 'PDF形式に対応・ブラウザ内のみで処理されます', 'PDF files only — processed locally in your browser')}
        />
      ) : (
        <>
          {/* File Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                  {file.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatFileSize(file.size)}
                  {result && (
                    <>
                      {' '}
                      ·{' '}
                      {tr('common.pages', `${result.pages.length} ページ`, `${result.pages.length} pages`, {
                        count: result.pages.length,
                      })}{' '}
                      ·{' '}
                      {tr(
                        'extractText.charCount',
                        `${result.totalCharacters.toLocaleString()} 文字`,
                        `${result.totalCharacters.toLocaleString()} characters`,
                        { count: result.totalCharacters.toLocaleString() },
                      )}
                    </>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setFile(null);
                setResult(null);
                setSearchQuery('');
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs ring-1 ring-slate-200 transition hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              {tr('common.changeFile', '別のファイルを選択', 'Choose Another File')}
            </button>
          </div>

          {/* Extraction Loading State */}
          {isExtracting && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                <span>
                  {progress
                    ? tr(
                        'extractText.extractingProgress',
                        `テキストを抽出中... (${progress.current} / ${progress.total} ページ)`,
                        `Extracting text... (${progress.current} / ${progress.total} pages)`,
                        { current: progress.current, total: progress.total },
                      )
                    : tr('extractText.extracting', 'テキストを抽出中...', 'Extracting text...')}
                </span>
              </div>
              {progress && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all duration-200"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Extracted Text Workspace */}
          {result && (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              {/* Top Action & Search Bar */}
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                {/* Search Input */}
                <div className="relative flex-1 lg:max-w-md">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={tr('extractText.searchPlaceholder', '抽出テキスト内を検索...', 'Search extracted text...')}
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-20 pl-9 text-sm text-slate-900 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  {searchQuery.trim() && (
                    <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
                      <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                        {totalMatches}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label={tr('common.clearSearch', '検索をクリア', 'Clear search')}
                        className="cursor-pointer rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Export & Copy Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Plain / Markdown Toggle */}
                  <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setViewFormat('plain')}
                      className={`cursor-pointer rounded-lg px-2.5 py-1.5 font-medium transition ${
                        viewFormat === 'plain'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      TXT
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewFormat('markdown')}
                      className={`cursor-pointer rounded-lg px-2.5 py-1.5 font-medium transition ${
                        viewFormat === 'markdown'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Markdown
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopy}
                    disabled={!displayedText}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        {tr('common.copied', 'コピーしました', 'Copied')}
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        {selectedPage === 'all'
                          ? tr('extractText.copyAll', '全文をコピー', 'Copy All')
                          : tr('extractText.copyPage', 'このページをコピー', 'Copy Page')}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadTxt}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-indigo-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {tr('extractText.downloadTxt', '.txt で保存', 'Download .txt')}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadMd}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-600 bg-white px-3.5 py-2 text-xs font-medium text-indigo-600 transition hover:bg-indigo-50 dark:border-indigo-500 dark:bg-slate-900 dark:text-indigo-400 dark:hover:bg-indigo-500/15"
                  >
                    <FileCode className="h-3.5 w-3.5" />
                    {tr('extractText.downloadMd', '.md で保存', 'Download .md')}
                  </button>
                </div>
              </div>

              {/* Page Tabs Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedPage('all')}
                  className={`shrink-0 cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    selectedPage === 'all'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {tr('extractText.allPages', 'すべてのページ', 'All Pages')} ({result.pages.length})
                </button>

                {result.pages.map((p) => {
                  const matchCount = matchCountsByPage.get(p.pageNumber) ?? 0;
                  const active = selectedPage === p.pageNumber;
                  return (
                    <button
                      key={p.pageNumber}
                      type="button"
                      onClick={() => setSelectedPage(p.pageNumber)}
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        active
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      <span>P.{p.pageNumber}</span>
                      {matchCount > 0 && (
                        <span
                          className={`rounded px-1 py-0.2 text-[10px] font-semibold ${
                            active
                              ? 'bg-white/25 text-white'
                              : 'bg-amber-200 text-amber-900 dark:bg-amber-500/30 dark:text-amber-200'
                          }`}
                        >
                          {matchCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Text Preview Box */}
              {result.totalCharacters === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-950/50">
                  <AlertCircle className="h-8 w-8 text-slate-400" />
                  <p className="max-w-md text-sm font-medium text-slate-700 dark:text-slate-300">
                    {tr(
                      'extractText.emptyText',
                      'このPDFから抽出できるテキストが見つかりませんでした（スキャン画像のみのPDFの可能性があります）。',
                      'No extractable text found in this PDF (it may contain only scanned images).',
                    )}
                  </p>
                </div>
              ) : (
                <div className="max-h-[520px] overflow-auto rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950">
                  <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                    <HighlightedText text={displayedText} query={searchQuery} />
                  </pre>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
