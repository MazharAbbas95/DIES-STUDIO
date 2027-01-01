import axios from 'axios';
import { auth } from './firebase';
import type {
  BatchProcessResponse,
  CompressionBatchResponse,
  CompressionFormat,
  CompressionOptions,
  HistogramData,
  ImageInfo,
  OutputFormat,
  ProcessResult,
  QualityMetrics,
  SampleImage,
} from '../types/dies';

const rawApiBase = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const apiBaseURL = rawApiBase
  ? rawApiBase.endsWith('/api/v1')
    ? rawApiBase
    : `${rawApiBase}/api/v1`
  : import.meta.env.PROD
    ? 'https://dies-studio.onrender.com/api/v1'
    : '/api/v1';

export const api = axios.create({
  baseURL: apiBaseURL,
  timeout: 60000,
});

api.interceptors.request.use(async (config) => {
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use((response) => {
  const contentType = String(response.headers?.['content-type'] || '').toLowerCase();
  if (
    typeof response.data === 'string' &&
    (!contentType.includes('application/json') || response.data.trimStart().startsWith('<'))
  ) {
    return Promise.reject(
      new Error('The server returned an unexpected non-JSON response. Please refresh the page and try again.')
    );
  }
  return response;
});

function buildFormData(
  file: File,
  params: Record<string, unknown>,
  outputFormat: OutputFormat = 'png',
  jpegQuality = 92
): FormData {
  const fd = new FormData();
  fd.append('image', file);
  fd.append('params', JSON.stringify(params));
  fd.append('outputFormat', outputFormat);
  fd.append('jpegQuality', String(jpegQuality));
  return fd;
}

export function isCanceledError(err: unknown): boolean {
  return (
    (axios.isAxiosError(err) && err.code === 'ERR_CANCELED') ||
    (err instanceof Error && err.name === 'CanceledError')
  );
}

export function extractApiError(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const serverMsg = (err.response?.data as { error?: string } | undefined)?.error;
    if (serverMsg) return serverMsg;
    if (err.code === 'ERR_CANCELED') return 'Request canceled.';
    if (err.code === 'ECONNABORTED') return 'The processing request timed out. Try a smaller image or fewer batch files.';
    if (err.code === 'ERR_NETWORK') return 'Network error while reaching the processing server. Please check your connection and retry.';
    const status = err.response?.status;
    if (status === 401) return 'Please sign in to process images.';
    if (status === 413) return 'The uploaded payload is too large for the server. Try smaller images or fewer files.';
    if (status === 502 || status === 503 || status === 504) {
      return 'The processing server is temporarily busy. Please try again in a moment.';
    }
    return err.message || 'Network error while communicating with processing server.';
  }
  return err instanceof Error ? err.message : 'Unexpected processing error.';
}

export async function fetchSamples(): Promise<SampleImage[]> {
  const res = await api.get<{ samples: SampleImage[] }>('/samples');
  return Array.isArray(res.data?.samples) ? res.data.samples : [];
}

export async function inspectImage(
  file: File,
  onUploadProgress?: (pct: number) => void
): Promise<{
  info: ImageInfo;
  sourceId?: string;
  previewWidth: number;
  previewHeight: number;
  previewDataUrl: string;
  histogram: HistogramData;
}> {
  const fd = new FormData();
  fd.append('image', file);
  const res = await api.post('/images/inspect', fd, {
    onUploadProgress: (e) => {
      if (e.total && onUploadProgress) {
        onUploadProgress(Math.round((e.loaded * 100) / e.total));
      }
    },
  });
  if (!res.data || typeof res.data !== 'object' || !res.data.info || !res.data.histogram) {
    throw new Error('The image inspection service returned an unexpected response. Please refresh and try again.');
  }
  return res.data;
}

function isTransientNetworkError(err: unknown): boolean {
  return axios.isAxiosError(err) && err.code === 'ERR_NETWORK' && !err.response;
}

function isSourceExpiredError(err: unknown): boolean {
  if (!axios.isAxiosError(err)) return false;
  const code = (err.response?.data as { code?: string } | undefined)?.code;
  return err.response?.status === 410 && code === 'SOURCE_EXPIRED';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function probeServerHealth(): Promise<boolean> {
  try {
    const res = await api.get('/health', { timeout: 5000 });
    return res.status === 200;
  } catch {
    return false;
  }
}

export async function processImageEndpoint(
  endpoint:
    | '/enhancement/apply'
    | '/histogram/apply'
    | '/denoising/apply'
    | '/sharpening/apply'
    | '/edge-detection/apply'
    | '/segmentation/apply'
    | '/color/apply'
    | '/transform/apply',
  file: File,
  params: Record<string, unknown>,
  outputFormat: OutputFormat,
  jpegQuality: number,
  signal?: AbortSignal,
  sourceId?: string | null
): Promise<ProcessResult> {
  const sendWithFormData = () => {
    const fd = buildFormData(file, params, outputFormat, jpegQuality);
    return api.post<ProcessResult>(endpoint, fd, { signal });
  };

  const sendRequest = async () => {
    if (sourceId) {
      try {
        return await api.post<ProcessResult>(
          endpoint,
          { sourceId, params, outputFormat, jpegQuality },
          { signal }
        );
      } catch (err) {
        if (isSourceExpiredError(err)) {
          return sendWithFormData();
        }
        throw err;
      }
    }
    return sendWithFormData();
  };

  let res;
  try {
    res = await sendRequest();
  } catch (err) {
    if (isTransientNetworkError(err) && !signal?.aborted) {
      await delay(400);
      try {
        res = await sendRequest();
      } catch (retryErr) {
        if (isTransientNetworkError(retryErr)) {
          const healthy = await probeServerHealth();
          if (healthy) {
            throw new Error(
              'The connection dropped while processing this image. Please try again with a smaller kernel or image size.'
            );
          }
        }
        throw retryErr;
      }
    } else {
      throw err;
    }
  }

  const data = res.data;
  if (
    !data ||
    typeof data !== 'object' ||
    typeof data.imageDataUrl !== 'string' ||
    !data.outputInfo ||
    typeof data.outputInfo.width !== 'number'
  ) {
    throw new Error('The image processing API returned an invalid response. Please refresh the page and try again.');
  }
  return data;
}

export async function analyzeImagePair(
  reference: File,
  target: File,
  signal?: AbortSignal
): Promise<{
  referenceInfo: ImageInfo;
  targetInfo: ImageInfo;
  referenceHistogram: HistogramData;
  targetHistogram: HistogramData;
  metrics: QualityMetrics;
}> {
  const fd = new FormData();
  fd.append('reference', reference);
  fd.append('target', target);
  const res = await api.post('/analysis/metrics', fd, { signal });
  const data = res.data;
  if (!data || typeof data !== 'object' || !data.metrics || !data.referenceInfo || !data.targetInfo) {
    throw new Error('The analysis service returned an invalid response. Please try again.');
  }
  return data;
}

export async function processBatchImages(
  files: File[],
  moduleName: string,
  params: Record<string, unknown>,
  outputFormat: OutputFormat,
  jpegQuality: number,
  onUploadProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<BatchProcessResponse> {
  const fd = new FormData();
  files.forEach((f) => fd.append('images', f));
  fd.append('module', moduleName);
  fd.append('params', JSON.stringify(params));
  fd.append('outputFormat', outputFormat);
  fd.append('jpegQuality', String(jpegQuality));
  const res = await api.post<BatchProcessResponse>('/batch/process', fd, {
    signal,
    timeout: 180000,
    onUploadProgress: (e) => {
      if (e.total && onUploadProgress) {
        onUploadProgress(Math.round((e.loaded * 100) / e.total));
      }
    },
  });
  const data = res.data;
  if (!data || typeof data !== 'object' || !Array.isArray(data.results)) {
    throw new Error('The batch processing service returned an invalid response. Please try again.');
  }
  return data;
}

export async function fetchCompressionFormats(): Promise<CompressionFormat[]> {
  const res = await api.get<{ formats: CompressionFormat[] }>('/compression/formats');
  if (!res.data || !Array.isArray(res.data.formats)) {
    throw new Error('The compression service returned an invalid format list.');
  }
  return res.data.formats;
}

export async function compressImages(
  files: File[],
  options: CompressionOptions,
  onUploadProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<CompressionBatchResponse> {
  const fd = new FormData();
  files.forEach((file) => fd.append('images', file));
  fd.append('method', options.method);
  fd.append('mode', options.mode);
  fd.append('outputFormat', options.outputFormat);
  fd.append('quality', String(options.quality));
  if (options.targetBytes !== undefined) fd.append('targetBytes', String(options.targetBytes));
  if (options.reductionPercent !== undefined) fd.append('reductionPercent', String(options.reductionPercent));
  fd.append('preserveDimensions', String(options.preserveDimensions));
  if (options.width !== undefined) fd.append('width', String(options.width));
  if (options.height !== undefined) fd.append('height', String(options.height));
  fd.append('maintainAspectRatio', String(options.maintainAspectRatio));
  fd.append('preserveMetadata', String(options.preserveMetadata));

  const res = await api.post<CompressionBatchResponse>('/compression/process', fd, {
    signal,
    timeout: 300000,
    onUploadProgress: (event) => {
      if (event.total && onUploadProgress) {
        onUploadProgress(Math.round((event.loaded * 100) / event.total));
      }
    },
  });
  if (!res.data || !Array.isArray(res.data.results)) {
    throw new Error('The compression service returned an invalid result.');
  }
  return res.data;
}

export async function downloadArtifactBlob(artifactId: string): Promise<Blob> {
  const res = await api.get<Blob>(`/artifacts/${encodeURIComponent(artifactId)}`, {
    responseType: 'blob',
    timeout: 60000,
  });
  return res.data;
}

/**
 * Resolve the plan live from Polar via GET /api/plan (the API base is
 * .../api/v1, the plan endpoint lives at .../api/plan). The axios
 * interceptor attaches the Firebase ID token. Returns null when the
 * server cannot decide (Polar token unconfigured / unreachable) so the
 * caller falls back to the Firestore profile plan.
 */
export async function fetchPolarPlan(): Promise<'pro' | 'free' | null> {
  try {
    const planUrl = `${apiBaseURL.replace(/\/api\/v1$/, '')}/api/plan`;
    const res = await api.get<{ plan?: unknown }>(planUrl, { timeout: 20000 });
    return res.data?.plan === 'pro' || res.data?.plan === 'free' ? res.data.plan : null;
  } catch {
    return null;
  }
}
