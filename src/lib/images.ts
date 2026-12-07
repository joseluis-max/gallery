import exifr from 'exifr';
import sharp from 'sharp';

export interface WatermarkConfig {
  text: string;
  /** Watermark text box width as a fraction of the derivative's width, e.g. 0.20. */
  widthPct: number;
  /** Inset from the left/bottom edges as a fraction of width/height, e.g. 0.03. */
  insetPct: number;
  /** Opacity of the fill text, 0-1. */
  opacity: number;
  fillColor: string;
  shadowColor: string;
}

export interface ExifData {
  camera?: string;
  lens?: string;
  iso?: number;
  aperture?: string;
  shutter?: string;
  takenAt?: Date;
}

/** One extra, smaller WebP rendition of a derivative. */
export interface ImageVariant {
  /** Real pixel width — also the `w` descriptor it carries in a `srcset`, and part of its key. */
  width: number;
  webp: Buffer;
}

export interface ProcessedImage {
  derivativeWebp: Buffer;
  derivativeJpeg: Buffer;
  /** Smaller renditions (see `buildVariants`) so the grid and the detail page don't each
   *  pull the full 2000px derivative to paint a few hundred pixels. */
  variants: ImageVariant[];
  /** Post-rotation, authoritative — see the sharp .rotate()/.metadata() note below. */
  width: number;
  height: number;
  aspectRatio: number;
  /** ~20px long-edge WebP, inlined as a base64 data URI for zero-request blur-up. */
  lqip: string;
  exif: ExifData;
}

const DERIVATIVE_LONG_EDGE = 2000;
const LQIP_LONG_EDGE = 20;

/** Long edges of the smaller renditions: 640 serves grid tiles, 1280 the detail-page
 *  hero. Anything at or above the derivative's own long edge is skipped, never upscaled. */
export const VARIANT_LONG_EDGES = [640, 1280] as const;
const VARIANT_WEBP_QUALITY = 80;

/**
 * Shared by both the CLI ingest script and the admin browser-upload handler — this must
 * stay the single implementation of the sharp pipeline so watermark/rotate logic can
 * never diverge between the two call sites.
 */
export async function processOriginal(inputBuffer: Buffer, watermark: WatermarkConfig): Promise<ProcessedImage> {
  const exif = await extractExif(inputBuffer);

  // `.rotate()` auto-orients from the EXIF orientation tag, but a subsequent
  // `.metadata()` call still reports PRE-rotation width/height and the raw orientation
  // tag — not what's actually displayed. `.toBuffer({resolveWithObject:true})` on the
  // resized output below is the only reliable source for the derivative's real
  // dimensions, which is what gets stored as photos.width/height/aspectRatio.
  const oriented = sharp(inputBuffer).rotate();
  const resized = oriented.resize({
    width: DERIVATIVE_LONG_EDGE,
    height: DERIVATIVE_LONG_EDGE,
    fit: 'inside',
    withoutEnlargement: true,
  });
  const { data: preWatermark, info } = await resized.toBuffer({ resolveWithObject: true });
  const { width, height } = info;

  const { svg, left, top } = buildWatermarkSvg(watermark, width, height);
  const watermarked = sharp(preWatermark).composite([{ input: svg, left, top }]);

  // Metadata (EXIF/ICC) is stripped by default on sharp output — no explicit strip step
  // needed, just don't call `.withMetadata()` on this branch.
  //
  // Sequential instead of Promise.all: running WebP and JPEG encoding simultaneously
  // doubled peak RSS on a 24MP original (both need the full decompressed pixel buffer
  // at once). Sequential costs ~100ms more per photo; saving 80+ MB is worth it on a
  // constrained container.
  const derivativeWebp = await watermarked.clone().webp({ quality: 82 }).toBuffer();
  const derivativeJpeg = await watermarked.clone().jpeg({ quality: 85, mozjpeg: true }).toBuffer();

  // `preWatermark` is no longer needed after the LQIP — explicitly null it out so the
  // GC can reclaim it before the variants step, which re-decodes derivativeJpeg and can
  // otherwise tip a 512 MiB container over its limit.
  const lqipBuffer = await sharp(preWatermark).resize(LQIP_LONG_EDGE).webp({ quality: 40 }).toBuffer();
  const lqip = `data:image/webp;base64,${lqipBuffer.toString('base64')}`;
  // Help the GC: preWatermark and lqipBuffer are done; derivativeJpeg is next.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (preWatermark as any) = null;

  // From the *finished* derivative, not by extending the pipeline above — see buildVariants.
  const variants = await buildVariants(derivativeJpeg);

  return {
    derivativeWebp,
    derivativeJpeg,
    variants,
    width,
    height,
    aspectRatio: width / height,
    lqip,
    exif,
  };
}

/**
 * Smaller WebP renditions of an already-watermarked derivative.
 *
 * Takes the finished derivative's bytes rather than hanging a `.resize()` off the
 * `watermarked` pipeline in processOriginal, and that is load-bearing: sharp applies
 * `composite` AFTER `resize` no matter what order the calls are written in, so resizing
 * that pipeline would lay the full-size watermark SVG over a small image at full-size
 * coordinates — mis-scaled, and cut off or missing. Decoding the finished derivative
 * means the mark is already in the pixels and simply scales down with them.
 *
 * Also what the backfill script feeds with the derivative already in storage, so new and
 * existing photographs go through one implementation.
 *
 * Sequential on purpose: the server has 512Mi and has already 503'd on image processing.
 */
export async function buildVariants(derivative: Buffer): Promise<ImageVariant[]> {
  const { width, height } = await sharp(derivative).metadata();
  const longEdge = Math.max(width ?? 0, height ?? 0);

  const variants: ImageVariant[] = [];
  for (const edge of VARIANT_LONG_EDGES) {
    if (edge >= longEdge) continue;
    const { data, info } = await sharp(derivative)
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: VARIANT_WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
    variants.push({ width: info.width, webp: data });
  }
  return variants;
}

function buildWatermarkSvg(
  config: WatermarkConfig,
  imageWidth: number,
  imageHeight: number,
): { svg: Buffer; left: number; top: number } {
  const boxWidth = Math.max(1, Math.round(imageWidth * config.widthPct));
  const boxHeight = Math.max(1, Math.round(boxWidth * 0.16));
  const insetX = Math.round(imageWidth * config.insetPct);
  const insetY = Math.round(imageHeight * config.insetPct);

  const left = insetX;
  const top = Math.max(0, imageHeight - insetY - boxHeight);

  const fontSize = Math.round(boxHeight * 0.62);
  const baselineY = boxHeight - Math.round(boxHeight * 0.28);
  // `textLength` + `lengthAdjust` forces the rendered text to actually span ~90% of the
  // target box width regardless of font metrics/substitution, so "≈20% of image width"
  // holds even on a system without the exact font available.
  const textLength = Math.round(boxWidth * 0.92);
  const escaped = escapeXml(config.text);

  const svg = `
    <svg width="${boxWidth}" height="${boxHeight}" xmlns="http://www.w3.org/2000/svg">
      <text x="3" y="${baselineY + 2}" font-family="Georgia, 'Iowan Old Style', serif"
            font-size="${fontSize}" textLength="${textLength}" lengthAdjust="spacingAndGlyphs"
            fill="${config.shadowColor}" fill-opacity="${Math.min(1, config.opacity * 0.6)}">${escaped}</text>
      <text x="0" y="${baselineY}" font-family="Georgia, 'Iowan Old Style', serif"
            font-size="${fontSize}" textLength="${textLength}" lengthAdjust="spacingAndGlyphs"
            fill="${config.fillColor}" fill-opacity="${config.opacity}">${escaped}</text>
    </svg>
  `.trim();

  return { svg: Buffer.from(svg), left, top };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function extractExif(inputBuffer: Buffer): Promise<ExifData> {
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = (await exifr.parse(inputBuffer)) ?? null;
  } catch {
    // Not all inputs carry parseable EXIF (e.g. a plain PNG) — that's fine, just no
    // capture metadata for this photo.
    return {};
  }
  if (!parsed) return {};

  const make = typeof parsed.Make === 'string' ? parsed.Make.trim() : undefined;
  const model = typeof parsed.Model === 'string' ? parsed.Model.trim() : undefined;
  const camera = [make, model].filter(Boolean).join(' ').trim() || undefined;

  const lens = typeof parsed.LensModel === 'string' ? parsed.LensModel : undefined;

  const iso = typeof parsed.ISO === 'number' ? parsed.ISO : undefined;

  const fNumber = typeof parsed.FNumber === 'number' ? parsed.FNumber : undefined;
  const aperture = fNumber !== undefined ? `f/${trimTrailingZero(fNumber)}` : undefined;

  const exposureTime = typeof parsed.ExposureTime === 'number' ? parsed.ExposureTime : undefined;
  const shutter =
    exposureTime !== undefined
      ? exposureTime < 1
        ? `1/${Math.round(1 / exposureTime)}`
        : `${trimTrailingZero(exposureTime)}s`
      : undefined;

  const takenAt =
    parsed.DateTimeOriginal instanceof Date
      ? parsed.DateTimeOriginal
      : parsed.CreateDate instanceof Date
        ? parsed.CreateDate
        : undefined;

  return { camera, lens, iso, aperture, shutter, takenAt };
}

function trimTrailingZero(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}
