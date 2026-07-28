import { useEffect, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';

// Toast — global hodisa orqali, shunda uni har qanday joydan (repo
// chaqiruvidan keyin) prop uzatmasdan chiqarish mumkin.

const EVENT = 'app-toast';

export type ToastType = 'success' | 'error';

export function showToast(message: string, type: ToastType = 'success'): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { message, type } }));
}

/** Xatoni toast qilib ko'rsatadi — repo `throw` qilgan matnni o'qiydi. */
export function showError(e: unknown): void {
  const msg = e instanceof Error ? e.message : 'Что-то пошло не так';
  showToast(msg, 'error');
}

interface ToastState {
  message: string;
  type: ToastType;
  id: number;
}

export function ToastHost() {
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let counter = 0;

    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ message: string; type: ToastType }>).detail;
      setToast({ ...detail, id: ++counter });
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 2600);
    };

    window.addEventListener(EVENT, handler);
    return () => {
      window.removeEventListener(EVENT, handler);
      clearTimeout(timer);
    };
  }, []);

  if (!toast) return null;

  return (
    <div
      key={toast.id}
      className="fixed top-14 left-1/2 -translate-x-1/2 z-[90] animate-fade-in-down pointer-events-none px-4 max-w-full"
    >
      <div
        className={`glass-card-strong rounded-full px-5 py-2.5 flex items-center gap-2 text-sm font-semibold ${
          toast.type === 'error' ? 'text-red-400' : 'text-green-500'
        }`}
      >
        {toast.type === 'error' ? (
          <AlertTriangle className="w-4 h-4 shrink-0" />
        ) : (
          <Check className="w-4 h-4 shrink-0" />
        )}
        <span className="min-w-0">{toast.message}</span>
      </div>
    </div>
  );
}
