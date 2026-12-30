import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  Film,
  GripVertical,
  Image as ImageIcon,
  Ruler,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadCsv, uploadAdminMediaFile } from '../api';
import {
  AdjustedBannerResult,
  MediaAnalysis,
  analyzeMediaFile,
  extractBannerSpec,
} from '../utils/bannerResizer';
import { BannerResizerModal } from './BannerResizerModal';
import { Rec } from './StudioTabs';

const DESTINATIONS = [
  '/new-bill',
  '/home',
  '/khata',
  '/products',
  '/customers',
  '/reports',
  '/expenses',
  '/staff',
  '/purchases',
  '/cash',
  '/sales',
  '/subscription',
  '/support',
  '/profile',
  '/settings',
];

interface BannerSliderTabProps {
  token: string;
  banners: Rec[];
  sliderConfig: Rec;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}

export function BannerAndSliderTab(props: BannerSliderTabProps) {
  const { token, banners, sliderConfig, onReload, onToast, onConfirm } = props;
  const spec = extractBannerSpec(sliderConfig);

  // Slider Controller state
  const [showHomeSlider, setShowHomeSlider] = useState(sliderConfig.showHomeSlider !== false);
  const [autoPlay, setAutoPlay] = useState(sliderConfig.autoPlay !== false);
  const [manualSwipe, setManualSwipe] = useState(sliderConfig.manualSwipe !== false);
  const [slideDurationMs, setSlideDurationMs] = useState(String(sliderConfig.slideDurationMs ?? 4000));
  const [transitionAnimation, setTransitionAnimation] = useState(String(sliderConfig.transitionAnimation ?? 'slide'));
  const [defaultFitMode, setDefaultFitMode] = useState<'CONTAIN' | 'COVER'>(spec.defaultFitMode);
  const [previewIdx, setPreviewIdx] = useState(0);

  useEffect(() => {
    setShowHomeSlider(sliderConfig.showHomeSlider !== false);
    setAutoPlay(sliderConfig.autoPlay !== false);
    setManualSwipe(sliderConfig.manualSwipe !== false);
    setSlideDurationMs(String(sliderConfig.slideDurationMs ?? 4000));
    setTransitionAnimation(String(sliderConfig.transitionAnimation ?? 'slide'));
    setDefaultFitMode(String(sliderConfig.defaultFitMode ?? 'CONTAIN').toUpperCase() === 'COVER' ? 'COVER' : 'CONTAIN');
  }, [sliderConfig]);

  // Banner form state
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState('PROMO');
  const [mediaType, setMediaType] = useState('IMAGE');
  const [fitMode, setFitMode] = useState<'CONTAIN' | 'COVER'>('CONTAIN');
  const [showTextOverlay, setShowTextOverlay] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [fallbackImageUrl, setFallbackImageUrl] = useState('');
  const [clickActionType, setClickActionType] = useState('INTERNAL');
  const [ctaLabel, setCtaLabel] = useState('Open');
  const [ctaTarget, setCtaTarget] = useState('/new-bill');
  const [language, setLanguage] = useState('ALL');
  const [priority, setPriority] = useState('10');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [uploadingPct, setUploadingPct] = useState(0);
  const [dragBannerId, setDragBannerId] = useState<string | null>(null);

  // Smart Auto-Resizer workflow state
  const [pendingResizer, setPendingResizer] = useState<{
    file: File;
    analysis: MediaAnalysis;
    target: 'primary' | 'fallback';
  } | null>(null);
  const [uploadAnalysisNote, setUploadAnalysisNote] = useState<string | null>(null);
  const [uploadErrorNote, setUploadErrorNote] = useState<string | null>(null);

  const carouselSlides = banners.filter(
    (b) => String(b.placement ?? 'HOME_CAROUSEL').toUpperCase() === 'HOME_CAROUSEL' && b.isActive,
  );

  useEffect(() => {
    if (!autoPlay || carouselSlides.length <= 1) return;
    const ms = Math.max(1500, Number(slideDurationMs || 4000));
    const timer = setInterval(() => {
      setPreviewIdx((i) => (i + 1) % carouselSlides.length);
    }, ms);
    return () => clearInterval(timer);
  }, [autoPlay, slideDurationMs, carouselSlides.length]);

  const resetBannerForm = () => {
    setEditingBannerId(null);
    setTitle('');
    setSubtitle('');
    setBody('');
    setType('PROMO');
    setMediaType('IMAGE');
    setFitMode('CONTAIN');
    setShowTextOverlay(false);
    setImageUrl('');
    setFallbackImageUrl('');
    setClickActionType('INTERNAL');
    setCtaLabel('Open');
    setCtaTarget('/new-bill');
    setLanguage('ALL');
    setPriority('10');
    setStartsAt('');
    setEndsAt('');
    setScheduledFor('');
    setUploadAnalysisNote(null);
    setUploadErrorNote(null);
  };

  const saveSliderSettings = async () => {
    try {
      await apiFetch(
        '/admin/banners/slider-config',
        {
          method: 'PUT',
          body: JSON.stringify({
            showHomeSlider,
            autoPlay,
            manualSwipe,
            slideDurationMs: Number(slideDurationMs || 4000),
            transitionAnimation,
            aspectRatio: spec.aspectRatio,
            defaultFitMode,
          }),
        },
        token,
      );
      await onReload();
      onToast('Home Page Slider configuration saved & synced.');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleSelectMediaFile = async (file: File, target: 'primary' | 'fallback') => {
    setUploadErrorNote(null);
    setUploadAnalysisNote(null);
    const analysis = await analyzeMediaFile(file, spec);
    if (!analysis.valid) {
      setUploadErrorNote(analysis.error || 'Unsupported file.');
      onToast(analysis.error || 'Unsupported file.');
      return;
    }
    setPendingResizer({ file, analysis, target });
  };

  const handleConfirmUpload = async (res: AdjustedBannerResult) => {
    if (!pendingResizer) return;
    const { target, analysis } = pendingResizer;
    setUploadingPct(5);
    try {
      const up = await uploadAdminMediaFile(res.file, 'BANNER', token, setUploadingPct, ['home-banner']);
      if (target === 'primary') {
        setImageUrl(up.publicUrl);
        setMediaType(res.mediaType);
        setFitMode(res.fitMode);
        setUploadAnalysisNote(
          `Approved & Uploaded: Original ${analysis.widthPx}×${analysis.heightPx} (${Math.round(analysis.sizeBytes / 1024)} KB) -> Final ${res.widthPx}×${res.heightPx}px (${Math.round(res.sizeBytes / 1024)} KB, ${res.aspectLabel}, ${res.fitMode}).`,
        );
      } else {
        setFallbackImageUrl(up.publicUrl);
      }
      URL.revokeObjectURL(analysis.objectUrl);
      if (res.previewUrl !== analysis.objectUrl) URL.revokeObjectURL(res.previewUrl);
      setPendingResizer(null);
      onToast(`Uploaded final banner (${res.widthPx}×${res.heightPx}px) to S3!`);
    } finally {
      setUploadingPct(0);
    }
  };

  const saveBanner = async (mode: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED') => {
    try {
      if (mode === 'SCHEDULED' && !scheduledFor) {
        onToast('Pick a scheduled publish date/time first.');
        return;
      }
      const payload = {
        title: title.trim() || 'Home Promo Banner',
        subtitle,
        body: body.trim() || title.trim() || 'Tap to open',
        type,
        placement: 'HOME_CAROUSEL',
        mediaType,
        fitMode,
        showTextOverlay,
        imageUrl: imageUrl.trim() || undefined,
        fallbackImageUrl: fallbackImageUrl.trim() || undefined,
        clickActionType,
        ctaLabel,
        ctaTarget: clickActionType === 'NONE' ? '' : ctaTarget,
        language,
        priority: Number(priority || 10),
        aspectRatio: spec.aspectRatio,
        startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
        endsAt: endsAt ? new Date(endsAt).toISOString() : undefined,
        scheduledFor: mode === 'SCHEDULED' && scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
        status: mode,
        isActive: mode === 'PUBLISHED',
      };
      if (editingBannerId) {
        await apiFetch(`/admin/banners/${editingBannerId}`, { method: 'PUT', body: JSON.stringify(payload) }, token);
        onToast(`Home Banner updated (${mode}).`);
      } else {
        await apiFetch('/admin/banners', { method: 'POST', body: JSON.stringify(payload) }, token);
        onToast(`Home Banner saved (${mode}).`);
      }
      resetBannerForm();
      await onReload();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const moveOrReorder = async (orderedIds: string[]) => {
    try {
      await apiFetch('/admin/banners/reorder', { method: 'POST', body: JSON.stringify({ orderedIds }) }, token);
      await onReload();
      onToast('Home banner order updated.');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const activeSlide = carouselSlides[previewIdx % Math.max(1, carouselSlides.length)] ?? null;
  const nextSlide = carouselSlides.length > 1 ? carouselSlides[(previewIdx + 1) % carouselSlides.length] : null;
  const sliderRatioNum = spec.recommendedWidthPx / spec.recommendedHeightPx;

  const renderLiveSlideContent = (s: Rec) => {
    const url = String(s.imageUrl ?? '').trim();
    const mt = String(s.mediaType ?? 'IMAGE').toUpperCase();
    const fit = String(s.fitMode ?? defaultFitMode).toUpperCase() === 'COVER' ? 'cover' : 'contain';
    const overlay = Boolean(s.showTextOverlay);
    if (url.startsWith('https://')) {
      return (
        <div style={{ width: '100%', height: '100%', position: 'relative' }}>
          {mt === 'MP4' ? (
            <video src={url} autoPlay muted loop playsInline style={{ width: '100%', height: '100%', objectFit: fit }} />
          ) : (
            <img src={url} alt={String(s.title ?? '')} style={{ width: '100%', height: '100%', objectFit: fit }} />
          )}
          {overlay && String(s.title ?? '').trim() && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                padding: '12px 12px 8px',
                background: 'linear-gradient(to top, rgba(0,0,0,0.6), transparent)',
                color: '#fff',
                fontWeight: 700,
                fontSize: 12.5,
              }}
            >
              {String(s.title)}
            </div>
          )}
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 14, width: '100%' }}>
        <ImageIcon size={34} color="#fff" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 15, color: '#fff' }}>{String(s.title ?? '')}</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.85)' }}>{String(s.body ?? '')}</div>
        </div>
        {String(s.ctaLabel ?? '').trim() && (
          <div style={{ background: 'rgba(255,255,255,0.2)', color: '#fff', padding: '4px 10px', borderRadius: 10, fontSize: 11, fontWeight: 700 }}>
            {String(s.ctaLabel)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      {/* 1. CANONICAL DIMENSION GUIDE + HOME SLIDER CONTROLLER + LIVE ANDROID PREVIEW */}
      <div className="split-studio" style={{ marginBottom: 14 }}>
        <div>
          {/* Recommended Banner Dimensions Card (Task 2) */}
          <div className="panel" style={{ marginBottom: 14 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <h3 className="section-title" style={{ marginBottom: 0 }}>
                <Ruler size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Recommended Banner Dimensions (Synced from App Layout)
              </h3>
              <span className="badge info">Canonical Ratio {spec.aspectRatio}</span>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 10 }}>
              <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>Recommended Size</div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>{spec.recommendedWidthPx} × {spec.recommendedHeightPx} px</div>
              </div>
              <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>Canonical Aspect Ratio</div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>{spec.aspectRatio} ({sliderRatioNum.toFixed(2)}:1)</div>
              </div>
              <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>Supported Formats</div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{spec.supportedFormats.join(', ')}</div>
              </div>
              <div style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>Max File Size / GIF</div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{spec.maxFileSizeMb} MB ({spec.maxVideoSizeMb} MB MP4) • GIF ≤ {spec.maxGifDimension}</div>
              </div>
            </div>
            <div
              style={{
                border: '1px dashed var(--border)',
                borderRadius: 12,
                padding: 10,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                fontSize: 12,
                color: 'var(--muted)',
              }}
            >
              <div
                style={{
                  width: 96,
                  aspectRatio: String(sliderRatioNum),
                  borderRadius: 8,
                  background: 'linear-gradient(135deg, #0F766E, #14B8A6)',
                  color: '#fff',
                  fontSize: 10,
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {spec.recommendedWidthPx}×{spec.recommendedHeightPx}
              </div>
              <span>
                Design/export dimensions are <strong>{spec.recommendedWidthPx}×{spec.recommendedHeightPx}px</strong> (@3x).
                The Android Home Slider scales responsively at <strong>{Math.round(spec.viewportFraction * 100)}%</strong> screen width
                (preserving exact {spec.aspectRatio} aspect ratio with {spec.borderRadiusDp}dp corners) without cropping or stretching.
              </span>
            </div>
          </div>

          {/* Home Slider Behavior Controls */}
          <div className="panel">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <h3 className="section-title" style={{ marginBottom: 0 }}>
                <SlidersHorizontal size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Home Page Sliding Banner Settings
              </h3>
              <button className="btn" onClick={() => void saveSliderSettings()}>
                <Send size={14} /> Save Slider Settings
              </button>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>Show Home Slider</span>
                <select value={showHomeSlider ? 'true' : 'false'} onChange={(e) => setShowHomeSlider(e.target.value === 'true')}>
                  <option value="true">Visible on Home Screen</option>
                  <option value="false">Hidden on Home Screen</option>
                </select>
              </label>
              <label className="field">
                <span>Auto-Slide</span>
                <select value={autoPlay ? 'true' : 'false'} onChange={(e) => setAutoPlay(e.target.value === 'true')}>
                  <option value="true">Enabled</option>
                  <option value="false">Manual Swipe Only</option>
                </select>
              </label>
              <label className="field">
                <span>Manual Swipe</span>
                <select value={manualSwipe ? 'true' : 'false'} onChange={(e) => setManualSwipe(e.target.value === 'true')}>
                  <option value="true">Allowed</option>
                  <option value="false">Locked</option>
                </select>
              </label>
              <label className="field">
                <span>Slide Duration (ms)</span>
                <input type="number" min={1500} max={20000} step={500} value={slideDurationMs} onChange={(e) => setSlideDurationMs(e.target.value)} />
              </label>
              <label className="field">
                <span>Transition Animation</span>
                <select value={transitionAnimation} onChange={(e) => setTransitionAnimation(e.target.value)}>
                  <option value="slide">Smooth Slide</option>
                  <option value="fade">Cross Fade</option>
                  <option value="zoom">Zoom Scale</option>
                </select>
              </label>
              <label className="field">
                <span>Default Image Fitting</span>
                <select value={defaultFitMode} onChange={(e) => setDefaultFitMode(e.target.value as 'CONTAIN' | 'COVER')}>
                  <option value="CONTAIN">Fit / Contain (Show Complete Banner)</option>
                  <option value="COVER">Fill / Cover (Controlled Crop)</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        {/* LIVE HOME PAGE SLIDER PREVIEW (Task 5) */}
        <div className="panel" style={{ alignSelf: 'start' }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>Exact Android Home Slider Preview</h3>
            <span className="badge info">{carouselSlides.length} active</span>
          </div>
          {!showHomeSlider ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', border: '1px dashed var(--border)', borderRadius: 12 }}>
              Home Slider is currently hidden via toggle.
            </div>
          ) : activeSlide ? (
            <div>
              {/* Simulated Phone Width (360dp scale) showing 0.92 viewport + next-slide peek + dots */}
              <div style={{ background: '#F8FAFC', padding: '14px 0 12px 14px', borderRadius: 18, border: '1px solid var(--border)', overflow: 'hidden' }}>
                <div style={{ display: 'flex', gap: spec.horizontalMarginDp * 2, alignItems: 'stretch' }}>
                  <div
                    style={{
                      width: `${Math.round(spec.viewportFraction * 100)}%`,
                      flexShrink: 0,
                      aspectRatio: String(sliderRatioNum),
                      borderRadius: spec.borderRadiusDp,
                      overflow: 'hidden',
                      background: 'linear-gradient(135deg, #0F766E, #14B8A6)',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    {renderLiveSlideContent(activeSlide)}
                  </div>
                  {nextSlide && (
                    <div
                      style={{
                        width: '18%',
                        flexShrink: 0,
                        aspectRatio: String(sliderRatioNum),
                        borderRadius: spec.borderRadiusDp,
                        overflow: 'hidden',
                        background: 'linear-gradient(135deg, #0F766E, #14B8A6)',
                        opacity: 0.72,
                      }}
                    >
                      {renderLiveSlideContent(nextSlide)}
                    </div>
                  )}
                </div>
                {carouselSlides.length > 1 && (
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginTop: 8, paddingRight: 14 }}>
                    {carouselSlides.map((s, idx) => (
                      <button
                        key={String(s.id)}
                        type="button"
                        onClick={() => setPreviewIdx(idx)}
                        style={{
                          width: idx === previewIdx % carouselSlides.length ? 16 : 6,
                          height: 6,
                          borderRadius: 4,
                          border: 0,
                          cursor: 'pointer',
                          background: idx === previewIdx % carouselSlides.length ? '#0F766E' : '#CBD5E1',
                          padding: 0,
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 8 }}>
                Preview uses exact Android ratio ({spec.aspectRatio}), {spec.borderRadiusDp}dp corner radius, {Math.round(spec.viewportFraction * 100)}% viewport peek, and {transitionAnimation} transition.
              </div>
            </div>
          ) : (
            <div style={{ padding: 20, borderRadius: 14, background: 'var(--surface-2)', color: 'var(--muted)', fontSize: 12.5 }}>
              No custom Home Slider banners active — app displays built-in offline tip slides cleanly.
            </div>
          )}
        </div>
      </div>

      {/* 2. HOME BANNER CREATOR WITH SMART AUTO-RESIZER */}
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="section-title" style={{ marginBottom: 2 }}>Home Page Sliding Banners ({banners.length})</h3>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Upload Image, Animated GIF, or MP4 — Smart Auto-Resizer inspects dimensions & ratio and prepares an approved fit before S3 upload.
            </div>
          </div>
          <button className="btn ghost sm" onClick={() => void downloadCsv('banners', token)}>
            <Download size={14} /> Export CSV
          </button>
        </div>

        {uploadErrorNote && (
          <div style={{ padding: 10, borderRadius: 10, background: 'rgba(239,68,68,0.14)', border: '1px solid var(--danger)', marginBottom: 12, fontSize: 12.5 }}>
            {uploadErrorNote}
          </div>
        )}
        {uploadAnalysisNote && (
          <div style={{ padding: 10, borderRadius: 10, background: 'rgba(16,185,129,0.12)', border: '1px solid #10b981', marginBottom: 12, fontSize: 12.5 }}>
            <CheckCircle2 size={14} style={{ verticalAlign: 'middle', marginRight: 6, color: '#10b981' }} />
            {uploadAnalysisNote}
          </div>
        )}

        <div className="form-grid" style={{ marginBottom: 14 }}>
          <label className="field"><span>Title *</span><input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Diwali Dhamaka Sale" /></label>
          <label className="field"><span>Subtitle</span><input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></label>
          <label className="field"><span>Description *</span><input required value={body} onChange={(e) => setBody(e.target.value)} placeholder="Tap to view offers" /></label>
          <label className="field">
            <span>Fallback Gradient Style</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="PROMO">PROMO (Teal Emerald)</option>
              <option value="INFO">INFO (Royal Blue)</option>
              <option value="WARNING">WARNING (Amber)</option>
            </select>
          </label>
          <label className="field">
            <span>Upload Banner (Smart Auto-Resizer)</span>
            <div className="row" style={{ gap: 6 }}>
              <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://... (auto-filled after confirm)" style={{ flex: 1 }} />
              <label className="btn sm" style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}>
                <Upload size={13} /> {uploadingPct > 0 ? `${uploadingPct}%` : 'Choose Media'}
                <input
                  type="file"
                  hidden
                  accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,image/*,video/mp4"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleSelectMediaFile(f, 'primary');
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </label>
          <label className="field">
            <span>Fitting Mode in App</span>
            <select value={fitMode} onChange={(e) => setFitMode(e.target.value as 'CONTAIN' | 'COVER')}>
              <option value="CONTAIN">Fit / Contain (Show Complete Image)</option>
              <option value="COVER">Fill / Cover (Edge-to-Edge Crop)</option>
            </select>
          </label>
          <label className="field">
            <span>Media Format</span>
            <select value={mediaType} onChange={(e) => setMediaType(e.target.value)}>
              <option value="IMAGE">Image (JPG/PNG/WebP)</option>
              <option value="GIF">Animated GIF</option>
              <option value="WEBP">Animated WebP</option>
              <option value="MP4">MP4 Video</option>
            </select>
          </label>
          <label className="field">
            <span>Fallback Image (Optional for GIF/MP4)</span>
            <div className="row" style={{ gap: 6 }}>
              <input value={fallbackImageUrl} onChange={(e) => setFallbackImageUrl(e.target.value)} placeholder="https://..." style={{ flex: 1 }} />
              <label className="btn ghost sm" style={{ cursor: 'pointer' }}>
                <Upload size={13} />
                <input
                  type="file"
                  hidden
                  accept=".jpg,.jpeg,.png,.webp,image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleSelectMediaFile(f, 'fallback');
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </label>
          <label className="field">
            <span>Click Action</span>
            <select value={clickActionType} onChange={(e) => setClickActionType(e.target.value)}>
              <option value="INTERNAL">Internal App Screen</option>
              <option value="REMOTE_PAGE">Dynamic Remote Page (/page/...)</option>
              <option value="URL">External Link (https://...)</option>
              <option value="NONE">Non-Clickable</option>
            </select>
          </label>
          <label className="field">
            <span>Destination Target</span>
            {clickActionType === 'INTERNAL' ? (
              <select value={ctaTarget} onChange={(e) => setCtaTarget(e.target.value)}>
                {DESTINATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            ) : (
              <input value={ctaTarget} onChange={(e) => setCtaTarget(e.target.value)} disabled={clickActionType === 'NONE'} placeholder={clickActionType === 'URL' ? 'https://...' : '/page/offer'} />
            )}
          </label>
          <label className="field"><span>CTA Label</span><input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} /></label>
          <label className="field">
            <span>Language</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="ALL">ALL</option><option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option>
            </select>
          </label>
          <label className="field"><span>Priority</span><input type="number" value={priority} onChange={(e) => setPriority(e.target.value)} /></label>
          <label className="field"><span>Starts At</span><input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
          <label className="field"><span>Expires At</span><input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
          <label className="field"><span>Schedule Future Publish</span><input type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} /></label>
        </div>

        <label className="row" style={{ gap: 8, marginBottom: 14, fontSize: 12.5, cursor: 'pointer' }}>
          <input type="checkbox" checked={showTextOverlay} onChange={(e) => setShowTextOverlay(e.target.checked)} />
          <span>Show Title/CTA text bar overlaid on top of uploaded image (off by default so banner artwork is completely unobstructed)</span>
        </label>

        <div className="row" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
          <button className="btn" type="button" onClick={() => void saveBanner('PUBLISHED')}>
            {editingBannerId ? 'Update & Publish Now' : 'Publish Home Banner Now'}
          </button>
          <button className="btn ghost" type="button" onClick={() => void saveBanner('DRAFT')}>Save as Draft</button>
          <button className="btn ghost" type="button" onClick={() => void saveBanner('SCHEDULED')}>Schedule Publish</button>
          {editingBannerId && <button className="btn ghost" type="button" onClick={resetBannerForm}>Cancel Edit</button>}
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Order (Drag)</th>
                <th>Preview</th>
                <th>Banner</th>
                <th>Fit & Stats</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {banners.length === 0 ? (
                <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No banners configured yet.</td></tr>
              ) : banners.map((b, idx) => {
                const id = String(b.id);
                const img = String(b.imageUrl ?? '');
                const mt = String(b.mediaType ?? 'IMAGE');
                const bFit = String(b.fitMode ?? 'CONTAIN');
                return (
                  <tr
                    key={id}
                    draggable
                    onDragStart={() => setDragBannerId(id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (!dragBannerId || dragBannerId === id) return;
                      const ids = banners.map((x) => String(x.id));
                      const from = ids.indexOf(dragBannerId);
                      const to = ids.indexOf(id);
                      if (from >= 0 && to >= 0) {
                        ids.splice(from, 1);
                        ids.splice(to, 0, dragBannerId);
                        void moveOrReorder(ids);
                      }
                      setDragBannerId(null);
                    }}
                  >
                    <td>
                      <div className="row" style={{ gap: 4, cursor: 'grab' }}>
                        <GripVertical size={14} />
                        <button
                          className="btn ghost sm"
                          disabled={idx === 0}
                          onClick={() => {
                            const ids = banners.map((x) => String(x.id));
                            [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
                            void moveOrReorder(ids);
                          }}
                        ><ArrowUp size={12} /></button>
                        <button
                          className="btn ghost sm"
                          disabled={idx === banners.length - 1}
                          onClick={() => {
                            const ids = banners.map((x) => String(x.id));
                            [ids[idx + 1], ids[idx]] = [ids[idx], ids[idx + 1]];
                            void moveOrReorder(ids);
                          }}
                        ><ArrowDown size={12} /></button>
                      </div>
                    </td>
                    <td>
                      <div style={{ width: 96, height: 36, borderRadius: 8, overflow: 'hidden', background: '#0F766E', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {img ? (
                          mt === 'MP4' ? <Film size={16} color="#fff" /> : <img src={img} alt={String(b.title)} style={{ width: '100%', height: '100%', objectFit: bFit === 'COVER' ? 'cover' : 'contain' }} />
                        ) : <ImageIcon size={16} color="#fff" />}
                      </div>
                    </td>
                    <td>
                      <strong>{String(b.title)}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{String(b.body)}</div>
                      <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>{mt} • {String(b.language ?? 'ALL')} • Target: {String(b.ctaTarget ?? '—')}</div>
                    </td>
                    <td>
                      <div style={{ fontSize: 11.5 }}>{bFit}</div>
                      <div>{String(b.impressions ?? 0)} imp / {String(b.clicks ?? 0)} clk</div>
                      <div style={{ fontSize: 11, color: Number(b.mediaErrors ?? 0) > 0 ? 'var(--danger)' : 'var(--muted)' }}>
                        Errors: {String(b.mediaErrors ?? 0)}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${b.isActive ? '' : 'off'}`}>{String(b.status ?? (b.isActive ? 'PUBLISHED' : 'PAUSED'))}</span>
                    </td>
                    <td className="row" style={{ flexWrap: 'wrap' }}>
                      <button className="btn ghost sm" onClick={() => {
                        setEditingBannerId(id);
                        setTitle(String(b.title ?? ''));
                        setSubtitle(String(b.subtitle ?? ''));
                        setBody(String(b.body ?? ''));
                        setType(String(b.type ?? 'PROMO'));
                        setMediaType(String(b.mediaType ?? 'IMAGE'));
                        setFitMode(String(b.fitMode ?? 'CONTAIN').toUpperCase() === 'COVER' ? 'COVER' : 'CONTAIN');
                        setShowTextOverlay(Boolean(b.showTextOverlay));
                        setImageUrl(String(b.imageUrl ?? ''));
                        setFallbackImageUrl(String(b.fallbackImageUrl ?? ''));
                        setClickActionType(String(b.clickActionType ?? 'INTERNAL'));
                        setCtaLabel(String(b.ctaLabel ?? 'Open'));
                        setCtaTarget(String(b.ctaTarget ?? '/new-bill'));
                        setLanguage(String(b.language ?? 'ALL'));
                        setPriority(String(b.priority ?? 10));
                      }}>Edit</button>
                      <button className="btn ghost sm" title="Duplicate" onClick={async () => {
                        await apiFetch(`/admin/banners/${id}/duplicate`, { method: 'POST' }, token);
                        await onReload();
                        onToast('Banner duplicated as draft.');
                      }}><Copy size={13} /></button>
                      <button className="btn ghost sm" onClick={async () => {
                        await apiFetch(`/admin/banners/${id}/status?active=${!b.isActive}`, { method: 'PATCH' }, token);
                        await onReload();
                      }}>{b.isActive ? 'Pause' : 'Enable'}</button>
                      <button className="btn danger sm" onClick={() => onConfirm('Delete Banner', `Delete banner "${String(b.title)}"?`, async () => {
                        await apiFetch(`/admin/banners/${id}`, { method: 'DELETE' }, token);
                        await onReload();
                      })}><Trash2 size={13} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {pendingResizer && (
        <BannerResizerModal
          file={pendingResizer.file}
          analysis={pendingResizer.analysis}
          spec={spec}
          onCancel={() => {
            URL.revokeObjectURL(pendingResizer.analysis.objectUrl);
            setPendingResizer(null);
          }}
          onConfirmUpload={handleConfirmUpload}
        />
      )}
    </div>
  );
}
