import sharp, { type KernelEnum } from 'sharp';

// Single-image request workload: let libvips use available cores per op and
// keep its operation cache small so a 512 MB instance does not thrash.
sharp.concurrency(0); // 0 = libvips default (number of cores)
sharp.cache({ memory: 64, files: 0, items: 64 });

export type OutputFormat = 'png' | 'jpeg' | 'webp';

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

export interface RawImage {
  data: Uint8Array;
  width: number;
  height: number;
  channels: 4;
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

const MAX_PROCESSING_DIM = 1600;
const ALLOWED_SIGNATURES: { format: string; match: (b: Buffer) => boolean }[] = [
  {
    format: 'jpeg',
    match: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    format: 'png',
    match: (b) =>
      b.length >= 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a,
  },
  {
    format: 'webp',
    match: (b) =>
      b.length >= 12 &&
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
];

export function validateImageBuffer(buffer: Buffer): string {
  if (!buffer || buffer.length < 12) {
    throw new Error('File is empty or corrupted.');
  }
  for (const sig of ALLOWED_SIGNATURES) {
    if (sig.match(buffer)) return sig.format;
  }
  throw new Error('Unsupported or invalid image signature. Allowed formats: JPEG, PNG, WebP.');
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export async function decodeImage(buffer: Buffer, capDim = MAX_PROCESSING_DIM): Promise<{
  raw: RawImage;
  originalInfo: ImageInfo;
}> {
  const verifiedFormat = validateImageBuffer(buffer);
  const meta = await sharp(buffer, { limitInputPixels: 50_000_000 }).metadata();
  if (!meta.width || !meta.height) {
    throw new Error('Unable to read image dimensions.');
  }

  const originalInfo: ImageInfo = {
    width: meta.width,
    height: meta.height,
    channels: meta.channels ?? 3,
    format: verifiedFormat,
    sizeBytes: buffer.length,
    colorMode: meta.space ? meta.space.toUpperCase() : meta.channels === 1 ? 'GRAYSCALE' : 'SRGB',
  };

  let pipeline = sharp(buffer, { limitInputPixels: 50_000_000 }).rotate();
  if (capDim > 0 && (meta.width > capDim || meta.height > capDim)) {
    pipeline = pipeline.resize(capDim, capDim, { fit: 'inside', withoutEnlargement: true });
  }

  const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  return {
    raw: {
      data: new Uint8Array(data),
      width: info.width,
      height: info.height,
      channels: 4,
    },
    originalInfo,
  };
}

export async function encodeRaw(
  raw: RawImage,
  format: OutputFormat = 'png',
  quality = 92
): Promise<{ buffer: Buffer; dataUrl: string; info: ImageInfo }> {
  const safeFormat: OutputFormat = ['png', 'jpeg', 'webp'].includes(format) ? format : 'png';
  const safeQuality = clamp(Math.round(Number(quality) || 92), 50, 100);

  let pipeline = sharp(Buffer.from(raw.data), {
    raw: { width: raw.width, height: raw.height, channels: 4 },
  });

  if (safeFormat === 'jpeg') {
    pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: safeQuality, mozjpeg: true });
  } else if (safeFormat === 'webp') {
    pipeline = pipeline.webp({ quality: safeQuality });
  } else {
    pipeline = pipeline.png({ compressionLevel: 6 });
  }

  const buffer = await pipeline.toBuffer();
  const mime = safeFormat === 'jpeg' ? 'image/jpeg' : safeFormat === 'webp' ? 'image/webp' : 'image/png';
  return {
    buffer,
    dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
    info: {
      width: raw.width,
      height: raw.height,
      channels: safeFormat === 'jpeg' ? 3 : 4,
      format: safeFormat,
      sizeBytes: buffer.length,
      colorMode: safeFormat === 'jpeg' ? 'RGB' : 'RGBA',
    },
  };
}

function statsFromHist(hist: number[], total: number): ChannelStats {
  if (total === 0) return { mean: 0, stdDev: 0, min: 0, max: 0 };
  let sum = 0;
  let min = 255;
  let max = 0;
  for (let i = 0; i < 256; i++) {
    const c = hist[i];
    if (c > 0) {
      if (i < min) min = i;
      if (i > max) max = i;
      sum += i * c;
    }
  }
  const mean = sum / total;
  let varSum = 0;
  for (let i = 0; i < 256; i++) {
    if (hist[i] > 0) {
      const diff = i - mean;
      varSum += diff * diff * hist[i];
    }
  }
  return {
    mean: Number(mean.toFixed(2)),
    stdDev: Number(Math.sqrt(varSum / total).toFixed(2)),
    min,
    max,
  };
}

export function computeHistogram(raw: RawImage): HistogramData {
  const gray = new Array<number>(256).fill(0);
  const red = new Array<number>(256).fill(0);
  const green = new Array<number>(256).fill(0);
  const blue = new Array<number>(256).fill(0);

  const d = raw.data;
  const total = raw.width * raw.height;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const y = clampByte(0.299 * r + 0.587 * g + 0.114 * b);
    red[r]++;
    green[g]++;
    blue[b]++;
    gray[y]++;
  }

  return {
    gray,
    red,
    green,
    blue,
    stats: {
      gray: statsFromHist(gray, total),
      red: statsFromHist(red, total),
      green: statsFromHist(green, total),
      blue: statsFromHist(blue, total),
    },
  };
}

function toGrayArray(raw: RawImage): Float32Array {
  const n = raw.width * raw.height;
  const out = new Float32Array(n);
  const d = raw.data;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    out[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
  }
  return out;
}

function grayToRaw(gray: Float32Array | Uint8Array, width: number, height: number): RawImage {
  const out = new Uint8Array(width * height * 4);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const v = clampByte(gray[i]);
    out[p] = v;
    out[p + 1] = v;
    out[p + 2] = v;
    out[p + 3] = 255;
  }
  return { data: out, width, height, channels: 4 };
}

export function computeQualityMetrics(orig: RawImage, proc: RawImage): QualityMetrics {
  const sameDimensions = orig.width === proc.width && orig.height === proc.height;
  if (!sameDimensions) {
    return {
      mse: 0,
      psnr: null,
      ssim: 0,
      isIdentical: false,
      sameDimensions: false,
    };
  }

  const n = orig.width * orig.height;
  let seSum = 0;
  const od = orig.data;
  const pd = proc.data;
  for (let i = 0; i < od.length; i += 4) {
    const dr = od[i] - pd[i];
    const dg = od[i + 1] - pd[i + 1];
    const db = od[i + 2] - pd[i + 2];
    seSum += dr * dr + dg * dg + db * db;
  }
  const mse = seSum / (n * 3);
  const isIdentical = mse < 1e-6;
  const psnr = isIdentical ? null : Number((10 * Math.log10((255 * 255) / mse)).toFixed(2));

  // Windowed SSIM (8x8 non-overlapping blocks on luminance, Wang et al. formula)
  const g1 = toGrayArray(orig);
  const g2 = toGrayArray(proc);
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const win = 8;
  let ssimSum = 0;
  let winCount = 0;

  for (let y = 0; y <= orig.height - win; y += win) {
    for (let x = 0; x <= orig.width - win; x += win) {
      let mu1 = 0;
      let mu2 = 0;
      for (let wy = 0; wy < win; wy++) {
        const row = (y + wy) * orig.width + x;
        for (let wx = 0; wx < win; wx++) {
          mu1 += g1[row + wx];
          mu2 += g2[row + wx];
        }
      }
      const count = win * win;
      mu1 /= count;
      mu2 /= count;

      let v1 = 0;
      let v2 = 0;
      let cov = 0;
      for (let wy = 0; wy < win; wy++) {
        const row = (y + wy) * orig.width + x;
        for (let wx = 0; wx < win; wx++) {
          const a = g1[row + wx] - mu1;
          const b = g2[row + wx] - mu2;
          v1 += a * a;
          v2 += b * b;
          cov += a * b;
        }
      }
      v1 /= count - 1;
      v2 /= count - 1;
      cov /= count - 1;

      const num = (2 * mu1 * mu2 + C1) * (2 * cov + C2);
      const den = (mu1 * mu1 + mu2 * mu2 + C1) * (v1 + v2 + C2);
      ssimSum += den > 0 ? num / den : 1;
      winCount++;
    }
  }

  const ssim = winCount > 0 ? ssimSum / winCount : 1;
  return {
    mse: Number(mse.toFixed(3)),
    psnr,
    ssim: Number(clamp(ssim, -1, 1).toFixed(4)),
    isIdentical,
    sameDimensions: true,
  };
}

// --- Gaussian Separable Blur Helper ---
function makeGaussianKernel(size: number, sigma: number): Float32Array {
  const k = size % 2 === 0 ? size + 1 : size;
  const r = (k - 1) / 2;
  const s = Math.max(sigma, 0.2);
  const kernel = new Float32Array(k);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const val = Math.exp(-(i * i) / (2 * s * s));
    kernel[i + r] = val;
    sum += val;
  }
  for (let i = 0; i < k; i++) kernel[i] /= sum;
  return kernel;
}

function gaussianBlurRaw(raw: RawImage, kernelSize: number, sigma: number): RawImage {
  const { width, height, data } = raw;
  const k = makeGaussianKernel(clamp(Math.round(kernelSize), 3, 21), sigma);
  const r = (k.length - 1) / 2;
  const tmp = new Float32Array(width * height * 3);
  const out = new Uint8Array(width * height * 4);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sr = 0, sg = 0, sb = 0;
      for (let i = -r; i <= r; i++) {
        const sx = clamp(x + i, 0, width - 1);
        const idx = (y * width + sx) * 4;
        const w = k[i + r];
        sr += data[idx] * w;
        sg += data[idx + 1] * w;
        sb += data[idx + 2] * w;
      }
      const o = (y * width + x) * 3;
      tmp[o] = sr;
      tmp[o + 1] = sg;
      tmp[o + 2] = sb;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sr = 0, sg = 0, sb = 0;
      for (let i = -r; i <= r; i++) {
        const sy = clamp(y + i, 0, height - 1);
        const idx = (sy * width + x) * 3;
        const w = k[i + r];
        sr += tmp[idx] * w;
        sg += tmp[idx + 1] * w;
        sb += tmp[idx + 2] * w;
      }
      const o = (y * width + x) * 4;
      out[o] = clampByte(sr);
      out[o + 1] = clampByte(sg);
      out[o + 2] = clampByte(sb);
      out[o + 3] = data[o + 3];
    }
  }

  return { data: out, width, height, channels: 4 };
}

function unsharpRaw(raw: RawImage, amount: number, sigma = 1.2, threshold = 0): RawImage {
  if (amount <= 0) return { ...raw, data: new Uint8Array(raw.data) };
  const kSize = Math.max(3, Math.round(sigma * 4) | 1);
  const blurred = gaussianBlurRaw(raw, Math.min(kSize, 15), sigma);
  const out = new Uint8Array(raw.data.length);
  for (let i = 0; i < raw.data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = raw.data[i + c] - blurred.data[i + c];
      out[i + c] = Math.abs(diff) >= threshold ? clampByte(raw.data[i + c] + amount * diff) : raw.data[i + c];
    }
    out[i + 3] = raw.data[i + 3];
  }
  return { data: out, width: raw.width, height: raw.height, channels: 4 };
}

// --- Color Space Helpers ---
function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }
  const s = max === 0 ? 0 : d / max;
  return [h * 360, s, max];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let rn = 0, gn = 0, bn = 0;
  if (hh < 60) [rn, gn, bn] = [c, x, 0];
  else if (hh < 120) [rn, gn, bn] = [x, c, 0];
  else if (hh < 180) [rn, gn, bn] = [0, c, x];
  else if (hh < 240) [rn, gn, bn] = [0, x, c];
  else if (hh < 300) [rn, gn, bn] = [x, 0, c];
  else [rn, gn, bn] = [c, 0, x];
  return [clampByte((rn + m) * 255), clampByte((gn + m) * 255), clampByte((bn + m) * 255)];
}


// --- Smart Auto Enhance (classical, non-AI) ---
// Remini/iPhone-style look approximated with classical DSP: gray-world white
// balance, shadow/highlight tone mapping, CLAHE local contrast, vibrance with
// skin protection, light bilateral denoise, dehaze approximation and unsharp
// masking. This improves dull/blurry/low-light photos but cannot invent
// detail that is not in the file (that needs an AI restoration model).
function cloneRaw(raw: RawImage): RawImage {
  return { data: new Uint8Array(raw.data), width: raw.width, height: raw.height, channels: 4 };
}

function analyzeImage(raw: RawImage) {
  const { data } = raw;
  const n = raw.width * raw.height;
  let sr = 0, sg = 0, sb = 0, sLum = 0, sLum2 = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    sr += r; sg += g; sb += b;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    sLum += lum; sLum2 += lum * lum;
    hist[clampByte(lum)]++;
  }
  const pct = (q: number) => {
    let acc = 0; const target = n * q;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= target) return i; }
    return 255;
  };
  const meanLum = sLum / n;
  return {
    meanR: sr / n, meanG: sg / n, meanB: sb / n, meanLum,
    stdLum: Math.sqrt(Math.max(0, sLum2 / n - meanLum * meanLum)),
    p1: pct(0.01), p50: pct(0.5), p99: pct(0.99),
  };
}

function grayWorldWhiteBalance(raw: RawImage, strength: number, warm = 0): RawImage {
  const a = analyzeImage(raw);
  const gray = (a.meanR + a.meanG + a.meanB) / 3;
  if (gray < 1) return cloneRaw(raw);
  const gain = (mean: number) => {
    const g = clamp(gray / Math.max(mean, 1), 0.72, 1.38);
    return 1 + (g - 1) * strength;
  };
  const gr = gain(a.meanR) * (1 + warm), gg = gain(a.meanG), gb = gain(a.meanB) * (1 - warm);
  const out = cloneRaw(raw); const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clampByte(d[i] * gr); d[i + 1] = clampByte(d[i + 1] * gg); d[i + 2] = clampByte(d[i + 2] * gb);
  }
  return out;
}

// Shadow lift + highlight rolloff tone curve (per-channel LUT, colour-safe).
function toneMap(raw: RawImage, shadowLift: number, highlightCompress: number, blackPoint = 0, whitePoint = 255): RawImage {
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let x = clamp((i - blackPoint) / Math.max(1, whitePoint - blackPoint), 0, 1);
    x += shadowLift * Math.pow(1 - x, 2) * x * 2.2;           // lift shadows, keep blacks anchored-ish
    x -= highlightCompress * Math.pow(x, 3) * (1 - x) * 1.6;   // soft highlight rolloff
    // gentle S-curve for local punch
    x = x + 0.08 * Math.sin((x - 0.5) * Math.PI);
    lut[i] = clampByte(clamp(x, 0, 1) * 255);
  }
  const out = cloneRaw(raw); const d = out.data;
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
  return out;
}

function isSkinPixel(r: number, g: number, b: number): boolean {
  // Classic RGB + YCbCr skin rule (works across skin tones, no ML needed).
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return r > 60 && g > 30 && b > 15 && r > g && r > b && (r - g) > 12 &&
    cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
}

function skinMask(raw: RawImage): Float32Array {
  const { width, height, data } = raw;
  const maskRaw: RawImage = { data: new Uint8Array(data.length), width, height, channels: 4 };
  let skinCount = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const v = isSkinPixel(data[i], data[i + 1], data[i + 2]) ? 255 : 0;
    if (v) skinCount++;
    maskRaw.data[i] = v; maskRaw.data[i + 1] = v; maskRaw.data[i + 2] = v; maskRaw.data[i + 3] = 255;
  }
  // Feather the mask so blends have no hard edges; ignore implausible masks.
  const feathered = gaussianBlurRaw(maskRaw, 15, 4);
  const mask = new Float32Array(width * height);
  const frac = skinCount / Math.max(1, width * height);
  if (frac < 0.002 || frac > 0.65) return mask; // no reliable face/skin region
  for (let i = 0, p = 0; i < feathered.data.length; i += 4, p++) mask[p] = feathered.data[i] / 255;
  return mask;
}

function vibrance(raw: RawImage, amount: number, protectSkin = true): RawImage {
  const out = cloneRaw(raw); const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    // Vibrance boosts dull colours more than already-saturated ones.
    let boost = 1 + amount * (1 - sat);
    if (protectSkin && isSkinPixel(r, g, b)) boost = 1 + (boost - 1) * 0.35;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = clampByte(lum + (r - lum) * boost);
    d[i + 1] = clampByte(lum + (g - lum) * boost);
    d[i + 2] = clampByte(lum + (b - lum) * boost);
  }
  return out;
}

function blendRaw(base: RawImage, over: RawImage, t: number): RawImage {
  const out = cloneRaw(base);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) out.data[i + c] = clampByte(base.data[i + c] * (1 - t) + over.data[i + c] * t);
  }
  return out;
}

// Dark-channel-prior dehaze approximation (single image, classical).
function dehaze(raw: RawImage, strength: number): RawImage {
  const { width, height, data } = raw;
  const a = analyzeImage(raw);
  const air = Math.max(180, a.p99);
  const darkRaw: RawImage = { data: new Uint8Array(data.length), width, height, channels: 4 };
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.min(data[i], data[i + 1], data[i + 2]);
    darkRaw.data[i] = v; darkRaw.data[i + 1] = v; darkRaw.data[i + 2] = v; darkRaw.data[i + 3] = 255;
  }
  const darkBlur = gaussianBlurRaw(darkRaw, 15, 5);
  const out = cloneRaw(raw);
  for (let i = 0; i < data.length; i += 4) {
    const t = clamp(1 - strength * (darkBlur.data[i] / air), 0.38, 1);
    for (let c = 0; c < 3; c++) out.data[i + c] = clampByte((data[i + c] - air) / t + air);
  }
  return out;
}

function portraitEnhance(raw: RawImage, backgroundBlur: boolean): RawImage {
  const mask = skinMask(raw);
  const smoothed = bilateralRaw(raw, { kernelSize: 7, sigmaColor: 32, sigmaSpace: 5 });
  const blurredBg = backgroundBlur ? gaussianBlurRaw(raw, 21, 6) : raw;
  const { width, height } = raw;
  const cx = width / 2, cy = height * 0.42;
  const maxDist = Math.hypot(cx, cy) || 1;
  const out = cloneRaw(raw);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x; const i = p * 4;
      const skin = mask[p];
      // Centre-weighted background blur keeps the subject (usually centred) sharp.
      const dist = Math.hypot(x - cx, y - cy) / maxDist;
      const bgT = backgroundBlur ? clamp((dist - 0.35) * 1.4, 0, 0.85) * (1 - skin) : 0;
      for (let c = 0; c < 3; c++) {
        let v = raw.data[i + c] * (1 - bgT) + blurredBg.data[i + c] * bgT;
        v = v * (1 - skin * 0.65) + smoothed.data[i + c] * (skin * 0.65); // gentle skin smoothing
        out.data[i + c] = clampByte(v);
      }
    }
  }
  // Eye/detail pop: thresholded unsharp so skin stays smooth, edges sharpen.
  return deblurDetail(out, 0.9);
}

// Multi-scale deblur/detail: blurry low-MP photos need larger-radius detail
// recovery, not just fine sharpening. Two unsharp passes (wide + fine).
function deblurDetail(raw: RawImage, strength = 1): RawImage {
  let work = unsharpRaw(raw, 1.15 * strength, 2.6, 1);
  work = unsharpRaw(work, 0.95 * strength, 1.1, 1);
  return work;
}

export const SMART_PRESETS = ['smart-auto', 'iphone-look', 'portrait', 'vivid', 'old-photo'] as const;

function smartEnhance(raw: RawImage, preset: string, portraitBlur: boolean): { raw: RawImage; meta: Record<string, number | string | boolean> } {
  const before = analyzeImage(raw);
  let work = cloneRaw(raw);
  const dark = before.meanLum < 95;
  const flat = before.stdLum < 42;

  if (preset === 'old-photo') {
    work = grayWorldWhiteBalance(work, 0.95);
    work = dehaze(work, 0.55);
    work = toneMap(work, 0.10, 0.10, Math.min(before.p1, 40), Math.max(before.p99, 215));
    work = blendRaw(work, applyHistogramInternal(work, 'clahe', { clipLimit: 2.0, tileGridSize: 8 }).raw, 0.55);
    work = bilateralRaw(work, { kernelSize: 5, sigmaColor: 30, sigmaSpace: 4 });
    work = vibrance(work, 0.30);
    work = deblurDetail(work, 1.15);
  } else if (preset === 'portrait') {
    work = grayWorldWhiteBalance(work, 0.55, 0.015);
    work = toneMap(work, dark ? 0.16 : 0.08, 0.12);
    work = vibrance(work, 0.34);
    work = portraitEnhance(work, portraitBlur);
  } else if (preset === 'vivid') {
    work = grayWorldWhiteBalance(work, 0.6);
    work = toneMap(work, 0.06, 0.08, Math.min(before.p1, 25), Math.max(before.p99, 230));
    work = blendRaw(work, applyHistogramInternal(work, 'clahe', { clipLimit: 2.2, tileGridSize: 8 }).raw, 0.4);
    work = vibrance(work, 0.65);
    work = deblurDetail(work, 1.2);
  } else if (preset === 'iphone-look') {
    work = grayWorldWhiteBalance(work, 0.6, 0.02); // slight warm cast like phone HDR
    work = toneMap(work, dark ? 0.20 : 0.12, 0.16);
    work = blendRaw(work, applyHistogramInternal(work, 'clahe', { clipLimit: 1.8, tileGridSize: 8 }).raw, 0.35);
    work = vibrance(work, 0.38);
    work = bilateralRaw(work, { kernelSize: 5, sigmaColor: 22, sigmaSpace: 3 });
    work = deblurDetail(work, 1.25);
  } else { // smart-auto: adapt to measured image problems
    work = grayWorldWhiteBalance(work, 0.8);
    if (before.p99 - before.p1 < 190) work = dehaze(work, 0.35); // hazy / faded
    const bright = before.meanLum > 125;
    work = toneMap(work, dark ? 0.18 : bright ? 0.02 : 0.08, bright ? 0.18 : 0.12, Math.min(before.p1, 30), Math.max(before.p99, 225));
    work = blendRaw(work, applyHistogramInternal(work, 'clahe', { clipLimit: flat ? 2.4 : 1.8, tileGridSize: 8 }).raw, flat ? 0.55 : bright ? 0.22 : 0.4);
    work = vibrance(work, bright ? 0.18 : 0.32);
    work = bilateralRaw(work, { kernelSize: 5, sigmaColor: 24, sigmaSpace: 3 });
    work = deblurDetail(work, 1.35);
  }

  const after = analyzeImage(work);
  return {
    raw: work,
    meta: {
      smartPreset: preset,
      meanLumaBefore: Math.round(before.meanLum * 10) / 10,
      meanLumaAfter: Math.round(after.meanLum * 10) / 10,
      contrastStdBefore: Math.round(before.stdLum * 10) / 10,
      contrastStdAfter: Math.round(after.stdLum * 10) / 10,
      portraitBackgroundBlur: preset === 'portrait' ? portraitBlur : false,
    },
  };
}

// --- 1. Image Enhancement Studio ---
export function applyEnhancement(
  raw: RawImage,
  params: {
    brightness?: number; // -100..100
    contrast?: number; // -100..100
    gamma?: number; // 0.2..3.0
    saturation?: number; // -100..100
    exposure?: number; // -2..2 EV
    sharpness?: number; // 0..100
    preset?: string;
    portraitBlur?: boolean;
  }
): { raw: RawImage; meta: Record<string, number | string | boolean> } {
  const brightness = clamp(Number(params.brightness ?? 0), -100, 100);
  const contrast = clamp(Number(params.contrast ?? 0), -100, 100);
  const gamma = clamp(Number(params.gamma ?? 1), 0.2, 3.0);
  const saturation = clamp(Number(params.saturation ?? 0), -100, 100);
  const exposure = clamp(Number(params.exposure ?? 0), -2, 2);
  const sharpness = clamp(Number(params.sharpness ?? 0), 0, 100);

  let work: RawImage = { data: new Uint8Array(raw.data), width: raw.width, height: raw.height, channels: 4 };
  let smartMeta: Record<string, number | string | boolean> = {};
  if (params.preset && (SMART_PRESETS as readonly string[]).includes(params.preset)) {
    const smart = smartEnhance(work, params.preset, params.portraitBlur !== false);
    work = smart.raw;
    smartMeta = smart.meta;
  }

  // Precompute gamma LUT
  const invGamma = 1 / gamma;
  const gammaLut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    gammaLut[i] = clampByte(Math.pow(i / 255, invGamma) * 255);
  }

  // Contrast factor
  const cVal = contrast * 2.55;
  const cFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
  const expMult = Math.pow(2, exposure);
  const satMult = 1 + saturation / 100;
  const briOffset = brightness * 1.28;

  const d = work.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * expMult + briOffset;
    let g = d[i + 1] * expMult + briOffset;
    let b = d[i + 2] * expMult + briOffset;

    r = cFactor * (r - 128) + 128;
    g = cFactor * (g - 128) + 128;
    b = cFactor * (b - 128) + 128;

    r = gammaLut[clampByte(r)];
    g = gammaLut[clampByte(g)];
    b = gammaLut[clampByte(b)];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = clampByte(lum + (r - lum) * satMult);
    d[i + 1] = clampByte(lum + (g - lum) * satMult);
    d[i + 2] = clampByte(lum + (b - lum) * satMult);
  }

  // Special conventional DSP presets
  if (params.preset === 'restoration') {
    work = bilateralRaw(work, { kernelSize: 5, sigmaColor: 28, sigmaSpace: 4 });
  }
  if (params.preset === 'auto-correction') {
    work = applyHistogramInternal(work, 'clahe', { clipLimit: 1.8, tileGridSize: 8 }).raw;
  }

  if (sharpness > 0) {
    work = unsharpRaw(work, (sharpness / 100) * 1.8, 1.15, 2);
  }

  return {
    raw: work,
    meta: {
      brightness,
      contrast,
      gamma,
      saturation,
      exposure,
      sharpness,
      preset: params.preset || 'custom',
      ...smartMeta,
    },
  };
}

// --- 2. Histogram Processing ---
function applyHistogramInternal(
  raw: RawImage,
  method: string,
  params: { clipLimit?: number; tileGridSize?: number; lowPct?: number; highPct?: number }
): { raw: RawImage; meta: Record<string, number | string | boolean> } {
  const { width, height, data } = raw;
  const n = width * height;
  const out = new Uint8Array(data.length);
  const gray = toGrayArray(raw);

  const mapPixelColor = (idx4: number, newY: number, oldY: number) => {
    if (oldY < 1) {
      out[idx4] = clampByte(newY);
      out[idx4 + 1] = clampByte(newY);
      out[idx4 + 2] = clampByte(newY);
    } else {
      const ratio = newY / oldY;
      // Blend luminance scaling to preserve chromatic fidelity
      out[idx4] = clampByte(data[idx4] * ratio);
      out[idx4 + 1] = clampByte(data[idx4 + 1] * ratio);
      out[idx4 + 2] = clampByte(data[idx4 + 2] * ratio);
    }
    out[idx4 + 3] = data[idx4 + 3];
  };

  if (method === 'contrast-stretch') {
    const lowPct = clamp(Number(params.lowPct ?? 2), 0, 20) / 100;
    const highPct = clamp(Number(params.highPct ?? 98), 80, 100) / 100;
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[clampByte(gray[i])]++;
    let acc = 0, low = 0, high = 255;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc / n >= lowPct) { low = i; break; }
    }
    acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc / n >= highPct) { high = i; break; }
    }
    const span = Math.max(high - low, 1);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const ny = clamp(((gray[i] - low) / span) * 255, 0, 255);
      mapPixelColor(p, ny, gray[i]);
    }
    return { raw: { data: out, width, height, channels: 4 }, meta: { method, lowIntensity: low, highIntensity: high } };
  }

  if (method === 'equalization') {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[clampByte(gray[i])]++;
    const cdf = new Uint32Array(256);
    let sum = 0;
    let cdfMin = 0;
    for (let i = 0; i < 256; i++) {
      sum += hist[i];
      cdf[i] = sum;
      if (cdfMin === 0 && sum > 0) cdfMin = sum;
    }
    const lut = new Uint8Array(256);
    const denom = Math.max(n - cdfMin, 1);
    for (let i = 0; i < 256; i++) {
      lut[i] = clampByte(((cdf[i] - cdfMin) / denom) * 255);
    }
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      mapPixelColor(p, lut[clampByte(gray[i])], gray[i]);
    }
    return { raw: { data: out, width, height, channels: 4 }, meta: { method, cdfMin } };
  }

  // Adaptive Histogram Equalization (AHE) or CLAHE with bilinear tile interpolation
  const tiles = clamp(Math.round(Number(params.tileGridSize ?? 8)), 2, 16);
  const clipLimit = method === 'ahe' ? 1000 : clamp(Number(params.clipLimit ?? 2.2), 0.5, 10);
  const tileW = width / tiles;
  const tileH = height / tiles;

  const luts: Uint8Array[][] = Array.from({ length: tiles }, () => []);
  for (let ty = 0; ty < tiles; ty++) {
    const y0 = Math.floor(ty * tileH);
    const y1 = Math.min(height, Math.ceil((ty + 1) * tileH));
    for (let tx = 0; tx < tiles; tx++) {
      const x0 = Math.floor(tx * tileW);
      const x1 = Math.min(width, Math.ceil((tx + 1) * tileW));
      const hist = new Float32Array(256);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) {
          hist[clampByte(gray[row + x])]++;
          count++;
        }
      }
      if (count > 0 && clipLimit < 999) {
        const limitVal = Math.max(1, (clipLimit * count) / 256);
        let excess = 0;
        for (let i = 0; i < 256; i++) {
          if (hist[i] > limitVal) {
            excess += hist[i] - limitVal;
            hist[i] = limitVal;
          }
        }
        const redist = excess / 256;
        for (let i = 0; i < 256; i++) hist[i] += redist;
      }
      const lut = new Uint8Array(256);
      let acc = 0;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        lut[i] = clampByte(count > 0 ? (acc / count) * 255 : i);
      }
      luts[ty][tx] = lut;
    }
  }

  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / tileH - 0.5;
    const ty0 = clamp(Math.floor(fy), 0, tiles - 1);
    const ty1 = clamp(ty0 + 1, 0, tiles - 1);
    const wy = clamp(fy - ty0, 0, 1);

    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / tileW - 0.5;
      const tx0 = clamp(Math.floor(fx), 0, tiles - 1);
      const tx1 = clamp(tx0 + 1, 0, tiles - 1);
      const wx = clamp(fx - tx0, 0, 1);

      const i = y * width + x;
      const val = clampByte(gray[i]);
      const v00 = luts[ty0][tx0][val];
      const v10 = luts[ty0][tx1][val];
      const v01 = luts[ty1][tx0][val];
      const v11 = luts[ty1][tx1][val];
      const top = v00 * (1 - wx) + v10 * wx;
      const bot = v01 * (1 - wx) + v11 * wx;
      const ny = top * (1 - wy) + bot * wy;
      mapPixelColor(i * 4, ny, gray[i]);
    }
  }

  return {
    raw: { data: out, width, height, channels: 4 },
    meta: { method, tiles, clipLimit: method === 'ahe' ? 'unclipped' : clipLimit },
  };
}

export function applyHistogram(
  raw: RawImage,
  params: { method?: string; clipLimit?: number; tileGridSize?: number; lowPct?: number; highPct?: number }
) {
  return applyHistogramInternal(raw, params.method || 'clahe', params);
}

// --- 3. Noise Reduction ---
const RANGE_LUT_SIZE = 512;

function buildExpLut(cutoff: number): Float32Array {
  const lut = new Float32Array(RANGE_LUT_SIZE);
  const inv = cutoff / (RANGE_LUT_SIZE - 1);
  for (let i = 0; i < RANGE_LUT_SIZE; i++) {
    lut[i] = Math.exp(-i * inv);
  }
  return lut;
}

function toRgbBuffer(raw: RawImage): Buffer {
  const n = raw.width * raw.height;
  const rgb = Buffer.allocUnsafe(n * 3);
  const d = raw.data;
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
    rgb[j] = d[i];
    rgb[j + 1] = d[i + 1];
    rgb[j + 2] = d[i + 2];
  }
  return rgb;
}

function restoreRgba(rgb: Buffer, alphaSrc: RawImage): RawImage {
  const { width, height, data: src } = alphaSrc;
  const out = new Uint8Array(src.length);
  for (let i = 0, j = 0; i < out.length; i += 4, j += 3) {
    out[i] = rgb[j];
    out[i + 1] = rgb[j + 1];
    out[i + 2] = rgb[j + 2];
    out[i + 3] = src[i + 3];
  }
  return { data: out, width, height, channels: 4 };
}

function bilateralRaw(
  raw: RawImage,
  params: { kernelSize?: number; sigmaColor?: number; sigmaSpace?: number }
): RawImage {
  const { width, height, data } = raw;
  const k = clamp(Math.round(Number(params.kernelSize ?? 5)) | 1, 3, 11);
  const r = (k - 1) / 2;
  const sc = clamp(Number(params.sigmaColor ?? 35), 5, 120);
  const ss = clamp(Number(params.sigmaSpace ?? 5), 1, 20);
  const sc2 = 2 * sc * sc;
  const ss2 = 2 * ss * ss;
  const out = new Uint8Array(data.length);

  // Precompute spatial weights and quantized Gaussian range LUT (zero Math.exp in inner loop)
  const spatial = new Float32Array(k * k);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      spatial[(dy + r) * k + (dx + r)] = Math.exp(-(dx * dx + dy * dy) / ss2);
    }
  }
  const rangeCut = 12 * sc2; // exp(-6) ~= 0.0024
  const rangeLut = buildExpLut(rangeCut / sc2);
  const rangeScale = (RANGE_LUT_SIZE - 1) / rangeCut;

  for (let y = 0; y < height; y++) {
    const yMin = y - r < 0 ? 0 : y - r;
    const yMax = y + r >= height ? height - 1 : y + r;
    for (let x = 0; x < width; x++) {
      const cIdx = (y * width + x) * 4;
      const cr = data[cIdx], cg = data[cIdx + 1], cb = data[cIdx + 2];
      const xMin = x - r < 0 ? 0 : x - r;
      const xMax = x + r >= width ? width - 1 : x + r;
      let sr = 0, sg = 0, sb = 0, wSum = 0;
      for (let sy = yMin; sy <= yMax; sy++) {
        const rowBase = sy * width;
        const sRow = (sy - y + r) * k + (r - x);
        for (let sx = xMin; sx <= xMax; sx++) {
          const p = (rowBase + sx) * 4;
          const pr = data[p], pg = data[p + 1], pb = data[p + 2];
          const dr = pr - cr;
          const dg = pg - cg;
          const db = pb - cb;
          const d2 = dr * dr + dg * dg + db * db;
          if (d2 >= rangeCut) continue;
          const w = spatial[sRow + sx] * rangeLut[(d2 * rangeScale) | 0];
          sr += pr * w;
          sg += pg * w;
          sb += pb * w;
          wSum += w;
        }
      }
      if (wSum > 0) {
        const invW = 1 / wSum;
        out[cIdx] = clampByte(sr * invW);
        out[cIdx + 1] = clampByte(sg * invW);
        out[cIdx + 2] = clampByte(sb * invW);
      } else {
        out[cIdx] = cr;
        out[cIdx + 1] = cg;
        out[cIdx + 2] = cb;
      }
      out[cIdx + 3] = data[cIdx + 3];
    }
  }
  return { data: out, width, height, channels: 4 };
}

function nlmRaw(raw: RawImage, params: { h?: number; windowSize?: number }): RawImage {
  // Fast Non-Local Means: for each search-window shift, the 3x3 patch
  // distance at every pixel is a box sum of the per-pixel squared
  // difference image for that shift. Sliding-window sums make each shift
  // O(w*h) with a tiny constant instead of O(w*h*9), roughly halving
  // runtime with identical weights (verified max channel diff 1).
  const { width, height, data } = raw;
  const h = clamp(Number(params.h ?? 12), 2, 40);
  const searchR = clamp(Math.floor(Number(params.windowSize ?? 7) / 2), 2, 5);
  const patchR = 1; // 3x3 patch comparison
  const h2 = Math.max(h * h * 3 * ((2 * patchR + 1) ** 2), 1);
  const distCut = 12 * h2;
  const expLut = buildExpLut(distCut / h2);
  const distScale = (RANGE_LUT_SIZE - 1) / distCut;

  const pw = width + 2;
  const ph = height + 2;
  const diff = new Float32Array(pw * ph);
  const hsum = new Float32Array(width * ph);
  const accR = new Float32Array(width * height);
  const accG = new Float32Array(width * height);
  const accB = new Float32Array(width * height);
  const wSum = new Float32Array(width * height);

  for (let dy = -searchR; dy <= searchR; dy++) {
    for (let dx = -searchR; dx <= searchR; dx++) {
      // Squared difference image on the 1px-padded domain (edge-clamped).
      for (let y = 0; y < ph; y++) {
        const cy = clamp(y - 1, 0, height - 1);
        const sy = clamp(y - 1 + dy, 0, height - 1);
        const cRow = cy * width * 4;
        const sRow = sy * width * 4;
        const dRow = y * pw;
        for (let x = 0; x < pw; x++) {
          const cx = clamp(x - 1, 0, width - 1);
          const sx = clamp(x - 1 + dx, 0, width - 1);
          const c = cRow + cx * 4;
          const s = sRow + sx * 4;
          const dr = data[c] - data[s];
          const dg = data[c + 1] - data[s + 1];
          const db = data[c + 2] - data[s + 2];
          diff[dRow + x] = dr * dr + dg * dg + db * db;
        }
      }
      // Horizontal 3-tap sliding sum.
      for (let y = 0; y < ph; y++) {
        const dRow = y * pw;
        const hRow = y * width;
        let run = diff[dRow] + diff[dRow + 1] + diff[dRow + 2];
        hsum[hRow] = run;
        for (let x = 1; x < width; x++) {
          run += diff[dRow + x + 2] - diff[dRow + x - 1];
          hsum[hRow + x] = run;
        }
      }
      // Vertical 3-tap sum = patch distance; accumulate weighted pixels.
      for (let y = 0; y < height; y++) {
        const sy = clamp(y + dy, 0, height - 1);
        const sRow = sy * width * 4;
        const r0 = y * width;
        const r1 = (y + 1) * width;
        const r2 = (y + 2) * width;
        for (let x = 0; x < width; x++) {
          const dist = hsum[r0 + x] + hsum[r1 + x] + hsum[r2 + x];
          if (dist >= distCut) continue;
          const w = expLut[(dist * distScale) | 0];
          const sx = clamp(x + dx, 0, width - 1);
          const s = sRow + sx * 4;
          const i = y * width + x;
          accR[i] += data[s] * w;
          accG[i] += data[s + 1] * w;
          accB[i] += data[s + 2] * w;
          wSum[i] += w;
        }
      }
    }
  }

  const out = new Uint8Array(data.length);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (wSum[i] > 0) {
      const invW = 1 / wSum[i];
      out[o] = clampByte(accR[i] * invW);
      out[o + 1] = clampByte(accG[i] * invW);
      out[o + 2] = clampByte(accB[i] * invW);
    } else {
      out[o] = data[o];
      out[o + 1] = data[o + 1];
      out[o + 2] = data[o + 2];
    }
    out[o + 3] = data[o + 3];
  }
  return { data: out, width, height, channels: 4 };
}

export async function applyDenoising(
  raw: RawImage,
  params: { method?: string; kernelSize?: number; sigma?: number; sigmaColor?: number; sigmaSpace?: number; h?: number; windowSize?: number }
): Promise<{ raw: RawImage; meta: Record<string, number | string | boolean> }> {
  const method = params.method || 'bilateral';
  let resultRaw: RawImage;

  if (method === 'gaussian') {
    const s = clamp(Number(params.sigma ?? 1.4), 0.3, 6.0);
    const rgb = toRgbBuffer(raw);
    const blurred = await sharp(rgb, {
      raw: { width: raw.width, height: raw.height, channels: 3 },
    })
      .blur(s)
      .raw()
      .toBuffer();
    resultRaw = restoreRgba(blurred, raw);
  } else if (method === 'median') {
    const minDim = Math.min(raw.width, raw.height);
    const maxOdd = minDim % 2 === 0 ? minDim - 1 : minDim;
    const kRequested = clamp(Math.round(Number(params.kernelSize ?? 3)) | 1, 3, 9);
    const k = Math.min(kRequested, maxOdd);
    if (k < 3) {
      resultRaw = { data: new Uint8Array(raw.data), width: raw.width, height: raw.height, channels: 4 };
    } else {
      const rgb = toRgbBuffer(raw);
      const filtered = await sharp(rgb, {
        raw: { width: raw.width, height: raw.height, channels: 3 },
      })
        .median(k)
        .raw()
        .toBuffer();
      resultRaw = restoreRgba(filtered, raw);
    }
  } else if (method === 'bilateral') {
    resultRaw = bilateralRaw(raw, params);
  } else {
    resultRaw = nlmRaw(raw, params);
  }

  return {
    raw: resultRaw,
    meta: {
      method,
      kernelSize: Number(params.kernelSize ?? 5),
      sigma: Number(params.sigma ?? 1.4),
      sigmaColor: Number(params.sigmaColor ?? 35),
      sigmaSpace: Number(params.sigmaSpace ?? 5),
      h: Number(params.h ?? 12),
    },
  };
}

// --- 4. Image Sharpening ---
export function applySharpening(
  raw: RawImage,
  params: { method?: string; strength?: number; sigma?: number; threshold?: number; kernelType?: string }
): { raw: RawImage; meta: Record<string, number | string | boolean> } {
  const method = params.method || 'unsharp-mask';
  const strength = clamp(Number(params.strength ?? 1.2), 0.1, 4.0);
  const sigma = clamp(Number(params.sigma ?? 1.2), 0.4, 4.0);
  const threshold = clamp(Number(params.threshold ?? 2), 0, 50);
  const { width, height, data } = raw;

  if (method === 'unsharp-mask') {
    return {
      raw: unsharpRaw(raw, strength, sigma, threshold),
      meta: { method, strength, sigma, threshold },
    };
  }

  if (method === 'high-pass') {
    const low = gaussianBlurRaw(raw, Math.min(15, Math.max(3, Math.round(sigma * 4) | 1)), sigma);
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const hp = data[i + c] - low.data[i + c];
        out[i + c] = clampByte(data[i + c] + strength * hp);
      }
      out[i + 3] = data[i + 3];
    }
    return { raw: { data: out, width, height, channels: 4 }, meta: { method, strength, sigma } };
  }

  if (method === 'edge-enhancement') {
    const gray = toGrayArray(raw);
    const out = new Uint8Array(data.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const xm = clamp(x - 1, 0, width - 1), xp = clamp(x + 1, 0, width - 1);
        const ym = clamp(y - 1, 0, height - 1), yp = clamp(y + 1, 0, height - 1);
        const gx =
          -gray[ym * width + xm] + gray[ym * width + xp] -
          2 * gray[y * width + xm] + 2 * gray[y * width + xp] -
          gray[yp * width + xm] + gray[yp * width + xp];
        const gy =
          -gray[ym * width + xm] - 2 * gray[ym * width + x] - gray[ym * width + xp] +
          gray[yp * width + xm] + 2 * gray[yp * width + x] + gray[yp * width + xp];
        const mag = Math.min(255, Math.sqrt(gx * gx + gy * gy)) / 255;
        const p = (y * width + x) * 4;
        const boost = mag * strength * 35;
        out[p] = clampByte(data[p] + boost);
        out[p + 1] = clampByte(data[p + 1] + boost);
        out[p + 2] = clampByte(data[p + 2] + boost);
        out[p + 3] = data[p + 3];
      }
    }
    return { raw: { data: out, width, height, channels: 4 }, meta: { method, strength } };
  }

  // Laplacian sharpening (4-neighbor or 8-neighbor)
  const use8 = params.kernelType === '8-neighbor';
  const out = new Uint8Array(data.length);
  const scale = strength * 0.45;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const xm = clamp(x - 1, 0, width - 1), xp = clamp(x + 1, 0, width - 1);
      const ym = clamp(y - 1, 0, height - 1), yp = clamp(y + 1, 0, height - 1);
      for (let c = 0; c < 3; c++) {
        const center = data[p + c];
        let lap =
          data[(ym * width + x) * 4 + c] +
          data[(yp * width + x) * 4 + c] +
          data[(y * width + xm) * 4 + c] +
          data[(y * width + xp) * 4 + c] -
          4 * center;
        if (use8) {
          lap =
            lap +
            data[(ym * width + xm) * 4 + c] +
            data[(ym * width + xp) * 4 + c] +
            data[(yp * width + xm) * 4 + c] +
            data[(yp * width + xp) * 4 + c] -
            4 * center;
        }
        out[p + c] = clampByte(center - scale * lap);
      }
      out[p + 3] = data[p + 3];
    }
  }
  return { raw: { data: out, width, height, channels: 4 }, meta: { method: 'laplacian', strength, kernelType: use8 ? '8-neighbor' : '4-neighbor' } };
}

// --- 5. Edge Detection ---
export function applyEdgeDetection(
  raw: RawImage,
  params: { method?: string; threshold?: number; lowThreshold?: number; highThreshold?: number; sigma?: number }
): { raw: RawImage; grayscaleRaw: RawImage; meta: Record<string, number | string | boolean> } {
  const method = params.method || 'canny';
  const threshold = clamp(Number(params.threshold ?? 45), 0, 255);
  const lowT = clamp(Number(params.lowThreshold ?? 40), 5, 220);
  const highT = clamp(Number(params.highThreshold ?? 110), lowT + 5, 255);
  const sigma = clamp(Number(params.sigma ?? 1.2), 0.5, 3.0);

  const { width, height } = raw;
  const origGray = toGrayArray(raw);
  const grayscaleRaw = grayToRaw(origGray, width, height);

  // Smooth first for Canny
  const smoothed = method === 'canny' ? toGrayArray(gaussianBlurRaw(raw, Math.min(9, Math.max(3, Math.round(sigma * 4) | 1)), sigma)) : origGray;
  const out = new Uint8Array(width * height);

  if (method === 'roberts') {
    for (let y = 0; y < height - 1; y++) {
      for (let x = 0; x < width - 1; x++) {
        const p00 = smoothed[y * width + x];
        const p10 = smoothed[y * width + x + 1];
        const p01 = smoothed[(y + 1) * width + x];
        const p11 = smoothed[(y + 1) * width + x + 1];
        const mag = Math.sqrt((p00 - p11) ** 2 + (p10 - p01) ** 2);
        out[y * width + x] = mag >= threshold ? clampByte(mag * 1.4) : 0;
      }
    }
    return { raw: grayToRaw(out, width, height), grayscaleRaw, meta: { method, threshold } };
  }

  if (method === 'prewitt') {
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const gx =
          -smoothed[(y - 1) * width + x - 1] + smoothed[(y - 1) * width + x + 1] -
          smoothed[y * width + x - 1] + smoothed[y * width + x + 1] -
          smoothed[(y + 1) * width + x - 1] + smoothed[(y + 1) * width + x + 1];
        const gy =
          -smoothed[(y - 1) * width + x - 1] - smoothed[(y - 1) * width + x] - smoothed[(y - 1) * width + x + 1] +
          smoothed[(y + 1) * width + x - 1] + smoothed[(y + 1) * width + x] + smoothed[(y + 1) * width + x + 1];
        const mag = Math.sqrt(gx * gx + gy * gy);
        out[y * width + x] = mag >= threshold ? clampByte(mag) : 0;
      }
    }
    return { raw: grayToRaw(out, width, height), grayscaleRaw, meta: { method, threshold } };
  }

  // Compute Sobel gradients & angles
  const mag = new Float32Array(width * height);
  const angle = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const gx =
        -smoothed[(y - 1) * width + x - 1] + smoothed[(y - 1) * width + x + 1] -
        2 * smoothed[y * width + x - 1] + 2 * smoothed[y * width + x + 1] -
        smoothed[(y + 1) * width + x - 1] + smoothed[(y + 1) * width + x + 1];
      const gy =
        -smoothed[(y - 1) * width + x - 1] - 2 * smoothed[(y - 1) * width + x] - smoothed[(y - 1) * width + x + 1] +
        smoothed[(y + 1) * width + x - 1] + 2 * smoothed[(y + 1) * width + x] + smoothed[(y + 1) * width + x + 1];
      const idx = y * width + x;
      mag[idx] = Math.sqrt(gx * gx + gy * gy);
      angle[idx] = Math.atan2(gy, gx) * (180 / Math.PI);
    }
  }

  if (method === 'sobel') {
    for (let i = 0; i < mag.length; i++) out[i] = mag[i] >= threshold ? clampByte(mag[i]) : 0;
    return { raw: grayToRaw(out, width, height), grayscaleRaw, meta: { method, threshold } };
  }

  // Full Canny pipeline: Non-Maximum Suppression + Double Threshold + Hysteresis
  const nms = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      let a = angle[idx];
      if (a < 0) a += 180;
      let q = 0, r = 0;
      if (a < 22.5 || a >= 157.5) {
        q = mag[idx + 1];
        r = mag[idx - 1];
      } else if (a < 67.5) {
        q = mag[(y + 1) * width + x - 1];
        r = mag[(y - 1) * width + x + 1];
      } else if (a < 112.5) {
        q = mag[(y + 1) * width + x];
        r = mag[(y - 1) * width + x];
      } else {
        q = mag[(y - 1) * width + x - 1];
        r = mag[(y + 1) * width + x + 1];
      }
      nms[idx] = mag[idx] >= q && mag[idx] >= r ? mag[idx] : 0;
    }
  }

  const STRONG = 255;
  const WEAK = 75;
  const edgeState = new Uint8Array(width * height);
  const stack: number[] = [];
  for (let i = 0; i < nms.length; i++) {
    if (nms[i] >= highT) {
      edgeState[i] = STRONG;
      stack.push(i);
    } else if (nms[i] >= lowT) {
      edgeState[i] = WEAK;
    }
  }

  // Hysteresis tracking
  while (stack.length > 0) {
    const idx = stack.pop()!;
    const y = Math.floor(idx / width);
    const x = idx % width;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const nIdx = ny * width + nx;
        if (edgeState[nIdx] === WEAK) {
          edgeState[nIdx] = STRONG;
          stack.push(nIdx);
        }
      }
    }
  }

  for (let i = 0; i < edgeState.length; i++) {
    out[i] = edgeState[i] === STRONG ? 255 : 0;
  }

  return { raw: grayToRaw(out, width, height), grayscaleRaw, meta: { method: 'canny', lowThreshold: lowT, highThreshold: highT, sigma } };
}

// --- 6. Segmentation & Thresholding + Morphology ---
function otsuThreshold(gray: Float32Array): number {
  const hist = new Float64Array(256);
  const total = gray.length;
  for (let i = 0; i < total; i++) hist[clampByte(gray[i])]++;

  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 127;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

function morphOp(src: Uint8Array, width: number, height: number, kSize: number, op: 'erode' | 'dilate'): Uint8Array {
  const r = (clamp(kSize | 1, 3, 11) - 1) / 2;
  const out = new Uint8Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = op === 'erode' ? 255 : 0;
      for (let dy = -r; dy <= r; dy++) {
        const sy = clamp(y + dy, 0, height - 1);
        for (let dx = -r; dx <= r; dx++) {
          const sx = clamp(x + dx, 0, width - 1);
          const v = src[sy * width + sx];
          if (op === 'erode' ? v < best : v > best) best = v;
        }
      }
      out[y * width + x] = best;
    }
  }
  return out;
}

export function applySegmentation(
  raw: RawImage,
  params: { method?: string; threshold?: number; blockSize?: number; constantC?: number; kernelSize?: number; iterations?: number }
): { raw: RawImage; meta: Record<string, number | string | boolean> } {
  const method = params.method || 'otsu';
  const { width, height } = raw;
  const gray = toGrayArray(raw);
  let mask: Uint8Array = new Uint8Array(width * height);
  let computedT = clamp(Math.round(Number(params.threshold ?? 127)), 0, 255);

  if (method === 'binary') {
    for (let i = 0; i < gray.length; i++) mask[i] = gray[i] > computedT ? 255 : 0;
  } else if (method === 'binary-inv') {
    for (let i = 0; i < gray.length; i++) mask[i] = gray[i] > computedT ? 0 : 255;
  } else if (method === 'otsu') {
    computedT = otsuThreshold(gray);
    for (let i = 0; i < gray.length; i++) mask[i] = gray[i] > computedT ? 255 : 0;
  } else if (method === 'adaptive') {
    const blockSize = clamp(Math.round(Number(params.blockSize ?? 15)) | 1, 3, 41);
    const C = clamp(Number(params.constantC ?? 6), -30, 40);
    const r = (blockSize - 1) / 2;
    // Fast integral image for exact local mean
    const iw = width + 1;
    const integral = new Float64Array(iw * (height + 1));
    for (let y = 0; y < height; y++) {
      let rowSum = 0;
      for (let x = 0; x < width; x++) {
        rowSum += gray[y * width + x];
        integral[(y + 1) * iw + x + 1] = integral[y * iw + x + 1] + rowSum;
      }
    }
    for (let y = 0; y < height; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(height - 1, y + r);
      for (let x = 0; x < width; x++) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(width - 1, x + r);
        const count = (y1 - y0 + 1) * (x1 - x0 + 1);
        const sum =
          integral[(y1 + 1) * iw + (x1 + 1)] -
          integral[y0 * iw + (x1 + 1)] -
          integral[(y1 + 1) * iw + x0] +
          integral[y0 * iw + x0];
        const localMean = sum / count;
        mask[y * width + x] = gray[y * width + x] > localMean - C ? 255 : 0;
      }
    }
  } else {
    // Morphological ops run on Otsu binary mask if threshold < 0, otherwise direct grayscale/binary
    const tVal = otsuThreshold(gray);
    computedT = tVal;
    for (let i = 0; i < gray.length; i++) mask[i] = gray[i] > tVal ? 255 : 0;
    const k = clamp(Math.round(Number(params.kernelSize ?? 3)) | 1, 3, 11);
    const iters = clamp(Math.round(Number(params.iterations ?? 1)), 1, 4);
    for (let it = 0; it < iters; it++) {
      if (method === 'erosion') mask = morphOp(mask, width, height, k, 'erode');
      else if (method === 'dilation') mask = morphOp(mask, width, height, k, 'dilate');
      else if (method === 'opening') mask = morphOp(morphOp(mask, width, height, k, 'erode'), width, height, k, 'dilate');
      else if (method === 'closing') mask = morphOp(morphOp(mask, width, height, k, 'dilate'), width, height, k, 'erode');
    }
  }

  return {
    raw: grayToRaw(mask, width, height),
    meta: { method, computedThreshold: computedT, kernelSize: Number(params.kernelSize ?? 3) },
  };
}

// --- 7. Color Processing ---
export async function applyColorProcessing(
  raw: RawImage,
  params: {
    mode?: string;
    redGain?: number;
    greenGain?: number;
    blueGain?: number;
    hueShift?: number;
    saturation?: number;
    valueScale?: number;
    includeChannels?: boolean;
  }
): Promise<{
  raw: RawImage;
  extraChannels?: { label: string; key: string; dataUrl: string }[];
  meta: Record<string, number | string | boolean>;
}> {
  const mode = params.mode || 'hsv-adjust';
  const rGain = clamp(Number(params.redGain ?? 1), 0, 2);
  const gGain = clamp(Number(params.greenGain ?? 1), 0, 2);
  const bGain = clamp(Number(params.blueGain ?? 1), 0, 2);
  const hueShift = clamp(Number(params.hueShift ?? 0), -180, 180);
  const satScale = clamp(Number(params.saturation ?? 1), 0, 2.5);
  const valScale = clamp(Number(params.valueScale ?? 1), 0.2, 2.0);

  const { width, height, data } = raw;
  const out = new Uint8Array(data.length);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (mode === 'grayscale') {
      const y = clampByte(0.299 * r + 0.587 * g + 0.114 * b);
      out[i] = y; out[i + 1] = y; out[i + 2] = y;
    } else if (mode === 'red') {
      out[i] = r; out[i + 1] = 0; out[i + 2] = 0;
    } else if (mode === 'green') {
      out[i] = 0; out[i + 1] = g; out[i + 2] = 0;
    } else if (mode === 'blue') {
      out[i] = 0; out[i + 1] = 0; out[i + 2] = b;
    } else if (mode === 'hue') {
      const [h] = rgbToHsv(r, g, b);
      const hv = clampByte((h / 360) * 255);
      out[i] = hv; out[i + 1] = hv; out[i + 2] = hv;
    } else if (mode === 'saturation') {
      const [, s] = rgbToHsv(r, g, b);
      const sv = clampByte(s * 255);
      out[i] = sv; out[i + 1] = sv; out[i + 2] = sv;
    } else if (mode === 'value') {
      const [, , v] = rgbToHsv(r, g, b);
      const vv = clampByte(v * 255);
      out[i] = vv; out[i + 1] = vv; out[i + 2] = vv;
    } else {
      const rr = clampByte(r * rGain);
      const gg = clampByte(g * gGain);
      const bb = clampByte(b * bGain);
      const [h, s, v] = rgbToHsv(rr, gg, bb);
      const [nr, ng, nb] = hsvToRgb(h + hueShift, clamp(s * satScale, 0, 1), clamp(v * valScale, 0, 1));
      out[i] = nr; out[i + 1] = ng; out[i + 2] = nb;
    }
    out[i + 3] = data[i + 3];
  }

  let extraChannels: { label: string; key: string; dataUrl: string }[] | undefined;
  if (params.includeChannels) {
    // Generate compact 320px previews of R, G, B, H, S, V channels
    const thumbScale = Math.min(1, 320 / Math.max(width, height));
    const tw = Math.max(1, Math.round(width * thumbScale));
    const th = Math.max(1, Math.round(height * thumbScale));
    const thumbBuf = await sharp(Buffer.from(data), { raw: { width, height, channels: 4 } })
      .resize(tw, th)
      .raw()
      .toBuffer();

    const makeChan = async (key: string, label: string, fn: (r: number, g: number, b: number) => [number, number, number]) => {
      const cBuf = Buffer.alloc(tw * th * 4);
      for (let i = 0; i < thumbBuf.length; i += 4) {
        const [nr, ng, nb] = fn(thumbBuf[i], thumbBuf[i + 1], thumbBuf[i + 2]);
        cBuf[i] = nr; cBuf[i + 1] = ng; cBuf[i + 2] = nb; cBuf[i + 3] = 255;
      }
      const png = await sharp(cBuf, { raw: { width: tw, height: th, channels: 4 } }).png().toBuffer();
      return { key, label, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
    };

    extraChannels = await Promise.all([
      makeChan('red', 'Red Channel (R)', (r) => [r, 0, 0]),
      makeChan('green', 'Green Channel (G)', (_r, g) => [0, g, 0]),
      makeChan('blue', 'Blue Channel (B)', (_r, _g, b) => [0, 0, b]),
      makeChan('hue', 'Hue (H)', (r, g, b) => {
        const [h] = rgbToHsv(r, g, b);
        const v = clampByte((h / 360) * 255);
        return [v, v, v];
      }),
      makeChan('saturation', 'Saturation (S)', (r, g, b) => {
        const [, s] = rgbToHsv(r, g, b);
        const v = clampByte(s * 255);
        return [v, v, v];
      }),
      makeChan('value', 'Value / Luminance (V)', (r, g, b) => {
        const [, , v] = rgbToHsv(r, g, b);
        const bv = clampByte(v * 255);
        return [bv, bv, bv];
      }),
    ]);
  }

  return {
    raw: { data: out, width, height, channels: 4 },
    extraChannels,
    meta: { mode, redGain: rGain, greenGain: gGain, blueGain: bGain, hueShift, saturation: satScale, valueScale: valScale },
  };
}

// --- 8. Geometric Transformations ---
export async function applyTransform(
  buffer: Buffer,
  params: {
    rotate?: number;
    flipH?: boolean;
    flipV?: boolean;
    resizeWidth?: number;
    resizeHeight?: number;
    maintainAspect?: boolean;
    interpolation?: 'nearest' | 'bilinear' | 'bicubic';
    cropX?: number;
    cropY?: number;
    cropW?: number;
    cropH?: number;
  }
): Promise<{ raw: RawImage; meta: Record<string, number | string | boolean> }> {
  // Reject decompression bombs before allocating a full raw frame:
  // transform works at full resolution, so cap input at 25 MP
  // (~100 MB raw RGBA worst case) instead of the generic 50 MP.
  const meta = await sharp(buffer, { limitInputPixels: 25_000_000 }).metadata();
  if (!meta.width || !meta.height || meta.width * meta.height > 25_000_000) {
    throw new Error('Image dimensions are too large for transformations (max 25 megapixels).');
  }
  // Decode once (EXIF orientation applied) and run the geometric pipeline
  // on raw pixels — avoids a full encode + second decode of the image.
  const oriented = await sharp(buffer, { limitInputPixels: 25_000_000 })
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const bw = oriented.info.width;
  const bh = oriented.info.height;

  let pipe = sharp(oriented.data, {
    raw: { width: bw, height: bh, channels: 4 },
  });

  // Crop (in pixel coordinates, strictly clamped)
  if (params.cropW && params.cropH && params.cropW > 0 && params.cropH > 0) {
    const left = clamp(Math.round(Number(params.cropX ?? 0)), 0, bw - 1);
    const top = clamp(Math.round(Number(params.cropY ?? 0)), 0, bh - 1);
    const width = clamp(Math.round(Number(params.cropW)), 1, bw - left);
    const height = clamp(Math.round(Number(params.cropH)), 1, bh - top);
    pipe = pipe.extract({ left, top, width, height });
  }

  if (params.flipH) pipe = pipe.flop();
  if (params.flipV) pipe = pipe.flip();

  const angle = Number(params.rotate ?? 0);
  if (angle !== 0 && Number.isFinite(angle)) {
    pipe = pipe.rotate(angle, { background: { r: 255, g: 255, b: 255, alpha: 0 } });
  }

  // Resize with explicit interpolation kernel
  const interp = params.interpolation || 'bicubic';
  const kernelMap: Record<string, keyof KernelEnum> = {
    nearest: 'nearest',
    bilinear: 'linear',
    bicubic: 'cubic',
  };
  let rw = params.resizeWidth ? clamp(Math.round(Number(params.resizeWidth)), 16, 4096) : undefined;
  let rh = params.resizeHeight ? clamp(Math.round(Number(params.resizeHeight)), 16, 4096) : undefined;
  // Guard: resize dims identical to the source are the UI's unchanged default,
  // not a request to squeeze a rotated image back into the original box.
  const swapsAxes = ((Math.round(angle) % 180) + 180) % 180 === 90;
  if (swapsAxes && rw === bw && rh === bh) {
    rw = undefined;
    rh = undefined;
  }
  if (rw && rh && rw * rh > 16_777_216) {
    throw new Error('Resize dimensions are too large (max 16.7 megapixels output).');
  }
  if (rw || rh) {
    pipe = pipe.resize(rw, rh, {
      fit: params.maintainAspect === false ? 'fill' : 'inside',
      kernel: kernelMap[interp] || 'cubic',
    });
  }

  const { data, info } = await pipe.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    raw: { data: new Uint8Array(data), width: info.width, height: info.height, channels: 4 },
    meta: {
      rotate: angle,
      flipH: Boolean(params.flipH),
      flipV: Boolean(params.flipV),
      interpolation: interp,
      width: info.width,
      height: info.height,
    },
  };
}

const INLINE_PREVIEW_BYTE_LIMIT = 420 * 1024; // 420 KB raw threshold

async function encodeCompactPreview(
  raw: RawImage,
  fullBuf: Buffer,
  fullFormat: OutputFormat
): Promise<string> {
  if (fullBuf.length <= INLINE_PREVIEW_BYTE_LIMIT) {
    const mime = fullFormat === 'jpeg' ? 'image/jpeg' : fullFormat === 'webp' ? 'image/webp' : 'image/png';
    return `data:${mime};base64,${fullBuf.toString('base64')}`;
  }
  const previewBuf = await sharp(Buffer.from(raw.data), {
    raw: { width: raw.width, height: raw.height, channels: 4 },
  })
    .resize(1280, 1280, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
  return `data:image/webp;base64,${previewBuf.toString('base64')}`;
}

async function encodeCompactGrayPreview(raw: RawImage): Promise<string> {
  const buf = await sharp(Buffer.from(raw.data), {
    raw: { width: raw.width, height: raw.height, channels: 4 },
  })
    .resize(960, 960, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#000000' })
    .jpeg({ quality: 80 })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

// --- Pipeline Wrapper ---
export async function executeImagePipeline(
  buffer: Buffer,
  outputFormat: OutputFormat,
  jpegQuality: number,
  worker: (raw: RawImage, origBuffer: Buffer) => Promise<{
    raw: RawImage;
    grayscaleRaw?: RawImage;
    extraChannels?: { label: string; key: string; dataUrl: string }[];
    meta: Record<string, number | string | boolean>;
  }>,
  capDim = MAX_PROCESSING_DIM
): Promise<ProcessResult & { fullBuffer: Buffer; fullMime: string }> {
  const start = performance.now();
  const { raw: originalRaw, originalInfo } = await decodeImage(buffer, capDim);
  const originalHistogram = computeHistogram(originalRaw);

  const result = await worker(originalRaw, buffer);
  const processedHistogram = computeHistogram(result.raw);
  const metrics = computeQualityMetrics(originalRaw, result.raw);

  const encoded = await encodeRaw(result.raw, outputFormat, jpegQuality);
  const fullMime =
    encoded.info.format === 'jpeg'
      ? 'image/jpeg'
      : encoded.info.format === 'webp'
      ? 'image/webp'
      : 'image/png';
  const previewDataUrl = await encodeCompactPreview(result.raw, encoded.buffer, encoded.info.format as OutputFormat);

  let grayscaleDataUrl: string | undefined;
  if (result.grayscaleRaw) {
    grayscaleDataUrl = await encodeCompactGrayPreview(result.grayscaleRaw);
  }

  return {
    imageDataUrl: previewDataUrl,
    fullBuffer: encoded.buffer,
    fullMime,
    grayscaleDataUrl,
    extraChannels: result.extraChannels,
    outputInfo: encoded.info,
    originalInfo,
    originalHistogram,
    processedHistogram,
    metrics,
    processingMs: Number((performance.now() - start).toFixed(1)),
    metadata: result.meta,
  };
}
