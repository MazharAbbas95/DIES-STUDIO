import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Trash2, Upload } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { formatBytes } from '../../utils/download';

interface ImageUploadZoneProps {
  compact?: boolean;
  className?: string;
}

export function ImageUploadZone({ compact = false, className = '' }: ImageUploadZoneProps) {
  const { sourceFile, originalInfo, uploadProgress, isInspecting, isRestoringImage, loadFile, clearImage } = useWorkspace();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  // Allow Ctrl+V / Cmd+V clipboard paste anywhere in the workspace
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            void loadFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadFile]);

  const handleFiles = (files: FileList | null) => {
    if (files && files[0]) {
      void loadFile(files[0]);
    }
  };

  if (compact && sourceFile && originalInfo) {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E5EB] bg-white px-4 py-2.5 dark:border-[#262B36] dark:bg-[#171A21] ${className}`}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[#14171F] dark:text-[#F1F3F7]">
            {sourceFile.name}
          </p>
          <p className="mt-0.5 text-xs text-[#5C6370] tabular-nums dark:text-[#9CA3AF]">
            {originalInfo.width} × {originalInfo.height} px · {originalInfo.format.toUpperCase()} ·{' '}
            {formatBytes(originalInfo.sizeBytes)} · {originalInfo.colorMode}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0E8] bg-[#F5F6F8] px-3 py-1.5 text-xs font-medium text-[#14171F] transition-colors hover:bg-[#ECEEF2] dark:border-[#2E3442] dark:bg-[#222732] dark:text-[#F1F3F7] dark:hover:bg-[#2C3240]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Replace
          </button>
          <button
            type="button"
            onClick={clearImage}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0E8] bg-white px-3 py-1.5 text-xs font-medium text-[#5C6370] transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-[#2E3442] dark:bg-[#171A21] dark:text-[#9CA3AF] dark:hover:bg-red-950/40 dark:hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        handleFiles(e.dataTransfer.files);
      }}
      onClick={() => inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
      }}
      className={`group flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-7 text-center transition-colors ${
        dragActive
          ? 'border-[#4F5CEB] bg-[#4F5CEB]/8 dark:bg-[#4F5CEB]/15'
          : 'border-[#C9CFD9] bg-[#D6D9E0]/65 hover:border-[#4F5CEB]/70 hover:bg-[#D6D9E0]/85 dark:border-[#343B4B] dark:bg-[#1D212B]/80 dark:hover:border-[#4F5CEB]'
      } ${className}`}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#6B7280] text-white transition-transform duration-150 group-hover:scale-105 dark:bg-[#4F5CEB]">
        <Upload className="h-5 w-5" />
      </div>
      <p className="text-sm font-semibold text-[#14171F] dark:text-[#F1F3F7]">
        {isInspecting
          ? 'Validating & reading pixels...'
          : isRestoringImage && !sourceFile
            ? 'Restoring your image…'
            : 'Upload an image'}
      </p>
      <p className="mt-1 text-xs text-[#4E5563] dark:text-[#9CA3AF]">
        Drag &amp; drop, click to browse, or press Ctrl+V · JPEG, PNG, WebP (max 12 MB)
      </p>

      {isInspecting && (
        <div className="mt-3 h-1.5 w-48 overflow-hidden rounded-full bg-white/70 dark:bg-[#2E3442]">
          <div
            className="h-full rounded-full bg-[#4F5CEB] transition-all duration-150"
            style={{ width: `${Math.max(12, uploadProgress)}%` }}
          />
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
