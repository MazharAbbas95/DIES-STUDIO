import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { extractApiError, fetchPolarPlan, fetchSamples, inspectImage } from '../services/api';
import { isSupportedImageFile } from '../utils/download';
import { clearWorkspaceImage, loadWorkspaceImage, saveWorkspaceImage } from '../utils/imageStore';
import { useAuth } from './AuthContext';
import { PLAN_LIMITS, planOf, type PlanId } from '../config/plans';
import { countTodayOperations } from '../services/firestoreService';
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
  isRestoringImage: boolean;
  isProcessing: boolean;
  setIsProcessing: (v: boolean) => void;
  processingState: { label: string; startedAt: number; estimateMs: number } | null;
  beginProcessing: (label: string, estimateMs?: number) => AbortSignal | null;
  endProcessing: () => void;
  cancelProcessing: () => void;
  setProcessedResult: (res: ProcessResult | null) => void;
  loadFile: (file: File, opts?: { restored?: boolean }) => Promise<void>;
  loadSample: (sample: SampleImage) => Promise<void>;
  clearImage: () => void;
  outputFormat: OutputFormat;
  setOutputFormat: (fmt: OutputFormat) => void;
  jpegQuality: number;
  setJpegQuality: (q: number) => void;
  toasts: ToastNotice[];
  notify: (type: ToastNotice['type'], title: string, message?: string, action?: ToastNotice['action']) => void;
  dismissToast: (id: string) => void;
  recentNotifications: ToastNotice[];
  clearNotifications: () => void;
  plan: PlanId;
  todayOps: number | null;
  dailyLimit: number | null;
  reapplyRequest: { module: string; parameters: Record<string, unknown> } | null;
  setReapplyRequest: (req: { module: string; parameters: Record<string, unknown> } | null) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const MAX_CLIENT_BYTES = 12 * 1024 * 1024;

/** Rough server-time estimate for the processing banner (honest ballpark).
 *  'heavy' (NLM) calibrated to live Render measurements 2027-01-01:
 *  18.8–19.2s for a 1200×896 (1.08 MP) image at full resolution,
 *  i.e. ~18s per megapixel on the production server CPU. */
export function estimateProcessingMs(kind: 'standard' | 'heavy' | 'batch', info?: ImageInfo | null, count = 1): number {
  const megapixels = info ? Math.max(0.2, (info.width * info.height) / 1_000_000) : 1;
  const perMp = kind === 'heavy' ? 18000 : kind === 'batch' ? 4000 : 3000;
  return Math.round(Math.max(2000, perMp * megapixels * count));
}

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
  const [isRestoringImage, setIsRestoringImage] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingState, setProcessingState] = useState<{
    label: string;
    startedAt: number;
    estimateMs: number;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Effective plan: Polar (via GET /api/plan) wins when it gives a
  // definitive answer; otherwise the Firestore profile plan is used.
  const [polarPlan, setPolarPlan] = useState<PlanId | null>(null);
  useEffect(() => {
    if (!user?.uid || !user.emailVerified) { setPolarPlan(null); return; }
    const uid = user.uid;
    const cacheKey = `dies-polar-plan:${uid}`;
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null') as
        | { plan?: string; ts?: number }
        | null;
      if (cached && (cached.plan === 'pro' || cached.plan === 'free')
          && typeof cached.ts === 'number' && Date.now() - cached.ts < 5 * 60_000) {
        setPolarPlan(cached.plan);
        return;
      }
    } catch { /* sessionStorage unavailable; fetch below */ }
    let cancelled = false;
    fetchPolarPlan().then((resolved) => {
      if (cancelled) return;
      setPolarPlan(resolved);
      if (resolved) {
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify({ plan: resolved, ts: Date.now() }));
        } catch { /* ignore */ }
      }
    });
    return () => { cancelled = true; };
  }, [user?.uid, user?.emailVerified]);
  const plan = polarPlan ?? planOf(profile);
  const dailyLimit = PLAN_LIMITS[plan].dailyOperations;
  const [todayOps, setTodayOps] = useState<number | null>(null);
  const todayOpsRef = useRef<number | null>(null);
  useEffect(() => { todayOpsRef.current = todayOps; }, [todayOps]);
  useEffect(() => {
    if (!user?.emailVerified) { setTodayOps(null); return; }
    countTodayOperations().then(setTodayOps).catch(() => setTodayOps(null));
  }, [user?.uid, user?.emailVerified]);
  const restoredRef = useRef(false);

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
    (type: ToastNotice['type'], title: string, message?: string, action?: ToastNotice['action']) => {
      const item: ToastNotice = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type,
        title,
        message,
        action,
      };
      setToasts((prev) => [...prev.slice(-3), item]);
      setRecentNotifications((prev) => [item, ...prev].slice(0, 12));
      setTimeout(
        () => {
          setToasts((prev) => prev.filter((t) => t.id !== item.id));
        },
        action ? 10000 : 4200
      );
    },
    []
  );

  const clearNotifications = useCallback(() => {
    setRecentNotifications([]);
  }, []);

  const beginProcessing = useCallback((label: string, estimateMs = 4000): AbortSignal | null => {
    if (abortRef.current) return null; // already running — block duplicate submits
    // Free-plan daily limit (client-side enforcement; see PR notes).
    if (dailyLimit !== null && todayOpsRef.current !== null && todayOpsRef.current >= dailyLimit) {
      notify('info', 'Daily free limit reached',
        `You have used ${todayOpsRef.current}/${dailyLimit} free operations today. Upgrade to Pro for unlimited operations — see Pricing.`);
      return null;
    }
    if (todayOpsRef.current !== null) setTodayOps(todayOpsRef.current + 1);
    const controller = new AbortController();
    abortRef.current = controller;
    setIsProcessing(true);
    setProcessingState({ label, startedAt: Date.now(), estimateMs });
    return controller.signal;
  }, [dailyLimit, notify]);

  const endProcessing = useCallback(() => {
    abortRef.current = null;
    setIsProcessing(false);
    setProcessingState(null);
  }, []);

  const cancelProcessing = useCallback(() => {
    abortRef.current?.abort();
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
    clearWorkspaceImage().catch(() => {});
  }, []);

  const loadFile = useCallback(
    async (file: File, opts?: { restored?: boolean }) => {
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
      // Persist immediately, before server inspection: a reload during a
      // slow/cold-start inspect must not lose the image.
      saveWorkspaceImage(file).catch(() => {});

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
        if (opts?.restored) {
          // Keep the restored image visible and stored; the server may
          // just be waking up. Processing will retry the server anyway.
          notify('error', 'Image restored, server unreachable', extractApiError(err));
        } else {
          clearImage();
          notify('error', 'Inspection failed', extractApiError(err));
        }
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

  // Restore the workspace image after a reload / direct module navigation.
  // Runs once on mount without waiting for auth (the image is local), and
  // never overwrites an image the user loaded in the meantime.
  const sourceFileRef = useRef<File | null>(null);
  useEffect(() => {
    sourceFileRef.current = sourceFile;
  }, [sourceFile]);

  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    loadWorkspaceImage()
      .then((file) => {
        if (file && !sourceFileRef.current) return loadFile(file, { restored: true });
      })
      .catch(() => {})
      .finally(() => setIsRestoringImage(false));
  }, [loadFile]);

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
        isRestoringImage,
        isProcessing,
        setIsProcessing,
        processingState,
        beginProcessing,
        endProcessing,
        cancelProcessing,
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
        plan,
        todayOps,
        dailyLimit,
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
