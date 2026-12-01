import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

type Kind = 'ok' | 'err' | 'info';
interface Action {
  label: string;
  run(): void;
}
interface Toast {
  id: number;
  kind: Kind;
  text: string;
  action?: Action;
}
type Show = (kind: Kind, text: string, options?: { action?: Action; timeout?: number }) => void;

const ToastContext = createContext<Show>(() => {});

let nextId = 1;
const ICON: Record<Kind, string> = { ok: '✓', err: '!', info: 'i' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const schedule = useCallback(
    (id: number, ms: number) => {
      clearTimeout(timers.current.get(id));
      timers.current.set(id, setTimeout(() => dismiss(id), ms));
    },
    [dismiss],
  );

  const show = useCallback<Show>(
    (kind, text, options = {}) => {
      const toast: Toast = { id: nextId++, kind, text, action: options.action };
      // Keep at most 4 on screen.
      setToasts((list) => [...list.slice(-3), toast]);
      schedule(toast.id, options.timeout ?? (options.action ? 8000 : 5000));
    },
    [schedule],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toasts.length > 0 && (
        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`toast toast-${t.kind}`}
              role={t.kind === 'err' ? 'alert' : 'status'}
              onMouseEnter={() => clearTimeout(timers.current.get(t.id))}
              onMouseLeave={() => schedule(t.id, 3000)}
            >
              <span className="toast-icon" aria-hidden="true">
                {ICON[t.kind]}
              </span>
              <span className="toast-text">{t.text}</span>
              {t.action && (
                <button
                  type="button"
                  className="toast-action"
                  onClick={() => {
                    t.action!.run();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" className="toast-close" aria-label="Закрыть уведомление" onClick={() => dismiss(t.id)}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
