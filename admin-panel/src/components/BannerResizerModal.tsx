import React, { useEffect, useRef, useState } from 'react';
import { Check, Maximize2, Move, RotateCcw, Scissors, Upload, X } from 'lucide-react';
import {
  AdjustOptions,
  AdjustedBannerResult,
  BannerLayoutSpec,
  MediaAnalysis,
  renderAdjustedBanner,
} from '../utils/bannerResizer';

interface BannerResizerModalProps {
  file: File;
  analysis: MediaAnalysis;
  spec: BannerLayoutSpec;
  onCancel: () => void;
  onConfirmUpload: (finalResult: AdjustedBannerResult) => Promise<void>;
}

export function BannerResizerModal({ file, analysis, spec, onCancel, onConfirmUpload }: BannerResizerModalProps) {
  const defaultOpts: AdjustOptions = {
    fitMode: 'CONTAIN', // Never silently crop uploaded content by default
    zoom: 1.0,
    panX: 0,
    panY: 0,
    bgStyle: 'TEAL_GRADIENT',
  };

  const [step, setStep] = useState<'ADJUST' | 'PREVIEW'>(analysis.caseType === 'DIRECT_READY' ? 'PREVIEW' : 'ADJUST');
  const [opts, setOpts] = useState<AdjustOptions>(defaultOpts);
  const [rendering, setRendering] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [adjusted, setAdjusted] = useState<AdjustedBannerResult | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  useEffect(() => {
    if (analysis.caseType === 'DIRECT_READY') {
      setAdjusted({
        file,
        previewUrl: analysis.objectUrl,
        widthPx: analysis.widthPx,
        heightPx: analysis.heightPx,
        sizeBytes: file.size,
        aspectLabel: analysis.aspectLabel,
        fitMode: opts.fitMode,
        mediaType: analysis.mediaType,
      });
    }
    return () => {
      if (adjusted?.previewUrl && adjusted.previewUrl !== analysis.objectUrl) {
        URL.revokeObjectURL(adjusted.previewUrl);
      }
    };
  }, []);

  const generatePreview = async () => {
    setErrMsg(null);
    setRendering(true);
    try {
      const res = await renderAdjustedBanner(file, analysis, opts, spec);
      setAdjusted((prev) => {
        if (prev?.previewUrl && prev.previewUrl !== analysis.objectUrl) {
          URL.revokeObjectURL(prev.previewUrl);
        }
        return res;
      });
      setStep('PREVIEW');
    } catch (e) {
      setErrMsg((e as Error).message);
    } finally {
      setRendering(false);
    }
  };

  const handleConfirm = async () => {
    setErrMsg(null);
    setUploading(true);
    try {
      const target =
        adjusted ??
        (analysis.caseType === 'DIRECT_READY'
          ? {
              file,
              previewUrl: analysis.objectUrl,
              widthPx: analysis.widthPx,
              heightPx: analysis.heightPx,
              sizeBytes: file.size,
              aspectLabel: analysis.aspectLabel,
              fitMode: opts.fitMode,
              mediaType: analysis.mediaType,
            }
          : await renderAdjustedBanner(file, analysis, opts, spec));
      await onConfirmUpload(target);
    } catch (e) {
      setErrMsg((e as Error).message);
      setUploading(false);
    }
  };

  const bgCss =
    opts.bgStyle === 'SOLID_TEAL'
      ? '#0F766E'
      : opts.bgStyle === 'DARK'
        ? '#0F172A'
        : opts.bgStyle === 'LIGHT'
          ? '#F8FAFC'
          : 'linear-gradient(135deg, #0F766E, #14B8A6)';

  const aspectNum = spec.recommendedWidthPx / spec.recommendedHeightPx;

  return (
    <div className="modal-backdrop" onClick={uploading ? undefined : onCancel}>
      <div className="modal-card" style={{ maxWidth: 860, width: '96%', maxHeight: '92vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <h3 className="section-title" style={{ marginBottom: 2 }}>
              Smart Home Slider Auto-Resizer & Preview
            </h3>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Target: <strong>{spec.recommendedWidthPx}×{spec.recommendedHeightPx}px</strong> ({spec.aspectRatio}) •
              Uploaded: <strong>{analysis.widthPx}×{analysis.heightPx}px</strong> ({analysis.aspectLabel}) •{' '}
              <strong>{Math.round(analysis.sizeBytes / 1024)} KB</strong>
            </div>
          </div>
          <button className="btn ghost sm" disabled={uploading} onClick={onCancel}><X size={15} /></button>
        </div>

        {/* Analysis Status Banner */}
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 10,
            marginBottom: 12,
            fontSize: 12.5,
            background: analysis.caseType === 'DIRECT_READY' ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)',
            border: `1px solid ${analysis.caseType === 'DIRECT_READY' ? '#10b981' : '#f59e0b'}`,
          }}
        >
          {analysis.caseType === 'DIRECT_READY' ? (
            <strong>Ready for Direct Upload: Aspect ratio and dimensions already match the Home Page Slider cleanly.</strong>
          ) : (
            <div>
              <strong>Adjustment Recommended before Upload (Zero Auto-Crop Loss):</strong>
              <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                {analysis.reasons.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </div>
          )}
        </div>

        {errMsg && (
          <div style={{ padding: 10, borderRadius: 8, background: 'rgba(239,68,68,0.15)', color: '#fca5a5', marginBottom: 12, fontSize: 12.5 }}>
            {errMsg}
          </div>
        )}

        {step === 'ADJUST' && (
          <div>
            {/* Fitting Mode + Zoom + Background Controls */}
            <div className="form-grid" style={{ marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Fitting Mode</div>
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className={`btn sm ${opts.fitMode === 'CONTAIN' ? '' : 'ghost'}`}
                    onClick={() => setOpts((o) => ({ ...o, fitMode: 'CONTAIN', zoom: 1, panX: 0, panY: 0 }))}
                  >
                    <Maximize2 size={13} /> Fit / Contain (Show All)
                  </button>
                  <button
                    type="button"
                    className={`btn sm ${opts.fitMode === 'COVER' ? '' : 'ghost'}`}
                    onClick={() => setOpts((o) => ({ ...o, fitMode: 'COVER', zoom: 1, panX: 0, panY: 0 }))}
                  >
                    <Scissors size={13} /> Fill / Cover (Crop)
                  </button>
                </div>
              </div>

              <label className="field">
                <span>Zoom ({opts.zoom.toFixed(2)}x)</span>
                <input
                  type="range"
                  min={opts.fitMode === 'CONTAIN' ? 0.8 : 1.0}
                  max={2.6}
                  step={0.05}
                  value={opts.zoom}
                  disabled={analysis.mediaType === 'MP4'}
                  onChange={(e) => setOpts((o) => ({ ...o, zoom: Number(e.target.value) }))}
                />
              </label>

              <label className="field">
                <span>Padding Backdrop (for Fit/Contain)</span>
                <select
                  value={opts.bgStyle}
                  onChange={(e) => setOpts((o) => ({ ...o, bgStyle: e.target.value as AdjustOptions['bgStyle'] }))}
                >
                  <option value="TEAL_GRADIENT">Dukan Emerald Gradient</option>
                  <option value="SOLID_TEAL">Solid Teal (#0F766E)</option>
                  <option value="DARK">Dark Slate (#0F172A)</option>
                  <option value="LIGHT">Clean White (#F8FAFC)</option>
                </select>
              </label>
            </div>

            {/* Interactive Home Slider Frame Editor */}
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>
              <Move size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              {analysis.mediaType === 'MP4'
                ? 'Live MP4 Home Banner Frame Guide (aspect 8:3)'
                : 'Drag inside the Home Slider frame to reposition • Matches real Android border radius (22dp) & proportions'}
            </div>
            <div
              onPointerDown={(e) => {
                if (analysis.mediaType === 'MP4') return;
                dragStartRef.current = { x: e.clientX, y: e.clientY, panX: opts.panX, panY: opts.panY };
              }}
              onPointerMove={(e) => {
                const start = dragStartRef.current;
                if (!start) return;
                const dx = (e.clientX - start.x) / 140;
                const dy = (e.clientY - start.y) / 90;
                setOpts((o) => ({
                  ...o,
                  panX: Math.max(-1, Math.min(1, start.panX + dx)),
                  panY: Math.max(-1, Math.min(1, start.panY + dy)),
                }));
              }}
              onPointerUp={() => { dragStartRef.current = null; }}
              onPointerLeave={() => { dragStartRef.current = null; }}
              style={{
                width: '100%',
                maxWidth: 640,
                margin: '0 auto',
                aspectRatio: String(aspectNum),
                borderRadius: spec.borderRadiusDp,
                background: bgCss,
                overflow: 'hidden',
                position: 'relative',
                border: '2px dashed rgba(255,255,255,0.45)',
                cursor: analysis.mediaType === 'MP4' ? 'default' : 'grab',
                userSelect: 'none',
              }}
            >
              {analysis.mediaType === 'MP4' ? (
                <video
                  src={analysis.objectUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  style={{ width: '100%', height: '100%', objectFit: opts.fitMode === 'COVER' ? 'cover' : 'contain' }}
                />
              ) : (
                <img
                  src={analysis.objectUrl}
                  alt="Adjust preview"
                  draggable={false}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: opts.fitMode === 'COVER' ? 'cover' : 'contain',
                    transform: `translate(${opts.panX * 22}%, ${opts.panY * 22}%) scale(${opts.zoom})`,
                    transformOrigin: 'center center',
                  }}
                />
              )}
            </div>

            <div className="row" style={{ justifyContent: 'space-between', marginTop: 16 }}>
              <button type="button" className="btn ghost" onClick={() => setOpts(defaultOpts)}>
                <RotateCcw size={14} /> Reset
              </button>
              <div className="row">
                <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
                <button type="button" className="btn" disabled={rendering} onClick={() => void generatePreview()}>
                  {rendering ? 'Rendering High-Quality Output...' : 'Preview Final Banner ›'}
                </button>
              </div>
            </div>
          </div>
        )}

        {step === 'PREVIEW' && adjusted && (
          <div>
            <div className="grid" style={{ gap: 14, marginBottom: 14 }}>
              <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 12, border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                  Original ({analysis.widthPx}×{analysis.heightPx} • {Math.round(analysis.sizeBytes / 1024)} KB)
                </div>
                <div style={{ height: 150, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0b1220', borderRadius: 10, overflow: 'hidden' }}>
                  {analysis.mediaType === 'MP4' ? (
                    <video src={analysis.objectUrl} muted loop autoPlay playsInline style={{ maxWidth: '100%', maxHeight: '100%' }} />
                  ) : (
                    <img src={analysis.objectUrl} alt="Original" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                  )}
                </div>
              </div>

              <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 12, border: '1px solid #10b981' }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: '#34d399' }}>
                  Final Home Banner ({adjusted.widthPx}×{adjusted.heightPx} • {Math.round(adjusted.sizeBytes / 1024)} KB • {adjusted.fitMode})
                </div>
                <div
                  style={{
                    width: '100%',
                    aspectRatio: String(aspectNum),
                    borderRadius: spec.borderRadiusDp,
                    background: bgCss,
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {adjusted.mediaType === 'MP4' ? (
                    <video
                      src={adjusted.previewUrl}
                      muted
                      loop
                      autoPlay
                      playsInline
                      style={{ width: '100%', height: '100%', objectFit: adjusted.fitMode === 'COVER' ? 'cover' : 'contain' }}
                    />
                  ) : (
                    <img
                      src={adjusted.previewUrl}
                      alt="Final Banner"
                      style={{ width: '100%', height: '100%', objectFit: adjusted.fitMode === 'COVER' ? 'cover' : 'contain' }}
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div className="row">
                <button type="button" className="btn ghost" disabled={uploading} onClick={() => setStep('ADJUST')}>Adjust Again</button>
                <button type="button" className="btn ghost" disabled={uploading} onClick={() => { setOpts(defaultOpts); setStep('ADJUST'); }}>
                  <RotateCcw size={14} /> Reset
                </button>
              </div>
              <div className="row">
                <button type="button" className="btn ghost" disabled={uploading} onClick={onCancel}>Cancel</button>
                <button type="button" className="btn" disabled={uploading} onClick={() => void handleConfirm()}>
                  <Check size={15} /> {uploading ? 'Uploading to S3...' : 'Confirm & Upload'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
