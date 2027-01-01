import { ArrowDown, ArrowUp, Award, CheckCircle2, Crown, EyeOff, LayoutTemplate, MessageSquare, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../api';

type Rec = Record<string, any>;

interface Props {
  mode: 'page-builder' | 'form-builder' | 'top5-comments';
  token: string;
  config: Rec;
  top5Monitor: Rec[];
  comments: Rec[];
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function MarketplaceBuildersTab({ mode, token, config, top5Monitor, comments, onReload, onToast }: Props) {
  const [pageCfg, setPageCfg] = useState<Rec>(() => ({ ...(config?.pageBuilderJson ?? {}) }));
  const [formCfg, setFormCfg] = useState<Rec>(() => ({ ...(config?.formSchemaJson ?? {}) }));
  const [top5Cfg, setTop5Cfg] = useState<Rec>(() => ({ ...(config?.top5ConfigJson ?? {}) }));

  useEffect(() => {
    if (config?.pageBuilderJson) setPageCfg({ ...(config.pageBuilderJson ?? {}) });
    if (config?.formSchemaJson) setFormCfg({ ...(config.formSchemaJson ?? {}) });
    if (config?.top5ConfigJson) setTop5Cfg({ ...(config.top5ConfigJson ?? {}) });
  }, [config]);
  const [newField, setNewField] = useState({
    key: '',
    label: '',
    step: 4,
    type: 'text',
    required: false,
    visible: true,
    maxLength: 120,
  });
  const [saving, setSaving] = useState(false);

  const sections: Rec[] = Array.isArray(pageCfg.sections) ? [...pageCfg.sections].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];
  const fields: Rec[] = Array.isArray(formCfg.fields) ? [...formCfg.fields].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];

  const saveBuilderConfig = async (patch: Rec) => {
    setSaving(true);
    try {
      await apiFetch('/admin/marketplace/config', { method: 'PATCH', body: JSON.stringify(patch) }, token);
      onToast('Marketplace configuration saved & published to Flutter app.');
      await onReload();
    } catch (e) {
      onToast((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'page-builder') {
    const moveSection = (idx: number, dir: -1 | 1) => {
      const target = idx + dir;
      if (target < 0 || target >= sections.length) return;
      const copy = [...sections];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      setPageCfg({ ...pageCfg, sections: copy.map((s, i) => ({ ...s, order: i + 1 })) });
    };

    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <LayoutTemplate size={16} /> E. Advertisement Page Builder (9 Sections & Purple/White Theme)
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ fontSize: 12 }}>
              Header Title
              <input value={pageCfg.headerTitle ?? 'Advertisement Details'} onChange={(e) => setPageCfg({ ...pageCfg, headerTitle: e.target.value })} />
            </label>
            <label style={{ fontSize: 12 }}>
              Primary Purple Hex
              <input value={pageCfg.primaryColor ?? '#6D28D9'} onChange={(e) => setPageCfg({ ...pageCfg, primaryColor: e.target.value })} />
            </label>
            <label style={{ fontSize: 12 }}>
              Call CTA Label
              <input value={pageCfg.callButtonLabel ?? 'CALL NOW'} onChange={(e) => setPageCfg({ ...pageCfg, callButtonLabel: e.target.value })} />
            </label>
            <label style={{ fontSize: 12 }}>
              WhatsApp CTA Label
              <input value={pageCfg.whatsappButtonLabel ?? 'WHATSAPP'} onChange={(e) => setPageCfg({ ...pageCfg, whatsappButtonLabel: e.target.value })} />
            </label>
            <label style={{ fontSize: 12 }}>
              Max Photos / Videos / GIFs
              <div style={{ display: 'flex', gap: 6 }}>
                <input type="number" value={pageCfg.maxPhotos ?? 8} onChange={(e) => setPageCfg({ ...pageCfg, maxPhotos: Number(e.target.value) })} />
                <input type="number" value={pageCfg.maxVideos ?? 3} onChange={(e) => setPageCfg({ ...pageCfg, maxVideos: Number(e.target.value) })} />
                <input type="number" value={pageCfg.maxGifs ?? 3} onChange={(e) => setPageCfg({ ...pageCfg, maxGifs: Number(e.target.value) })} />
              </div>
            </label>
            <label style={{ fontSize: 12 }}>
              Max Image MB / Video Sec
              <div style={{ display: 'flex', gap: 6 }}>
                <input type="number" value={pageCfg.maxImageMb ?? 8} onChange={(e) => setPageCfg({ ...pageCfg, maxImageMb: Number(e.target.value) })} />
                <input type="number" value={pageCfg.maxVideoSec ?? 60} onChange={(e) => setPageCfg({ ...pageCfg, maxVideoSec: Number(e.target.value) })} />
              </div>
            </label>
          </div>

          <h4 style={{ margin: '6px 0 0', fontSize: 13 }}>9 Ordered Detail Sections</h4>
          {sections.map((sec, idx) => (
            <div
              key={sec.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'var(--bg)',
              }}
            >
              <span className="badge">#{idx + 1}</span>
              <strong style={{ flex: 1, fontSize: 13 }}>{sec.label}</strong>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={sec.visible !== false}
                  onChange={(e) => {
                    const copy = [...sections];
                    copy[idx] = { ...sec, visible: e.target.checked };
                    setPageCfg({ ...pageCfg, sections: copy });
                  }}
                />
                Visible
              </label>
              <button className="btn ghost" style={{ padding: '4px 7px' }} onClick={() => moveSection(idx, -1)}>
                <ArrowUp size={13} />
              </button>
              <button className="btn ghost" style={{ padding: '4px 7px' }} onClick={() => moveSection(idx, 1)}>
                <ArrowDown size={13} />
              </button>
            </div>
          ))}
          <button className="btn primary" disabled={saving} onClick={() => void saveBuilderConfig({ pageBuilderJson: pageCfg })}>
            <Save size={14} /> {saving ? 'Saving...' : 'Publish Page Builder to App'}
          </button>
        </div>

        {/* Live Purple & White Mobile Ad Card Preview */}
        <div className="card">
          <h3 className="section-title">Live Mobile Purple & White Ad Preview</h3>
          <div style={{ maxWidth: 340, margin: '0 auto', borderRadius: 20, overflow: 'hidden', border: '2px solid #DDD6FE', background: '#FFFFFF', color: '#1E1B4B' }}>
            <div style={{ background: pageCfg.primaryColor ?? '#6D28D9', color: '#FFF', padding: '12px 14px', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
              <span>← {pageCfg.headerTitle ?? 'Advertisement Details'}</span>
              <span>♡ ↗ ⋮</span>
            </div>
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {sections
                .filter((s) => s.visible !== false)
                .map((s) => (
                  <div key={s.key} style={{ padding: 8, borderRadius: 10, border: '1px solid #EDE9FE', background: s.key === 'offer_card' ? '#F5F3FF' : '#FAFAFA', fontSize: 12 }}>
                    <strong>{s.label}</strong>
                    {s.key === 'direct_contact' && (
                      <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                        <span style={{ flex: 1, textAlign: 'center', padding: 6, borderRadius: 8, background: pageCfg.primaryColor ?? '#6D28D9', color: '#fff', fontWeight: 700 }}>
                          {pageCfg.callButtonLabel ?? 'CALL NOW'}
                        </span>
                        <span style={{ flex: 1, textAlign: 'center', padding: 6, borderRadius: 8, background: '#16A34A', color: '#fff', fontWeight: 700 }}>
                          {pageCfg.whatsappButtonLabel ?? 'WHATSAPP'}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'form-builder') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 className="section-title" style={{ margin: 0 }}>
              F. Advertisement Form Schema Builder (Schema v{config?.schemaVersion ?? 1})
            </h3>
            <button className="btn primary" disabled={saving} onClick={() => void saveBuilderConfig({ formSchemaJson: formCfg })}>
              <Save size={14} /> Save & Bump Schema Version
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 12 }}>
            <input placeholder="Field Key (e.g. gstNote)" value={newField.key} onChange={(e) => setNewField({ ...newField, key: e.target.value })} />
            <input placeholder="Label (e.g. Special GST Note)" value={newField.label} onChange={(e) => setNewField({ ...newField, label: e.target.value })} />
            <select value={newField.step} onChange={(e) => setNewField({ ...newField, step: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5, 6].map((st) => (
                <option key={st} value={st}>
                  Step {st}
                </option>
              ))}
            </select>
            <select value={newField.type} onChange={(e) => setNewField({ ...newField, type: e.target.value })}>
              <option value="text">Text</option>
              <option value="textarea">Textarea</option>
              <option value="number">Number</option>
              <option value="phone">Phone</option>
              <option value="url">URL</option>
            </select>
            <button
              className="btn ghost"
              onClick={() => {
                if (!newField.key.trim() || !newField.label.trim()) return;
                setFormCfg({
                  ...formCfg,
                  fields: [...fields, { ...newField, key: newField.key.trim(), label: newField.label.trim(), order: fields.length + 1 }],
                });
                setNewField({ ...newField, key: '', label: '' });
              }}
            >
              <Plus size={14} /> Add Field
            </button>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Step</th>
                <th>Key</th>
                <th>Label</th>
                <th>Type</th>
                <th>Max Len</th>
                <th>Required</th>
                <th>Visible</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((f, idx) => (
                <tr key={f.key}>
                  <td>Step {f.step}</td>
                  <td>
                    <code>{f.key}</code>
                  </td>
                  <td>{f.label}</td>
                  <td>{f.type}</td>
                  <td>{f.maxLength}</td>
                  <td>
                    <input
                      type="checkbox"
                      checked={f.required === true}
                      onChange={(e) => {
                        const copy = [...fields];
                        copy[idx] = { ...f, required: e.target.checked };
                        setFormCfg({ ...formCfg, fields: copy });
                      }}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={f.visible !== false}
                      onChange={(e) => {
                        const copy = [...fields];
                        copy[idx] = { ...f, visible: e.target.checked };
                        setFormCfg({ ...formCfg, fields: copy });
                      }}
                    />
                  </td>
                  <td>
                    <button
                      className="btn danger"
                      style={{ padding: '4px 8px' }}
                      onClick={() => setFormCfg({ ...formCfg, fields: fields.filter((x) => x.key !== f.key) })}
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* G. TOP 5 CAROUSEL MONITOR */}
      <div className="card">
        <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Crown size={16} color="#F59E0B" /> G. Home Top-5 VIP Carousel Settings & Live Monitor ({top5Monitor.length})
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 12 }}>
          <input value={top5Cfg.crownTitle ?? 'VIP #1 CITY CHAMPION'} onChange={(e) => setTop5Cfg({ ...top5Cfg, crownTitle: e.target.value })} placeholder="Rank 1 Crown Title" />
          <input type="number" value={top5Cfg.carouselAutoSlideMs ?? 4500} onChange={(e) => setTop5Cfg({ ...top5Cfg, carouselAutoSlideMs: Number(e.target.value) })} placeholder="Slide Interval (ms)" />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={top5Cfg.carouselEnabled !== false} onChange={(e) => setTop5Cfg({ ...top5Cfg, carouselEnabled: e.target.checked })} />
            Carousel Enabled
          </label>
          <button className="btn primary" disabled={saving} onClick={() => void saveBuilderConfig({ top5ConfigJson: top5Cfg })}>
            <Sparkles size={14} /> Save Top-5 Config
          </button>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>City</th>
              <th>Business & Ad</th>
              <th>Bid ₹</th>
              <th>Status</th>
              <th>Verified Badge</th>
            </tr>
          </thead>
          <tbody>
            {top5Monitor.map((ad) => (
              <tr key={ad.id}>
                <td>
                  <span className="badge success">
                    {ad.currentRank === 1 ? '👑 #1 Gold' : ad.currentRank === 2 ? '🥈 #2 Silver' : ad.currentRank === 3 ? '🥉 #3 Bronze' : `🏅 #${ad.currentRank}`}
                  </span>
                </td>
                <td>{ad.city}</td>
                <td>
                  <strong>{ad.businessName}</strong> — {ad.title}
                </td>
                <td>₹{Number(ad.highestBidAmount ?? 0).toLocaleString('en-IN')}</td>
                <td>
                  <span className="badge">{ad.lifecycleStatus}</span>
                </td>
                <td>
                  <button
                    className={`btn ${ad.verifiedBadge ? 'primary' : 'ghost'}`}
                    style={{ padding: '4px 9px', fontSize: 12 }}
                    onClick={async () => {
                      await apiFetch(`/admin/marketplace/ads/${ad.id}/verify-badge`, { method: 'POST', body: JSON.stringify({ verified: !ad.verifiedBadge }) }, token);
                      onToast(`Updated Verified Badge for ${ad.businessName}`);
                      await onReload();
                    }}
                  >
                    <Award size={13} /> {ad.verifiedBadge ? 'Verified' : 'Grant Verified'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* COMMENTS & REVIEW MODERATION */}
      <div className="card">
        <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <MessageSquare size={16} /> Comments, Replies & Review Moderation ({comments.length})
        </h3>
        {comments.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>No customer comments yet.</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Shop / Ad</th>
                <th>Author</th>
                <th>Comment</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {comments.map((c) => (
                <tr key={c.id}>
                  <td>
                    {c.ad?.businessName} ({c.ad?.city})
                  </td>
                  <td>{c.userName}</td>
                  <td style={{ maxWidth: 320 }}>{c.text}</td>
                  <td>
                    <span className="badge">{c.status}</span>
                  </td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn ghost"
                      onClick={async () => {
                        await apiFetch(`/admin/marketplace/comments/${c.id}/moderate`, { method: 'POST', body: JSON.stringify({ status: 'ACTIVE' }) }, token);
                        await onReload();
                      }}
                    >
                      <CheckCircle2 size={13} /> Restore
                    </button>
                    <button
                      className="btn danger"
                      onClick={async () => {
                        await apiFetch(`/admin/marketplace/comments/${c.id}/moderate`, { method: 'POST', body: JSON.stringify({ status: 'HIDDEN' }) }, token);
                        await onReload();
                      }}
                    >
                      <EyeOff size={13} /> Hide
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
