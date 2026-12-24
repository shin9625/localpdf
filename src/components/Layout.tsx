import { useEffect, useState, type ReactNode } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Languages,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/useI18n';
import type { ToolId } from '../types/pdf';
import { ToolSidebar } from './ToolSidebar';

export type ThemeMode = 'light' | 'dark';

export interface LayoutProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  canInstall?: boolean;
  isInstalling?: boolean;
  onInstallApp?: () => void;
  isOfflineReady?: boolean;
  children: ReactNode;
}

export function Layout({
  activeTool,
  onSelectTool,
  theme,
  onToggleTheme,
  canInstall = false,
  isInstalling = false,
  onInstallApp,
  isOfflineReady = false,
  children,
}: LayoutProps) {
  const { locale, toggleLocale, t } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const privacyFullText = t('app.privacyBadge');
  const privacyCompactText = t('app.privacyShort');

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 transition-colors duration-200 dark:bg-slate-950 dark:text-slate-100">
      {/* Accessibility skip link */}
      <a
        href="#main-content"
        className="sr-only fixed top-3 left-3 z-50 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-lg focus:not-sr-only focus:outline-2 focus:outline-offset-2 focus:outline-indigo-400"
      >
        {locale === 'ja' ? 'メインコンテンツへスキップ' : 'Skip to main content'}
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200/80 lg:bg-white/95 lg:backdrop-blur-sm dark:lg:border-slate-800/80 dark:lg:bg-slate-900/95">
        <BrandHeader tagline={t('app.tagline')} />
        <div className="min-h-0 flex-1">
          <ToolSidebar activeTool={activeTool} onSelectTool={onSelectTool} />
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t('app.menu.open')}
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200/80 pr-3 dark:border-slate-800/80">
              <BrandHeader compact tagline={t('app.tagline')} />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={t('app.menu.close')}
                className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <ToolSidebar
                activeTool={activeTool}
                onSelectTool={onSelectTool}
                onCloseMobile={() => setMobileMenuOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Studio Header */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/85">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              {/* Mobile Menu Trigger */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label={t('app.menu.open')}
                aria-expanded={mobileMenuOpen}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200/90 bg-white p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 lg:hidden dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>

              {/* Mobile Brand */}
              <div className="flex items-center gap-2 lg:hidden">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-indigo-700 text-white shadow-sm shadow-indigo-600/20">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                  {t('app.name')}
                </span>
              </div>

              {/* Privacy Guarantee Badge */}
              <div
                className="inline-flex min-w-0 items-center gap-2 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1 text-xs font-medium text-emerald-800 shadow-xs dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                title={privacyFullText}
              >
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <ShieldCheck
                  className="hidden h-3.5 w-3.5 shrink-0 text-emerald-600 sm:block dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span className="hidden truncate sm:inline">{privacyFullText}</span>
                <span className="truncate sm:hidden">{privacyCompactText}</span>
              </div>
            </div>

            {/* Right Controls: PWA Install (when eligible), Language & Theme */}
            <div className="flex shrink-0 items-center gap-2">
              {canInstall && onInstallApp && (
                <button
                  type="button"
                  onClick={onInstallApp}
                  disabled={isInstalling}
                  aria-label={t('app.installApp')}
                  title={t('app.installAppTooltip')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200/90 bg-indigo-50/80 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition-colors hover:border-indigo-300 hover:bg-indigo-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-wait disabled:opacity-60 sm:px-3 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:border-indigo-400/60 dark:hover:bg-indigo-500/25"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('app.installApp')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleLocale}
                aria-label={t('app.language.toggle')}
                title={t('app.language.toggle')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-indigo-500/50 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
              >
                <Languages
                  className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>{locale === 'ja' ? 'JA' : 'EN'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={t('app.theme.toggle')}
                title={theme === 'dark' ? t('app.theme.light') : t('app.theme.dark')}
                aria-pressed={theme === 'dark'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-indigo-500/50 dark:hover:bg-slate-800 dark:hover:text-amber-300"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main id="main-content" className="flex-1">
          <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {children}
          </div>
        </main>

        {/* Subtle Footer */}
        <footer className="border-t border-slate-200/70 bg-white/50 px-4 py-4 text-center text-xs text-slate-500 sm:px-6 lg:px-8 dark:border-slate-800/70 dark:bg-slate-900/40 dark:text-slate-400">
          <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 sm:flex-row">
            <p>
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                {t('app.name')}
              </span>
              {' · '}
              {t('app.footer')}
            </p>
            <div className="flex items-center gap-3 text-[11px] text-slate-400 dark:text-slate-500">
              {isOfflineReady && (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('app.offlineBadge')}
                </span>
              )}
              <span>{t('app.privacyShort')}</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

function BrandHeader({
  compact = false,
  tagline,
}: {
  compact?: boolean;
  tagline: string;
}) {
  return (
    <div
      className={[
        'flex items-center gap-3',
        compact
          ? 'px-4 py-3.5'
          : 'h-16 border-b border-slate-200/80 px-5 dark:border-slate-800/80',
      ].join(' ')}
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-indigo-700 text-white shadow-md shadow-indigo-600/20">
        <FileText className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
            LocalPDF
          </span>
          <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-indigo-700 uppercase dark:bg-indigo-500/15 dark:text-indigo-300">
            Studio
          </span>
        </div>
        <p className="truncate text-[11px] text-slate-400 dark:text-slate-500">
          {tagline}
        </p>
      </div>
    </div>
  );
}
