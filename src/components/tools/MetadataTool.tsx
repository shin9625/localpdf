import { useCallback, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { inspectPdf, optimizePdf, readMetadata, scrubMetadata, updateMetadata } from '../../core';
import { useI18n } from '../../i18n/useI18n';
import type {
  OptimizeResult,
  PdfDocumentInfo,
  PdfMetadata,
  PdfMetadataUpdate,
} from '../../types/pdf';
import { createOutputFilename, downloadBytes } from '../../utils/download';
import { formatFileSize, formatPercentSaved } from '../../utils/fileSize';
import { DropZone } from '../DropZone';
import { useToast } from '../Toast';

interface LoadedPdf {
  file: File;
  bytes: Uint8Array;
  info: PdfDocumentInfo;
  metadata: PdfMetadata;
}

interface MetadataFormState {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
}

function toFormState(meta: PdfMetadata): MetadataFormState {
  return {
    title: meta.title ?? '',
    author: meta.author ?? '',
    subject: meta.subject ?? '',
    keywords: (meta.keywords ?? []).join(', '),
    creator: meta.creator ?? '',
    producer: meta.producer ?? '',
  };
}

export function MetadataTool() {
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
  const [form, setForm] = useState<MetadataFormState>({
    title: '',
    author: '',
    subject: '',
    keywords: '',
    creator: '',
    producer: '',
  });
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [scrubCompleted, setScrubCompleted] = useState(false);
  const [optimizeResult, setOptimizeResult] = useState<OptimizeResult | null>(null);

  const handleFilesSelected = useCallback(
    async (files: File[]) => {
      const file = files[0];
      if (!file) return;
      setIsLoadingFile(true);
      setScrubCompleted(false);
      setOptimizeResult(null);
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const [info, metadata] = await Promise.all([
          inspectPdf(bytes.slice()),
          readMetadata(bytes.slice()),
        ]);
        setPdf({ file, bytes, info, metadata });
        setForm(toFormState(metadata));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(
          tr(
            'errors.loadPdf',
            `PDFの読み込みに失敗しました: ${msg}`,
            `Failed to inspect PDF: ${msg}`,
          ),
        );
      } finally {
        setIsLoadingFile(false);
      }
    },
    [toast, tr],
  );

  const handleFieldChange = (field: keyof MetadataFormState, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setScrubCompleted(false);
  };

  const handleSaveMetadata = async () => {
    if (!pdf) return;
    setIsSaving(true);
    try {
      const parsedKeywords = form.keywords
        .split(/[,、]/)
        .map((k) => k.trim())
        .filter(Boolean);

      const update: PdfMetadataUpdate = {
        title: form.title,
        author: form.author,
        subject: form.subject,
        keywords: parsedKeywords,
        creator: form.creator,
        producer: form.producer,
      };
      const updatedBytes = await updateMetadata(pdf.bytes.slice(), update);
      const outputName = createOutputFilename(pdf.file.name, 'metadata', 'pdf');
      downloadBytes(updatedBytes, outputName);
      toast.success(
        tr(
          'metadata.saveSuccess',
          'メタデータを更新してダウンロードしました',
          'Metadata updated and downloaded',
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(tr('errors.generic', `処理中にエラーが発生しました: ${msg}`, `An error occurred: ${msg}`, { message: msg }));
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrivacyScrub = async () => {
    if (!pdf) return;
    setIsScrubbing(true);
    try {
      const scrubbedBytes = await scrubMetadata(pdf.bytes.slice());
      const outputName = createOutputFilename(pdf.file.name, 'scrubbed', 'pdf');
      downloadBytes(scrubbedBytes, outputName);
      setForm({
        title: '',
        author: '',
        subject: '',
        keywords: '',
        creator: '',
        producer: '',
      });
      setScrubCompleted(true);
      toast.success(
        tr('metadata.scrubSuccess', 'すべてのメタデータを削除しました', 'All metadata scrubbed and downloaded'),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(tr('errors.generic', `処理中にエラーが発生しました: ${msg}`, `An error occurred: ${msg}`, { message: msg }));
    } finally {
      setIsScrubbing(false);
    }
  };

  const handleOptimize = async () => {
    if (!pdf) return;
    setIsOptimizing(true);
    try {
      const result = await optimizePdf(pdf.bytes.slice());
      setOptimizeResult(result);
      const savedText = formatPercentSaved(result.originalSize, result.optimizedSize);
      toast.success(
        tr(
          'metadata.optimizeSuccess',
          `最適化が完了しました（${savedText}）`,
          `Optimization complete (${savedText})`,
          { saved: savedText },
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(tr('errors.generic', `処理中にエラーが発生しました: ${msg}`, `An error occurred: ${msg}`, { message: msg }));
    } finally {
      setIsOptimizing(false);
    }
  };

  const handleDownloadOptimized = () => {
    if (!pdf || !optimizeResult) return;
    const outputName = createOutputFilename(pdf.file.name, 'optimized', 'pdf');
    downloadBytes(optimizeResult.bytes, outputName);
    toast.success(
      tr(
        'metadata.downloadOptimizedSuccess',
        `最適化済みPDF「${outputName}」を保存しました`,
        `Saved optimized PDF "${outputName}"`,
      ),
    );
  };

  const formatDate = (date?: Date) => {
    if (!date || Number.isNaN(date.getTime())) return null;
    try {
      return new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
    } catch {
      return date.toISOString();
    }
  };

  const fields: { key: keyof MetadataFormState; label: string; placeholder: string }[] = [
    {
      key: 'title',
      label: tr('metadata.field.title', 'タイトル', 'Title'),
      placeholder: tr('metadata.placeholder.title', '文書のタイトル', 'Document title'),
    },
    {
      key: 'author',
      label: tr('metadata.field.author', '作成者', 'Author'),
      placeholder: tr('metadata.placeholder.author', '著者名・組織名', 'Author or organization'),
    },
    {
      key: 'subject',
      label: tr('metadata.field.subject', '件名 / サブタイトル', 'Subject'),
      placeholder: tr('metadata.placeholder.subject', '概要やテーマ', 'Brief summary or topic'),
    },
    {
      key: 'keywords',
      label: tr('metadata.field.keywords', 'キーワード（カンマ区切り）', 'Keywords (comma-separated)'),
      placeholder: tr('metadata.placeholder.keywords', 'カンマ区切り (例: 企画書, 2026)', 'Comma-separated (e.g. report, 2026)'),
    },
    {
      key: 'creator',
      label: tr('metadata.field.creator', '作成アプリケーション', 'Creator'),
      placeholder: tr('metadata.placeholder.creator', '作成に使用したアプリ名', 'Application that created the document'),
    },
    {
      key: 'producer',
      label: tr('metadata.field.producer', 'PDF変換ツール', 'Producer'),
      placeholder: tr('metadata.placeholder.producer', 'PDF生成ライブラリ名', 'PDF producer software'),
    },
  ];

  const percentBadge = optimizeResult
    ? formatPercentSaved(optimizeResult.originalSize, optimizeResult.optimizedSize)
    : '0%';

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
          {/* File Info Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                  {pdf.file.name}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>{formatFileSize(pdf.file.size)}</span>
                  <span>
                    {tr('common.pages', `${pdf.info.pageCount} ページ`, `${pdf.info.pageCount} pages`, {
                      count: pdf.info.pageCount,
                    })}
                  </span>
                  {formatDate(pdf.metadata.creationDate) && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {tr('metadata.created', '作成:', 'Created:')} {formatDate(pdf.metadata.creationDate)}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPdf(null);
                setOptimizeResult(null);
                setScrubCompleted(false);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs ring-1 ring-slate-200 transition hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              {tr('common.changeFile', '別のファイルを選択', 'Choose Another File')}
            </button>
          </div>

          {/* Privacy Scrub & Optimize Action Cards */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Privacy Scrub Card */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-rose-200/80 bg-gradient-to-br from-rose-50/70 to-white p-5 shadow-sm dark:border-rose-500/25 dark:from-rose-950/25 dark:to-slate-900">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400">
                    {scrubCompleted ? (
                      <ShieldCheck className="h-4.5 w-4.5" />
                    ) : (
                      <ShieldAlert className="h-4.5 w-4.5" />
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {tr('metadata.scrubTitle', 'プライバシー一括削除（Privacy Scrub）', 'Privacy Scrub')}
                  </h3>
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {tr(
                    'metadata.scrubDesc',
                    '作成者・ソフトウェア名・キーワード・作成日時など、すべてのメタデータを完全に消去した安全なPDFを作成します。',
                    'Remove author, software, keywords, timestamps, and all hidden metadata for safe sharing.',
                  )}
                </p>
                {scrubCompleted && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {tr('metadata.scrubDoneBadge', 'クリーンなPDFを出力しました', 'Scrubbed PDF exported')}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={handlePrivacyScrub}
                disabled={isScrubbing}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-400 dark:disabled:bg-rose-800"
              >
                {isScrubbing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {tr('common.processing', '処理中...', 'Processing...')}
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    {tr('metadata.scrubAction', '全メタデータを削除して保存', 'Scrub All Metadata & Download')}
                  </>
                )}
              </button>
            </div>

            {/* Optimize PDF Card */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 to-white p-5 shadow-sm dark:border-emerald-500/25 dark:from-emerald-950/25 dark:to-slate-900">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400">
                    <Zap className="h-4.5 w-4.5" />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {tr('metadata.optimizeTitle', 'PDF最適化（サイズ軽量化）', 'Optimize PDF')}
                  </h3>
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {tr(
                    'metadata.optimizeDesc',
                    'オブジェクトストリーム圧縮と不要な構造の整理によりPDFサイズを最適化します。',
                    'Re-serialize PDF with object streams and structure cleanup to reduce file size.',
                  )}
                </p>

                {optimizeResult && (
                  <div className="rounded-xl border border-emerald-200 bg-white/90 p-3 dark:border-emerald-500/30 dark:bg-slate-950/70">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                        <span className="font-mono">{formatFileSize(optimizeResult.originalSize)}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatFileSize(optimizeResult.optimizedSize)}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                        <Sparkles className="h-3 w-3" />
                        {percentBadge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {optimizeResult.savedBytes > 0
                        ? tr(
                            'metadata.savedBytesInfo',
                            `${formatFileSize(optimizeResult.savedBytes)} 削減されました`,
                            `Saved ${formatFileSize(optimizeResult.savedBytes)}`,
                          )
                        : tr(
                            'metadata.noFurtherSavings',
                            'このPDFはすでに効率的に圧縮されています',
                            'This PDF is already efficiently compressed',
                          )}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleOptimize}
                  disabled={isOptimizing}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-emerald-400 dark:disabled:bg-emerald-800"
                >
                  {isOptimizing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {tr('common.processing', '処理中...', 'Processing...')}
                    </>
                  ) : (
                    <>
                      <Zap className="h-4 w-4" />
                      {tr('metadata.optimizeAction', '最適化を実行', 'Optimize PDF')}
                    </>
                  )}
                </button>
                {optimizeResult && (
                  <button
                    type="button"
                    onClick={handleDownloadOptimized}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-600 bg-white px-4 py-2.5 text-sm font-medium text-emerald-700 transition hover:bg-emerald-50 dark:border-emerald-500 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-500/15"
                  >
                    <Download className="h-4 w-4" />
                    {tr('metadata.optimizeDownload', '最適化済みPDFをダウンロード', 'Download Optimized PDF')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Metadata Form Editor */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {tr('metadata.sectionEdit', 'メタデータ編集', 'Edit Metadata')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'metadata.editorSubtitle',
                    '各項目を書き換えて、更新済みPDFとして保存できます',
                    'Modify any metadata field below and save a clean copy',
                  )}
                </p>
              </div>
              {formatDate(pdf.metadata.modificationDate) && (
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  {tr('metadata.modified', '最終更新:', 'Modified:')} {formatDate(pdf.metadata.modificationDate)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {fields.map((field) => (
                <div key={field.key} className="space-y-1.5">
                  <label
                    htmlFor={`meta-${field.key}`}
                    className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    {field.label}
                  </label>
                  <input
                    id={`meta-${field.key}`}
                    type="text"
                    value={form[field.key]}
                    onChange={(e) => handleFieldChange(field.key, e.target.value)}
                    placeholder={field.placeholder}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setForm(toFormState(pdf.metadata))}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                {tr('common.reset', 'リセット', 'Reset')}
              </button>
              <button
                type="button"
                onClick={handleSaveMetadata}
                disabled={isSaving}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-indigo-400 dark:disabled:bg-indigo-800"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {tr('common.processing', '処理中...', 'Processing...')}
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    {tr('metadata.saveAction', 'メタデータを保存してダウンロード', 'Save Metadata & Download')}
                  </>
                )}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
