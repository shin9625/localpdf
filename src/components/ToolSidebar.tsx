import { useCallback } from 'react';
import {
  FileCog,
  FileText,
  Hash,
  Images,
  Layers,
  LayoutGrid,
  Scissors,
  ShieldCheck,
  Stamp,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../i18n/useI18n';
import type { ToolDefinition, ToolGroup, ToolId } from '../types/pdf';

export interface ToolNavItem extends ToolDefinition {
  icon: LucideIcon;
}

export const TOOL_ITEMS: readonly ToolNavItem[] = [
  {
    id: 'merge',
    group: 'organize',
    titleKey: 'nav.merge.title',
    descriptionKey: 'nav.merge.desc',
    icon: Layers,
  },
  {
    id: 'split',
    group: 'organize',
    titleKey: 'nav.split.title',
    descriptionKey: 'nav.split.desc',
    icon: Scissors,
  },
  {
    id: 'organize',
    group: 'organize',
    titleKey: 'nav.organize.title',
    descriptionKey: 'nav.organize.desc',
    icon: LayoutGrid,
  },
  {
    id: 'watermark',
    group: 'edit',
    titleKey: 'nav.watermark.title',
    descriptionKey: 'nav.watermark.desc',
    icon: Stamp,
  },
  {
    id: 'page-numbers',
    group: 'edit',
    titleKey: 'nav.pageNumbers.title',
    descriptionKey: 'nav.pageNumbers.desc',
    icon: Hash,
  },
  {
    id: 'metadata',
    group: 'edit',
    titleKey: 'nav.metadata.title',
    descriptionKey: 'nav.metadata.desc',
    icon: FileCog,
  },
  {
    id: 'convert',
    group: 'convert',
    titleKey: 'nav.convert.title',
    descriptionKey: 'nav.convert.desc',
    icon: Images,
  },
  {
    id: 'extract-text',
    group: 'convert',
    titleKey: 'nav.extractText.title',
    descriptionKey: 'nav.extractText.desc',
    icon: FileText,
  },
] as const;

const GROUP_META: ReadonlyArray<{ id: ToolGroup; labelKey: string }> = [
  { id: 'organize', labelKey: 'nav.group.organize' },
  { id: 'edit', labelKey: 'nav.group.edit' },
  { id: 'convert', labelKey: 'nav.group.convert' },
];

export function getToolNavItem(id: ToolId): ToolNavItem {
  return TOOL_ITEMS.find((item) => item.id === id) ?? TOOL_ITEMS[0];
}

export interface ToolSidebarProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  onCloseMobile?: () => void;
}

export function ToolSidebar({
  activeTool,
  onSelectTool,
  onCloseMobile,
}: ToolSidebarProps) {
  const { locale, t } = useI18n();

  const handleSelect = useCallback(
    (toolId: ToolId) => {
      onSelectTool(toolId);
      onCloseMobile?.();
    },
    [onSelectTool, onCloseMobile],
  );

  return (
    <div className="flex h-full flex-col">
      <nav
        aria-label={locale === 'ja' ? 'PDFツール一覧' : 'PDF Tools'}
        className="flex-1 space-y-6 overflow-y-auto px-3 py-4"
      >
        {GROUP_META.map((group) => {
          const items = TOOL_ITEMS.filter((item) => item.group === group.id);
          return (
            <div key={group.id}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                {t(group.labelKey)}
              </p>
              <ul className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.id === activeTool;

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleSelect(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        title={t(item.descriptionKey)}
                        className={[
                          'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500',
                          isActive
                            ? 'bg-indigo-600/10 text-indigo-700 ring-1 ring-indigo-600/20 ring-inset dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/25'
                            : 'text-slate-600 hover:bg-slate-100/90 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100',
                        ].join(' ')}
                      >
                        <span
                          className={[
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
                            isActive
                              ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/25 dark:bg-indigo-500'
                              : 'bg-slate-100 text-slate-500 group-hover:bg-white group-hover:text-indigo-600 dark:bg-slate-800/90 dark:text-slate-400 dark:group-hover:bg-slate-800 dark:group-hover:text-indigo-400',
                          ].join(' ')}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="truncate">{t(item.titleKey)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Bottom local-only privacy card */}
      <div className="border-t border-slate-200/80 p-3 dark:border-slate-800/80">
        <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold">{t('app.privacyShort')}</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-emerald-800/80 dark:text-emerald-300/75">
            {t('app.privacyDetail')}
          </p>
        </div>
      </div>
    </div>
  );
}
