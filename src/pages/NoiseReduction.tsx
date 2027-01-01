import React, { useEffect, useState } from 'react';
import { Loader2, Play, TriangleAlert } from 'lucide-react';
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
    id: 'bilateral',
    label: 'Bilateral Filter',
    desc: 'Edge-preserving smoothing that combines spatial distance and pixel intensity difference Gaussian weights.',
  },
  {
    id: 'gaussian',
    label: 'Gaussian Blur',
    desc: 'Separable convolution with a symmetric Gaussian kernel to suppress high-frequency additive noise.',
  },
  {
    id: 'median',
    label: 'Median Filter',
    desc: 'Non-linear rank filter replacing each pixel with its neighborhood median — effective against salt-and-pepper noise.',
  },
  {
    id: 'nlm',
    label: 'Non-Local Means',
    desc: 'Averages pixels across a search window weighted by 3×3 patch similarity, preserving fine repeating texture.',
  },
];

export function NoiseReduction() {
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

  const [method, setMethod] = useState('bilateral');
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
  const [kernelSize, setKernelSize] = useState(5);
  const [sigma, setSigma] = useState(1.4);
  const [sigmaColor, setSigmaColor] = useState(35);
  const [sigmaSpace, setSigmaSpace] = useState(5);
  const [h, setH] = useState(12);
  const [windowSize, setWindowSize] = useState(7);

  useEffect(() => {
    if (reapplyRequest && reapplyRequest.module === 'denoising') {
      const p = reapplyRequest.parameters;
      if (typeof p.method === 'string' && METHODS.some((m) => m.id === p.method)) setMethod(p.method);
      if (typeof p.kernelSize === 'number') setKernelSize(p.kernelSize);
      if (typeof p.sigma === 'number') setSigma(p.sigma);
      if (typeof p.sigmaColor === 'number') setSigmaColor(p.sigmaColor);
      if (typeof p.sigmaSpace === 'number') setSigmaSpace(p.sigmaSpace);
      if (typeof p.h === 'number') setH(p.h);
      if (typeof p.windowSize === 'number') setWindowSize(p.windowSize);
      setReapplyRequest(null);
    }
  }, [reapplyRequest, setReapplyRequest]);

  const activeInfo = METHODS.find((m) => m.id === method) || METHODS[0];

  const apply = async () => {
    if (!sourceFile) {
      notify('info', 'Upload an image', 'Select an image or sample first.');
      return;
    }
    const signal = beginProcessing(method === 'nlm' ? 'Non-Local Means denoising (slow, full resolution)' : 'Denoising', estimateProcessingMs(method === 'nlm' ? 'heavy' : 'standard', originalInfo));
    if (!signal) return;
    const params =
      method === 'gaussian'
        ? { method, kernelSize, sigma }
        : method === 'median'
        ? { method, kernelSize }
        : method === 'bilateral'
        ? { method, kernelSize, sigmaColor, sigmaSpace }
        : { method, h, windowSize };

    try {
      const res = await processImageEndpoint(
        '/denoising/apply',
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
          module: 'denoising',
          operation: `denoising.${method}`,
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
        notify('error', 'Denoising failed', extractApiError(err), {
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
        title="Noise Reduction"
        description="Suppress Gaussian and impulse noise using spatial and patch-based denoising filters."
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
                className="min-h-[460px]"
              />
              <ExportBar operationTag={`denoise_${method}`} />
            </>
          ) : (
            <ImageUploadZone className="min-h-[360px]" />
          )}
        </div>

        <aside className="flex flex-col gap-4 self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Filter Method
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
            {(method === 'gaussian' || method === 'median' || method === 'bilateral') && (
              <SliderControl
                label="Kernel Size"
                value={kernelSize}
                min={3}
                max={method === 'median' ? 9 : method === 'bilateral' ? 11 : 15}
                step={2}
                unit=" px"
                defaultValue={method === 'median' ? 3 : 5}
                onChange={setKernelSize}
              />
            )}
            {method === 'gaussian' && (
              <SliderControl
                label="Sigma (σ)"
                value={sigma}
                min={0.3}
                max={6.0}
                step={0.1}
                defaultValue={1.4}
                onChange={setSigma}
              />
            )}
            {method === 'bilateral' && (
              <>
                <SliderControl
                  label="Sigma Color"
                  value={sigmaColor}
                  min={5}
                  max={120}
                  defaultValue={35}
                  onChange={setSigmaColor}
                  helper="Range sensitivity preserving sharp edges"
                />
                <SliderControl
                  label="Sigma Space"
                  value={sigmaSpace}
                  min={1}
                  max={20}
                  defaultValue={5}
                  onChange={setSigmaSpace}
                  helper="Spatial distance falloff radius"
                />
              </>
            )}
            {method === 'nlm' && (
              <>
                <SliderControl
                  label="Filter Strength (h)"
                  value={h}
                  min={2}
                  max={40}
                  defaultValue={12}
                  onChange={setH}
                  helper="Higher h removes stronger noise but softens detail"
                />
                <SliderControl
                  label="Search Window"
                  value={windowSize}
                  min={5}
                  max={11}
                  step={2}
                  unit=" px"
                  defaultValue={7}
                  onChange={setWindowSize}
                  helper="Full-resolution output; larger search windows take longer"
                />
              </>
            )}
          </div>

          {method === 'nlm' && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <p>
                <strong>Slow filter:</strong> Non-Local Means keeps full resolution and typically
                takes about {Math.max(2, Math.round(estimateProcessingMs('heavy', originalInfo) / 1000))}s
                for this image size. A progress banner with a Cancel button appears while it runs.
              </p>
            </div>
          )}

          <button
            type="button"
            disabled={!sourceFile || isProcessing}
            onClick={() => void apply()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
          >
            {isProcessing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Apply Denoising
          </button>
        </aside>
      </div>
    </div>
  );
}
