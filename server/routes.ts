import express, { type Request, type Response } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import JSZip from 'jszip';
import sharp from 'sharp';
import path from 'path';
import fs from 'fs';
import { requireFirebaseAuth, type AuthenticatedRequest } from './auth.ts';
import { getArtifactForOwner, saveArtifact } from './artifactStore.ts';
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
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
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
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 12 },
  fileFilter: (_req, file, cb) => {
    if (isAllowedUpload(file)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type in batch. Upload JPEG, PNG, or WebP images.'));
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
    res.json({ status: 'ok', service: 'dies-image-engine', timestamp: new Date().toISOString() });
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
  router.post('/images/inspect', upload.single('image'), async (req: AuthenticatedRequest, res: Response) => {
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
  router.post('/enhancement/apply', optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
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
  router.post('/histogram/apply', optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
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
  router.post('/denoising/apply', optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sourceBuffer = resolveSourceBuffer(req, res);
      if (!sourceBuffer) return;
      const params = parseParams(req.body.params);
      const format = parseOutputFormat(req.body.outputFormat);
      const quality = parseQuality(req.body.jpegQuality);
      const kSize = Number(params.kernelSize ?? 5);
      // Cap heavier spatial/patch methods slightly for sub-second interactive latency
      const capDim =
        params.method === 'nlm'
          ? 560
          : params.method === 'bilateral' && kSize >= 7
          ? 960
          : 1200;

      const result = await executeImagePipeline(
        sourceBuffer,
        format,
        quality,
        async (raw) => applyDenoising(raw, params),
        capDim
      );
      respondWithArtifact(req, res, result, 'denoised');
    } catch (err) {
      safeError(res, err);
    }
  });

  // Image Sharpening (Laplacian, Unsharp Mask, High-Pass, Edge Enhancement)
  router.post('/sharpening/apply', optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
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
  router.post('/edge-detection/apply', optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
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
  router.post('/segmentation/apply', optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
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
  router.post('/color/apply', optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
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
  router.post('/transform/apply', optionalUpload(upload.single('image')), async (req: AuthenticatedRequest, res: Response) => {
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
  router.post('/batch/process', batchUpload.array('images', 12), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files || files.length === 0) {
        res.status(400).json({ error: 'Please upload at least one image for batch processing.' });
        return;
      }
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
            error: err instanceof Error ? err.message : 'Processing failed.',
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
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'File exceeds maximum allowed size (12 MB).'
          : err.code === 'LIMIT_FILE_COUNT'
          ? 'Maximum 12 files allowed per batch.'
          : 'Upload validation failed.';
      res.status(400).json({ error: msg });
      return;
    }
    safeError(res, err);
  });

  return router;
}
