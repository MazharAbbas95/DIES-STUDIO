import express, { type Request, type Response } from 'express';
import multer from 'multer';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import JSZip from 'jszip';
import sharp from 'sharp';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { createReadStream } from 'fs';
import { requireFirebaseAuth, type AuthenticatedRequest } from './auth.ts';
import { enforceFilePlan, operationGuard, processingConcurrencyGuard } from './planGuard.ts';
import { getArtifactForOwner, saveArtifact } from './artifactStore.ts';
import {
  compressImageFile,
  supportsAvifEncoding,
  type CompressionFormat,
  type CompressionMethod,
  type CompressionMode,
  type CompressionOptions,
} from './compression.ts';
import {
  applyColorProcessing,
  applyDenoising,
  applyEdgeDetection,
  applyEnhancement,
  applyHistogram,
  applySegmentation,
  applySharpening,
  applyTransform,
  computeHistogram,
  decodeImage,
  executeImagePipeline,
  validateImageBuffer,
  type OutputFormat,
  type ProcessResult,
} from './imageEngine.ts';

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB
const MAX_COMPRESSION_FILE_BYTES = 50 * 1024 * 1024;
const MAX_COMPRESSION_BATCH_BYTES = 100 * 1024 * 1024;
const MAX_COMPRESSION_OUTPUT_BYTES = 70 * 1024 * 1024;
const MAX_COMPRESSION_FILES = 10;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXT = /\.(jpe?g|png|webp)$/i;

function isAllowedUpload(file: Express.Multer.File): boolean {
  const mime = (file.mimetype || '').toLowerCase();
  if (ALLOWED_MIME.has(mime)) return true;
  if (!mime || mime === 'application/octet-stream') {
    return ALLOWED_EXT.test(file.originalname || '');
  }
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10, fieldSize: 64 * 1024, parts: 12 },
  fileFilter: (_req, file, cb) => {
    if (isAllowedUpload(file)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Upload JPEG, PNG, or WebP images.'));
    }
  },
});

const batchUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 12, fields: 10, fieldSize: 64 * 1024, parts: 24 },
  fileFilter: (_req, file, cb) => {
    if (isAllowedUpload(file)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type in batch. Upload JPEG, PNG, or WebP images.'));
    }
  },
});

const compressionUpload = multer({
  storage: multer.diskStorage({
    destination: os.tmpdir(),
    filename: (_req, _file, cb) => cb(null, `dies-compression-${crypto.randomUUID()}`),
  }),
  limits: { fileSize: MAX_COMPRESSION_FILE_BYTES, files: MAX_COMPRESSION_FILES, fields: 20, fieldSize: 64 * 1024, parts: 32 },
  fileFilter: (_req, file, cb) => {
    if (isAllowedUpload(file)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Upload JPEG, PNG, or WebP images.'));
    }
  },
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many processing requests. Please wait a moment and try again.' },
});

function parseOutputFormat(val: unknown): OutputFormat {
  const s = String(val || 'png').toLowerCase();
  if (s === 'jpeg' || s === 'jpg') return 'jpeg';
  if (s === 'webp') return 'webp';
  return 'png';
}

function parseQuality(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 92;
  return Math.min(100, Math.max(50, Math.round(n)));
}

function parseParams(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function safeError(res: Response, err: unknown, status = 400): void {
  const msg = err instanceof Error ? err.message : 'Unable to process image.';
  if (status >= 500) {
    console.error('[API ERROR]', status, msg);
  }
  const clientSafe =
    msg.includes('Unsupported') ||
    msg.includes('empty') ||
    msg.includes('dimensions') ||
    msg.includes('signature') ||
    msg.includes('File too large') ||
    msg.includes('limit')
      ? msg
      : 'Image processing failed. Please verify the input image and parameters.';
  res.status(status).json({ error: clientSafe });
}

const UUID_RE = /^[a-f0-9-]{36}$/i;

function optionalUpload(mw: express.RequestHandler): express.RequestHandler {
  return (req, res, next) => {
    if (req.is('multipart/form-data')) {
      mw(req, res, next);
      return;
    }
    next();
  };
}

function resolveSourceBuffer(req: AuthenticatedRequest, res: Response): Buffer | null {
  if (req.file?.buffer) {
    return req.file.buffer;
  }
  const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : '';
  if (sourceId) {
    const uid = req.user?.uid;
    if (!uid || !UUID_RE.test(sourceId)) {
      res.status(410).json({ error: 'Source image expired. Re-uploading automatically.', code: 'SOURCE_EXPIRED' });
      return null;
    }
    const stored = getArtifactForOwner(sourceId, uid, 'source');
    if (!stored) {
      res.status(410).json({ error: 'Source image expired. Re-uploading automatically.', code: 'SOURCE_EXPIRED' });
      return null;
    }
    return stored.buffer;
  }
  res.status(400).json({ error: 'Image file is required.' });
  return null;
}

function getCompressionFiles(req: Request): Express.Multer.File[] {
  const files = (req as Request & { files?: Express.Multer.File[] }).files;
  return Array.isArray(files) ? files : [];
}

async function cleanupCompressionFiles(files: Express.Multer.File[]): Promise<void> {
  await Promise.all(
    files.map(async (file) => {
      try {
        await fs.promises.unlink(file.path);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.error('[COMPRESSION CLEANUP] Temporary upload could not be removed.');
        }
      }
    })
  );
}

function parseCompressionSettings(body: Record<string, unknown>, avifAvailable: boolean): CompressionOptions {
  const method = String(body.method || '') as CompressionMethod;
  const mode = String(body.mode || '') as CompressionMode;
  const format = String(body.outputFormat || '') as CompressionFormat;
  const parseDimension = (value: unknown): number | undefined => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = Number(value);
    if (!Number.isInteger(parsed)) throw new Error('Custom dimensions must be whole numbers.');
    return parsed;
  };
  const targetBytes = body.targetBytes === undefined || body.targetBytes === ''
    ? undefined
    : Number(body.targetBytes);
  const reductionPercent = body.reductionPercent === undefined || body.reductionPercent === ''
    ? undefined
    : Number(body.reductionPercent);
  const options: CompressionOptions = {
    method,
    mode,
    format,
    quality: Number(body.quality),
    targetBytes,
    reductionPercent,
    preserveDimensions: body.preserveDimensions === 'true',
    width: parseDimension(body.width),
    height: parseDimension(body.height),
    maintainAspectRatio: body.maintainAspectRatio === 'true',
    preserveMetadata: body.preserveMetadata === 'true',
  };
  if (format === 'avif' && !avifAvailable) {
    throw new Error('AVIF encoding is not available on this server. Choose JPEG, PNG, or WebP.');
  }
  if (targetBytes !== undefined && (!Number.isSafeInteger(targetBytes) || targetBytes < 1024 || targetBytes > MAX_COMPRESSION_FILE_BYTES)) {
    throw new Error('Target size must be between 1 KB and 50 MB.');
  }
  if (
    reductionPercent !== undefined &&
    (!Number.isInteger(reductionPercent) || reductionPercent < 1 || reductionPercent > 99)
  ) {
    throw new Error('Percentage reduction must be a whole number between 1 and 99.');
  }
  return options;
}

function compressionUploadSignature(filePath: string): string {
  const fd = fs.openSync(filePath, 'r');
  try {
    const signature = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, signature, 0, signature.length, 0);
    const bytes = signature.subarray(0, bytesRead);
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes.subarray(1, 4).toString('ascii') === 'PNG' &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'png';
    }
    if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
      return 'webp';
    }
    throw new Error('Unsupported or invalid image signature. Allowed formats: JPEG, PNG, WebP.');
  } finally {
    fs.closeSync(fd);
  }
}

function safeCompressionError(err: unknown): string {
  const message = err instanceof Error ? err.message : '';
  if (
    message.includes('Unsupported') ||
    message.includes('Animated') ||
    message.includes('dimensions') ||
    message.includes('Target size') ||
    message.includes('Quality') ||
    message.includes('Lossless') ||
    message.includes('PNG is a lossless') ||
    message.includes('custom width or height') ||
    message.includes('Custom dimensions') ||
    message.includes('AVIF encoding') ||
    message.includes('Percentage reduction') ||
    message.includes('maximum compressed output size') ||
    message.includes('compressed output exceeds the 70 MB') ||
    message.includes('valid target file size')
  ) {
    return message;
  }
  return 'This image could not be decoded or compressed with the selected settings.';
}

function respondWithArtifact(
  req: AuthenticatedRequest,
  res: Response,
  result: ProcessResult & { fullBuffer: Buffer; fullMime: string },
  prefix: string
): void {
  const { fullBuffer, fullMime, ...publicResult } = result;
  const uid = req.user?.uid;
  if (uid && fullBuffer?.length) {
    const ext = publicResult.outputInfo.format || 'png';
    publicResult.artifactId = saveArtifact(uid, fullBuffer, fullMime, `${prefix}.${ext}`, 'output');
  }
  res.json(publicResult);
}

export function createApiRouter() {
  const router = express.Router();
  router.use(apiLimiter);

  // Public health endpoint (no user data exposed)
  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'dies-image-engine', version: 'smart-enhance-v2', timestamp: new Date().toISOString() });
  });

  // Safe bundled sample image metadata (resolved from src/assets/images)
  router.get('/samples', (_req: Request, res: Response) => {
    const imgDir = path.resolve(process.cwd(), 'src/assets/images');
    if (!fs.existsSync(imgDir)) {
      res.json({ samples: [] });
      return;
    }
    const files = fs.readdirSync(imgDir).filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f));
    const labels: Record<string, { title: string; subtitle: string; recommended: string }> = {
      sample_portrait_studio: {
        title: 'Studio Portrait',
        subtitle: 'Balanced skin tones & soft gray backdrop',
        recommended: 'Enhancement & Denoising',
      },
      sample_architecture_detail: {
        title: 'Museum Facade',
        subtitle: 'Sharp diagonal lines & geometric grid',
        recommended: 'Edge Detection & Sharpening',
      },
      sample_lowlight_street: {
        title: 'Evening Street',
        subtitle: 'Deep shadows & warm lamp highlights',
        recommended: 'CLAHE & Gamma Correction',
      },
      sample_botanical_macro: {
        title: 'Botanical Macro',
        subtitle: 'High-contrast red & emerald channels',
        recommended: 'Color Channels & Otsu',
      },
    };
    const samples = files.map((filename) => {
      const key = Object.keys(labels).find((k) => filename.startsWith(k)) || '';
      const info = labels[key] || {
        title: filename.replace(/\.[^.]+$/, ''),
        subtitle: 'Bundled test image',
        recommended: 'Enhancement',
      };
      return {
        id: key || filename,
        filename,
        url: `/src/assets/images/${filename}`,
        ...info,
      };
    });
    res.json({ samples });
  });

  // --- Protected Image Processing Routes ---
  router.use(requireFirebaseAuth);

  // Per-user rate limit (the IP limiter above is shared behind NAT/proxies
  // and does not stop one account hammering heavy endpoints).
  router.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req) => (req as AuthenticatedRequest).user?.uid || ipKeyGenerator(req.ip || ''),
      message: { error: 'Too many requests from your account. Please wait a moment and try again.' },
    })
  );

  router.get('/compression/formats', async (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      formats: ['jpeg', 'png', 'webp', ...(await supportsAvifEncoding() ? ['avif'] : [])],
    });
  });

  router.post(
    '/compression/process',
    processingConcurrencyGuard,
    (req, res, next) => {
      const contentLength = Number(req.headers['content-length'] || 0);
      if (contentLength > MAX_COMPRESSION_BATCH_BYTES + 2 * 1024 * 1024) {
        res.status(413).json({ error: 'The batch upload exceeds the 100 MB total limit.' });
        return;
      }
      compressionUpload.array('images', MAX_COMPRESSION_FILES)(req, res, next);
    },
    async (req: AuthenticatedRequest, res: Response) => {
      const files = getCompressionFiles(req);
      try {
        if (files.length === 0) {
          res.status(400).json({ error: 'Please upload at least one image to compress.' });
          return;
        }
        if (files.reduce((total, file) => total + file.size, 0) > MAX_COMPRESSION_BATCH_BYTES) {
          res.status(413).json({ error: 'The batch upload exceeds the 100 MB total limit.' });
          return;
        }
        if (!(await enforceFilePlan(req, res, 'compression', files.length))) return;

        const avifAvailable = await supportsAvifEncoding();
        let options: CompressionOptions;
        try {
          options = parseCompressionSettings(req.body as Record<string, unknown>, avifAvailable);
        } catch (err) {
          res.status(400).json({ error: safeCompressionError(err) });
          return;
        }

        const usedNames = new Map<string, number>();
        const prepared: {
          filename: string;
          outputFilename: string;
          status: 'completed' | 'failed';
          artifactId?: string;
          error?: string;
          originalInfo?: { width: number; height: number; format: string; sizeBytes: number };
          outputInfo?: { width: number; height: number; format: CompressionFormat; sizeBytes: number };
          targetBytes?: number;
          reductionPercent?: number;
          bytesSaved?: number;
          targetReached?: boolean;
          quality?: number | null;
          attempts?: number;
          processingMs?: number;
          originalPreviewDataUrl?: string;
          previewDataUrl?: string;
          buffer?: Buffer;
        }[] = [];
        let outputBytes = 0;
        const zip = new JSZip();

        for (const file of files) {
          const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'image';
          try {
            compressionUploadSignature(file.path);
            const result = await compressImageFile(file.path, options);
            if (outputBytes + result.buffer.length > MAX_COMPRESSION_OUTPUT_BYTES) {
              throw new Error('This batch exceeds the maximum compressed output size. Remove files or compress a smaller batch.');
            }

            const baseName = safeName.replace(/\.[^.]+$/, '') || 'image';
            const candidateKey = `${baseName}.${options.format}`.toLowerCase();
            const count = (usedNames.get(candidateKey) || 0) + 1;
            usedNames.set(candidateKey, count);
            const outputFilename = count === 1
              ? `${baseName}.${options.format}`
              : `${baseName}_${count}.${options.format}`;
            const originalPreviewPipeline = sharp()
              .rotate()
              .resize(720, 720, { fit: 'inside', withoutEnlargement: true })
              .jpeg({ quality: 78 });
            const originalPreviewStream = createReadStream(file.path);
            originalPreviewStream.on('error', (err) => originalPreviewPipeline.emit('error', err));
            originalPreviewStream.pipe(originalPreviewPipeline);
            const originalPreview = await originalPreviewPipeline.toBuffer();
            const preview = await sharp(result.buffer)
              .resize(720, 720, { fit: 'inside', withoutEnlargement: true })
              .jpeg({ quality: 78 })
              .toBuffer();

            outputBytes += result.buffer.length;
            zip.file(outputFilename, result.buffer);
            const targetReached = options.mode === 'quality'
              ? undefined
              : result.buffer.length <= (result.targetBytes as number);
            prepared.push({
              filename: safeName,
              outputFilename,
              status: 'completed',
              originalInfo: result.original,
              outputInfo: result.output,
              targetBytes: result.targetBytes,
              reductionPercent: Number(((1 - result.buffer.length / result.original.sizeBytes) * 100).toFixed(2)),
              bytesSaved: result.original.sizeBytes - result.buffer.length,
              targetReached,
              quality: result.quality,
              attempts: result.attempts,
              processingMs: result.processingMs,
              originalPreviewDataUrl: `data:image/jpeg;base64,${originalPreview.toString('base64')}`,
              previewDataUrl: `data:image/jpeg;base64,${preview.toString('base64')}`,
              buffer: result.buffer,
            });
          } catch (err) {
            prepared.push({
              filename: safeName,
              outputFilename: '',
              status: 'failed',
              error: safeCompressionError(err),
            });
          }
        }

        const successful = prepared.filter((result) => result.status === 'completed');
        let zipArtifactId: string | null = null;
        if (successful.length > 0) {
          const uid = req.user?.uid;
          if (!uid) {
            throw new Error('Authenticated user is required to store compressed outputs.');
          }
          const archive = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
          zipArtifactId = saveArtifact(
            uid,
            archive,
            'application/zip',
            'dies_compressed_images.zip',
            'output'
          );
          for (const result of successful) {
            if (!result.buffer || !result.outputInfo) continue;
            result.outputInfo.sizeBytes = result.buffer.length;
            result.artifactId = saveArtifact(
              uid,
              result.buffer,
              result.outputInfo.format === 'jpeg' ? 'image/jpeg' : `image/${result.outputInfo.format}`,
              result.outputFilename,
              'output'
            );
            delete result.buffer;
          }
        }

        res.json({
          total: prepared.length,
          completed: successful.length,
          failed: prepared.length - successful.length,
          results: prepared,
          zipArtifactId,
        });
      } catch (err) {
        safeError(res, err, 500);
      } finally {
        await cleanupCompressionFiles(files);
      }
    }
  );

  // Download full-resolution processed image or batch ZIP owned by the signed-in user
  router.get('/artifacts/:id', (req: AuthenticatedRequest, res: Response) => {
    const uid = req.user?.uid;
    const rawId = String(req.params.id || '');
    if (!uid || !UUID_RE.test(rawId)) {
      res.status(404).json({ error: 'Processed file not found or expired.' });
      return;
    }
    const artifact = getArtifactForOwner(rawId, uid, 'output');
    if (!artifact) {
      res.status(404).json({ error: 'Processed file not found or expired. Re-run the operation to regenerate it.' });
      return;
    }
    res.setHeader('Content-Type', artifact.contentType);
    res.setHeader('Content-Length', String(artifact.buffer.length));
    res.setHeader('Content-Disposition', `attachment; filename="${artifact.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(artifact.buffer);
  });

  // Inspect & validate uploaded image, returning metadata, histograms, and cached sourceId
  router.post('/images/inspect', processingConcurrencyGuard, upload.single('image'), async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.file?.buffer) {
        res.status(400).json({ error: 'Please upload an image file.' });
        return;
      }
      const { raw, originalInfo } = await decodeImage(req.file.buffer);
      const histogram = computeHistogram(raw);
      const sourceId = req.user?.uid
        ? saveArtifact(
            req.user.uid,
            req.file.buffer,
            req.file.mimetype || `image/${originalInfo.format || 'png'}`,
            req.file.originalname || `source.${originalInfo.format || 'png'}`,
            'source'
          )
        : undefined;
      res.json({
        info: originalInfo,
        sourceId,
        previewWidth: raw.width,
        previewHeight: raw.height,
        previewDataUrl: '',
        histogram,
      });
    } catch (err) {
      safeError(res, err);
    }
  });

  // Unified enhancement endpoint + presets
  router.post('/enhancement/apply', processingConcurrencyGuard, operationGuard(1), optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);

      const result = await executeImagePipeline(sourceBuffer, format, quality, async (raw) => {
        return applyEnhancement(raw, params);
      });
      respondWithArtifact(req, res, result, 'enhanced');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Histogram Processing (Equalization, AHE, CLAHE, Contrast Stretching)
  router.post('/histogram/apply', processingConcurrencyGuard, operationGuard(1), optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);

      const result = await executeImagePipeline(sourceBuffer, format, quality, async (raw) => {
        return applyHistogram(raw, params);
      });
      respondWithArtifact(req, res, result, 'histogram');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Noise Reduction (Gaussian, Median, Bilateral, Non-Local Means)
  router.post('/denoising/apply', processingConcurrencyGuard, operationGuard(1), optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);
      // No method-specific downscaling: NLM previously capped output at 560px
      // wide without warning. All denoising methods now use the standard
      // pipeline cap (1600px) like every other module.
      const result = await executeImagePipeline(sourceBuffer, format, quality, async (raw) =>
        applyDenoising(raw, params)
      );
      respondWithArtifact(req, res, result, 'denoised');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Image Sharpening (Laplacian, Unsharp Mask, High-Pass, Edge Enhancement)
  router.post('/sharpening/apply', processingConcurrencyGuard, operationGuard(1), optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);

      const result = await executeImagePipeline(sourceBuffer, format, quality, async (raw) => {
        return applySharpening(raw, params);
      });
      respondWithArtifact(req, res, result, 'sharpened');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Edge Detection (Sobel, Prewitt, Roberts Cross, Canny)
  router.post('/edge-detection/apply', processingConcurrencyGuard, operationGuard(1), optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);

      const result = await executeImagePipeline(sourceBuffer, format, quality, async (raw) => {
        return applyEdgeDetection(raw, params);
      });
      respondWithArtifact(req, res, result, 'edges');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Segmentation & Morphological Ops
  router.post('/segmentation/apply', processingConcurrencyGuard, operationGuard(1), optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);

      const result = await executeImagePipeline(sourceBuffer, format, quality, async (raw) => {
        return applySegmentation(raw, params);
      });
      respondWithArtifact(req, res, result, 'segmented');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Color Processing & Channel Separation
  router.post('/color/apply', processingConcurrencyGuard, operationGuard(1), optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);

      const result = await executeImagePipeline(sourceBuffer, format, quality, async (raw) => {
        return applyColorProcessing(raw, params);
      });
      respondWithArtifact(req, res, result, 'color');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Geometric Transformations (Rotate, Flip, Crop, Resize w/ interpolation)
  router.post('/transform/apply', processingConcurrencyGuard, operationGuard(1), optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);

      const result = await executeImagePipeline(sourceBuffer, format, quality, async (_raw, origBuffer) => {
        return applyTransform(origBuffer, params);
      });
      respondWithArtifact(req, res, result, 'transformed');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Full-reference Image Analysis Metrics between uploaded original & reference/processed
  router.post(
    '/analysis/metrics',
    processingConcurrencyGuard,
    operationGuard(1),
    upload.fields([
      { name: 'reference', maxCount: 1 },
      { name: 'target', maxCount: 1 },
    ]),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const files = req.files as { [key: string]: Express.Multer.File[] } | undefined;
        const refFile = files?.reference?.[0];
        const targetFile = files?.target?.[0];
        if (!refFile?.buffer || !targetFile?.buffer) {
          res.status(400).json({ error: 'Both reference and target images are required for full-reference metrics.' });
          return;
        }
        const { raw: refRaw, originalInfo: refInfo } = await decodeImage(refFile.buffer);
        const { raw: targetRaw, originalInfo: targetInfo } = await decodeImage(targetFile.buffer);

        const refHist = computeHistogram(refRaw);
        const targetHist = computeHistogram(targetRaw);

        // Ensure same dimensions notice
        const { computeQualityMetrics } = await import('./imageEngine.ts');
        const metrics = computeQualityMetrics(refRaw, targetRaw);

        res.json({
          referenceInfo: refInfo,
          targetInfo: targetInfo,
          referenceHistogram: refHist,
          targetHistogram: targetHist,
          metrics,
        });
      } catch (err) {
        safeError(res, err);
      }
    }
  );

  // Batch Processing returning per-image metadata and base64 ZIP archive
  router.post('/batch/process', processingConcurrencyGuard, batchUpload.array('images', 12), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files || files.length === 0) {
        res.status(400).json({ error: 'Please upload at least one image for batch processing.' });
        return;
      }
      if (!(await enforceFilePlan(req, res, 'batch', files.length))) return;
      const moduleName = String(req.body.module || 'enhancement');
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);

      const zip = new JSZip();
      const results: {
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
      }[] = [];

      const usedNames = new Map<string, number>();

      for (const file of files) {
        const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'image';
        const baseName = safeName.replace(/\.[^.]+$/, '');
        const candidateKey = `${baseName}_${moduleName}.${format}`.toLowerCase();
        const count = (usedNames.get(candidateKey) || 0) + 1;
        usedNames.set(candidateKey, count);
        const outName = count === 1 ? `${baseName}_${moduleName}.${format}` : `${baseName}_${moduleName}_${count}.${format}`;

        try {
          validateImageBuffer(file.buffer);
          const proc = await executeImagePipeline(
            file.buffer,
            format,
            quality,
            async (raw, buf) => {
              if (moduleName === 'histogram') return applyHistogram(raw, params);
              if (moduleName === 'denoising') return applyDenoising(raw, params);
              if (moduleName === 'sharpening') return applySharpening(raw, params);
              if (moduleName === 'edge') return applyEdgeDetection(raw, params);
              if (moduleName === 'segmentation') return applySegmentation(raw, params);
              if (moduleName === 'color') return applyColorProcessing(raw, params);
              if (moduleName === 'transform') return applyTransform(buf, params);
              return applyEnhancement(raw, params);
            },
            moduleName === 'denoising' && params.method === 'nlm' ? 520 : 960
          );

          const fullBuf = proc.fullBuffer;
          if (!fullBuf?.length) {
            throw new Error('Failed to encode processed image.');
          }
          zip.file(outName, fullBuf);

          // Compact JPEG thumbnail preview so JSON response stays small (full output is inside zipArtifactId)
          let previewDataUrl: string | undefined;
          try {
            const thumbBuf = await sharp(fullBuf)
              .resize(240, 240, { fit: 'inside', withoutEnlargement: true })
              .flatten({ background: '#ffffff' })
              .jpeg({ quality: 72 })
              .toBuffer();
            previewDataUrl = `data:image/jpeg;base64,${thumbBuf.toString('base64')}`;
          } catch {
            previewDataUrl = undefined;
          }

          results.push({
            filename: safeName,
            outputFilename: outName,
            status: 'completed',
            width: proc.outputInfo.width,
            height: proc.outputInfo.height,
            processingMs: proc.processingMs,
            psnr: proc.metrics.psnr,
            ssim: proc.metrics.ssim,
            previewDataUrl,
          });
        } catch (err) {
          results.push({
            filename: safeName,
            outputFilename: outName,
            status: 'failed',
            error: 'Processing failed for this image. Please verify the input image and parameters.',
          });
        }
      }

      const successCount = results.filter((r) => r.status === 'completed').length;
      let zipArtifactId: string | null = null;
      if (successCount > 0 && req.user?.uid) {
        const zipBuffer = await zip.generateAsync({
          type: 'nodebuffer',
          compression: 'DEFLATE',
          compressionOptions: { level: 5 },
        });
        zipArtifactId = saveArtifact(
          req.user.uid,
          zipBuffer,
          'application/zip',
          `dies_batch_${moduleName}.zip`,
          'output'
        );
      }

      res.json({
        total: results.length,
        completed: successCount,
        failed: results.length - successCount,
        results,
        zipArtifactId,
        zipDataUrl: null,
      });
    } catch (err) {
      safeError(res, err);
    }
  });

  // Explicit JSON 404 for unknown API endpoints (never fall through to SPA HTML)
  router.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Multer error handler scoped to API router
  router.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      const isCompression = _req.path.startsWith('/compression/');
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? isCompression ? 'Each compression upload must be 50 MB or smaller.' : 'File exceeds maximum allowed size (12 MB).'
          : err.code === 'LIMIT_FILE_COUNT'
          ? isCompression ? `A maximum of ${MAX_COMPRESSION_FILES} images can be compressed at once.` : 'Maximum 12 files allowed per batch.'
          : 'Upload validation failed.';
      void cleanupCompressionFiles(getCompressionFiles(_req));
      res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: msg });
      return;
    }
    void cleanupCompressionFiles(getCompressionFiles(_req));
    safeError(res, err);
  });

  return router;
}
