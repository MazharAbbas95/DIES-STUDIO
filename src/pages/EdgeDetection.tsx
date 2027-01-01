import React, { useEffect, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { BeforeAfterViewer } from '../components/comparison/BeforeAfterViewer';
import { ImageUploadZone } from '../components/upload/ImageUploadZone';
import { SliderControl } from '../components/controls/SliderControl';
import { ExportBar } from '../components/controls/ExportBar';
import { estimateProcessingMs, useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';
import { extractApiError, isCanceledError, processImageEndpoint } from '../services/api';
import { recordProcessingHistory } from '../services/firestoreService';
import { summarizeParams } from '../utils/download';

const METHODS = [
  {
    id: 'canny',
    label: 'Canny',
    desc: 'Five-stage optimal detector: Gaussian smoothing, Sobel gradient, Non-Maximum Suppression, double thresholding, and hysteresis tracking.',
  },
  {
    id: 'sobel',
    label: 'Sobel',
    desc: 'Convolves 3×3 horizontal and vertical gradient kernels with center weighting to compute magnitude √(Gx² + Gy²).',
  },
  {
    id: 'prewitt',
    label: 'Prewitt',
    desc: 'Uses uniformly weighted 3×3 compass masks to estimate first-order directional intensity gradients.',
  },
  {
    id: 'roberts',
    label: 'Roberts Cross',
    desc: 'Computes rapid diagonal gradient differences using compact 2×2 convolution kernels.',
  },
];

export function EdgeDetection() {
  const { user } = useAuth();
  const {
    sourceFile,
    sourceId,
    originalUrl,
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

  const [method, setMethod] = useState('canny');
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
  const [threshold, setThreshold] = useState(45);
  const [lowThreshold, setLowThreshold] = useState(40);
  const [highThreshold, setHighThreshold] = useState(110);
  const [sigma, setSigma] = useState(1.2);

  useEffect(() => {
    if (reapplyRequest && reapplyRequest.module === 'edge') {
      const p = reapplyRequest.parameters;
      if (typeof p.method === 'string' && METHODS.some((m) => m.id === p.method)) setMethod(p.method);
      if (typeof p.threshold === 'number') setThreshold(p.threshold);
      if (typeof p.lowThreshold === 'number') setLowThreshold(p.lowThreshold);
      if (typeof p.highThreshold === 'number') setHighThreshold(p.highThreshold);
      if (typeof p.sigma === 'number') setSigma(p.sigma);
      setReapplyRequest(null);
    }
  }, [reapplyRequest, setReapplyRequest]);

  const activeInfo = METHODS.find((m) => m.id === method) || METHODS[0];

  const apply = async () => {
    if (!sourceFile) {
      notify('info', 'Upload an image', 'Select an image or sample first.');
      return;
    }
    const signal = beginProcessing('Edge detection', estimateProcessingMs('standard', originalInfo));
    if (!signal) return;
    const params =
      method === 'canny' ? { method, lowThreshold, highThreshold, sigma } : { method, threshold };
    try {
      const res = await processImageEndpoint(
        '/edge-detection/apply',
        sourceFile,
        params,
        outputFormat,
        jpegQuality,
        signal,
        sourceId
      );
      setProcessedResult(res);
      setAppliedMethod(method);
      notify('success', `${activeInfo.label} edge map ready`, `Completed in ${res.processingMs} ms`);
      if (user?.emailVerified) {
        await recordProcessingHistory({
          originalFilename: sourceFile.name,
          imageWidth: res.outputInfo.width,
          imageHeight: res.outputInfo.height,
          module: 'edge',
          operation: `edge.${method}`,
          operationLabel: `${activeInfo.label} Edge Detection`,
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
        notify('error', 'Edge detection failed', extractApiError(err), {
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
        title="Edge Detection"
        description="Extract structural contours using Sobel, Prewitt, Roberts Cross, or multi-stage Canny edge detectors."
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
                afterLabel={appliedMethod ? `${METHODS.find((m) => m.id === appliedMethod)?.label || 'Edge'} Edges` : 'Not applied yet'}
                className="min-h-[420px]"
              />

              {/* Three-stage inspection strip: Original -> Grayscale -> Edge Map */}
              {processedResult?.grayscaleDataUrl && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="overflow-hidden rounded-2xl border border-[#E2E5EB] bg-white p-2.5 dark:border-[#262B36] dark:bg-[#171A21]">
                    <p className="mb-1.5 text-xs font-medium text-[#4F5665] dark:text-[#C4CAD4]">
                      1. Original Input
                    </p>
                    <img
                      src={originalUrl}
                      alt="Original input"
                      referrerPolicy="no-referrer"
                      className="aspect-[4/3] w-full rounded-xl object-contain bg-[#ECEEF2] dark:bg-[#11141B]"
                    />
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-[#E2E5EB] bg-white p-2.5 dark:border-[#262B36] dark:bg-[#171A21]">
                    <p className="mb-1.5 text-xs font-medium text-[#4F5665] dark:text-[#C4CAD4]">
                      2. Grayscale Luminance
                    </p>
                    <img
                      src={processedResult.grayscaleDataUrl}
                      alt="Grayscale conversion"
                      referrerPolicy="no-referrer"
                      className="aspect-[4/3] w-full rounded-xl object-contain bg-[#ECEEF2] dark:bg-[#11141B]"
                    />
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-[#E2E5EB] bg-white p-2.5 dark:border-[#262B36] dark:bg-[#171A21]">
                    <p className="mb-1.5 text-xs font-medium text-[#4F5665] dark:text-[#C4CAD4]">
                      3. {activeInfo.label} Output
                    </p>
                    <img
                      src={processedResult.imageDataUrl}
                      alt="Edge map result"
                      referrerPolicy="no-referrer"
                      className="aspect-[4/3] w-full rounded-xl object-contain bg-black"
                    />
                  </div>
                </div>
              )}

              <ExportBar operationTag={`edges_${method}`} />
            </>
          ) : (
            <ImageUploadZone className="min-h-[360px]" />
          )}
        </div>

        <aside className="flex flex-col gap-4 self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Operator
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

          <div className="space-y-4 border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
            {method === 'canny' ? (
              <>
                <SliderControl
                  label="Low Threshold"
                  value={lowThreshold}
                  min={5}
                  max={180}
                  defaultValue={40}
                  onChange={(v) => {
                    setLowThreshold(v);
                    if (v >= highThreshold) setHighThreshold(Math.min(250, v + 15));
                  }}
                />
                <SliderControl
                  label="High Threshold"
                  value={highThreshold}
                  min={20}
                  max={250}
                  defaultValue={110}
                  onChange={setHighThreshold}
                />
                <SliderControl
                  label="Gaussian Smoothing (σ)"
                  value={sigma}
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  defaultValue={1.2}
                  onChange={setSigma}
                />
              </>
            ) : (
              <SliderControl
                label="Gradient Threshold"
                value={threshold}
                min={0}
                max={200}
                defaultValue={45}
                onChange={setThreshold}
                helper="Suppresses edge responses weaker than threshold"
              />
            )}
          </div>

          <button
            type="button"
            disabled={!sourceFile || isProcessing}
            onClick={() => void apply()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
          >
            {isProcessing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Detect Edges
          </button>
        </aside>
      </div>
    </div>
  );
}
