import crypto from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline as streamPipeline } from 'node:stream/promises';
import sharp from 'sharp';
import type { Metadata, Sharp } from 'sharp';

export type CompressionFormat = 'jpeg' | 'png' | 'webp' | 'avif';
export type CompressionMethod = 'lossy' | 'lossless';
export type CompressionMode = 'quality' | 'target-size' | 'reduction';

export interface CompressionOptions {
  method: CompressionMethod;
  mode: CompressionMode;
  format: CompressionFormat;
  quality: number;
  targetBytes?: number;
  reductionPercent?: number;
  preserveDimensions: boolean;
  width?: number;
  height?: number;
  maintainAspectRatio: boolean;
  preserveMetadata: boolean;
}

export interface CompressionOutput {
  buffer: Buffer;
  original: {
    width: number;
    height: number;
    format: string;
    sizeBytes: number;
  };
  output: {
    width: number;
    height: number;
    format: CompressionFormat;
    sizeBytes: number;
  };
  quality: number | null;
  targetBytes?: number;
  attempts: number;
  processingMs: number;
}

const MAX_INPUT_PIXELS = 100_000_000;
const MAX_OUTPUT_BYTES = 70 * 1024 * 1024;
const MAX_OUTPUT_DIMENSION = 20_000;
const MAX_TARGET_ATTEMPTS = 10;

async function removeTemporaryOutput(filePath: string): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await fs.unlink(filePath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return;
      if ((code !== 'EBUSY' && code !== 'EPERM') || attempt === 5) {
        console.error('[COMPRESSION CLEANUP] Temporary output could not be removed.');
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
  }
}

function orientedDimensions(width: number, height: number, orientation?: number) {
  return orientation !== undefined && [5, 6, 7, 8].includes(orientation)
    ? { width: height, height: width }
    : { width, height };
}

function validateOptions(options: CompressionOptions): void {
  if (options.method !== 'lossy' && options.method !== 'lossless') {
    throw new Error('Choose a supported compression method.');
  }
  if (!['quality', 'target-size', 'reduction'].includes(options.mode)) {
    throw new Error('Choose a supported compression mode.');
  }
  if (!['jpeg', 'png', 'webp', 'avif'].includes(options.format)) {
    throw new Error('Choose a supported output format.');
  }
  if (options.method === 'lossless' && !['png', 'webp'].includes(options.format)) {
    throw new Error('Lossless compression is available for PNG and WebP.');
  }
  if (options.method === 'lossy' && options.format === 'png') {
    throw new Error('PNG is a lossless format. Choose JPEG, WebP, or AVIF for lossy compression.');
  }
  if (!Number.isInteger(options.quality) || options.quality < 0 || options.quality > 100) {
    throw new Error('Quality must be a whole number between 0 and 100.');
  }
  if (
    options.mode === 'target-size' &&
    (!options.targetBytes || !Number.isSafeInteger(options.targetBytes) || options.targetBytes < 1)
  ) {
    throw new Error('A valid target file size is required.');
  }
  if (
    options.mode === 'reduction' &&
    (!Number.isInteger(options.reductionPercent) ||
      (options.reductionPercent as number) < 1 ||
      (options.reductionPercent as number) > 99)
  ) {
    throw new Error('Percentage reduction must be a whole number between 1 and 99.');
  }
  if (!options.preserveDimensions) {
    const width = options.width;
    const height = options.height;
    if (!width && !height) {
      throw new Error('Enter a custom width or height, or preserve the original dimensions.');
    }
    if (
      [width, height].some(
        (dimension) =>
          dimension !== undefined &&
          (!Number.isInteger(dimension) || dimension < 1 || dimension > MAX_OUTPUT_DIMENSION)
      )
    ) {
      throw new Error(`Custom dimensions must be between 1 and ${MAX_OUTPUT_DIMENSION} pixels.`);
    }
    if (
      width !== undefined &&
      height !== undefined &&
      width * height > MAX_INPUT_PIXELS
    ) {
      throw new Error('Custom dimensions exceed the maximum supported pixel count.');
    }
  }
}

function makePipeline(
  options: CompressionOptions,
  quality: number
): Sharp {
  let pipeline = sharp({
    limitInputPixels: MAX_INPUT_PIXELS,
    failOn: 'warning',
  }).rotate();

  if (!options.preserveDimensions) {
    const width = options.width || undefined;
    const height = options.height || undefined;
    if (width || height) {
      pipeline = pipeline.resize(width, height, {
        fit: options.maintainAspectRatio ? 'inside' : 'fill',
        withoutEnlargement: options.maintainAspectRatio,
      });
    }
  }

  if (options.preserveMetadata) {
    pipeline = pipeline.keepMetadata();
  }

  if (options.method === 'lossless') {
    if (options.format === 'png') {
      return pipeline.png({ compressionLevel: 9, adaptiveFiltering: true });
    }
    return pipeline.webp({ lossless: true, effort: 6 });
  }

  if (options.format === 'jpeg') {
    return pipeline
      .flatten({ background: '#ffffff' })
      .jpeg({ quality, mozjpeg: true, progressive: true });
  }
  if (options.format === 'webp') {
    return pipeline.webp({ quality, effort: 5 });
  }
  return pipeline.avif({ quality, effort: 5 });
}

export async function compressImageFile(
  inputPath: string,
  options: CompressionOptions
): Promise<CompressionOutput> {
  validateOptions(options);
  const startedAt = performance.now();
  const input = sharp({
    limitInputPixels: MAX_INPUT_PIXELS,
    failOn: 'warning',
  });
  const inputStream = createReadStream(inputPath);
  let metadata: Metadata;
  try {
    inputStream.on('error', (err) => input.emit('error', err));
    inputStream.pipe(input);
    metadata = await input.metadata();
  } finally {
    input.destroy();
    inputStream.destroy();
  }

  if (!metadata.width || !metadata.height || !metadata.format) {
    throw new Error('Unable to read image dimensions or format.');
  }
  if (!['jpeg', 'png', 'webp'].includes(metadata.format)) {
    throw new Error('Unsupported or invalid image format. Upload JPEG, PNG, or WebP.');
  }
  if ((metadata.pages ?? 1) > 1) {
    throw new Error('Animated images are not supported. Upload a single-frame image.');
  }

  const originalDimensions = orientedDimensions(metadata.width, metadata.height, metadata.orientation);
  const originalSizeBytes = (await fs.stat(inputPath)).size;
  const targetBytes = options.mode === 'reduction'
    ? Math.max(1, Math.round(originalSizeBytes * (1 - (options.reductionPercent as number) / 100)))
    : options.targetBytes;
  let best: { path: string; sizeBytes: number; quality: number | null } | null = null;
  let attempts = 0;

  const encode = async (quality: number): Promise<{ path: string; sizeBytes: number }> => {
    attempts += 1;
    const outputPath = path.join(path.dirname(inputPath), `dies-output-${crypto.randomUUID()}`);
    try {
      await streamPipeline(
        createReadStream(inputPath),
        makePipeline(options, quality),
        createWriteStream(outputPath)
      );
      const sizeBytes = (await fs.stat(outputPath)).size;
      if (sizeBytes === 0 || sizeBytes > MAX_OUTPUT_BYTES) {
        throw new Error('The compressed output exceeds the 70 MB per-image limit.');
      }
      return { path: outputPath, sizeBytes };
    } catch (err) {
      await removeTemporaryOutput(outputPath);
      throw err;
    }
  };

  const keepCloserCandidate = async (candidate: { path: string; sizeBytes: number }, quality: number | null) => {
    if (!best || Math.abs(candidate.sizeBytes - (targetBytes || 0)) < Math.abs(best.sizeBytes - (targetBytes || 0))) {
      if (best) await removeTemporaryOutput(best.path);
      best = { ...candidate, quality };
    } else {
      await removeTemporaryOutput(candidate.path);
    }
  };

  try {
    if (options.method === 'lossless' || options.mode === 'quality') {
      const quality = options.method === 'lossless' ? null : options.quality;
      const candidate = await encode(quality === null ? 100 : Math.max(1, quality));
      best = { ...candidate, quality };
    } else {
      const target = targetBytes as number;
      let low = 1;
      let high = 100;
      while (attempts < MAX_TARGET_ATTEMPTS && low <= high) {
        const quality = Math.floor((low + high) / 2);
        const candidate = await encode(quality);
        const candidateSize = candidate.sizeBytes;
        await keepCloserCandidate(candidate, quality);
        if (candidateSize === target) break;
        if (candidateSize > target) {
          high = quality - 1;
        } else {
          low = quality + 1;
        }
      }
    }

    if (!best?.sizeBytes) {
      throw new Error('Image encoding did not produce a valid output file.');
    }

    const buffer = await fs.readFile(best.path);
    const outputMetadata = await sharp(buffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'warning',
    }).metadata();
    const expectedOutputFormat = options.format === 'avif' ? 'heif' : options.format;
    if (!outputMetadata.width || !outputMetadata.height || outputMetadata.format !== expectedOutputFormat) {
      throw new Error('Image encoding did not produce a valid output file.');
    }

    return {
      buffer,
      original: {
        ...originalDimensions,
        format: metadata.format,
        sizeBytes: originalSizeBytes,
      },
      output: {
        width: outputMetadata.width,
        height: outputMetadata.height,
        format: options.format,
        sizeBytes: best.sizeBytes,
      },
      quality: best.quality,
      targetBytes,
      attempts,
      processingMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    if (best) {
      await removeTemporaryOutput(best.path);
    }
  }
}

export async function supportsAvifEncoding(): Promise<boolean> {
  if (!sharp.format.heif?.output.buffer) return false;
  try {
    await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 3,
        background: '#ffffff',
      },
    })
      .avif({ quality: 50 })
      .toBuffer();
    return true;
  } catch {
    return false;
  }
}
