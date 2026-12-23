import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  FileText,
  GripVertical,
  Layers,
  Loader2,
  Trash2,
} from 'lucide-react';
import { inspectPdf, mergePdfs } from '../../core';
import { useI18n } from '../../i18n/useI18n';
import type { PdfFileItem, TranslationParams } from '../../types/pdf';
import { downloadBytes, sanitizeFilename } from '../../utils/download';
import { formatFileSize } from '../../utils/fileSize';
import { DropZone } from '../DropZone';
import { useToast } from '../Toast';

function createUniqueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function ensurePdfExtension(name: string): string {
  const sanitized = sanitizeFilename(name.trim() || 'merged.pdf');
  return sanitized.toLowerCase().endsWith('.pdf') ? sanitized : `${sanitized}.pdf`;
}

export function MergeTool() {
  const { t, locale } = useI18n();
  const toast = useToast();

  const [files, setFiles] = useState<PdfFileItem[]>([]);
  const [outputFilename, setOutputFilename] = useState('merged.pdf');
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [isMerging, setIsMerging] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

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

  const totals = useMemo(() => {
    let totalPages = 0;
    let totalSize = 0;
    for (const item of files) {
      totalPages += item.pageCount;
      totalSize += item.size;
    }
    return { totalPages, totalSize };
  }, [files]);

  const handleFilesSelected = async (selectedFiles: File[]) => {
    if (selectedFiles.length === 0) return;

    setIsLoadingFiles(true);
    setLoadingProgress({ current: 0, total: selectedFiles.length });

    const added: PdfFileItem[] = [];
    const failedNames: string[] = [];

    for (let i = 0; i < selectedFiles.length; i++) {
      const file = selectedFiles[i];
      setLoadingProgress({ current: i + 1, total: selectedFiles.length });

      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const info = await inspectPdf(bytes);
        added.push({
          id: createUniqueId(),
          file,
          name: file.name,
          size: file.size,
          bytes,
          pageCount: info.pageCount,
        });
      } catch {
        failedNames.push(file.name);
      }
    }

    if (added.length > 0) {
      setFiles((prev) => [...prev, ...added]);
      toast.info(
        tr(
          'merge.filesAdded',
          `${added.length} 件のPDFを追加しました`,
          `Added ${added.length} PDF file(s)`,
          { count: added.length }
        )
      );
    }

    if (failedNames.length > 0) {
      toast.error(
        tr(
          'merge.filesFailed',
          `読み込めないPDFがありました: ${failedNames.join(', ')}`,
          `Could not read PDF file(s): ${failedNames.join(', ')}`,
          { files: failedNames.join(', ') }
        )
      );
    }

    setIsLoadingFiles(false);
    setLoadingProgress(null);
  };

  const moveItem = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= files.length) return;
    setFiles((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const removeItem = (id: string) => {
    setFiles((prev) => prev.filter((item) => item.id !== id));
  };

  const clearAll = () => {
    setFiles([]);
  };

  const sortByName = () => {
    setFiles((prev) =>
      [...prev].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    );
  };

  const handleDragStart = (e: React.DragEvent<HTMLLIElement>, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent<HTMLLIElement>, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLLIElement>, index: number) => {
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    if (dragOverIndex === index) {
      setDragOverIndex(null);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLLIElement>, toIndex: number) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('text/plain');
    const fromIndex = dragIndex !== null ? dragIndex : Number.parseInt(raw, 10);
    setDragIndex(null);
    setDragOverIndex(null);
    if (!Number.isNaN(fromIndex) && fromIndex !== toIndex) {
      moveItem(fromIndex, toIndex);
    }
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleMerge = async () => {
    if (files.length < 2) {
      toast.error(
        tr(
          'merge.needTwoFiles',
          '結合するには2つ以上のPDFファイルを追加してください',
          'Please add at least 2 PDF files to merge'
        )
      );
      return;
    }

    setIsMerging(true);
    try {
      const mergedBytes = await mergePdfs(files.map((item) => item.bytes));
      const finalFilename = ensurePdfExtension(outputFilename);
      downloadBytes(mergedBytes, finalFilename, 'application/pdf');
      toast.success(
        tr(
          'merge.success',
          `${files.length} 件のPDF（全 ${totals.totalPages} ページ）を結合しました`,
          `Merged ${files.length} PDFs (${totals.totalPages} pages total)`,
          { count: files.length, pages: totals.totalPages }
        )
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast.error(
        tr('errors.generic', `処理中にエラーが発生しました: ${message}`, `An error occurred: ${message}`, {
          message,
        })
      );
    } finally {
      setIsMerging(false);
    }
  };

  const isBusy = isLoadingFiles || isMerging;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
            <Layers className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {tr('merge.title', 'PDF結合', 'Merge PDFs')}
          </h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {tr(
            'merge.subtitle',
            '複数のPDFファイルを好きな順番に並び替えて、1つのPDFに結合します。',
            'Combine multiple PDF documents in any order into a single file.'
          )}
        </p>
      </div>

      {/* Upload DropZone */}
      <DropZone
        accept=".pdf,application/pdf"
        multiple
        compact={files.length > 0}
        disabled={isBusy}
        onFilesSelected={handleFilesSelected}
        title={
          files.length > 0
            ? tr('merge.addMore', 'PDFを追加', 'Add More PDFs')
            : tr('dropzone.titlePdfs', 'PDFファイルをここにドラッグ＆ドロップ（複数可）', 'Drag & drop PDF files here')
        }
        subtitle={tr(
          'dropzone.subtitle',
          'またはクリックしてファイルを選択',
          'or click to browse from your device'
        )}
        hint={tr(
          'dropzone.hintPdf',
          'PDF形式に対応・ブラウザ内のみで処理されます',
          'PDF files only — processed locally in your browser'
        )}
      />

      {/* Loading progress banner */}
      {isLoadingFiles && loadingProgress && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/30">
          <div className="mb-2 flex items-center justify-between text-xs font-medium text-indigo-700 dark:text-indigo-300">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              {tr(
                'common.loading',
                '読み込み中...',
                'Loading...'
              )}{' '}
              ({loadingProgress.current} / {loadingProgress.total})
            </span>
            <span className="tabular-nums">
              {Math.round((loadingProgress.current / loadingProgress.total) * 100)}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-indigo-200/70 dark:bg-indigo-900/60">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all duration-200 dark:bg-indigo-400"
              style={{
                width: `${Math.round((loadingProgress.current / loadingProgress.total) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* File List & Controls */}
      {files.length > 0 && (
        <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {tr(
                  'merge.fileList',
                  `結合するファイル（${files.length}件・合計 ${totals.totalPages} ページ）`,
                  `Files to Merge (${files.length} files, ${totals.totalPages} pages total)`,
                  { count: files.length, pages: totals.totalPages }
                )}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {formatFileSize(totals.totalSize)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {files.length > 1 && (
                <button
                  type="button"
                  onClick={sortByName}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                  {tr('merge.sortName', '名前順', 'Sort A–Z')}
                </button>
              )}
              <button
                type="button"
                onClick={clearAll}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50 dark:border-slate-700 dark:text-rose-400 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {tr('common.clearAll', 'すべてクリア', 'Clear All')}
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tr('merge.dragHint', 'ドラッグまたは上下ボタンで順番を変更できます', 'Drag items or use Up/Down buttons to reorder')}
          </p>

          {/* Draggable File List */}
          <ul
            className="flex flex-col gap-2"
            aria-label={tr('merge.title', 'PDF結合', 'Merge PDFs')}
          >
            {files.map((item, index) => {
              const isDragging = dragIndex === index;
              const isDragOver = dragOverIndex === index && dragIndex !== index;

              return (
                <li
                  key={item.id}
                  draggable={!isBusy}
                  onDragStart={(e) => handleDragStart(e, index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDragLeave={(e) => handleDragLeave(e, index)}
                  onDrop={(e) => handleDrop(e, index)}
                  onDragEnd={handleDragEnd}
                  className={[
                    'group flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-all duration-150',
                    isDragging
                      ? 'scale-[0.99] border-indigo-400 bg-indigo-50/40 opacity-50 dark:border-indigo-500 dark:bg-indigo-950/30'
                      : isDragOver
                        ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/30 dark:border-indigo-400 dark:bg-indigo-950/40'
                        : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700 dark:hover:bg-slate-800/60',
                  ].join(' ')}
                >
                  {/* Drag handle + order badge */}
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className="cursor-grab text-slate-400 transition-colors group-hover:text-slate-600 active:cursor-grabbing dark:text-slate-500 dark:group-hover:text-slate-300"
                      title={tr('merge.dragHint', 'ドラッグまたは上下ボタンで順番を変更できます', 'Drag items or use Up/Down buttons to reorder')}
                      aria-hidden="true"
                    >
                      <GripVertical className="h-4 w-4" />
                    </span>
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100 text-xs font-bold tabular-nums text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                      {index + 1}
                    </span>
                  </div>

                  {/* File info */}
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <FileText className="h-5 w-5 shrink-0 text-slate-400 dark:text-slate-500" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="tabular-nums">
                          {tr('common.pages', `${item.pageCount} ページ`, `${item.pageCount} pages`, {
                            count: item.pageCount,
                          })}
                        </span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-700">•</span>
                        <span className="tabular-nums">{formatFileSize(item.size)}</span>
                      </p>
                    </div>
                  </div>

                  {/* Accessible reorder & remove controls */}
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0 || isBusy}
                      onClick={() => moveItem(index, index - 1)}
                      title={tr('common.moveUp', '上へ移動', 'Move Up')}
                      aria-label={`${item.name} — ${tr('common.moveUp', '上へ移動', 'Move Up')}`}
                      className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={index === files.length - 1 || isBusy}
                      onClick={() => moveItem(index, index + 1)}
                      title={tr('common.moveDown', '下へ移動', 'Move Down')}
                      aria-label={`${item.name} — ${tr('common.moveDown', '下へ移動', 'Move Down')}`}
                      className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => removeItem(item.id)}
                      title={tr('common.remove', '削除', 'Remove')}
                      aria-label={`${item.name} — ${tr('common.remove', '削除', 'Remove')}`}
                      className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:text-slate-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Output Filename + Merge Action */}
          <div className="mt-1 flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 sm:flex-row sm:items-end dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex-1">
              <label
                htmlFor="merge-output-filename"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {tr('common.outputFilename', '出力ファイル名', 'Output Filename')}
              </label>
              <input
                id="merge-output-filename"
                type="text"
                value={outputFilename}
                onChange={(e) => setOutputFilename(e.target.value)}
                disabled={isBusy}
                placeholder={tr('merge.defaultFilename', 'merged.pdf', 'merged.pdf')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs transition-colors focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-indigo-400"
              />
            </div>

            <button
              type="button"
              onClick={handleMerge}
              disabled={files.length < 2 || isBusy}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:focus:ring-offset-slate-900"
            >
              {isMerging ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {tr('common.processing', '処理中...', 'Processing...')}
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  {tr('merge.action', 'PDFを結合してダウンロード', 'Merge & Download PDF')}
                </>
              )}
            </button>
          </div>

          {files.length === 1 && (
            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              {tr(
                'merge.needTwoFiles',
                '結合するには2つ以上のPDFファイルを追加してください。',
                'Add at least 2 PDF files to merge.'
              )}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
