import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Edit3,
  Film,
  Image as ImageIcon,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, uploadAdminMediaFile } from '../api';
import { Rec } from './StudioTabs';

function ctr(clicks: unknown, impressions: unknown): string {
  const c = Number(clicks ?? 0);
  const i = Number(impressions ?? 0);
  if (!i) return '0.0%';
  return `${((c / i) * 100).toFixed(1)}%`;
}

// ---------------------------------------------------------------------------
// 1. CENTRALIZED MEDIA LIBRARY (S3 + PREVIEW + RENAME + REPLACE + SAFE DELETE)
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
          <h3 className="section-title" style={{ marginBottom: 2 }}>AWS S3 Media Library ({filtered.length})</h3>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            Manage S3 Logos, Notification Images, Icons, and Banner Assets. Actively referenced assets are protected from accidental deletion.
          </div>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <input placeholder="Search filename/format..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 180 }} />
          <select value={filterCat} onChange={(e) => setFilterCat(e.target.value)} style={{ width: 150 }}>
            <option value="ALL">All Types</option>
            {['BANNER', 'ICON', 'VIDEO', 'NOTIFICATION_IMAGE', 'LOGO', 'BACKGROUND'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ width: 150 }}>
            {['BANNER', 'ICON', 'VIDEO', 'NOTIFICATION_IMAGE', 'LOGO', 'BACKGROUND'].map((c) => <option key={c} value={c}>Upload: {c}</option>)}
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
                          ? <video src={url} muted loop autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                          : <img src={url} alt={String(m.fileName)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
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
                      title={usageCount > 0 ? 'Unlink from banners/icons before deleting' : 'Delete unused asset'}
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
// 2. HOME BANNER SLIDER & GIF/MEDIA ERROR ANALYTICS PANEL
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
  const breakdown = Array.isArray(data?.breakdown)
    ? (data.breakdown as Rec[]).filter((b) => String(b.kind) !== 'ad')
    : [];

  return (
    <div className="panel" style={{ marginTop: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 className="section-title" style={{ marginBottom: 2 }}>
            <Film size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Home Slider & GIF/Video Render Analytics
          </h3>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Track banner impressions, clicks, CTR & media load errors by date range</div>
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
          <div className="stat-label">Home Banner Impressions / Clicks</div>
          <div className="stat-value" style={{ fontSize: 20 }}>{String(summary.bannerImpressions ?? 0)} / {String(summary.bannerClicks ?? 0)}</div>
          <div className="stat-sub">CTR: {String(summary.bannerCtrPercent ?? 0)}%</div>
        </div>
        <div className="card">
          <div className="stat-label">GIF / Video / Image Failures</div>
          <div className="stat-value" style={{ fontSize: 20, color: Number(summary.mediaErrors ?? 0) > 0 ? 'var(--danger)' : 'var(--ok)' }}>
            {String(summary.mediaErrors ?? 0)}
          </div>
          <div className="stat-sub"><AlertTriangle size={11} /> Icon Errors: {String(summary.iconErrors ?? 0)}</div>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>Type</th><th>Title</th><th>Impressions</th><th>Clicks (CTR)</th><th>Errors</th></tr></thead>
          <tbody>
            {breakdown.length === 0 ? (
              <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>No banner telemetry recorded in selected date window.</td></tr>
            ) : breakdown.map((b, i) => (
              <tr key={i}>
                <td><span className="badge info">{String(b.kind).toUpperCase()}</span></td>
                <td>{String(b.title)}</td>
                <td>{String(b.impressions)}</td>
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
