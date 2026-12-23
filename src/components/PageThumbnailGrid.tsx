import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  GripVertical,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { renderPdfThumbnails } from '../core';
import { useI18n } from '../i18n/useI18n';
import type { PageDescriptor, PdfSource, TranslationParams } from '../types/pdf';

export interface PageBadgeInfo {
  label: string;
  colorClass?: string;
}

export interface PageThumbnailGridProps {
  /** Source PDF bytes used to asynchronously render page thumbnails */
  pdfSource: PdfSource | null;
  /** Ordered list of pages to display */
  pages: PageDescriptor[];
  /** Enable HTML5 drag-and-drop and accessible move buttons */
  allowReorder?: boolean;
  /** Enable 90° left/right page rotation buttons */
  allowRotate?: boolean;
  /** Enable selection checkbox / toggle */
  allowSelect?: boolean;
  /** Enable page deletion button */
  allowDelete?: boolean;
  /** Allow deleting the final remaining page (default: false) */
  canDeleteLast?: boolean;
  /** Thumbnail render scale passed to renderPdfThumbnails (default: 0.4) */
  thumbnailScale?: number;
  onReorder?: (fromIndex: number, toIndex: number) => void;
  onRotate?: (pageId: string, delta: 90 | -90) => void;
  onToggleSelect?: (pageId: string) => void;
  onDelete?: (pageId: string) => void;
  onPageClick?: (page: PageDescriptor, index: number) => void;
  /** Optional badge displayed on each page card (e.g. split group label) */
  getPageBadge?: (page: PageDescriptor, index: number) => PageBadgeInfo | null;
  /** Optional highlight state for a page card */
  isPageHighlighted?: (page: PageDescriptor, index: number) => boolean;
  /** Optional dimmed state for excluded pages */
  isPageDimmed?: (page: PageDescriptor, index: number) => boolean;
  emptyMessage?: string;
  className?: string;
}

function clonePdfSource(source: PdfSource): Uint8Array {
  if (source instanceof Uint8Array) {
    return source.slice();
  }
  return new Uint8Array(source.slice(0));
}

export function PageThumbnailGrid({
  pdfSource,
  pages,
  allowReorder = false,
  allowRotate = false,
  allowSelect = false,
  allowDelete = false,
  canDeleteLast = false,
  thumbnailScale = 0.4,
  onReorder,
  onRotate,
  onToggleSelect,
  onDelete,
  onPageClick,
  getPageBadge,
  isPageHighlighted,
  isPageDimmed,
  emptyMessage,
  className = '',
}: PageThumbnailGridProps) {
  const { t, locale } = useI18n();
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [isRendering, setIsRendering] = useState(false);
  const [renderFailed, setRenderFailed] = useState(false);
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

  useEffect(() => {
    if (!pdfSource) {
      setThumbnails({});
      setIsRendering(false);
      setRenderFailed(false);
      return;
    }

    let cancelled = false;
    setThumbnails({});
    setIsRendering(true);
    setRenderFailed(false);

    const safeCopy = clonePdfSource(pdfSource);

    renderPdfThumbnails(safeCopy, {
      scale: thumbnailScale,
      onPageRendered: (pageNumber, dataUrl) => {
        if (cancelled) return;
        setThumbnails((prev) => {
          if (prev[pageNumber] === dataUrl) return prev;
          return { ...prev, [pageNumber]: dataUrl };
        });
      },
    })
      .then((rendered) => {
        if (cancelled) return;
        setThumbnails((prev) => {
          const next = { ...prev };
          for (const item of rendered) {
            if (item.dataUrl) {
              next[item.pageNumber] = item.dataUrl;
            }
          }
          return next;
        });
        setIsRendering(false);
      })
      .catch(() => {
        if (cancelled) return;
        setRenderFailed(true);
        setIsRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pdfSource, thumbnailScale]);

  const canReorder = Boolean(allowReorder && onReorder);
  const canRotate = Boolean(allowRotate && onRotate);
  const canSelect = Boolean(allowSelect && onToggleSelect);
  const canDelete = Boolean(allowDelete && onDelete);
  const hasFooterActions = canReorder || canRotate || canDelete;

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    if (!canReorder) return;
    setDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    if (!canReorder) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    if (!canReorder) return;
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    if (dragOverIndex === index) {
      setDragOverIndex(null);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, toIndex: number) => {
    if (!canReorder || !onReorder) return;
    e.preventDefault();
    const raw = e.dataTransfer.getData('text/plain');
    const parsedFrom = dragIndex !== null ? dragIndex : Number.parseInt(raw, 10);
    setDragIndex(null);
    setDragOverIndex(null);
    if (!Number.isNaN(parsedFrom) && parsedFrom !== toIndex && parsedFrom >= 0 && parsedFrom < pages.length) {
      onReorder(parsedFrom, toIndex);
    }
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  if (pages.length === 0) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/40 ${className}`}
      >
        <FileText className="mb-3 h-8 w-8 text-slate-400 dark:text-slate-500" />
        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
          {emptyMessage ?? tr('thumbnail.empty', '表示するページがありません', 'No pages to display')}
        </p>
      </div>
    );
  }

  return (
    <div
      className={`grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 ${className}`}
      role="list"
      aria-label={tr('thumbnail.gridLabel', 'ページサムネイル一覧', 'Page thumbnails')}
    >
      {pages.map((page, index) => {
        const thumbUrl = page.thumbnailUrl ?? thumbnails[page.originalPageNumber];
        const badge = getPageBadge ? getPageBadge(page, index) : null;
        const highlighted = isPageHighlighted ? isPageHighlighted(page, index) : false;
        const dimmed = isPageDimmed ? isPageDimmed(page, index) : false;
        const isDragging = dragIndex === index;
        const isDragOver = dragOverIndex === index && dragIndex !== index;
        const isClickable = Boolean(onPageClick || canSelect);
        const isSideways = page.rotation === 90 || page.rotation === 270;
        const deleteDisabled = !canDeleteLast && pages.length <= 1;

        const handleCardClick = () => {
          if (onPageClick) {
            onPageClick(page, index);
          } else if (canSelect && onToggleSelect) {
            onToggleSelect(page.id);
          }
        };

        const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (!isClickable) return;
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardClick();
          }
        };

        return (
          <div
            key={page.id}
            role="listitem"
            draggable={canReorder}
            onDragStart={(e) => handleDragStart(e, index)}
            onDragOver={(e) => handleDragOver(e, index)}
            onDragLeave={(e) => handleDragLeave(e, index)}
            onDrop={(e) => handleDrop(e, index)}
            onDragEnd={handleDragEnd}
            onClick={isClickable ? handleCardClick : undefined}
            onKeyDown={isClickable ? handleCardKeyDown : undefined}
            tabIndex={isClickable ? 0 : undefined}
            className={[
              'group relative flex flex-col rounded-xl border bg-white p-2.5 shadow-xs transition-all duration-150 dark:bg-slate-900',
              isClickable ? 'cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/70' : '',
              canReorder ? 'select-none' : '',
              isDragging ? 'scale-[0.98] opacity-40 ring-2 ring-indigo-400' : '',
              isDragOver
                ? 'border-indigo-500 ring-2 ring-indigo-500/60 dark:border-indigo-400'
                : page.selected
                  ? 'border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-500/30 dark:border-indigo-400 dark:bg-indigo-950/30'
                  : highlighted
                    ? 'border-indigo-400 ring-1 ring-indigo-400/50 dark:border-indigo-500'
                    : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700',
              dimmed ? 'opacity-45 hover:opacity-75' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {/* Top metadata / selection bar */}
            <div className="mb-2 flex items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                {canSelect && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect?.(page.id);
                    }}
                    aria-pressed={page.selected}
                    aria-label={tr(
                      'thumbnail.selectPage',
                      `ページ ${index + 1} を選択`,
                      `Select page ${index + 1}`,
                      { page: index + 1 }
                    )}
                    className={[
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors',
                      page.selected
                        ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                        : 'border-slate-300 bg-white text-transparent hover:border-indigo-400 dark:border-slate-600 dark:bg-slate-800',
                    ].join(' ')}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  </button>
                )}

                <span className="truncate text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                  {tr('thumbnail.pageNumber', `P.${index + 1}`, `P.${index + 1}`, {
                    page: index + 1,
                  })}
                </span>

                {page.originalPageNumber !== index + 1 && (
                  <span
                    className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium tabular-nums text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                    title={tr(
                      'thumbnail.originalPage',
                      `元のページ: ${page.originalPageNumber}`,
                      `Original page: ${page.originalPageNumber}`,
                      { page: page.originalPageNumber }
                    )}
                  >
                    ({page.originalPageNumber})
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {badge && (
                  <span
                    className={
                      badge.colorClass ??
                      'rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300'
                    }
                  >
                    {badge.label}
                  </span>
                )}
                {canReorder && (
                  <span
                    className="cursor-grab text-slate-400 transition-colors group-hover:text-slate-600 active:cursor-grabbing dark:text-slate-500 dark:group-hover:text-slate-300"
                    title={tr('thumbnail.dragToReorder', 'ドラッグして並べ替え', 'Drag to reorder')}
                    aria-hidden="true"
                  >
                    <GripVertical className="h-4 w-4" />
                  </span>
                )}
              </div>
            </div>

            {/* Thumbnail stage */}
            <div className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg bg-slate-100/90 p-2 dark:bg-slate-800/80">
              {thumbUrl ? (
                <img
                  src={thumbUrl}
                  alt={tr(
                    'thumbnail.pageAlt',
                    `ページ ${page.originalPageNumber} のプレビュー`,
                    `Preview of page ${page.originalPageNumber}`,
                    { page: page.originalPageNumber }
                  )}
                  draggable={false}
                  style={{
                    transform: `rotate(${page.rotation}deg)${isSideways ? ' scale(0.76)' : ''}`,
                  }}
                  className="max-h-full max-w-full rounded-xs object-contain shadow-xs transition-transform duration-200"
                />
              ) : isRendering && !renderFailed ? (
                <div
                  className="flex h-full w-full flex-col justify-between rounded bg-white/80 p-3 shadow-xs animate-pulse dark:bg-slate-900/70"
                  aria-label={tr('organize.thumbnailLoading', 'サムネイル生成中...', 'Rendering thumbnails...')}
                >
                  <div className="space-y-2">
                    <div className="h-2 w-2/3 rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="h-2 w-full rounded bg-slate-200 dark:bg-slate-700" />
                    <div className="h-2 w-5/6 rounded bg-slate-200 dark:bg-slate-700" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="h-2 w-full rounded bg-slate-200/80 dark:bg-slate-700/80" />
                    <div className="h-2 w-3/4 rounded bg-slate-200/80 dark:bg-slate-700/80" />
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    transform: `rotate(${page.rotation}deg)`,
                  }}
                  className="flex flex-col items-center justify-center gap-1.5 text-slate-400 transition-transform duration-200 dark:text-slate-500"
                >
                  <FileText className="h-9 w-9 stroke-[1.5]" />
                  <span className="text-xs font-medium tabular-nums">
                    {tr('common.page', `ページ ${page.originalPageNumber}`, `Page ${page.originalPageNumber}`, {
                      number: page.originalPageNumber,
                    })}
                  </span>
                </div>
              )}

              {/* Rotation angle badge */}
              {page.rotation !== 0 && (
                <span className="absolute right-1.5 bottom-1.5 rounded-md bg-indigo-600/90 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white shadow-xs">
                  {tr('organize.rotatedBadge', `${page.rotation}°`, `${page.rotation}°`, {
                    angle: page.rotation,
                  })}
                </span>
              )}
            </div>

            {/* Footer actions */}
            {hasFooterActions && (
              <div
                className="mt-2 flex items-center justify-between gap-1 border-t border-slate-100 pt-2 dark:border-slate-800"
                onClick={(e) => e.stopPropagation()}
              >
                {canReorder ? (
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => onReorder?.(index, index - 1)}
                      title={tr('common.moveLeft', '前へ移動', 'Move Left')}
                      aria-label={`${tr('common.page', `ページ ${index + 1}`, `Page ${index + 1}`, { number: index + 1 })} — ${tr('common.moveLeft', '前へ移動', 'Move Left')}`}
                      className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === pages.length - 1}
                      onClick={() => onReorder?.(index, index + 1)}
                      title={tr('common.moveRight', '後ろへ移動', 'Move Right')}
                      aria-label={`${tr('common.page', `ページ ${index + 1}`, `Page ${index + 1}`, { number: index + 1 })} — ${tr('common.moveRight', '後ろへ移動', 'Move Right')}`}
                      className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-0.5">
                  {canRotate && (
                    <>
                      <button
                        type="button"
                        onClick={() => onRotate?.(page.id, -90)}
                        title={tr('common.rotateLeft', '左に90°回転', 'Rotate Left 90°')}
                        aria-label={`${tr('common.page', `ページ ${index + 1}`, `Page ${index + 1}`, { number: index + 1 })} — ${tr('common.rotateLeft', '左に90°回転', 'Rotate Left 90°')}`}
                        className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRotate?.(page.id, 90)}
                        title={tr('common.rotateRight', '右に90°回転', 'Rotate Right 90°')}
                        aria-label={`${tr('common.page', `ページ ${index + 1}`, `Page ${index + 1}`, { number: index + 1 })} — ${tr('common.rotateRight', '右に90°回転', 'Rotate Right 90°')}`}
                        className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      disabled={deleteDisabled}
                      onClick={() => onDelete?.(page.id)}
                      title={
                        deleteDisabled
                          ? tr('organize.noPagesLeft', '最低1ページは残す必要があります', 'At least one page must remain')
                          : tr('common.delete', '削除', 'Delete')
                      }
                      aria-label={`${tr('common.page', `ページ ${index + 1}`, `Page ${index + 1}`, { number: index + 1 })} — ${tr('common.delete', '削除', 'Delete')}`}
                      className="rounded-md p-1 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
