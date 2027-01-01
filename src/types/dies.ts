export type OutputFormat = 'png' | 'jpeg' | 'webp';
export type CompressionFormat = 'jpeg' | 'png' | 'webp' | 'avif';
export type CompressionMethod = 'lossy' | 'lossless';
export type CompressionMode = 'quality' | 'target-size' | 'reduction';

export interface CompressionOptions {
  method: CompressionMethod;
  mode: CompressionMode;
  outputFormat: CompressionFormat;
  quality: number;
  targetBytes?: number;
  targetValue?: number;
  targetUnit?: 'KB' | 'MB';
  reductionPercent?: number;
  preserveDimensions: boolean;
  width?: number;
  height?: number;
  maintainAspectRatio: boolean;
  preserveMetadata: boolean;
}

export interface CompressionImageInfo {
  width: number;
  height: number;
  format: string;
  sizeBytes: number;
}

export interface CompressionItemResult {
  filename: string;
  outputFilename: string;
  status: 'completed' | 'failed';
  artifactId?: string;
  error?: string;
  originalInfo?: CompressionImageInfo;
  outputInfo?: CompressionImageInfo;
  targetBytes?: number;
  reductionPercent?: number;
  bytesSaved?: number;
  targetReached?: boolean;
  quality?: number | null;
  attempts?: number;
  processingMs?: number;
  originalPreviewDataUrl?: string;
  previewDataUrl?: string;
}

export interface CompressionBatchResponse {
  total: number;
  completed: number;
  failed: number;
  results: CompressionItemResult[];
  zipArtifactId: string | null;
}

export type DipModule =
  | 'enhancement'
  | 'histogram'
  | 'denoising'
  | 'sharpening'
  | 'edge'
  | 'segmentation'
  | 'color'
  | 'transform'
  | 'batch'
  | 'compression';

export interface ImageInfo {
  width: number;
  height: number;
  channels: number;
  format: string;
  sizeBytes: number;
  colorMode: string;
}

export interface ChannelStats {
  mean: number;
  stdDev: number;
  min: number;
  max: number;
}

export interface HistogramData {
  gray: number[];
  red: number[];
  green: number[];
  blue: number[];
  stats: {
    gray: ChannelStats;
    red: ChannelStats;
    green: ChannelStats;
    blue: ChannelStats;
  };
}

export interface QualityMetrics {
  mse: number;
  psnr: number | null;
  ssim: number;
  isIdentical: boolean;
  sameDimensions: boolean;
}

export interface ProcessResult {
  imageDataUrl: string;
  artifactId?: string;
  grayscaleDataUrl?: string;
  extraChannels?: { label: string; key: string; dataUrl: string }[];
  outputInfo: ImageInfo;
  originalInfo: ImageInfo;
  originalHistogram: HistogramData;
  processedHistogram: HistogramData;
  metrics: QualityMetrics;
  processingMs: number;
  metadata: Record<string, number | string | boolean>;
}

export interface SampleImage {
  id: string;
  filename: string;
  url: string;
  title: string;
  subtitle: string;
  recommended: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  defaultExportFormat: OutputFormat;
  defaultJpegQuality: number;
  theme: 'light' | 'dark';
  /** Billing plan; absent = free. Only set server/admin-side, never by client. */
  plan?: 'free' | 'pro';
  /** Set by Polar webhook (server-side only). */
  polarCustomerId?: string;
  polarSubscriptionId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProcessingHistoryRecord {
  id?: string;
  ownerId: string;
  originalFilename: string;
  imageWidth: number;
  imageHeight: number;
  module: DipModule;
  operation: string;
  operationLabel: string;
  parametersSummary: string;
  parameters?: Record<string, unknown>;
  outputFormat: OutputFormat;
  processingMs: number;
  mse?: number;
  psnr?: number;
  ssim?: number;
  status: 'completed' | 'failed';
  createdAt?: { seconds: number; nanoseconds: number } | unknown;
}

export interface CustomPreset {
  id?: string;
  ownerId: string;
  name: string;
  description: string;
  module: Exclude<DipModule, 'transform' | 'batch' | 'compression'>;
  parameters: Record<string, unknown>;
  createdAt?: { seconds: number; nanoseconds: number } | unknown;
  updatedAt?: { seconds: number; nanoseconds: number } | unknown;
}

export interface ToastNotice {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
  action?: { label: string; onClick: () => void };
}

export interface BatchItemResult {
  filename: string;
  outputFilename: string;
  status: 'completed' | 'failed';
  width?: number;
  height?: number;
  processingMs?: number;
  psnr?: number | null;
  ssim?: number;
  error?: string;
  previewDataUrl?: string;
}

export interface BatchProcessResponse {
  total: number;
  completed: number;
  failed: number;
  results: BatchItemResult[];
  zipArtifactId?: string | null;
  zipDataUrl?: string | null;
}
