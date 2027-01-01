import React, { useEffect, useState } from 'react';
import { Calculator, Loader2, Upload, X } from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { ImageUploadZone } from '../components/upload/ImageUploadZone';
import { HistogramChart } from '../components/charts/HistogramChart';
import { estimateProcessingMs, useWorkspace } from '../context/WorkspaceContext';
import { analyzeImagePair, extractApiError, isCanceledError } from '../services/api';
import { formatBytes, isSupportedImageFile } from '../utils/download';
import type { HistogramData, ImageInfo, QualityMetrics } from '../types/dies';

export function ImageAnalysis() {
  const { sourceFile, originalInfo, originalHistogram, processedResult, notify, beginProcessing, endProcessing } = useWorkspace();
  const [targetFile, setTargetFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [pairResult, setPairResult] = useState<{
    referenceInfo: ImageInfo;
    targetInfo: ImageInfo;
    referenceHistogram: HistogramData;
    targetHistogram: HistogramData;
    metrics: QualityMetrics;
  } | null>(null);

  useEffect(() => {
    setPairResult(null);
  }, [sourceFile]);

  const runComparison = async () => {
    if (!sourceFile || !targetFile) {
      notify('info', 'Select two images', 'Upload a reference image and a target comparison image.');
      return;
    }
    const signal = beginProcessing('Analyzing image pair', estimateProcessingMs('standard', originalInfo));
    if (!signal) return;
    setAnalyzing(true);
    try {
      const res = await analyzeImagePair(sourceFile, targetFile, signal);
      setPairResult(res);
      notify('success', 'Metrics calculated', 'MSE, PSNR, and SSIM computed from raw pixel buffers.');
    } catch (err) {
      if (isCanceledError(err)) {
        notify('info', 'Analysis canceled');
      } else {
        notify('error', 'Analysis failed', extractApiError(err), {
          label: 'Retry',
          onClick: () => void runComparison(),
        });
      }
    } finally {
      endProcessing();
      setAnalyzing(false);
    }
  };

  const activeMetrics = pairResult?.metrics || processedResult?.metrics || null;

  return (
    <div className="space-y-5">
      <ModuleHeader
        title="Image Analysis & Quality Metrics"
        description="Inspect exact image dimensions, channel statistics, histograms, and full-reference MSE, PSNR, and SSIM metrics."
      />

      {!sourceFile ? (
        <ImageUploadZone className="min-h-[240px]" />
      ) : (
        <ImageUploadZone compact />
      )}

      {/* Image Information & Channel Stats */}
      {originalInfo && originalHistogram && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#DFE3EA] bg-white p-5 dark:border-[#262B36] dark:bg-[#171A21]">
            <h2 className="mb-3 text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Image Information
            </h2>
            <dl className="divide-y divide-[#F0F2F5] text-xs dark:divide-[#222732]">
              {[
                ['Width', `${originalInfo.width} px`],
                ['Height', `${originalInfo.height} px`],
                ['Resolution', `${((originalInfo.width * originalInfo.height) / 1e6).toFixed(2)} MP`],
                ['File Size', formatBytes(originalInfo.sizeBytes)],
                ['File Format', originalInfo.format.toUpperCase()],
                ['Channels', String(originalInfo.channels)],
                ['Color Mode', originalInfo.colorMode],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between py-2">
                  <dt className="text-[#666D7A] dark:text-[#9CA3AF]">{k}</dt>
                  <dd className="font-mono font-medium text-[#14171F] tabular-nums dark:text-[#F1F3F7]">
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="rounded-2xl border border-[#DFE3EA] bg-white p-5 dark:border-[#262B36] dark:bg-[#171A21]">
            <h2 className="mb-3 text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Pixel Intensity Statistics
            </h2>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#ECEEF2] text-[#666D7A] dark:border-[#262B36] dark:text-[#9CA3AF]">
                  <th className="py-2 font-medium">Channel</th>
                  <th className="py-2 text-right font-medium">Mean</th>
                  <th className="py-2 text-right font-medium">Std Dev (σ)</th>
                  <th className="py-2 text-right font-medium">Min</th>
                  <th className="py-2 text-right font-medium">Max</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5] font-mono tabular-nums dark:divide-[#222732]">
                {(
                  [
                    ['Luminance', originalHistogram.stats.gray],
                    ['Red (R)', originalHistogram.stats.red],
                    ['Green (G)', originalHistogram.stats.green],
                    ['Blue (B)', originalHistogram.stats.blue],
                  ] as const
                ).map(([label, st]) => (
                  <tr key={label}>
                    <td className="py-2.5 font-sans font-medium text-[#14171F] dark:text-[#F1F3F7]">
                      {label}
                    </td>
                    <td className="py-2.5 text-right text-[#2A303C] dark:text-[#D5DAE2]">{st.mean}</td>
                    <td className="py-2.5 text-right text-[#2A303C] dark:text-[#D5DAE2]">{st.stdDev}</td>
                    <td className="py-2.5 text-right text-[#5C6370] dark:text-[#9CA3AF]">{st.min}</td>
                    <td className="py-2.5 text-right text-[#5C6370] dark:text-[#9CA3AF]">{st.max}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full-Reference Quality Metrics Calculator */}
      <section className="rounded-2xl border border-[#DFE3EA] bg-white p-5 dark:border-[#262B36] dark:bg-[#171A21]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Full-Reference Quality Metrics (MSE · PSNR · SSIM)
            </h2>
            <p className="mt-0.5 text-xs text-[#5C6370] dark:text-[#9CA3AF]">
              Showing metrics from your latest studio operation or upload a second target image below to compare against the active reference.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE0E8] bg-[#F8F9FB] px-3 py-2 text-xs font-medium text-[#2A303C] hover:bg-[#ECEEF2] dark:border-[#2E3442] dark:bg-[#1E222B] dark:text-[#D5DAE2]">
              <Upload className="h-3.5 w-3.5" />
              {targetFile ? targetFile.name.slice(0, 22) : 'Select Target Image'}
              <input
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (!isSupportedImageFile(file)) {
                    notify('error', 'Unsupported format', 'Please select a JPEG, PNG, or WebP target image.');
                    return;
                  }
                  setTargetFile(file);
                  setPairResult(null);
                }}
              />
            </label>
            {targetFile && (
              <button
                type="button"
                onClick={() => {
                  setTargetFile(null);
                  setPairResult(null);
                }}
                title="Clear target image"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#DCE0E8] text-[#666D7A] hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-[#2E3442] dark:text-[#9CA3AF]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              disabled={!sourceFile || !targetFile || analyzing}
              onClick={() => void runComparison()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#4F5CEB] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#404CD6] disabled:opacity-50"
            >
              {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Calculator className="h-3.5 w-3.5" />}
              Compare Pair
            </button>
          </div>
        </div>

        {activeMetrics ? (
          activeMetrics.sameDimensions ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
                <p className="text-xs text-[#666D7A] dark:text-[#9CA3AF]">Mean Squared Error (MSE)</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-[#14171F] tabular-nums dark:text-[#F1F3F7]">
                  {activeMetrics.mse}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#666D7A] dark:text-[#9CA3AF]">
                  Average squared RGB intensity difference per pixel. 0 means identical.
                </p>
              </div>
              <div className="border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
                <p className="text-xs text-[#666D7A] dark:text-[#9CA3AF]">
                  Peak Signal-to-Noise Ratio (PSNR)
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-[#14171F] tabular-nums dark:text-[#F1F3F7]">
                  {activeMetrics.isIdentical ? '∞ dB' : `${activeMetrics.psnr} dB`}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#666D7A] dark:text-[#9CA3AF]">
                  Logarithmic signal fidelity: 10·log₁₀(255² / MSE). Higher indicates closer similarity.
                </p>
              </div>
              <div className="border-t border-[#ECEEF2] pt-3 dark:border-[#262B36]">
                <p className="text-xs text-[#666D7A] dark:text-[#9CA3AF]">
                  Structural Similarity Index (SSIM)
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-[#14171F] tabular-nums dark:text-[#F1F3F7]">
                  {activeMetrics.ssim}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#666D7A] dark:text-[#9CA3AF]">
                  Perceptual similarity across 8×8 luminance windows combining mean, variance, and covariance (max 1.0).
                </p>
              </div>
            </div>
          ) : (
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              Full-reference metrics require identical image dimensions. Resize the target image to match the reference before comparing.
            </p>
          )
        ) : (
          <p className="py-6 text-center text-xs text-[#666D7A] dark:text-[#9CA3AF]">
            Apply any processing operation or select a target comparison image to compute real MSE, PSNR, and SSIM values.
          </p>
        )}
      </section>

      {pairResult && (
        <section className="space-y-3">
          <div className="rounded-2xl border border-[#DFE3EA] bg-white p-4 dark:border-[#262B36] dark:bg-[#171A21]">
            <h2 className="mb-2 text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Pair Comparison Metadata
            </h2>
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-xl bg-[#F8F9FB] px-3.5 py-2.5 dark:bg-[#1E222B]">
                <p className="font-medium text-[#14171F] dark:text-[#F1F3F7]">Reference Image</p>
                <p className="mt-0.5 font-mono text-[#5C6370] tabular-nums dark:text-[#9CA3AF]">
                  {pairResult.referenceInfo.width}×{pairResult.referenceInfo.height} px ·{' '}
                  {pairResult.referenceInfo.format.toUpperCase()} · {formatBytes(pairResult.referenceInfo.sizeBytes)}
                </p>
              </div>
              <div className="rounded-xl bg-[#F8F9FB] px-3.5 py-2.5 dark:bg-[#1E222B]">
                <p className="font-medium text-[#14171F] dark:text-[#F1F3F7]">Target Image</p>
                <p className="mt-0.5 font-mono text-[#5C6370] tabular-nums dark:text-[#9CA3AF]">
                  {pairResult.targetInfo.width}×{pairResult.targetInfo.height} px ·{' '}
                  {pairResult.targetInfo.format.toUpperCase()} · {formatBytes(pairResult.targetInfo.sizeBytes)}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <HistogramChart
              title="Reference RGB Distribution"
              histogram={pairResult.referenceHistogram}
              mode="rgb"
            />
            <HistogramChart
              title="Target RGB Distribution"
              histogram={pairResult.targetHistogram}
              mode="rgb"
            />
          </div>
        </section>
      )}

      {!pairResult && originalHistogram && (
        <HistogramChart title="Active Image RGB Distribution" histogram={originalHistogram} mode="rgb" />
      )}
    </div>
  );
}
