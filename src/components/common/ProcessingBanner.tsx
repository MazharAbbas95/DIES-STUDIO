import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

function formatSeconds(ms: number): string {
  const s = ms / 1000;
  return s < 10 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`;
}

/**
 * Honest processing indicator: elapsed time is real, the bar approaches
 * (but never reaches) 100% based on the operation estimate, and the
 * stage text says plainly when it is taking longer than expected.
 */
export function ProcessingBanner() {
  const { processingState, cancelProcessing } = useWorkspace();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!processingState) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [processingState]);

  if (!processingState) return null;

  const elapsed = Math.max(0, now - processingState.startedAt);
  const estimate = Math.max(1000, processingState.estimateMs);
  // Asymptotic progress: fast at first, slows near the estimate, caps at 95%.
  const pct = Math.min(95, Math.round(100 * (1 - Math.exp(-elapsed / estimate))));
  const overEstimate = elapsed > estimate * 1.5;
  const stage = overEstimate
    ? 'Taking longer than usual — the server may be waking up or busy. You can keep waiting or cancel.'
    : elapsed < 800
      ? 'Sending image to the processing server…'
      : 'Processing on the server…';

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-[68px] z-40 mx-4 mb-3 rounded-2xl border border-[#D8DCF5] bg-white px-4 py-3 shadow-md lg:mx-5 dark:border-[#2C3240] dark:bg-[#171A21]"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#4F5CEB]" aria-hidden />
        <p className="min-w-0 flex-1 text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
          {processingState.label}
          <span className="ml-2 font-normal text-[#5C6370] dark:text-[#9CA3AF]">
            {formatSeconds(elapsed)} elapsed · usually about {formatSeconds(estimate)}
          </span>
        </p>
        <button
          type="button"
          onClick={cancelProcessing}
          className="inline-flex items-center gap-1 rounded-lg border border-[#DFE3EA] px-2.5 py-1 text-xs font-medium text-[#4F5665] hover:bg-[#F5F6F8] dark:border-[#2E3442] dark:text-[#C4CAD4] dark:hover:bg-[#222732]"
        >
          <X className="h-3 w-3" aria-hidden />
          Cancel
        </button>
      </div>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#ECEEF2] dark:bg-[#222732]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={processingState.label}
      >
        <div
          className="h-full rounded-full bg-[#4F5CEB] transition-[width] duration-200 ease-linear"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-1.5 text-[11px] text-[#5C6370] dark:text-[#9CA3AF]">{stage}</p>
    </div>
  );
}
