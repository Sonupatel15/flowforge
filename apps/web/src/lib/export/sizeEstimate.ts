/**
 * Rough output-size estimates for the Export dialog. A rendered sample (the preview) gives the
 * best estimate; without one, typical bytes-per-pixel figures for flat diagram graphics are used.
 */

export type EstimateFormat = 'png' | 'svg' | 'jpeg' | 'webp';

type RasterFormat = Exclude<EstimateFormat, 'svg'>;

/** Typical bytes per output pixel for diagrams (large flat areas, sharp text). */
const BYTES_PER_PIXEL: Record<RasterFormat, number> = { png: 0.2, jpeg: 0.15, webp: 0.07 };

/**
 * Upscaling a flat diagram adds mostly redundant pixels, so file size grows more slowly than the
 * pixel count. Empirically close to pixels^0.75 for PNG / JPEG / WebP renders.
 */
const SCALE_EXPONENT = 0.75;

/** html-to-image SVGs inline the computed styles of every element. */
const SVG_BASE_BYTES = 8000;
const SVG_BYTES_PER_NODE = 3500;
const SVG_BYTES_PER_EDGE = 1200;

/** gzip packs FlowForge JSON to about a fifth; base64 then adds a third. */
const SCENE_COMPRESSION_RATIO = 0.2;

export interface RenderedSample {
  format: EstimateFormat;
  bytes: number;
  width: number;
  height: number;
}

export interface ImageEstimateInput {
  format: EstimateFormat;
  /** Output size in pixels. */
  width: number;
  height: number;
  /** A render of the same content (e.g. the preview), at any scale. */
  sample?: RenderedSample | null;
  nodeCount?: number;
  edgeCount?: number;
}

/** Decoded size of a data URL's payload. */
export function dataUrlByteLength(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const body = dataUrl.slice(comma + 1);
  if (dataUrl.slice(0, comma).includes(';base64')) {
    const padding = body.endsWith('==') ? 2 : Number(body.endsWith('='));
    return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
  }
  return new TextEncoder().encode(decodeURIComponent(body)).length;
}

function isRaster(format: EstimateFormat): format is RasterFormat {
  return format !== 'svg';
}

/** Estimated file size in bytes; 0 when there is nothing to export. */
export function estimateImageBytes(input: ImageEstimateInput): number {
  const { format, width, height, sample } = input;
  const pixels = Math.max(0, width) * Math.max(0, height);
  if (pixels === 0) {
    return 0;
  }
  if (!isRaster(format)) {
    // An SVG's size does not depend on the scale, so a sample is the answer.
    if (sample?.format === 'svg') {
      return sample.bytes;
    }
    return (
      SVG_BASE_BYTES +
      SVG_BYTES_PER_NODE * (input.nodeCount ?? 0) +
      SVG_BYTES_PER_EDGE * (input.edgeCount ?? 0)
    );
  }
  if (sample && isRaster(sample.format) && sample.width > 0 && sample.height > 0) {
    const ratio = pixels / (sample.width * sample.height);
    const sameFormatBytes = sample.bytes * ratio ** SCALE_EXPONENT;
    const formatFactor = BYTES_PER_PIXEL[format] / BYTES_PER_PIXEL[sample.format];
    return Math.round(sameFormatBytes * formatFactor);
  }
  return Math.round(BYTES_PER_PIXEL[format] * pixels);
}

/** Extra bytes an embedded editable diagram (gzip + base64 of the sheet JSON) adds. */
export function estimateEmbeddedSceneBytes(jsonBytes: number): number {
  return Math.round(Math.max(0, jsonBytes) * SCENE_COMPRESSION_RATIO * (4 / 3));
}
