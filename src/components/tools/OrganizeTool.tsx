import { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileOutput,
  FileText,
  LayoutGrid,
  Loader2,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { extractPages, inspectPdf, organizePdf } from '../../core';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { useI18n } from '../../i18n/useI18n';
import type {
  OrganizePageSpec,
  PageDescriptor,
  PdfDocumentInfo,
  RotationAngle,
  TranslationParams,
} from '../../types/pdf';
import { createOutputFilename, downloadBytes, sanitizeFilename } from '../../utils/download';
import { formatFileSize } from '../../utils/fileSize';
import { DropZone } from '../DropZone';
import { PageThumbnailGrid } from '../PageThumbnailGrid';
import { useToast } from '../Toast';

function rotateAngle(current: RotationAngle, delta: 90 | -90): RotationAngle {
  const next = (((current + delta) % 360) + 360) % 360;
  return next as RotationAngle;
}

function buildInitialPages(info: PdfDocumentInfo): PageDescriptor[] {
  return info.pages.map((p) => ({
    id: `org-page-${p.pageIndex}`,
    sourcePageIndex: p.pageIndex,
    originalPageNumber: p.pageNumber,
    rotation: 0,
    selected: false,
  }));
}

function ensurePdfExtension(name: string, fallback: string): string {
  const sanitized = sanitizeFilename(name.trim() || fallback);
  return sanitized.toLowerCase().endsWith('.pdf') ? sanitized : `${sanitized}.pdf`;
}

export function OrganizeTool() {
  const { t, locale } = useI18n();
  const toast = useToast();

  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [docInfo, setDocInfo] = useState<PdfDocumentInfo | null>(null);
  const [pages, setPages] = useState<PageDescriptor[]>([]);
  const [outputFilename, setOutputFilename] = useState('organized.pdf');

  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);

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

  const selectedPages = useMemo(() => pages.filter((p) => p.selected), [pages]);
  const selectedCount = selectedPages.length;
  const allSelected = pages.length > 0 && selectedCount === pages.length;

  const hasChanges = useMemo(() => {
    if (!docInfo) return false;
    if (pages.length !== docInfo.pageCount) return true;
    for (let i = 0; i < pages.length; i++) {
      if (pages[i].sourcePageIndex !== i || pages[i].rotation !== 0) {
        return true;
      }
    }
    return false;
  }, [docInfo, pages]);

  const changeStats = useMemo(() => {
    if (!docInfo) return { deleted: 0, rotated: 0 };
    const deleted = Math.max(0, docInfo.pageCount - pages.length);
    const rotated = pages.filter((p) => p.rotation !== 0).length;
    return { deleted, rotated };
  }, [docInfo, pages]);

  const handleFilesSelected = async (selectedFiles: File[]) => {
    const selected = selectedFiles[0];
    if (!selected) return;

    setIsLoading(true);
    try {
      const buffer = await selected.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const info = await inspectPdf(bytes);

      setFile(selected);
      setPdfBytes(bytes);
      setDocInfo(info);
      setPages(buildInitialPages(info));
      setOutputFilename(createOutputFilename(selected.name, 'organized', 'pdf'));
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
    setPages([]);
    setOutputFilename('organized.pdf');
  };

  const handleResetChanges = () => {
    if (!docInfo) return;
    setPages(buildInitialPages(docInfo));
    toast.info(tr('organize.resetConfirm', '変更をすべて元に戻しました', 'Reverted all page changes'));
  };

  const handleReorder = (fromIndex: number, toIndex: number) => {
    setPages((prev) => {
      if (fromIndex === toIndex || toIndex < 0 || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleRotatePage = (pageId: string, delta: 90 | -90) => {
    setPages((prev) =>
      prev.map((page) =>
        page.id === pageId ? { ...page, rotation: rotateAngle(page.rotation, delta) } : page
      )
    );
  };

  const handleToggleSelect = (pageId: string) => {
    setPages((prev) =>
      prev.map((page) => (page.id === pageId ? { ...page, selected: !page.selected } : page))
    );
  };

  const handleDeletePage = (pageId: string) => {
    setPages((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((page) => page.id !== pageId);
    });
  };

  const handleSelectAllToggle = () => {
    setPages((prev) => prev.map((page) => ({ ...page, selected: !allSelected })));
  };

  const handleRotateSelected = (delta: 90 | -90) => {
    if (selectedCount === 0) return;
    setPages((prev) =>
      prev.map((page) =>
        page.selected ? { ...page, rotation: rotateAngle(page.rotation, delta) } : page
      )
    );
  };

  const handleRotateAll = (delta: 90 | -90) => {
    setPages((prev) =>
      prev.map((page) => ({ ...page, rotation: rotateAngle(page.rotation, delta) }))
    );
  };

  const handleDeleteSelected = () => {
    if (selectedCount === 0) return;
    if (selectedCount >= pages.length) {
      toast.error(
        tr('organize.noPagesLeft', '最低1ページは残す必要があります', 'At least one page must remain')
      );
      return;
    }
    setPages((prev) => prev.filter((page) => !page.selected));
  };

  const isBusy = isLoading || isExporting || isExtracting;

  useKeyboardShortcuts([
    {
      key: 'Escape',
      enabled: Boolean(docInfo) && selectedCount > 0 && !isBusy,
      handler: () => {
        setPages((prev) => prev.map((p) => ({ ...p, selected: false })));
      },
      description: tr('shortcuts.escape', '選択解除 / 閉じる', 'Clear Selection / Close'),
    },
    {
      key: 'Delete',
      enabled: Boolean(docInfo) && selectedCount > 0 && !isBusy,
      handler: handleDeleteSelected,
      description: tr('shortcuts.deleteSelected', '選択ページを削除', 'Delete Selected Pages'),
    },
    {
      key: 'Backspace',
      enabled: Boolean(docInfo) && selectedCount > 0 && !isBusy,
      handler: handleDeleteSelected,
      description: tr('shortcuts.deleteSelected', '選択ページを削除', 'Delete Selected Pages'),
    },
  ]);

  const handleExtractSelected = async () => {
    if (!pdfBytes || !file || selectedPages.length === 0) return;

    setIsExtracting(true);
    try {
      const hasRotation = selectedPages.some((p) => p.rotation !== 0);
      let extractedBytes: Uint8Array;

      if (hasRotation) {
        const specs: OrganizePageSpec[] = selectedPages.map((p) => ({
          sourcePageIndex: p.sourcePageIndex,
          rotation: p.rotation,
        }));
        extractedBytes = await organizePdf(pdfBytes, specs);
      } else {
        extractedBytes = await extractPages(
          pdfBytes,
          selectedPages.map((p) => p.sourcePageIndex)
        );
      }

      const filename = createOutputFilename(file.name, 'extracted', 'pdf');
      downloadBytes(extractedBytes, filename, 'application/pdf');
      toast.success(
        tr(
          'organize.extractSuccess',
          `選択した${selectedPages.length}ページを抽出しました`,
          `Extracted ${selectedPages.length} selected page(s)`,
          { count: selectedPages.length }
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
      setIsExtracting(false);
    }
  };

  const handleExport = async () => {
    if (!pdfBytes || !file || pages.length === 0) return;

    setIsExporting(true);
    try {
      const specs: OrganizePageSpec[] = pages.map((p) => ({
        sourcePageIndex: p.sourcePageIndex,
        rotation: p.rotation,
      }));
      const organizedBytes = await organizePdf(pdfBytes, specs);
      const fallbackName = createOutputFilename(file.name, 'organized', 'pdf');
      const finalFilename = ensurePdfExtension(outputFilename, fallbackName);
      downloadBytes(organizedBytes, finalFilename, 'application/pdf');
      toast.success(
        tr(
          'organize.success',
          `整理したPDFを書き出しました（${pages.length}ページ）`,
          `Exported organized PDF (${pages.length} pages)`,
          { count: pages.length }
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
      setIsExporting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
            <LayoutGrid className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {tr('organize.title', 'ページ整理', 'Organize Pages')}
          </h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {tr(
            'organize.subtitle',
            'サムネイルをドラッグして並び替え、回転・削除・選択ページの抽出ができます。',
            'Drag thumbnails to reorder, rotate, delete, or extract selected pages.'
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
            title={tr(
              'dropzone.titlePdf',
              'PDFファイルをここにドラッグ＆ドロップ',
              'Drag & drop a PDF file here'
            )}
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
          {isLoading && (
            <div className="flex items-center justify-center gap-2 py-4 text-sm text-indigo-600 dark:text-indigo-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              {tr('common.loading', '読み込み中...', 'Loading...')}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* File Header + Status */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <FileText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {file.name}
                  </p>
                  {hasChanges && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      {tr('organize.modified', '編集済み', 'Modified')}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span className="tabular-nums">
                    {tr(
                      'organize.pageCountInfo',
                      `元のページ数: ${docInfo.pageCount} → 現在: ${pages.length}`,
                      `Original: ${docInfo.pageCount} pages → Current: ${pages.length} pages`,
                      { original: docInfo.pageCount, current: pages.length }
                    )}
                  </span>
                  <span className="mx-1.5 text-slate-300 dark:text-slate-700">•</span>
                  <span className="tabular-nums">{formatFileSize(docInfo.fileSize)}</span>
                  {changeStats.rotated > 0 && (
                    <>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-700">•</span>
                      <span>
                        {tr(
                          'organize.rotatedCount',
                          `${changeStats.rotated} ページ回転`,
                          `${changeStats.rotated} rotated`,
                          { count: changeStats.rotated }
                        )}
                      </span>
                    </>
                  )}
                  {changeStats.deleted > 0 && (
                    <>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-700">•</span>
                      <span>
                        {tr(
                          'organize.deletedCount',
                          `${changeStats.deleted} ページ削除`,
                          `${changeStats.deleted} deleted`,
                          { count: changeStats.deleted }
                        )}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetChanges}
                disabled={!hasChanges || isBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Undo2 className="h-3.5 w-3.5" />
                {tr('common.reset', 'リセット', 'Reset')}
              </button>
              <button
                type="button"
                onClick={resetFile}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
                {tr('common.changeFile', '別のファイルを選択', 'Choose Another File')}
              </button>
            </div>
          </div>

          {/* Batch Selection & Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllToggle}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {allSelected ? (
                  <>
                    <CheckSquare className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    {tr('common.deselectAll', '選択を解除', 'Deselect All')}
                  </>
                ) : (
                  <>
                    <Square className="h-3.5 w-3.5 text-slate-400" />
                    {tr('common.selectAll', 'すべて選択', 'Select All')}
                  </>
                )}
              </button>

              {selectedCount > 0 ? (
                <>
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
                    {tr('common.selected', `${selectedCount} 件選択中`, `${selectedCount} selected`, {
                      count: selectedCount,
                    })}
                  </span>

                  <div className="h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() => handleRotateSelected(-90)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {tr('organize.rotateSelectedLeft', '選択を左回転', 'Rotate Selected Left')}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRotateSelected(90)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    {tr('organize.rotateSelectedRight', '選択を右回転', 'Rotate Selected Right')}
                  </button>

                  <button
                    type="button"
                    onClick={handleExtractSelected}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950/80"
                  >
                    {isExtracting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileOutput className="h-3.5 w-3.5" />
                    )}
                    {tr(
                      'organize.extractSelected',
                      `選択ページを抽出（${selectedCount}）`,
                      `Extract Selected (${selectedCount})`,
                      { count: selectedCount }
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    disabled={isBusy || selectedCount >= pages.length}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {tr(
                      'organize.deleteSelected',
                      `選択ページを削除（${selectedCount}）`,
                      `Delete Selected (${selectedCount})`,
                      { count: selectedCount }
                    )}
                  </button>
                </>
              ) : (
                <>
                  <div className="h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => handleRotateAll(-90)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {tr('organize.rotateAllLeft', '全ページ左回転', 'Rotate all left')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRotateAll(90)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    {tr('organize.rotateAllRight', '全ページ右回転', 'Rotate all right')}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Visual Page Thumbnail Workspace */}
          <PageThumbnailGrid
            pdfSource={pdfBytes}
            pages={pages}
            allowReorder
            allowRotate
            allowSelect
            allowDelete
            canDeleteLast={false}
            onReorder={handleReorder}
            onRotate={handleRotatePage}
            onToggleSelect={handleToggleSelect}
            onDelete={handleDeletePage}
          />

          {/* Export Footer Bar */}
          <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-end dark:border-slate-800 dark:bg-slate-900">
            <div className="flex-1">
              <label
                htmlFor="organize-output-filename"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {tr('common.outputFilename', '出力ファイル名', 'Output Filename')}
              </label>
              <input
                id="organize-output-filename"
                type="text"
                value={outputFilename}
                onChange={(e) => setOutputFilename(e.target.value)}
                disabled={isBusy}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs transition-colors focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-400"
              />
            </div>

            <button
              type="button"
              onClick={handleExport}
              disabled={pages.length === 0 || isBusy}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:focus:ring-offset-slate-900"
            >
              {isExporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {tr('common.processing', '処理中...', 'Processing...')}
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  {tr('organize.exportAction', '整理したPDFを保存', 'Export Organized PDF')}
                </>
              )}
            </button>
          </section>
        </>
      )}
    </div>
  );
}
