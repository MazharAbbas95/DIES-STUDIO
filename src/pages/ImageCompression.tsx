import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { estimateProcessingMs, useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';
import { recordProcessingHistory } from '../services/firestoreService';
import { PLAN_LIMITS } from '../config/plans';
import {
  compressImages,
  isCanceledError,
  downloadArtifactBlob,
  extractApiError,
  fetchCompressionFormats,
} from '../services/api';
import { downloadDataUrl, formatBytes, isSupportedImageFile } from '../utils/download';
import type {
  CompressionBatchResponse,
  CompressionFormat,
  CompressionMethod,
  CompressionMode,
  CompressionOptions,
} from '../types/dies';

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_BATCH_BYTES = 100 * 1024 * 1024;
const MAX_FILES_PRO = 10;

interface QueueItem {
  id: string;
  file: File;
}

const DEFAULT_OPTIONS: CompressionOptions = {
  method: 'lossy',
  mode: 'quality',
  outputFormat: 'webp',
  quality: 82,
  targetBytes: 5 * 1024 * 1024,
  targetValue: 5,
  targetUnit: 'MB',
  reductionPercent: 70,
  preserveDimensions: true,
  maintainAspectRatio: true,
  preserveMetadata: false,
};

function targetSizeLabel(options: CompressionOptions): string {
  const bytes = options.mode === 'reduction'
    ? undefined
    : options.targetBytes;
  if (bytes === undefined) return `${options.reductionPercent}% smaller`;
  return `${formatBytes(bytes)} per image`;
}

function ResultMetric({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-[#F5F6F8] px-3 py-2.5 dark:bg-[#1E222B]">
      <p className="text-[11px] text-[#747C8A] dark:text-[#9CA3AF]">{label}</p>
      <p className={`mt-0.5 text-sm font-semibold tabular-nums ${accent ? 'text-[#4F5CEB]' : 'text-[#14171F] dark:text-[#F1F3F7]'}`}>
        {value}
      </p>
    </div>
  );
}

export function ImageCompression() {
  const { notify, beginProcessing, endProcessing, plan } = useWorkspace();
  const MAX_FILES = PLAN_LIMITS[plan].compressionMaxFiles;
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [options, setOptions] = useState<CompressionOptions>(DEFAULT_OPTIONS);
  const [formats, setFormats] = useState<CompressionFormat[]>(['jpeg', 'png', 'webp']);
  const [formatCheckFailed, setFormatCheckFailed] = useState(false);
  const [batchResult, setBatchResult] = useState<CompressionBatchResponse | null>(null);
  const [processing, setProcessing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    fetchCompressionFormats()
      .then((available) => setFormats(available))
      .catch(() => {
        setFormatCheckFailed(true);
      });
  }, []);

  const addFiles = (incoming: FileList | File[]) => {
    const accepted: File[] = [];
    for (const file of Array.from(incoming)) {
      if (!isSupportedImageFile(file)) {
        notify('info', 'Unsupported file skipped', `${file.name}: upload JPEG, PNG, or WebP images.`);
      } else if (file.size > MAX_FILE_BYTES) {
        notify('info', 'File is too large', `${file.name} exceeds the 50 MB per-image limit.`);
      } else {
        accepted.push(file);
      }
    }

    setQueue((current) => {
      const next = [...current];
      let totalBytes = next.reduce((sum, item) => sum + item.file.size, 0);
      for (const file of accepted) {
        if (next.length >= MAX_FILES) {
          notify('info', plan === 'free' ? 'Free plan compression limit' : 'Batch limit reached',
            plan === 'free'
              ? `Free plan compresses up to ${MAX_FILES} images at a time. Upgrade to Pro for up to ${MAX_FILES_PRO} — see Pricing.`
              : `Compress up to ${MAX_FILES} images at a time.`);
          break;
        }
        if (totalBytes + file.size > MAX_BATCH_BYTES) {
          notify('info', 'Batch is too large', 'The combined upload limit is 100 MB.');
          continue;
        }
        next.push({ id: crypto.randomUUID(), file });
        totalBytes += file.size;
      }
      return next;
    });
    setBatchResult(null);
  };

  const removeFile = (id: string) => {
    setQueue((current) => {
      return current.filter((item) => item.id !== id);
    });
    setBatchResult(null);
  };

  const clearQueue = () => {
    setQueue([]);
    setBatchResult(null);
    setUploadProgress(0);
  };

  const updateMethod = (method: CompressionMethod) => {
    setOptions((current) => ({
      ...current,
      method,
      outputFormat:
        method === 'lossless'
          ? current.outputFormat === 'png' || current.outputFormat === 'webp' ? current.outputFormat : 'webp'
          : current.outputFormat === 'png' ? 'webp' : current.outputFormat,
    }));
  };

  const updateMode = (mode: CompressionMode) => {
    setOptions((current) => ({ ...current, mode }));
  };

  const runCompression = async () => {
    if (queue.length === 0 || processing) return;
    const signal = beginProcessing(`Compressing ${queue.length} image${queue.length === 1 ? '' : 's'}`, estimateProcessingMs('batch', null, queue.length));
    if (!signal) return;
    setProcessing(true);
    setUploadProgress(0);
    setBatchResult(null);
    try {
      const result = await compressImages(
        queue.map((item) => item.file),
        options,
        setUploadProgress,
        signal
      );
      setBatchResult(result);
      if (user?.emailVerified) {
        for (const item of result.results.filter((r) => r.status === 'completed')) {
          await recordProcessingHistory({
            originalFilename: item.filename,
            imageWidth: item.outputInfo?.width || 1,
            imageHeight: item.outputInfo?.height || 1,
            module: 'compression',
            operation: `compression.${options.method}`,
            operationLabel: `Compression (${options.method}, ${options.outputFormat.toUpperCase()})`,
            parametersSummary: `${options.method} · ${options.outputFormat} · quality ${options.quality}`,
            parameters: { method: options.method, mode: options.mode, outputFormat: options.outputFormat, quality: options.quality },
            outputFormat: (['png', 'jpeg', 'webp'].includes(options.outputFormat) ? options.outputFormat : 'webp') as 'png' | 'jpeg' | 'webp',
            processingMs: item.processingMs || 0,
            status: 'completed',
          }).catch((e) => console.error('History logging failed', e));
        }
      }
      if (result.completed > 0) {
        notify('success', 'Compression complete', `${result.completed} image${result.completed === 1 ? '' : 's'} compressed${result.failed ? ` · ${result.failed} failed` : ''}.`);
      } else {
        notify('error', 'No images were compressed', 'Review the per-image errors and adjust your settings.');
      }
    } catch (err) {
      if (isCanceledError(err)) {
        notify('info', 'Compression canceled');
      } else {
        notify('error', 'Compression failed', extractApiError(err), {
          label: 'Retry',
          onClick: () => void runCompression(),
        });
      }
    } finally {
      endProcessing();
      setProcessing(false);
    }
  };

  const downloadArtifact = async (artifactId: string, filename: string, key: string) => {
    setDownloading(key);
    try {
      const blob = await downloadArtifactBlob(artifactId);
      const url = URL.createObjectURL(blob);
      downloadDataUrl(url, filename);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      notify('error', 'Download failed', extractApiError(err));
    } finally {
      setDownloading(null);
    }
  };

  const availableFormats = options.method === 'lossless'
    ? formats.filter((format) => format === 'png' || format === 'webp')
    : formats.filter((format) => format !== 'png');
  const completedResults = batchResult?.results.filter((result) => result.status === 'completed') || [];
  const totalOriginalBytes = batchResult
    ? completedResults.reduce((total, result) => total + (result.originalInfo?.sizeBytes || 0), 0)
    : queue.reduce((total, item) => total + item.file.size, 0);
  const totalCompressedBytes = completedResults.reduce(
    (total, result) => total + (result.outputInfo?.sizeBytes || 0),
    0
  );
  const totalSavedBytes = totalOriginalBytes - totalCompressedBytes;
  const totalReduction = totalOriginalBytes
    ? (totalSavedBytes / totalOriginalBytes) * 100
    : 0;
  const targetBytes = options.targetBytes || 5 * 1024 * 1024;

  return (
    <div className="space-y-4">
      <ModuleHeader
        title="Image Compression"
        description={
          formats.includes('avif')
            ? 'Reduce image file sizes with real JPEG, WebP, AVIF, and lossless PNG/WebP encoders. Compression accepts larger files (50 MB) than the editing modules (12 MB).'
            : 'Reduce image file sizes with real JPEG and WebP encoders, plus lossless PNG/WebP. Compression accepts larger files (50 MB) than the editing modules (12 MB).'
        }
        actions={
          <button
            type="button"
            onClick={() => {
              setOptions(DEFAULT_OPTIONS);
              setBatchResult(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0E8] bg-white px-3 py-2 text-xs font-medium text-[#4F5665] hover:bg-[#F5F6F8] dark:border-[#2E3442] dark:bg-[#171A21] dark:text-[#C4CAD4]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset settings
          </button>
        }
      />

      <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0 space-y-4">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              addFiles(event.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click();
            }}
            role="button"
            tabIndex={0}
            className={`flex min-h-44 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-7 text-center transition-colors ${
              dragActive
                ? 'border-[#4F5CEB] bg-[#4F5CEB]/10'
                : 'border-[#C9CFD9] bg-white/80 hover:border-[#4F5CEB]/70 dark:border-[#343B4B] dark:bg-[#171A21]'
            }`}
          >
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-[#4F5CEB] text-white">
              <Upload className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">Drop images here or browse</p>
            <p className="mt-1 text-xs text-[#666D7A] dark:text-[#9CA3AF]">
              JPEG, PNG, WebP · up to 50 MB each · {MAX_FILES} files and 100 MB total
            </p>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                inputRef.current?.click();
              }}
              className="mt-3 rounded-lg border border-[#DCE0E8] bg-[#F5F6F8] px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#ECEEF2] dark:border-[#2E3442] dark:bg-[#222732] dark:text-[#F1F3F7]"
            >
              Browse files
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/jpeg,image/jpg,image/png,image/webp"
              className="hidden"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
                event.target.value = '';
              }}
            />
          </div>

          {queue.length > 0 && (
            <div className="rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                    Image queue <span className="font-normal text-[#747C8A]">({queue.length}/{MAX_FILES})</span>
                  </h2>
                  <p className="mt-0.5 text-[11px] text-[#747C8A] dark:text-[#9CA3AF]">
                    {formatBytes(totalOriginalBytes)} selected · original files stay available for recompression
                  </p>
                </div>
                <button
                  type="button"
                  disabled={processing}
                  onClick={clearQueue}
                  className="text-xs font-medium text-[#697180] hover:text-red-600 disabled:opacity-50"
                >
                  Clear queue
                </button>
              </div>
              <ul className="divide-y divide-[#ECEEF2] dark:divide-[#262B36]">
                {queue.map((item, index) => {
                  const result = batchResult?.results[index];
                  return (
                    <li key={item.id} className="flex min-w-0 items-center gap-3 py-3">
                      {result?.originalPreviewDataUrl ? (
                        <img
                          src={result.originalPreviewDataUrl}
                          alt=""
                          className="h-11 w-11 shrink-0 rounded-lg border border-[#DCE0E8] object-cover dark:border-[#2E3442]"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#DCE0E8] bg-[#F5F6F8] text-[10px] font-semibold uppercase text-[#747C8A] dark:border-[#2E3442] dark:bg-[#1E222B]">
                          {item.file.name.split('.').pop()?.slice(0, 4) || 'IMG'}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">{item.file.name}</p>
                        <p className="mt-0.5 text-[11px] text-[#747C8A] tabular-nums dark:text-[#9CA3AF]">
                          {formatBytes(item.file.size)}
                          {result?.originalInfo && ` · ${result.originalInfo.width} × ${result.originalInfo.height} px`}
                        </p>
                        {result?.status === 'failed' && (
                          <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{result.error}</p>
                        )}
                      </div>
                      {result?.status === 'completed' && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      )}
                      {result?.status === 'failed' && <XCircle className="h-4 w-4 shrink-0 text-red-500" />}
                      <button
                        type="button"
                        disabled={processing}
                        onClick={() => removeFile(item.id)}
                        title={`Remove ${item.file.name}`}
                        className="rounded-lg p-1.5 text-[#8B92A0] hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {processing && (
            <div className="rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-[#14171F] dark:text-[#F1F3F7]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#4F5CEB]" />
                  {uploadProgress < 100 ? 'Uploading images…' : 'Optimizing images on the server…'}
                </span>
                <span className="font-mono tabular-nums text-[#747C8A]">{uploadProgress}%</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#ECEEF2] dark:bg-[#262B36]">
                <div
                  className={`h-full rounded-full bg-[#4F5CEB] transition-all ${uploadProgress === 100 ? 'animate-pulse' : ''}`}
                  style={{ width: `${Math.max(4, uploadProgress)}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-[#747C8A] dark:text-[#9CA3AF]">
                {options.method === 'lossless'
                  ? 'Lossless encoding runs once; some requested file sizes are not technically achievable.'
                  : 'Target-size mode iteratively encodes and measures output before returning a valid file.'}
              </p>
            </div>
          )}

          {batchResult && batchResult.completed > 0 && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <ResultMetric label="Original total" value={formatBytes(totalOriginalBytes)} />
                <ResultMetric label="Compressed total" value={formatBytes(totalCompressedBytes)} />
                <ResultMetric
                  label={totalSavedBytes >= 0 ? 'Space saved' : 'Size increase'}
                  value={formatBytes(Math.abs(totalSavedBytes))}
                  accent
                />
                <ResultMetric label="Actual reduction" value={`${totalReduction.toFixed(1)}%`} accent />
              </div>

              {batchResult.results.map((result, index) => {
                const item = queue[index];
                if (!item || result.status !== 'completed' || !result.outputInfo || !result.originalInfo) return null;
                const outputBytes = result.outputInfo.sizeBytes;
                return (
                  <article
                    key={`${result.outputFilename}-${index}`}
                    className="overflow-hidden rounded-2xl border border-[#DFE3EA] bg-white dark:border-[#262B36] dark:bg-[#171A21]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEEF2] px-4 py-3 dark:border-[#262B36]">
                      <div className="min-w-0">
                        <h2 className="truncate text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">{result.filename}</h2>
                        <p className="mt-0.5 text-[11px] text-[#747C8A] dark:text-[#9CA3AF]">
                          {result.originalInfo.width} × {result.originalInfo.height} px → {result.outputInfo.width} × {result.outputInfo.height} px
                          {result.processingMs !== undefined && ` · ${result.processingMs} ms`}
                        </p>
                      </div>
                      {result.artifactId && (
                        <button
                          type="button"
                          disabled={downloading === result.artifactId}
                          onClick={() => void downloadArtifact(result.artifactId!, result.outputFilename, result.artifactId!)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#4F5CEB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
                        >
                          {downloading === result.artifactId
                            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            : <Download className="h-3.5 w-3.5" />}
                          Download
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-2">
                      <div className="overflow-hidden rounded-xl border border-[#ECEEF2] bg-[#F5F6F8] dark:border-[#262B36] dark:bg-[#1E222B]">
                        <p className="px-3 py-2 text-[11px] font-medium text-[#606877] dark:text-[#B1B8C5]">Original · {formatBytes(result.originalInfo.sizeBytes)}</p>
                        <div className="flex h-52 items-center justify-center p-2">
                          {result.originalPreviewDataUrl ? (
                            <img src={result.originalPreviewDataUrl} alt={`Original ${result.filename}`} className="max-h-full max-w-full object-contain" />
                          ) : (
                            <span className="text-xs text-[#747C8A]">Preview unavailable</span>
                          )}
                        </div>
                      </div>
                      <div className="overflow-hidden rounded-xl border border-[#ECEEF2] bg-[#F5F6F8] dark:border-[#262B36] dark:bg-[#1E222B]">
                        <p className="px-3 py-2 text-[11px] font-medium text-[#606877] dark:text-[#B1B8C5]">Compressed · {formatBytes(outputBytes)}</p>
                        <div className="flex h-52 items-center justify-center p-2">
                          {result.previewDataUrl ? (
                            <img src={result.previewDataUrl} alt={`Compressed ${result.filename}`} className="max-h-full max-w-full object-contain" />
                          ) : (
                            <span className="text-xs text-[#747C8A]">Preview unavailable</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 px-3 pb-3 sm:grid-cols-4">
                      <ResultMetric label="Original size" value={formatBytes(result.originalInfo.sizeBytes)} />
                      <ResultMetric label="Final size" value={formatBytes(outputBytes)} />
                      <ResultMetric
                        label={result.bytesSaved !== undefined && result.bytesSaved >= 0 ? 'Space saved' : 'Size increase'}
                        value={formatBytes(Math.abs(result.bytesSaved || 0))}
                      />
                      <ResultMetric label="Actual reduction" value={`${result.reductionPercent?.toFixed(1) ?? '0.0'}%`} accent />
                    </div>
                    {result.targetReached === false && result.targetBytes !== undefined && (
                      <p className="mx-3 mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                        The selected encoder could not reach the requested {targetSizeLabel(options)}. The closest valid result is {formatBytes(outputBytes)}.
                      </p>
                    )}
                  </article>
                );
              })}

              {batchResult.zipArtifactId && (
                <button
                  type="button"
                  disabled={downloading === 'zip'}
                  onClick={() => void downloadArtifact(batchResult.zipArtifactId!, 'dies_compressed_images.zip', 'zip')}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#4F5CEB] bg-[#F0F2FD] px-4 py-3 text-sm font-semibold text-[#4F5CEB] hover:bg-[#E4E8FB] disabled:opacity-50 dark:bg-[#4F5CEB]/15 dark:hover:bg-[#4F5CEB]/25"
                >
                  {downloading === 'zip' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
                  Download ZIP · {batchResult.completed} compressed image{batchResult.completed === 1 ? '' : 's'}
                </button>
              )}
            </>
          )}
        </section>

        <aside className="self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          <div className="mb-4 flex items-center gap-2 border-b border-[#ECEEF2] pb-3 dark:border-[#262B36]">
            <SlidersHorizontal className="h-4 w-4 text-[#4F5CEB]" />
            <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">Compression settings</h2>
          </div>

          <div className="space-y-4">
            {formatCheckFailed && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                AVIF availability could not be checked. JPEG and WebP remain available.
              </p>
            )}
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[#4F5665] dark:text-[#C4CAD4]">Compression method</span>
              <select
                value={options.method}
                onChange={(event) => updateMethod(event.target.value as CompressionMethod)}
                className="w-full rounded-lg border border-[#DCE0E8] bg-white px-3 py-2 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
              >
                <option value="lossy">Lossy · smaller files</option>
                <option value="lossless">Lossless · preserve pixel quality</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[#4F5665] dark:text-[#C4CAD4]">Compression mode</span>
              <select
                value={options.mode}
                onChange={(event) => updateMode(event.target.value as CompressionMode)}
                className="w-full rounded-lg border border-[#DCE0E8] bg-white px-3 py-2 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
              >
                <option value="quality">Quality percentage</option>
                <option value="target-size">Target file size per image</option>
                <option value="reduction">Percentage size reduction</option>
              </select>
            </label>

            {options.mode === 'quality' && options.method === 'lossy' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <label htmlFor="compression-quality" className="font-medium text-[#4F5665] dark:text-[#C4CAD4]">Quality</label>
                  <span className="font-mono font-semibold tabular-nums text-[#4F5CEB]">{options.quality}%</span>
                </div>
                <input
                  id="compression-quality"
                  type="range"
                  min={0}
                  max={100}
                  value={options.quality}
                  onChange={(event) => setOptions((current) => ({ ...current, quality: Number(event.target.value) }))}
                  className="dies-slider"
                />
                <div className="mt-1 flex justify-between text-[10px] text-[#8B92A0]"><span>Smaller file</span><span>Higher fidelity</span></div>
              </div>
            )}

            {options.mode === 'target-size' && (
              <div>
                <label htmlFor="compression-target" className="mb-1.5 block text-xs font-medium text-[#4F5665] dark:text-[#C4CAD4]">Target size for each image</label>
                <div className="flex gap-2">
                  <input
                    id="compression-target"
                    type="number"
                    min="1"
                    max={options.targetUnit === 'MB' ? '50' : '51200'}
                    step={options.targetUnit === 'MB' ? '0.1' : '1'}
                    value={options.targetValue ?? 5}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      const multiplier = options.targetUnit === 'MB' ? 1024 * 1024 : 1024;
                      setOptions((current) => ({ ...current, targetValue: value, targetBytes: Math.round(value * multiplier) }));
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-[#DCE0E8] bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-[#4F5CEB] dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
                  />
                  <select
                    aria-label="Target size unit"
                    value={options.targetUnit || 'MB'}
                    onChange={(event) => {
                      const unit = event.target.value as 'KB' | 'MB';
                      const value = Number(options.targetValue ?? 5);
                      setOptions((current) => ({
                        ...current,
                        targetUnit: unit,
                        targetBytes: Math.round(value * (unit === 'MB' ? 1024 * 1024 : 1024)),
                      }));
                    }}
                    className="rounded-lg border border-[#DCE0E8] bg-white px-3 py-2 text-sm dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
                  >
                    <option>KB</option><option>MB</option>
                  </select>
                </div>
                <p className="mt-1 text-[11px] text-[#747C8A] dark:text-[#9CA3AF]">The encoder searches for the closest valid result at or below this size when possible.</p>
              </div>
            )}

            {options.mode === 'reduction' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <label htmlFor="compression-reduction" className="font-medium text-[#4F5665] dark:text-[#C4CAD4]">Requested size reduction</label>
                  <span className="font-mono font-semibold tabular-nums text-[#4F5CEB]">{options.reductionPercent}%</span>
                </div>
                <input
                  id="compression-reduction"
                  type="range"
                  min={1}
                  max={99}
                  value={options.reductionPercent}
                  onChange={(event) => setOptions((current) => ({ ...current, reductionPercent: Number(event.target.value) }))}
                  className="dies-slider"
                />
              </div>
            )}

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[#4F5665] dark:text-[#C4CAD4]">Output format</span>
              <select
                value={options.outputFormat}
                onChange={(event) => setOptions((current) => ({ ...current, outputFormat: event.target.value as CompressionFormat }))}
                className="w-full rounded-lg border border-[#DCE0E8] bg-white px-3 py-2 text-sm text-[#14171F] outline-none focus:border-[#4F5CEB] dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#F1F3F7]"
              >
                {availableFormats.map((format) => (
                  <option key={format} value={format}>{format.toUpperCase()}{format === 'avif' ? ' · where supported' : ''}</option>
                ))}
              </select>
            </label>

            <div className="space-y-2 border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
              <label className="flex items-start gap-2.5 text-xs text-[#4F5665] dark:text-[#C4CAD4]">
                <input
                  type="checkbox"
                  checked={options.preserveDimensions}
                  onChange={(event) => setOptions((current) => ({ ...current, preserveDimensions: event.target.checked }))}
                  className="mt-0.5 accent-[#4F5CEB]"
                />
                <span><span className="font-medium text-[#14171F] dark:text-[#F1F3F7]">Preserve original dimensions</span><br />Keep the source image width and height.</span>
              </label>
              {!options.preserveDimensions && (
                <div className="space-y-2 rounded-xl bg-[#F5F6F8] p-3 dark:bg-[#1E222B]">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-[#697180] dark:text-[#AEB5C2]">
                      Width (px)
                      <input
                        type="number"
                        min="1"
                        max="20000"
                        value={options.width ?? ''}
                        onChange={(event) => setOptions((current) => ({ ...current, width: event.target.value ? Number(event.target.value) : undefined }))}
                        className="mt-1 w-full rounded-lg border border-[#DCE0E8] bg-white px-2.5 py-1.5 text-xs dark:border-[#2E3442] dark:bg-[#171A21] dark:text-[#F1F3F7]"
                      />
                    </label>
                    <label className="text-[11px] text-[#697180] dark:text-[#AEB5C2]">
                      Height (px)
                      <input
                        type="number"
                        min="1"
                        max="20000"
                        value={options.height ?? ''}
                        onChange={(event) => setOptions((current) => ({ ...current, height: event.target.value ? Number(event.target.value) : undefined }))}
                        className="mt-1 w-full rounded-lg border border-[#DCE0E8] bg-white px-2.5 py-1.5 text-xs dark:border-[#2E3442] dark:bg-[#171A21] dark:text-[#F1F3F7]"
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-[#697180] dark:text-[#AEB5C2]">
                    <input
                      type="checkbox"
                      checked={options.maintainAspectRatio}
                      onChange={(event) => setOptions((current) => ({ ...current, maintainAspectRatio: event.target.checked }))}
                      className="accent-[#4F5CEB]"
                    />
                    Maintain aspect ratio
                  </label>
                </div>
              )}
              <label className="flex items-center gap-2.5 text-xs text-[#4F5665] dark:text-[#C4CAD4]">
                <input
                  type="checkbox"
                  checked={options.preserveMetadata}
                  onChange={(event) => setOptions((current) => ({ ...current, preserveMetadata: event.target.checked }))}
                  className="accent-[#4F5CEB]"
                />
                Preserve image metadata (off removes unnecessary metadata)
              </label>
            </div>

            <p className="rounded-xl border border-[#ECEEF2] bg-[#F8F9FB] px-3 py-2.5 text-[11px] leading-relaxed text-[#697180] dark:border-[#262B36] dark:bg-[#1E222B] dark:text-[#AEB5C2]">
              {options.method === 'lossless'
                ? 'Lossless PNG/WebP optimization does not change pixel values; a requested size may not be achievable.'
                : options.mode === 'quality'
                  ? `Quality-based ${options.outputFormat.toUpperCase()} encoding at ${options.quality}%.`
                  : `Iterative ${options.outputFormat.toUpperCase()} encoding will approach ${options.mode === 'target-size' ? formatBytes(targetBytes) : `${options.reductionPercent}% reduction`} per image.`}
            </p>

            <button
              type="button"
              disabled={queue.length === 0 || processing}
              onClick={() => void runCompression()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#404CD6] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <SlidersHorizontal className="h-4 w-4" />}
              {batchResult ? 'Recompress originals' : 'Compress images'}
            </button>
            <p className="text-center text-[10px] text-[#8B92A0]">Original uploads are retained in this page so settings can be changed and reapplied.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
