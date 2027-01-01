import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  CheckCircle2,
  CreditCard,
  Crown,
  Download,
  Edit3,
  Eye,
  Gavel,
  GitMerge,
  Globe2,
  LayoutTemplate,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { API_BASE, apiFetch } from '../api';
import { MarketplaceAnalyticsView } from './MarketplaceAnalyticsView';
import { MarketplaceBuildersTab } from './MarketplaceBuildersTab';

type Rec = Record<string, any>;
type SubTab =
  | 'dashboard'
  | 'geo'
  | 'auctions'
  | 'slots'
  | 'ads'
  | 'page-builder'
  | 'form-builder'
  | 'top5-comments'
  | 'payments'
  | 'notifications'
  | 'more';

interface Props {
  token: string;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}

export function MarketplaceAdminTab({ token, onToast, onConfirm }: Props) {
  const [subTab, setSubTab] = useState<SubTab>('dashboard');
  const [loading, setLoading] = useState(false);

  const [dashboard, setDashboard] = useState<Rec>({});
  const [chartsData, setChartsData] = useState<Rec | null>(null);
  const [mktConfig, setMktConfig] = useState<Rec>({});
  const [adminComments, setAdminComments] = useState<Rec[]>([]);
  const [geoUsersModal, setGeoUsersModal] = useState<Rec | null>(null);
  const [mergeForm, setMergeForm] = useState({ sourceId: '', targetId: '' });
  const [geoData, setGeoData] = useState<{ allowedGeoLevels: string[]; locations: Rec[] }>({
    allowedGeoLevels: ['STATE', 'DISTRICT', 'CITY'],
    locations: [],
  });
  const [auctions, setAuctions] = useState<Rec[]>([]);
  const [selectedAuctionId, setSelectedAuctionId] = useState('');
  const [slotsData, setSlotsData] = useState<Rec>({ reservations: [], rankedAds: [], auction: null });
  const [ads, setAds] = useState<Rec[]>([]);
  const [slotRequests, setSlotRequests] = useState<Rec[]>([]);
  const [paymentsData, setPaymentsData] = useState<Rec>({ gateway: {}, transactions: [], refunds: [] });
  const [notifData, setNotifData] = useState<{ rules: Rec[]; recentLogs: Rec[] }>({ rules: [], recentLogs: [] });
  const [moreData, setMoreData] = useState<Rec>({
    categories: [],
    reports: [],
    suspiciousBids: [],
    auditLogs: [],
    cityPerformance: [],
  });

  // Filters & Forms
  const [geoSearch, setGeoSearch] = useState('');
  const [newGeo, setNewGeo] = useState({
    level: 'CITY',
    state: 'Maharashtra',
    district: '',
    city: '',
    village: '',
    defaultSlotCapacity: 50,
    startingBid: 500,
    minBidIncrement: 50,
    villageAuctionsEnabled: false,
  });

  const [newAuction, setNewAuction] = useState({
    title: '',
    geoLocationId: '',
    slotCapacity: 50,
    startingBid: 500,
    minBidIncrement: 50,
    startsAt: new Date(Date.now() - 60000).toISOString().slice(0, 16),
    endsAt: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 16),
    lifecycleStatus: 'BIDDING_LIVE',
    lateBidExtensionTriggerSec: 120,
    extensionDurationSec: 120,
    maxExtensions: 5,
    resultProcessingDurationSec: 600,
  });
  const [extraSlotsInput, setExtraSlotsInput] = useState<Record<string, number>>({});

  const [adFilterCity, setAdFilterCity] = useState('');
  const [adFilterStatus, setAdFilterStatus] = useState('');
  const [adSearch, setAdSearch] = useState('');
  const [previewAd, setPreviewAd] = useState<Rec | null>(null);
  const [editAdForm, setEditAdForm] = useState<{ title: string; offerHeadline: string; offerDescription: string } | null>(null);

  const [gwForm, setGwForm] = useState<Rec>({});
  const [refundNotes, setRefundNotes] = useState<Record<string, string>>({});
  const [conflictForm, setConflictForm] = useState({ slotNumber: 1, secondAdId: '' });

  const [manualNotif, setManualNotif] = useState({ title: '', body: '', userId: '', auctionId: '', ctaTarget: '/marketplace' });
  const [newCat, setNewCat] = useState({ kind: 'BUSINESS', nameEn: '', nameHi: '', nameMr: '', sortOrder: 20 });

  const loadSection = useCallback(
    async (tabToLoad: SubTab = subTab) => {
      setLoading(true);
      try {
        if (tabToLoad === 'dashboard') {
          const [d, ch] = await Promise.all([
            apiFetch<Rec>('/admin/marketplace/dashboard', {}, token),
            apiFetch<Rec>('/admin/marketplace/analytics-charts', {}, token),
          ]);
          setDashboard(d);
          setChartsData(ch);
        } else if (tabToLoad === 'geo') {
          const g = await apiFetch<{ allowedGeoLevels: string[]; locations: Rec[] }>('/admin/marketplace/geo', {}, token);
          setGeoData(g);
        } else if (tabToLoad === 'auctions' || tabToLoad === 'slots') {
          const [a, g, sr] = await Promise.all([
            apiFetch<Rec[]>('/admin/marketplace/auctions', {}, token),
            apiFetch<{ allowedGeoLevels: string[]; locations: Rec[] }>('/admin/marketplace/geo', {}, token),
            apiFetch<Rec[]>('/admin/marketplace/slot-requests', {}, token),
          ]);
          setAuctions(a);
          setGeoData(g);
          setSlotRequests(sr);
          const aucId = selectedAuctionId || a[0]?.id || '';
          if (aucId) {
            setSelectedAuctionId(aucId);
            if (tabToLoad === 'slots') {
              const s = await apiFetch<Rec>(`/admin/marketplace/auctions/${aucId}/slots`, {}, token);
              setSlotsData(s);
            }
          }
        } else if (tabToLoad === 'ads') {
          const qs = new URLSearchParams();
          if (adFilterCity.trim()) qs.set('city', adFilterCity.trim());
          if (adFilterStatus.trim()) qs.set('status', adFilterStatus.trim());
          if (adSearch.trim()) qs.set('search', adSearch.trim());
          const rows = await apiFetch<Rec[]>(`/admin/marketplace/ads?${qs.toString()}`, {}, token);
          setAds(rows);
        } else if (tabToLoad === 'page-builder' || tabToLoad === 'form-builder' || tabToLoad === 'top5-comments') {
          const [cfg, ch, cmts] = await Promise.all([
            apiFetch<Rec>('/admin/marketplace/config', {}, token),
            apiFetch<Rec>('/admin/marketplace/analytics-charts', {}, token),
            apiFetch<Rec[]>('/admin/marketplace/comments', {}, token),
          ]);
          setMktConfig(cfg);
          setChartsData(ch);
          setAdminComments(cmts);
        } else if (tabToLoad === 'payments') {
          const p = await apiFetch<Rec>('/admin/marketplace/payments', {}, token);
          setPaymentsData(p);
          if (p.gateway) setGwForm(p.gateway);
        } else if (tabToLoad === 'notifications') {
          const n = await apiFetch<{ rules: Rec[]; recentLogs: Rec[] }>('/admin/marketplace/notifications', {}, token);
          setNotifData(n);
        } else if (tabToLoad === 'more') {
          const m = await apiFetch<Rec>('/admin/marketplace/more', {}, token);
          setMoreData(m);
        }
      } catch (e) {
        onToast((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [adFilterCity, adFilterStatus, adSearch, onToast, selectedAuctionId, subTab, token],
  );

  useEffect(() => {
    void loadSection(subTab);
  }, [subTab, loadSection]);

  const downloadCsv = async () => {
    try {
      const res = await fetch(`${API_BASE}/admin/marketplace/payments/export.csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`CSV export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dukan_sathi_ad_transactions_${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Exported Ad Marketplace transactions CSV.');
    } catch (e) {
      onToast((e as Error).message);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Sub-navigation Bar (Sections A - H) */}
      <div className="card" style={{ padding: '10px 14px', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {(
          [
            ['dashboard', 'Overview & Charts', <BarChart3 size={14} key="dash" />],
            ['geo', 'A. All-India Locations', <MapPin size={14} key="a" />],
            ['auctions', 'B. Auction Rules', <Gavel size={14} key="b" />],
            ['slots', 'C. 1–50 Slot Grid', <Award size={14} key="c" />],
            ['ads', 'D. Ad Moderation', <Eye size={14} key="d" />],
            ['page-builder', 'E. Ad Page Builder', <LayoutTemplate size={14} key="e" />],
            ['form-builder', 'F. Form Builder', <Edit3 size={14} key="f" />],
            ['top5-comments', 'G. Top 5 & Comments', <Crown size={14} key="g" />],
            ['payments', 'H. Payments & Refunds', <CreditCard size={14} key="h" />],
            ['notifications', 'I. Notifications (25)', <Bell size={14} key="i" />],
            ['more', 'J. Fraud, Categories & Audit', <ShieldAlert size={14} key="j" />],
          ] as Array<[SubTab, string, ReactNode]>
        ).map(([id, label, icon]) => (
          <button
            key={id}
            className={`btn ${subTab === id ? 'primary' : 'ghost'}`}
            style={{ padding: '7px 12px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
            onClick={() => setSubTab(id)}
          >
            {icon}
            <span>{label}</span>
          </button>
        ))}
        <button
          className="btn ghost"
          style={{ marginLeft: 'auto', padding: '7px 12px', fontSize: 12.5 }}
          onClick={() => void loadSection(subTab)}
          disabled={loading}
        >
          <RefreshCw size={14} />
          <span style={{ marginLeft: 6 }}>{loading ? 'Syncing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* DASHBOARD & ANALYTICS CHARTS */}
      {subTab === 'dashboard' && <MarketplaceAnalyticsView dashboard={dashboard} charts={chartsData} />}

      {/* BUILDERS & TOP-5 / COMMENTS MODULES */}
      {(subTab === 'page-builder' || subTab === 'form-builder' || subTab === 'top5-comments') && (
        <MarketplaceBuildersTab
          key={`${subTab}-${mktConfig?.schemaVersion ?? 1}`}
          mode={subTab}
          token={token}
          config={mktConfig}
          top5Monitor={chartsData?.top5Monitor ?? []}
          comments={adminComments}
          onReload={() => loadSection(subTab)}
          onToast={onToast}
        />
      )}

      {/* SECTION B: CITY & GEO MANAGEMENT */}
      {subTab === 'geo' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3 className="section-title">Add Normalized City / District / Village Geo Target</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
              <select value={newGeo.level} onChange={(e) => setNewGeo({ ...newGeo, level: e.target.value })}>
                <option value="STATE">STATE</option>
                <option value="DISTRICT">DISTRICT</option>
                <option value="CITY">CITY</option>
                <option value="VILLAGE">VILLAGE</option>
              </select>
              <input placeholder="State (e.g. Maharashtra)" value={newGeo.state} onChange={(e) => setNewGeo({ ...newGeo, state: e.target.value })} />
              <input placeholder="District (e.g. Ahilyanagar)" value={newGeo.district} onChange={(e) => setNewGeo({ ...newGeo, district: e.target.value })} />
              <input placeholder="City / Taluka (e.g. Sangamner)" value={newGeo.city} onChange={(e) => setNewGeo({ ...newGeo, city: e.target.value })} />
              {newGeo.level === 'VILLAGE' && (
                <input placeholder="Village Name" value={newGeo.village} onChange={(e) => setNewGeo({ ...newGeo, village: e.target.value })} />
              )}
              <input
                type="number"
                placeholder="Default Slots (50)"
                value={newGeo.defaultSlotCapacity}
                onChange={(e) => setNewGeo({ ...newGeo, defaultSlotCapacity: Number(e.target.value) })}
              />
              <input
                type="number"
                placeholder="Starting Bid ₹"
                value={newGeo.startingBid}
                onChange={(e) => setNewGeo({ ...newGeo, startingBid: Number(e.target.value) })}
              />
              <input
                type="number"
                placeholder="Min Increment ₹"
                value={newGeo.minBidIncrement}
                onChange={(e) => setNewGeo({ ...newGeo, minBidIncrement: Number(e.target.value) })}
              />
            </div>
            <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={newGeo.villageAuctionsEnabled}
                  onChange={(e) => setNewGeo({ ...newGeo, villageAuctionsEnabled: e.target.checked })}
                />
                Enable Village Auctions for this node
              </label>
              <button
                className="btn primary"
                onClick={async () => {
                  try {
                    await apiFetch('/admin/marketplace/geo', { method: 'POST', body: JSON.stringify(newGeo) }, token);
                    onToast('Normalized location added.');
                    await loadSection('geo');
                  } catch (e) {
                    onToast((e as Error).message);
                  }
                }}
              >
                <Plus size={14} /> Add City Target
              </button>
            </div>
          </div>

          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 className="section-title" style={{ margin: 0 }}>
                Normalized Geo Locations ({geoData.locations.length})
              </h3>
              <input
                placeholder="Search state / district / city..."
                value={geoSearch}
                onChange={(e) => setGeoSearch(e.target.value)}
                style={{ maxWidth: 260 }}
              />
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>City / State</th>
                    <th>Normalized Key</th>
                    <th>Level</th>
                    <th>Slots</th>
                    <th>Start Bid / Inc</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {geoData.locations
                    .filter((l) => !geoSearch.trim() || `${l.city} ${l.district} ${l.state} ${l.normalizedKey}`.toLowerCase().includes(geoSearch.toLowerCase()))
                    .map((l) => (
                      <tr key={l.id}>
                        <td>
                          <strong>{l.city}</strong>
                          {l.village ? ` (${l.village})` : ''}
                          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                            {l.district}, {l.state}
                          </div>
                        </td>
                        <td>
                          <code>{l.normalizedKey}</code>
                        </td>
                        <td>{l.level}</td>
                        <td>{l.defaultSlotCapacity}</td>
                        <td>
                          ₹{l.startingBid} / +₹{l.minBidIncrement}
                        </td>
                        <td>
                          <span className={`badge ${l.isActive ? 'success' : 'muted'}`}>{l.isActive ? 'ACTIVE' : 'DISABLED'}</span>
                          {l.level === 'VILLAGE' && (
                            <span className="badge" style={{ marginLeft: 4 }}>
                              {l.villageAuctionsEnabled ? 'VILLAGE ON' : 'VILLAGE OFF'}
                            </span>
                          )}
                        </td>
                        <td style={{ display: 'flex', gap: 6 }}>
                          <button
                            className="btn ghost"
                            style={{ padding: '4px 9px', fontSize: 12 }}
                            onClick={async () => {
                              try {
                                const res = await apiFetch<Rec>(`/admin/marketplace/geo/${l.id}/users`, {}, token);
                                setGeoUsersModal(res);
                              } catch (e) {
                                onToast((e as Error).message);
                              }
                            }}
                          >
                            <Users size={12} /> Shops
                          </button>
                          <button
                            className="btn ghost"
                            style={{ padding: '4px 9px', fontSize: 12 }}
                            onClick={async () => {
                              await apiFetch(
                                `/admin/marketplace/geo/${l.id}`,
                                { method: 'PATCH', body: JSON.stringify({ isActive: !l.isActive }) },
                                token,
                              );
                              onToast(`Updated ${l.city}`);
                              await loadSection('geo');
                            }}
                          >
                            {l.isActive ? 'Disable' : 'Enable'}
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <GitMerge size={15} /> Merge Duplicate Geo Location Safely
            </h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <select value={mergeForm.sourceId} onChange={(e) => setMergeForm({ ...mergeForm, sourceId: e.target.value })} style={{ minWidth: 220 }}>
                <option value="">Duplicate Source Location...</option>
                {geoData.locations.map((g) => (
                  <option key={g.id} value={g.id}>
                    [{g.level}] {g.city}{g.village ? ` (${g.village})` : ''} — {g.district}, {g.state}
                  </option>
                ))}
              </select>
              <span>→</span>
              <select value={mergeForm.targetId} onChange={(e) => setMergeForm({ ...mergeForm, targetId: e.target.value })} style={{ minWidth: 220 }}>
                <option value="">Canonical Target Location...</option>
                {geoData.locations.map((g) => (
                  <option key={g.id} value={g.id}>
                    [{g.level}] {g.city}{g.village ? ` (${g.village})` : ''} — {g.district}, {g.state}
                  </option>
                ))}
              </select>
              <button
                className="btn primary"
                onClick={() =>
                  onConfirm('Merge Geo Locations?', 'Reassign all auctions, ads, businesses and PINs from duplicate source to canonical target?', async () => {
                    await apiFetch('/admin/marketplace/geo/merge', { method: 'POST', body: JSON.stringify(mergeForm) }, token);
                    onToast('Merged duplicate location safely.');
                    setMergeForm({ sourceId: '', targetId: '' });
                    await loadSection('geo');
                  })
                }
              >
                <GitMerge size={14} /> Merge Locations
              </button>
            </div>
          </div>

          {geoUsersModal && (
            <div className="modal-backdrop" onClick={() => setGeoUsersModal(null)}>
              <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
                <h3 className="section-title">
                  Registered Shops & Advertisers in {geoUsersModal.location?.city}
                </h3>
                <p style={{ fontSize: 13, color: 'var(--muted)' }}>
                  Registered Shops: <strong>{geoUsersModal.registeredCount ?? 0}</strong> • Active Advertisers:{' '}
                  <strong>{geoUsersModal.activeAdvertiserCount ?? 0}</strong>
                </p>
                <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                  {(geoUsersModal.businesses ?? []).map((b: Rec) => (
                    <div key={b.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 12.5 }}>
                      <strong>{b.name}</strong> — {b.city}, {b.districtName ?? ''}, {b.stateName ?? ''} ({b.pinCode})
                    </div>
                  ))}
                </div>
                <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => setGeoUsersModal(null)}>
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION C: AUCTIONS & SLOT REQUESTS */}
      {subTab === 'auctions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3 className="section-title">Create City Advertisement Auction (Default 50 Slots)</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
              <input
                placeholder="Auction Title (e.g. Sangamner Festive Top 50)"
                value={newAuction.title}
                onChange={(e) => setNewAuction({ ...newAuction, title: e.target.value })}
              />
              <select value={newAuction.geoLocationId} onChange={(e) => setNewAuction({ ...newAuction, geoLocationId: e.target.value })}>
                <option value="">Select City Target...</option>
                {geoData.locations.map((g) => (
                  <option key={g.id} value={g.id}>
                    [{g.level}] {g.city}{g.village ? ` (${g.village})` : ''} — {g.district}, {g.state}
                  </option>
                ))}
              </select>
              <input
                type="number"
                placeholder="Slots (50)"
                value={newAuction.slotCapacity}
                onChange={(e) => setNewAuction({ ...newAuction, slotCapacity: Number(e.target.value) })}
              />
              <input
                type="number"
                placeholder="Starting Bid ₹"
                value={newAuction.startingBid}
                onChange={(e) => setNewAuction({ ...newAuction, startingBid: Number(e.target.value) })}
              />
              <input
                type="number"
                placeholder="Min Increment ₹"
                value={newAuction.minBidIncrement}
                onChange={(e) => setNewAuction({ ...newAuction, minBidIncrement: Number(e.target.value) })}
              />
              <input type="datetime-local" value={newAuction.startsAt} onChange={(e) => setNewAuction({ ...newAuction, startsAt: e.target.value })} />
              <input type="datetime-local" value={newAuction.endsAt} onChange={(e) => setNewAuction({ ...newAuction, endsAt: e.target.value })} />
              <select
                value={newAuction.lifecycleStatus}
                onChange={(e) => setNewAuction({ ...newAuction, lifecycleStatus: e.target.value })}
              >
                <option value="BIDDING_LIVE">BIDDING_LIVE</option>
                <option value="REGISTRATION_OPEN">REGISTRATION_OPEN</option>
                <option value="SCHEDULED">SCHEDULED</option>
              </select>
              <input
                type="number"
                placeholder="Anti-Snipe Trigger (sec)"
                title="Trigger anti-sniping extension when bid arrives in last N sec"
                value={newAuction.lateBidExtensionTriggerSec}
                onChange={(e) => setNewAuction({ ...newAuction, lateBidExtensionTriggerSec: Number(e.target.value) })}
              />
              <input
                type="number"
                placeholder="Extend Duration (sec)"
                value={newAuction.extensionDurationSec}
                onChange={(e) => setNewAuction({ ...newAuction, extensionDurationSec: Number(e.target.value) })}
              />
              <input
                type="number"
                placeholder="Result Processing (sec)"
                title="10 minutes = 600 seconds"
                value={newAuction.resultProcessingDurationSec}
                onChange={(e) => setNewAuction({ ...newAuction, resultProcessingDurationSec: Number(e.target.value) })}
              />
            </div>
            <button
              className="btn primary"
              style={{ marginTop: 12 }}
              onClick={async () => {
                if (!newAuction.title.trim() || !newAuction.geoLocationId) {
                  onToast('Title and City target are required.');
                  return;
                }
                try {
                  await apiFetch(
                    '/admin/marketplace/auctions',
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        ...newAuction,
                        startsAt: new Date(newAuction.startsAt).toISOString(),
                        endsAt: new Date(newAuction.endsAt).toISOString(),
                      }),
                    },
                    token,
                  );
                  onToast('City Auction created.');
                  setNewAuction({ ...newAuction, title: '' });
                  await loadSection('auctions');
                } catch (e) {
                  onToast((e as Error).message);
                }
              }}
            >
              <Gavel size={14} /> Launch City Auction
            </button>
          </div>

          <div className="card">
            <h3 className="section-title">All City Auctions ({auctions.length})</h3>
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Auction</th>
                    <th>City</th>
                    <th>Slots</th>
                    <th>Base / Inc</th>
                    <th>Participants / Bids</th>
                    <th>Lifecycle Status</th>
                    <th>Controls</th>
                  </tr>
                </thead>
                <tbody>
                  {auctions.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.title}</strong>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          Ends: {new Date(a.endsAt).toLocaleString()}
                        </div>
                      </td>
                      <td>
                        {a.geoLocation?.city}
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{a.normalizedGeoKey}</div>
                      </td>
                      <td>{a.slotCapacity}</td>
                      <td>
                        ₹{a.startingBid} / +₹{a.minBidIncrement}
                      </td>
                      <td>
                        {a._count?.ads ?? 0} ads • {a._count?.bids ?? 0} bids
                      </td>
                      <td>
                        <span className="badge">{a.pausedAt ? `${a.lifecycleStatus} (PAUSED)` : a.lifecycleStatus}</span>
                      </td>
                      <td style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {a.pausedAt ? (
                          <button
                            className="btn ghost"
                            onClick={async () => {
                              await apiFetch(`/admin/marketplace/auctions/${a.id}/transition`, { method: 'POST', body: JSON.stringify({ action: 'RESUME' }) }, token);
                              await loadSection('auctions');
                            }}
                          >
                            <PlayCircle size={13} /> Resume
                          </button>
                        ) : (
                          <button
                            className="btn ghost"
                            onClick={async () => {
                              await apiFetch(`/admin/marketplace/auctions/${a.id}/transition`, { method: 'POST', body: JSON.stringify({ action: 'PAUSE' }) }, token);
                              await loadSection('auctions');
                            }}
                          >
                            <PauseCircle size={13} /> Pause
                          </button>
                        )}
                        <button
                          className="btn ghost"
                          onClick={async () => {
                            await apiFetch(`/admin/marketplace/auctions/${a.id}/transition`, { method: 'POST', body: JSON.stringify({ action: 'START_PROCESSING' }) }, token);
                            onToast('Started 10-minute Result Processing countdown.');
                            await loadSection('auctions');
                          }}
                        >
                          10m Process
                        </button>
                        <button
                          className="btn primary"
                          onClick={() =>
                            onConfirm('Close & Lock Auction?', `Freeze rankings & issue ${a.slotCapacity} winner reservations for ${a.title}?`, async () => {
                              await apiFetch(`/admin/marketplace/auctions/${a.id}/transition`, { method: 'POST', body: JSON.stringify({ action: 'CLOSE' }) }, token);
                              onToast('Auction closed & Top winners reserved.');
                              await loadSection('auctions');
                            })
                          }
                        >
                          Close & Pick Winners
                        </button>
                        <div style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            placeholder="+10"
                            value={extraSlotsInput[a.id] ?? 10}
                            onChange={(e) => setExtraSlotsInput({ ...extraSlotsInput, [a.id]: Number(e.target.value) })}
                            style={{ width: 64 }}
                          />
                          <button
                            className="btn ghost"
                            onClick={async () => {
                              await apiFetch(
                                `/admin/marketplace/auctions/${a.id}/slots`,
                                { method: 'POST', body: JSON.stringify({ addSlots: extraSlotsInput[a.id] ?? 10, reason: 'Admin expansion' }) },
                                token,
                              );
                              onToast('Slots increased safely.');
                              await loadSection('auctions');
                            }}
                          >
                            +Slots
                          </button>
                        </div>
                        <button
                          className="btn danger"
                          onClick={() =>
                            onConfirm('Cancel Auction?', 'Cancelling queues refunds for any already-paid transactions.', async () => {
                              await apiFetch(`/admin/marketplace/auctions/${a.id}/transition`, { method: 'POST', body: JSON.stringify({ action: 'CANCEL' }) }, token);
                              onToast('Auction cancelled & refunds queued.');
                              await loadSection('auctions');
                            })
                          }
                        >
                          Cancel
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <h3 className="section-title">Shopkeeper Extra-Slot & New City Requests ({slotRequests.length})</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Business / City</th>
                  <th>Requested</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {slotRequests.map((sr) => (
                  <tr key={sr.id}>
                    <td>
                      <strong>{sr.businessName}</strong> ({sr.cityName})
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Mob: {sr.contactNumber}</div>
                    </td>
                    <td>+{sr.requestedSlots} slots</td>
                    <td>{sr.reason}</td>
                    <td>
                      <span className="badge">{sr.status}</span>
                    </td>
                    <td>
                      {sr.status === 'PENDING' && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            className="btn primary"
                            onClick={async () => {
                              await apiFetch(
                                `/admin/marketplace/slot-requests/${sr.id}/review`,
                                { method: 'POST', body: JSON.stringify({ status: 'APPROVED', addSlots: sr.requestedSlots, adminNote: 'Approved by Admin' }) },
                                token,
                              );
                              onToast('Slot expansion approved!');
                              await loadSection('auctions');
                            }}
                          >
                            Approve +{sr.requestedSlots}
                          </button>
                          <button
                            className="btn danger"
                            onClick={async () => {
                              await apiFetch(
                                `/admin/marketplace/slot-requests/${sr.id}/review`,
                                { method: 'POST', body: JSON.stringify({ status: 'REJECTED', adminNote: 'Current slots sufficient' }) },
                                token,
                              );
                              await loadSection('auctions');
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION D: 50-SLOT RESERVATION & CONFLICT MATRIX */}
      {subTab === 'slots' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <select
              value={selectedAuctionId}
              onChange={async (e) => {
                setSelectedAuctionId(e.target.value);
                const s = await apiFetch<Rec>(`/admin/marketplace/auctions/${e.target.value}/slots`, {}, token);
                setSlotsData(s);
              }}
              style={{ maxWidth: 340 }}
            >
              {auctions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} ({a.geoLocation?.city} • {a.slotCapacity} slots)
                </option>
              ))}
            </select>
            <div style={{ display: 'flex', gap: 8, marginLeft: 'auto', alignItems: 'center' }}>
              <input
                type="number"
                min={1}
                placeholder="Slot #"
                value={conflictForm.slotNumber}
                onChange={(e) => setConflictForm({ ...conflictForm, slotNumber: Number(e.target.value) })}
                style={{ width: 80 }}
              />
              <input
                placeholder="Second Ad ID for conflict audit"
                value={conflictForm.secondAdId}
                onChange={(e) => setConflictForm({ ...conflictForm, secondAdId: e.target.value })}
                style={{ width: 200 }}
              />
              <button
                className="btn ghost"
                onClick={async () => {
                  if (!selectedAuctionId || !conflictForm.secondAdId) return;
                  try {
                    await apiFetch(
                      '/admin/marketplace/conflicts/simulate-or-check',
                      { method: 'POST', body: JSON.stringify({ auctionId: selectedAuctionId, ...conflictForm }) },
                      token,
                    );
                    onToast('Conflict flagged while preserving earliest reservation!');
                    const s = await apiFetch<Rec>(`/admin/marketplace/auctions/${selectedAuctionId}/slots`, {}, token);
                    setSlotsData(s);
                  } catch (e) {
                    onToast((e as Error).message);
                  }
                }}
              >
                <AlertTriangle size={14} /> Flag Slot Conflict
              </button>
            </div>
          </div>

          <div className="card">
            <h3 className="section-title">Interactive Numbered 1–{slotsData.auction?.slotCapacity ?? 50} Slot Grid (Click Slot to Block/Audit)</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))', gap: 8, marginBottom: 16 }}>
              {Array.from({ length: Number(slotsData.auction?.slotCapacity ?? 50) }, (_, idx) => {
                const slotNo = idx + 1;
                const res = (slotsData.reservations ?? []).find((r: Rec) => Number(r.slotNumber) === slotNo && r.status !== 'RELEASED');
                const st = res?.status ?? 'AVAILABLE';
                const bg =
                  st === 'CONFIRMED'
                    ? '#065F46'
                    : st === 'BLOCKED'
                      ? '#7F1D1D'
                      : st === 'PROVISIONAL'
                        ? '#92400E'
                        : slotNo <= 5
                          ? '#4C1D95'
                          : 'var(--bg)';
                return (
                  <button
                    key={slotNo}
                    className="btn"
                    style={{
                      padding: '8px 4px',
                      background: bg,
                      color: st === 'AVAILABLE' && slotNo > 5 ? 'var(--text)' : '#FFF',
                      border: slotNo <= 5 ? '1px solid #F59E0B' : '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      fontSize: 11,
                    }}
                    title={res ? `Slot #${slotNo}: ${res.ad?.businessName ?? ''} (${st})` : `Slot #${slotNo}: Click to temporarily block`}
                    onClick={() => {
                      if (!selectedAuctionId || st === 'CONFIRMED') return;
                      onConfirm(`Temporarily Block Slot #${slotNo}?`, `Mark Slot #${slotNo} as BLOCKED in ${slotsData.auction?.title ?? 'auction'}?`, async () => {
                        await apiFetch(`/admin/marketplace/auctions/${selectedAuctionId}/slots/${slotNo}/block`, { method: 'POST', body: JSON.stringify({ reason: 'Admin hold from matrix' }) }, token);
                        onToast(`Slot #${slotNo} blocked.`);
                        const s = await apiFetch<Rec>(`/admin/marketplace/auctions/${selectedAuctionId}/slots`, {}, token);
                        setSlotsData(s);
                      });
                    }}
                  >
                    <strong>#{slotNo}{slotNo <= 5 ? ' ★' : ''}</strong>
                    <span style={{ fontSize: 9.5, opacity: 0.9 }}>{st.slice(0, 7)}</span>
                  </button>
                );
              })}
            </div>
            <h3 className="section-title">Slot Reservations ({slotsData.reservations?.length ?? 0})</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Slot #</th>
                  <th>Shop / Ad</th>
                  <th>Bid ₹</th>
                  <th>Reservation Status</th>
                  <th>Payment Status</th>
                  <th>Conflict Note</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(slotsData.reservations ?? []).map((r: Rec) => (
                  <tr key={r.id}>
                    <td>
                      <strong>#{r.slotNumber}</strong>
                      {r.slotNumber <= 5 && (
                        <span className="badge success" style={{ marginLeft: 6 }}>
                          TOP 5 CAROUSEL
                        </span>
                      )}
                    </td>
                    <td>
                      {r.ad?.businessName} — {r.ad?.title}
                    </td>
                    <td>₹{r.bidAmount}</td>
                    <td>
                      <span className="badge">{r.status}</span>
                    </td>
                    <td>
                      <span className="badge">{r.paymentStatus}</span>
                    </td>
                    <td style={{ fontSize: 11.5, color: 'var(--danger)' }}>{r.conflictNote || '—'}</td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      {r.status !== 'CONFIRMED' && r.status !== 'RELEASED' && (
                        <button
                          className="btn primary"
                          onClick={async () => {
                            await apiFetch(`/admin/marketplace/reservations/${r.id}/confirm`, { method: 'POST' }, token);
                            onToast(`Confirmed Slot #${r.slotNumber}`);
                            const s = await apiFetch<Rec>(`/admin/marketplace/auctions/${selectedAuctionId}/slots`, {}, token);
                            setSlotsData(s);
                          }}
                        >
                          Confirm Winner
                        </button>
                      )}
                      {r.status !== 'RELEASED' && (
                        <button
                          className="btn danger"
                          onClick={async () => {
                            await apiFetch(`/admin/marketplace/reservations/${r.id}/release`, { method: 'POST', body: JSON.stringify({ reason: 'Admin release' }) }, token);
                            onToast(`Released Slot #${r.slotNumber}`);
                            const s = await apiFetch<Rec>(`/admin/marketplace/auctions/${selectedAuctionId}/slots`, {}, token);
                            setSlotsData(s);
                          }}
                        >
                          Release
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION E: AD MODERATION & PREVIEW */}
      {subTab === 'ads' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <input placeholder="Filter City (e.g. Sangamner)" value={adFilterCity} onChange={(e) => setAdFilterCity(e.target.value)} style={{ maxWidth: 190 }} />
            <select value={adFilterStatus} onChange={(e) => setAdFilterStatus(e.target.value)} style={{ maxWidth: 210 }}>
              <option value="">All Lifecycle Statuses</option>
              <option value="IN_AUCTION">IN_AUCTION</option>
              <option value="WON_PENDING_PAYMENT">WON_PENDING_PAYMENT</option>
              <option value="PAYMENT_SUBMITTED">PAYMENT_SUBMITTED</option>
              <option value="PAYMENT_VERIFIED">PAYMENT_VERIFIED</option>
              <option value="AD_LIVE">AD_LIVE</option>
              <option value="AD_PAUSED">AD_PAUSED</option>
              <option value="AD_REJECTED">AD_REJECTED</option>
            </select>
            <input placeholder="Search title / business..." value={adSearch} onChange={(e) => setAdSearch(e.target.value)} style={{ maxWidth: 220 }} />
            <button className="btn primary" onClick={() => void loadSection('ads')}>
              Filter
            </button>
          </div>

          <div className="card">
            <h3 className="section-title">Marketplace Advertisements ({ads.length})</h3>
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Ad / Shop</th>
                    <th>City</th>
                    <th>Rank / Bid</th>
                    <th>Status</th>
                    <th>Engagement</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {ads.map((ad) => (
                    <tr key={ad.id}>
                      <td>
                        <strong>{ad.title}</strong>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {ad.businessName} • {ad.businessCategory}
                        </div>
                      </td>
                      <td>
                        {ad.city} ({ad.state})
                      </td>
                      <td>
                        Rank #{ad.currentRank ?? '—'} • ₹{ad.highestBidAmount ?? 0}
                        {ad.currentRank && ad.currentRank <= 5 && (
                          <span className="badge success" style={{ marginLeft: 4 }}>
                            TOP 5
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="badge">{ad.lifecycleStatus}</span>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        👁 {ad.impressionsCount} • 👆 {ad.clicksCount} • 💬 {ad.whatsappClicksCount} • 📞 {ad.callClicksCount}
                      </td>
                      <td style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button
                          className={`btn ${ad.verifiedBadge ? 'primary' : 'ghost'}`}
                          onClick={async () => {
                            await apiFetch(`/admin/marketplace/ads/${ad.id}/verify-badge`, { method: 'POST', body: JSON.stringify({ verified: !ad.verifiedBadge }) }, token);
                            onToast(`Updated Verified Badge for ${ad.businessName}`);
                            await loadSection('ads');
                          }}
                        >
                          <Award size={13} /> {ad.verifiedBadge ? 'Verified' : 'Verify'}
                        </button>
                        <button className="btn ghost" onClick={() => { setPreviewAd(ad); setEditAdForm({ title: ad.title, offerHeadline: ad.offerHeadline, offerDescription: ad.offerDescription }); }}>
                          <Eye size={13} /> Inspect
                        </button>
                        <button
                          className="btn primary"
                          onClick={async () => {
                            try {
                              await apiFetch(`/admin/marketplace/ads/${ad.id}/approve`, { method: 'POST', body: JSON.stringify({}) }, token);
                              onToast('Advertisement approved & published!');
                              await loadSection('ads');
                            } catch (e) {
                              onToast((e as Error).message);
                            }
                          }}
                        >
                          <CheckCircle2 size={13} /> Approve & Publish
                        </button>
                        {ad.lifecycleStatus === 'AD_LIVE' ? (
                          <button
                            className="btn ghost"
                            onClick={async () => {
                              await apiFetch(`/admin/marketplace/ads/${ad.id}/state`, { method: 'POST', body: JSON.stringify({ action: 'PAUSE' }) }, token);
                              await loadSection('ads');
                            }}
                          >
                            Pause
                          </button>
                        ) : (
                          <button
                            className="btn ghost"
                            onClick={async () => {
                              await apiFetch(`/admin/marketplace/ads/${ad.id}/state`, { method: 'POST', body: JSON.stringify({ action: 'RECOVER' }) }, token);
                              await loadSection('ads');
                            }}
                          >
                            Recover
                          </button>
                        )}
                        <button
                          className="btn danger"
                          onClick={async () => {
                            await apiFetch(
                              `/admin/marketplace/ads/${ad.id}/reject`,
                              { method: 'POST', body: JSON.stringify({ rejectionReason: 'Does not meet city policy guidelines' }) },
                              token,
                            );
                            await loadSection('ads');
                          }}
                        >
                          <XCircle size={13} /> Reject
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {previewAd && editAdForm && (
            <div className="modal-backdrop" onClick={() => setPreviewAd(null)}>
              <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
                <h3 className="section-title">Inspect & Edit Ad: {previewAd.businessName}</h3>
                {previewAd.coverImageUrl && (
                  <img src={previewAd.coverImageUrl} alt={previewAd.title} style={{ width: '100%', maxHeight: 200, objectFit: 'cover', borderRadius: 10, marginBottom: 12 }} />
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <input value={editAdForm.title} onChange={(e) => setEditAdForm({ ...editAdForm, title: e.target.value })} placeholder="Ad Title" />
                  <input
                    value={editAdForm.offerHeadline}
                    onChange={(e) => setEditAdForm({ ...editAdForm, offerHeadline: e.target.value })}
                    placeholder="Offer Headline"
                  />
                  <textarea
                    rows={3}
                    value={editAdForm.offerDescription}
                    onChange={(e) => setEditAdForm({ ...editAdForm, offerDescription: e.target.value })}
                  />
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                    City: {previewAd.city}, {previewAd.state} ({previewAd.pinCode}) • WhatsApp: {previewAd.whatsappNumber} • Call: {previewAd.mobile}
                  </div>
                </div>
                <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
                  <button className="btn ghost" onClick={() => setPreviewAd(null)}>
                    Close
                  </button>
                  <button
                    className="btn primary"
                    onClick={async () => {
                      await apiFetch(`/admin/marketplace/ads/${previewAd.id}`, { method: 'PATCH', body: JSON.stringify(editAdForm) }, token);
                      onToast('Ad copy updated.');
                      setPreviewAd(null);
                      await loadSection('ads');
                    }}
                  >
                    <Edit3 size={13} /> Save Edits
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION F: PAYMENT GATEWAY CONFIG, TRANSACTIONS & REFUNDS */}
      {subTab === 'payments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3 className="section-title">Payment Mode, UPI QR, Razorpay & Geo Level Policy</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12 }}>Gateway Mode</label>
                <select value={gwForm.mode ?? 'BOTH'} onChange={(e) => setGwForm({ ...gwForm, mode: e.target.value })}>
                  <option value="BOTH">BOTH (Razorpay + UPI)</option>
                  <option value="RAZORPAY_ONLY">RAZORPAY_ONLY</option>
                  <option value="UPI_ONLY">UPI_ONLY</option>
                  <option value="DISABLED">DISABLED</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 12 }}>Merchant UPI ID</label>
                <input value={gwForm.upiId ?? ''} onChange={(e) => setGwForm({ ...gwForm, upiId: e.target.value })} placeholder="merchant@icici" />
              </div>
              <div>
                <label style={{ fontSize: 12 }}>UPI Payee Name</label>
                <input value={gwForm.upiPayeeName ?? ''} onChange={(e) => setGwForm({ ...gwForm, upiPayeeName: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12 }}>UPI QR Image URL</label>
                <input value={gwForm.upiQrUrl ?? ''} onChange={(e) => setGwForm({ ...gwForm, upiQrUrl: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12 }}>Razorpay Public Key ID</label>
                <input value={gwForm.razorpayKeyId ?? ''} onChange={(e) => setGwForm({ ...gwForm, razorpayKeyId: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12 }}>Payment Window (hours)</label>
                <input
                  type="number"
                  value={gwForm.paymentDeadlineHours ?? 48}
                  onChange={(e) => setGwForm({ ...gwForm, paymentDeadlineHours: Number(e.target.value) })}
                />
              </div>
            </div>
            <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <input type="checkbox" checked={Boolean(gwForm.requireUpiScreenshot)} onChange={(e) => setGwForm({ ...gwForm, requireUpiScreenshot: e.target.checked })} />
                Require UPI Screenshot Proof
              </label>
              {['STATE', 'DISTRICT', 'CITY', 'VILLAGE'].map((lvl) => {
                const cur: string[] = Array.isArray(gwForm.allowedGeoLevelsJson) ? gwForm.allowedGeoLevelsJson : ['STATE', 'DISTRICT', 'CITY'];
                const checked = cur.includes(lvl);
                return (
                  <label key={lvl} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const next = e.target.checked ? [...new Set([...cur, lvl])] : cur.filter((x) => x !== lvl);
                        setGwForm({ ...gwForm, allowedGeoLevelsJson: next });
                      }}
                    />
                    Allow {lvl} Auctions
                  </label>
                );
              })}
              <button
                className="btn primary"
                style={{ marginLeft: 'auto' }}
                onClick={async () => {
                  try {
                    await apiFetch(
                      '/admin/marketplace/payments/gateway',
                      {
                        method: 'PATCH',
                        body: JSON.stringify({
                          mode: gwForm.mode,
                          upiId: gwForm.upiId,
                          upiPayeeName: gwForm.upiPayeeName,
                          upiQrUrl: gwForm.upiQrUrl,
                          razorpayKeyId: gwForm.razorpayKeyId,
                          requireUpiScreenshot: gwForm.requireUpiScreenshot,
                          paymentDeadlineHours: gwForm.paymentDeadlineHours,
                          allowedGeoLevels: gwForm.allowedGeoLevelsJson,
                          termsAndConditions: gwForm.termsAndConditions,
                          refundPolicy: gwForm.refundPolicy,
                        }),
                      },
                      token,
                    );
                    onToast('Gateway & policy updated.');
                  } catch (e) {
                    onToast((e as Error).message);
                  }
                }}
              >
                Save Payment Config
              </button>
            </div>
          </div>

          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 className="section-title" style={{ margin: 0 }}>
                Transactions ({paymentsData.transactions?.length ?? 0})
              </h3>
              <button className="btn ghost" onClick={() => void downloadCsv()}>
                <Download size={14} /> Export CSV
              </button>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Business / Ad</th>
                  <th>Method</th>
                  <th>Amount</th>
                  <th>Ref / UTR / Screenshot</th>
                  <th>Status</th>
                  <th>Verify</th>
                </tr>
              </thead>
              <tbody>
                {(paymentsData.transactions ?? []).map((tx: Rec) => (
                  <tr key={tx.id}>
                    <td>
                      <strong>{tx.ad?.businessName}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                        {tx.ad?.title} ({tx.ad?.city})
                      </div>
                    </td>
                    <td>{tx.method}</td>
                    <td>₹{tx.amount}</td>
                    <td style={{ fontSize: 12 }}>
                      {tx.razorpayPaymentId || tx.upiReferenceId || '—'}
                      {tx.upiScreenshotUrl && (
                        <div>
                          <a href={tx.upiScreenshotUrl} target="_blank" rel="noreferrer">
                            View Screenshot
                          </a>
                        </div>
                      )}
                      {tx.isDuplicateConflict && <span className="badge danger">SLOT CONFLICT</span>}
                    </td>
                    <td>
                      <span className="badge">{tx.status}</span>
                    </td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      {tx.status !== 'SUCCESS' && tx.status !== 'REFUNDED' && (
                        <>
                          <button
                            className="btn primary"
                            onClick={async () => {
                              await apiFetch(
                                `/admin/marketplace/payments/${tx.id}/verify`,
                                { method: 'POST', body: JSON.stringify({ status: 'SUCCESS', note: 'Verified by Admin' }) },
                                token,
                              );
                              onToast('Payment verified & winner slot updated.');
                              await loadSection('payments');
                            }}
                          >
                            Verify Paid
                          </button>
                          <button
                            className="btn danger"
                            onClick={async () => {
                              await apiFetch(
                                `/admin/marketplace/payments/${tx.id}/verify`,
                                { method: 'POST', body: JSON.stringify({ status: 'FAILED', note: 'UTR mismatch' }) },
                                token,
                              );
                              await loadSection('payments');
                            }}
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h3 className="section-title">Refund Requests & Approvals ({paymentsData.refunds?.length ?? 0})</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Business / Reason</th>
                  <th>Amount</th>
                  <th>Status / Reference</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {(paymentsData.refunds ?? []).map((rf: Rec) => (
                  <tr key={rf.id}>
                    <td>
                      <strong>{rf.ad?.businessName}</strong>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{rf.reason}</div>
                    </td>
                    <td>₹{rf.amount}</td>
                    <td>
                      <span className="badge">{rf.status}</span>
                      {rf.refundReference && <div style={{ fontSize: 11.5 }}>{rf.refundReference}</div>}
                    </td>
                    <td style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {['PENDING_ADMIN_APPROVAL', 'REQUESTED', 'FAILED'].includes(rf.status) && (
                        <>
                          <input
                            placeholder="Ref / Note"
                            value={refundNotes[rf.id] ?? ''}
                            onChange={(e) => setRefundNotes({ ...refundNotes, [rf.id]: e.target.value })}
                            style={{ maxWidth: 140 }}
                          />
                          <button
                            className="btn primary"
                            onClick={() =>
                              onConfirm('Approve & Issue Refund?', `Refund ₹${rf.amount} cleanly to ${rf.ad?.businessName}?`, async () => {
                                await apiFetch(
                                  `/admin/marketplace/refunds/${rf.id}/process`,
                                  { method: 'POST', body: JSON.stringify({ decision: 'APPROVED', note: refundNotes[rf.id] || 'Approved' }) },
                                  token,
                                );
                                onToast('Refund processed.');
                                await loadSection('payments');
                              })
                            }
                          >
                            Approve & Refund
                          </button>
                          <button
                            className="btn danger"
                            onClick={async () => {
                              await apiFetch(
                                `/admin/marketplace/refunds/${rf.id}/process`,
                                { method: 'POST', body: JSON.stringify({ decision: 'REJECTED', note: refundNotes[rf.id] || 'Rejected' }) },
                                token,
                              );
                              await loadSection('payments');
                            }}
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION G: 17 AUTOMATED NOTIFICATION TRIGGERS & MANUAL TARGETING */}
      {subTab === 'notifications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3 className="section-title">Send Targeted Auction FCM Notification</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
              <input placeholder="Notification Title" value={manualNotif.title} onChange={(e) => setManualNotif({ ...manualNotif, title: e.target.value })} />
              <input placeholder="Message Body" value={manualNotif.body} onChange={(e) => setManualNotif({ ...manualNotif, body: e.target.value })} />
              <input placeholder="Optional User ID" value={manualNotif.userId} onChange={(e) => setManualNotif({ ...manualNotif, userId: e.target.value })} />
              <input placeholder="Optional Auction ID" value={manualNotif.auctionId} onChange={(e) => setManualNotif({ ...manualNotif, auctionId: e.target.value })} />
            </div>
            <button
              className="btn primary"
              style={{ marginTop: 10 }}
              onClick={async () => {
                try {
                  const res = await apiFetch<Rec>('/admin/marketplace/notifications/send', { method: 'POST', body: JSON.stringify(manualNotif) }, token);
                  onToast(`Dispatched to ${res.sentToUsers} user(s)`);
                } catch (e) {
                  onToast((e as Error).message);
                }
              }}
            >
              <Bell size={14} /> Dispatch Notification
            </button>
          </div>

          <div className="card">
            <h3 className="section-title">Marketplace Notification Templates & Cooldowns ({notifData.rules.length})</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Event Key</th>
                  <th>EN / HI / MR Copy</th>
                  <th>Cooldown (sec)</th>
                  <th>Toggle</th>
                </tr>
              </thead>
              <tbody>
                {notifData.rules.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.eventKey}</strong>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div>🇬🇧 {r.titleEn}: {r.bodyEn}</div>
                      <div style={{ color: 'var(--muted)' }}>🇮🇳 HI: {r.titleHi}</div>
                      <div style={{ color: 'var(--muted)' }}>🟠 MR: {r.titleMr}</div>
                    </td>
                    <td>{r.cooldownSec}s</td>
                    <td>
                      <button
                        className={`btn ${r.enabled ? 'primary' : 'ghost'}`}
                        onClick={async () => {
                          await apiFetch(
                            `/admin/marketplace/notifications/rules/${r.eventKey}`,
                            { method: 'PATCH', body: JSON.stringify({ enabled: !r.enabled }) },
                            token,
                          );
                          await loadSection('notifications');
                        }}
                      >
                        {r.enabled ? 'ENABLED' : 'MUTED'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION H: CATEGORIES, REPORTS, FRAUD ALERTS & CITY PERFORMANCE */}
      {subTab === 'more' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3 className="section-title">Business & Offer Categories ({moreData.categories?.length ?? 0})</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <select value={newCat.kind} onChange={(e) => setNewCat({ ...newCat, kind: e.target.value })} style={{ maxWidth: 140 }}>
                <option value="BUSINESS">BUSINESS</option>
                <option value="OFFER">OFFER</option>
              </select>
              <input placeholder="English Name" value={newCat.nameEn} onChange={(e) => setNewCat({ ...newCat, nameEn: e.target.value })} style={{ maxWidth: 180 }} />
              <input placeholder="Hindi Name" value={newCat.nameHi} onChange={(e) => setNewCat({ ...newCat, nameHi: e.target.value })} style={{ maxWidth: 180 }} />
              <input placeholder="Marathi Name" value={newCat.nameMr} onChange={(e) => setNewCat({ ...newCat, nameMr: e.target.value })} style={{ maxWidth: 180 }} />
              <button
                className="btn primary"
                onClick={async () => {
                  await apiFetch('/admin/marketplace/categories', { method: 'POST', body: JSON.stringify(newCat) }, token);
                  onToast('Category saved.');
                  setNewCat({ ...newCat, nameEn: '', nameHi: '', nameMr: '' });
                  await loadSection('more');
                }}
              >
                <Tag size={14} /> Add Category
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {(moreData.categories ?? []).map((c: Rec) => (
                <span key={c.id} className="badge" style={{ padding: '6px 10px' }}>
                  {c.kind}: {c.nameEn} / {c.nameHi} / {c.nameMr}
                </span>
              ))}
            </div>
          </div>

          <div className="card">
            <h3 className="section-title">City Performance Leaderboard</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>City</th>
                  <th>Ads</th>
                  <th>Impressions</th>
                  <th>Clicks</th>
                  <th>WhatsApp</th>
                  <th>Calls</th>
                </tr>
              </thead>
              <tbody>
                {(moreData.cityPerformance ?? []).map((cp: Rec) => (
                  <tr key={cp.normalizedGeoKey}>
                    <td>
                      <strong>{cp.city}</strong> <small style={{ color: 'var(--muted)' }}>({cp.normalizedGeoKey})</small>
                    </td>
                    <td>{cp.adsCount}</td>
                    <td>{cp.impressions}</td>
                    <td>{cp.clicks}</td>
                    <td>{cp.whatsappClicks}</td>
                    <td>{cp.callClicks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h3 className="section-title">Suspicious Bidding Alerts ({moreData.suspiciousBids?.length ?? 0}) & Moderation Reports ({moreData.reports?.length ?? 0})</h3>
            {(moreData.suspiciousBids ?? []).map((b: Rec) => (
              <div key={b.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 12.5 }}>
                <Sparkles size={13} /> <strong>{b.ad?.businessName}</strong> ({b.ad?.city}) bid ₹{b.amount} — <span style={{ color: 'var(--danger)' }}>{b.suspiciousReason}</span>
              </div>
            ))}
            {(moreData.reports ?? []).map((r: Rec) => (
              <div key={r.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>{r.ad?.title}</strong> ({r.ad?.businessName}): {r.reason} — <span className="badge">{r.status}</span>
                </div>
                {r.status === 'OPEN' && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn primary"
                      onClick={async () => {
                        await apiFetch(`/admin/marketplace/reports/${r.id}/review`, { method: 'POST', body: JSON.stringify({ status: 'ACTION_TAKEN' }) }, token);
                        await loadSection('more');
                      }}
                    >
                      Take Action
                    </button>
                    <button
                      className="btn ghost"
                      onClick={async () => {
                        await apiFetch(`/admin/marketplace/reports/${r.id}/review`, { method: 'POST', body: JSON.stringify({ status: 'DISMISSED' }) }, token);
                        await loadSection('more');
                      }}
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="card">
            <h3 className="section-title">Marketplace Audit Logs ({moreData.auditLogs?.length ?? 0})</h3>
            {(moreData.auditLogs ?? []).length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>No marketplace audit logs recorded yet.</div>
            ) : (
              <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                {(moreData.auditLogs ?? []).slice(0, 30).map((log: Rec) => (
                  <div key={log.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                    <strong>{log.action}</strong> • {log.entityType} <code>{log.entityId}</code> —{' '}
                    <span style={{ color: 'var(--muted)' }}>{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
