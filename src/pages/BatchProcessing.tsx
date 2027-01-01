import React, { useRef, useState } from 'react';
import JSZip from 'jszip';
import { Archive, CheckCircle2, Download, Loader2, Trash2, Upload, XCircle } from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { estimateProcessingMs, useWorkspace } from '../context/WorkspaceContext';
import { useAuth } from '../context/AuthContext';
import { downloadArtifactBlob, extractApiError, isCanceledError, processBatchImages } from '../services/api';
import { recordProcessingHistory } from '../services/firestoreService';
import { PLAN_LIMITS } from '../config/plans';
import { downloadDataUrl, formatBytes, isSupportedImageFile } from '../utils/download';
import type { BatchProcessResponse, OutputFormat } from '../types/dies';

const OPERATIONS = [
  { id: 'enhancement', label: 'Balanced Enhancement', params: { brightness: 6, contrast: 14, gamma: 1.06, saturation: 8, sharpness: 20 } },
  { id: 'histogram', label: 'CLAHE Equalization', params: { method: 'clahe', clipLimit: 2.2, tileGridSize: 8 } },
  { id: 'denoising', label: 'Bilateral Denoising', params: { method: 'bilateral', kernelSize: 5, sigmaColor: 35, sigmaSpace: 5 } },
  { id: 'sharpening', label: 'Unsharp Masking', params: { method: 'unsharp-mask', strength: 1.2, sigma: 1.2, threshold: 2 } },
  { id: 'edge', label: 'Canny Edge Detection', params: { method: 'canny', lowThreshold: 40, highThreshold: 110, sigma: 1.2 } },
  { id: 'segmentation', label: 'Otsu Thresholding', params: { method: 'otsu' } },
  { id: 'color', label: 'BT.601 Grayscale', params: { mode: 'grayscale' } },
];

export function BatchProcessing() {
  const { user } = useAuth();
  const { notify, beginProcessing, endProcessing, plan } = useWorkspace();
  const maxFiles = PLAN_LIMITS[plan].batchMaxFiles;
  const inputRef = useRef<HTMLInputElement>(null);

  const [files, setFiles] = useState<File[]>([]);
  const [selectedOp, setSelectedOp] = useState(OPERATIONS[0].id);
  const [format, setFormat] = useState<OutputFormat>('png');
  const [quality, setQuality] = useState(90);
  const [running, setRunning] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [batchResult, setBatchResult] = useState<BatchProcessResponse | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const zipBlobRef = useRef<{ key: string; blob: Blob } | null>(null);

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    const valid = Array.from(incoming).filter(isSupportedImageFile);
    if (valid.length < incoming.length) {
      notify('info', 'Some files skipped', 'Only JPEG, PNG, and WebP images are supported.');
    }
    setFiles((prev) => {
      const next = [...prev, ...valid];
      if (next.length > maxFiles) {
        notify('info', plan === 'free' ? 'Free plan batch limit' : 'Batch limit reached',
          plan === 'free'
            ? `Free plan processes up to ${maxFiles} images per batch. Upgrade to Pro for up to ${PLAN_LIMITS.pro.batchMaxFiles} — see Pricing.`
            : `Batch is limited to ${maxFiles} images.`);
      }
      return next.slice(0, maxFiles);
    });
    setBatchResult(null);
    zipBlobRef.current = null;
  };

  const removeQueueItem = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
    setBatchResult((prev) => {
      if (!prev || !Array.isArray(prev.results)) return null;
      const nextResults = prev.results.filter((_, i) => i !== idx);
      const completed = nextResults.filter((r) => r?.status === 'completed').length;
      return {
        ...prev,
        total: nextResults.length,
        completed,
        failed: nextResults.length - completed,
        results: nextResults,
      };
    });
  };

  const getZipBlob = async (): Promise<Blob | null> => {
    if (batchResult?.zipArtifactId) {
      if (zipBlobRef.current?.key === batchResult.zipArtifactId) {
        return zipBlobRef.current.blob;
      }
      const blob = await downloadArtifactBlob(batchResult.zipArtifactId);
      zipBlobRef.current = { key: batchResult.zipArtifactId, blob };
      return blob;
    }
    if (batchResult?.zipDataUrl) {
      const base64 = batchResult.zipDataUrl.split(',')[1];
      const bin = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      return new Blob([bin], { type: 'application/zip' });
    }
    return null;
  };

  const downloadZipArchive = async () => {
    setDownloadingZip(true);
    try {
      const blob = await getZipBlob();
      if (!blob) {
        notify('error', 'Archive unavailable', 'Re-run the batch to regenerate the ZIP file.');
        return;
      }
      const url = URL.createObjectURL(blob);
      downloadDataUrl(url, `dies_batch_${selectedOp}.zip`);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      notify('error', 'ZIP download failed', extractApiError(err));
    } finally {
      setDownloadingZip(false);
    }
  };

  const downloadSingleOutput = async (outputFilename: string, fallbackDataUrl?: string) => {
    try {
      const zipBlob = await getZipBlob();
      if (zipBlob) {
        const zip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
        const entry = zip.file(outputFilename);
        if (entry) {
          const blob = await entry.async('blob');
          const url = URL.createObjectURL(blob);
          downloadDataUrl(url, outputFilename);
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          return;
        }
      }
    } catch {
      // Fallback below if archive parsing or fetch fails
    }
    if (fallbackDataUrl) {
      downloadDataUrl(fallbackDataUrl, outputFilename);
    }
  };

  const runBatch = async () => {
    if (files.length === 0) return;
    const op = OPERATIONS.find((o) => o.id === selectedOp)!;
    const signal = beginProcessing(`Batch processing (${files.length} images)`, estimateProcessingMs('batch', null, files.length));
    if (!signal) return;
    setRunning(true);
    setUploadPct(0);
    try {
      const res = await processBatchImages(files, op.id, op.params, format, quality, setUploadPct, signal);
      const safeResults = Array.isArray(res.results) ? res.results : [];
      setBatchResult({ ...res, results: safeResults });
      notify('success', 'Batch complete', `${res.completed ?? 0} succeeded, ${res.failed ?? 0} failed`);
      if (user?.emailVerified && (res.completed ?? 0) > 0) {
        await recordProcessingHistory({
          originalFilename: `batch_${res.completed}_images`,
          imageWidth: safeResults.find((r) => r?.width)?.width || 1,
          imageHeight: safeResults.find((r) => r?.height)?.height || 1,
          module: 'batch',
          operation: `batch.${op.id}`,
          operationLabel: `Batch: ${op.label}`,
          parametersSummary: `${res.completed}/${res.total} completed as ${format.toUpperCase()}`,
          outputFormat: format,
          processingMs: safeResults.reduce((acc, r) => acc + (r?.processingMs || 0), 0),
          status: 'completed',
        }).catch((e) => console.error('History logging failed', e));
      }
    } catch (err) {
      if (isCanceledError(err)) {
        notify('info', 'Batch canceled');
      } else {
        notify('error', 'Batch processing failed', extractApiError(err), {
          label: 'Retry',
          onClick: () => void runBatch(),
        });
      }
    } finally {
      endProcessing();
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <ModuleHeader
        title="Batch Image Processing"
        description="Upload up to 12 images (max 12 MB each). Images are processed on the server, and completed outputs download as a ZIP archive."
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-4 min-w-0">
          {/* Upload Dropzone */}
          <div
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              addFiles(e.dataTransfer.files);
            }}
            className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#C9CFD9] bg-white/80 px-6 py-8 text-center hover:border-[#4F5CEB] dark:border-[#343B4B] dark:bg-[#171A21]"
          >
            <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[#4F5CEB] text-white">
              <Upload className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Add images to batch queue ({files.length}/12)
            </p>
            <p className="mt-1 text-xs text-[#666D7A] dark:text-[#9CA3AF]">
              JPEG, PNG, or WebP · max 12 MB per image
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/jpeg,image/jpg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {files.length > 0 && (
            <div className="rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                  Queue ({files.length} files)
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setFiles([]);
                    setBatchResult(null);
                  }}
                  className="text-xs font-medium text-[#5C6370] hover:text-red-600"
                >
                  Clear queue
                </button>
              </div>
              <ul className="divide-y divide-[#F0F2F5] dark:divide-[#222732]">
                {files.map((f, idx) => {
                  const res = Array.isArray(batchResult?.results) ? batchResult.results[idx] : undefined;
                  return (
                    <li key={`${f.name}-${idx}`} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {res?.previewDataUrl ? (
                          <img
                            src={res.previewDataUrl}
                            alt={f.name}
                            className="h-9 w-9 shrink-0 rounded-lg border border-[#DCE0E8] object-cover dark:border-[#2E3442]"
                          />
                        ) : res?.status === 'completed' ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        ) : res?.status === 'failed' ? (
                          <XCircle className="h-4 w-4 shrink-0 text-red-600" />
                        ) : (
                          <div className="h-2 w-2 shrink-0 rounded-full bg-[#C9CFD9]" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[#14171F] dark:text-[#F1F3F7]">
                            {f.name}
                          </p>
                          <p className="text-[11px] text-[#666D7A] tabular-nums dark:text-[#9CA3AF]">
                            {formatBytes(f.size)}
                            {res?.status === 'completed' && ` · ${res.width}×${res.height} · ${res.processingMs} ms`}
                            {res?.status === 'failed' && ` · ${res.error}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {res?.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => void downloadSingleOutput(res.outputFilename, res.previewDataUrl)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#DCE0E8] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F6F8] dark:border-[#2E3442]"
                          >
                            <Download className="h-3 w-3" />
                            Download
                          </button>
                        )}
                        {!running && (
                          <button
                            type="button"
                            onClick={() => removeQueueItem(idx)}
                            title="Remove file from queue"
                            className="rounded p-1 text-[#8B92A0] hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        <aside className="flex flex-col gap-4 self-start rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Batch Operation
            </label>
            <div className="space-y-1.5">
              {OPERATIONS.map((op) => (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => setSelectedOp(op.id)}
                  className={`w-full rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                    selectedOp === op.id
                      ? 'border-[#4F5CEB] bg-[#F0F2FD] text-[#4F5CEB] dark:bg-[#4F5CEB]/15'
                      : 'border-[#E2E5EB] bg-[#F8F9FB] text-[#4F5665] dark:border-[#2C3240] dark:bg-[#1E222B] dark:text-[#C4CAD4]'
                  }`}
                >
                  {op.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
            <label className="block text-xs font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Output Format
            </label>
            <div className="flex gap-1 rounded-lg bg-[#F1F3F6] p-1 dark:bg-[#222732]">
              {(['png', 'jpeg', 'webp'] as OutputFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`flex-1 rounded-md py-1 text-xs font-medium uppercase ${
                    format === fmt
                      ? 'bg-white text-[#14171F] shadow-sm dark:bg-[#323846] dark:text-white'
                      : 'text-[#5C6370]'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
            {(format === 'jpeg' || format === 'webp') && (
              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                <span className="text-[#5C6370]">Quality</span>
                <input
                  type="range"
                  min={50}
                  max={100}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="dies-slider w-28"
                />
                <span className="font-mono tabular-nums">{quality}%</span>
              </div>
            )}
          </div>

          {running && (
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECEEF2] dark:bg-[#262B36]">
                <div
                  className="h-full rounded-full bg-[#4F5CEB] transition-all"
                  style={{ width: `${Math.max(10, uploadPct)}%` }}
                />
              </div>
              <p className="text-[11px] text-[#5C6370]">Processing batch on server...</p>
            </div>
          )}

          <button
            type="button"
            disabled={files.length === 0 || running}
            onClick={() => void runBatch()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#404CD6] disabled:opacity-50"
          >
            {running && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Process {files.length} Image{files.length === 1 ? '' : 's'}
          </button>

          {(batchResult?.zipArtifactId || batchResult?.zipDataUrl) && (
            <button
              type="button"
              disabled={downloadingZip}
              onClick={() => void downloadZipArchive()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#4F5CEB] bg-[#F0F2FD] px-4 py-2.5 text-xs font-semibold text-[#4F5CEB] hover:bg-[#E4E8FB] disabled:opacity-50 dark:bg-[#4F5CEB]/15"
            >
              {downloadingZip ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
              Download ZIP ({batchResult.completed} files)
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
