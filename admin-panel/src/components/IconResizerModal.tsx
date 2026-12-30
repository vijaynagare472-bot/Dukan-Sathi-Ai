import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Crop, Maximize2, RotateCcw, Scissors, Sparkles, X, ZoomIn } from 'lucide-react';
import {
  AdjustedIconResult,
  IconAdjustOptions,
  IconAnalysis,
  defaultDpForGroup,
  recommendedExportPxForGroup,
  renderAdjustedIcon,
} from '../utils/iconResizer';

interface IconResizerModalProps {
  iconKey: string;
  iconLabel: string;
  groupName: string;
  file: File;
  analysis: IconAnalysis;
  onCancel: () => void;
  onConfirmUpload: (result: AdjustedIconResult) => Promise<void>;
}

export function IconResizerModal(props: IconResizerModalProps) {
  const { iconKey, iconLabel, groupName, file, analysis, onCancel, onConfirmUpload } = props;
  const exportPx = recommendedExportPxForGroup(groupName);
  const slotDp = defaultDpForGroup(groupName);

  const [step, setStep] = useState<'EDIT' | 'PREVIEW'>(analysis.needsAdjustment ? 'EDIT' : 'PREVIEW');
  const [opts, setOpts] = useState<IconAdjustOptions>({
    autoTrim: analysis.hasBlankPadding,
    fitMode: 'CONTAIN',
    zoom: 1.0,
    panX: 0,
    panY: 0,
    bgStyle: analysis.mediaType === 'GIF' ? 'WHITE' : 'TRANSPARENT',
  });
  const [rendering, setRendering] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [adjusted, setAdjusted] = useState<AdjustedIconResult | null>(null);

  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const activeCrop = useMemo(
    () => (opts.autoTrim ? analysis.trimmedBounds : { x: 0, y: 0, w: analysis.widthPx, h: analysis.heightPx }),
    [opts.autoTrim, analysis],
  );

  // Clean up generated preview object URLs cleanly on unmount/reset
  useEffect(() => {
    const prev = adjusted?.previewUrl;
    return () => {
      if (prev && prev !== analysis.objectUrl) URL.revokeObjectURL(prev);
    };
  }, [adjusted, analysis.objectUrl]);

  // If no adjustment needed, prepare direct upload preview once
  useEffect(() => {
    if (!analysis.needsAdjustment && step === 'PREVIEW' && !adjusted) {
      setAdjusted({
        file,
        previewUrl: analysis.objectUrl,
        widthPx: analysis.widthPx,
        heightPx: analysis.heightPx,
        sizeBytes: file.size,
        mediaType: analysis.mediaType,
        displayMode: 'CONTAIN',
        recommendedDp: slotDp,
      });
    }
  }, [analysis, file, step, adjusted, slotDp]);

  const generatePreview = async () => {
    setRendering(true);
    setErr(null);
    try {
      const res = await renderAdjustedIcon(file, analysis, opts, groupName);
      setAdjusted(res);
      setStep('PREVIEW');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRendering(false);
    }
  };

  const resetAll = () => {
    setOpts({
      autoTrim: analysis.hasBlankPadding,
      fitMode: 'CONTAIN',
      zoom: 1.0,
      panX: 0,
      panY: 0,
      bgStyle: analysis.mediaType === 'GIF' ? 'WHITE' : 'TRANSPARENT',
    });
    setAdjusted(null);
    setStep('EDIT');
  };

  const confirmAndUpload = async () => {
    if (!adjusted) return;
    setUploading(true);
    setErr(null);
    try {
      await onConfirmUpload(adjusted);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const bgCss =
    opts.bgStyle === 'TRANSPARENT'
      ? 'repeating-conic-gradient(#cbd5e1 0% 25%, #f8fafc 0% 50%) 50% / 14px 14px'
      : opts.bgStyle === 'SLATE'
        ? '#F8FAFC'
        : opts.bgStyle === 'TEAL_TINT'
          ? '#E6F4F1'
          : '#FFFFFF';

  // Compute CSS preview crop/zoom simulating the exact square export
  const editorFrameSize = 180;
  const scaleToFrame =
    (opts.fitMode === 'CONTAIN'
      ? Math.min(editorFrameSize / Math.max(1, activeCrop.w), editorFrameSize / Math.max(1, activeCrop.h))
      : Math.max(editorFrameSize / Math.max(1, activeCrop.w), editorFrameSize / Math.max(1, activeCrop.h))) *
    opts.zoom;

  return (
    <div className="modal-backdrop" onClick={uploading ? undefined : onCancel}>
      <div className="modal-card" style={{ maxWidth: 740, width: '95vw' }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0 }}>
              <Sparkles size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Smart Icon Auto-Trim & Square Fitter
            </h3>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Slot: <strong>{iconLabel}</strong> (<code>{iconKey}</code> • App Size {slotDp}×{slotDp} dp) • Target: <strong>{exportPx}×{exportPx} px (1:1)</strong>
            </div>
          </div>
          <button className="btn ghost sm" type="button" disabled={uploading} onClick={onCancel}><X size={14} /></button>
        </div>

        <div
          style={{
            padding: 10,
            borderRadius: 10,
            marginBottom: 12,
            fontSize: 12.5,
            background: analysis.needsAdjustment ? 'rgba(245,158,11,0.12)' : 'rgba(16,185,129,0.12)',
            border: `1px solid ${analysis.needsAdjustment ? '#f59e0b' : '#10b981'}`,
          }}
        >
          <strong>
            {analysis.needsAdjustment
              ? 'Auto-Fit Recommended (Fixes Tiny / Padded Icon Display):'
              : 'Ready for Direct Upload (1:1 Square & Optimal Size):'}
          </strong>
          {analysis.reasons.length > 0 && (
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              {analysis.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
          )}
        </div>

        {step === 'EDIT' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 16, alignItems: 'start' }}>
            <div>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                <button
                  type="button"
                  className={`btn sm ${opts.fitMode === 'CONTAIN' ? '' : 'ghost'}`}
                  onClick={() => setOpts((o) => ({ ...o, fitMode: 'CONTAIN', panX: 0, panY: 0 }))}
                >
                  <Maximize2 size={13} /> Fit / Contain (Show All)
                </button>
                <button
                  type="button"
                  className={`btn sm ${opts.fitMode === 'COVER' ? '' : 'ghost'}`}
                  onClick={() => setOpts((o) => ({ ...o, fitMode: 'COVER' }))}
                >
                  <Crop size={13} /> Fill Square (Edge-to-Edge)
                </button>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={opts.autoTrim}
                    onChange={(e) => setOpts((o) => ({ ...o, autoTrim: e.target.checked, panX: 0, panY: 0 }))}
                  />
                  <Scissors size={13} />
                  <span>Auto-Trim Blank Margins ({analysis.trimmedBounds.w}×{analysis.trimmedBounds.h})</span>
                </label>
              </div>

              <div className="row" style={{ gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                <label className="field" style={{ flex: 1, minWidth: 160 }}>
                  <span><ZoomIn size={12} /> Zoom ({opts.zoom.toFixed(2)}x)</span>
                  <input
                    type="range"
                    min={0.8}
                    max={2.6}
                    step={0.05}
                    value={opts.zoom}
                    onChange={(e) => setOpts((o) => ({ ...o, zoom: Number(e.target.value) }))}
                  />
                </label>
                <label className="field" style={{ minWidth: 180 }}>
                  <span>Square Canvas Backdrop</span>
                  <select
                    value={opts.bgStyle}
                    onChange={(e) => setOpts((o) => ({ ...o, bgStyle: e.target.value as IconAdjustOptions['bgStyle'] }))}
                  >
                    <option value="WHITE">Clean White (#FFFFFF)</option>
                    <option value="TRANSPARENT">Transparent Background</option>
                    <option value="TEAL_TINT">Dukan Teal Tint</option>
                    <option value="SLATE">Soft Slate (#F8FAFC)</option>
                  </select>
                </label>
              </div>

              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Drag inside the square frame on the right to center your icon. Works identically for PNG, WebP, and Animated GIFs.
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div
                onPointerDown={(e) => {
                  dragRef.current = { x: e.clientX, y: e.clientY, panX: opts.panX, panY: opts.panY };
                }}
                onPointerMove={(e) => {
                  if (!dragRef.current) return;
                  const dx = (e.clientX - dragRef.current.x) / 70;
                  const dy = (e.clientY - dragRef.current.y) / 70;
                  setOpts((o) => ({
                    ...o,
                    panX: Math.max(-1, Math.min(1, dragRef.current!.panX + dx)),
                    panY: Math.max(-1, Math.min(1, dragRef.current!.panY + dy)),
                  }));
                }}
                onPointerUp={() => { dragRef.current = null; }}
                onPointerLeave={() => { dragRef.current = null; }}
                style={{
                  width: editorFrameSize,
                  height: editorFrameSize,
                  borderRadius: 24,
                  background: bgCss,
                  border: '2px dashed #14b8a6',
                  overflow: 'hidden',
                  position: 'relative',
                  cursor: 'grab',
                  userSelect: 'none',
                }}
              >
                <img
                  src={analysis.objectUrl}
                  alt="Icon crop guide"
                  draggable={false}
                  style={{
                    position: 'absolute',
                    width: analysis.widthPx * scaleToFrame,
                    height: analysis.heightPx * scaleToFrame,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    left: editorFrameSize / 2 - (activeCrop.x + activeCrop.w / 2) * scaleToFrame + opts.panX * 40,
                    top: editorFrameSize / 2 - (activeCrop.y + activeCrop.h / 2) * scaleToFrame + opts.panY * 40,
                  }}
                />
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                Drag to position • {exportPx}×{exportPx}px
              </div>
            </div>
          </div>
        )}

        {step === 'PREVIEW' && adjusted && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 12 }}>
            <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                Original ({analysis.widthPx}×{analysis.heightPx} • {Math.round(analysis.sizeBytes / 1024)} KB)
              </div>
              <div style={{ height: 110, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a', borderRadius: 10, padding: 8 }}>
                <img src={analysis.objectUrl} alt="Original" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              </div>
            </div>
            <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 12, border: '1px solid #10b981' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#10b981', marginBottom: 8 }}>
                App Tile Preview ({adjusted.widthPx}×{adjusted.heightPx} • {Math.round(adjusted.sizeBytes / 1024)} KB • {slotDp}×{slotDp}dp)
              </div>
              <div style={{ height: 110, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', borderRadius: 10 }}>
                <div
                  style={{
                    width: 88,
                    height: 92,
                    background: '#ffffff',
                    borderRadius: 16,
                    border: '1px solid #e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.05)',
                  }}
                >
                  <div
                    style={{
                      width: Math.min(60, slotDp),
                      height: Math.min(60, slotDp),
                      borderRadius: groupName === 'MORE_MODULE' ? '50%' : 14,
                      background: 'rgba(13,148,136,0.12)',
                      overflow: 'hidden',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <img
                      src={adjusted.previewUrl}
                      alt="Final Icon"
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: adjusted.displayMode === 'COVER' ? 'cover' : 'contain',
                      }}
                    />
                  </div>
                  <span style={{ fontSize: 10, color: '#0f172a', fontWeight: 700 }}>App Tile</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {err && (
          <div style={{ padding: 8, borderRadius: 8, background: 'rgba(239,68,68,0.14)', color: 'var(--danger)', fontSize: 12.5, marginTop: 8 }}>
            {err}
          </div>
        )}

        <div className="row" style={{ justifyContent: 'space-between', marginTop: 14, flexWrap: 'wrap', gap: 8 }}>
          <div className="row" style={{ gap: 8 }}>
            {step === 'PREVIEW' && (
              <button type="button" className="btn ghost sm" disabled={uploading} onClick={() => setStep('EDIT')}>
                Adjust / Crop
              </button>
            )}
            <button type="button" className="btn ghost sm" disabled={uploading} onClick={resetAll}>
              <RotateCcw size={13} /> Reset
            </button>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn ghost" disabled={uploading} onClick={onCancel}>Cancel</button>
            {step === 'EDIT' ? (
              <button type="button" className="btn" disabled={rendering} onClick={() => void generatePreview()}>
                {rendering ? 'Optimizing...' : 'Preview App Icon ›'}
              </button>
            ) : (
              <button type="button" className="btn" disabled={uploading || !adjusted} onClick={() => void confirmAndUpload()}>
                <Check size={14} /> {uploading ? 'Uploading...' : 'Confirm & Upload Icon'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
