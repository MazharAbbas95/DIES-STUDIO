import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { extractApiError, fetchSamples, inspectImage } from '../services/api';
import { isSupportedImageFile } from '../utils/download';
import { useAuth } from './AuthContext';
import type {
  HistogramData,
  ImageInfo,
  OutputFormat,
  ProcessResult,
  SampleImage,
  ToastNotice,
} from '../types/dies';

interface WorkspaceContextValue {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setTheme: (next: 'light' | 'dark') => void;
  samples: SampleImage[];
  sourceFile: File | null;
  sourceId: string | null;
  originalUrl: string | null;
  originalInfo: ImageInfo | null;
  originalHistogram: HistogramData | null;
  processedResult: ProcessResult | null;
  uploadProgress: number;
  isInspecting: boolean;
  isProcessing: boolean;
  setIsProcessing: (v: boolean) => void;
  setProcessedResult: (res: ProcessResult | null) => void;
  loadFile: (file: File) => Promise<void>;
  loadSample: (sample: SampleImage) => Promise<void>;
  clearImage: () => void;
  outputFormat: OutputFormat;
  setOutputFormat: (fmt: OutputFormat) => void;
  jpegQuality: number;
  setJpegQuality: (q: number) => void;
  toasts: ToastNotice[];
  notify: (type: ToastNotice['type'], title: string, message?: string) => void;
  dismissToast: (id: string) => void;
  recentNotifications: ToastNotice[];
  clearNotifications: () => void;
  reapplyRequest: { module: string; parameters: Record<string, unknown> } | null;
  setReapplyRequest: (req: { module: string; parameters: Record<string, unknown> } | null) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const MAX_CLIENT_BYTES = 12 * 1024 * 1024;

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, savePreferences } = useAuth();
  const [theme, setThemeState] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('dies-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [samples, setSamples] = useState<SampleImage[]>([]);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [originalInfo, setOriginalInfo] = useState<ImageInfo | null>(null);
  const [originalHistogram, setOriginalHistogram] = useState<HistogramData | null>(null);
  const [processedResult, setProcessedResult] = useState<ProcessResult | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const [outputFormat, setOutputFormat] = useState<OutputFormat>('png');
  const [jpegQuality, setJpegQuality] = useState(92);

  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [recentNotifications, setRecentNotifications] = useState<ToastNotice[]>([]);
  const [reapplyRequest, setReapplyRequest] = useState<{
    module: string;
    parameters: Record<string, unknown>;
  } | null>(null);

  const prevUrlRef = useRef<string | null>(null);
  const inspectRequestIdRef = useRef(0);

  // Sync theme to documentElement
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('dies-theme', theme);
  }, [theme]);

  // Hydrate preferences from user profile
  useEffect(() => {
    if (profile) {
      setOutputFormat(profile.defaultExportFormat);
      setJpegQuality(profile.defaultJpegQuality);
      if (profile.theme === 'dark' || profile.theme === 'light') {
        setThemeState(profile.theme);
      }
    }
  }, [profile?.uid]);

  // Load bundled samples once
  useEffect(() => {
    fetchSamples()
      .then((list) => setSamples(list))
      .catch(() => setSamples([]));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (type: ToastNotice['type'], title: string, message?: string) => {
      const item: ToastNotice = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type,
        title,
        message,
      };
      setToasts((prev) => [...prev.slice(-3), item]);
      setRecentNotifications((prev) => [item, ...prev].slice(0, 12));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, 4200);
    },
    []
  );

  const clearNotifications = useCallback(() => {
    setRecentNotifications([]);
  }, []);

  const setTheme = useCallback(
    (next: 'light' | 'dark') => {
      setThemeState(next);
      if (user?.emailVerified) {
        savePreferences({ theme: next }).catch(() => {});
      }
    },
    [user?.emailVerified, savePreferences]
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  }, [theme, setTheme]);

  const clearImage = useCallback(() => {
    if (prevUrlRef.current) {
      URL.revokeObjectURL(prevUrlRef.current);
      prevUrlRef.current = null;
    }
    setSourceFile(null);
    setSourceId(null);
    setOriginalUrl(null);
    setOriginalInfo(null);
    setOriginalHistogram(null);
    setProcessedResult(null);
    setUploadProgress(0);
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      if (!isSupportedImageFile(file)) {
        notify('error', 'Unsupported format', 'Please select a JPEG, PNG, or WebP image.');
        return;
      }
      if (file.size > MAX_CLIENT_BYTES) {
        notify('error', 'File too large', 'Maximum supported upload size is 12 MB.');
        return;
      }

      const requestId = ++inspectRequestIdRef.current;

      if (prevUrlRef.current) {
        URL.revokeObjectURL(prevUrlRef.current);
      }
      const objUrl = URL.createObjectURL(file);
      prevUrlRef.current = objUrl;

      setSourceFile(file);
      setSourceId(null);
      setOriginalUrl(objUrl);
      setOriginalInfo(null);
      setOriginalHistogram(null);
      setProcessedResult(null);
      setIsInspecting(true);
      setUploadProgress(10);

      try {
        const res = await inspectImage(file, (pct) => {
          if (requestId === inspectRequestIdRef.current) {
            setUploadProgress(pct);
          }
        });
        if (requestId !== inspectRequestIdRef.current) return;
        setSourceId(res.sourceId || null);
        setOriginalInfo(res.info);
        setOriginalHistogram(res.histogram);
        setUploadProgress(100);
        notify('success', 'Image loaded', `${file.name} (${res.info.width}×${res.info.height})`);
      } catch (err) {
        if (requestId !== inspectRequestIdRef.current) return;
        clearImage();
        notify('error', 'Inspection failed', extractApiError(err));
      } finally {
        if (requestId === inspectRequestIdRef.current) {
          setIsInspecting(false);
        }
      }
    },
    [notify, clearImage]
  );

  const loadSample = useCallback(
    async (sample: SampleImage) => {
      try {
        const response = await fetch(sample.url);
        if (!response.ok) throw new Error('Unable to load sample image.');
        const blob = await response.blob();
        const file = new File([blob], sample.filename, { type: blob.type || 'image/jpeg' });
        await loadFile(file);
      } catch (err) {
        notify('error', 'Sample unavailable', extractApiError(err));
      }
    },
    [loadFile, notify]
  );

  useEffect(() => {
    return () => {
      if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
    };
  }, []);

  return (
    <WorkspaceContext.Provider
      value={{
        theme,
        toggleTheme,
        setTheme,
        samples,
        sourceFile,
        sourceId,
        originalUrl,
        originalInfo,
        originalHistogram,
        processedResult,
        uploadProgress,
        isInspecting,
        isProcessing,
        setIsProcessing,
        setProcessedResult,
        loadFile,
        loadSample,
        clearImage,
        outputFormat,
        setOutputFormat,
        jpegQuality,
        setJpegQuality,
        toasts,
        notify,
        dismissToast,
        recentNotifications,
        clearNotifications,
        reapplyRequest,
        setReapplyRequest,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
