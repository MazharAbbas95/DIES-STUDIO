import React, { useEffect, useState } from 'react';
import { Download, Loader2, Play } from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { BeforeAfterViewer } from '../components/comparison/BeforeAfterViewer';
import { ImageUploadZone } from '../components/upload/ImageUploadZone';
import { SliderControl } from '../components/controls/SliderControl';
import { ExportBar } from '../components/controls/ExportBar';
import { estimateProcessingMs, useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';
import { extractApiError, isCanceledError, processImageEndpoint } from '../services/api';
import { recordProcessingHistory } from '../services/firestoreService';
import { downloadDataUrl, summarizeParams } from '../utils/download';

const MODES = [
  { id: 'hsv-adjust', label: 'HSV & RGB Adjust' },
  { id: 'grayscale', label: 'Grayscale (BT.601)' },
  { id: 'red', label: 'Red Channel' },
  { id: 'green', label: 'Green Channel' },
  { id: 'blue', label: 'Blue Channel' },
  { id: 'hue', label: 'Hue Map' },
  { id: 'saturation', label: 'Saturation Map' },
  { id: 'value', label: 'Value / Brightness' },
];

export function ColorProcessing() {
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

  const [mode, setMode] = useState('hsv-adjust');
  const [appliedMode, setAppliedMode] = useState<string | null>(null);
  const selectMode = (id: string) => {
    setMode(id);
    if (id !== appliedMode) {
      setProcessedResult(null);
      setAppliedMode(null);
    }
  };
  const [redGain, setRedGain] = useState(1.0);
  const [greenGain, setGreenGain] = useState(1.0);
  const [blueGain, setBlueGain] = useState(1.0);
  const [hueShift, setHueShift] = useState(0);
  const [saturation, setSaturation] = useState(1.0);
  const [valueScale, setValueScale] = useState(1.0);

  useEffect(() => {
    if (reapplyRequest && reapplyRequest.module === 'color') {
      const p = reapplyRequest.parameters;
      if (typeof p.mode === 'string' && MODES.some((m) => m.id === p.mode)) setMode(p.mode);
      if (typeof p.redGain === 'number') setRedGain(p.redGain);
      if (typeof p.greenGain === 'number') setGreenGain(p.greenGain);
      if (typeof p.blueGain === 'number') setBlueGain(p.blueGain);
      if (typeof p.hueShift === 'number') setHueShift(p.hueShift);
      if (typeof p.saturation === 'number') setSaturation(p.saturation);
      if (typeof p.valueScale === 'number') setValueScale(p.valueScale);
      setReapplyRequest(null);
    }
  }, [reapplyRequest, setReapplyRequest]);

  const apply = async () => {
    if (!sourceFile) {
      notify('info', 'Upload an image', 'Select an image or sample first.');
      return;
    }
    const signal = beginProcessing('Color processing', estimateProcessingMs('standard', originalInfo));
    if (!signal) return;
    const params = {
      mode,
      redGain,
      greenGain,
      blueGain,
      hueShift,
      saturation,
      valueScale,
      includeChannels: true,
    };
    try {
      const res = await processImageEndpoint(
        '/color/apply',
        sourceFile,
        params,
        outputFormat,
        jpegQuality,
        signal,
        sourceId
      );
      setProcessedResult(res);
      setAppliedMode(mode);
      notify('success', 'Color processing complete', `Completed in ${res.processingMs} ms`);
      if (user?.emailVerified) {
        await recordProcessingHistory({
          originalFilename: sourceFile.name,
          imageWidth: res.outputInfo.width,
          imageHeight: res.outputInfo.height,
          module: 'color',
          operation: `color.${mode}`,
          operationLabel: MODES.find((m) => m.id === mode)?.label || 'Color Processing',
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
        notify('error', 'Color processing failed', extractApiError(err), {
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
        title="Color Processing"
        description="Separate RGB and HSV channels, convert to BT.601 grayscale, or adjust channel gains and hue balance."
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-3 min-w-0">
          {sourceFile && originalUrl ? (
            <>
              <ImageUploadZone compact />
              <BeforeAfterViewer
                originalUrl={originalUrl}
                processedUrl={processedResult?.imageDataUrl || null}
                beforeLabel="Original RGB"
                afterLabel={appliedMode ? MODES.find((m) => m.id === appliedMode)?.label || 'Processed' : 'Not applied yet'}
                className="min-h-[420px]"
              />
              <ExportBar operationTag={`color_${mode}`} />

              {processedResult?.extraChannels && processedResult.extraChannels.length > 0 && (
                <section>
                  <h2 className="mb-2.5 text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                    Independent Channel Decomposition
                  </h2>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                    {processedResult.extraChannels.map((ch) => (
                      <div
                        key={ch.key}
                        className="overflow-hidden rounded-2xl border border-[#DFE3EA] bg-white p-2.5 dark:border-[#262B36] dark:bg-[#171A21]"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium text-[#2A303C] dark:text-[#D5DAE2]">
                            {ch.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => downloadDataUrl(ch.dataUrl, `channel_${ch.key}.png`)}
                            title={`Download ${ch.label}`}
                            className="rounded p-1 text-[#666D7A] hover:bg-[#F1F3F6] hover:text-[#4F5CEB] dark:hover:bg-[#222732]"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <img
                          src={ch.dataUrl}
                          alt={ch.label}
                          referrerPolicy="no-referrer"
                          className="aspect-[4/3] w-full rounded-xl bg-[#ECEEF2] object-contain dark:bg-[#11141B]"
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : (
            <ImageUploadZone className="min-h-[360px]" />
          )}
        </div>

        <aside className="flex flex-col gap-4 self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Color Mode
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => selectMode(m.id)}
                  className={`rounded-xl border px-2 py-2 text-xs font-medium transition-colors ${
                    mode === m.id
                      ? 'border-[#4F5CEB] bg-[#F0F2FD] text-[#4F5CEB] dark:bg-[#4F5CEB]/15'
                      : 'border-[#E2E5EB] bg-[#F8F9FB] text-[#4F5665] hover:bg-white dark:border-[#2C3240] dark:bg-[#1E222B] dark:text-[#C4CAD4]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {mode === 'hsv-adjust' && (
            <div className="space-y-4 border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
              <SliderControl label="Red Gain" value={redGain} min={0} max={2} step={0.05} defaultValue={1} onChange={setRedGain} />
              <SliderControl label="Green Gain" value={greenGain} min={0} max={2} step={0.05} defaultValue={1} onChange={setGreenGain} />
              <SliderControl label="Blue Gain" value={blueGain} min={0} max={2} step={0.05} defaultValue={1} onChange={setBlueGain} />
              <SliderControl label="Hue Shift" value={hueShift} min={-180} max={180} unit="°" defaultValue={0} onChange={setHueShift} />
              <SliderControl label="Saturation Scale" value={saturation} min={0} max={2.5} step={0.05} defaultValue={1} onChange={setSaturation} />
              <SliderControl label="Value Scale" value={valueScale} min={0.2} max={2} step={0.05} defaultValue={1} onChange={setValueScale} />
            </div>
          )}

          <button
            type="button"
            disabled={!sourceFile || isProcessing}
            onClick={() => void apply()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
          >
            {isProcessing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Apply &amp; Extract Channels
          </button>
        </aside>
      </div>
    </div>
  );
}
