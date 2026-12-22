import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, RotateCcw, Search, Trash2 } from 'lucide-react';
import { ModuleHeader } from '../components/common/ModuleHeader';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { deleteProcessingHistoryRecord, fetchProcessingHistory } from '../services/firestoreService';
import { formatTimestamp } from '../utils/download';
import type { ProcessingHistoryRecord } from '../types/dies';

export function History() {
  const { user } = useAuth();
  const { notify, setReapplyRequest } = useWorkspace();
  const navigate = useNavigate();

  const [records, setRecords] = useState<ProcessingHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');

  const load = useCallback(async () => {
    if (!user?.emailVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await fetchProcessingHistory(80);
      setRecords(list);
    } catch {
      notify('error', 'Failed to load history', 'Ensure your email is verified and try refreshing.');
    } finally {
      setLoading(false);
    }
  }, [user?.emailVerified, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (moduleFilter !== 'all' && r.module !== moduleFilter) return false;
      if (!q) return true;
      return (
        (r.originalFilename || '').toLowerCase().includes(q) ||
        (r.operationLabel || '').toLowerCase().includes(q) ||
        (r.parametersSummary || '').toLowerCase().includes(q)
      );
    });
  }, [records, search, moduleFilter]);

  const handleDelete = async (id: string) => {
    try {
      await deleteProcessingHistoryRecord(id);
      setRecords((prev) => prev.filter((r) => r.id !== id));
      notify('success', 'Record deleted');
    } catch {
      notify('error', 'Could not delete record');
    }
  };

  const handleReapply = (row: ProcessingHistoryRecord) => {
    const routeMap: Record<string, string> = {
      enhancement: '/studio',
      histogram: '/histogram',
      denoising: '/denoising',
      sharpening: '/sharpening',
      edge: '/edge-detection',
      segmentation: '/segmentation',
      color: '/color',
      transform: '/transformations',
      batch: '/batch',
    };
    if (row.parameters && typeof row.parameters === 'object' && row.module !== 'batch') {
      setReapplyRequest({ module: row.module, parameters: row.parameters });
    }
    navigate(routeMap[row.module] || '/studio');
  };

  return (
    <div className="space-y-4">
      <ModuleHeader
        title="Processing History"
        description="Per-user audit log of completed Digital Image Processing operations, applied parameters, and quality metrics stored in Firestore."
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE0E8] bg-white px-3 py-2 text-xs font-medium text-[#2A303C] hover:bg-[#F5F6F8] dark:border-[#2C3240] dark:bg-[#171A21] dark:text-[#D5DAE2]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7A8291]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by file or operation..."
            className="h-9 w-full rounded-xl border border-[#DFE3EA] bg-white pr-3 pl-9 text-xs outline-none focus:border-[#4F5CEB] dark:border-[#262B36] dark:bg-[#171A21]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#DCE0E8]/60 p-1 dark:bg-[#171A21]">
          {['all', 'enhancement', 'histogram', 'denoising', 'sharpening', 'edge', 'segmentation', 'color', 'transform', 'batch'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModuleFilter(m)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                moduleFilter === m
                  ? 'bg-white text-[#14171F] shadow-sm dark:bg-[#2C3240] dark:text-white'
                  : 'text-[#5C6370] dark:text-[#9CA3AF]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#DFE3EA] bg-white dark:border-[#262B36] dark:bg-[#171A21]">
        {loading ? (
          <p className="py-12 text-center text-xs text-[#666D7A]">Loading history...</p>
        ) : filtered.length === 0 ? (
          <p className="py-12 text-center text-xs text-[#666D7A] dark:text-[#9CA3AF]">
            {records.length === 0
              ? 'No history records found yet. Process an image in any module to record it here.'
              : 'No history records match your current search filter.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#ECEEF2] bg-[#F8F9FB] text-[#5C6370] dark:border-[#262B36] dark:bg-[#1D212B] dark:text-[#9CA3AF]">
                  <th className="px-4 py-3 font-medium">File</th>
                  <th className="px-4 py-3 font-medium">Operation</th>
                  <th className="px-4 py-3 font-medium">Parameters</th>
                  <th className="px-4 py-3 text-right font-medium">PSNR / SSIM</th>
                  <th className="px-4 py-3 text-right font-medium">Size</th>
                  <th className="px-4 py-3 text-right font-medium">Time</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5] dark:divide-[#222732]">
                {filtered.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F9FAFB] dark:hover:bg-[#1C2029]">
                    <td className="max-w-[160px] truncate px-4 py-3 font-medium text-[#14171F] dark:text-[#F1F3F7]">
                      {row.originalFilename}
                    </td>
                    <td className="px-4 py-3 text-[#2A303C] dark:text-[#D5DAE2]">
                      {row.operationLabel}
                      <span className="ml-1.5 text-[11px] text-[#7A8291]">{(row.outputFormat || 'png').toUpperCase()}</span>
                    </td>
                    <td className="max-w-[220px] truncate px-4 py-3 font-mono text-[11px] text-[#5C6370] dark:text-[#9CA3AF]">
                      {row.parametersSummary || '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#14171F] dark:text-[#F1F3F7]">
                      {row.psnr !== undefined ? `${row.psnr} dB` : '—'}
                      {row.ssim !== undefined && (
                        <span className="ml-1 text-[#666D7A]">/ {row.ssim}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#5C6370] dark:text-[#9CA3AF]">
                      {row.imageWidth}×{row.imageHeight}
                    </td>
                    <td className="px-4 py-3 text-right text-[#666D7A] tabular-nums dark:text-[#9CA3AF]">
                      {formatTimestamp(row.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleReapply(row)}
                          title="Open / Reapply settings"
                          className="rounded-lg p-1.5 text-[#5C6370] hover:bg-[#F0F2FD] hover:text-[#4F5CEB] dark:hover:bg-[#222732]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                        {row.id && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(row.id!)}
                            title="Delete history record"
                            className="rounded-lg p-1.5 text-[#8B92A0] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
