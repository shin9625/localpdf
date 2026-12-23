const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/**
 * Format a byte count into a human-readable string (e.g. `0 B`, `512 B`, `1.5 KB`, `2.4 MB`).
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }

  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < SIZE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  if (unitIndex === 0) {
    return `${Math.round(value)} B`;
  }

  return `${value.toFixed(1)} ${SIZE_UNITS[unitIndex]}`;
}

/**
 * Format the percentage size change between an original file size and a new size.
 * Returns `-25.0%` when reduced by 25%, `+5.0%` when increased by 5%, or `0%` when unchanged.
 */
export function formatPercentSaved(
  originalBytes: number,
  newBytes: number,
): string {
  if (
    !Number.isFinite(originalBytes) ||
    !Number.isFinite(newBytes) ||
    originalBytes <= 0 ||
    newBytes < 0
  ) {
    return '0%';
  }

  const deltaPercent = ((newBytes - originalBytes) / originalBytes) * 100;

  if (Math.abs(deltaPercent) < 0.05) {
    return '0%';
  }

  const sign = deltaPercent > 0 ? '+' : '-';
  return `${sign}${Math.abs(deltaPercent).toFixed(1)}%`;
}
