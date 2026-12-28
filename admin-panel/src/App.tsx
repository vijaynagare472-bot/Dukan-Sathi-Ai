import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CreditCard,
  Flag,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  MessageSquare,
  ShieldCheck,
  Store,
  TicketPercent,
  Users,
  UserCheck,
} from 'lucide-react';
import { AdminSession, apiFetch, loadSession, saveSession } from './api';

type TabKey =
  | 'overview'
  | 'shops'
  | 'users'
  | 'staff'
  | 'subscriptions'
  | 'coupons'
  | 'whatsapp'
  | 'tickets'
  | 'banners'
  | 'versions'
  | 'audit'
  | 'health';

const NAV: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
  { key: 'overview', label: 'Analytics', icon: <LayoutDashboard size={16} /> },
  { key: 'shops', label: 'Shops', icon: <Store size={16} /> },
  { key: 'users', label: 'Users', icon: <Users size={16} /> },
  { key: 'staff', label: 'Staff Roles', icon: <UserCheck size={16} /> },
  { key: 'subscriptions', label: 'Subscriptions', icon: <CreditCard size={16} /> },
  { key: 'coupons', label: 'Coupons & Referrals', icon: <TicketPercent size={16} /> },
  { key: 'whatsapp', label: 'WhatsApp Cloud', icon: <MessageSquare size={16} /> },
  { key: 'tickets', label: 'Support Tickets', icon: <LifeBuoy size={16} /> },
  { key: 'banners', label: 'Banners & Alerts', icon: <Bell size={16} /> },
  { key: 'versions', label: 'App & Features', icon: <Flag size={16} /> },
  { key: 'audit', label: 'Audit Logs', icon: <ShieldCheck size={16} /> },
  { key: 'health', label: 'System Health', icon: <Activity size={16} /> },
];

export default function App() {
  const [session, setSession] = useState<AdminSession | null>(() => loadSession());
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<TabKey>('overview');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [data, setData] = useState<Record<string, unknown>>({});

  // Simple controlled forms for quick Admin actions
  const [couponCode, setCouponCode] = useState('');
  const [couponVal, setCouponVal] = useState('20');
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerBody, setBannerBody] = useState('');
  const [verMin, setVerMin] = useState('8.0.0');
  const [verLatest, setVerLatest] = useState('8.0.0');

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await apiFetch<AdminSession>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      if (!res.user?.isSuperAdmin) {
        throw new Error('Access denied: account does not hold Super Admin privileges.');
      }
      saveSession(res);
      setSession(res);
      setPassword('');
    } catch (ex) {
      setAuthError(ex instanceof Error ? ex.message : 'Sign-in failed');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    if (session?.refreshToken) {
      try {
        await apiFetch('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken: session.refreshToken }),
        });
      } catch {
        /* ignore */
      }
    }
    saveSession(null);
    setSession(null);
  }

  async function loadTab(currentTab: TabKey, s: AdminSession) {
    setLoading(true);
    setErr('');
    try {
      if (currentTab === 'overview') {
        setData({ overview: await apiFetch('/admin/overview', {}, s.accessToken) });
      } else if (currentTab === 'shops') {
        setData({ businesses: await apiFetch('/admin/businesses', {}, s.accessToken) });
      } else if (currentTab === 'users') {
        setData({ users: await apiFetch('/admin/users', {}, s.accessToken) });
      } else if (currentTab === 'staff') {
        setData({ staff: await apiFetch('/admin/staff', {}, s.accessToken) });
      } else if (currentTab === 'subscriptions') {
        setData({ subscriptions: await apiFetch('/admin/subscriptions', {}, s.accessToken) });
      } else if (currentTab === 'coupons') {
        const [coupons, referrals] = await Promise.all([
          apiFetch('/admin/coupons', {}, s.accessToken),
          apiFetch('/admin/referrals', {}, s.accessToken),
        ]);
        setData({ coupons, referrals });
      } else if (currentTab === 'whatsapp') {
        setData({ whatsapp: await apiFetch('/admin/whatsapp', {}, s.accessToken) });
      } else if (currentTab === 'tickets') {
        setData({ tickets: await apiFetch('/admin/support/tickets', {}, s.accessToken) });
      } else if (currentTab === 'banners') {
        setData({ banners: await apiFetch('/admin/banners', {}, s.accessToken) });
      } else if (currentTab === 'versions') {
        const [versions, features] = await Promise.all([
          apiFetch('/admin/app-versions', {}, s.accessToken),
          apiFetch('/admin/features', {}, s.accessToken),
        ]);
        setData({ versions, features });
      } else if (currentTab === 'audit') {
        setData({ auditLogs: await apiFetch('/admin/audit-logs?take=100', {}, s.accessToken) });
      } else if (currentTab === 'health') {
        setData({ health: await apiFetch('/admin/system-health', {}, s.accessToken) });
      }
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Failed loading data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (session) {
      void loadTab(tab, session);
    }
  }, [session, tab]);

  if (!session) {
    return (
      <div className="login-wrap">
        <form className="login-card" onSubmit={handleLogin}>
          <div className="brand" style={{ paddingLeft: 0 }}>
            <span className="brand-dot" />
            <span>Dukan Saathi Super Admin</span>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 13.5, marginTop: 0, marginBottom: 18 }}>
            Sign in with your verified Super Admin credentials to manage shops, subscriptions, WhatsApp Cloud, and security.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input
              type="text"
              placeholder="Admin email or mobile"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="Password (min 8 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {authError && (
              <div style={{ color: 'var(--danger)', fontSize: 13, fontWeight: 600 }}>{authError}</div>
            )}
            <button className="btn amber" type="submit" disabled={authBusy}>
              {authBusy ? 'Signing in...' : 'Sign In to Admin Console →'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const ov = (data.overview ?? {}) as Record<string, unknown>;
  const businesses = (data.businesses ?? []) as Array<Record<string, unknown>>;
  const users = (data.users ?? []) as Array<Record<string, unknown>>;
  const staff = (data.staff ?? []) as Array<Record<string, unknown>>;
  const subs = (data.subscriptions ?? []) as Array<Record<string, unknown>>;
  const coupons = (data.coupons ?? []) as Array<Record<string, unknown>>;
  const referrals = (data.referrals ?? []) as Array<Record<string, unknown>>;
  const whatsapp = (data.whatsapp ?? {}) as { configs?: Array<Record<string, unknown>>; recentMessages?: Array<Record<string, unknown>> };
  const tickets = (data.tickets ?? []) as Array<Record<string, unknown>>;
  const banners = (data.banners ?? []) as Array<Record<string, unknown>>;
  const versions = (data.versions ?? []) as Array<Record<string, unknown>>;
  const features = (data.features ?? []) as Array<Record<string, unknown>>;
  const auditLogs = (data.auditLogs ?? []) as Array<Record<string, unknown>>;
  const health = (data.health ?? {}) as { status?: string; database?: string; integrations?: Record<string, boolean> };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-dot" />
          <span>Dukan Saathi Admin</span>
        </div>
        {NAV.map((n) => (
          <button
            key={n.key}
            className={`nav-btn ${tab === n.key ? 'active' : ''}`}
            onClick={() => setTab(n.key)}
          >
            {n.icon}
            <span>{n.label}</span>
          </button>
        ))}
        <div style={{ marginTop: 'auto', paddingTop: 16 }}>
          <button className="nav-btn" onClick={handleLogout}>
            <LogOut size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <h2 style={{ margin: 0, fontSize: 20 }}>
            {NAV.find((n) => n.key === tab)?.label}
          </h2>
          <div className="row">
            <span style={{ color: 'var(--muted)', fontSize: 13 }}>
              {session.user.email || session.user.displayName}
            </span>
            <button className="btn ghost" onClick={() => loadTab(tab, session)} disabled={loading}>
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>

        {err && <div className="panel" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>{err}</div>}

        {tab === 'overview' && (
          <div className="grid">
            <div className="card"><div className="stat-label">Registered Shops</div><div className="stat-value">{String(ov.totalBusinesses ?? 0)}</div></div>
            <div className="card"><div className="stat-label">Active Shops</div><div className="stat-value">{String(ov.activeBusinesses ?? 0)}</div></div>
            <div className="card"><div className="stat-label">Total Users</div><div className="stat-value">{String(ov.totalUsers ?? 0)}</div></div>
            <div className="card"><div className="stat-label">Active Subscriptions</div><div className="stat-value">{String(ov.activeSubscriptions ?? 0)}</div></div>
            <div className="card"><div className="stat-label">Subscription Revenue</div><div className="stat-value">₹{String(ov.revenueCollected ?? 0)}</div></div>
            <div className="card"><div className="stat-label">Total GMV Sales</div><div className="stat-value">₹{String(ov.totalGmvSales ?? 0)}</div></div>
            <div className="card"><div className="stat-label">Open Support Tickets</div><div className="stat-value">{String(ov.openTickets ?? 0)}</div></div>
            <div className="card"><div className="stat-label">WhatsApp Messages</div><div className="stat-value">{String(ov.whatsappMessages ?? 0)}</div></div>
          </div>
        )}

        {tab === 'shops' && (
          <div className="panel">
            <table>
              <thead><tr><th>Shop</th><th>Type</th><th>City</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {businesses.map((b) => (
                  <tr key={String(b.id)}>
                    <td><strong>{String(b.name)}</strong></td>
                    <td>{String(b.businessType)}</td>
                    <td>{String(b.city ?? '—')}</td>
                    <td><span className={`badge ${b.isActive ? '' : 'off'}`}>{b.isActive ? 'ACTIVE' : 'SUSPENDED'}</span></td>
                    <td>
                      <button
                        className="btn ghost"
                        onClick={async () => {
                          await apiFetch(`/admin/businesses/${b.id}/status?active=${!b.isActive}`, { method: 'PATCH' }, session.accessToken);
                          void loadTab('shops', session);
                        }}
                      >
                        {b.isActive ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'users' && (
          <div className="panel">
            <table>
              <thead><tr><th>Name</th><th>Email / Phone</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={String(u.id)}>
                    <td>{String(u.displayName ?? '—')}</td>
                    <td>{String(u.email ?? u.phone ?? '—')}</td>
                    <td>{u.isSuperAdmin ? 'SUPER ADMIN' : 'USER'}</td>
                    <td><span className={`badge ${u.status === 'ACTIVE' ? '' : 'off'}`}>{String(u.status)}</span></td>
                    <td>
                      {String(u.id) === session.user.id ? (
                        <span style={{ color: 'var(--muted)', fontSize: 12.5 }}>Current Admin</span>
                      ) : (
                        <button
                          className="btn ghost"
                          onClick={async () => {
                            const next = u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
                            await apiFetch(`/admin/users/${u.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: next }) }, session.accessToken);
                            void loadTab('users', session);
                          }}
                        >
                          {u.status === 'ACTIVE' ? 'Disable' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'staff' && (
          <div className="panel">
            <table>
              <thead><tr><th>User</th><th>Shop</th><th>Role</th><th>Active</th></tr></thead>
              <tbody>
                {staff.map((m) => {
                  const u = (m.user ?? {}) as Record<string, unknown>;
                  const b = (m.business ?? {}) as Record<string, unknown>;
                  return (
                    <tr key={String(m.id)}>
                      <td>{String(u.displayName ?? u.email ?? '—')}</td>
                      <td>{String(b.name ?? '—')}</td>
                      <td>{String(m.role)}</td>
                      <td><span className={`badge ${m.isActive ? '' : 'off'}`}>{m.isActive ? 'YES' : 'NO'}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'subscriptions' && (
          <div className="panel">
            <table>
              <thead><tr><th>Shop</th><th>Plan</th><th>Status</th><th>Grant Pro (30d)</th></tr></thead>
              <tbody>
                {subs.map((s) => {
                  const b = (s.business ?? {}) as Record<string, unknown>;
                  return (
                    <tr key={String(s.id)}>
                      <td>{String(b.name ?? s.businessId)}</td>
                      <td>{String(s.plan)}</td>
                      <td><span className="badge">{String(s.status)}</span></td>
                      <td>
                        <button
                          className="btn ghost"
                          onClick={async () => {
                            await apiFetch(`/admin/subscriptions/${s.businessId}`, { method: 'PUT', body: JSON.stringify({ plan: 'PRO', status: 'ACTIVE', days: 30 }) }, session.accessToken);
                            void loadTab('subscriptions', session);
                          }}
                        >
                          Grant PRO 30d
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'coupons' && (
          <>
            <div className="panel row">
              <input placeholder="Code (e.g. DIWALI20)" value={couponCode} onChange={(e) => setCouponCode(e.target.value)} />
              <input placeholder="Percent" type="number" value={couponVal} onChange={(e) => setCouponVal(e.target.value)} style={{ width: 110 }} />
              <button
                className="btn amber"
                onClick={async () => {
                  if (!couponCode.trim()) return;
                  await apiFetch('/admin/coupons', { method: 'POST', body: JSON.stringify({ code: couponCode.trim(), discountType: 'PERCENT', discountValue: Number(couponVal) || 10 }) }, session.accessToken);
                  setCouponCode('');
                  void loadTab('coupons', session);
                }}
              >
                Save Coupon
              </button>
            </div>
            <div className="panel">
              <h3>Coupons ({coupons.length}) & Referrals ({referrals.length})</h3>
              <table>
                <thead><tr><th>Code</th><th>Discount</th><th>Used / Max</th><th>Status</th></tr></thead>
                <tbody>
                  {coupons.map((c) => (
                    <tr key={String(c.id)}>
                      <td><strong>{String(c.code)}</strong></td>
                      <td>{String(c.discountValue)} ({String(c.discountType)})</td>
                      <td>{String(c.usedCount)} / {String(c.maxUses)}</td>
                      <td><span className={`badge ${c.isActive ? '' : 'off'}`}>{c.isActive ? 'ACTIVE' : 'OFF'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'whatsapp' && (
          <div className="panel">
            <h3>Connected Shops ({whatsapp.configs?.length ?? 0}) & Messages ({whatsapp.recentMessages?.length ?? 0})</h3>
            <table>
              <thead><tr><th>Shop</th><th>Phone ID</th><th>Status</th><th>Last Error</th></tr></thead>
              <tbody>
                {(whatsapp.configs ?? []).map((c) => (
                  <tr key={String(c.id)}>
                    <td>{String(((c.business ?? {}) as Record<string, unknown>).name ?? c.businessId)}</td>
                    <td>{String(c.phoneNumberId || '—')}</td>
                    <td><span className="badge">{String(c.connectionStatus)}</span></td>
                    <td>{String(c.lastError || '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'tickets' && (
          <div className="panel">
            <table>
              <thead><tr><th>Shop</th><th>Issue</th><th>Status</th><th>Resolve</th></tr></thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={String(t.id)}>
                    <td>{String(((t.business ?? {}) as Record<string, unknown>).name ?? t.businessId)}</td>
                    <td>{String(t.problemDescription)}</td>
                    <td><span className="badge">{String(t.status)}</span></td>
                    <td>
                      <button
                        className="btn ghost"
                        onClick={async () => {
                          await apiFetch(`/admin/support/tickets/${t.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'RESOLVED' }) }, session.accessToken);
                          void loadTab('tickets', session);
                        }}
                      >
                        Mark Resolved
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'banners' && (
          <>
            <div className="panel row">
              <input placeholder="Banner title" value={bannerTitle} onChange={(e) => setBannerTitle(e.target.value)} />
              <input placeholder="Banner message" value={bannerBody} onChange={(e) => setBannerBody(e.target.value)} style={{ flex: 1 }} />
              <button
                className="btn amber"
                onClick={async () => {
                  if (!bannerTitle.trim() || !bannerBody.trim()) return;
                  await apiFetch('/admin/banners', { method: 'POST', body: JSON.stringify({ title: bannerTitle, body: bannerBody, type: 'INFO' }) }, session.accessToken);
                  setBannerTitle('');
                  setBannerBody('');
                  void loadTab('banners', session);
                }}
              >
                Publish Banner
              </button>
            </div>
            <div className="panel">
              <table>
                <thead><tr><th>Title</th><th>Message</th><th>Status</th></tr></thead>
                <tbody>
                  {banners.map((b) => (
                    <tr key={String(b.id)}>
                      <td><strong>{String(b.title)}</strong></td>
                      <td>{String(b.body)}</td>
                      <td><span className={`badge ${b.isActive ? '' : 'off'}`}>{b.isActive ? 'ACTIVE' : 'OFF'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'versions' && (
          <div className="panel">
            <div className="row" style={{ marginBottom: 16 }}>
              <input placeholder="Min version" value={verMin} onChange={(e) => setVerMin(e.target.value)} />
              <input placeholder="Latest version" value={verLatest} onChange={(e) => setVerLatest(e.target.value)} />
              <button
                className="btn amber"
                onClick={async () => {
                  await apiFetch('/admin/app-versions/ANDROID', { method: 'PUT', body: JSON.stringify({ minVersion: verMin, latestVersion: verLatest, forceUpdate: false }) }, session.accessToken);
                  void loadTab('versions', session);
                }}
              >
                Save Android Version Policy
              </button>
            </div>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>
              Platform configs: {versions.length} • Feature flags: {features.length}
            </p>
          </div>
        )}

        {tab === 'audit' && (
          <div className="panel">
            <table>
              <thead><tr><th>Time</th><th>Action</th><th>Entity</th><th>ID</th></tr></thead>
              <tbody>
                {auditLogs.map((a) => (
                  <tr key={String(a.id)}>
                    <td>{String(a.createdAt)}</td>
                    <td><strong>{String(a.action)}</strong></td>
                    <td>{String(a.entityType)}</td>
                    <td>{String(a.entityId ?? '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'health' && (
          <div className="panel">
            <p><strong>API Status:</strong> {health.status ?? '—'} • <strong>Database:</strong> {health.database ?? '—'}</p>
            <div className="grid">
              {Object.entries(health.integrations ?? {}).map(([k, v]) => (
                <div className="card" key={k}>
                  <div className="stat-label">{k}</div>
                  <div><span className={`badge ${v ? '' : 'off'}`}>{v ? 'CONFIGURED' : 'NOT SET'}</span></div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
