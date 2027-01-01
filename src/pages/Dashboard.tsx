import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Binary,
  Crop,
  Focus,
  Layers,
  Palette,
  ScanLine,
  SlidersHorizontal,
  Waves,
} from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { fetchProcessingHistory } from '../services/firestoreService';
import { formatTimestamp } from '../utils/download';
import type { ProcessingHistoryRecord } from '../types/dies';

const MODULES = [
  {
    to: '/studio',
    title: 'Enhancement Studio',
    desc: 'Brightness, contrast, exposure, gamma correction, saturation, sharpness, and conventional presets.',
    icon: SlidersHorizontal,
  },
  {
    to: '/histogram',
    title: 'Histogram Processing',
    desc: 'Grayscale & RGB intensity distributions, global equalization, AHE, CLAHE, and contrast stretching.',
    icon: BarChart3,
  },
  {
    to: '/denoising',
    title: 'Noise Reduction',
    desc: 'Gaussian, median, edge-preserving bilateral, and patch-based non-local means denoising.',
    icon: Waves,
  },
  {
    to: '/sharpening',
    title: 'Image Sharpening',
    desc: 'Laplacian kernels, unsharp masking, high-pass filtering, and gradient edge enhancement.',
    icon: Focus,
  },
  {
    to: '/edge-detection',
    title: 'Edge Detection',
    desc: 'Sobel, Prewitt, Roberts Cross, and full 5-stage Canny hysteresis edge mapping.',
    icon: ScanLine,
  },
  {
    to: '/segmentation',
    title: 'Image Segmentation',
    desc: 'Binary, inverse, adaptive mean, Otsu optimal thresholding, and morphological operations.',
    icon: Binary,
  },
  {
    to: '/color',
    title: 'Color Processing',
    desc: 'RGB & HSV channel decomposition, independent channel gains, and luminance conversion.',
    icon: Palette,
  },
  {
    to: '/transformations',
    title: 'Transformations',
    desc: 'Rotation, horizontal/vertical flip, cropping, and resizing with nearest, bilinear, or bicubic kernels.',
    icon: Crop,
  },
  {
    to: '/analysis',
    title: 'Image Analysis',
    desc: 'Image metadata, channel statistics, and full-reference MSE, PSNR, and SSIM comparison.',
    icon: Activity,
  },
  {
    to: '/batch',
    title: 'Batch Processing',
    desc: 'Process multiple images through one pipeline and export completed outputs as a ZIP archive.',
    icon: Layers,
  },
];

export function Dashboard() {
  const { user, profile } = useAuth();
  const { samples, loadSample, plan, todayOps, dailyLimit } = useWorkspace();
  const navigate = useNavigate();
  const [recentHistory, setRecentHistory] = useState<ProcessingHistoryRecord[]>([]);

  useEffect(() => {
    if (!user?.emailVerified) return;
    fetchProcessingHistory(6)
      .then(setRecentHistory)
      .catch(() => setRecentHistory([]));
  }, [user?.uid, user?.emailVerified]);

  const greetingName = profile?.displayName?.split(' ')[0] || user?.displayName?.split(' ')[0] || 'there';

  return (
    <div className="space-y-6">
      <ModuleHeader
        title={`Welcome back, ${greetingName}`}
        description="Select a Digital Image Processing module or load a calibrated test image to begin."
        actions={
          <Link
            to="/studio"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#4F5CEB] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#404CD6]"
          >
            Open Studio
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      />


      {/* Plan & usage */}
      <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#DFE3EA] bg-white p-5 dark:border-[#262B36] dark:bg-[#171A21]">
        <span className="rounded-full bg-[#F0F2FD] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#4F5CEB] dark:bg-[#4F5CEB]/15">
          {plan} plan
        </span>
        {dailyLimit === null ? (
          <p className="text-sm text-[#5C6370] dark:text-[#9CA3AF]">Unlimited operations today{todayOps !== null ? ` · ${todayOps} used` : ''}.</p>
        ) : (
          <div className="min-w-[220px] flex-1">
            <div className="flex justify-between text-xs text-[#5C6370] dark:text-[#9CA3AF]">
              <span>Operations today</span>
              <span className="font-mono tabular-nums">{todayOps ?? '—'} / {dailyLimit}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#ECEEF2] dark:bg-[#222732]">
              <div
                className="h-full rounded-full bg-[#4F5CEB] transition-all"
                style={{ width: `${Math.min(100, ((todayOps ?? 0) / dailyLimit) * 100)}%` }}
              />
            </div>
          </div>
        )}
        {plan === 'free' && (
          <Link to="/pricing" className="text-xs font-semibold text-[#4F5CEB] hover:underline">
            Upgrade to Pro →
          </Link>
        )}
      </section>

      {/* Sample Test Images Strip */}
      {samples.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Calibrated Test Images
            </h2>
            <span className="text-xs text-[#666D7A] dark:text-[#9CA3AF]">
              Click any sample to open in the Enhancement Studio
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {samples.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={async () => {
                  await loadSample(sample);
                  navigate('/studio');
                }}
                className="group overflow-hidden rounded-2xl border border-[#DFE3EA] bg-white text-left transition-all duration-150 hover:border-[#4F5CEB]/60 hover:shadow-sm dark:border-[#262B36] dark:bg-[#171A21]"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#E5E7EB] dark:bg-[#222732]">
                  <img
                    src={sample.url}
                    alt={sample.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-3.5">
                  <p className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
                    {sample.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[#5C6370] dark:text-[#9CA3AF]">
                    {sample.subtitle}
                  </p>
                  <p className="mt-2 text-[11px] font-medium text-[#4F5CEB]">{sample.recommended}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* DIP Modules Directory */}
      <section>
        <h2 className="mb-3 text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
          Processing Modules
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {MODULES.map(({ to, title, desc, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="group flex items-start gap-3 rounded-2xl border border-[#DFE3EA] bg-white p-4 transition-all duration-150 hover:border-[#4F5CEB]/60 hover:shadow-sm dark:border-[#262B36] dark:bg-[#171A21]"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F0F2FD] text-[#4F5CEB] dark:bg-[#4F5CEB]/15">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#14171F] group-hover:text-[#4F5CEB] dark:text-[#F1F3F7]">
                  {title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#5C6370] dark:text-[#9CA3AF]">
                  {desc}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Recent Processing History */}
      <section className="rounded-2xl border border-[#DFE3EA] bg-white p-5 dark:border-[#262B36] dark:bg-[#171A21]">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
            Recent Processing Activity
          </h2>
          <Link to="/history" className="text-xs font-medium text-[#4F5CEB] hover:underline">
            View all
          </Link>
        </div>

        {recentHistory.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#666D7A] dark:text-[#9CA3AF]">
            No processing runs recorded yet. Open the Enhancement Studio to process your first image.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#ECEEF2] text-[#666D7A] dark:border-[#262B36] dark:text-[#9CA3AF]">
                  <th className="py-2 pr-3 font-medium">File</th>
                  <th className="py-2 pr-3 font-medium">Operation</th>
                  <th className="py-2 pr-3 font-medium">Dimensions</th>
                  <th className="py-2 pr-3 text-right font-medium">PSNR</th>
                  <th className="py-2 pr-3 text-right font-medium">Time</th>
                  <th className="py-2 text-right font-medium">Recorded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5] dark:divide-[#222732]">
                {recentHistory.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F8F9FB] dark:hover:bg-[#1C2029]">
                    <td className="max-w-[180px] truncate py-2.5 pr-3 font-medium text-[#14171F] dark:text-[#F1F3F7]">
                      {row.originalFilename}
                    </td>
                    <td className="py-2.5 pr-3 text-[#4F5665] dark:text-[#C4CAD4]">
                      {row.operationLabel}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[#5C6370] tabular-nums dark:text-[#9CA3AF]">
                      {row.imageWidth}×{row.imageHeight}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[#14171F] tabular-nums dark:text-[#F1F3F7]">
                      {row.psnr !== undefined ? `${row.psnr} dB` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[#5C6370] tabular-nums dark:text-[#9CA3AF]">
                      {row.processingMs} ms
                    </td>
                    <td className="py-2.5 text-right text-[#666D7A] tabular-nums dark:text-[#9CA3AF]">
                      {formatTimestamp(row.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
