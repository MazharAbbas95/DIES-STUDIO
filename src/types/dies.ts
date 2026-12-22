export type OutputFormat = 'png' | 'jpeg' | 'webp';

export type DipModule =
  | 'enhancement'
  | 'histogram'
  | 'denoising'
  | 'sharpening'
  | 'edge'
  | 'segmentation'
  | 'color'
  | 'transform'
  | 'batch';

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
  module: Exclude<DipModule, 'transform' | 'batch'>;
  parameters: Record<string, unknown>;
  createdAt?: { seconds: number; nanoseconds: number } | unknown;
  updatedAt?: { seconds: number; nanoseconds: number } | unknown;
}

export interface ToastNotice {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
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
