import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Eye,
  Plus,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch, downloadCsv } from '../api';
import { PhonePreview } from './PhonePreview';

export type Rec = Record<string, unknown>;

export interface StudioSharedProps {
  token: string;
  revisions: Rec[];
  remoteConfig: Rec;
  setRemoteConfig: (next: Rec) => void;
  themes: Rec[];
  pages: Rec[];
  ads: Rec[];
  placements: Rec[];
  banners: Rec[];
  features: Rec[];
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}

const APPROVED_ICONS = [
  'home',
  'menu_book',
  'inventory_2',
  'grid_view',
  'receipt_long',
  'people',
  'shopping_bag',
  'calculate',
  'bar_chart',
  'payments',
  'qr_code',
  'campaign',
  'notifications',
  'workspace_premium',
  'support_agent',
];

const APPROVED_DESTINATIONS = [
  '/home',
  '/khata',
  '/products',
  '/new-bill',
  '/customers',
  '/reports',
  '/expenses',
  '/suppliers',
  '/staff',
  '/cash',
  '/sales',
  '/purchases',
  '/profile',
  '/subscription',
  '/support',
  '/settings',
];

const SECTION_TYPES = ['hero', 'text', 'image', 'video', 'button', 'banner', 'card', 'collection', 'faq_item'];

function ctr(clicks: unknown, impressions: unknown): string {
  const c = Number(clicks ?? 0);
  const i = Number(impressions ?? 0);
  if (!i) return '0.0%';
  return `${((c / i) * 100).toFixed(1)}%`;
}

function activeThemeTokens(themes: Rec[]): Rec {
  const pub = themes.find((t) => t.status === 'PUBLISHED');
  return ((pub?.tokensJson ?? themes[0]?.tokensJson ?? {}) as Rec);
}

// ---------------------------------------------------------------------------
// 1. SCREEN & UI CONTROL CENTER
// ---------------------------------------------------------------------------
export function UiControlCenterTab(props: StudioSharedProps) {
  const { token, revisions, remoteConfig, setRemoteConfig, themes, banners, onReload, onToast, onConfirm } = props;
  const [selectedScreen, setSelectedScreen] = useState('home');
  const [note, setNote] = useState('');
  const [minAppVersion, setMinAppVersion] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  const [showRawJson, setShowRawJson] = useState(false);
  const [rawJsonText, setRawJsonText] = useState('');
  const [busy, setBusy] = useState(false);

  const screens = ((remoteConfig.screens ?? {}) as Record<string, Rec>);
  const cur = screens[selectedScreen] ?? {};

  const updateScreenField = (field: string, value: unknown) => {
    setRemoteConfig({
      ...remoteConfig,
      screens: {
        ...screens,
        [selectedScreen]: {
          ...cur,
          [field]: value,
        },
      },
    });
  };

  const saveRevision = async (publishNow: boolean, scheduledFor?: string) => {
    setBusy(true);
    try {
      let payloadConfig = remoteConfig;
      if (showRawJson && rawJsonText.trim()) {
        payloadConfig = JSON.parse(rawJsonText) as Rec;
        setRemoteConfig(payloadConfig);
      }
      await apiFetch(
        '/admin/remote-config/draft',
        {
          method: 'POST',
          body: JSON.stringify({
            configJson: payloadConfig,
            note: note || (publishNow ? `Published ${selectedScreen} UI` : `Draft ${selectedScreen} UI`),
            minAppVersion: minAppVersion || undefined,
            publishNow,
            scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
          }),
        },
        token,
      );
      setNote('');
      await onReload();
      onToast(publishNow ? 'UI configuration published live!' : scheduledFor ? 'UI configuration scheduled.' : 'Draft saved.');
    } catch (e) {
      onToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const publishExisting = (id: string) => {
    onConfirm('Publish Revision', 'Publish this draft revision live to all Dukan Sathi apps?', async () => {
      await apiFetch(`/admin/remote-config/publish/${id}`, { method: 'POST' }, token);
      await onReload();
      onToast('Revision published.');
    });
  };

  const rollback = (id: string, version: number) => {
    onConfirm('Rollback Configuration', `Restore and publish configuration version v${version}?`, async () => {
      await apiFetch(`/admin/remote-config/rollback/${id}`, { method: 'POST' }, token);
      await onReload();
      onToast(`Rolled back to v${version}.`);
    });
  };

  const toggleKillSwitch = () => {
    const currentlyOn = Boolean(remoteConfig.globalKillSwitch);
    onConfirm(
      currentlyOn ? 'Disable Kill Switch' : 'Activate Emergency Kill Switch',
      currentlyOn
        ? 'Restore normal remote features across all apps?'
        : 'Enable global maintenance banner? Offline POS billing and Khata remain accessible safely.',
      async () => {
        await apiFetch(
          '/admin/features/emergency-kill-switch',
          {
            method: 'POST',
            body: JSON.stringify({
              enabled: !currentlyOn,
              message: String(remoteConfig.killSwitchMessage ?? 'Scheduled maintenance in progress.'),
            }),
          },
          token,
        );
        await onReload();
        onToast(!currentlyOn ? 'Emergency Kill Switch activated.' : 'Emergency Kill Switch cleared.');
      },
    );
  };

  return (
    <div className="split-studio">
      <div>
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div>
              <h3 className="section-title" style={{ marginBottom: 2 }}>App Screen & UI Control Center</h3>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Validated remote UI tokens with Draft, Schedule, Live Preview & One-Click Rollback
              </div>
            </div>
            <div className="row">
              <button
                className="btn ghost sm"
                onClick={() => {
                  setRawJsonText(JSON.stringify(remoteConfig, null, 2));
                  setShowRawJson((v) => !v);
                }}
              >
                {showRawJson ? 'Visual Editor' : 'JSON Inspector'}
              </button>
              <button
                className={remoteConfig.globalKillSwitch ? 'btn sm amber' : 'btn sm danger'}
                onClick={toggleKillSwitch}
              >
                <ShieldAlert size={14} />
                {remoteConfig.globalKillSwitch ? 'Kill Switch ON' : 'Emergency Kill Switch'}
              </button>
            </div>
          </div>

          {showRawJson ? (
            <label className="field">
              <span>Remote Config JSON Schema</span>
              <textarea rows={18} value={rawJsonText} onChange={(e) => setRawJsonText(e.target.value)} style={{ fontFamily: 'monospace' }} />
            </label>
          ) : (
            <>
              <div className="row" style={{ marginBottom: 12 }}>
                {['home', 'billing', 'khata', 'stock', 'more', 'profile', 'reports'].map((scr) => (
                  <button
                    key={scr}
                    className={`btn sm ${selectedScreen === scr ? '' : 'ghost'}`}
                    onClick={() => setSelectedScreen(scr)}
                  >
                    {scr.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>Screen Title</span>
                  <input value={String(cur.title ?? '')} onChange={(e) => updateScreenField('title', e.target.value)} />
                </label>
                <label className="field">
                  <span>Subtitle</span>
                  <input value={String(cur.subtitle ?? '')} onChange={(e) => updateScreenField('subtitle', e.target.value)} />
                </label>
                <label className="field">
                  <span>Top Announcement</span>
                  <input value={String(cur.announcement ?? '')} onChange={(e) => updateScreenField('announcement', e.target.value)} placeholder="Optional banner strip" />
                </label>
                <label className="field">
                  <span>Description</span>
                  <input value={String(cur.description ?? '')} onChange={(e) => updateScreenField('description', e.target.value)} />
                </label>
                <label className="field">
                  <span>Primary CTA Label</span>
                  <input value={String(cur.ctaText ?? '')} onChange={(e) => updateScreenField('ctaText', e.target.value)} />
                </label>
                <label className="field">
                  <span>CTA Color</span>
                  <input type="color" value={String(cur.ctaColor ?? '#0F766E')} onChange={(e) => updateScreenField('ctaColor', e.target.value)} style={{ height: 36, padding: 3 }} />
                </label>
                <label className="field">
                  <span>Button Visibility</span>
                  <select value={cur.ctaVisible === false ? 'false' : 'true'} onChange={(e) => updateScreenField('ctaVisible', e.target.value === 'true')}>
                    <option value="true">Visible</option>
                    <option value="false">Hidden</option>
                  </select>
                </label>
                <label className="field">
                  <span>Icon Name (Approved)</span>
                  <select value={String(cur.iconName ?? 'home')} onChange={(e) => updateScreenField('iconName', e.target.value)}>
                    {APPROVED_ICONS.map((ic) => <option key={ic} value={ic}>{ic}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Title Font Size (sp)</span>
                  <input type="number" min={12} max={34} value={Number(cur.titleFontSize ?? 20)} onChange={(e) => updateScreenField('titleFontSize', Number(e.target.value))} />
                </label>
                <label className="field">
                  <span>Font Weight</span>
                  <select value={String(cur.fontWeight ?? '700')} onChange={(e) => updateScreenField('fontWeight', e.target.value)}>
                    <option value="400">Regular (400)</option>
                    <option value="600">SemiBold (600)</option>
                    <option value="700">Bold (700)</option>
                    <option value="800">ExtraBold (800)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Card Corner Radius</span>
                  <input type="number" min={0} max={32} value={Number(cur.cardRadius ?? 18)} onChange={(e) => updateScreenField('cardRadius', Number(e.target.value))} />
                </label>
                <label className="field">
                  <span>Section Padding (dp)</span>
                  <input type="number" min={8} max={32} value={Number(cur.paddingDp ?? 16)} onChange={(e) => updateScreenField('paddingDp', Number(e.target.value))} />
                </label>
                <label className="field">
                  <span>Empty State Text</span>
                  <input value={String(cur.emptyText ?? '')} onChange={(e) => updateScreenField('emptyText', e.target.value)} />
                </label>
                <label className="field">
                  <span>Error State Message</span>
                  <input value={String(cur.errorText ?? '')} onChange={(e) => updateScreenField('errorText', e.target.value)} />
                </label>
                <label className="field">
                  <span>Animation Preset</span>
                  <select value={String(cur.animationPreset ?? 'fade_slide')} onChange={(e) => updateScreenField('animationPreset', e.target.value)}>
                    <option value="fade_slide">Fade & Slide</option>
                    <option value="scale_pop">Scale Pop</option>
                    <option value="none">Reduced Motion</option>
                  </select>
                </label>
                <label className="field">
                  <span>Animation Duration (ms)</span>
                  <input type="number" min={0} max={1200} value={Number(cur.animationDurationMs ?? 300)} onChange={(e) => updateScreenField('animationDurationMs', Number(e.target.value))} />
                </label>
                <label className="field">
                  <span>Show Promo Carousel</span>
                  <select value={cur.showPromoBanner === false ? 'false' : 'true'} onChange={(e) => updateScreenField('showPromoBanner', e.target.value === 'true')}>
                    <option value="true">Visible</option>
                    <option value="false">Hidden</option>
                  </select>
                </label>
                <label className="field">
                  <span>Show Bottom Nav Bar</span>
                  <select value={cur.showBottomNav === false ? 'false' : 'true'} onChange={(e) => updateScreenField('showBottomNav', e.target.value === 'true')}>
                    <option value="true">Visible</option>
                    <option value="false">Hidden</option>
                  </select>
                </label>
              </div>
            </>
          )}

          <div className="form-grid" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <label className="field">
              <span>Release Note</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Diwali home header & CTA refresh" />
            </label>
            <label className="field">
              <span>Min App Version (optional)</span>
              <input value={minAppVersion} onChange={(e) => setMinAppVersion(e.target.value)} placeholder="1.0.0" />
            </label>
            <label className="field">
              <span>Schedule Publish (optional)</span>
              <input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
            </label>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn ghost" disabled={busy} onClick={() => void saveRevision(false)}>
              <Save size={14} /> Save Draft
            </button>
            {scheduleAt && (
              <button className="btn amber" disabled={busy} onClick={() => void saveRevision(false, scheduleAt)}>
                Schedule Publish
              </button>
            )}
            <button className="btn" disabled={busy} onClick={() => void saveRevision(true)}>
              <Send size={14} /> Publish Live
            </button>
          </div>
        </div>

        <div className="panel">
          <h3 className="section-title">Configuration Version History & Rollback</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Note</th>
                  <th>Published / Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {revisions.map((r) => (
                  <tr key={String(r.id)}>
                    <td><strong>v{String(r.version)}</strong></td>
                    <td>
                      <span className={`badge ${r.status === 'PUBLISHED' ? '' : r.status === 'SCHEDULED' ? 'warn' : 'info'}`}>
                        {String(r.status)}
                      </span>
                    </td>
                    <td>{String(r.note ?? '-')}</td>
                    <td>{new Date(String(r.publishedAt ?? r.createdAt)).toLocaleString()}</td>
                    <td className="row">
                      <button
                        className="btn ghost sm"
                        onClick={() => {
                          setRemoteConfig((r.configJson ?? {}) as Rec);
                          onToast(`Loaded v${String(r.version)} into editor preview.`);
                        }}
                      >
                        <Eye size={13} /> Load Preview
                      </button>
                      {r.status === 'DRAFT' && (
                        <button className="btn sm" onClick={() => publishExisting(String(r.id))}>Publish</button>
                      )}
                      {r.status !== 'DRAFT' && (
                        <button className="btn ghost sm" onClick={() => rollback(String(r.id), Number(r.version))}>
                          <RotateCcw size={13} /> Rollback
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <PhonePreview themeTokens={activeThemeTokens(themes)} remoteConfig={remoteConfig} banners={banners} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. DYNAMIC PAGE BUILDER
// ---------------------------------------------------------------------------
export function PageBuilderTab(props: StudioSharedProps) {
  const { token, pages, themes, remoteConfig, onReload, onToast, onConfirm } = props;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [slug, setSlug] = useState('diwali-offer');
  const [title, setTitle] = useState('Festival Billing Offer');
  const [subtitle, setSubtitle] = useState('Upgrade your shop with Pro Billing');
  const [pageType, setPageType] = useState('OFFER');
  const [language, setLanguage] = useState('ALL');
  const [showInQuickActions, setShowInQuickActions] = useState(false);
  const [showInMore, setShowInMore] = useState(true);
  const [sections, setSections] = useState<Rec[]>([
    { type: 'hero', title: 'Save 30% on Annual Pro', body: 'Unlock unlimited WhatsApp receipts & AI insights.' },
    { type: 'button', label: 'View Plans', destination: 'subscription' },
  ]);

  const loadIntoEditor = (p: Rec) => {
    setEditingId(String(p.id));
    setSlug(String(p.slug ?? ''));
    setTitle(String(p.title ?? ''));
    setSubtitle(String(p.subtitle ?? ''));
    setPageType(String(p.pageType ?? 'CUSTOM'));
    setLanguage(String(p.language ?? 'ALL'));
    setShowInQuickActions(Boolean(p.showInQuickActions));
    setShowInMore(p.showInMore !== false);
    setSections(Array.isArray(p.sectionsJson) ? (p.sectionsJson as Rec[]) : []);
  };

  const applyTemplate = (tpl: string) => {
    setEditingId(null);
    if (tpl === 'OFFER') {
      setSlug(`offer-${Date.now().toString().slice(-4)}`);
      setTitle('Special Merchant Offer');
      setSubtitle('Limited-time shopkeeper discount');
      setPageType('OFFER');
      setSections([
        { type: 'hero', title: 'Flat 25% Off Pro Plan', body: 'Automate GST reports & customer payment reminders.' },
        { type: 'card', title: 'Instant Activation', body: 'Zero downtime. Works with your offline data.' },
        { type: 'button', label: 'Upgrade Now', destination: 'subscription' },
      ]);
    } else if (tpl === 'FAQ') {
      setSlug(`help-${Date.now().toString().slice(-4)}`);
      setTitle('Shopkeeper Help Center');
      setSubtitle('Answers for billing, GST & Khata');
      setPageType('FAQ');
      setSections([
        { type: 'faq_item', title: 'Does billing work without internet?', body: 'Yes, all sales & khata entries save offline first and sync automatically later.' },
        { type: 'faq_item', title: 'How do I configure UPI QR?', body: 'Open Profile & Settings and enter your verified merchant UPI ID.' },
      ]);
    } else {
      setSlug(`announcement-${Date.now().toString().slice(-4)}`);
      setTitle('Important Update');
      setSubtitle('New features inside Dukan Sathi');
      setPageType('ANNOUNCEMENT');
      setSections([{ type: 'text', title: 'What is New', body: 'Explore faster GST invoicing and cash drawer counts.' }]);
    }
  };

  const savePage = async (publishNow: boolean) => {
    try {
      const payload = {
        slug: slug.trim().toLowerCase(),
        title,
        subtitle,
        pageType,
        language,
        showInQuickActions,
        showInMore,
        sectionsJson: sections,
        publishNow,
      };
      if (editingId) {
        await apiFetch(`/admin/pages/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) }, token);
      } else {
        await apiFetch('/admin/pages', { method: 'POST', body: JSON.stringify(payload) }, token);
      }
      await onReload();
      onToast(publishNow ? 'Dynamic page published live!' : 'Dynamic page saved as draft.');
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= sections.length) return;
    const copy = [...sections];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setSections(copy);
  };

  const activePreviewPage: Rec = useMemo(() => ({
    slug,
    title,
    subtitle,
    sectionsJson: sections,
  }), [slug, title, subtitle, sections]);

  return (
    <div className="split-studio">
      <div>
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div>
              <h3 className="section-title" style={{ marginBottom: 2 }}>Dynamic Page Builder</h3>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Build remote landing, offer, announcement & FAQ pages without waiting for an APK update
              </div>
            </div>
            <div className="row">
              <button className="btn ghost sm" onClick={() => applyTemplate('OFFER')}>Offer Template</button>
              <button className="btn ghost sm" onClick={() => applyTemplate('FAQ')}>FAQ Template</button>
              <button className="btn ghost sm" onClick={() => applyTemplate('ANNOUNCEMENT')}>Announcement</button>
            </div>
          </div>

          <div className="form-grid">
            <label className="field"><span>Slug (URL / Deep Link)</span><input value={slug} onChange={(e) => setSlug(e.target.value)} /></label>
            <label className="field"><span>Page Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="field"><span>Subtitle</span><input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></label>
            <label className="field">
              <span>Page Type</span>
              <select value={pageType} onChange={(e) => setPageType(e.target.value)}>
                {['LANDING', 'PROMO', 'OFFER', 'ANNOUNCEMENT', 'SUBSCRIPTION', 'FAQ', 'CUSTOM'].map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Language</span>
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="ALL">ALL</option><option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option>
              </select>
            </label>
            <label className="field">
              <span>Show in App Navigation</span>
              <select value={showInMore ? 'more' : showInQuickActions ? 'quick' : 'link'} onChange={(e) => {
                setShowInMore(e.target.value === 'more');
                setShowInQuickActions(e.target.value === 'quick');
              }}>
                <option value="more">More Screen List</option>
                <option value="quick">Home Quick Actions</option>
                <option value="link">Deep Link / Banner Only</option>
              </select>
            </label>
          </div>

          <div className="row" style={{ justifyContent: 'space-between', marginTop: 14, marginBottom: 8 }}>
            <strong>Page Sections ({sections.length})</strong>
            <button className="btn ghost sm" onClick={() => setSections([...sections, { type: 'card', title: 'New Section', body: 'Add details...' }])}>
              <Plus size={14} /> Add Section
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {sections.map((sec, idx) => (
              <div key={idx} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: 12 }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <select
                    value={String(sec.type ?? 'text')}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx] = { ...sec, type: e.target.value };
                      setSections(next);
                    }}
                    style={{ width: 150 }}
                  >
                    {SECTION_TYPES.map((st) => <option key={st} value={st}>{st}</option>)}
                  </select>
                  <div className="row">
                    <button className="btn ghost sm" onClick={() => moveSection(idx, -1)}><ArrowUp size={13} /></button>
                    <button className="btn ghost sm" onClick={() => moveSection(idx, 1)}><ArrowDown size={13} /></button>
                    <button className="btn danger sm" onClick={() => setSections(sections.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>
                  </div>
                </div>
                <div className="form-grid">
                  <input
                    placeholder="Title / Label"
                    value={String(sec.title ?? sec.label ?? '')}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx] = { ...sec, title: e.target.value, label: e.target.value };
                      setSections(next);
                    }}
                  />
                  <input
                    placeholder="Body / Description / Image URL"
                    value={String(sec.body ?? sec.imageUrl ?? '')}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx] = sec.type === 'image' ? { ...sec, imageUrl: e.target.value } : { ...sec, body: e.target.value };
                      setSections(next);
                    }}
                  />
                  <select
                    value={String(sec.destination ?? '')}
                    onChange={(e) => {
                      const next = [...sections];
                      next[idx] = { ...sec, destination: e.target.value };
                      setSections(next);
                    }}
                  >
                    <option value="">No tap destination</option>
                    {APPROVED_DESTINATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
              </div>
            ))}
          </div>

          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn ghost" onClick={() => void savePage(false)}><Save size={14} /> Save Draft</button>
            <button className="btn" onClick={() => void savePage(true)}><Send size={14} /> Publish Page</button>
            {editingId && <button className="btn ghost" onClick={() => setEditingId(null)}>Cancel Edit</button>}
          </div>
        </div>

        <div className="panel">
          <h3 className="section-title">All Remote Pages</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Slug</th><th>Title</th><th>Type</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {pages.map((p) => (
                  <tr key={String(p.id)}>
                    <td><code>/page/{String(p.slug)}</code></td>
                    <td>{String(p.title)}</td>
                    <td>{String(p.pageType)}</td>
                    <td><span className={`badge ${p.status === 'PUBLISHED' ? '' : 'warn'}`}>{String(p.status)}</span></td>
                    <td className="row">
                      <button className="btn ghost sm" onClick={() => loadIntoEditor(p)}>Edit</button>
                      <button className="btn ghost sm" onClick={async () => {
                        await apiFetch(`/admin/pages/${String(p.id)}/duplicate`, { method: 'POST' }, token);
                        await onReload();
                        onToast('Page duplicated.');
                      }}><Copy size={13} /></button>
                      <button className="btn danger sm" onClick={() => onConfirm('Delete Page', `Delete /page/${String(p.slug)}?`, async () => {
                        await apiFetch(`/admin/pages/${String(p.id)}`, { method: 'DELETE' }, token);
                        await onReload();
                        onToast('Page deleted.');
                      })}><Trash2 size={13} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <PhonePreview themeTokens={activeThemeTokens(themes)} remoteConfig={remoteConfig} activePage={activePreviewPage} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. ADVERTISEMENT & PLACEMENT MANAGER
// ---------------------------------------------------------------------------
export function AdsManagerTab(props: StudioSharedProps) {
  const { token, ads, placements, themes, remoteConfig, onReload, onToast, onConfirm } = props;
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Explore');
  const [creativeType, setCreativeType] = useState('NATIVE');
  const [creativeUrl, setCreativeUrl] = useState('');
  const [destinationTarget, setDestinationTarget] = useState('/subscription');
  const [abVariant, setAbVariant] = useState('A');
  const [priority, setPriority] = useState('10');
  const [frequencyCap, setFrequencyCap] = useState('5');
  const [perUserLimit, setPerUserLimit] = useState('15');
  const [targetCitiesCsv, setTargetCitiesCsv] = useState('');
  const [status, setStatus] = useState('ACTIVE');

  const [slotKey, setSlotKey] = useState('home_top');
  const [screenKey, setScreenKey] = useState('home');
  const [position, setPosition] = useState('TOP');
  const [campaignId, setCampaignId] = useState('');

  const resetAdForm = () => {
    setEditingAdId(null);
    setTitle('');
    setDescription('');
    setCtaLabel('Explore');
    setCreativeType('NATIVE');
    setCreativeUrl('');
    setDestinationTarget('/subscription');
    setAbVariant('A');
    setPriority('10');
    setFrequencyCap('5');
    setPerUserLimit('15');
    setTargetCitiesCsv('');
    setStatus('ACTIVE');
  };

  const saveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const targetCitiesJson = targetCitiesCsv
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const payload = {
        title,
        description,
        ctaLabel,
        creativeType,
        creativeUrl: creativeUrl.trim() || undefined,
        destinationType: 'INTERNAL',
        destinationTarget,
        targetCitiesJson,
        abVariant,
        priority: Number(priority || 10),
        frequencyCap: Math.max(1, Number(frequencyCap || 5)),
        perUserLimit: Math.max(1, Number(perUserLimit || 15)),
        status,
      };
      if (editingAdId) {
        await apiFetch(`/admin/ads/${editingAdId}`, { method: 'PUT', body: JSON.stringify(payload) }, token);
        onToast('Ad campaign updated.');
      } else {
        await apiFetch('/admin/ads', { method: 'POST', body: JSON.stringify(payload) }, token);
        onToast('Ad campaign created.');
      }
      resetAdForm();
      await onReload();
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
            campaignId: campaignId || undefined,
            enabled: true,
          }),
        },
        token,
      );
      await onReload();
      onToast('Ad placement saved.');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  return (
    <div className="split-studio">
      <div>
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div>
              <h3 className="section-title" style={{ marginBottom: 2 }}>Advertisement Campaigns</h3>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Real impressions, clicks, CTR & conversion tracking. Safe policy automatically blocks ads on UPI, Payment & PIN screens.
              </div>
            </div>
            <button className="btn ghost sm" onClick={() => void downloadCsv('ads', token)}>
              <Download size={14} /> Export Ads CSV
            </button>
          </div>

          <div className="form-grid" style={{ marginBottom: 14 }}>
            {(['A', 'B'] as const).map((v) => {
              const items = ads.filter((a) => String(a.abVariant ?? 'A').toUpperCase() === v);
              const imp = items.reduce((s, a) => s + Number(a.impressions ?? 0), 0);
              const clk = items.reduce((s, a) => s + Number(a.clicks ?? 0), 0);
              const cnv = items.reduce((s, a) => s + Number(a.conversions ?? 0), 0);
              return (
                <div key={v} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>VARIANT {v} ({items.length} campaigns)</div>
                  <div style={{ fontSize: 15, fontWeight: 800, marginTop: 4 }}>
                    {imp} imp • {clk} clk ({ctr(clk, imp)}) • {cnv} conv ({ctr(cnv, clk)})
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={saveAd} className="form-grid" style={{ marginBottom: 14 }}>
            <label className="field"><span>Campaign Title</span><input required value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="field"><span>Description</span><input value={description} onChange={(e) => setDescription(e.target.value)} /></label>
            <label className="field"><span>CTA Button</span><input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} /></label>
            <label className="field">
              <span>Creative Type</span>
              <select value={creativeType} onChange={(e) => setCreativeType(e.target.value)}>
                <option value="NATIVE">NATIVE</option><option value="IMAGE">IMAGE</option><option value="VIDEO">VIDEO</option>
              </select>
            </label>
            <label className="field"><span>Creative Image/Video URL (HTTPS)</span><input value={creativeUrl} onChange={(e) => setCreativeUrl(e.target.value)} placeholder="https://..." /></label>
            <label className="field">
              <span>App Destination</span>
              <select value={destinationTarget} onChange={(e) => setDestinationTarget(e.target.value)}>
                {APPROVED_DESTINATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label className="field">
              <span>A/B Variant</span>
              <select value={abVariant} onChange={(e) => setAbVariant(e.target.value)}>
                <option value="A">Variant A</option><option value="B">Variant B</option>
              </select>
            </label>
            <label className="field"><span>Priority</span><input type="number" value={priority} onChange={(e) => setPriority(e.target.value)} /></label>
            <label className="field"><span>Session Freq Cap</span><input type="number" min={1} value={frequencyCap} onChange={(e) => setFrequencyCap(e.target.value)} /></label>
            <label className="field"><span>Per-User Daily Limit</span><input type="number" min={1} value={perUserLimit} onChange={(e) => setPerUserLimit(e.target.value)} /></label>
            <label className="field"><span>Target Cities (CSV optional)</span><input value={targetCitiesCsv} onChange={(e) => setTargetCitiesCsv(e.target.value)} placeholder="Pune, Mumbai" /></label>
            <label className="field">
              <span>Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="ACTIVE">ACTIVE</option><option value="PAUSED">PAUSED</option><option value="DRAFT">DRAFT</option>
              </select>
            </label>
            <div className="row" style={{ alignItems: 'end' }}>
              <button className="btn" type="submit">{editingAdId ? 'Save Changes' : 'Create Ad'}</button>
              {editingAdId && <button className="btn ghost" type="button" onClick={resetAdForm}>Cancel</button>}
            </div>
          </form>

          <div className="table-wrap">
            <table>
              <thead><tr><th>Title</th><th>Type</th><th>Status</th><th>Impressions</th><th>Clicks (CTR)</th><th>Conv</th><th>Actions</th></tr></thead>
              <tbody>
                {ads.length === 0 ? (
                  <tr><td colSpan={7} style={{ color: 'var(--muted)' }}>No ad campaigns created yet.</td></tr>
                ) : ads.map((a) => (
                  <tr key={String(a.id)}>
                    <td><strong>{String(a.title)}</strong> <span className="badge info">{String(a.abVariant ?? 'A')}</span></td>
                    <td>{String(a.creativeType)}</td>
                    <td><span className={`badge ${a.status === 'ACTIVE' ? '' : 'warn'}`}>{String(a.status)}</span></td>
                    <td>{String(a.impressions ?? 0)}</td>
                    <td>{String(a.clicks ?? 0)} ({ctr(a.clicks, a.impressions)})</td>
                    <td>{String(a.conversions ?? 0)}</td>
                    <td className="row">
                      <button className="btn ghost sm" onClick={() => {
                        setEditingAdId(String(a.id));
                        setTitle(String(a.title ?? ''));
                        setDescription(String(a.description ?? ''));
                        setCtaLabel(String(a.ctaLabel ?? 'Explore'));
                        setCreativeType(String(a.creativeType ?? 'NATIVE'));
                        setCreativeUrl(String(a.creativeUrl ?? ''));
                        setDestinationTarget(String(a.destinationTarget ?? '/subscription'));
                        setAbVariant(String(a.abVariant ?? 'A'));
                        setPriority(String(a.priority ?? 10));
                        setFrequencyCap(String(a.frequencyCap ?? 5));
                        setPerUserLimit(String(a.perUserLimit ?? 15));
                        setTargetCitiesCsv(Array.isArray(a.targetCitiesJson) ? (a.targetCitiesJson as string[]).join(', ') : '');
                        setStatus(String(a.status ?? 'ACTIVE'));
                      }}>Edit</button>
                      <button className="btn ghost sm" onClick={async () => {
                        await apiFetch(`/admin/ads/${String(a.id)}`, {
                          method: 'PUT',
                          body: JSON.stringify({ title: a.title, status: a.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' }),
                        }, token);
                        await onReload();
                      }}>{a.status === 'ACTIVE' ? 'Pause' : 'Activate'}</button>
                      <button className="btn danger sm" onClick={() => onConfirm('Delete Ad', `Delete campaign "${String(a.title)}"?`, async () => {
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

        <div className="panel">
          <h3 className="section-title">Ad Placement Manager</h3>
          <form onSubmit={upsertPlacement} className="form-grid" style={{ marginBottom: 12 }}>
            <label className="field"><span>Slot Key</span><input required value={slotKey} onChange={(e) => setSlotKey(e.target.value)} /></label>
            <label className="field">
              <span>Safe Screen</span>
              <select value={screenKey} onChange={(e) => setScreenKey(e.target.value)}>
                {['home', 'khata', 'customers', 'products', 'reports', 'subscription', 'settings', 'more'].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Position</span>
              <select value={position} onChange={(e) => setPosition(e.target.value)}>
                <option value="TOP">TOP</option><option value="INLINE">INLINE</option><option value="BOTTOM">BOTTOM</option>
              </select>
            </label>
            <label className="field">
              <span>Assigned Campaign</span>
              <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
                <option value="">Auto highest priority</option>
                {ads.map((a) => <option key={String(a.id)} value={String(a.id)}>{String(a.title)}</option>)}
              </select>
            </label>
            <div style={{ display: 'flex', alignItems: 'end' }}>
              <button className="btn" type="submit">Save Slot</button>
            </div>
          </form>

          <div className="table-wrap">
            <table>
              <thead><tr><th>Slot</th><th>Screen</th><th>Position</th><th>Campaign</th><th>Action</th></tr></thead>
              <tbody>
                {placements.map((p) => (
                  <tr key={String(p.id)}>
                    <td><code>{String(p.slotKey)}</code></td>
                    <td>{String(p.screenKey)}</td>
                    <td>{String(p.position)}</td>
                    <td>{String(((p.campaign as Rec | undefined)?.title) ?? 'Unassigned')}</td>
                    <td>
                      <button className="btn danger sm" onClick={async () => {
                        await apiFetch(`/admin/ad-placements/${String(p.id)}`, { method: 'DELETE' }, token);
                        await onReload();
                      }}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <PhonePreview themeTokens={activeThemeTokens(themes)} remoteConfig={remoteConfig} adSample={ads[0] ?? null} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. BANNER CMS
// ---------------------------------------------------------------------------
export function BannersTab(props: StudioSharedProps) {
  const { token, banners, onReload, onToast, onConfirm } = props;
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState('PROMO');
  const [placement, setPlacement] = useState('HOME_CAROUSEL');
  const [language, setLanguage] = useState('ALL');
  const [ctaLabel, setCtaLabel] = useState('Open');
  const [ctaTarget, setCtaTarget] = useState('/new-bill');
  const [imageUrl, setImageUrl] = useState('');

  const resetBannerForm = () => {
    setEditingBannerId(null);
    setTitle('');
    setSubtitle('');
    setBody('');
    setType('PROMO');
    setPlacement('HOME_CAROUSEL');
    setLanguage('ALL');
    setCtaLabel('Open');
    setCtaTarget('/new-bill');
    setImageUrl('');
  };

  const saveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title,
        subtitle,
        body,
        type,
        placement,
        language,
        ctaLabel,
        ctaTarget,
        imageUrl: imageUrl.trim() || undefined,
        isActive: true,
      };
      if (editingBannerId) {
        await apiFetch(`/admin/banners/${editingBannerId}`, { method: 'PUT', body: JSON.stringify(payload) }, token);
        onToast('Banner updated.');
      } else {
        await apiFetch('/admin/banners', { method: 'POST', body: JSON.stringify(payload) }, token);
        onToast('Banner created.');
      }
      resetBannerForm();
      await onReload();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <h3 className="section-title" style={{ marginBottom: 0 }}>Banner CMS & Carousel Manager</h3>
        <button className="btn ghost sm" onClick={() => void downloadCsv('banners', token)}><Download size={14} /> Export CSV</button>
      </div>

      <form onSubmit={saveBanner} className="form-grid" style={{ marginBottom: 16 }}>
        <label className="field"><span>Title</span><input required value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="field"><span>Subtitle</span><input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></label>
        <label className="field"><span>Body</span><input required value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <label className="field"><span>Type</span><select value={type} onChange={(e) => setType(e.target.value)}><option value="PROMO">PROMO</option><option value="INFO">INFO</option><option value="WARNING">WARNING</option></select></label>
        <label className="field"><span>Placement</span><select value={placement} onChange={(e) => setPlacement(e.target.value)}><option value="HOME_CAROUSEL">HOME_CAROUSEL</option><option value="KHATA_TOP">KHATA_TOP</option><option value="PRODUCTS_TOP">PRODUCTS_TOP</option><option value="REPORTS_TOP">REPORTS_TOP</option><option value="MORE_TOP">MORE_TOP</option></select></label>
        <label className="field"><span>Language</span><select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="ALL">ALL</option><option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option></select></label>
        <label className="field"><span>CTA Label</span><input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} /></label>
        <label className="field"><span>CTA Destination</span><select value={ctaTarget} onChange={(e) => setCtaTarget(e.target.value)}>{APPROVED_DESTINATIONS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
        <label className="field"><span>Banner Image URL (HTTPS)</span><input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." /></label>
        <div className="row" style={{ alignItems: 'end' }}>
          <button className="btn" type="submit">{editingBannerId ? 'Save Banner' : 'Add Banner'}</button>
          {editingBannerId && <button className="btn ghost" type="button" onClick={resetBannerForm}>Cancel</button>}
        </div>
      </form>

      <div className="table-wrap">
        <table>
          <thead><tr><th>Title</th><th>Placement</th><th>Lang</th><th>Stats (Imp/Click/CTR)</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {banners.length === 0 ? (
              <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No banners configured yet.</td></tr>
            ) : banners.map((b) => (
              <tr key={String(b.id)}>
                <td><strong>{String(b.title)}</strong><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{String(b.body)}</div></td>
                <td>{String(b.placement ?? 'HOME_CAROUSEL')}</td>
                <td>{String(b.language ?? 'ALL')}</td>
                <td>{String(b.impressions ?? 0)} / {String(b.clicks ?? 0)} ({ctr(b.clicks, b.impressions)})</td>
                <td><span className={`badge ${b.isActive ? '' : 'off'}`}>{b.isActive ? 'ACTIVE' : 'PAUSED'}</span></td>
                <td className="row">
                  <button className="btn ghost sm" onClick={() => {
                    setEditingBannerId(String(b.id));
                    setTitle(String(b.title ?? ''));
                    setSubtitle(String(b.subtitle ?? ''));
                    setBody(String(b.body ?? ''));
                    setType(String(b.type ?? 'PROMO'));
                    setPlacement(String(b.placement ?? 'HOME_CAROUSEL'));
                    setLanguage(String(b.language ?? 'ALL'));
                    setCtaLabel(String(b.ctaLabel ?? 'Open'));
                    setCtaTarget(String(b.ctaTarget ?? '/new-bill'));
                    setImageUrl(String(b.imageUrl ?? ''));
                  }}>Edit</button>
                  <button className="btn ghost sm" onClick={async () => {
                    await apiFetch(`/admin/banners/${String(b.id)}/status?active=${!b.isActive}`, { method: 'PATCH' }, token);
                    await onReload();
                  }}>{b.isActive ? 'Pause' : 'Enable'}</button>
                  <button className="btn danger sm" onClick={() => onConfirm('Delete Banner', `Delete banner "${String(b.title)}"?`, async () => {
                    await apiFetch(`/admin/banners/${String(b.id)}`, { method: 'DELETE' }, token);
                    await onReload();
                  })}><Trash2 size={13} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. THEME & BRAND STUDIO
// ---------------------------------------------------------------------------
export function ThemeStudioTab(props: StudioSharedProps) {
  const { token, themes, remoteConfig, banners, onReload, onToast, onConfirm } = props;
  const current = themes.find((t) => t.status === 'PUBLISHED') ?? themes[0];
  const [name, setName] = useState(String(current?.name ?? 'Festival Teal Refresh'));
  const [mode, setMode] = useState(String(current?.mode ?? 'LIGHT'));
  const [tokens, setTokens] = useState<Rec>((current?.tokensJson as Rec) ?? activeThemeTokens(themes));

  const setTok = (k: string, v: unknown) => setTokens({ ...tokens, [k]: v });

  const saveTheme = async (publishNow: boolean) => {
    try {
      await apiFetch(
        '/admin/themes',
        { method: 'POST', body: JSON.stringify({ name, mode, tokensJson: tokens, publishNow }) },
        token,
      );
      await onReload();
      onToast(publishNow ? 'Theme published live!' : 'Theme draft saved.');
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  return (
    <div className="split-studio">
      <div>
        <div className="panel">
          <h3 className="section-title">Theme & Brand Control Studio</h3>
          <div className="form-grid" style={{ marginBottom: 14 }}>
            <label className="field"><span>Theme Name</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field">
              <span>Mode</span>
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="LIGHT">LIGHT</option><option value="DARK">DARK</option><option value="SYSTEM">SYSTEM</option>
              </select>
            </label>
            <label className="field">
              <span>Font Family (Supported)</span>
              <select value={String(tokens.fontFamily ?? 'Hind')} onChange={(e) => setTok('fontFamily', e.target.value)}>
                <option value="Hind">Hind (Bundled Offline)</option>
                <option value="Roboto">Roboto</option>
                <option value="Inter">Inter</option>
              </select>
            </label>
            <label className="field"><span>Card Radius (dp)</span><input type="number" min={0} max={32} value={Number(tokens.cardRadius ?? 18)} onChange={(e) => setTok('cardRadius', Number(e.target.value))} /></label>
            <label className="field"><span>Primary Color</span><input type="color" value={String(tokens.primaryColor ?? '#0F766E')} onChange={(e) => setTok('primaryColor', e.target.value)} style={{ height: 36, padding: 3 }} /></label>
            <label className="field"><span>Secondary Color</span><input type="color" value={String(tokens.secondaryColor ?? '#1D4ED8')} onChange={(e) => setTok('secondaryColor', e.target.value)} style={{ height: 36, padding: 3 }} /></label>
            <label className="field"><span>Accent Color</span><input type="color" value={String(tokens.accentColor ?? '#F59E0B')} onChange={(e) => setTok('accentColor', e.target.value)} style={{ height: 36, padding: 3 }} /></label>
            <label className="field"><span>Background Color</span><input type="color" value={String(tokens.backgroundColor ?? '#FFFFFF')} onChange={(e) => setTok('backgroundColor', e.target.value)} style={{ height: 36, padding: 3 }} /></label>
            <label className="field"><span>Card Color</span><input type="color" value={String(tokens.cardColor ?? '#FFFFFF')} onChange={(e) => setTok('cardColor', e.target.value)} style={{ height: 36, padding: 3 }} /></label>
            <label className="field"><span>Primary Text Color</span><input type="color" value={String(tokens.textPrimaryColor ?? '#111827')} onChange={(e) => setTok('textPrimaryColor', e.target.value)} style={{ height: 36, padding: 3 }} /></label>
            <label className="field"><span>Splash Headline</span><input value={String(tokens.splashHeadline ?? 'Dukan Sathi')} onChange={(e) => setTok('splashHeadline', e.target.value)} /></label>
            <label className="field"><span>App Logo URL (fallback safe)</span><input value={String(tokens.logoUrl ?? '')} onChange={(e) => setTok('logoUrl', e.target.value)} placeholder="Optional HTTPS S3 URL" /></label>
          </div>
          <div className="row">
            <button className="btn ghost" onClick={() => void saveTheme(false)}><Save size={14} /> Save Draft Theme</button>
            <button className="btn" onClick={() => void saveTheme(true)}><Sparkles size={14} /> Publish Theme Live</button>
          </div>
        </div>

        <div className="panel">
          <h3 className="section-title">Saved Themes & Rollback</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Mode</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {themes.map((t) => (
                  <tr key={String(t.id)}>
                    <td><strong>{String(t.name)}</strong></td>
                    <td>{String(t.mode)}</td>
                    <td><span className={`badge ${t.status === 'PUBLISHED' ? '' : 'warn'}`}>{String(t.status)}</span></td>
                    <td className="row">
                      <button className="btn ghost sm" onClick={() => {
                        setName(String(t.name));
                        setMode(String(t.mode));
                        setTokens((t.tokensJson ?? {}) as Rec);
                      }}>Preview</button>
                      {t.status !== 'PUBLISHED' && (
                        <button className="btn sm" onClick={async () => {
                          await apiFetch(`/admin/themes/${String(t.id)}/publish`, { method: 'POST' }, token);
                          await onReload();
                          onToast('Theme published live.');
                        }}>Publish</button>
                      )}
                      <button className="btn ghost sm" onClick={async () => {
                        await apiFetch(`/admin/themes/${String(t.id)}/duplicate`, { method: 'POST' }, token);
                        await onReload();
                        onToast('Theme duplicated.');
                      }}><Copy size={13} /></button>
                      <button className="btn danger sm" onClick={() => onConfirm('Delete Theme', `Delete theme "${String(t.name)}"?`, async () => {
                        await apiFetch(`/admin/themes/${String(t.id)}`, { method: 'DELETE' }, token);
                        await onReload();
                      })}><Trash2 size={13} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <PhonePreview themeTokens={tokens} remoteConfig={remoteConfig} banners={banners} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. NAVIGATION & FEATURE CONTROL CENTER
// ---------------------------------------------------------------------------
export function NavigationAndFeaturesTab(props: StudioSharedProps) {
  const { token, remoteConfig, setRemoteConfig, features, onReload, onToast } = props;
  const nav = ((remoteConfig.navigation ?? {}) as Rec);
  const bottomNav = Array.isArray(nav.bottomNav) ? (nav.bottomNav as Rec[]) : [];

  const updateNavItem = (idx: number, patch: Rec) => {
    const next = [...bottomNav];
    next[idx] = { ...next[idx], ...patch };
    setRemoteConfig({ ...remoteConfig, navigation: { ...nav, bottomNav: next } });
  };

  const publishNavigation = async () => {
    try {
      await apiFetch(
        '/admin/remote-config/draft',
        { method: 'POST', body: JSON.stringify({ configJson: remoteConfig, note: 'Updated navigation manager', publishNow: true }) },
        token,
      );
      await onReload();
      onToast('Navigation configuration published.');
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  const toggleFeature = async (f: Rec) => {
    try {
      await apiFetch(
        '/admin/features',
        {
          method: 'POST',
          body: JSON.stringify({
            featureId: f.featureId,
            featureName: f.featureName,
            category: f.category,
            enabled: !f.enabled,
            status: !f.enabled ? 'AVAILABLE' : 'DISABLED',
            rolloutPercent: f.rolloutPercent ?? 100,
            subscriptionRequirement: f.subscriptionRequirement ?? 'FREE',
          }),
        },
        token,
      );
      await onReload();
      onToast(`${String(f.featureName)} ${!f.enabled ? 'enabled' : 'disabled'}.`);
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  return (
    <div>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <h3 className="section-title" style={{ marginBottom: 2 }}>Bottom Navigation & Quick Action Manager</h3>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Customize labels (EN/HI/MR), icons, order and visibility</div>
          </div>
          <button className="btn" onClick={() => void publishNavigation()}><Send size={14} /> Publish Navigation</button>
        </div>

        <div className="table-wrap">
          <table>
            <thead><tr><th>Key</th><th>Label EN</th><th>Label HI</th><th>Label MR</th><th>Icon</th><th>Visible</th></tr></thead>
            <tbody>
              {bottomNav.map((item, idx) => (
                <tr key={String(item.key)}>
                  <td><code>{String(item.key)}</code></td>
                  <td><input value={String(item.labelEn ?? '')} onChange={(e) => updateNavItem(idx, { labelEn: e.target.value })} /></td>
                  <td><input value={String(item.labelHi ?? '')} onChange={(e) => updateNavItem(idx, { labelHi: e.target.value })} /></td>
                  <td><input value={String(item.labelMr ?? '')} onChange={(e) => updateNavItem(idx, { labelMr: e.target.value })} /></td>
                  <td>
                    <select value={String(item.icon ?? 'home')} onChange={(e) => updateNavItem(idx, { icon: e.target.value })}>
                      {APPROVED_ICONS.map((ic) => <option key={ic} value={ic}>{ic}</option>)}
                    </select>
                  </td>
                  <td>
                    <button className={`btn sm ${item.visible === false ? 'danger' : ''}`} onClick={() => updateNavItem(idx, { visible: item.visible === false })}>
                      {item.visible === false ? 'Hidden' : 'Visible'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <h3 className="section-title" style={{ marginBottom: 2 }}>Feature Control Center (22 Modules)</h3>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Disabling a feature never deletes or blocks stored offline user financial records</div>
          </div>
          <button className="btn ghost sm" onClick={async () => {
            await apiFetch('/admin/features/seed-defaults', { method: 'POST' }, token);
            await onReload();
            onToast('22 default modules synchronized.');
          }}>Sync Default Modules</button>
        </div>

        <div className="table-wrap">
          <table>
            <thead><tr><th>Module</th><th>Category</th><th>Plan</th><th>Rollout %</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {features.map((f) => (
                <tr key={String(f.featureId)}>
                  <td><strong>{String(f.featureName)}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{String(f.featureId)}</div></td>
                  <td>{String(f.category)}</td>
                  <td>{String(f.subscriptionRequirement ?? 'FREE')}</td>
                  <td>{String(f.rolloutPercent ?? 100)}%</td>
                  <td><span className={`badge ${f.enabled ? '' : 'off'}`}>{f.enabled ? 'ENABLED' : 'DISABLED'}</span></td>
                  <td>
                    <button className={`btn sm ${f.enabled ? 'danger' : ''}`} onClick={() => void toggleFeature(f)}>
                      {f.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
