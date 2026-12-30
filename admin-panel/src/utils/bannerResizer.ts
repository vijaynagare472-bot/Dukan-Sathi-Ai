import { decompressFrames, parseGIF } from 'gifuct-js';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';

export interface BannerLayoutSpec {
  recommendedWidthPx: number;
  recommendedHeightPx: number;
  aspectRatio: string;
  viewportFraction: number;
  horizontalMarginDp: number;
  borderRadiusDp: number;
  defaultFitMode: 'CONTAIN' | 'COVER';
  maxFileSizeMb: number;
  maxVideoSizeMb: number;
  maxGifDimension: string;
  supportedFormats: string[];
}

export function extractBannerSpec(sliderConfig: Record<string, unknown>): BannerLayoutSpec {
  return {
    recommendedWidthPx: Number(sliderConfig.recommendedWidthPx ?? 960),
    recommendedHeightPx: Number(sliderConfig.recommendedHeightPx ?? 360),
    aspectRatio: String(sliderConfig.aspectRatio ?? '8:3'),
    viewportFraction: Number(sliderConfig.viewportFraction ?? 0.92),
    horizontalMarginDp: Number(sliderConfig.horizontalMarginDp ?? 5),
    borderRadiusDp: Number(sliderConfig.borderRadiusDp ?? 22),
    defaultFitMode: String(sliderConfig.defaultFitMode ?? 'CONTAIN').toUpperCase() === 'COVER' ? 'COVER' : 'CONTAIN',
    maxFileSizeMb: Number(sliderConfig.maxFileSizeMb ?? 5),
    maxVideoSizeMb: Number(sliderConfig.maxVideoSizeMb ?? 15),
    maxGifDimension: String(sliderConfig.maxGifDimension ?? '960x360'),
    supportedFormats: Array.isArray(sliderConfig.supportedFormats)
      ? (sliderConfig.supportedFormats as string[])
      : ['JPG', 'JPEG', 'PNG', 'WEBP', 'GIF', 'MP4'],
  };
}

export interface MediaAnalysis {
  valid: boolean;
  error?: string;
  caseType: 'DIRECT_READY' | 'NEEDS_ADJUSTMENT' | 'UNSUPPORTED';
  mediaType: 'IMAGE' | 'GIF' | 'MP4';
  mime: string;
  objectUrl: string;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  aspectRatio: number;
  aspectLabel: string;
  durationMs?: number;
  gifFrameCount?: number;
  reasons: string[];
}

export interface AdjustOptions {
  fitMode: 'CONTAIN' | 'COVER';
  zoom: number; // 1.0 to 3.0
  panX: number; // -1 to 1
  panY: number; // -1 to 1
  bgStyle: 'TEAL_GRADIENT' | 'DARK' | 'LIGHT' | 'SOLID_TEAL';
}

export interface AdjustedBannerResult {
  file: File;
  previewUrl: string;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  aspectLabel: string;
  fitMode: 'CONTAIN' | 'COVER';
  mediaType: 'IMAGE' | 'GIF' | 'MP4';
}

function gcd(a: number, b: number): number {
  let x = Math.round(Math.abs(a));
  let y = Math.round(Math.abs(b));
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function formatAspectLabel(w: number, h: number): string {
  if (!w || !h) return 'Unknown';
  const g = gcd(w, h);
  const rw = Math.round(w / g);
  const rh = Math.round(h / g);
  if (rw <= 32 && rh <= 32) return `${rw}:${rh} (${(w / h).toFixed(2)}:1)`;
  return `${(w / h).toFixed(2)}:1`;
}

function inferBannerMime(file: File): string {
  const t = (file.type || '').toLowerCase();
  if (['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4'].includes(t)) return t;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  return '';
}

export async function analyzeMediaFile(file: File, spec: BannerLayoutSpec): Promise<MediaAnalysis> {
  const mime = inferBannerMime(file);
  if (!mime) {
    return {
      valid: false,
      caseType: 'UNSUPPORTED',
      error: `Unsupported file format (${file.name}). Please upload ${spec.supportedFormats.join(', ')}.`,
      mediaType: 'IMAGE',
      mime: file.type || 'unknown',
      objectUrl: '',
      widthPx: 0,
      heightPx: 0,
      sizeBytes: file.size,
      aspectRatio: 0,
      aspectLabel: '—',
      reasons: ['Unsupported format'],
    };
  }

  const maxRawBytes = mime === 'video/mp4' ? spec.maxVideoSizeMb * 1024 * 1024 : 15 * 1024 * 1024;
  if (file.size <= 0 || file.size > maxRawBytes) {
    return {
      valid: false,
      caseType: 'UNSUPPORTED',
      error:
        file.size <= 0
          ? 'Selected file is empty (0 bytes).'
          : `File size ${(file.size / (1024 * 1024)).toFixed(2)} MB exceeds maximum allowed (${mime === 'video/mp4' ? spec.maxVideoSizeMb : 15} MB). Compress or pick a smaller file.`,
      mediaType: mime === 'video/mp4' ? 'MP4' : mime === 'image/gif' ? 'GIF' : 'IMAGE',
      mime,
      objectUrl: '',
      widthPx: 0,
      heightPx: 0,
      sizeBytes: file.size,
      aspectRatio: 0,
      aspectLabel: '—',
      reasons: ['Exceeds maximum upload size'],
    };
  }

  const objectUrl = URL.createObjectURL(file);
  const targetRatio = spec.recommendedWidthPx / spec.recommendedHeightPx;

  if (mime === 'video/mp4') {
    const meta = await new Promise<{ w: number; h: number; dur: number; ok: boolean }>((resolve) => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () =>
        resolve({ w: v.videoWidth || 0, h: v.videoHeight || 0, dur: Math.round((v.duration || 0) * 1000), ok: true });
      v.onerror = () => resolve({ w: 0, h: 0, dur: 0, ok: false });
      v.src = objectUrl;
    });
    if (!meta.ok || !meta.w || !meta.h) {
      URL.revokeObjectURL(objectUrl);
      return {
        valid: false,
        caseType: 'UNSUPPORTED',
        error: 'Could not decode MP4 video stream. Export using H.264 baseline/main MP4.',
        mediaType: 'MP4',
        mime,
        objectUrl: '',
        widthPx: 0,
        heightPx: 0,
        sizeBytes: file.size,
        aspectRatio: 0,
        aspectLabel: '—',
        reasons: ['Unreadable MP4 stream'],
      };
    }
    const ar = meta.w / meta.h;
    const ratioDiff = Math.abs(ar - targetRatio) / targetRatio;
    const reasons: string[] = [];
    if (ratioDiff > 0.06) reasons.push(`Video aspect ratio ${formatAspectLabel(meta.w, meta.h)} differs from Home Slider ${spec.aspectRatio} (${targetRatio.toFixed(2)}:1). Choose Fit/Contain to show complete video without cropping.`);
    if (meta.w > 1920) reasons.push(`Video width ${meta.w}px is high; Fit/Contain will scale smoothly.`);
    return {
      valid: true,
      caseType: reasons.length === 0 ? 'DIRECT_READY' : 'NEEDS_ADJUSTMENT',
      mediaType: 'MP4',
      mime,
      objectUrl,
      widthPx: meta.w,
      heightPx: meta.h,
      sizeBytes: file.size,
      aspectRatio: ar,
      aspectLabel: formatAspectLabel(meta.w, meta.h),
      durationMs: meta.dur,
      reasons,
    };
  }

  const dims = await new Promise<{ w: number; h: number; ok: boolean }>((resolve) => {
    const img = new window.Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight, ok: true });
    img.onerror = () => resolve({ w: 0, h: 0, ok: false });
    img.src = objectUrl;
  });

  if (!dims.ok || !dims.w || !dims.h) {
    URL.revokeObjectURL(objectUrl);
    return {
      valid: false,
      caseType: 'UNSUPPORTED',
      error: 'Could not read image dimensions. File may be corrupted.',
      mediaType: mime === 'image/gif' ? 'GIF' : 'IMAGE',
      mime,
      objectUrl: '',
      widthPx: 0,
      heightPx: 0,
      sizeBytes: file.size,
      aspectRatio: 0,
      aspectLabel: '—',
      reasons: ['Invalid image data'],
    };
  }

  let gifFrameCount: number | undefined;
  if (mime === 'image/gif') {
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseGIF(buf);
      gifFrameCount = parsed.frames?.length ?? 1;
    } catch {
      gifFrameCount = 1;
    }
  }

  const ar = dims.w / dims.h;
  const ratioDiff = Math.abs(ar - targetRatio) / targetRatio;
  const reasons: string[] = [];
  if (ratioDiff > 0.05) {
    reasons.push(
      `Uploaded aspect ratio ${formatAspectLabel(dims.w, dims.h)} does not match Home Slider ${spec.aspectRatio} (${spec.recommendedWidthPx}×${spec.recommendedHeightPx}).`,
    );
  }
  if (dims.w > spec.recommendedWidthPx * 1.6 || dims.h > spec.recommendedHeightPx * 1.6) {
    reasons.push(`Resolution ${dims.w}×${dims.h}px is larger than recommended ${spec.recommendedWidthPx}×${spec.recommendedHeightPx}px and will be optimized.`);
  }
  if (dims.w < 480) {
    reasons.push(`Low resolution (${dims.w}px wide). Fit/Contain avoids blurry upscaling or cropping.`);
  }
  if (file.size > spec.maxFileSizeMb * 1024 * 1024) {
    reasons.push(`File size ${(file.size / (1024 * 1024)).toFixed(2)} MB exceeds ${spec.maxFileSizeMb} MB limit and will be compressed cleanly.`);
  }

  return {
    valid: true,
    caseType: reasons.length === 0 ? 'DIRECT_READY' : 'NEEDS_ADJUSTMENT',
    mediaType: mime === 'image/gif' ? 'GIF' : 'IMAGE',
    mime,
    objectUrl,
    widthPx: dims.w,
    heightPx: dims.h,
    sizeBytes: file.size,
    aspectRatio: ar,
    aspectLabel: formatAspectLabel(dims.w, dims.h),
    gifFrameCount,
    reasons,
  };
}

function drawBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bgStyle: AdjustOptions['bgStyle']) {
  if (bgStyle === 'SOLID_TEAL') {
    ctx.fillStyle = '#0F766E';
    ctx.fillRect(0, 0, w, h);
  } else if (bgStyle === 'DARK') {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, w, h);
  } else if (bgStyle === 'LIGHT') {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, w, h);
  } else {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#0F766E');
    grad.addColorStop(1, '#14B8A6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
}

function computeDrawRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  opts: AdjustOptions,
): { dx: number; dy: number; dw: number; dh: number } {
  const baseScale =
    opts.fitMode === 'CONTAIN'
      ? Math.min(dstW / srcW, dstH / srcH)
      : Math.max(dstW / srcW, dstH / srcH);
  const scale = baseScale * Math.max(0.5, Math.min(3.0, opts.zoom));
  const dw = srcW * scale;
  const dh = srcH * scale;
  const extraX = (dw - dstW) / 2;
  const extraY = (dh - dstH) / 2;
  const dx = (dstW - dw) / 2 + opts.panX * Math.max(Math.abs(extraX), dstW * 0.25);
  const dy = (dstH - dh) / 2 + opts.panY * Math.max(Math.abs(extraY), dstH * 0.25);
  return { dx, dy, dw, dh };
}

export async function renderAdjustedBanner(
  file: File,
  analysis: MediaAnalysis,
  opts: AdjustOptions,
  spec: BannerLayoutSpec,
): Promise<AdjustedBannerResult> {
  if (analysis.mediaType === 'MP4') {
    return {
      file,
      previewUrl: analysis.objectUrl,
      widthPx: analysis.widthPx,
      heightPx: analysis.heightPx,
      sizeBytes: file.size,
      aspectLabel: spec.aspectRatio,
      fitMode: opts.fitMode,
      mediaType: 'MP4',
    };
  }

  const outW = spec.recommendedWidthPx;
  const outH = spec.recommendedHeightPx;

  if (analysis.mediaType === 'GIF') {
    // Preserve full GIF animation frame-by-frame at canonical 8:3 aspect ratio (640x240 keeps animated GIF light & smooth!)
    const gifOutW = Math.min(640, outW);
    const gifOutH = Math.round(gifOutW * (outH / outW));
    const buf = await file.arrayBuffer();
    const parsed = parseGIF(buf);
    const frames = decompressFrames(parsed, true);
    if (!frames || frames.length === 0) {
      throw new Error('Could not decode GIF animation frames.');
    }

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = analysis.widthPx;
    srcCanvas.height = analysis.heightPx;
    const srcCtx = srcCanvas.getContext('2d');
    const compCanvas = document.createElement('canvas');
    compCanvas.width = analysis.widthPx;
    compCanvas.height = analysis.heightPx;
    const compCtx = compCanvas.getContext('2d');
    const outCanvas = document.createElement('canvas');
    outCanvas.width = gifOutW;
    outCanvas.height = gifOutH;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx || !compCtx || !outCtx) throw new Error('Canvas 2D unavailable in browser.');

    const encoder = GIFEncoder();
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'banner';

    for (const f of frames) {
      if (f.disposalType === 2) {
        compCtx.clearRect(0, 0, compCanvas.width, compCanvas.height);
      }
      const patch = new ImageData(new Uint8ClampedArray(f.patch), f.dims.width, f.dims.height);
      srcCanvas.width = f.dims.width;
      srcCanvas.height = f.dims.height;
      srcCtx.putImageData(patch, 0, 0);
      compCtx.drawImage(srcCanvas, f.dims.left, f.dims.top);

      drawBackground(outCtx, gifOutW, gifOutH, opts.bgStyle);
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = 'high';
      const { dx, dy, dw, dh } = computeDrawRect(analysis.widthPx, analysis.heightPx, gifOutW, gifOutH, opts);
      outCtx.drawImage(compCanvas, dx, dy, dw, dh);

      const frameRgba = outCtx.getImageData(0, 0, gifOutW, gifOutH).data;
      const palette = quantize(frameRgba, 256);
      const indexed = applyPalette(frameRgba, palette);
      encoder.writeFrame(indexed, gifOutW, gifOutH, {
        palette,
        delay: Math.max(20, Number(f.delay ?? 100)),
        repeat: 0,
      });
    }
    encoder.finish();
    const bytes = encoder.bytes();
    const blob = new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
    const outFile = new File([blob], `${baseName}_${gifOutW}x${gifOutH}.gif`, { type: 'image/gif' });
    return {
      file: outFile,
      previewUrl: URL.createObjectURL(blob),
      widthPx: gifOutW,
      heightPx: gifOutH,
      sizeBytes: outFile.size,
      aspectLabel: spec.aspectRatio,
      fitMode: opts.fitMode,
      mediaType: 'GIF',
    };
  }

  // Static Image (PNG / JPG / WEBP)
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load image into resizer canvas.'));
    el.src = analysis.objectUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable.');

  drawBackground(ctx, outW, outH, opts.bgStyle);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const { dx, dy, dw, dh } = computeDrawRect(analysis.widthPx, analysis.heightPx, outW, outH, opts);
  ctx.drawImage(img, dx, dy, dw, dh);

  const outMime = analysis.mime === 'image/png' ? 'image/png' : analysis.mime === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outMime, 0.92));
  if (!blob) throw new Error('Could not encode resized banner.');
  if (blob.size > spec.maxFileSizeMb * 1024 * 1024) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86));
    if (!blob) throw new Error('Could not compress banner below size limit.');
  }

  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/jpeg' ? 'jpg' : 'webp';
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'banner';
  const outFile = new File([blob], `${baseName}_${outW}x${outH}.${ext}`, { type: blob.type });

  return {
    file: outFile,
    previewUrl: URL.createObjectURL(blob),
    widthPx: outW,
    heightPx: outH,
    sizeBytes: outFile.size,
    aspectLabel: spec.aspectRatio,
    fitMode: opts.fitMode,
    mediaType: 'IMAGE',
  };
}
