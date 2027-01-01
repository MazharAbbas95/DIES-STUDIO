import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

export function ToastContainer() {
  const { toasts, dismissToast } = useWorkspace();
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 left-4 z-50 flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:bottom-5">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex w-full max-w-80 items-start gap-2.5 rounded-xl border border-[#E2E5EB] bg-white p-3 shadow-lg dark:border-[#2C3240] dark:bg-[#1A1E27]"
        >
          {t.type === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />}
          {t.type === 'error' && <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />}
          {t.type === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F5CEB]" />}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">{t.title}</p>
            {t.message && (
              <p className="mt-0.5 text-xs text-[#5C6370] dark:text-[#9CA3AF]">{t.message}</p>
            )}
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  dismissToast(t.id);
                  t.action?.onClick();
                }}
                className="mt-1.5 rounded-lg bg-[#4F5CEB] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#404CD6]"
              >
                {t.action.label}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="text-[#8B92A0] hover:text-[#14171F] dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
