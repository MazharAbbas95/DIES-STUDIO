import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Play, RotateCcw, Sliders, Trash2 } from 'lucide-react';
import { BeforeAfterViewer } from '../components/comparison/BeforeAfterViewer';
import { ImageUploadZone } from '../components/upload/ImageUploadZone';
import { SliderControl } from '../components/controls/SliderControl';
import { ExportBar } from '../components/controls/ExportBar';
import { SavePresetModal } from '../components/common/SavePresetModal';
import { estimateProcessingMs, useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';
import { extractApiError, isCanceledError, processImageEndpoint } from '../services/api';
import { deleteCustomPreset, fetchCustomPresets, recordProcessingHistory } from '../services/firestoreService';
import { summarizeParams } from '../utils/download';
import type { CustomPreset } from '../types/dies';

interface EnhancementParams {
  brightness: number;
  contrast: number;
  gamma: number;
  saturation: number;
  exposure: number;
  sharpness: number;
  preset: string;
  portraitBlur?: boolean;
}

const DEFAULT_PARAMS: EnhancementParams = {
  brightness: 0,
  contrast: 0,
  gamma: 1.0,
  saturation: 0,
  exposure: 0,
  sharpness: 0,
  preset: 'custom',
};

const PRESETS: {
  id: string;
  label: string;
  note: string;
  params: EnhancementParams;
}[] = [
  {
    id: 'smart-auto',
    label: '✨ Smart Auto',
    note: 'One-tap fix: auto white balance, shadow lift, local contrast, vibrance, denoise & sharpening (classical, non-AI).',
    params: { brightness: 0, contrast: 0, gamma: 1.0, saturation: 0, exposure: 0, sharpness: 0, preset: 'smart-auto' },
  },
  {
    id: 'iphone-look',
    label: 'iPhone Look',
    note: 'Phone-HDR style: warm white balance, lifted shadows, soft highlights, punchy colour.',
    params: { brightness: 0, contrast: 0, gamma: 1.0, saturation: 0, exposure: 0, sharpness: 0, preset: 'iphone-look' },
  },
  {
    id: 'portrait',
    label: 'Portrait',
    note: 'Skin-tone aware smoothing, eye/detail sharpening and optional background blur.',
    params: { brightness: 0, contrast: 0, gamma: 1.0, saturation: 0, exposure: 0, sharpness: 0, preset: 'portrait', portraitBlur: true },
  },
  {
    id: 'vivid',
    label: 'Vivid',
    note: 'Strong colour and local contrast for dull, flat photos.',
    params: { brightness: 0, contrast: 0, gamma: 1.0, saturation: 0, exposure: 0, sharpness: 0, preset: 'vivid' },
  },
  {
    id: 'old-photo',
    label: 'Old Photo',
    note: 'Faded-print restore: colour-cast removal, dehaze, contrast recovery and denoise.',
    params: { brightness: 0, contrast: 0, gamma: 1.0, saturation: 0, exposure: 0, sharpness: 0, preset: 'old-photo' },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    note: 'Moderate contrast, gentle brightness & light unsharp mask.',
    params: { brightness: 6, contrast: 14, gamma: 1.06, saturation: 8, exposure: 0.1, sharpness: 22, preset: 'balanced' },
  },
  {
    id: 'strong',
    label: 'Strong',
    note: 'Stronger contrast curve, higher saturation & crisp sharpening.',
    params: { brightness: 8, contrast: 28, gamma: 1.12, saturation: 18, exposure: 0.15, sharpness: 48, preset: 'strong' },
  },
  {
    id: 'restoration',
    label: 'Restoration',
    note: 'Bilateral denoising followed by mild contrast & controlled sharpening.',
    params: { brightness: 4, contrast: 12, gamma: 1.05, saturation: 4, exposure: 0.05, sharpness: 26, preset: 'restoration' },
  },
  {
    id: 'auto-correction',
    label: 'Auto Correction',
    note: 'Conventional CLAHE adaptive contrast + luminance normalization (non-AI).',
    params: { brightness: 0, contrast: 6, gamma: 1.0, saturation: 10, exposure: 0, sharpness: 20, preset: 'auto-correction' },
  },
  {
    id: 'hd-upscale',
    label: 'HD Upscale',
    note: 'Bicubic interpolation resize (2×, max 3200px wide; non-AI).',
    params: { brightness: 0, contrast: 0, gamma: 1.0, saturation: 0, exposure: 0, sharpness: 0, preset: 'hd-upscale' },
  },
];

export function EnhancementStudio() {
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
    samples,
    notify,
    reapplyRequest,
    setReapplyRequest,
  } = useWorkspace();

  // Initialise params from the default-selected preset so the first Enhance
  // click applies it (previously activePreset='balanced' but params were all-zero). //
  const [params, setParams] = useState<EnhancementParams>(PRESETS[0].params);
  const [activePreset, setActivePreset] = useState<string>('smart-auto');
  const [showControls, setShowControls] = useState(true);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>([]);

  const loadPresets = useCallback(async () => {
    if (!user?.emailVerified) return;
    try {
      const list = await fetchCustomPresets();
      setCustomPresets(list.filter((p) => p.module === 'enhancement'));
    } catch {
      // Quietly ignore if unverified
    }
  }, [user?.emailVerified]);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  // Apply history reapply request if arriving from History page
  useEffect(() => {
    if (reapplyRequest && reapplyRequest.module === 'enhancement') {
      setParams((prev) => ({ ...prev, ...(reapplyRequest.parameters as Partial<EnhancementParams>) }));
      setActivePreset('custom');
      setReapplyRequest(null);
    }
  }, [reapplyRequest, setReapplyRequest]);

  const runEnhancement = useCallback(
    async (overrideParams?: EnhancementParams) => {
      if (!sourceFile) {
        notify('info', 'Upload an image first', 'Drag & drop an image or pick a sample from the sidebar.');
        return;
      }
      const p =
        overrideParams ||
        (activePreset !== 'custom' && params.preset !== activePreset
          ? PRESETS.find((x) => x.id === activePreset)?.params || params
          : params);
      const signal = beginProcessing('Enhancement', estimateProcessingMs('standard', originalInfo));
      if (!signal) return;
      try {
        let result;
        if (p.preset === 'hd-upscale') {
          if (!originalInfo) {
            notify('info', 'Still reading image', 'Wait a moment for image inspection to finish before upscaling.');
            return;
          }
          const targetW = Math.min(3200, originalInfo.width * 2);
          result = await processImageEndpoint(
            '/transform/apply',
            sourceFile,
            { resizeWidth: targetW, interpolation: 'bicubic', maintainAspect: true },
            outputFormat,
            jpegQuality,
            signal,
            sourceId
          );
        } else {
          result = await processImageEndpoint(
            '/enhancement/apply',
            sourceFile,
            { ...p },
            outputFormat,
            jpegQuality,
            signal,
            sourceId
          );
        }
        setProcessedResult(result);
        notify('success', 'Enhancement complete', `Processed in ${result.processingMs} ms`);

        if (user?.emailVerified) {
          await recordProcessingHistory({
            originalFilename: sourceFile.name,
            imageWidth: result.outputInfo.width,
            imageHeight: result.outputInfo.height,
            module: 'enhancement',
            operation: `enhancement.${p.preset || 'custom'}`,
            operationLabel:
              PRESETS.find((x) => x.id === p.preset)?.label || 'Custom Enhancement',
            parametersSummary: summarizeParams({ ...p }),
            parameters: { ...p },
            outputFormat: result.outputInfo.format as 'png' | 'jpeg' | 'webp',
            processingMs: result.processingMs,
            mse: result.metrics.sameDimensions ? result.metrics.mse : undefined,
            psnr: result.metrics.psnr ?? undefined,
            ssim: result.metrics.sameDimensions ? result.metrics.ssim : undefined,
            status: 'completed',
          }).catch((e) => console.error('History logging failed', e));
        }
      } catch (err) {
        if (isCanceledError(err)) {
          notify('info', 'Processing canceled');
        } else {
          notify('error', 'Processing failed', extractApiError(err), {
            label: 'Retry',
            onClick: () => void runEnhancement(),
          });
        }
      } finally {
        endProcessing();
      }
    },
    [sourceFile, sourceId, params, activePreset, originalInfo, outputFormat, jpegQuality, beginProcessing, endProcessing, setProcessedResult, notify, user?.emailVerified]
  );

  const selectPreset = (presetId: string) => {
    const found = PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePreset(presetId);
    setParams(found.params);
    if (sourceFile) {
      void runEnhancement(found.params);
    }
  };

  const resetAll = () => {
    setParams(DEFAULT_PARAMS);
    setActivePreset('custom');
    setProcessedResult(null);
  };

  const heroFallback = samples[0]?.url || '/src/assets/images/sample_portrait_studio_1797955014469.jpg';
  const activePresetInfo = PRESETS.find((p) => p.id === activePreset);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        {/* Dominant Central Comparison Canvas (PixorAI Layout Reference) */}
        <div className="flex min-w-0 flex-col gap-3">
          {sourceFile && <ImageUploadZone compact />}

          <BeforeAfterViewer
            originalUrl={originalUrl || heroFallback}
            processedUrl={processedResult?.imageDataUrl || null}
            sameDimensions={processedResult?.metrics?.sameDimensions ?? true}
            beforeLabel="Before Enhance"
            afterLabel={processedResult ? 'After Enhance' : 'Preview Ready'}
            className="min-h-[520px] xl:min-h-[580px]"
            overlayBottom={
              <div className="mx-auto flex w-full max-w-2xl flex-col gap-2.5">
                {!sourceFile && <ImageUploadZone className="backdrop-blur-sm" />}

                {/* Preset Bar + Primary Enhance CTA matching the reference screenshot */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DFE3EA] bg-white/95 p-2 shadow-sm backdrop-blur-sm dark:border-[#2C3240] dark:bg-[#171A21]/95">
                  <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#F1F3F6] p-1 dark:bg-[#222732]">
                    {PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => selectPreset(preset.id)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                          activePreset === preset.id
                            ? 'bg-white text-[#14171F] shadow-sm dark:bg-[#323846] dark:text-white'
                            : 'text-[#5C6370] hover:text-[#14171F] dark:text-[#9CA3AF] dark:hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowControls((s) => !s)}
                      title="Toggle manual adjustment controls"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE0E8] text-[#4F5665] hover:bg-[#F5F6F8] xl:hidden dark:border-[#2E3442] dark:text-[#C4CAD4]"
                    >
                      <Sliders className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => void runEnhancement()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#4F5CEB] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#404CD6] disabled:opacity-60"
                    >
                      {isProcessing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      {isProcessing ? 'Processing...' : 'Enhance'}
                    </button>
                  </div>
                </div>

                {activePresetInfo && (
                  <p className="text-center text-[11px] text-[#4F5665] dark:text-[#9CA3AF]">
                    {activePresetInfo.note}
                  </p>
                )}
              </div>
            }
          />

          <ExportBar
            operationTag={activePreset || 'enhanced'}
            onSavePreset={() => setSaveModalOpen(true)}
          />
        </div>

        {/* Adjustable Enhancement Controls Side Panel */}
        {showControls && (
          <aside className="flex flex-col gap-4 rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
            <div className="flex items-center justify-between border-b border-[#ECEEF2] pb-3 dark:border-[#262B36]">
              <div>
                <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                  Adjustment Controls
                </h2>
                <p className="text-[11px] text-[#666D7A] dark:text-[#9CA3AF]">
                  Real pixel-level DSP pipeline
                </p>
              </div>
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#5C6370] hover:bg-[#F1F3F6] hover:text-[#14171F] dark:text-[#9CA3AF] dark:hover:bg-[#222732]"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            <div className="space-y-4">
              <SliderControl
                label="Brightness"
                value={params.brightness}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={(v) => {
                  setActivePreset('custom');
                  setParams((p) => ({ ...p, brightness: v, preset: 'custom' }));
                }}
                helper="Additive luminance offset (I' = I + β)"
              />
              <SliderControl
                label="Contrast"
                value={params.contrast}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={(v) => {
                  setActivePreset('custom');
                  setParams((p) => ({ ...p, contrast: v, preset: 'custom' }));
                }}
                helper="Linear gain centered around intensity 128"
              />
              <SliderControl
                label="Exposure"
                value={params.exposure}
                min={-2}
                max={2}
                step={0.05}
                unit=" EV"
                defaultValue={0}
                onChange={(v) => {
                  setActivePreset('custom');
                  setParams((p) => ({ ...p, exposure: v, preset: 'custom' }));
                }}
                helper="Multiplicative exposure scaling (2^EV)"
              />
              <SliderControl
                label="Gamma Correction"
                value={params.gamma}
                min={0.2}
                max={3.0}
                step={0.02}
                defaultValue={1.0}
                onChange={(v) => {
                  setActivePreset('custom');
                  setParams((p) => ({ ...p, gamma: v, preset: 'custom' }));
                }}
                helper="Non-linear LUT: O = 255 · (I / 255)^(1 / γ)"
              />
              <SliderControl
                label="Saturation"
                value={params.saturation}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={(v) => {
                  setActivePreset('custom');
                  setParams((p) => ({ ...p, saturation: v, preset: 'custom' }));
                }}
                helper="Interpolates RGB distance from BT.601 luma"
              />
              <SliderControl
                label="Sharpness"
                value={params.sharpness}
                min={0}
                max={100}
                defaultValue={0}
                onChange={(v) => {
                  setActivePreset('custom');
                  setParams((p) => ({ ...p, sharpness: v, preset: 'custom' }));
                }}
                helper="Unsharp masking intensity (high-frequency boost)"
              />
            </div>

            {activePreset === 'portrait' && (
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[#ECEEF2] bg-[#F8F9FB] px-3 py-2.5 text-xs font-medium text-[#14171F] dark:border-[#262B36] dark:bg-[#1E222B] dark:text-[#F1F3F7]">
                Background blur (portrait mode)
                <input
                  type="checkbox"
                  checked={params.portraitBlur !== false}
                  onChange={(e) => {
                    const next = { ...params, portraitBlur: e.target.checked, preset: 'portrait' };
                    setParams(next);
                    if (sourceFile) void runEnhancement(next);
                  }}
                  className="h-4 w-4 accent-[#4F5CEB]"
                />
              </label>
            )}

            <button
              type="button"
              disabled={!sourceFile || isProcessing}
              onClick={() => void runEnhancement()}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#404CD6] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isProcessing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Apply Enhancement
            </button>

            {/* Saved User Presets from Firestore */}
            {customPresets.length > 0 && (
              <div className="border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
                <p className="mb-2 text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                  Saved Presets
                </p>
                <div className="space-y-1.5">
                  {customPresets.map((preset) => (
                    <div
                      key={preset.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#ECEEF2] bg-[#F8F9FB] px-3 py-2 dark:border-[#262B36] dark:bg-[#1E222B]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const merged = { ...DEFAULT_PARAMS, ...(preset.parameters as Partial<EnhancementParams>), preset: 'custom' };
                          setParams(merged);
                          setActivePreset('custom');
                          if (sourceFile) void runEnhancement(merged);
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-medium text-[#14171F] dark:text-[#F1F3F7]">
                          {preset.name}
                        </p>
                        {preset.description && (
                          <p className="truncate text-[11px] text-[#666D7A] dark:text-[#9CA3AF]">
                            {preset.description}
                          </p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (preset.id) {
                            deleteCustomPreset(preset.id).then(() => void loadPresets()).catch(() => {});
                          }
                        }}
                        title="Delete preset"
                        className="text-[#8B92A0] hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      <SavePresetModal
        open={saveModalOpen}
        onClose={() => setSaveModalOpen(false)}
        module="enhancement"
        parameters={{ ...params }}
        onSaved={() => void loadPresets()}
      />
    </div>
  );
}
