import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Film,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadCsv, uploadAdminMediaFile } from '../api';
import { Rec } from './StudioTabs';

const BANNER_PLACEMENTS = [
  'HOME_CAROUSEL',
  'HOME_BELOW_SUMMARY',
  'HOME_BOTTOM',
  'KHATA_TOP',
  'PRODUCTS_TOP',
  'REPORTS_TOP',
  'SUBSCRIPTION_BOTTOM',
  'MORE_TOP',
  'TOP_BAR',
  'MODAL',
];

const DESTINATIONS = [
  '/home',
  '/new-bill',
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
  campaigns: Rec[];
  sliderConfig: Rec;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}

export function BannerAndSliderTab(props: BannerSliderTabProps) {
  const { token, banners, campaigns, sliderConfig, onReload, onToast, onConfirm } = props;

  // Slider Config state
  const [showHomeSlider, setShowHomeSlider] = useState(sliderConfig.showHomeSlider !== false);
  const [autoPlay, setAutoPlay] = useState(sliderConfig.autoPlay !== false);
  const [manualSwipe, setManualSwipe] = useState(sliderConfig.manualSwipe !== false);
  const [slideDurationMs, setSlideDurationMs] = useState(String(sliderConfig.slideDurationMs ?? 4000));
  const [transitionAnimation, setTransitionAnimation] = useState(String(sliderConfig.transitionAnimation ?? 'slide'));
  const [sliderAspectRatio, setSliderAspectRatio] = useState(String(sliderConfig.aspectRatio ?? '16:5'));
  const [sliderHeightDp, setSliderHeightDp] = useState(String(sliderConfig.heightDp ?? 124));
  const [previewIdx, setPreviewIdx] = useState(0);

  useEffect(() => {
    setShowHomeSlider(sliderConfig.showHomeSlider !== false);
    setAutoPlay(sliderConfig.autoPlay !== false);
    setManualSwipe(sliderConfig.manualSwipe !== false);
    setSlideDurationMs(String(sliderConfig.slideDurationMs ?? 4000));
    setTransitionAnimation(String(sliderConfig.transitionAnimation ?? 'slide'));
    setSliderAspectRatio(String(sliderConfig.aspectRatio ?? '16:5'));
    setSliderHeightDp(String(sliderConfig.heightDp ?? 124));
  }, [sliderConfig]);

  // Banner form state
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState('PROMO');
  const [placement, setPlacement] = useState('HOME_CAROUSEL');
  const [mediaType, setMediaType] = useState('IMAGE');
  const [imageUrl, setImageUrl] = useState('');
  const [fallbackImageUrl, setFallbackImageUrl] = useState('');
  const [clickActionType, setClickActionType] = useState('INTERNAL');
  const [ctaLabel, setCtaLabel] = useState('Open');
  const [ctaTarget, setCtaTarget] = useState('/new-bill');
  const [language, setLanguage] = useState('ALL');
  const [priority, setPriority] = useState('10');
  const [aspectRatio, setAspectRatio] = useState('16:5');
  const [campaignId, setCampaignId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [uploadingPct, setUploadingPct] = useState(0);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [dragBannerId, setDragBannerId] = useState<string | null>(null);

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
    setPlacement('HOME_CAROUSEL');
    setMediaType('IMAGE');
    setImageUrl('');
    setFallbackImageUrl('');
    setClickActionType('INTERNAL');
    setCtaLabel('Open');
    setCtaTarget('/new-bill');
    setLanguage('ALL');
    setPriority('10');
    setAspectRatio('16:5');
    setCampaignId('');
    setStartsAt('');
    setEndsAt('');
    setScheduledFor('');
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
            aspectRatio: sliderAspectRatio,
            heightDp: Number(sliderHeightDp || 124),
          }),
        },
        token,
      );
      await onReload();
      onToast('Home Page Slider configuration saved & published.');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const uploadSingleBannerMedia = async (file: File, target: 'primary' | 'fallback') => {
    setUploadingPct(1);
    try {
      const up = await uploadAdminMediaFile(file, 'BANNER', token, setUploadingPct, ['banner']);
      if (target === 'primary') {
        setImageUrl(up.publicUrl);
        setMediaType(
          up.contentType === 'video/mp4'
            ? 'MP4'
            : up.contentType === 'image/gif'
              ? 'GIF'
              : up.contentType === 'image/webp'
                ? 'WEBP'
                : 'IMAGE',
        );
      } else {
        setFallbackImageUrl(up.publicUrl);
      }
      onToast(`Uploaded ${file.name} (${Math.round(up.sizeBytes / 1024)} KB)`);
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setUploadingPct(0);
    }
  };

  const handleBulkUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBulkUploading(true);
    let created = 0;
    try {
      const arr = Array.from(files);
      for (let i = 0; i < arr.length; i += 1) {
        const f = arr[i];
        const up = await uploadAdminMediaFile(f, 'BANNER', token, setUploadingPct, ['banner', 'bulk']);
        const mt =
          up.contentType === 'video/mp4'
            ? 'MP4'
            : up.contentType === 'image/gif'
              ? 'GIF'
              : up.contentType === 'image/webp'
                ? 'WEBP'
                : 'IMAGE';
        const cleanTitle = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 60) || `Promo Slide ${i + 1}`;
        await apiFetch(
          '/admin/banners',
          {
            method: 'POST',
            body: JSON.stringify({
              title: cleanTitle,
              body: `Tap to explore ${cleanTitle}`,
              type: 'PROMO',
              placement,
              mediaType: mt,
              imageUrl: up.publicUrl,
              ctaLabel: 'Explore',
              ctaTarget: '/new-bill',
              clickActionType: 'INTERNAL',
              language: 'ALL',
              priority: (banners.length + i + 1) * 10,
              displayOrder: banners.length + i + 1,
              aspectRatio: sliderAspectRatio,
              status: 'PUBLISHED',
              isActive: true,
            }),
          },
          token,
        );
        created += 1;
      }
      await onReload();
      onToast(`Bulk uploaded and published ${created} banner(s)!`);
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setBulkUploading(false);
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
        title,
        subtitle,
        body,
        type,
        placement,
        mediaType,
        imageUrl: imageUrl.trim() || undefined,
        fallbackImageUrl: fallbackImageUrl.trim() || undefined,
        clickActionType,
        ctaLabel,
        ctaTarget: clickActionType === 'NONE' ? '' : ctaTarget,
        language,
        priority: Number(priority || 10),
        aspectRatio,
        campaignId: campaignId || null,
        startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
        endsAt: endsAt ? new Date(endsAt).toISOString() : undefined,
        scheduledFor: mode === 'SCHEDULED' && scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
        status: mode,
        isActive: mode === 'PUBLISHED',
      };
      if (editingBannerId) {
        await apiFetch(`/admin/banners/${editingBannerId}`, { method: 'PUT', body: JSON.stringify(payload) }, token);
        onToast(`Banner updated (${mode}).`);
      } else {
        await apiFetch('/admin/banners', { method: 'POST', body: JSON.stringify(payload) }, token);
        onToast(`Banner saved (${mode}).`);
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
      onToast('Banner display order saved.');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const activeSlide = carouselSlides[previewIdx % Math.max(1, carouselSlides.length)] ?? null;

  return (
    <div>
      {/* 1. EXISTING HOME PAGE SLIDER CONTROLLER & LIVE PREVIEW */}
      <div className="split-studio" style={{ marginBottom: 14 }}>
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div>
              <h3 className="section-title" style={{ marginBottom: 2 }}>
                <SlidersHorizontal size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Home Page Sliding Banner Controller
              </h3>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Connected directly to the existing Home Page PromoSlider (`HOME_CAROUSEL`). Supports Images, GIFs & MP4 videos.
              </div>
            </div>
            <button className="btn" onClick={() => void saveSliderSettings()}>
              <Send size={14} /> Save Slider Config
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
              <span>Slider Aspect Ratio</span>
              <select value={sliderAspectRatio} onChange={(e) => setSliderAspectRatio(e.target.value)}>
                <option value="16:5">16:5 (Compact Home Card)</option>
                <option value="16:9">16:9 (Widescreen Media)</option>
                <option value="3:1">3:1 (Slim Strip)</option>
                <option value="21:9">21:9 (Cinema Banner)</option>
              </select>
            </label>
            <label className="field">
              <span>Slider Height (dp)</span>
              <input type="number" min={96} max={260} value={sliderHeightDp} onChange={(e) => setSliderHeightDp(e.target.value)} />
            </label>
          </div>
        </div>

        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>Live Home Slider Preview</h3>
            <span className="badge info">{carouselSlides.length} active slide(s)</span>
          </div>
          {!showHomeSlider ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', border: '1px dashed var(--border)', borderRadius: 12 }}>
              Home Slider is currently hidden via toggle.
            </div>
          ) : activeSlide ? (
            <div
              style={{
                borderRadius: 18,
                overflow: 'hidden',
                border: '1px solid var(--border)',
                background: 'linear-gradient(135deg, #0F766E, #14B8A6)',
                color: '#fff',
                minHeight: 130,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: 14,
              }}
            >
              {String(activeSlide.imageUrl ?? '') ? (
                String(activeSlide.mediaType) === 'MP4' ? (
                  <video src={String(activeSlide.imageUrl)} autoPlay muted loop playsInline style={{ width: 92, height: 92, borderRadius: 12, objectFit: 'cover' }} />
                ) : (
                  <img src={String(activeSlide.imageUrl)} alt={String(activeSlide.title)} style={{ width: 92, height: 92, borderRadius: 12, objectFit: 'cover' }} />
                )
              ) : (
                <ImageIcon size={36} />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 10.5, opacity: 0.85 }}>{String(activeSlide.mediaType ?? 'IMAGE')} • {transitionAnimation.toUpperCase()}</div>
                <div style={{ fontWeight: 800, fontSize: 16 }}>{String(activeSlide.title)}</div>
                <div style={{ fontSize: 12, opacity: 0.9 }}>{String(activeSlide.body)}</div>
              </div>
              {carouselSlides.length > 1 && (
                <button className="btn ghost sm" style={{ color: '#fff', borderColor: '#ffffff44' }} onClick={() => setPreviewIdx((i) => (i + 1) % carouselSlides.length)}>
                  Next ›
                </button>
              )}
            </div>
          ) : (
            <div style={{ padding: 20, borderRadius: 14, background: 'var(--surface-2)', color: 'var(--muted)', fontSize: 12.5 }}>
              No custom HOME_CAROUSEL slides active — app shows built-in offline tip carousel automatically.
            </div>
          )}
        </div>
      </div>

      {/* 2. BANNER CREATION + MULTI-UPLOAD + SCHEDULING */}
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="section-title" style={{ marginBottom: 2 }}>Banner CMS & Multi-Media Uploader</h3>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Upload JPG, PNG, WebP, Animated GIF, or MP4 video banners directly to S3.
            </div>
          </div>
          <div className="row">
            <label className="btn ghost sm" style={{ cursor: 'pointer' }}>
              <Layers size={14} /> {bulkUploading ? `Bulk Uploading (${uploadingPct}%)...` : 'Bulk Multi-Upload Slides'}
              <input
                type="file"
                hidden
                multiple
                accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,image/*,video/mp4"
                disabled={bulkUploading}
                onChange={(e) => {
                  void handleBulkUpload(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            <button className="btn ghost sm" onClick={() => void downloadCsv('banners', token)}>
              <Download size={14} /> Export CSV
            </button>
          </div>
        </div>

        <div className="form-grid" style={{ marginBottom: 14 }}>
          <label className="field"><span>Title *</span><input required value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="field"><span>Subtitle</span><input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></label>
          <label className="field"><span>Description / Body *</span><input required value={body} onChange={(e) => setBody(e.target.value)} /></label>
          <label className="field">
            <span>Banner Style</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="PROMO">PROMO (Teal)</option>
              <option value="INFO">INFO (Blue)</option>
              <option value="WARNING">WARNING (Amber)</option>
            </select>
          </label>
          <label className="field">
            <span>Placement</span>
            <select value={placement} onChange={(e) => setPlacement(e.target.value)}>
              {BANNER_PLACEMENTS.map((p) => <option key={p} value={p}>{p}</option>)}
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
            <span>Primary Media URL (HTTPS)</span>
            <div className="row" style={{ gap: 6 }}>
              <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." style={{ flex: 1 }} />
              <label className="btn ghost sm" style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}>
                <Upload size={13} /> {uploadingPct > 0 ? `${uploadingPct}%` : 'Upload'}
                <input
                  type="file"
                  hidden
                  accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,image/*,video/mp4"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadSingleBannerMedia(f, 'primary');
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </label>
          <label className="field">
            <span>Fallback Image URL (for GIF/MP4 offline)</span>
            <div className="row" style={{ gap: 6 }}>
              <input value={fallbackImageUrl} onChange={(e) => setFallbackImageUrl(e.target.value)} placeholder="https://... (optional)" style={{ flex: 1 }} />
              <label className="btn ghost sm" style={{ cursor: 'pointer' }}>
                <Upload size={13} />
                <input
                  type="file"
                  hidden
                  accept=".jpg,.jpeg,.png,.webp,image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadSingleBannerMedia(f, 'fallback');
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
              <input value={ctaTarget} onChange={(e) => setCtaTarget(e.target.value)} placeholder={clickActionType === 'URL' ? 'https://...' : '/page/offer'} disabled={clickActionType === 'NONE'} />
            )}
          </label>
          <label className="field"><span>CTA Button Text</span><input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} /></label>
          <label className="field">
            <span>Language</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="ALL">ALL</option><option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option>
            </select>
          </label>
          <label className="field">
            <span>Campaign (Optional)</span>
            <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              <option value="">Standalone Banner</option>
              {campaigns.map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>)}
            </select>
          </label>
          <label className="field"><span>Priority</span><input type="number" value={priority} onChange={(e) => setPriority(e.target.value)} /></label>
          <label className="field">
            <span>Aspect Ratio</span>
            <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
              <option value="16:5">16:5</option><option value="16:9">16:9</option><option value="3:1">3:1</option><option value="21:9">21:9</option><option value="1:1">1:1</option>
            </select>
          </label>
          <label className="field"><span>Starts At (Optional)</span><input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
          <label className="field"><span>Expires At (Auto-Hide)</span><input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
          <label className="field"><span>Schedule Future Publish</span><input type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} /></label>
        </div>

        <div className="row" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
          <button className="btn" type="button" onClick={() => void saveBanner('PUBLISHED')}>
            {editingBannerId ? 'Update & Publish Now' : 'Publish Banner Now'}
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
                <th>Placement</th>
                <th>Stats</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {banners.length === 0 ? (
                <tr><td colSpan={7} style={{ color: 'var(--muted)' }}>No banners configured yet.</td></tr>
              ) : banners.map((b, idx) => {
                const id = String(b.id);
                const img = String(b.imageUrl ?? '');
                const mt = String(b.mediaType ?? 'IMAGE');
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
                      <div style={{ width: 52, height: 38, borderRadius: 8, overflow: 'hidden', background: 'var(--surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {img ? (
                          mt === 'MP4' ? <Film size={18} /> : <img src={img} alt={String(b.title)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : <ImageIcon size={16} />}
                      </div>
                    </td>
                    <td>
                      <strong>{String(b.title)}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{String(b.body)}</div>
                      <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>{mt} • {String(b.language ?? 'ALL')} • Target: {String(b.ctaTarget ?? '—')}</div>
                    </td>
                    <td>{String(b.placement ?? 'HOME_CAROUSEL')}</td>
                    <td>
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
                        setPlacement(String(b.placement ?? 'HOME_CAROUSEL'));
                        setMediaType(String(b.mediaType ?? 'IMAGE'));
                        setImageUrl(String(b.imageUrl ?? ''));
                        setFallbackImageUrl(String(b.fallbackImageUrl ?? ''));
                        setClickActionType(String(b.clickActionType ?? 'INTERNAL'));
                        setCtaLabel(String(b.ctaLabel ?? 'Open'));
                        setCtaTarget(String(b.ctaTarget ?? '/new-bill'));
                        setLanguage(String(b.language ?? 'ALL'));
                        setPriority(String(b.priority ?? 10));
                        setAspectRatio(String(b.aspectRatio ?? '16:5'));
                        setCampaignId(String(b.campaignId ?? ''));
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
    </div>
  );
}
