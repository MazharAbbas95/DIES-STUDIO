import { useState } from 'react';
import { Download, FileImage, Loader2 } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { downloadArtifactBlob, extractApiError } from '../../services/api';
import { buildOutputFilename, downloadDataUrl, formatBytes } from '../../utils/download';
import type { OutputFormat } from '../../types/dies';

interface ExportBarProps {
  operationTag: string;
  onSavePreset?: () => void;
}

export function ExportBar({ operationTag, onSavePreset }: ExportBarProps) {
  const {
    sourceFile,
    originalUrl,
    processedResult,
    outputFormat,
    setOutputFormat,
    jpegQuality,
    setJpegQuality,
    isProcessing,
    notify,
  } = useWorkspace();

  const [downloading, setDownloading] = useState(false);

  const handleDownloadProcessed = async () => {
    if (!processedResult?.imageDataUrl || !processedResult?.outputInfo) return;
    const name = buildOutputFilename(
      sourceFile?.name,
      operationTag,
      (processedResult.outputInfo.format || outputFormat) as OutputFormat
    );

    if (processedResult.artifactId) {
      setDownloading(true);
      try {
        const blob = await downloadArtifactBlob(processedResult.artifactId);
        const url = URL.createObjectURL(blob);
        downloadDataUrl(url, name);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        notify('success', 'Download started', name);
        return;
      } catch (err) {
        notify('error', 'Download expired', `${extractApiError(err)} Using preview image instead.`);
      } finally {
        setDownloading(false);
      }
    }

    downloadDataUrl(processedResult.imageDataUrl, name);
    notify('success', 'Download started', name);
  };

  const handleDownloadOriginal = () => {
    if (!originalUrl || !sourceFile) return;
    downloadDataUrl(originalUrl, sourceFile.name);
  };

  const outputInfo = processedResult?.outputInfo;
  const metrics = processedResult?.metrics;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E5EB] bg-white px-4 py-3 dark:border-[#262B36] dark:bg-[#171A21]">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-[#F1F3F6] p-1 dark:bg-[#222732]">
          {(['png', 'jpeg', 'webp'] as OutputFormat[]).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setOutputFormat(fmt)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium uppercase transition-colors ${
                outputFormat === fmt
                  ? 'bg-white text-[#14171F] shadow-sm dark:bg-[#323846] dark:text-white'
                  : 'text-[#5C6370] hover:text-[#14171F] dark:text-[#9CA3AF] dark:hover:text-white'
              }`}
            >
              {fmt}
            </button>
          ))}
        </div>

        {(outputFormat === 'jpeg' || outputFormat === 'webp') && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#5C6370] dark:text-[#9CA3AF]">Quality</span>
            <input
              type="range"
              min={50}
              max={100}
              value={jpegQuality}
              onChange={(e) => setJpegQuality(Number(e.target.value))}
              className="dies-slider w-24"
            />
            <span className="font-mono text-xs text-[#14171F] tabular-nums dark:text-[#F1F3F7]">
              {jpegQuality}%
            </span>
          </div>
        )}

        {processedResult && outputInfo && (
          <span className="text-xs text-[#5C6370] tabular-nums dark:text-[#9CA3AF]">
            {outputInfo.width}×{outputInfo.height} ·{' '}
            {formatBytes(outputInfo.sizeBytes)} · {processedResult.processingMs ?? 0} ms
            {metrics?.sameDimensions && !metrics.isIdentical && (
              <>
                {' '}
                · PSNR {metrics.psnr ?? '∞'} dB · SSIM {metrics.ssim}
              </>
            )}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {onSavePreset && (
          <button
            type="button"
            onClick={onSavePreset}
            className="rounded-lg border border-[#DCE0E8] bg-white px-3 py-1.5 text-xs font-medium text-[#2A303C] transition-colors hover:bg-[#F5F6F8] dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#D5DAE2] dark:hover:bg-[#2A303D]"
          >
            Save Preset
          </button>
        )}
        {originalUrl && (
          <button
            type="button"
            onClick={handleDownloadOriginal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0E8] bg-white px-3 py-1.5 text-xs font-medium text-[#2A303C] transition-colors hover:bg-[#F5F6F8] dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#D5DAE2] dark:hover:bg-[#2A303D]"
          >
            <FileImage className="h-3.5 w-3.5" />
            Original
          </button>
        )}
        <button
          type="button"
          disabled={!processedResult || isProcessing || downloading}
          onClick={() => void handleDownloadProcessed()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F5CEB] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#404CD6] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing || downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          Download {outputFormat.toUpperCase()}
        </button>
      </div>
    </div>
  );
}
