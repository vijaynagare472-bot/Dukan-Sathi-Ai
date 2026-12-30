import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  DatabaseBackup,
  FileCode2,
  FileText,
  Flag,
  Image,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Moon,
  Navigation,
  Palette,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Tag,
  Users,
} from 'lucide-react';
import { AdminSession, apiFetch, downloadCsv, loadSession, saveSession } from './api';
import {
  NavigationAndFeaturesTab,
  PageBuilderTab,
  Rec,
  ThemeStudioTab,
  UiControlCenterTab,
} from './components/StudioTabs';
import {
  MonetizationTab,
  NotificationsAndCmsTab,
  OpsAndSecurityTab,
  RbacTab,
  UsersAndShopsTab,
} from './components/OperationsTabs';
import { DynamicIconsTab } from './components/DynamicIconsTab';
import { BannerAndSliderTab } from './components/BannerAndSliderManager';
import {
  AdsAndCampaignsTab,
  MediaAnalyticsPanel,
  MediaLibraryEnhancedTab,
} from './components/MarketingMediaAnalyticsTabs';

type Tab =
  | 'overview'
  | 'analytics'
  | 'ui-builder'
  | 'pages'
  | 'ads'
  | 'banners'
  | 'icons'
  | 'themes'
  | 'navigation'
  | 'features'
  | 'users-shops'
  | 'rbac'
  | 'monetization'
  | 'notifications'
  | 'cms'
  | 'media'
  | 'releases'
  | 'whatsapp'
  | 'support'
  | 'security'
  | 'backups';

interface NavDef {
  id: Tab;
  label: string;
  group: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavDef[] = [
  { id: 'overview', label: 'Dashboard Overview', group: 'Insights', icon: <LayoutDashboard size={16} /> },
  { id: 'analytics', label: 'Deep Analytics & Exports', group: 'Insights', icon: <BarChart3 size={16} /> },

  { id: 'ui-builder', label: 'Screen & UI Control', group: 'App Studio', icon: <SlidersHorizontal size={16} /> },
  { id: 'pages', label: 'Dynamic Page Builder', group: 'App Studio', icon: <FileCode2 size={16} /> },
  { id: 'themes', label: 'Theme & Brand Studio', group: 'App Studio', icon: <Palette size={16} /> },
  { id: 'navigation', label: 'Navigation Manager', group: 'App Studio', icon: <Navigation size={16} /> },
  { id: 'features', label: 'Feature Control Center', group: 'App Studio', icon: <Flag size={16} /> },

  { id: 'ads', label: 'Ads, Placements & Campaigns', group: 'Growth & CMS', icon: <Megaphone size={16} /> },
  { id: 'banners', label: 'Banners & Home Slider', group: 'Growth & CMS', icon: <Image size={16} /> },
  { id: 'icons', label: 'Dynamic GIF Icons', group: 'Growth & CMS', icon: <Sparkles size={16} /> },
  { id: 'notifications', label: 'Notifications', group: 'Growth & CMS', icon: <Bell size={16} /> },
  { id: 'cms', label: 'Multi-Language CMS', group: 'Growth & CMS', icon: <FileText size={16} /> },
  { id: 'media', label: 'Media Library (S3)', group: 'Growth & CMS', icon: <Image size={16} /> },

  { id: 'users-shops', label: 'Users, Shops & Staff', group: 'Operations', icon: <Users size={16} /> },
  { id: 'rbac', label: 'Roles & Permissions', group: 'Operations', icon: <Shield size={16} /> },
  { id: 'monetization', label: 'Plans, Subs & Coupons', group: 'Operations', icon: <Tag size={16} /> },

  { id: 'releases', label: 'App Releases', group: 'System & Security', icon: <Smartphone size={16} /> },
  { id: 'whatsapp', label: 'WhatsApp Cloud', group: 'System & Security', icon: <MessageSquare size={16} /> },
  { id: 'support', label: 'Support Tickets', group: 'System & Security', icon: <LifeBuoy size={16} /> },
  { id: 'security', label: 'Security & Audit Logs', group: 'System & Security', icon: <Lock size={16} /> },
  { id: 'backups', label: 'Backups & Sync Health', group: 'System & Security', icon: <DatabaseBackup size={16} /> },
];

export function App() {
  const [session, setSession] = useState<AdminSession | null>(() => loadSession());
  const [tab, setTab] = useState<Tab>('overview');
  const [lightTheme, setLightTheme] = useState(false);

  // Login form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // App state from backend
  const [loading, setLoading] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [analyticsDays, setAnalyticsDays] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    action: () => Promise<void>;
  } | null>(null);

  const [overview, setOverview] = useState<Rec>({});
  const [analytics, setAnalytics] = useState<Rec>({});
  const [health, setHealth] = useState<Rec>({});
  const [revisions, setRevisions] = useState<Rec[]>([]);
  const [remoteConfig, setRemoteConfig] = useState<Rec>({});
  const [pages, setPages] = useState<Rec[]>([]);
  const [ads, setAds] = useState<Rec[]>([]);
  const [placements, setPlacements] = useState<Rec[]>([]);
  const [campaigns, setCampaigns] = useState<Rec[]>([]);
  const [masterAdEnabled, setMasterAdEnabled] = useState(true);
  const [sliderConfig, setSliderConfig] = useState<Rec>({});
  const [dynamicIcons, setDynamicIcons] = useState<Rec[]>([]);
  const [globalAnimatedIconsEnabled, setGlobalAnimatedIconsEnabled] = useState(true);
  const [banners, setBanners] = useState<Rec[]>([]);
  const [themes, setThemes] = useState<Rec[]>([]);
  const [features, setFeatures] = useState<Rec[]>([]);
  const [users, setUsers] = useState<Rec[]>([]);
  const [businesses, setBusinesses] = useState<Rec[]>([]);
  const [staff, setStaff] = useState<Rec[]>([]);
  const [subscriptions, setSubscriptions] = useState<Rec[]>([]);
  const [plans, setPlans] = useState<Rec[]>([]);
  const [coupons, setCoupons] = useState<Rec[]>([]);
  const [referrals, setReferrals] = useState<Rec[]>([]);
  const [notifications, setNotifications] = useState<Rec[]>([]);
  const [cmsArticles, setCmsArticles] = useState<Rec[]>([]);
  const [mediaAssets, setMediaAssets] = useState<Rec[]>([]);
  const [whatsapp, setWhatsapp] = useState<Rec>({});
  const [tickets, setTickets] = useState<Rec[]>([]);
  const [appVersions, setAppVersions] = useState<Rec[]>([]);
  const [rbac, setRbac] = useState<{ roles: Rec[]; assignments: Rec[]; availablePermissions: string[] }>({
    roles: [],
    assignments: [],
    availablePermissions: [],
  });
  const [securitySummary, setSecuritySummary] = useState<Rec>({});
  const [backupStatus, setBackupStatus] = useState<Rec>({});
  const [auditLogs, setAuditLogs] = useState<Rec[]>([]);

  useEffect(() => {
    document.body.classList.toggle('theme-light', lightTheme);
  }, [lightTheme]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onUpdated = (e: Event) => {
      const next = (e as CustomEvent<AdminSession>).detail;
      if (next?.accessToken) setSession(next);
    };
    const onExpired = () => {
      saveSession(null);
      setSession(null);
      setAuthError('Session expired. Please sign in again.');
    };
    window.addEventListener('ds-session-updated', onUpdated);
    window.addEventListener('ds-session-expired', onExpired);
    return () => {
      window.removeEventListener('ds-session-updated', onUpdated);
      window.removeEventListener('ds-session-expired', onExpired);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const showToast = useCallback((msg: string) => setToast(msg), []);
  const askConfirm = useCallback(
    (title: string, message: string, action: () => Promise<void>) => {
      setConfirmState({ title, message, action });
    },
    [],
  );

  const signOut = () => {
    saveSession(null);
    setSession(null);
  };

  const loadAll = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const tok = session.accessToken;
      const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
      const [
        ov,
        an,
        hl,
        rc,
        pg,
        ad,
        pl,
        bn,
        th,
        ft,
        us,
        bz,
        st,
        sb,
        pn,
        cp,
        rf,
        nt,
        cm,
        md,
        wa,
        tk,
        av,
        rb,
        sec,
        bk,
        al,
        cpList,
        masSw,
        slCfg,
        dynIc,
      ] = await Promise.all([
        apiFetch<Rec>('/admin/overview', {}, tok),
        safe(apiFetch<Rec>(`/admin/analytics?days=${analyticsDays}`, {}, tok), {}),
        safe(apiFetch<Rec>('/admin/system-health', {}, tok), {}),
        safe(apiFetch<{ revisions: Rec[]; currentPublished?: Rec; defaultConfig?: Rec }>('/admin/remote-config', {}, tok), { revisions: [] }),
        safe(apiFetch<Rec[]>('/admin/pages', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/ads', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/ad-placements', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/banners', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/themes', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/features', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/users', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/businesses', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/staff', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/subscriptions', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/plans', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/coupons', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/referrals', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/notifications', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/cms', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/media', {}, tok), []),
        safe(apiFetch<Rec>('/admin/whatsapp', {}, tok), {}),
        safe(apiFetch<Rec[]>('/admin/support/tickets', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/app-versions', {}, tok), []),
        safe(apiFetch<{ roles: Rec[]; assignments: Rec[]; availablePermissions: string[] }>('/admin/rbac', {}, tok), {
          roles: [],
          assignments: [],
          availablePermissions: [],
        }),
        safe(apiFetch<Rec>('/admin/security/summary', {}, tok), {}),
        safe(apiFetch<Rec>('/admin/backups/status', {}, tok), {}),
        safe(apiFetch<Rec[]>('/admin/audit-logs', {}, tok), []),
        safe(apiFetch<Rec[]>('/admin/campaigns', {}, tok), []),
        safe(apiFetch<{ enabled?: boolean }>('/admin/ads/master-switch', {}, tok), { enabled: true }),
        safe(apiFetch<Rec>('/admin/banners/slider-config', {}, tok), {}),
        safe(apiFetch<{ icons: Rec[]; globalAnimatedIconsEnabled?: boolean }>('/admin/icons', {}, tok), {
          icons: [],
          globalAnimatedIconsEnabled: true,
        }),
      ]);

      setOverview(ov);
      setAnalytics(an);
      setHealth(hl);
      setRevisions(rc.revisions ?? []);
      setRemoteConfig((rc.currentPublished?.configJson ?? rc.revisions?.[0]?.configJson ?? rc.defaultConfig ?? {}) as Rec);
      setPages(pg);
      setAds(ad);
      setCampaigns(cpList);
      setMasterAdEnabled(masSw.enabled !== false);
      setSliderConfig(slCfg);
      setDynamicIcons(dynIc.icons ?? []);
      setGlobalAnimatedIconsEnabled(dynIc.globalAnimatedIconsEnabled !== false);
      setPlacements(pl);
      setBanners(bn);
      setThemes(th);
      setFeatures(ft);
      setUsers(us);
      setBusinesses(bz);
      setStaff(st);
      setSubscriptions(sb);
      setPlans(pn);
      setCoupons(cp);
      setReferrals(rf);
      setNotifications(nt);
      setCmsArticles(cm);
      setMediaAssets(md);
      setWhatsapp(wa);
      setTickets(tk);
      setAppVersions(av);
      setRbac(rb);
      setSecuritySummary(sec);
      setBackupStatus(bk);
      setAuditLogs(al);
      setReloadSeq((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [session, analyticsDays]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setLoggingIn(true);
    try {
      const res = await apiFetch<AdminSession>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      saveSession(res);
      setSession(res);
      setPassword('');
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setLoggingIn(false);
    }
  };

  const groups = useMemo(() => {
    const map = new Map<string, NavDef[]>();
    for (const item of NAV_ITEMS) {
      const arr = map.get(item.group) ?? [];
      arr.push(item);
      map.set(item.group, arr);
    }
    return Array.from(map.entries());
  }, []);

  if (!session) {
    return (
      <div className="login-wrap">
        <form className="login-card" onSubmit={handleLogin}>
          <div className="brand" style={{ padding: 0, marginBottom: 14 }}>
            <span className="brand-dot" />
            <span>Dukan Sathi Control Center</span>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 0 }}>
            Super Admin authentication (JWT + Backend RBAC). Unauthorized accounts are rejected on every server route.
          </p>
          {authError && (
            <div className="panel" style={{ borderColor: 'var(--danger)', color: '#fca5a5', padding: 10 }}>
              {authError}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="field">
              <span>Admin Email or Phone</span>
              <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} required autoComplete="username" />
            </label>
            <label className="field">
              <span>Password</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </label>
            <button className="btn" type="submit" disabled={loggingIn} style={{ justifyContent: 'center', padding: 11 }}>
              {loggingIn ? 'Authenticating...' : 'Sign In to Control Center'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const studioProps = {
    token: session.accessToken,
    revisions,
    remoteConfig,
    setRemoteConfig,
    themes,
    pages,
    ads,
    placements,
    banners,
    features,
    onReload: loadAll,
    onToast: showToast,
    onConfirm: askConfirm,
  };

  const opsProps = {
    token: session.accessToken,
    currentUserId: session.user.id,
    reloadSeq,
    systemHealth: health,
    users,
    businesses,
    staff,
    subscriptions,
    plans,
    coupons,
    referrals,
    notifications,
    cmsArticles,
    mediaAssets,
    whatsapp,
    tickets,
    appVersions,
    rbac,
    securitySummary,
    backupStatus,
    auditLogs,
    onReload: loadAll,
    onToast: showToast,
    onConfirm: askConfirm,
  };

  const usersMetric = (analytics.users ?? {}) as Rec;
  const shopsMetric = (analytics.shops ?? {}) as Rec;
  const salesMetric = (analytics.sales ?? {}) as Rec;
  const adsMetric = (analytics.ads ?? {}) as Rec;
  const bannersMetric = (analytics.banners ?? {}) as Rec;
  const syncMetric = (analytics.sync ?? {}) as Rec;
  const subBreakdown = Array.isArray(analytics.subscriptions) ? (analytics.subscriptions as Rec[]) : [];
  const dailySeries = Array.isArray(analytics.dailySeries) ? (analytics.dailySeries as Rec[]) : [];
  const paymentMethods = Array.isArray(analytics.paymentMethods) ? (analytics.paymentMethods as Rec[]) : [];
  const versionDist = Array.isArray(analytics.versionDiagnosticsDistribution) ? (analytics.versionDiagnosticsDistribution as Rec[]) : [];

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-dot" />
          <div>
            <div>Dukan Sathi</div>
            <div style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 600 }}>SUPER ADMIN SUITE</div>
          </div>
        </div>

        {groups.map(([groupName, items]) => (
          <React.Fragment key={groupName}>
            <div className="nav-group">{groupName}</div>
            {items.map((item) => (
              <button
                key={item.id}
                className={`nav-btn ${tab === item.id ? 'active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </React.Fragment>
        ))}

        <div style={{ marginTop: 'auto', paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <button className="nav-btn" onClick={signOut}>
            <LogOut size={16} /> Sign Out
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <h1 style={{ margin: 0, fontSize: 21 }}>
              {NAV_ITEMS.find((n) => n.id === tab)?.label ?? 'Dashboard'}
            </h1>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {session.user.email ?? session.user.displayName} • {remoteConfig.globalKillSwitch ? 'KILL SWITCH ACTIVE' : 'Live Production Control'}
            </div>
          </div>

          <div className="row">
            <button className="search-box" onClick={() => setSearchOpen(true)} style={{ cursor: 'pointer', color: 'var(--muted)' }}>
              <Search size={14} />
              <span style={{ fontSize: 12.5 }}>Jump to module... (Ctrl+K)</span>
            </button>
            <button className="btn ghost" onClick={() => setLightTheme((v) => !v)} title="Toggle Light/Dark theme">
              {lightTheme ? <Moon size={15} /> : <Sun size={15} />}
            </button>
            <button className="btn ghost" onClick={() => setTab('notifications')} title="Notifications">
              <Bell size={15} /> {notifications.length}
            </button>
            <button className="btn ghost" onClick={() => void loadAll()} disabled={loading}>
              <RefreshCw size={14} /> {loading ? 'Syncing...' : 'Refresh'}
            </button>
          </div>
        </div>

        {error && (
          <div className="panel" style={{ borderColor: 'var(--danger)', color: '#fca5a5' }}>
            {error}
          </div>
        )}

        {tab === 'overview' && (
          <div>
            <div className="grid">
              <div className="card">
                <div className="stat-label">Registered Users (Active)</div>
                <div className="stat-value">{String(usersMetric.total ?? overview.totalUsers ?? users.length)}</div>
                <div className="stat-sub">Active: {String(usersMetric.active ?? 0)} • New {analyticsDays}d: {String(usersMetric.newRegistrations ?? 0)}</div>
              </div>
              <div className="card">
                <div className="stat-label">Registered Shops (Active)</div>
                <div className="stat-value">{String(shopsMetric.total ?? overview.totalBusinesses ?? businesses.length)}</div>
                <div className="stat-sub">Active: {String(shopsMetric.active ?? overview.activeBusinesses ?? 0)} • Staff: {String(shopsMetric.staffCount ?? staff.length)}</div>
              </div>
              <div className="card">
                <div className="stat-label">Collected GMV (Total Sales)</div>
                <div className="stat-value">₹{Number(overview.totalGmvSales ?? salesMetric.periodTotal ?? 0).toLocaleString()}</div>
                <div className="stat-sub">{analyticsDays}d Sales: ₹{Number(salesMetric.periodTotal ?? 0).toLocaleString()} ({String(salesMetric.periodCount ?? overview.totalBillsCount ?? 0)} bills)</div>
              </div>
              <div className="card">
                <div className="stat-label">Subscription Revenue</div>
                <div className="stat-value">₹{Number(overview.revenueCollected ?? 0).toLocaleString()}</div>
                <div className="stat-sub">Active Paid: {String(overview.activeSubscriptions ?? 0)}</div>
              </div>
              <div className="card">
                <div className="stat-label">Ads Impressions / Clicks</div>
                <div className="stat-value">{String(adsMetric.impressions ?? 0)} / {String(adsMetric.clicks ?? 0)}</div>
                <div className="stat-sub">CTR: {String(adsMetric.ctrPercent ?? 0)}% • Banners: {String(bannersMetric.impressions ?? 0)} imp / {String(bannersMetric.clicks ?? 0)} clicks</div>
              </div>
              <div className="card">
                <div className="stat-label">Backend Health & Sync</div>
                <div className="stat-value" style={{ fontSize: 19, color: health.status === 'HEALTHY' || health.status === 'ok' ? 'var(--ok)' : 'var(--amber)' }}>
                  {String(health.status ?? 'ONLINE').toUpperCase()}
                </div>
                <div className="stat-sub">Open Tickets: {String(analytics.ticketsOpen ?? overview.openTickets ?? 0)} • Sync Fails: {String(syncMetric.failedOps ?? 0)}</div>
              </div>
            </div>

            <div className="grid">
              <div className="panel">
                <h3 className="section-title"><Building2 size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />Subscription Tier Distribution</h3>
                <table>
                  <thead><tr><th>Plan</th><th>Status</th><th>Shops</th></tr></thead>
                  <tbody>
                    {subBreakdown.length === 0 ? (
                      <tr><td colSpan={3} style={{ color: 'var(--muted)' }}>No subscription breakdown recorded yet.</td></tr>
                    ) : (
                      subBreakdown.map((b, idx) => (
                        <tr key={idx}>
                          <td><strong>{String(b.plan)}</strong></td>
                          <td><span className="badge info">{String(b.status)}</span></td>
                          <td>{String(((b._count as Rec | undefined)?._all) ?? 0)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="panel">
                <h3 className="section-title"><Activity size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />Recent Ad Campaigns Performance</h3>
                <table>
                  <thead><tr><th>Campaign</th><th>Status</th><th>Impressions</th><th>Clicks</th></tr></thead>
                  <tbody>
                    {ads.length === 0 ? (
                      <tr><td colSpan={4} style={{ color: 'var(--muted)' }}>Create campaigns in Ads & Placements to track CTR.</td></tr>
                    ) : (
                      ads.slice(0, 6).map((a) => (
                        <tr key={String(a.id)}>
                          <td>{String(a.title)}</td>
                          <td><span className="badge">{String(a.status)}</span></td>
                          <td>{String(a.impressions ?? 0)}</td>
                          <td>{String(a.clicks ?? 0)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'analytics' && (() => {
          const maxSale = Math.max(1, ...dailySeries.map((d) => Number(d.salesTotal ?? 0)));
          const maxSignups = Math.max(1, ...dailySeries.map((d) => Number(d.newUsers ?? 0) + Number(d.newShops ?? 0)));
          const totalPay = Math.max(1, paymentMethods.reduce((s, p) => s + Number(p.amount ?? 0), 0));
          return (
            <div>
              <div className="panel">
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
                  <div>
                    <h3 className="section-title" style={{ marginBottom: 2 }}>Deep Analytics & Export Suite</h3>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>Live PostgreSQL time-series sales GMV, onboarding velocity & payment mix</div>
                  </div>
                  <div className="row">
                    {[7, 14, 30].map((d) => (
                      <button key={d} className={`btn sm ${analyticsDays === d ? '' : 'ghost'}`} onClick={() => setAnalyticsDays(d)}>
                        {d} Days
                      </button>
                    ))}
                  </div>
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn ghost sm" onClick={() => void downloadCsv('sales', session.accessToken)}>Export Sales & GST CSV</button>
                  <button className="btn ghost sm" onClick={() => void downloadCsv('users', session.accessToken)}>Export Users CSV</button>
                  <button className="btn ghost sm" onClick={() => void downloadCsv('businesses', session.accessToken)}>Export Shops CSV</button>
                  <button className="btn ghost sm" onClick={() => void downloadCsv('ads', session.accessToken)}>Export Ads A/B CSV</button>
                  <button className="btn ghost sm" onClick={() => void downloadCsv('banners', session.accessToken)}>Export Banners CSV</button>
                  <button className="btn ghost sm" onClick={() => void downloadCsv('audit-logs', session.accessToken)}>Export Audit Logs CSV</button>
                </div>
              </div>

              <div className="grid">
                <div className="panel">
                  <h3 className="section-title">Daily Sales GMV ({analyticsDays}d)</h3>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
                    Total: ₹{Number(salesMetric.periodTotal ?? 0).toLocaleString()} across {String(salesMetric.periodCount ?? 0)} bills
                  </div>
                  {dailySeries.length === 0 ? (
                    <div style={{ color: 'var(--muted)', fontSize: 13 }}>No sales recorded in window.</div>
                  ) : (
                    <svg viewBox="0 0 560 150" style={{ width: '100%', height: 150, display: 'block' }}>
                      {dailySeries.map((pt, idx) => {
                        const val = Number(pt.salesTotal ?? 0);
                        const w = Math.max(4, 540 / dailySeries.length - 3);
                        const x = 10 + idx * (540 / dailySeries.length);
                        const h = Math.max(2, (val / maxSale) * 110);
                        return (
                          <g key={String(pt.date)}>
                            <title>{`${String(pt.date)}: ₹${val.toLocaleString()} (${String(pt.billCount ?? 0)} bills)`}</title>
                            <rect x={x} y={125 - h} width={w} height={h} rx={3} fill="var(--accent, #10b981)" opacity={val > 0 ? 0.9 : 0.22} />
                          </g>
                        );
                      })}
                      <line x1={8} y1={126} x2={552} y2={126} stroke="var(--border)" />
                      <text x={10} y={142} fontSize={10} fill="currentColor" opacity={0.6}>{String(dailySeries[0]?.date ?? '')}</text>
                      <text x={490} y={142} fontSize={10} fill="currentColor" opacity={0.6}>{String(dailySeries[dailySeries.length - 1]?.date ?? '')}</text>
                    </svg>
                  )}
                </div>

                <div className="panel">
                  <h3 className="section-title">New Users & Shops Onboarding ({analyticsDays}d)</h3>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
                    New Users: {String(usersMetric.newRegistrations ?? 0)} • Active Shops: {String(shopsMetric.active ?? 0)}
                  </div>
                  {dailySeries.length === 0 ? (
                    <div style={{ color: 'var(--muted)', fontSize: 13 }}>No registrations in window.</div>
                  ) : (
                    <svg viewBox="0 0 560 150" style={{ width: '100%', height: 150, display: 'block' }}>
                      {dailySeries.map((pt, idx) => {
                        const uVal = Number(pt.newUsers ?? 0);
                        const sVal = Number(pt.newShops ?? 0);
                        const step = 540 / dailySeries.length;
                        const w = Math.max(3, step / 2 - 2);
                        const x = 10 + idx * step;
                        const hU = Math.max(2, (uVal / maxSignups) * 110);
                        const hS = Math.max(2, (sVal / maxSignups) * 110);
                        return (
                          <g key={String(pt.date)}>
                            <title>{`${String(pt.date)}: ${uVal} users, ${sVal} shops`}</title>
                            <rect x={x} y={125 - hU} width={w} height={hU} rx={2} fill="#3b82f6" opacity={uVal > 0 ? 0.95 : 0.22} />
                            <rect x={x + w + 1} y={125 - hS} width={w} height={hS} rx={2} fill="#f59e0b" opacity={sVal > 0 ? 0.95 : 0.22} />
                          </g>
                        );
                      })}
                      <line x1={8} y1={126} x2={552} y2={126} stroke="var(--border)" />
                      <text x={10} y={142} fontSize={10} fill="#3b82f6">■ Users</text>
                      <text x={70} y={142} fontSize={10} fill="#f59e0b">■ Shops</text>
                    </svg>
                  )}
                </div>
              </div>

              <div className="grid">
                <div className="panel">
                  <h3 className="section-title">Payment Methods Breakdown ({analyticsDays}d)</h3>
                  {paymentMethods.length === 0 ? (
                    <div style={{ color: 'var(--muted)', fontSize: 13 }}>No payment ledger entries in period.</div>
                  ) : paymentMethods.map((pm) => {
                    const amt = Number(pm.amount ?? 0);
                    const pct = Math.round((amt / totalPay) * 100);
                    return (
                      <div key={String(pm.method)} style={{ marginBottom: 10 }}>
                        <div className="row" style={{ justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                          <strong>{String(pm.method)}</strong>
                          <span>₹{amt.toLocaleString()} ({pct}% • {String(pm.count ?? 0)} txns)</span>
                        </div>
                        <div style={{ height: 8, background: 'var(--surface-2)', borderRadius: 6, overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: '#10b981' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="panel">
                  <h3 className="section-title">Error Diagnostics by App Version</h3>
                  <table>
                    <thead><tr><th>App Version</th><th>Crash / Error Reports</th></tr></thead>
                    <tbody>
                      {versionDist.length === 0 ? (
                        <tr><td colSpan={2} style={{ color: 'var(--muted)' }}>Zero error diagnostics reported.</td></tr>
                      ) : versionDist.map((v, i) => (
                        <tr key={i}>
                          <td><code>{String(v.appVersion || 'unknown')}</code></td>
                          <td>{String(v._count ?? 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <MediaAnalyticsPanel token={session.accessToken} />
            </div>
          );
        })()}

        {tab === 'ui-builder' && <UiControlCenterTab {...studioProps} />}
        {tab === 'pages' && <PageBuilderTab {...studioProps} />}
        {tab === 'ads' && (
          <AdsAndCampaignsTab
            token={session.accessToken}
            ads={ads}
            placements={placements}
            campaigns={campaigns}
            masterAdEnabled={masterAdEnabled}
            themes={themes}
            remoteConfig={remoteConfig}
            onReload={loadAll}
            onToast={showToast}
            onConfirm={askConfirm}
          />
        )}
        {tab === 'banners' && (
          <BannerAndSliderTab
            token={session.accessToken}
            banners={banners}
            campaigns={campaigns}
            sliderConfig={sliderConfig}
            onReload={loadAll}
            onToast={showToast}
            onConfirm={askConfirm}
          />
        )}
        {tab === 'icons' && (
          <DynamicIconsTab
            token={session.accessToken}
            icons={dynamicIcons}
            globalAnimatedIconsEnabled={globalAnimatedIconsEnabled}
            onReload={loadAll}
            onToast={showToast}
            onConfirm={askConfirm}
          />
        )}
        {tab === 'themes' && <ThemeStudioTab {...studioProps} />}
        {(tab === 'navigation' || tab === 'features') && <NavigationAndFeaturesTab {...studioProps} />}

        {tab === 'users-shops' && <UsersAndShopsTab {...opsProps} />}
        {tab === 'rbac' && <RbacTab {...opsProps} />}
        {tab === 'monetization' && <MonetizationTab {...opsProps} />}
        {(tab === 'notifications' || tab === 'cms') && <NotificationsAndCmsTab {...opsProps} />}
        {tab === 'media' && <MediaLibraryEnhancedTab {...opsProps} />}
        {(tab === 'releases' || tab === 'whatsapp' || tab === 'support' || tab === 'security' || tab === 'backups') && (
          <OpsAndSecurityTab {...opsProps} subTab={tab} />
        )}
      </main>

      {searchOpen && (
        <div className="modal-backdrop" onClick={() => setSearchOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="section-title">Quick Module Jump</h3>
            <input
              autoFocus
              placeholder="Search modules (e.g. banners, themes, rbac, backup)..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{ marginBottom: 12 }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
              {NAV_ITEMS.filter((n) => n.label.toLowerCase().includes(searchTerm.toLowerCase())).map((n) => (
                <button
                  key={n.id}
                  className="nav-btn"
                  onClick={() => {
                    setTab(n.id);
                    setSearchOpen(false);
                    setSearchTerm('');
                  }}
                >
                  {n.icon}
                  <span>{n.label}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--muted)' }}>{n.group}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {confirmState && (
        <div className="modal-backdrop" onClick={() => setConfirmState(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="section-title">{confirmState.title}</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{confirmState.message}</p>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
              <button className="btn ghost" onClick={() => setConfirmState(null)}>Cancel</button>
              <button
                className="btn danger"
                onClick={async () => {
                  const act = confirmState.action;
                  setConfirmState(null);
                  try {
                    await act();
                  } catch (e) {
                    showToast((e as Error).message);
                  }
                }}
              >
                Confirm Action
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
export default App;
