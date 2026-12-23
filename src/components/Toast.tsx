import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastContextValue, ToastItem, ToastType } from '../types/pdf';

const DEFAULT_DURATION_MS = 4000;
const ERROR_DURATION_MS = 5500;
const MAX_VISIBLE_TOASTS = 5;

const ToastContext = createContext<ToastContextValue | null>(null);

let toastCounter = 0;

function createToastId(): string {
  toastCounter += 1;
  return `toast-${Date.now()}-${toastCounter}`;
}

export interface ToastProviderProps {
  children: ReactNode;
}

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearTimer = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing !== undefined) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  const removeToast = useCallback(
    (id: string) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer],
  );

  const addToast = useCallback(
    (type: ToastType, message: string, duration?: number): string => {
      const id = createToastId();
      const effectiveDuration =
        duration ?? (type === 'error' ? ERROR_DURATION_MS : DEFAULT_DURATION_MS);

      setToasts((prev) => {
        const next: ToastItem[] = [...prev, { id, type, message, duration: effectiveDuration }];
        if (next.length > MAX_VISIBLE_TOASTS) {
          const evicted = next.slice(0, next.length - MAX_VISIBLE_TOASTS);
          for (const item of evicted) {
            clearTimer(item.id);
          }
          return next.slice(-MAX_VISIBLE_TOASTS);
        }
        return next;
      });

      if (effectiveDuration > 0) {
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((item) => item.id !== id));
        }, effectiveDuration);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [clearTimer],
  );

  const success = useCallback(
    (message: string, duration?: number) => addToast('success', message, duration),
    [addToast],
  );

  const error = useCallback(
    (message: string, duration?: number) => addToast('error', message, duration),
    [addToast],
  );

  const info = useCallback(
    (message: string, duration?: number) => addToast('info', message, duration),
    [addToast],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      toasts,
      addToast,
      removeToast,
      success,
      error,
      info,
    }),
    [toasts, addToast, removeToast, success, error, info],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={removeToast} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

interface ToastViewportProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const TOAST_STYLES: Record<
  ToastType,
  {
    container: string;
    icon: string;
    Icon: typeof CheckCircle2;
  }
> = {
  success: {
    container:
      'border-emerald-200/90 bg-white/95 text-slate-800 shadow-emerald-950/5 dark:border-emerald-800/70 dark:bg-slate-900/95 dark:text-slate-100',
    icon: 'text-emerald-600 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  error: {
    container:
      'border-rose-200/90 bg-white/95 text-slate-800 shadow-rose-950/5 dark:border-rose-800/70 dark:bg-slate-900/95 dark:text-slate-100',
    icon: 'text-rose-600 dark:text-rose-400',
    Icon: AlertCircle,
  },
  info: {
    container:
      'border-indigo-200/90 bg-white/95 text-slate-800 shadow-indigo-950/5 dark:border-indigo-800/70 dark:bg-slate-900/95 dark:text-slate-100',
    icon: 'text-indigo-600 dark:text-indigo-400',
    Icon: Info,
  },
};

function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      role="region"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 sm:right-6 sm:bottom-6"
    >
      {toasts.map((toast) => {
        const style = TOAST_STYLES[toast.type];
        const Icon = style.Icon;
        return (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg backdrop-blur-md transition-all duration-200 ${style.container}`}
          >
            <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${style.icon}`} aria-hidden="true" />
            <p className="min-w-0 flex-1 text-sm leading-5 font-medium break-words">
              {toast.message}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="-mr-1 -mt-0.5 rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
