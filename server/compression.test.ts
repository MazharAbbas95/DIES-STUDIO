import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline as streamPipeline } from 'node:stream/promises';
import sharp from 'sharp';
import { test } from 'node:test';
import { compressImageFile, supportsAvifEncoding, type CompressionOptions } from './compression.ts';

async function createFixture(
  t: import('node:test').TestContext,
  width = 128,
  height = 128
) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dies-compression-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const inputPath = path.join(directory, 'input.png');
  const pixels = Buffer.alloc(width * height * 3);
  let state = 0x12345678;
  for (let index = 0; index < pixels.length; index += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    pixels[index] = state >>> 24;
  }
  await streamPipeline(
    sharp(pixels, { raw: { width, height, channels: 3 } }).png(),
    createWriteStream(inputPath)
  );
  return { inputPath, inputSize: (await fs.stat(inputPath)).size };
}

function options(overrides: Partial<CompressionOptions> = {}): CompressionOptions {
  return {
    method: 'lossy',
    mode: 'quality',
    format: 'webp',
    quality: 72,
    preserveDimensions: true,
    maintainAspectRatio: true,
    preserveMetadata: false,
    ...overrides,
  };
}

test('quality compression creates a decodable output at the requested dimensions', async (t) => {
  const { inputPath } = await createFixture(t);
  const result = await compressImageFile(inputPath, options({ format: 'jpeg', quality: 42 }));
  const metadata = await sharp(result.buffer).metadata();

  assert.equal(metadata.format, 'jpeg');
  assert.equal(result.output.width, 128);
  assert.equal(result.output.height, 128);
  assert.equal(result.output.sizeBytes, result.buffer.length);
  assert.equal(result.quality, 42);
});

test('JPEG and WebP source images are accepted by the compression pipeline', async (t) => {
  const { inputPath } = await createFixture(t);
  for (const sourceFormat of ['jpeg', 'webp'] as const) {
    const sourcePath = inputPath.replace('.png', `.${sourceFormat}`);
    await fs.writeFile(sourcePath, await sharp(inputPath).toFormat(sourceFormat).toBuffer());
    const result = await compressImageFile(sourcePath, options({ format: 'webp', quality: 60 }));
    assert.equal(result.original.format, sourceFormat);
    assert.equal((await sharp(result.buffer).metadata()).format, 'webp');
  }
});

test('a valid image near the 50 MB upload cap is processed through file streams', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dies-compression-large-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const inputPath = path.join(directory, 'large.jpg');
  const jpeg = await sharp({
    create: { width: 40, height: 30, channels: 3, background: '#456789' },
  }).jpeg().toBuffer();
  const appSegment = Buffer.alloc(65_537);
  appSegment[0] = 0xff;
  appSegment[1] = 0xef;
  appSegment[2] = 0xff;
  appSegment[3] = 0xff;
  await streamPipeline(
    Readable.from([jpeg.subarray(0, 2), ...Array(799).fill(appSegment), jpeg.subarray(2)]),
    createWriteStream(inputPath)
  );
  const inputBytes = (await fs.stat(inputPath)).size;

  assert.ok(inputBytes > 49 * 1024 * 1024 && inputBytes <= 50 * 1024 * 1024);
  const result = await compressImageFile(inputPath, options({ format: 'jpeg', quality: 60 }));
  const metadata = await sharp(result.buffer).metadata();

  assert.equal(metadata.format, 'jpeg');
  assert.equal(result.original.sizeBytes, inputBytes);
  assert.equal(result.output.width, 40);
  assert.equal(result.output.height, 30);
});

test('target-size mode searches quality and reports the measured target and attempt count', async (t) => {
  const { inputPath } = await createFixture(t);
  const targetBytes = 9_000;
  const result = await compressImageFile(
    inputPath,
    options({ mode: 'target-size', format: 'jpeg', targetBytes })
  );
  const metadata = await sharp(result.buffer).metadata();

  assert.ok(result.attempts > 1 && result.attempts <= 10);
  assert.equal(result.targetBytes, targetBytes);
  assert.equal(metadata.format, 'jpeg');
  assert.equal(result.output.sizeBytes, result.buffer.length);
});

test('reduction mode derives an individual target from each original file size', async (t) => {
  const { inputPath, inputSize } = await createFixture(t);
  const result = await compressImageFile(
    inputPath,
    options({ mode: 'reduction', format: 'webp', reductionPercent: 65 })
  );

  assert.equal(result.targetBytes, Math.max(1, Math.round(inputSize * 0.35)));
  assert.ok(result.attempts > 1 && result.attempts <= 10);
});

test('lossless PNG output preserves pixels and custom aspect-ratio sizing', async (t) => {
  const { inputPath } = await createFixture(t);
  const result = await compressImageFile(
    inputPath,
    options({
      method: 'lossless',
      format: 'png',
      preserveDimensions: false,
      width: 64,
      height: 64,
      maintainAspectRatio: true,
    })
  );
  const output = await sharp(result.buffer).raw().toBuffer();
  const expected = await sharp(inputPath)
    .resize(64, 64, { fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer();

  assert.equal(result.output.width, 64);
  assert.equal(result.output.height, 64);
  assert.deepEqual(output, expected);
});

test('lossless WebP output is decodable and keeps the original size when no resize is requested', async (t) => {
  const { inputPath } = await createFixture(t);
  const result = await compressImageFile(
    inputPath,
    options({ method: 'lossless', format: 'webp' })
  );
  const metadata = await sharp(result.buffer).metadata();

  assert.equal(metadata.format, 'webp');
  assert.equal(result.output.width, 128);
  assert.equal(result.output.height, 128);
  assert.equal(result.quality, null);
});

test('lossless encoding reports an unreachable size target instead of adjusting quality', async (t) => {
  const { inputPath } = await createFixture(t, 512, 512);
  const targetBytes = 1_024;
  const result = await compressImageFile(
    inputPath,
    options({ method: 'lossless', mode: 'target-size', format: 'webp', targetBytes })
  );

  assert.equal(result.attempts, 1);
  assert.equal(result.targetBytes, targetBytes);
  assert.ok(result.output.sizeBytes > targetBytes);
});

test('malformed uploads and lossy PNG settings are rejected', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dies-compression-invalid-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const invalidPath = path.join(directory, 'broken.png');
  await fs.writeFile(invalidPath, Buffer.from('not an image'));

  await assert.rejects(compressImageFile(invalidPath, options()), /image|format|dimensions/i);
  await assert.rejects(
    compressImageFile(invalidPath, options({ format: 'png' })),
    /PNG is a lossless format/
  );
});

test('AVIF output is generated only when the installed encoder is available', async (t) => {
  const { inputPath } = await createFixture(t);
  if (!(await supportsAvifEncoding())) {
    t.skip('AVIF encoder is unavailable in this Sharp build.');
    return;
  }
  const result = await compressImageFile(inputPath, options({ format: 'avif', quality: 50 }));
  const metadata = await sharp(result.buffer).metadata();

  assert.equal(metadata.format, 'heif');
  assert.equal(result.output.format, 'avif');
});
