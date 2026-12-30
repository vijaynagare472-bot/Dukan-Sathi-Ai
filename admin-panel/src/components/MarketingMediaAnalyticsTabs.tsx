import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  Film,
  Image as ImageIcon,
  Megaphone,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadCsv, uploadAdminMediaFile } from '../api';
import { PhonePreview } from './PhonePreview';
import { Rec } from './StudioTabs';

const SAFE_AD_SCREENS = [
  'home',
  'khata',
  'customers',
  'products',
  'inventory',
  'reports',
  'analytics',
  'subscription',
  'more',
  'settings',
];

const SUGGESTED_SLOTS = [
  { slotKey: 'home_top', screenKey: 'home', position: 'TOP' },
  { slotKey: 'home_below_summary', screenKey: 'home', position: 'INLINE' },
  { slotKey: 'home_bottom', screenKey: 'home', position: 'BOTTOM' },
  { slotKey: 'khata_top', screenKey: 'khata', position: 'TOP' },
  { slotKey: 'products_top', screenKey: 'products', position: 'TOP' },
  { slotKey: 'reports_top', screenKey: 'reports', position: 'TOP' },
  { slotKey: 'subscription_bottom', screenKey: 'subscription', position: 'BOTTOM' },
  { slotKey: 'more_top', screenKey: 'more', position: 'TOP' },
];

const DESTINATIONS = [
  '/subscription',
  '/new-bill',
  '/khata',
  '/products',
  '/customers',
  '/reports',
  '/expenses',
  '/staff',
  '/cash',
  '/support',
  '/profile',
];

function ctr(clicks: unknown, impressions: unknown): string {
  const c = Number(clicks ?? 0);
  const i = Number(impressions ?? 0);
  if (!i) return '0.0%';
  return `${((c / i) * 100).toFixed(1)}%`;
}

// ---------------------------------------------------------------------------
// 1. ADVANCED ADS, PLACEMENTS, FREQUENCY & CAMPAIGNS MANAGER
// ---------------------------------------------------------------------------
export function AdsAndCampaignsTab(props: {
  token: string;
  ads: Rec[];
  placements: Rec[];
  campaigns: Rec[];
  masterAdEnabled: boolean;
  themes: Rec[];
  remoteConfig: Rec;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}) {
  const { token, ads, placements, campaigns, masterAdEnabled, themes, remoteConfig, onReload, onToast, onConfirm } = props;

  // Campaign form state
  const [campName, setCampName] = useState('');
  const [campDesc, setCampDesc] = useState('');
  const [campStartsAt, setCampStartsAt] = useState('');
  const [campEndsAt, setCampEndsAt] = useState('');
  const [campAb, setCampAb] = useState(false);

  // Ad form state
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Explore');
  const [sourceType, setSourceType] = useState('INTERNAL');
  const [format, setFormat] = useState('NATIVE_CARD');
  const [creativeType, setCreativeType] = useState('NATIVE');
  const [creativeUrl, setCreativeUrl] = useState('');
  const [fallbackImageUrl, setFallbackImageUrl] = useState('');
  const [destinationTarget, setDestinationTarget] = useState('/subscription');
  const [campaignId, setCampaignId] = useState('');
  const [abVariant, setAbVariant] = useState('A');
  const [priority, setPriority] = useState('10');
  const [frequencyCap, setFrequencyCap] = useState('5');
  const [perUserLimit, setPerUserLimit] = useState('15');
  const [cooldownSeconds, setCooldownSeconds] = useState('30');
  const [repeatAfterScroll, setRepeatAfterScroll] = useState(false);
  const [dismissible, setDismissible] = useState(true);
  const [rememberDismissed, setRememberDismissed] = useState(true);
  const [targetCitiesCsv, setTargetCitiesCsv] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [uploadPct, setUploadPct] = useState(0);

  // Placement form state
  const [slotKey, setSlotKey] = useState('home_below_summary');
  const [screenKey, setScreenKey] = useState('home');
  const [position, setPosition] = useState('INLINE');
  const [placementDisplayOrder, setPlacementDisplayOrder] = useState('10');
  const [placementMaxImp, setPlacementMaxImp] = useState('');
  const [placementBgHex, setPlacementBgHex] = useState('');
  const [placementBorderHex, setPlacementBorderHex] = useState('');
  const [placementCampaignId, setPlacementCampaignId] = useState('');
  const [placementEnabled, setPlacementEnabled] = useState(true);

  const resetAdForm = () => {
    setEditingAdId(null);
    setTitle('');
    setDescription('');
    setCtaLabel('Explore');
    setSourceType('INTERNAL');
    setFormat('NATIVE_CARD');
    setCreativeType('NATIVE');
    setCreativeUrl('');
    setFallbackImageUrl('');
    setDestinationTarget('/subscription');
    setCampaignId('');
    setAbVariant('A');
    setPriority('10');
    setFrequencyCap('5');
    setPerUserLimit('15');
    setCooldownSeconds('30');
    setRepeatAfterScroll(false);
    setDismissible(true);
    setRememberDismissed(true);
    setTargetCitiesCsv('');
    setStatus('ACTIVE');
  };

  const uploadAdCreative = async (file: File) => {
    setUploadPct(1);
    try {
      const up = await uploadAdminMediaFile(file, 'AD_CREATIVE', token, setUploadPct, ['ad-creative']);
      setCreativeUrl(up.publicUrl);
      if (up.contentType === 'video/mp4') {
        setCreativeType('VIDEO');
        setFormat('MP4');
      } else if (up.contentType === 'image/gif') {
        setCreativeType('GIF');
        setFormat('GIF');
      } else if (up.contentType === 'image/webp') {
        setCreativeType('WEBP');
        setFormat('WEBP');
      } else {
        setCreativeType('IMAGE');
      }
      onToast(`Uploaded ${file.name} (${Math.round(up.sizeBytes / 1024)} KB)`);
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setUploadPct(0);
    }
  };

  const saveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const targetCitiesJson = targetCitiesCsv.split(',').map((c) => c.trim()).filter(Boolean);
      const payload = {
        campaignId: campaignId || null,
        sourceType,
        format,
        title,
        description,
        ctaLabel,
        creativeType,
        creativeUrl: creativeUrl.trim() || undefined,
        fallbackImageUrl: fallbackImageUrl.trim() || undefined,
        destinationType: destinationTarget.startsWith('https://') ? 'URL' : 'INTERNAL',
        destinationTarget,
        targetCitiesJson,
        abVariant,
        priority: Number(priority || 10),
        frequencyCap: Math.max(1, Number(frequencyCap || 5)),
        perUserLimit: Math.max(1, Number(perUserLimit || 15)),
        cooldownSeconds: Math.max(0, Number(cooldownSeconds || 0)),
        repeatAfterScroll,
        dismissible,
        rememberDismissed,
        status,
      };
      if (editingAdId) {
        await apiFetch(`/admin/ads/${editingAdId}`, { method: 'PUT', body: JSON.stringify(payload) }, token);
        onToast('Advertisement updated.');
      } else {
        await apiFetch('/admin/ads', { method: 'POST', body: JSON.stringify(payload) }, token);
        onToast('Advertisement created.');
      }
      resetAdForm();
      await onReload();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const createCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(
        '/admin/campaigns',
        {
          method: 'POST',
          body: JSON.stringify({
            name: campName,
            description: campDesc,
            abTestingEnabled: campAb,
            startsAt: campStartsAt ? new Date(campStartsAt).toISOString() : undefined,
            endsAt: campEndsAt ? new Date(campEndsAt).toISOString() : undefined,
          }),
        },
        token,
      );
      setCampName('');
      setCampDesc('');
      setCampStartsAt('');
      setCampEndsAt('');
      setCampAb(false);
      await onReload();
      onToast('Marketing campaign created.');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const upsertPlacement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(
        '/admin/ad-placements',
        {
          method: 'POST',
          body: JSON.stringify({
            slotKey,
            screenKey,
            position,
            displayOrder: Number(placementDisplayOrder || 10),
            maxImpressions: placementMaxImp ? Number(placementMaxImp) : null,
            backgroundHex: placementBgHex.trim(),
            borderHex: placementBorderHex.trim(),
            campaignId: placementCampaignId || undefined,
            enabled: placementEnabled,
          }),
        },
        token,
      );
      await onReload();
      onToast('Placement updated.');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const pubTheme = themes.find((t) => t.status === 'PUBLISHED');
  const activeTokens = ((pubTheme?.tokensJson ?? themes[0]?.tokensJson ?? {}) as Rec);

  return (
    <div className="split-studio">
      <div>
        {/* MASTER AD SWITCH */}
        <div className="panel" style={{ marginBottom: 14, borderColor: masterAdEnabled ? 'var(--border)' : 'var(--danger)' }}>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 className="section-title" style={{ marginBottom: 2 }}>
                <Megaphone size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                Master Managed Ads Control Switch
              </h3>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Instantly pause or enable ALL internally managed ads app-wide without deleting placements or campaigns.
                Transaction/UPI/PIN screens are permanently protected.
              </div>
            </div>
            <button
              className={`btn ${masterAdEnabled ? 'danger' : ''}`}
              onClick={async () => {
                await apiFetch('/admin/ads/master-switch', {
                  method: 'POST',
                  body: JSON.stringify({ enabled: !masterAdEnabled }),
                }, token);
                await onReload();
                onToast(`Managed ads ${!masterAdEnabled ? 'ENABLED' : 'PAUSED GLOBALLY'}.`);
              }}
            >
              <ShieldAlert size={14} /> {masterAdEnabled ? 'Disable All Ads Globally' : 'Enable Managed Ads'}
            </button>
          </div>
        </div>

        {/* MARKETING CAMPAIGNS */}
        <div className="panel">
          <h3 className="section-title">Smart Display & Campaigns ({campaigns.length})</h3>
          <form onSubmit={createCampaign} className="form-grid" style={{ marginBottom: 12 }}>
            <label className="field"><span>Campaign Name *</span><input required value={campName} onChange={(e) => setCampName(e.target.value)} placeholder="Diwali Retail Promo" /></label>
            <label className="field"><span>Description</span><input value={campDesc} onChange={(e) => setCampDesc(e.target.value)} /></label>
            <label className="field"><span>Start Date</span><input type="datetime-local" value={campStartsAt} onChange={(e) => setCampStartsAt(e.target.value)} /></label>
            <label className="field"><span>End Date</span><input type="datetime-local" value={campEndsAt} onChange={(e) => setCampEndsAt(e.target.value)} /></label>
            <label className="row" style={{ gap: 6, alignItems: 'center', fontSize: 12.5 }}>
              <input type="checkbox" checked={campAb} onChange={(e) => setCampAb(e.target.checked)} />
              <span>Enable A/B Testing</span>
            </label>
            <div style={{ display: 'flex', alignItems: 'end' }}>
              <button className="btn" type="submit">Create Campaign</button>
            </div>
          </form>

          {campaigns.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Campaign</th><th>Linked Assets</th><th>Reach</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {campaigns.map((c) => (
                    <tr key={String(c.id)}>
                      <td><strong>{String(c.name)}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{String(c.description)}</div></td>
                      <td>{String(c.bannersCount ?? 0)} banners • {String(c.adsCount ?? 0)} ads</td>
                      <td>{String(c.totalImpressions ?? 0)} imp / {String(c.totalClicks ?? 0)} clk</td>
                      <td><span className={`badge ${c.status === 'ACTIVE' ? '' : 'warn'}`}>{String(c.status)}</span></td>
                      <td className="row">
                        <button className="btn ghost sm" onClick={async () => {
                          const nextStatus = c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
                          await apiFetch(`/admin/campaigns/${String(c.id)}/status?status=${nextStatus}`, { method: 'PATCH' }, token);
                          await onReload();
                        }}>{c.status === 'ACTIVE' ? <Pause size={13} /> : <Play size={13} />}</button>
                        <button className="btn danger sm" onClick={() => onConfirm('Delete Campaign', `Delete campaign "${String(c.name)}"? Linked banners/ads remain intact.`, async () => {
                          await apiFetch(`/admin/campaigns/${String(c.id)}`, { method: 'DELETE' }, token);
                          await onReload();
                        })}><Trash2 size={13} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* AD CREATOR & FREQUENCY CONTROLS */}
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <div>
              <h3 className="section-title" style={{ marginBottom: 2 }}>Advertisement Formats & Frequency Manager</h3>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>Supports Image, Animated GIF/WebP, MP4 Video & Native Promo Cards with per-user cooldowns & dismissal memory.</div>
            </div>
            <button className="btn ghost sm" onClick={() => void downloadCsv('ads', token)}><Download size={14} /> Export Ads CSV</button>
          </div>

          <form onSubmit={saveAd} className="form-grid" style={{ marginBottom: 14 }}>
            <label className="field"><span>Title *</span><input required value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="field"><span>Description</span><input value={description} onChange={(e) => setDescription(e.target.value)} /></label>
            <label className="field"><span>CTA Button</span><input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} /></label>
            <label className="field">
              <span>Ad Source</span>
              <select value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
                <option value="INTERNAL">INTERNAL (Dukan Sathi Managed)</option>
                <option value="THIRD_PARTY">THIRD_PARTY Ad Network</option>
              </select>
            </label>
            <label className="field">
              <span>Ad Format</span>
              <select value={format} onChange={(e) => setFormat(e.target.value)}>
                <option value="NATIVE_CARD">Native Promo Card</option>
                <option value="HORIZONTAL_BANNER">Horizontal Banner</option>
                <option value="COMPACT_CARD">Compact Ad Card</option>
                <option value="FULL_WIDTH">Full-Width Promo Section</option>
                <option value="IMAGE">Image Ad</option>
                <option value="GIF">Animated GIF Ad</option>
                <option value="WEBP">Animated WebP Ad</option>
                <option value="MP4">MP4 Video Ad</option>
              </select>
            </label>
            <label className="field">
              <span>Creative Media URL (HTTPS)</span>
              <div className="row" style={{ gap: 6 }}>
                <input value={creativeUrl} onChange={(e) => setCreativeUrl(e.target.value)} placeholder="https://..." style={{ flex: 1 }} />
                <label className="btn ghost sm" style={{ cursor: 'pointer' }}>
                  <Upload size={13} /> {uploadPct > 0 ? `${uploadPct}%` : 'Upload'}
                  <input
                    type="file"
                    hidden
                    accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,image/*,video/mp4"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadAdCreative(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </label>
            <label className="field">
              <span>Fallback Image URL</span>
              <input value={fallbackImageUrl} onChange={(e) => setFallbackImageUrl(e.target.value)} placeholder="https://... (optional)" />
            </label>
            <label className="field">
              <span>Destination</span>
              <select value={destinationTarget} onChange={(e) => setDestinationTarget(e.target.value)}>
                {DESTINATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Campaign</span>
              <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
                <option value="">None</option>
                {campaigns.map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Session Cap</span>
              <input type="number" min={1} value={frequencyCap} onChange={(e) => setFrequencyCap(e.target.value)} />
            </label>
            <label className="field">
              <span>Daily User Cap</span>
              <input type="number" min={1} value={perUserLimit} onChange={(e) => setPerUserLimit(e.target.value)} />
            </label>
            <label className="field">
              <span>Cooldown (sec)</span>
              <input type="number" min={0} value={cooldownSeconds} onChange={(e) => setCooldownSeconds(e.target.value)} />
            </label>
            <label className="field">
              <span>A/B Variant</span>
              <select value={abVariant} onChange={(e) => setAbVariant(e.target.value)}>
                <option value="A">Variant A</option><option value="B">Variant B</option>
              </select>
            </label>
            <label className="field"><span>Cities CSV</span><input value={targetCitiesCsv} onChange={(e) => setTargetCitiesCsv(e.target.value)} placeholder="Pune, Nashik" /></label>
            <label className="field">
              <span>Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="ACTIVE">ACTIVE</option><option value="PAUSED">PAUSED</option><option value="DRAFT">DRAFT</option>
              </select>
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={dismissible} onChange={(e) => setDismissible(e.target.checked)} /> Dismissible by user</label>
              <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={rememberDismissed} onChange={(e) => setRememberDismissed(e.target.checked)} /> Remember dismissed</label>
              <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={repeatAfterScroll} onChange={(e) => setRepeatAfterScroll(e.target.checked)} /> Repeat after scroll</label>
            </div>
            <div className="row" style={{ alignItems: 'end' }}>
              <button className="btn" type="submit">{editingAdId ? 'Save Ad' : 'Create Ad'}</button>
              {editingAdId && <button className="btn ghost" type="button" onClick={resetAdForm}>Cancel</button>}
            </div>
          </form>

          <div className="table-wrap">
            <table>
              <thead><tr><th>Ad</th><th>Source & Format</th><th>Freq / Cooldown</th><th>Metrics</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {ads.length === 0 ? (
                  <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No ads created yet.</td></tr>
                ) : ads.map((a) => (
                  <tr key={String(a.id)}>
                    <td><strong>{String(a.title)}</strong> <span className="badge info">{String(a.abVariant ?? 'A')}</span></td>
                    <td>{String(a.sourceType ?? 'INTERNAL')} • {String(a.format ?? a.creativeType)}</td>
                    <td style={{ fontSize: 11.5 }}>{String(a.frequencyCap)}/sess • {String(a.perUserLimit)}/day • {String(a.cooldownSeconds ?? 0)}s</td>
                    <td>{String(a.impressions ?? 0)} imp • {String(a.clicks ?? 0)} clk ({ctr(a.clicks, a.impressions)}) • {String(a.dismissals ?? 0)} dism</td>
                    <td><span className={`badge ${a.status === 'ACTIVE' ? '' : 'warn'}`}>{String(a.status)}</span></td>
                    <td className="row">
                      <button className="btn ghost sm" onClick={() => {
                        setEditingAdId(String(a.id));
                        setTitle(String(a.title ?? ''));
                        setDescription(String(a.description ?? ''));
                        setCtaLabel(String(a.ctaLabel ?? 'Explore'));
                        setSourceType(String(a.sourceType ?? 'INTERNAL'));
                        setFormat(String(a.format ?? 'NATIVE_CARD'));
                        setCreativeType(String(a.creativeType ?? 'NATIVE'));
                        setCreativeUrl(String(a.creativeUrl ?? ''));
                        setFallbackImageUrl(String(a.fallbackImageUrl ?? ''));
                        setDestinationTarget(String(a.destinationTarget ?? '/subscription'));
                        setCampaignId(String(a.campaignId ?? ''));
                        setPriority(String(a.priority ?? 10));
                        setFrequencyCap(String(a.frequencyCap ?? 5));
                        setPerUserLimit(String(a.perUserLimit ?? 15));
                        setCooldownSeconds(String(a.cooldownSeconds ?? 0));
                        setRepeatAfterScroll(Boolean(a.repeatAfterScroll));
                        setDismissible(a.dismissible !== false);
                        setRememberDismissed(a.rememberDismissed !== false);
                        setStatus(String(a.status ?? 'ACTIVE'));
                      }}>Edit</button>
                      <button className="btn danger sm" onClick={() => onConfirm('Delete Ad', `Delete ad "${String(a.title)}"?`, async () => {
                        await apiFetch(`/admin/ads/${String(a.id)}`, { method: 'DELETE' }, token);
                        await onReload();
                      })}><Trash2 size={13} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* PLACEMENT MANAGEMENT */}
        <div className="panel">
          <h3 className="section-title">Central Ad Placement Control</h3>
          <div className="row" style={{ marginBottom: 10, gap: 6, flexWrap: 'wrap' }}>
            {SUGGESTED_SLOTS.map((s) => (
              <button
                key={s.slotKey}
                type="button"
                className="btn ghost sm"
                onClick={() => {
                  setSlotKey(s.slotKey);
                  setScreenKey(s.screenKey);
                  setPosition(s.position);
                }}
              >
                {s.slotKey}
              </button>
            ))}
          </div>

          <form onSubmit={upsertPlacement} className="form-grid" style={{ marginBottom: 12 }}>
            <label className="field"><span>Slot Key</span><input required value={slotKey} onChange={(e) => setSlotKey(e.target.value)} /></label>
            <label className="field">
              <span>Safe Screen</span>
              <select value={screenKey} onChange={(e) => setScreenKey(e.target.value)}>
                {SAFE_AD_SCREENS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Position</span>
              <select value={position} onChange={(e) => setPosition(e.target.value)}>
                <option value="TOP">TOP</option><option value="INLINE">INLINE</option><option value="BOTTOM">BOTTOM</option>
              </select>
            </label>
            <label className="field">
              <span>Assigned Ad</span>
              <select value={placementCampaignId} onChange={(e) => setPlacementCampaignId(e.target.value)}>
                <option value="">Auto highest priority</option>
                {ads.map((a) => <option key={String(a.id)} value={String(a.id)}>{String(a.title)}</option>)}
              </select>
            </label>
            <label className="field"><span>Display Order</span><input type="number" value={placementDisplayOrder} onChange={(e) => setPlacementDisplayOrder(e.target.value)} /></label>
            <label className="field"><span>Max Impressions</span><input type="number" value={placementMaxImp} onChange={(e) => setPlacementMaxImp(e.target.value)} placeholder="Unlimited" /></label>
            <label className="field"><span>BG Hex (Opt)</span><input value={placementBgHex} onChange={(e) => setPlacementBgHex(e.target.value)} placeholder="#0F766E" /></label>
            <label className="field"><span>Border Hex (Opt)</span><input value={placementBorderHex} onChange={(e) => setPlacementBorderHex(e.target.value)} placeholder="#14B8A6" /></label>
            <label className="row" style={{ gap: 6, fontSize: 12.5 }}>
              <input type="checkbox" checked={placementEnabled} onChange={(e) => setPlacementEnabled(e.target.checked)} /> Enabled
            </label>
            <div style={{ display: 'flex', alignItems: 'end' }}>
              <button className="btn" type="submit">Save Placement</button>
            </div>
          </form>

          <div className="table-wrap">
            <table>
              <thead><tr><th>Slot</th><th>Screen & Position</th><th>Ad</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {placements.map((p) => (
                  <tr key={String(p.id)}>
                    <td><code>{String(p.slotKey)}</code></td>
                    <td>{String(p.screenKey)} ({String(p.position)})</td>
                    <td>{String(((p.campaign as Rec | undefined)?.title) ?? 'Auto')}</td>
                    <td><span className={`badge ${p.enabled ? '' : 'off'}`}>{p.enabled ? 'ENABLED' : 'DISABLED'}</span></td>
                    <td className="row">
                      <button className="btn ghost sm" onClick={async () => {
                        await apiFetch('/admin/ad-placements', {
                          method: 'POST',
                          body: JSON.stringify({
                            slotKey: p.slotKey,
                            screenKey: p.screenKey,
                            position: p.position,
                            campaignId: p.campaignId,
                            enabled: !p.enabled,
                          }),
                        }, token);
                        await onReload();
                      }}>{p.enabled ? 'Disable' : 'Enable'}</button>
                      <button className="btn danger sm" onClick={async () => {
                        await apiFetch(`/admin/ad-placements/${String(p.id)}`, { method: 'DELETE' }, token);
                        await onReload();
                      }}><Trash2 size={13} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <PhonePreview themeTokens={activeTokens} remoteConfig={remoteConfig} adSample={ads[0] ?? null} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. CENTRALIZED MEDIA LIBRARY (S3 + PREVIEW + RENAME + REPLACE + SAFE DELETE)
// ---------------------------------------------------------------------------
export function MediaLibraryEnhancedTab(props: {
  token: string;
  mediaAssets: Rec[];
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}) {
  const { token, mediaAssets, onReload, onToast, onConfirm } = props;
  const [category, setCategory] = useState('BANNER');
  const [filterCat, setFilterCat] = useState('ALL');
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mediaAssets.filter((m) => {
      if (filterCat !== 'ALL' && String(m.category) !== filterCat) return false;
      if (!q) return true;
      return (
        String(m.title || m.fileName).toLowerCase().includes(q) ||
        String(m.contentType).toLowerCase().includes(q)
      );
    });
  }, [mediaAssets, filterCat, search]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const f of Array.from(files)) {
        const up = await uploadAdminMediaFile(f, category, token, setUploadPct, ['library']);
        if (up.duplicateWarning) onToast(`${f.name}: ${up.duplicateWarning}`);
      }
      await onReload();
      onToast(`Uploaded ${files.length} asset(s) to S3!`);
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setUploading(false);
      setUploadPct(0);
    }
  };

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 className="section-title" style={{ marginBottom: 2 }}>Centralized AWS S3 Media Library ({filtered.length})</h3>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Supports JPG, PNG, WebP, Animated GIF & MP4 Video. Actively referenced assets cannot be accidentally deleted.</div>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <input placeholder="Search filename/format..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 180 }} />
          <select value={filterCat} onChange={(e) => setFilterCat(e.target.value)} style={{ width: 140 }}>
            <option value="ALL">All Types</option>
            {['BANNER', 'AD_CREATIVE', 'ICON', 'VIDEO', 'NOTIFICATION_IMAGE', 'LOGO', 'BACKGROUND'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ width: 140 }}>
            {['BANNER', 'AD_CREATIVE', 'ICON', 'VIDEO', 'NOTIFICATION_IMAGE', 'LOGO', 'BACKGROUND'].map((c) => <option key={c} value={c}>Upload: {c}</option>)}
          </select>
          <label className="btn" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> {uploading ? `Uploading ${uploadPct}%...` : 'Upload Files'}
            <input type="file" hidden multiple accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,image/*,video/mp4" disabled={uploading} onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = '';
            }} />
          </label>
        </div>
      </div>

      {renameId && (
        <div className="row" style={{ marginBottom: 12, padding: 10, background: 'var(--surface-2)', borderRadius: 10 }}>
          <input value={renameText} onChange={(e) => setRenameText(e.target.value)} placeholder="Asset display title..." style={{ flex: 1, maxWidth: 320 }} />
          <button className="btn sm" onClick={async () => {
            await apiFetch(`/admin/media/${renameId}`, { method: 'PATCH', body: JSON.stringify({ title: renameText }) }, token);
            setRenameId(null);
            await onReload();
            onToast('Media asset renamed.');
          }}>Save Title</button>
          <button className="btn ghost sm" onClick={() => setRenameId(null)}>Cancel</button>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead><tr><th>Preview</th><th>Asset & Metadata</th><th>Category</th><th>Usage</th><th>Actions</th></tr></thead>
          <tbody>
            {filtered.map((m) => {
              const id = String(m.id);
              const url = String(m.publicUrl ?? '');
              const ct = String(m.contentType ?? '');
              const usedBy = Array.isArray(m.usedBy) ? (m.usedBy as string[]) : [];
              const usageCount = Number(m.usageCount ?? usedBy.length);
              return (
                <tr key={id}>
                  <td>
                    <div style={{ width: 64, height: 48, borderRadius: 8, overflow: 'hidden', background: 'var(--surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {url ? (
                        ct === 'video/mp4'
                          ? <video src={url} muted loop autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          : <img src={url} alt={String(m.fileName)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : <ImageIcon size={18} />}
                    </div>
                  </td>
                  <td>
                    <strong>{String(m.title || m.fileName)}</strong>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {ct} • {Math.round(Number(m.sizeBytes ?? 0) / 1024)} KB
                      {m.widthPx && m.heightPx ? ` • ${String(m.widthPx)}×${String(m.heightPx)}px` : ''}
                      {m.durationMs ? ` • ${(Number(m.durationMs) / 1000).toFixed(1)}s` : ''}
                    </div>
                    {url && <div style={{ fontSize: 10.5, color: 'var(--accent)', wordBreak: 'break-all' }}>{url}</div>}
                  </td>
                  <td><span className="badge info">{String(m.category)}</span></td>
                  <td>
                    {usageCount > 0 ? (
                      <span className="badge" title={usedBy.join(', ')}>In use ({usageCount}): {usedBy[0]}</span>
                    ) : (
                      <span style={{ color: 'var(--muted)', fontSize: 12 }}>Unused</span>
                    )}
                  </td>
                  <td className="row" style={{ flexWrap: 'wrap' }}>
                    {url && <button className="btn ghost sm" onClick={() => { navigator.clipboard?.writeText(url); onToast('Copied HTTPS URL'); }}>Copy URL</button>}
                    <button className="btn ghost sm" onClick={() => { setRenameId(id); setRenameText(String(m.title || m.fileName)); }} title="Rename"><Edit3 size={13} /></button>
                    <label className="btn ghost sm" style={{ cursor: 'pointer' }} title="Replace file preserving URL">
                      <RefreshCw size={13} />
                      <input type="file" hidden accept=".jpg,.jpeg,.png,.webp,.gif" onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          const r = new FileReader();
                          const b64: string = await new Promise((res, rej) => { r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
                          await apiFetch(`/admin/media/${id}/replace-base64`, {
                            method: 'POST',
                            body: JSON.stringify({ category: String(m.category), fileName: f.name, contentType: f.type || 'image/png', base64Data: b64 }),
                          }, token);
                          await onReload();
                          onToast('Replaced media asset safely!');
                        } catch (err) {
                          onToast((err as Error).message);
                        }
                        e.target.value = '';
                      }} />
                    </label>
                    <button
                      className="btn danger sm"
                      disabled={usageCount > 0}
                      title={usageCount > 0 ? 'Unlink from banners/ads/icons before deleting' : 'Delete unused asset'}
                      onClick={() => onConfirm('Delete Unused Asset', `Delete ${String(m.fileName)}?`, async () => {
                        try {
                          await apiFetch(`/admin/media/${id}`, { method: 'DELETE' }, token);
                          await onReload();
                        } catch (err) {
                          onToast((err as Error).message);
                        }
                      })}
                    ><Trash2 size={13} /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. DATE-FILTERED BANNER / AD / FAILURE ANALYTICS PANEL
// ---------------------------------------------------------------------------
export function MediaAnalyticsPanel(props: { token: string }) {
  const { token } = props;
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const [data, setData] = useState<Rec | null>(null);
  const [loading, setLoading] = useState(false);

  const loadRange = async (f: string, t: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<Rec>(`/admin/media-analytics?from=${f}&to=${t}`, {}, token);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    void loadRange(from, to);
  }, []);

  const summary = ((data?.summary ?? {}) as Rec);
  const breakdown = Array.isArray(data?.breakdown) ? (data.breakdown as Rec[]) : [];

  return (
    <div className="panel" style={{ marginTop: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 className="section-title" style={{ marginBottom: 2 }}>
            <Film size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Banners, Ads & GIF/Video Failure Analytics
          </h3>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Track impressions, unique views, clicks, CTR & broken GIF/Video load errors by date range</div>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn ghost sm" onClick={() => { setFrom(today); setTo(today); void loadRange(today, today); }}>Today</button>
          <button className="btn ghost sm" onClick={() => { const f = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10); setFrom(f); setTo(today); void loadRange(f, today); }}>7 Days</button>
          <button className="btn ghost sm" onClick={() => { const f = new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10); setFrom(f); setTo(today); void loadRange(f, today); }}>30 Days</button>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <button className="btn sm" disabled={loading} onClick={() => void loadRange(from, to)}>Apply</button>
        </div>
      </div>

      <div className="grid" style={{ marginBottom: 12 }}>
        <div className="card">
          <div className="stat-label">Banner Imp / Clicks (CTR)</div>
          <div className="stat-value" style={{ fontSize: 20 }}>{String(summary.bannerImpressions ?? 0)} / {String(summary.bannerClicks ?? 0)}</div>
          <div className="stat-sub">CTR: {String(summary.bannerCtrPercent ?? 0)}%</div>
        </div>
        <div className="card">
          <div className="stat-label">Ad Imp / Clicks (CTR)</div>
          <div className="stat-value" style={{ fontSize: 20 }}>{String(summary.adImpressions ?? 0)} / {String(summary.adClicks ?? 0)}</div>
          <div className="stat-sub">CTR: {String(summary.adCtrPercent ?? 0)}%</div>
        </div>
        <div className="card">
          <div className="stat-label">GIF / Video / Media Failures</div>
          <div className="stat-value" style={{ fontSize: 20, color: Number(summary.mediaErrors ?? 0) > 0 ? 'var(--danger)' : 'var(--ok)' }}>
            {String(summary.mediaErrors ?? 0)}
          </div>
          <div className="stat-sub"><AlertTriangle size={11} /> Icon Errors: {String(summary.iconErrors ?? 0)}</div>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>Kind</th><th>Title</th><th>Placement</th><th>Impressions (Unique)</th><th>Clicks (CTR)</th><th>Errors</th></tr></thead>
          <tbody>
            {breakdown.length === 0 ? (
              <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No banner/ad telemetry recorded in selected date window.</td></tr>
            ) : breakdown.map((b, i) => (
              <tr key={i}>
                <td><span className="badge info">{String(b.kind).toUpperCase()}</span></td>
                <td>{String(b.title)}</td>
                <td><code>{String(b.placementKey)}</code></td>
                <td>{String(b.impressions)} ({String(b.uniqueApprox)})</td>
                <td>{String(b.clicks)} ({ctr(b.clicks, b.impressions)})</td>
                <td style={{ color: Number(b.mediaErrors ?? 0) > 0 ? 'var(--danger)' : undefined }}>{String(b.mediaErrors ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
