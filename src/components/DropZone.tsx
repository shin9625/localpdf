import {
  useCallback,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { AlertCircle, CheckCircle2, FileUp, UploadCloud } from 'lucide-react';
import { useI18n } from '../i18n/useI18n';
import type { DropZoneProps } from '../types/pdf';
import { formatFileSize } from '../utils/fileSize';

const MIME_TO_EXTENSIONS: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

function matchesAccept(file: File, accept: string): boolean {
  const tokens = accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) {
    return true;
  }

  const fileName = file.name.toLowerCase();
  const fileType = file.type.toLowerCase();

  return tokens.some((token) => {
    if (token === '*/*') {
      return true;
    }
    if (token.startsWith('.')) {
      return fileName.endsWith(token);
    }
    if (token.endsWith('/*')) {
      const prefix = token.slice(0, -1);
      if (fileType.startsWith(prefix)) {
        return true;
      }
      if (!fileType && prefix === 'image/') {
        return /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName);
      }
      return false;
    }
    if (fileType === token) {
      return true;
    }
    if (!fileType && MIME_TO_EXTENSIONS[token]) {
      return MIME_TO_EXTENSIONS[token].some((ext) => fileName.endsWith(ext));
    }
    return false;
  });
}

function formatAcceptedLabels(accept: string): string {
  const tokens = accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const labels = new Set<string>();
  for (const token of tokens) {
    if (token === '.pdf' || token === 'application/pdf') {
      labels.add('PDF');
    } else if (token === '.png' || token === 'image/png') {
      labels.add('PNG');
    } else if (token === '.jpg' || token === '.jpeg' || token === 'image/jpeg') {
      labels.add('JPEG');
    } else if (token === '.webp' || token === 'image/webp') {
      labels.add('WebP');
    } else if (token === 'image/*') {
      labels.add('PNG / JPEG');
    } else if (token.startsWith('.')) {
      labels.add(token.slice(1).toUpperCase());
    }
  }

  return Array.from(labels).join(', ');
}

export function DropZone({
  accept,
  multiple = false,
  onFilesSelected,
  title,
  subtitle,
  hint,
  disabled = false,
  compact = false,
  maxFileSizeBytes,
  className = '',
}: DropZoneProps) {
  const { locale, t } = useI18n();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [lastSelection, setLastSelection] = useState<{
    count: number;
    totalSize: number;
  } | null>(null);

  const acceptedLabel = formatAcceptedLabels(accept);

  const processFiles = useCallback(
    (fileList: FileList | File[]) => {
      if (disabled) {
        return;
      }

      const incoming = Array.from(fileList);
      if (incoming.length === 0) {
        return;
      }

      const validFiles: File[] = [];
      let invalidTypeCount = 0;
      let oversizedCount = 0;

      for (const file of incoming) {
        if (!matchesAccept(file, accept)) {
          invalidTypeCount += 1;
          continue;
        }
        if (maxFileSizeBytes !== undefined && file.size > maxFileSizeBytes) {
          oversizedCount += 1;
          continue;
        }
        validFiles.push(file);
      }

      const errors: string[] = [];
      if (invalidTypeCount > 0) {
        const firstInvalid = incoming.find((f) => !matchesAccept(f, accept));
        errors.push(
          t('dropzone.invalidType', { name: firstInvalid?.name ?? acceptedLabel ?? accept }),
        );
      }
      if (oversizedCount > 0 && maxFileSizeBytes !== undefined) {
        const firstOversized = incoming.find((f) => f.size > maxFileSizeBytes);
        const maxLabel = formatFileSize(maxFileSizeBytes);
        errors.push(
          t('dropzone.fileTooLarge', {
            name: firstOversized?.name ?? '',
            max: maxLabel,
          }),
        );
      }

      setValidationError(errors.length > 0 ? errors.join(' / ') : null);

      const selected = multiple ? validFiles : validFiles.slice(0, 1);
      if (selected.length > 0) {
        const totalSize = selected.reduce((sum, f) => sum + f.size, 0);
        setLastSelection({ count: selected.length, totalSize });
        onFilesSelected(selected);
      }
    },
    [accept, acceptedLabel, disabled, maxFileSizeBytes, multiple, onFilesSelected, t],
  );

  const handleOpenPicker = useCallback(() => {
    if (disabled) {
      return;
    }
    inputRef.current?.click();
  }, [disabled]);

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (event.target.files) {
        processFiles(event.target.files);
      }
      event.target.value = '';
    },
    [processFiles],
  );

  const handleDragEnter = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (disabled) {
        return;
      }
      dragDepthRef.current += 1;
      setIsDragging(true);
    },
    [disabled],
  );

  const handleDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (disabled) {
        return;
      }
      event.dataTransfer.dropEffect = 'copy';
    },
    [disabled],
  );

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      dragDepthRef.current = 0;
      setIsDragging(false);
      if (disabled) {
        return;
      }
      if (event.dataTransfer.files) {
        processFiles(event.dataTransfer.files);
      }
    },
    [disabled, processFiles],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (disabled) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleOpenPicker();
      }
    },
    [disabled, handleOpenPicker],
  );

  const resolvedTitle = title ?? t('dropzone.title');
  const resolvedSubtitle = subtitle ?? t('dropzone.subtitle');

  const resolvedHint =
    hint ??
    (acceptedLabel
      ? maxFileSizeBytes !== undefined
        ? `${acceptedLabel} · Max ${formatFileSize(maxFileSizeBytes)}`
        : acceptedLabel
      : undefined);

  return (
    <div className={`w-full ${className}`}>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-labelledby={`${inputId}-title`}
        onClick={handleOpenPicker}
        onKeyDown={handleKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={[
          'group relative flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed text-center transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500',
          compact ? 'px-5 py-5' : 'px-6 py-10 sm:py-12',
          disabled
            ? 'cursor-not-allowed border-slate-200 bg-slate-100/70 opacity-60 dark:border-slate-800 dark:bg-slate-900/40'
            : isDragging
              ? 'scale-[1.005] border-indigo-500 bg-indigo-50/80 shadow-md shadow-indigo-500/10 dark:border-indigo-400 dark:bg-indigo-950/40'
              : 'border-slate-300/90 bg-white/80 hover:border-indigo-400 hover:bg-indigo-50/35 dark:border-slate-700/80 dark:bg-slate-900/60 dark:hover:border-indigo-500/80 dark:hover:bg-indigo-950/20',
        ].join(' ')}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={handleInputChange}
          className="sr-only"
          tabIndex={-1}
        />

        <div
          className={[
            'flex items-center justify-center rounded-2xl transition-transform duration-200',
            compact ? 'mb-2.5 h-10 w-10' : 'mb-4 h-14 w-14',
            isDragging
              ? '-translate-y-1 bg-indigo-600 text-white shadow-lg shadow-indigo-600/25 dark:bg-indigo-500'
              : 'bg-indigo-50 text-indigo-600 group-hover:-translate-y-0.5 group-hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-400 dark:group-hover:bg-indigo-500/25',
          ].join(' ')}
        >
          {compact ? (
            <FileUp className="h-5 w-5" aria-hidden="true" />
          ) : (
            <UploadCloud className="h-7 w-7" aria-hidden="true" />
          )}
        </div>

        <p
          id={`${inputId}-title`}
          className={[
            'font-semibold text-slate-900 dark:text-slate-100',
            compact ? 'text-sm' : 'text-base',
          ].join(' ')}
        >
          {isDragging ? t('dropzone.dragActive') : resolvedTitle}
        </p>

        <p
          className={[
            'mt-1 text-slate-500 dark:text-slate-400',
            compact ? 'text-xs' : 'text-sm',
          ].join(' ')}
        >
          {resolvedSubtitle}
        </p>

        {(resolvedHint || lastSelection) && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {resolvedHint && (
              <span className="inline-flex items-center rounded-full border border-slate-200/90 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300">
                {resolvedHint}
              </span>
            )}
            {lastSelection && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {locale === 'ja'
                  ? `${lastSelection.count}件選択 (${formatFileSize(lastSelection.totalSize)})`
                  : `${lastSelection.count} ${lastSelection.count === 1 ? 'file' : 'files'} (${formatFileSize(lastSelection.totalSize)})`}
              </span>
            )}
          </div>
        )}
      </div>

      {validationError && (
        <div
          role="alert"
          className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/90 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{validationError}</span>
        </div>
      )}
    </div>
  );
}
