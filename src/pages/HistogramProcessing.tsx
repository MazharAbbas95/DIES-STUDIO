import React, { useEffect, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { BeforeAfterViewer } from '../components/comparison/BeforeAfterViewer';
import { ImageUploadZone } from '../components/upload/ImageUploadZone';
import { SliderControl } from '../components/controls/SliderControl';
import { ExportBar } from '../components/controls/ExportBar';
import { HistogramChart } from '../components/charts/HistogramChart';
import { estimateProcessingMs, useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';
import { extractApiError, isCanceledError, processImageEndpoint } from '../services/api';
import { recordProcessingHistory } from '../services/firestoreService';
import { summarizeParams } from '../utils/download';

const METHODS = [
  {
    id: 'clahe',
    label: 'CLAHE',
    desc: 'Contrast Limited Adaptive Histogram Equalization prevents noise amplification by clipping local tile histograms before redistributing excess counts.',
  },
  {
    id: 'equalization',
    label: 'Global Equalization',
    desc: 'Remaps pixel luminance using the normalized Cumulative Distribution Function (CDF) to spread intensities across [0, 255].',
  },
  {
    id: 'ahe',
    label: 'Adaptive (AHE)',
    desc: 'Equalizes local tile histograms independently with bilinear interpolation between neighboring tiles for strong local detail.',
  },
  {
    id: 'contrast-stretch',
    label: 'Contrast Stretching',
    desc: 'Linearly rescales pixel intensities between chosen lower and upper percentile cutoffs to use the full dynamic range.',
  },
];

export function HistogramProcessing() {
  const { user } = useAuth();
  const {
    sourceFile,
    sourceId,
    originalUrl,
    originalHistogram,
    processedResult,
    setProcessedResult,
    originalInfo,
    isProcessing,
    beginProcessing,
    endProcessing,
    outputFormat,
    jpegQuality,
    notify,
    reapplyRequest,
    setReapplyRequest,
  } = useWorkspace();

  const [method, setMethod] = useState('clahe');
  // Which method produced the currently shown result (null = none/stale).
  const [appliedMethod, setAppliedMethod] = useState<string | null>(null);
  const selectMethod = (id: string) => {
    setMethod(id);
    if (id !== appliedMethod) {
      // Clear the previous result so it is never relabeled as the new method.
      setProcessedResult(null);
      setAppliedMethod(null);
    }
  };
  const [clipLimit, setClipLimit] = useState(2.2);
  const [tileGridSize, setTileGridSize] = useState(8);
  const [lowPct, setLowPct] = useState(2);
  const [highPct, setHighPct] = useState(98);
  const [chartMode, setChartMode] = useState<'rgb' | 'gray'>('rgb');

  useEffect(() => {
    if (reapplyRequest && reapplyRequest.module === 'histogram') {
      const p = reapplyRequest.parameters;
      if (typeof p.method === 'string' && METHODS.some((m) => m.id === p.method)) setMethod(p.method);
      if (typeof p.clipLimit === 'number') setClipLimit(p.clipLimit);
      if (typeof p.tileGridSize === 'number') setTileGridSize(p.tileGridSize);
      if (typeof p.lowPct === 'number') setLowPct(p.lowPct);
      if (typeof p.highPct === 'number') setHighPct(p.highPct);
      setReapplyRequest(null);
    }
  }, [reapplyRequest, setReapplyRequest]);

  const activeInfo = METHODS.find((m) => m.id === method) || METHODS[0];

  const apply = async () => {
    if (!sourceFile) {
      notify('info', 'Upload an image', 'Select an image or sample first.');
      return;
    }
    const signal = beginProcessing('Histogram processing', estimateProcessingMs('standard', originalInfo));
    if (!signal) return;
    const params =
      method === 'clahe'
        ? { method, clipLimit, tileGridSize }
        : method === 'ahe'
        ? { method, tileGridSize }
        : method === 'contrast-stretch'
        ? { method, lowPct, highPct }
        : { method };

    try {
      const res = await processImageEndpoint(
        '/histogram/apply',
        sourceFile,
        params,
        outputFormat,
        jpegQuality,
        signal,
        sourceId
      );
      setProcessedResult(res);
      setAppliedMethod(method);
      notify('success', `${activeInfo.label} applied`, `Completed in ${res.processingMs} ms`);
      if (user?.emailVerified) {
        await recordProcessingHistory({
          originalFilename: sourceFile.name,
          imageWidth: res.outputInfo.width,
          imageHeight: res.outputInfo.height,
          module: 'histogram',
          operation: `histogram.${method}`,
          operationLabel: activeInfo.label,
          parametersSummary: summarizeParams(params),
          parameters: params,
          outputFormat: res.outputInfo.format as 'png' | 'jpeg' | 'webp',
          processingMs: res.processingMs,
          mse: res.metrics.mse,
          psnr: res.metrics.psnr ?? undefined,
          ssim: res.metrics.ssim,
          status: 'completed',
        }).catch((e) => console.error('History logging failed', e));
      }
    } catch (err) {
      if (isCanceledError(err)) {
        notify('info', 'Processing canceled');
      } else {
        notify('error', 'Histogram processing failed', extractApiError(err), {
          label: 'Retry',
          onClick: () => void apply(),
        });
      }
    } finally {
      endProcessing();
    }
  };

  return (
    <div className="space-y-4">
      <ModuleHeader
        title="Histogram Processing"
        description="Inspect pixel intensity distributions and enhance dynamic range using equalization, AHE, CLAHE, or percentile stretching."
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-3 min-w-0">
          {sourceFile && originalUrl ? (
            <>
              <ImageUploadZone compact />
              <BeforeAfterViewer
                originalUrl={originalUrl}
                processedUrl={processedResult?.imageDataUrl || null}
                beforeLabel="Original"
                afterLabel={appliedMethod ? METHODS.find((m) => m.id === appliedMethod)?.label || 'Processed' : 'Not applied yet'}
                className="min-h-[400px]"
              />
              <ExportBar operationTag={`hist_${method}`} />
            </>
          ) : (
            <ImageUploadZone className="min-h-[280px]" />
          )}

          {/* Side-by-side real Recharts histograms */}
          {originalHistogram && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                  Pixel Intensity Distributions
                </h2>
                <div className="flex items-center gap-1 rounded-lg bg-[#DCE0E8]/70 p-1 dark:bg-[#222732]">
                  {(['rgb', 'gray'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setChartMode(m)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium uppercase transition-colors ${
                        chartMode === m
                          ? 'bg-white text-[#14171F] shadow-sm dark:bg-[#323846] dark:text-white'
                          : 'text-[#5C6370] dark:text-[#9CA3AF]'
                      }`}
                    >
                      {m === 'rgb' ? 'RGB Channels' : 'Grayscale'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <HistogramChart title="Original Histogram" histogram={originalHistogram} mode={chartMode} />
                {processedResult?.processedHistogram ? (
                  <HistogramChart
                    title="Processed Histogram"
                    histogram={processedResult.processedHistogram}
                    mode={chartMode}
                  />
                ) : (
                  <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-dashed border-[#D3D8E2] bg-white/60 p-6 text-center text-xs text-[#666D7A] dark:border-[#2C3240] dark:bg-[#171A21]/60 dark:text-[#9CA3AF]">
                    Apply a histogram method to compare the transformed pixel distribution.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Parameter Panel */}
        <aside className="flex flex-col gap-4 self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Algorithm
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => selectMethod(m.id)}
                  className={`rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors ${
                    method === m.id
                      ? 'border-[#4F5CEB] bg-[#F0F2FD] text-[#4F5CEB] dark:bg-[#4F5CEB]/15'
                      : 'border-[#E2E5EB] bg-[#F8F9FB] text-[#4F5665] hover:bg-white dark:border-[#2C3240] dark:bg-[#1E222B] dark:text-[#C4CAD4]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-[#5C6370] dark:text-[#9CA3AF]">
              {activeInfo.desc}
            </p>
          </div>

          {(method === 'clahe' || method === 'ahe') && (
            <div className="space-y-4 border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
              {method === 'clahe' && (
                <SliderControl
                  label="Clip Limit"
                  value={clipLimit}
                  min={0.5}
                  max={8}
                  step={0.1}
                  defaultValue={2.2}
                  onChange={setClipLimit}
                  helper="Upper bound for local histogram bin density"
                />
              )}
              <SliderControl
                label="Tile Grid Size"
                value={tileGridSize}
                min={2}
                max={16}
                step={1}
                unit="×"
                defaultValue={8}
                onChange={setTileGridSize}
                helper="Number of contextual regions along each axis"
              />
            </div>
          )}

          {method === 'contrast-stretch' && (
            <div className="space-y-4 border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
              <SliderControl
                label="Lower Percentile"
                value={lowPct}
                min={0}
                max={20}
                unit="%"
                defaultValue={2}
                onChange={setLowPct}
              />
              <SliderControl
                label="Upper Percentile"
                value={highPct}
                min={80}
                max={100}
                unit="%"
                defaultValue={98}
                onChange={setHighPct}
              />
            </div>
          )}

          <button
            type="button"
            disabled={!sourceFile || isProcessing}
            onClick={() => void apply()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
          >
            {isProcessing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Apply {activeInfo.label}
          </button>
        </aside>
      </div>
    </div>
  );
}
