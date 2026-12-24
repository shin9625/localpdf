import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Layout, type ThemeMode } from './components/Layout';
import { ToastProvider, useToast } from './components/Toast';
import { ConvertTool } from './components/tools/ConvertTool';
import { ExtractTextTool } from './components/tools/ExtractTextTool';
import { MergeTool } from './components/tools/MergeTool';
import { MetadataTool } from './components/tools/MetadataTool';
import { OrganizeTool } from './components/tools/OrganizeTool';
import { PageNumbersTool } from './components/tools/PageNumbersTool';
import { SplitTool } from './components/tools/SplitTool';
import { WatermarkTool } from './components/tools/WatermarkTool';
import { I18nProvider, useI18n } from './i18n/useI18n';
import type { ToolId } from './types/pdf';

const THEME_STORAGE_KEY = 'localpdf-theme';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

const VALID_TOOL_IDS: ReadonlySet<string> = new Set<ToolId>([
  'merge',
  'split',
  'organize',
  'watermark',
  'page-numbers',
  'metadata',
  'convert',
  'extract-text',
]);

function isToolId(value: string): value is ToolId {
  return VALID_TOOL_IDS.has(value);
}

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'light';
  }
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage access failures in restricted environments
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function getInitialTool(): ToolId {
  if (typeof window === 'undefined') {
    return 'merge';
  }
  const hash = window.location.hash.replace(/^#/, '').trim();
  if (isToolId(hash)) {
    return hash;
  }
  return 'merge';
}

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(display-mode: standalone)').matches) {
      return true;
    }
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

interface ToolErrorBoundaryProps {
  children: ReactNode;
  resetKey: string;
  title: string;
  description: string;
  retryLabel: string;
}

interface ToolErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

class ToolErrorBoundary extends Component<ToolErrorBoundaryProps, ToolErrorBoundaryState> {
  constructor(props: ToolErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ToolErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || null,
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully by fallback UI without leaking user data externally
  }

  componentDidUpdate(prevProps: ToolErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: null });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex flex-col items-center justify-center rounded-2xl border border-rose-200/80 bg-rose-50/50 px-6 py-12 text-center dark:border-rose-900/60 dark:bg-rose-950/20"
        >
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-900/50 dark:text-rose-400">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {this.props.title}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">
            {this.state.errorMessage || this.props.description}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {this.props.retryLabel}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

function renderActiveTool(activeTool: ToolId): ReactNode {
  switch (activeTool) {
    case 'merge':
      return <MergeTool />;
    case 'split':
      return <SplitTool />;
    case 'organize':
      return <OrganizeTool />;
    case 'watermark':
      return <WatermarkTool />;
    case 'page-numbers':
      return <PageNumbersTool />;
    case 'metadata':
      return <MetadataTool />;
    case 'convert':
      return <ConvertTool />;
    case 'extract-text':
      return <ExtractTextTool />;
    default: {
      const _exhaustive: never = activeTool;
      return _exhaustive;
    }
  }
}

function AppShell() {
  const { locale, t } = useI18n();
  const toast = useToast();
  const [activeTool, setActiveTool] = useState<ToolId>(getInitialTool);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalling, setIsInstalling] = useState(false);
  const [isOfflineReady, setIsOfflineReady] = useState(false);

  const installedToastShownRef = useRef(false);
  const offlineToastShownRef = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (typeof window === 'undefined' || isRunningStandalone()) {
      return;
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      const promptEvent = event as BeforeInstallPromptEvent;
      if (typeof promptEvent.prompt !== 'function') {
        return;
      }
      promptEvent.preventDefault();
      installedToastShownRef.current = false;
      setInstallPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      setInstallPrompt(null);
      setIsInstalling(false);
      if (!installedToastShownRef.current) {
        installedToastShownRef.current = true;
        toast.success(tRef.current('app.installed'));
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [toast]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    const sw = navigator.serviceWorker;
    let active = true;

    if (sw.controller) {
      setIsOfflineReady(true);
    }

    const handleControllerChange = () => {
      if (!active) {
        return;
      }
      setIsOfflineReady(true);
      if (!offlineToastShownRef.current) {
        offlineToastShownRef.current = true;
        toast.info(tRef.current('app.offlineReady'));
      }
    };

    sw.addEventListener('controllerchange', handleControllerChange);

    sw.ready
      .then(() => {
        if (active) {
          setIsOfflineReady(true);
        }
      })
      .catch(() => {
        // Ignore service worker readiness errors in unsupported contexts
      });

    return () => {
      active = false;
      sw.removeEventListener('controllerchange', handleControllerChange);
    };
  }, [toast]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleSelectTool = useCallback((tool: ToolId) => {
    setActiveTool(tool);
    try {
      window.history.replaceState(null, '', `#${tool}`);
    } catch {
      // Ignore history API restrictions in embedded/test contexts
    }
  }, []);

  const handleInstallApp = useCallback(async () => {
    if (!installPrompt || isInstalling) {
      return;
    }
    setIsInstalling(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice.outcome === 'accepted' && !installedToastShownRef.current) {
        installedToastShownRef.current = true;
        toast.success(t('app.installed'));
      }
    } catch {
      // Ignore user cancellation or browser prompt errors
    } finally {
      setIsInstalling(false);
    }
  }, [installPrompt, isInstalling, t, toast]);

  return (
    <Layout
      activeTool={activeTool}
      onSelectTool={handleSelectTool}
      theme={theme}
      onToggleTheme={handleToggleTheme}
      canInstall={installPrompt !== null}
      isInstalling={isInstalling}
      onInstallApp={handleInstallApp}
      isOfflineReady={isOfflineReady}
    >
      <ToolErrorBoundary
        resetKey={activeTool}
        title={t('app.errorBoundary.title')}
        description={t('app.errorBoundary.description')}
        retryLabel={t('app.errorBoundary.retry')}
      >
        {renderActiveTool(activeTool)}
      </ToolErrorBoundary>
    </Layout>
  );
}

export function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </I18nProvider>
  );
}

export default App;
