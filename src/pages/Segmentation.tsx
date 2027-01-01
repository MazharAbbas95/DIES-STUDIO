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
  { id: 'otsu', label: 'Otsu Auto', desc: 'Finds the optimal threshold maximizing between-class variance σb²(t).' },
  { id: 'binary', label: 'Binary', desc: 'Pixels above T become white (255); others become black (0).' },
  { id: 'binary-inv', label: 'Binary Inverse', desc: 'Inverted binary mask useful for dark foreground subjects.' },
  { id: 'adaptive', label: 'Adaptive Mean', desc: 'Computes local mean over an odd neighborhood window minus constant C.' },
  { id: 'erosion', label: 'Erosion', desc: 'Shrinks foreground white regions using a square structuring element.' },
  { id: 'dilation', label: 'Dilation', desc: 'Expands foreground white regions to bridge narrow gaps.' },
  { id: 'opening', label: 'Opening', desc: 'Erosion followed by dilation — removes small isolated foreground noise.' },
  { id: 'closing', label: 'Closing', desc: 'Dilation followed by erosion — fills small dark holes inside objects.' },
];

export function Segmentation() {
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

  const [method, setMethod] = useState('otsu');
  const [appliedMethod, setAppliedMethod] = useState<string | null>(null);
  const selectMethod = (id: string) => {
    setMethod(id);
    if (id !== appliedMethod) {
      setProcessedResult(null);
      setAppliedMethod(null);
    }
  };
  const [threshold, setThreshold] = useState(127);
  const [blockSize, setBlockSize] = useState(15);
  const [constantC, setConstantC] = useState(6);
  const [kernelSize, setKernelSize] = useState(3);
  const [iterations, setIterations] = useState(1);

  useEffect(() => {
    if (reapplyRequest && reapplyRequest.module === 'segmentation') {
      const p = reapplyRequest.parameters;
      if (typeof p.method === 'string' && METHODS.some((m) => m.id === p.method)) setMethod(p.method);
      if (typeof p.threshold === 'number') setThreshold(p.threshold);
      if (typeof p.blockSize === 'number') setBlockSize(p.blockSize);
      if (typeof p.constantC === 'number') setConstantC(p.constantC);
      if (typeof p.kernelSize === 'number') setKernelSize(p.kernelSize);
      if (typeof p.iterations === 'number') setIterations(p.iterations);
      setReapplyRequest(null);
    }
  }, [reapplyRequest, setReapplyRequest]);

  const activeInfo = METHODS.find((m) => m.id === method) || METHODS[0];
  const isMorph = ['erosion', 'dilation', 'opening', 'closing'].includes(method);

  const apply = async () => {
    if (!sourceFile) {
      notify('info', 'Upload an image', 'Select an image or sample first.');
      return;
    }
    const signal = beginProcessing('Segmentation', estimateProcessingMs('standard', originalInfo));
    if (!signal) return;
    const params = { method, threshold, blockSize, constantC, kernelSize, iterations };
    try {
      const res = await processImageEndpoint(
        '/segmentation/apply',
        sourceFile,
        params,
        outputFormat,
        jpegQuality,
        signal,
        sourceId
      );
      setProcessedResult(res);
      setAppliedMethod(method);
      notify(
        'success',
        `${activeInfo.label} complete`,
        `${res.metadata?.computedThreshold !== undefined ? `Threshold T=${res.metadata.computedThreshold} · ` : ''}${res.processingMs} ms`
      );
      if (user?.emailVerified) {
        await recordProcessingHistory({
          originalFilename: sourceFile.name,
          imageWidth: res.outputInfo.width,
          imageHeight: res.outputInfo.height,
          module: 'segmentation',
          operation: `segmentation.${method}`,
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
        notify('error', 'Segmentation failed', extractApiError(err), {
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
        title="Image Segmentation & Thresholding"
        description="Partition foreground from background using global, adaptive, or Otsu thresholding and morphological filtering."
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
                afterLabel={
                  !appliedMethod
                    ? 'Not applied yet'
                    : processedResult?.metadata?.computedThreshold !== undefined
                      ? `${METHODS.find((m) => m.id === appliedMethod)?.label || 'Segmentation'} (T=${processedResult.metadata.computedThreshold})`
                      : METHODS.find((m) => m.id === appliedMethod)?.label || 'Segmentation'
                }
                className="min-h-[460px]"
              />
              <ExportBar operationTag={`seg_${method}`} />
            </>
          ) : (
            <ImageUploadZone className="min-h-[360px]" />
          )}
        </div>

        <aside className="flex flex-col gap-4 self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Method
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => selectMethod(m.id)}
                  className={`rounded-xl border px-2 py-2 text-xs font-medium transition-colors ${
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
            {(method === 'binary' || method === 'binary-inv') && (
              <SliderControl
                label="Threshold (T)"
                value={threshold}
                min={0}
                max={255}
                defaultValue={127}
                onChange={setThreshold}
              />
            )}
            {method === 'adaptive' && (
              <>
                <SliderControl
                  label="Neighborhood Window"
                  value={blockSize}
                  min={3}
                  max={41}
                  step={2}
                  unit=" px"
                  defaultValue={15}
                  onChange={setBlockSize}
                />
                <SliderControl
                  label="Offset Constant (C)"
                  value={constantC}
                  min={-20}
                  max={30}
                  defaultValue={6}
                  onChange={setConstantC}
                />
              </>
            )}
            {isMorph && (
              <>
                <SliderControl
                  label="Structuring Kernel"
                  value={kernelSize}
                  min={3}
                  max={11}
                  step={2}
                  unit=" px"
                  defaultValue={3}
                  onChange={setKernelSize}
                />
                <SliderControl
                  label="Iterations"
                  value={iterations}
                  min={1}
                  max={4}
                  defaultValue={1}
                  onChange={setIterations}
                />
              </>
            )}
          </div>

          <button
            type="button"
            disabled={!sourceFile || isProcessing}
            onClick={() => void apply()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
          >
            {isProcessing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Apply Segmentation
          </button>
        </aside>
      </div>
    </div>
  );
}
