import React, { useEffect, useState } from 'react';
import { FlipHorizontal2, FlipVertical2, Loader2, Play, RotateCcw, RotateCw } from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { BeforeAfterViewer } from '../components/comparison/BeforeAfterViewer';
import { ImageUploadZone } from '../components/upload/ImageUploadZone';
import { ExportBar } from '../components/controls/ExportBar';
import { estimateProcessingMs, useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';
import { extractApiError, isCanceledError, processImageEndpoint } from '../services/api';
import { recordProcessingHistory } from '../services/firestoreService';
import { summarizeParams } from '../utils/download';

export function Transformations() {
  const { user } = useAuth();
  const {
    sourceFile,
    sourceId,
    originalUrl,
    originalInfo,
    processedResult,
    setProcessedResult,
    isProcessing,
    beginProcessing,
    endProcessing,
    outputFormat,
    jpegQuality,
    notify,
    reapplyRequest,
    setReapplyRequest,
  } = useWorkspace();

  const [rotate, setRotate] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [resizeWidth, setResizeWidth] = useState<string>('');
  const [resizeHeight, setResizeHeight] = useState<string>('');
  const [maintainAspect, setMaintainAspect] = useState(true);
  const [interpolation, setInterpolation] = useState<'nearest' | 'bilinear' | 'bicubic'>('bicubic');

  const [enableCrop, setEnableCrop] = useState(false);
  const [cropX, setCropX] = useState(0);
  const [cropY, setCropY] = useState(0);
  const [cropW, setCropW] = useState(0);
  const [cropH, setCropH] = useState(0);

  useEffect(() => {
    if (originalInfo) {
      setResizeWidth(String(originalInfo.width));
      setResizeHeight(String(originalInfo.height));
      setCropX(0);
      setCropY(0);
      setCropW(Math.round(originalInfo.width * 0.8));
      setCropH(Math.round(originalInfo.height * 0.8));
    }
  }, [originalInfo?.width, originalInfo?.height]);

  useEffect(() => {
    if (reapplyRequest && reapplyRequest.module === 'transform') {
      const p = reapplyRequest.parameters;
      if (typeof p.rotate === 'number') setRotate(p.rotate);
      if (typeof p.flipH === 'boolean') setFlipH(p.flipH);
      if (typeof p.flipV === 'boolean') setFlipV(p.flipV);
      if (typeof p.maintainAspect === 'boolean') setMaintainAspect(p.maintainAspect);
      if (p.interpolation === 'nearest' || p.interpolation === 'bilinear' || p.interpolation === 'bicubic') {
        setInterpolation(p.interpolation);
      }
      if (typeof p.resizeWidth === 'number') setResizeWidth(String(p.resizeWidth));
      if (typeof p.resizeHeight === 'number') setResizeHeight(String(p.resizeHeight));
      if (typeof p.cropW === 'number' && typeof p.cropH === 'number' && p.cropW > 0 && p.cropH > 0) {
        setEnableCrop(true);
        setCropX(typeof p.cropX === 'number' ? p.cropX : 0);
        setCropY(typeof p.cropY === 'number' ? p.cropY : 0);
        setCropW(p.cropW);
        setCropH(p.cropH);
      }
      setReapplyRequest(null);
    }
  }, [reapplyRequest, setReapplyRequest]);

  const handleWidthChange = (val: string) => {
    setResizeWidth(val);
    const num = Number(val);
    if (maintainAspect && originalInfo && num > 0) {
      setResizeHeight(String(Math.round((num / originalInfo.width) * originalInfo.height)));
    }
  };

  const handleHeightChange = (val: string) => {
    setResizeHeight(val);
    const num = Number(val);
    if (maintainAspect && originalInfo && num > 0) {
      setResizeWidth(String(Math.round((num / originalInfo.height) * originalInfo.width)));
    }
  };

  const apply = async () => {
    if (!sourceFile) {
      notify('info', 'Upload an image', 'Select an image or sample first.');
      return;
    }
    const signal = beginProcessing('Transformation', estimateProcessingMs('standard', originalInfo));
    if (!signal) return;
    const params: Record<string, unknown> = {
      rotate,
      flipH,
      flipV,
      maintainAspect,
      interpolation,
    };
    const rwNum = Number(resizeWidth);
    const rhNum = Number(resizeHeight);
    const resizeChanged =
      !originalInfo || rwNum !== originalInfo.width || rhNum !== originalInfo.height;
    // Only send resize dims when the user actually changed them. Sending the
    // unchanged original width/height after a 90-degree rotation forced the
    // rotated output back into the pre-rotation box (669x896 instead of 896x1200).
    if (resizeChanged) {
      if (resizeWidth && rwNum >= 16) params.resizeWidth = rwNum;
      if (resizeHeight && rhNum >= 16) params.resizeHeight = rhNum;
    }
    if (enableCrop && cropW > 0 && cropH > 0) {
      params.cropX = cropX;
      params.cropY = cropY;
      params.cropW = cropW;
      params.cropH = cropH;
    }

    try {
      const res = await processImageEndpoint(
        '/transform/apply',
        sourceFile,
        params,
        outputFormat,
        jpegQuality,
        signal,
        sourceId
      );
      setProcessedResult(res);
      notify(
        'success',
        'Transform complete',
        `Output ${res.outputInfo.width}×${res.outputInfo.height} (${interpolation})`
      );
      if (user?.emailVerified) {
        await recordProcessingHistory({
          originalFilename: sourceFile.name,
          imageWidth: res.outputInfo.width,
          imageHeight: res.outputInfo.height,
          module: 'transform',
          operation: `transform.${interpolation}`,
          operationLabel: `Transform (${interpolation})`,
          parametersSummary: summarizeParams(params),
          parameters: params,
          outputFormat: res.outputInfo.format as 'png' | 'jpeg' | 'webp',
          processingMs: res.processingMs,
          status: 'completed',
        }).catch((e) => console.error('History logging failed', e));
      }
    } catch (err) {
      if (isCanceledError(err)) {
        notify('info', 'Processing canceled');
      } else {
        notify('error', 'Transform failed', extractApiError(err), {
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
        title="Image Transformations"
        description="Rotate, flip, crop, and resize images with nearest-neighbor, bilinear, or bicubic interpolation."
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-3 min-w-0">
          {sourceFile && originalUrl ? (
            <>
              <ImageUploadZone compact />
              <BeforeAfterViewer
                originalUrl={originalUrl}
                processedUrl={processedResult?.imageDataUrl || null}
                sameDimensions={processedResult?.metrics?.sameDimensions ?? true}
                beforeLabel="Original"
                afterLabel={
                  processedResult?.outputInfo
                    ? `${processedResult.outputInfo.width}×${processedResult.outputInfo.height}`
                    : 'Transform Preview'
                }
                className="min-h-[460px]"
              />
              <ExportBar operationTag="transformed" />
            </>
          ) : (
            <ImageUploadZone className="min-h-[360px]" />
          )}
        </div>

        <aside className="flex flex-col gap-4 self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          {/* Rotation & Flip */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Orientation ({rotate}°)
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => setRotate((r) => (r - 90 + 360) % 360)}
                title="Rotate 90° left"
                className="flex h-9 items-center justify-center rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] text-[#2A303C] hover:border-[#4F5CEB] dark:border-[#2C3240] dark:bg-[#1E222B] dark:text-[#D5DAE2]"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setRotate((r) => (r + 90) % 360)}
                title="Rotate 90° right"
                className="flex h-9 items-center justify-center rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] text-[#2A303C] hover:border-[#4F5CEB] dark:border-[#2C3240] dark:bg-[#1E222B] dark:text-[#D5DAE2]"
              >
                <RotateCw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setFlipH((v) => !v)}
                title="Flip horizontal"
                className={`flex h-9 items-center justify-center rounded-xl border transition-colors ${
                  flipH
                    ? 'border-[#4F5CEB] bg-[#F0F2FD] text-[#4F5CEB] dark:bg-[#4F5CEB]/15'
                    : 'border-[#DCE0E8] bg-[#F8F9FB] text-[#2A303C] dark:border-[#2C3240] dark:bg-[#1E222B] dark:text-[#D5DAE2]'
                }`}
              >
                <FlipHorizontal2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setFlipV((v) => !v)}
                title="Flip vertical"
                className={`flex h-9 items-center justify-center rounded-xl border transition-colors ${
                  flipV
                    ? 'border-[#4F5CEB] bg-[#F0F2FD] text-[#4F5CEB] dark:bg-[#4F5CEB]/15'
                    : 'border-[#DCE0E8] bg-[#F8F9FB] text-[#2A303C] dark:border-[#2C3240] dark:bg-[#1E222B] dark:text-[#D5DAE2]'
                }`}
              >
                <FlipVertical2 className="h-4 w-4" />
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={359}
              value={rotate}
              onChange={(e) => setRotate(Number(e.target.value))}
              className="dies-slider"
            />
          </div>

          {/* Resize & Interpolation */}
          <div className="space-y-3 border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                Resize Dimensions
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-[#5C6370] dark:text-[#9CA3AF]">
                <input
                  type="checkbox"
                  checked={maintainAspect}
                  onChange={(e) => setMaintainAspect(e.target.checked)}
                />
                Lock ratio
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="mb-1 block text-[11px] text-[#666D7A]">Width (px)</span>
                <input
                  type="number"
                  min={16}
                  max={4096}
                  value={resizeWidth}
                  onChange={(e) => handleWidthChange(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE0E8] bg-[#F8F9FB] px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-[#2E3442] dark:bg-[#1E222B]"
                />
              </div>
              <div>
                <span className="mb-1 block text-[11px] text-[#666D7A]">Height (px)</span>
                <input
                  type="number"
                  min={16}
                  max={4096}
                  value={resizeHeight}
                  onChange={(e) => handleHeightChange(e.target.value)}
                  className="w-full rounded-lg border border-[#DCE0E8] bg-[#F8F9FB] px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-[#2E3442] dark:bg-[#1E222B]"
                />
              </div>
            </div>
            <div>
              <span className="mb-1.5 block text-[11px] font-medium text-[#5C6370]">
                Interpolation Kernel
              </span>
              <div className="flex gap-1 rounded-lg bg-[#F1F3F6] p-1 dark:bg-[#222732]">
                {(['nearest', 'bilinear', 'bicubic'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setInterpolation(k)}
                    className={`flex-1 rounded-md py-1 text-[11px] font-medium capitalize ${
                      interpolation === k
                        ? 'bg-white text-[#14171F] shadow-sm dark:bg-[#323846] dark:text-white'
                        : 'text-[#5C6370] dark:text-[#9CA3AF]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Crop Coordinates */}
          <div className="space-y-2.5 border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
            <label className="flex items-center justify-between text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              <span>Crop Region</span>
              <input
                type="checkbox"
                checked={enableCrop}
                onChange={(e) => setEnableCrop(e.target.checked)}
              />
            </label>
            {enableCrop && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="mb-1 block text-[11px] text-[#666D7A]">X offset</span>
                  <input
                    type="number"
                    min={0}
                    value={cropX}
                    onChange={(e) => setCropX(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#DCE0E8] bg-[#F8F9FB] px-2.5 py-1.5 font-mono text-xs dark:border-[#2E3442] dark:bg-[#1E222B]"
                  />
                </div>
                <div>
                  <span className="mb-1 block text-[11px] text-[#666D7A]">Y offset</span>
                  <input
                    type="number"
                    min={0}
                    value={cropY}
                    onChange={(e) => setCropY(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#DCE0E8] bg-[#F8F9FB] px-2.5 py-1.5 font-mono text-xs dark:border-[#2E3442] dark:bg-[#1E222B]"
                  />
                </div>
                <div>
                  <span className="mb-1 block text-[11px] text-[#666D7A]">Crop width</span>
                  <input
                    type="number"
                    min={16}
                    value={cropW}
                    onChange={(e) => setCropW(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#DCE0E8] bg-[#F8F9FB] px-2.5 py-1.5 font-mono text-xs dark:border-[#2E3442] dark:bg-[#1E222B]"
                  />
                </div>
                <div>
                  <span className="mb-1 block text-[11px] text-[#666D7A]">Crop height</span>
                  <input
                    type="number"
                    min={16}
                    value={cropH}
                    onChange={(e) => setCropH(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#DCE0E8] bg-[#F8F9FB] px-2.5 py-1.5 font-mono text-xs dark:border-[#2E3442] dark:bg-[#1E222B]"
                  />
                </div>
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
            Apply Transform
          </button>
        </aside>
      </div>
    </div>
  );
}
