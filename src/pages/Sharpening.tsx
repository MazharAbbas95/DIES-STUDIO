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
    id: 'unsharp-mask',
    label: 'Unsharp Mask',
    desc: 'Subtracts a Gaussian-blurred copy from the original to isolate high frequencies: I + k · (I − Gσ(I)).',
  },
  {
    id: 'laplacian',
    label: 'Laplacian',
    desc: 'Enhances rapid intensity transitions using the discrete second derivative ∇²I (4- or 8-neighbor kernel).',
  },
  {
    id: 'high-pass',
    label: 'High-Pass Filter',
    desc: 'Adds the isolated high-frequency residual back onto the base image to boost micro-contrast.',
  },
  {
    id: 'edge-enhancement',
    label: 'Edge Enhancement',
    desc: 'Modulates sharpening gain proportionally to local Sobel gradient magnitude to avoid boosting flat areas.',
  },
];

export function Sharpening() {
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

  const [method, setMethod] = useState('unsharp-mask');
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
  const [strength, setStrength] = useState(1.2);
  const [sigma, setSigma] = useState(1.2);
  const [threshold, setThreshold] = useState(2);
  const [kernelType, setKernelType] = useState<'4-neighbor' | '8-neighbor'>('4-neighbor');

  useEffect(() => {
    if (reapplyRequest && reapplyRequest.module === 'sharpening') {
      const p = reapplyRequest.parameters;
      if (typeof p.method === 'string' && METHODS.some((m) => m.id === p.method)) setMethod(p.method);
      if (typeof p.strength === 'number') setStrength(p.strength);
      if (typeof p.sigma === 'number') setSigma(p.sigma);
      if (typeof p.threshold === 'number') setThreshold(p.threshold);
      if (p.kernelType === '4-neighbor' || p.kernelType === '8-neighbor') setKernelType(p.kernelType);
      setReapplyRequest(null);
    }
  }, [reapplyRequest, setReapplyRequest]);

  const activeInfo = METHODS.find((m) => m.id === method) || METHODS[0];

  const apply = async () => {
    if (!sourceFile) {
      notify('info', 'Upload an image', 'Select an image or sample first.');
      return;
    }
    const signal = beginProcessing('Sharpening', estimateProcessingMs('standard', originalInfo));
    if (!signal) return;
    const params = { method, strength, sigma, threshold, kernelType };
    try {
      const res = await processImageEndpoint(
        '/sharpening/apply',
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
          module: 'sharpening',
          operation: `sharpening.${method}`,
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
        notify('error', 'Sharpening failed', extractApiError(err), {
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
        title="Image Sharpening"
        description="Accentuate fine structures and high-frequency detail with mathematically controlled sharpening filters."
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
              <ExportBar operationTag={`sharp_${method}`} />
            </>
          ) : (
            <ImageUploadZone className="min-h-[360px]" />
          )}
        </div>

        <aside className="flex flex-col gap-4 self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Technique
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
            <SliderControl
              label="Strength"
              value={strength}
              min={0.1}
              max={3.5}
              step={0.1}
              defaultValue={1.2}
              onChange={setStrength}
            />
            {(method === 'unsharp-mask' || method === 'high-pass') && (
              <SliderControl
                label="Gaussian Radius (σ)"
                value={sigma}
                min={0.4}
                max={4.0}
                step={0.1}
                defaultValue={1.2}
                onChange={setSigma}
              />
            )}
            {method === 'unsharp-mask' && (
              <SliderControl
                label="Noise Threshold"
                value={threshold}
                min={0}
                max={40}
                defaultValue={2}
                onChange={setThreshold}
                helper="Skips boosting differences below this intensity"
              />
            )}
            {method === 'laplacian' && (
              <div className="flex items-center gap-1 rounded-lg bg-[#F1F3F6] p-1 dark:bg-[#222732]">
                {(['4-neighbor', '8-neighbor'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKernelType(k)}
                    className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                      kernelType === k
                        ? 'bg-white text-[#14171F] shadow-sm dark:bg-[#323846] dark:text-white'
                        : 'text-[#5C6370] dark:text-[#9CA3AF]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!sourceFile || isProcessing}
            onClick={() => void apply()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
          >
            {isProcessing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Apply Sharpening
          </button>
        </aside>
      </div>
    </div>
  );
}
