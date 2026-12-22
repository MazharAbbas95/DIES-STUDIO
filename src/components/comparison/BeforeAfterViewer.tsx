import React, { useEffect, useRef, useState } from 'react';
import { Columns2, Maximize2, Minimize2, MoveHorizontal, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

interface BeforeAfterViewerProps {
  originalUrl: string;
  processedUrl: string | null;
  beforeLabel?: string;
  afterLabel?: string;
  sameDimensions?: boolean;
  overlayBottom?: React.ReactNode;
  className?: string;
}

export function BeforeAfterViewer({
  originalUrl,
  processedUrl,
  beforeLabel = 'Original',
  afterLabel = 'Enhanced',
  sameDimensions = true,
  overlayBottom,
  className = '',
}: BeforeAfterViewerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [sliderPos, setSliderPos] = useState(50);
  const [mode, setMode] = useState<'slider' | 'side-by-side'>('slider');
  const [zoom, setZoom] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (processedUrl && !sameDimensions) {
      setMode('side-by-side');
    } else if (!processedUrl) {
      setMode('slider');
    }
  }, [processedUrl, sameDimensions]);

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSliderPos(Math.max(0, Math.min(100, pct)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'slider' || !processedUrl) return;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || mode !== 'slider') return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  const handleReset = () => {
    setSliderPos(50);
    setZoom(1);
  };

  const toggleFullscreen = () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <div
      ref={wrapperRef}
      className={`relative flex flex-col overflow-hidden rounded-2xl border border-[#DCE0E8] bg-[#DCDFE6] dark:border-[#262B36] dark:bg-[#14171F] ${className}`}
    >
      {/* Top quiet label bar + view tools */}
      <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex items-center justify-between gap-2">
        <div className="pointer-events-auto rounded-lg bg-white/90 px-3 py-1.5 text-xs font-medium text-[#14171F] shadow-sm backdrop-blur-sm dark:bg-[#171A21]/90 dark:text-[#F1F3F7]">
          {beforeLabel}
        </div>

        <div className="pointer-events-auto flex items-center gap-1 rounded-lg bg-white/90 p-1 shadow-sm backdrop-blur-sm dark:bg-[#171A21]/90">
          {processedUrl && (
            <button
              type="button"
              onClick={() => setMode(mode === 'slider' ? 'side-by-side' : 'slider')}
              title={mode === 'slider' ? 'Switch to side-by-side' : 'Switch to comparison slider'}
              className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-[#475060] transition-colors hover:bg-[#ECEEF2] hover:text-[#14171F] dark:text-[#C4CAD4] dark:hover:bg-[#262B36] dark:hover:text-white"
            >
              {mode === 'slider' ? <Columns2 className="h-3.5 w-3.5" /> : <MoveHorizontal className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline whitespace-nowrap">
                {mode === 'slider' ? 'Side by side' : 'Slider'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            title="Zoom out"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#475060] transition-colors hover:bg-[#ECEEF2] dark:text-[#C4CAD4] dark:hover:bg-[#262B36]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[38px] text-center font-mono text-[11px] font-medium text-[#475060] tabular-nums dark:text-[#C4CAD4]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
            title="Zoom in"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#475060] transition-colors hover:bg-[#ECEEF2] dark:text-[#C4CAD4] dark:hover:bg-[#262B36]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Reset view"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#475060] transition-colors hover:bg-[#ECEEF2] dark:text-[#C4CAD4] dark:hover:bg-[#262B36]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle fullscreen"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#475060] transition-colors hover:bg-[#ECEEF2] dark:text-[#C4CAD4] dark:hover:bg-[#262B36]"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>

        <div className="pointer-events-auto rounded-lg bg-white/95 px-3 py-1.5 text-xs font-medium text-[#14171F] shadow-sm backdrop-blur-sm dark:bg-[#171A21]/95 dark:text-[#F1F3F7]">
          {processedUrl ? afterLabel : 'Awaiting processing'}
        </div>
      </div>

      {/* Main Preview Area */}
      {mode === 'side-by-side' && processedUrl ? (
        <div
          ref={containerRef}
          className="grid min-h-[380px] flex-1 grid-cols-1 gap-2 p-2 pt-14 md:min-h-[460px] md:grid-cols-2"
        >
          <div className="relative flex items-center justify-center overflow-hidden rounded-xl bg-[#E8EAEF] dark:bg-[#1B1F28]">
            <img
              src={originalUrl}
              alt="Original input"
              referrerPolicy="no-referrer"
              style={{ transform: `scale(${zoom})` }}
              className="max-h-[480px] w-full object-contain transition-transform duration-150"
            />
          </div>
          <div className="relative flex items-center justify-center overflow-hidden rounded-xl bg-[#E8EAEF] dark:bg-[#1B1F28]">
            <img
              src={processedUrl}
              alt="Processed output"
              referrerPolicy="no-referrer"
              style={{ transform: `scale(${zoom})` }}
              className="max-h-[480px] w-full object-contain transition-transform duration-150"
            />
          </div>
        </div>
      ) : (
        <div
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          role="slider"
          aria-label="Before and after image comparison slider"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(sliderPos)}
          tabIndex={processedUrl ? 0 : -1}
          onKeyDown={(e) => {
            if (!processedUrl) return;
            if (e.key === 'ArrowLeft') setSliderPos((p) => Math.max(0, p - 4));
            if (e.key === 'ArrowRight') setSliderPos((p) => Math.min(100, p + 4));
          }}
          className={`relative flex min-h-[400px] flex-1 select-none items-center justify-center overflow-hidden md:min-h-[500px] ${
            processedUrl ? 'cursor-ew-resize' : ''
          }`}
        >
          {/* Processed image base layer (shown on the right side) */}
          <img
            src={processedUrl || originalUrl}
            alt={processedUrl ? 'Processed output preview' : 'Original image preview'}
            referrerPolicy="no-referrer"
            draggable={false}
            style={{ transform: `scale(${zoom})` }}
            className="pointer-events-none h-full max-h-[560px] w-full object-contain transition-transform duration-100"
          />

          {/* Original image clipped on the left side */}
          {processedUrl && (
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
            >
              <img
                src={originalUrl}
                alt="Original input preview"
                referrerPolicy="no-referrer"
                draggable={false}
                style={{ transform: `scale(${zoom})` }}
                className="h-full max-h-[560px] w-full object-contain transition-transform duration-100"
              />
            </div>
          )}

          {/* Crisp vertical divider matching the reference screenshot */}
          {processedUrl && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-10 w-[2px] bg-white shadow-[0_0_12px_rgba(15,23,42,0.35)]"
              style={{ left: `${sliderPos}%`, transform: 'translateX(-50%)' }}
            >
              <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#DCE0E8] bg-white text-[#14171F] shadow-md">
                <MoveHorizontal className="h-4 w-4" />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Optional bottom overlay toolbar (preset bar / upload dock just like PixorAI reference) */}
      {overlayBottom && <div className="relative z-20 p-3 pt-0">{overlayBottom}</div>}
    </div>
  );
}
