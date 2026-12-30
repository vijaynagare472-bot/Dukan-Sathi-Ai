import { decompressFrames, parseGIF } from 'gifuct-js';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';

export interface IconBoxBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface IconAnalysis {
  valid: boolean;
  error?: string;
  mediaType: 'PNG' | 'GIF' | 'WEBP';
  mime: string;
  objectUrl: string;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  gifFrameCount?: number;
  trimmedBounds: IconBoxBounds;
  hasBlankPadding: boolean;
  needsAdjustment: boolean;
  reasons: string[];
}

export interface IconAdjustOptions {
  autoTrim: boolean;
  fitMode: 'CONTAIN' | 'COVER';
  zoom: number; // 1.0 to 2.6
  panX: number; // -1 to 1
  panY: number; // -1 to 1
  bgStyle: 'TRANSPARENT' | 'WHITE' | 'SLATE' | 'TEAL_TINT';
}

export interface AdjustedIconResult {
  file: File;
  previewUrl: string;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  mediaType: 'PNG' | 'GIF' | 'WEBP';
  displayMode: 'CONTAIN' | 'COVER' | 'CIRCLE';
  recommendedDp: number;
}

export function defaultDpForGroup(groupName: string): number {
  switch (String(groupName || '').toUpperCase()) {
    case 'QUICK_ACTION':
      return 56;
    case 'MORE_MODULE':
      return 40;
    case 'HEADER':
      return 32;
    case 'BOTTOM_NAV':
      return 28;
    default:
      return 52;
  }
}

export function recommendedExportPxForGroup(groupName: string): number {
  return String(groupName || '').toUpperCase() === 'BOTTOM_NAV' ? 96 : 128;
}

function inferIconMime(file: File): string {
  const t = (file.type || '').toLowerCase();
  if (['image/png', 'image/gif', 'image/webp', 'image/jpeg', 'image/jpg'].includes(t)) {
    return t === 'image/jpg' ? 'image/jpeg' : t;
  }
  const n = file.name.toLowerCase();
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.gif')) return 'image/gif';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Computes a tight union bounding box across one or more RGBA pixel buffers,
 * automatically ignoring transparent pixels and uniform outer background margins.
 */
function detectSubjectBounds(
  buffers: Uint8ClampedArray[],
  w: number,
  h: number,
): { bounds: IconBoxBounds; hasBlankPadding: boolean } {
  const fallback: IconBoxBounds = { x: 0, y: 0, w, h };
  if (buffers.length === 0 || w < 12 || h < 12) return { bounds: fallback, hasBlankPadding: false };

  // Inset by ~2% (3..8px) so a 1-2px screenshot/card border doesn't hide a uniform studio backdrop.
  const ix = Math.min(8, Math.max(2, Math.floor(w * 0.02)));
  const iy = Math.min(8, Math.max(2, Math.floor(h * 0.02)));
  const first = buffers[0];
  const tlIdx = (iy * w + ix) * 4;
  const trIdx = (iy * w + (w - 1 - ix)) * 4;
  const blIdx = ((h - 1 - iy) * w + ix) * 4;
  const brIdx = ((h - 1 - iy) * w + (w - 1 - ix)) * 4;

  const topEdgeOpaque =
    first[tlIdx + 3] > 220 &&
    first[trIdx + 3] > 220 &&
    colorDist(first[tlIdx], first[tlIdx + 1], first[tlIdx + 2], first[trIdx], first[trIdx + 1], first[trIdx + 2]) <= 34;
  const botEdgeOpaque =
    first[blIdx + 3] > 220 &&
    first[brIdx + 3] > 220 &&
    colorDist(first[blIdx], first[blIdx + 1], first[blIdx + 2], first[brIdx], first[brIdx + 1], first[brIdx + 2]) <= 34;
  const hasEdgeBackdrop = topEdgeOpaque && botEdgeOpaque;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (const data of buffers) {
    for (let y = iy; y < h - iy; y++) {
      const rowOffset = y * w * 4;
      const lIdx = rowOffset + ix * 4;
      const rIdx = rowOffset + (w - 1 - ix) * 4;
      const rowBgValid =
        hasEdgeBackdrop &&
        data[lIdx + 3] > 220 &&
        data[rIdx + 3] > 220 &&
        colorDist(data[lIdx], data[lIdx + 1], data[lIdx + 2], data[rIdx], data[rIdx + 1], data[rIdx + 2]) <= 38;
      const bgR = (data[lIdx] + data[rIdx]) * 0.5;
      const bgG = (data[lIdx + 1] + data[rIdx + 1]) * 0.5;
      const bgB = (data[lIdx + 2] + data[rIdx + 2]) * 0.5;

      for (let x = ix; x < w - ix; x++) {
        const idx = rowOffset + x * 4;
        const a = data[idx + 3];
        if (a < 18) continue;
        if (rowBgValid) {
          const dist = colorDist(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB);
          if (dist <= 26) continue;
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) return { bounds: fallback, hasBlankPadding: false };

  const rawW = maxX - minX + 1;
  const rawH = maxY - minY + 1;
  if (rawW < 8 || rawH < 8) return { bounds: fallback, hasBlankPadding: false };

  // Add subtle 3% breathing padding so artwork edges aren't cramped against clip border
  const padX = Math.max(1, Math.round(rawW * 0.03));
  const padY = Math.max(1, Math.round(rawH * 0.03));
  const bx = Math.max(0, minX - padX);
  const by = Math.max(0, minY - padY);
  const bw = Math.min(w - bx, rawW + padX * 2);
  const bh = Math.min(h - by, rawH + padY * 2);

  const areaRatio = (bw * bh) / (w * h);
  const hasBlankPadding = areaRatio < 0.86 || Math.abs(bw / bh - w / h) > 0.12;
  if (!hasBlankPadding) return { bounds: fallback, hasBlankPadding: false };
  return { bounds: { x: bx, y: by, w: bw, h: bh }, hasBlankPadding: true };
}

export async function analyzeIconFile(file: File, groupName: string): Promise<IconAnalysis> {
  const mime = inferIconMime(file);
  const outType: IconAnalysis['mediaType'] = mime === 'image/gif' ? 'GIF' : mime === 'image/webp' ? 'WEBP' : 'PNG';
  if (!mime) {
    return {
      valid: false,
      error: `Unsupported format (${file.name}). Please upload PNG, Animated GIF, WebP, or JPG.`,
      mediaType: 'PNG',
      mime: file.type || 'unknown',
      objectUrl: '',
      widthPx: 0,
      heightPx: 0,
      sizeBytes: file.size,
      trimmedBounds: { x: 0, y: 0, w: 0, h: 0 },
      hasBlankPadding: false,
      needsAdjustment: false,
      reasons: ['Unsupported file type'],
    };
  }
  if (file.size <= 0 || file.size > 8 * 1024 * 1024) {
    return {
      valid: false,
      error: file.size <= 0 ? 'Empty file selected.' : 'Icon source file must be 8 MB or smaller.',
      mediaType: outType,
      mime,
      objectUrl: '',
      widthPx: 0,
      heightPx: 0,
      sizeBytes: file.size,
      trimmedBounds: { x: 0, y: 0, w: 0, h: 0 },
      hasBlankPadding: false,
      needsAdjustment: false,
      reasons: ['Invalid file size'],
    };
  }

  const objectUrl = URL.createObjectURL(file);
  let widthPx = 0;
  let heightPx = 0;
  let gifFrameCount: number | undefined;
  let trimmedBounds: IconBoxBounds = { x: 0, y: 0, w: 128, h: 128 };
  let hasBlankPadding = false;

  if (mime === 'image/gif') {
    const buf = await file.arrayBuffer();
    const parsed = parseGIF(buf);
    const frames = decompressFrames(parsed, true);
    widthPx = Number(parsed?.lsd?.width ?? 0);
    heightPx = Number(parsed?.lsd?.height ?? 0);
    gifFrameCount = frames?.length ?? 1;

    if (frames && frames.length > 0 && widthPx > 0 && heightPx > 0) {
      const compCanvas = document.createElement('canvas');
      compCanvas.width = widthPx;
      compCanvas.height = heightPx;
      const compCtx = compCanvas.getContext('2d', { willReadFrequently: true });
      const patchCanvas = document.createElement('canvas');
      const patchCtx = patchCanvas.getContext('2d');
      if (compCtx && patchCtx) {
        const sampled: Uint8ClampedArray[] = [];
        const step = Math.max(1, Math.floor(frames.length / 8));
        for (let i = 0; i < frames.length; i++) {
          const f = frames[i];
          if (f.disposalType === 2) compCtx.clearRect(0, 0, widthPx, heightPx);
          patchCanvas.width = f.dims.width;
          patchCanvas.height = f.dims.height;
          patchCtx.putImageData(new ImageData(new Uint8ClampedArray(f.patch), f.dims.width, f.dims.height), 0, 0);
          compCtx.drawImage(patchCanvas, f.dims.left, f.dims.top);
          if (i % step === 0 || i === frames.length - 1) {
            sampled.push(compCtx.getImageData(0, 0, widthPx, heightPx).data);
          }
        }
        const det = detectSubjectBounds(sampled, widthPx, heightPx);
        trimmedBounds = det.bounds;
        hasBlankPadding = det.hasBlankPadding;
      }
    }
  } else {
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = objectUrl;
    });
    if (!img || !img.naturalWidth || !img.naturalHeight) {
      URL.revokeObjectURL(objectUrl);
      return {
        valid: false,
        error: 'Could not read image dimensions.',
        mediaType: outType,
        mime,
        objectUrl: '',
        widthPx: 0,
        heightPx: 0,
        sizeBytes: file.size,
        trimmedBounds: { x: 0, y: 0, w: 0, h: 0 },
        hasBlankPadding: false,
        needsAdjustment: false,
        reasons: ['Unreadable image'],
      };
    }
    widthPx = img.naturalWidth;
    heightPx = img.naturalHeight;
    const c = document.createElement('canvas');
    c.width = widthPx;
    c.height = heightPx;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(img, 0, 0);
      const det = detectSubjectBounds([ctx.getImageData(0, 0, widthPx, heightPx).data], widthPx, heightPx);
      trimmedBounds = det.bounds;
      hasBlankPadding = det.hasBlankPadding;
    } else {
      trimmedBounds = { x: 0, y: 0, w: widthPx, h: heightPx };
    }
  }

  const reasons: string[] = [];
  const ratioDiff = Math.abs(widthPx / Math.max(1, heightPx) - 1.0);
  if (ratioDiff > 0.1) {
    reasons.push(`Uploaded shape ${widthPx}×${heightPx} is not 1:1 square — wide/tall artwork shrinks inside square icon slots.`);
  }
  if (hasBlankPadding) {
    reasons.push(
      `Detected empty outer margins around subject (tight artwork is ${trimmedBounds.w}×${trimmedBounds.h}px inside ${widthPx}×${heightPx}px).`,
    );
  }
  const targetPx = recommendedExportPxForGroup(groupName);
  if (widthPx > targetPx * 2 || heightPx > targetPx * 2 || file.size > 250 * 1024) {
    reasons.push(`Source (${Math.round(file.size / 1024)} KB) will be optimized to crisp ${targetPx}×${targetPx}px for fast mobile rendering.`);
  }

  return {
    valid: true,
    mediaType: outType,
    mime,
    objectUrl,
    widthPx,
    heightPx,
    sizeBytes: file.size,
    gifFrameCount,
    trimmedBounds,
    hasBlankPadding,
    needsAdjustment: reasons.length > 0,
    reasons,
  };
}

function drawIconBackdrop(ctx: CanvasRenderingContext2D, size: number, bgStyle: IconAdjustOptions['bgStyle']) {
  ctx.clearRect(0, 0, size, size);
  if (bgStyle === 'TRANSPARENT') return;
  if (bgStyle === 'WHITE') ctx.fillStyle = '#FFFFFF';
  else if (bgStyle === 'SLATE') ctx.fillStyle = '#F8FAFC';
  else ctx.fillStyle = '#E6F4F1';
  ctx.fillRect(0, 0, size, size);
}

function computeSquareDrawRect(
  srcW: number,
  srcH: number,
  dstSize: number,
  opts: IconAdjustOptions,
): { dx: number; dy: number; dw: number; dh: number } {
  const baseScale = opts.fitMode === 'CONTAIN' ? Math.min(dstSize / srcW, dstSize / srcH) : Math.max(dstSize / srcW, dstSize / srcH);
  const scale = baseScale * Math.max(0.6, Math.min(2.6, opts.zoom));
  const dw = srcW * scale;
  const dh = srcH * scale;
  const extraX = (dw - dstSize) / 2;
  const extraY = (dh - dstSize) / 2;
  const dx = (dstSize - dw) / 2 + opts.panX * Math.max(Math.abs(extraX), dstSize * 0.25);
  const dy = (dstSize - dh) / 2 + opts.panY * Math.max(Math.abs(extraY), dstSize * 0.25);
  return { dx, dy, dw, dh };
}

export async function renderAdjustedIcon(
  file: File,
  analysis: IconAnalysis,
  opts: IconAdjustOptions,
  groupName: string,
): Promise<AdjustedIconResult> {
  const outSize = recommendedExportPxForGroup(groupName);
  const dpSize = defaultDpForGroup(groupName);
  const crop: IconBoxBounds = opts.autoTrim ? analysis.trimmedBounds : { x: 0, y: 0, w: analysis.widthPx, h: analysis.heightPx };
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'icon';

  if (analysis.mediaType === 'GIF') {
    const buf = await file.arrayBuffer();
    const parsed = parseGIF(buf);
    const frames = decompressFrames(parsed, true);
    if (!frames || frames.length === 0) throw new Error('Could not decode GIF frames.');

    const patchCanvas = document.createElement('canvas');
    const patchCtx = patchCanvas.getContext('2d');
    const compCanvas = document.createElement('canvas');
    compCanvas.width = analysis.widthPx;
    compCanvas.height = analysis.heightPx;
    const compCtx = compCanvas.getContext('2d');
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outSize;
    outCanvas.height = outSize;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!patchCtx || !compCtx || !outCtx) throw new Error('Canvas 2D unavailable.');

    const encoder = GIFEncoder();
    for (const f of frames) {
      if (f.disposalType === 2) compCtx.clearRect(0, 0, compCanvas.width, compCanvas.height);
      patchCanvas.width = f.dims.width;
      patchCanvas.height = f.dims.height;
      patchCtx.putImageData(new ImageData(new Uint8ClampedArray(f.patch), f.dims.width, f.dims.height), 0, 0);
      compCtx.drawImage(patchCanvas, f.dims.left, f.dims.top);

      drawIconBackdrop(outCtx, outSize, opts.bgStyle);
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = 'high';
      const { dx, dy, dw, dh } = computeSquareDrawRect(crop.w, crop.h, outSize, opts);
      outCtx.drawImage(compCanvas, crop.x, crop.y, crop.w, crop.h, dx, dy, dw, dh);

      const frameRgba = outCtx.getImageData(0, 0, outSize, outSize).data;
      if (opts.bgStyle === 'TRANSPARENT') {
        const palette = quantize(frameRgba, 256, { format: 'rgba4444', oneBitAlpha: true });
        const transparentIndex = palette.findIndex((c) => (c[3] ?? 255) === 0);
        const indexed = applyPalette(frameRgba, palette);
        encoder.writeFrame(indexed, outSize, outSize, {
          palette,
          transparent: transparentIndex >= 0,
          transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
          dispose: transparentIndex >= 0 ? 2 : 0,
          delay: Math.max(20, Number(f.delay ?? 90)),
          repeat: 0,
        });
      } else {
        const palette = quantize(frameRgba, 256);
        const indexed = applyPalette(frameRgba, palette);
        encoder.writeFrame(indexed, outSize, outSize, {
          palette,
          delay: Math.max(20, Number(f.delay ?? 90)),
          repeat: 0,
        });
      }
    }
    encoder.finish();
    const bytes = encoder.bytes();
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const outFile = new File([copy], `${baseName}_1x1_${outSize}.gif`, { type: 'image/gif' });
    return {
      file: outFile,
      previewUrl: URL.createObjectURL(outFile),
      widthPx: outSize,
      heightPx: outSize,
      sizeBytes: outFile.size,
      mediaType: 'GIF',
      displayMode: opts.fitMode === 'COVER' ? 'COVER' : 'CONTAIN',
      recommendedDp: dpSize,
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode source image.'));
    el.src = analysis.objectUrl;
  });

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outSize;
  outCanvas.height = outSize;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Canvas 2D unavailable.');

  drawIconBackdrop(outCtx, outSize, opts.bgStyle);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  const { dx, dy, dw, dh } = computeSquareDrawRect(crop.w, crop.h, outSize, opts);
  outCtx.drawImage(img, crop.x, crop.y, crop.w, crop.h, dx, dy, dw, dh);

  const outMime = analysis.mediaType === 'WEBP' ? 'image/webp' : 'image/png';
  const ext = outMime === 'image/webp' ? 'webp' : 'png';
  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image export failed'))),
      outMime,
      0.92,
    );
  });
  const outFile = new File([blob], `${baseName}_1x1_${outSize}.${ext}`, { type: outMime });
  return {
    file: outFile,
    previewUrl: URL.createObjectURL(outFile),
    widthPx: outSize,
    heightPx: outSize,
    sizeBytes: outFile.size,
    mediaType: analysis.mediaType,
    displayMode: opts.fitMode === 'COVER' ? 'COVER' : 'CONTAIN',
    recommendedDp: dpSize,
  };
}
