import { useCallback, useMemo, useState } from 'react';
import {
  Download,
  FileText,
  Grid3X3,
  Loader2,
  Maximize2,
  Palette,
  RefreshCw,
  RotateCw,
  Stamp,
  Type,
  X,
} from 'lucide-react';
import { addWatermark, inspectPdf } from '../../core';
import { useI18n } from '../../i18n/useI18n';
import type { PdfDocumentInfo, WatermarkLayout, WatermarkOptions } from '../../types/pdf';
import { createOutputFilename, downloadBytes } from '../../utils/download';
import { formatFileSize } from '../../utils/fileSize';
import { DropZone } from '../DropZone';
import { useToast } from '../Toast';

const COLOR_PRESETS = [
  { hex: '#64748b', label: 'Slate' },
  { hex: '#dc2626', label: 'Red' },
  { hex: '#4f46e5', label: 'Indigo' },
  { hex: '#0f172a', label: 'Dark' },
  { hex: '#059669', label: 'Emerald' },
  { hex: '#d97706', label: 'Amber' },
];

const ROTATION_PRESETS = [0, 30, 45, -45];

interface LoadedPdf {
  file: File;
  bytes: Uint8Array;
  info: PdfDocumentInfo;
}

export function WatermarkTool() {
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

  const [text, setText] = useState('CONFIDENTIAL');
  const [layout, setLayout] = useState<WatermarkLayout>('diagonal');
  const [opacity, setOpacity] = useState(0.25);
  const [fontSize, setFontSize] = useState(48);
  const [rotation, setRotation] = useState(45);
  const [color, setColor] = useState('#64748b');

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
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(
          tr(
            'watermark.loadError',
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

  const handleLayoutChange = (nextLayout: WatermarkLayout) => {
    setLayout(nextLayout);
    if (nextLayout === 'center') {
      setRotation(0);
    } else if (rotation === 0) {
      setRotation(45);
    }
  };

  const handleClear = () => {
    setPdf(null);
  };

  const handleExport = async () => {
    if (!pdf) return;
    const trimmed = text.trim();
    if (!trimmed) {
      toast.error(tr('watermark.emptyText', '透かしテキストを入力してください', 'Please enter watermark text'));
      return;
    }

    setIsExporting(true);
    try {
      const options: WatermarkOptions = {
        text: trimmed,
        layout,
        opacity,
        fontSize,
        rotation,
        color,
      };
      const resultBytes = await addWatermark(pdf.bytes.slice(), options);
      const outputName = createOutputFilename(pdf.file.name, 'watermarked', 'pdf');
      downloadBytes(resultBytes, outputName);
      toast.success(
        tr(
          'watermark.success',
          '透かしを追加してダウンロードしました',
          'Watermark applied and downloaded',
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(tr('errors.generic', `処理中にエラーが発生しました: ${msg}`, `An error occurred: ${msg}`, { message: msg }));
    } finally {
      setIsExporting(false);
    }
  };

  const pageAspectRatio = useMemo(() => {
    const firstPage = pdf?.info.pages[0];
    if (!firstPage || firstPage.height === 0) return 595 / 842; // A4 portrait
    const isRotated = firstPage.rotation === 90 || firstPage.rotation === 270;
    const w = isRotated ? firstPage.height : firstPage.width;
    const h = isRotated ? firstPage.width : firstPage.height;
    return Math.min(Math.max(w / h, 0.5), 1.8);
  }, [pdf]);

  // Scale fontSize proportionally to the preview paper width (~300px vs ~595pt A4)
  const previewFontPx = Math.max(10, Math.round(fontSize * 0.45));
  const previewText = text.trim() || 'WATERMARK';

  const layoutOptions: { id: WatermarkLayout; label: string; icon: typeof Stamp }[] = [
    {
      id: 'diagonal',
      label: tr('watermark.layout.diagonal', '斜め中央', 'Diagonal'),
      icon: Stamp,
    },
    {
      id: 'center',
      label: tr('watermark.layout.center', '水平中央', 'Center'),
      icon: Maximize2,
    },
    {
      id: 'tiled',
      label: tr('watermark.layout.tiled', 'タイル敷き詰め', 'Tiled'),
      icon: Grid3X3,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Upload or File Summary */}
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
          {/* Loaded File Bar */}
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
              onClick={handleClear}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs ring-1 ring-slate-200 transition hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              {tr('common.changeFile', '別のファイルを選択', 'Choose Another File')}
            </button>
          </div>

          {/* Main 2-column Studio Grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Controls Panel */}
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              {/* Watermark Text */}
              <div className="space-y-1.5">
                <label
                  htmlFor="watermark-text"
                  className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  <Type className="h-4 w-4 text-slate-400" />
                  {tr('watermark.textLabel', '透かしテキスト', 'Watermark Text')}
                </label>
                <input
                  id="watermark-text"
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={tr('watermark.textPlaceholder', '例: 社外秘 / CONFIDENTIAL', 'e.g. CONFIDENTIAL / DRAFT')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {['CONFIDENTIAL', 'DRAFT', '社外秘', '複製厳禁', 'SAMPLE'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setText(preset)}
                      className="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-300"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Layout Selector */}
              <div className="space-y-2">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {tr('watermark.layoutLabel', '配置レイアウト', 'Layout')}
                </span>
                <div className="grid grid-cols-3 gap-2.5">
                  {layoutOptions.map(({ id, label, icon: Icon }) => {
                    const active = layout === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleLayoutChange(id)}
                        className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border px-3 py-3 text-xs font-medium transition ${
                          active
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600 dark:border-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500'
                            : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Opacity & Font Size */}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="watermark-opacity"
                      className="text-sm font-medium text-slate-700 dark:text-slate-200"
                    >
                      {tr('watermark.opacityLabel', '不透明度', 'Opacity')}
                    </label>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {Math.round(opacity * 100)}%
                    </span>
                  </div>
                  <input
                    id="watermark-opacity"
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={opacity}
                    onChange={(e) => setOpacity(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-indigo-600"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="watermark-fontsize"
                      className="text-sm font-medium text-slate-700 dark:text-slate-200"
                    >
                      {tr('watermark.fontSizeLabel', 'フォントサイズ', 'Font Size')}
                    </label>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {fontSize} pt
                    </span>
                  </div>
                  <input
                    id="watermark-fontsize"
                    type="range"
                    min={12}
                    max={120}
                    step={2}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-indigo-600"
                  />
                </div>
              </div>

              {/* Rotation */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="watermark-rotation"
                    className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    <RotateCw className="h-4 w-4 text-slate-400" />
                    {tr('watermark.rotationLabel', '回転角度', 'Rotation')}
                  </label>
                  <div className="flex items-center gap-1.5">
                    {ROTATION_PRESETS.map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => setRotation(deg)}
                        className={`cursor-pointer rounded-md px-2 py-0.5 font-mono text-xs transition ${
                          rotation === deg
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                    <span className="ml-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                      {rotation}°
                    </span>
                  </div>
                </div>
                <input
                  id="watermark-rotation"
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={rotation}
                  onChange={(e) => setRotation(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-indigo-600"
                />
              </div>

              {/* Color Picker */}
              <div className="space-y-2">
                <label
                  htmlFor="watermark-color"
                  className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  <Palette className="h-4 w-4 text-slate-400" />
                  {tr('watermark.colorLabel', 'テキストカラー', 'Color')}
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="relative flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                    <input
                      id="watermark-color"
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-xs uppercase text-slate-700 dark:text-slate-300">
                      {color}
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.hex}
                        type="button"
                        onClick={() => setColor(preset.hex)}
                        title={preset.label}
                        aria-label={preset.label}
                        className={`h-7 w-7 cursor-pointer rounded-full border-2 transition ${
                          color.toLowerCase() === preset.hex
                            ? 'scale-110 border-indigo-600 ring-2 ring-indigo-500/30 dark:border-indigo-400'
                            : 'border-white shadow-sm hover:scale-105 dark:border-slate-800'
                        }`}
                        style={{ backgroundColor: preset.hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setText('CONFIDENTIAL');
                    setLayout('diagonal');
                    setOpacity(0.25);
                    setFontSize(48);
                    setRotation(45);
                    setColor('#64748b');
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {tr('common.reset', 'リセット', 'Reset')}
                </button>
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={isExporting || !text.trim()}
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
                      {tr('watermark.action', '透かしを追加してダウンロード', 'Apply Watermark & Download')}
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Live CSS Preview Mockup Card */}
            <div className="lg:col-span-5">
              <div className="sticky top-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {tr('watermark.previewTitle', 'プレビュー（イメージ）', 'Live Preview')}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    {layout === 'diagonal'
                      ? tr('watermark.layout.diagonal', '斜め中央', 'Diagonal')
                      : layout === 'center'
                        ? tr('watermark.layout.center', '水平中央', 'Center')
                        : tr('watermark.layout.tiled', 'タイル敷き詰め', 'Tiled')}
                  </span>
                </div>

                {/* Paper Canvas */}
                <div className="flex items-center justify-center rounded-xl bg-slate-100/90 p-5 dark:bg-slate-950/70">
                  <div
                    className="relative w-full max-w-[280px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md"
                    style={{ aspectRatio: String(pageAspectRatio) }}
                  >
                    {/* Simulated Document Content */}
                    <div className="pointer-events-none flex h-full flex-col justify-between p-5 select-none">
                      <div className="space-y-3">
                        <div className="h-3 w-2/5 rounded bg-slate-200" />
                        <div className="h-1.5 w-full rounded bg-slate-100" />
                        <div className="space-y-1.5 pt-2">
                          <div className="h-2 w-full rounded bg-slate-100" />
                          <div className="h-2 w-11/12 rounded bg-slate-100" />
                          <div className="h-2 w-4/5 rounded bg-slate-100" />
                        </div>
                        <div className="space-y-1.5 pt-3">
                          <div className="h-2 w-full rounded bg-slate-100" />
                          <div className="h-2 w-10/12 rounded bg-slate-100" />
                          <div className="h-2 w-full rounded bg-slate-100" />
                          <div className="h-2 w-3/4 rounded bg-slate-100" />
                        </div>
                        <div className="mt-4 grid grid-cols-3 gap-1.5 pt-2">
                          <div className="h-8 rounded bg-slate-100" />
                          <div className="h-8 rounded bg-slate-100" />
                          <div className="h-8 rounded bg-slate-100" />
                        </div>
                      </div>
                      <div className="flex justify-between pt-2">
                        <div className="h-1.5 w-12 rounded bg-slate-100" />
                        <div className="h-1.5 w-8 rounded bg-slate-100" />
                      </div>
                    </div>

                    {/* Watermark Overlay Layer */}
                    {layout === 'tiled' ? (
                      <div
                        className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-4 place-items-center overflow-hidden p-2 select-none"
                        aria-hidden="true"
                      >
                        {Array.from({ length: 12 }).map((_, idx) => (
                          <span
                            key={idx}
                            className="whitespace-nowrap font-bold tracking-wide"
                            style={{
                              color,
                              opacity,
                              fontSize: `${Math.max(8, Math.round(previewFontPx * 0.55))}px`,
                              transform: `rotate(${-rotation}deg)`,
                            }}
                          >
                            {previewText}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div
                        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden p-3 select-none"
                        aria-hidden="true"
                      >
                        <span
                          className="whitespace-nowrap text-center font-bold tracking-wide"
                          style={{
                            color,
                            opacity,
                            fontSize: `${previewFontPx}px`,
                            transform: `rotate(${-rotation}deg)`,
                          }}
                        >
                          {previewText}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <p className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'watermark.previewHint',
                    '設定の変更がリアルタイムにプレビューへ反映されます',
                    'Preview updates live as you adjust watermark settings',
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
