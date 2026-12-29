import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download, KeyRound, Lock, Plus, RefreshCw, Send, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { apiFetch, downloadCsv, uploadMediaViaPresign } from '../api';
import type { Rec } from './StudioTabs';

interface PagedResponse {
  items: Rec[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface OpsSharedProps {
  token: string;
  currentUserId: string;
  reloadSeq?: number;
  systemHealth?: Rec;
  users: Rec[];
  businesses: Rec[];
  staff: Rec[];
  subscriptions: Rec[];
  plans: Rec[];
  coupons: Rec[];
  referrals: Rec[];
  notifications: Rec[];
  cmsArticles: Rec[];
  mediaAssets: Rec[];
  whatsapp: Rec;
  tickets: Rec[];
  appVersions: Rec[];
  rbac: { roles: Rec[]; assignments: Rec[]; availablePermissions: string[] };
  securitySummary: Rec;
  backupStatus: Rec;
  auditLogs: Rec[];
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}

function ServerPager(props: { page: number; totalPages: number; total: number; onChange: (next: number) => void }) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', marginTop: 10, fontSize: 12.5, color: 'var(--muted)' }}>
      <span>Showing page {props.page} of {props.totalPages} ({props.total} total)</span>
      <div className="row">
        <button className="btn ghost sm" disabled={props.page <= 1} onClick={() => props.onChange(props.page - 1)}>Prev</button>
        <button className="btn ghost sm" disabled={props.page >= props.totalPages} onClick={() => props.onChange(props.page + 1)}>Next</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. USERS, SHOPS & STAFF (SERVER-SIDE PAGINATION + SEARCH)
// ---------------------------------------------------------------------------
export function UsersAndShopsTab(props: OpsSharedProps) {
  const { token, currentUserId, reloadSeq = 0, users, businesses, staff, onReload, onToast, onConfirm } = props;
  const [userQuery, setUserQuery] = useState('');
  const [userStatus, setUserStatus] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [pagedUsers, setPagedUsers] = useState<PagedResponse | null>(null);

  const [bizQuery, setBizQuery] = useState('');
  const [bizStatus, setBizStatus] = useState('');
  const [bizPage, setBizPage] = useState(1);
  const [pagedBusinesses, setPagedBusinesses] = useState<PagedResponse | null>(null);

  const [staffQuery, setStaffQuery] = useState('');
  const [staffPage, setStaffPage] = useState(1);
  const [pagedStaff, setPagedStaff] = useState<PagedResponse | null>(null);

  const [editUserId, setEditUserId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');

  const [shopOwner, setShopOwner] = useState('');
  const [shopName, setShopName] = useState('');
  const [shopCity, setShopCity] = useState('');

  const [staffBizId, setStaffBizId] = useState('');
  const [staffEmailOrPhone, setStaffEmailOrPhone] = useState('');
  const [staffRole, setStaffRole] = useState('STAFF');

  useEffect(() => {
    const qs = new URLSearchParams({ page: String(userPage), limit: '25' });
    if (userQuery.trim()) qs.set('search', userQuery.trim());
    if (userStatus) qs.set('status', userStatus);
    void apiFetch<PagedResponse>(`/admin/users?${qs.toString()}`, {}, token).then(setPagedUsers).catch(() => {});
  }, [token, userPage, userQuery, userStatus, reloadSeq]);

  useEffect(() => {
    const qs = new URLSearchParams({ page: String(bizPage), limit: '25' });
    if (bizQuery.trim()) qs.set('search', bizQuery.trim());
    if (bizStatus) qs.set('status', bizStatus);
    void apiFetch<PagedResponse>(`/admin/businesses?${qs.toString()}`, {}, token).then(setPagedBusinesses).catch(() => {});
  }, [token, bizPage, bizQuery, bizStatus, reloadSeq]);

  useEffect(() => {
    const qs = new URLSearchParams({ page: String(staffPage), limit: '25' });
    if (staffQuery.trim()) qs.set('search', staffQuery.trim());
    void apiFetch<PagedResponse>(`/admin/staff?${qs.toString()}`, {}, token).then(setPagedStaff).catch(() => {});
  }, [token, staffPage, staffQuery, reloadSeq]);

  const userRows = pagedUsers?.items ?? users;
  const bizRows = pagedBusinesses?.items ?? businesses;
  const staffRows = pagedStaff?.items ?? staff;

  return (
    <div>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>Registered Users ({pagedUsers?.total ?? userRows.length})</h3>
          <div className="row">
            <input
              placeholder="Search name, email, phone..."
              value={userQuery}
              onChange={(e) => { setUserQuery(e.target.value); setUserPage(1); }}
              style={{ width: 210 }}
            />
            <select value={userStatus} onChange={(e) => { setUserStatus(e.target.value); setUserPage(1); }} style={{ width: 130 }}>
              <option value="">All Status</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="DISABLED">DISABLED</option>
            </select>
            <button className="btn ghost sm" onClick={() => void downloadCsv('users', token)}>
              <Download size={14} /> Export CSV
            </button>
          </div>
        </div>

        {editUserId && (
          <div className="row" style={{ marginBottom: 12, padding: 10, background: 'var(--surface-2)', borderRadius: 10 }}>
            <input
              value={editDisplayName}
              onChange={(e) => setEditDisplayName(e.target.value)}
              placeholder="New display name"
              style={{ maxWidth: 260 }}
            />
            <button
              className="btn sm"
              onClick={async () => {
                await apiFetch(`/admin/users/${editUserId}/profile`, { method: 'PATCH', body: JSON.stringify({ displayName: editDisplayName }) }, token);
                setEditUserId(null);
                await onReload();
                onToast('User profile updated.');
              }}
            >
              Save Name
            </button>
            <button className="btn ghost sm" onClick={() => setEditUserId(null)}>Cancel</button>
          </div>
        )}

        <div className="table-wrap">
          <table>
            <thead><tr><th>User</th><th>Contact</th><th>Status</th><th>Role</th><th>Actions</th></tr></thead>
            <tbody>
              {userRows.map((u) => {
                const isSelf = String(u.id) === currentUserId;
                return (
                  <tr key={String(u.id)}>
                    <td><strong>{String(u.displayName ?? '-')}</strong></td>
                    <td>{String(u.email ?? u.phone ?? '-')}</td>
                    <td><span className={`badge ${u.status === 'ACTIVE' ? '' : 'off'}`}>{String(u.status)}</span></td>
                    <td>{u.isSuperAdmin ? <span className="badge info">SUPER ADMIN</span> : 'MERCHANT'}</td>
                    <td className="row">
                      <button className="btn ghost sm" onClick={() => {
                        setEditUserId(String(u.id));
                        setEditDisplayName(String(u.displayName ?? ''));
                      }}>Edit</button>
                      <button className="btn ghost sm" onClick={() => onConfirm('Revoke User Sessions', `Force sign out all active devices for ${String(u.email ?? u.displayName)}?`, async () => {
                        await apiFetch(`/admin/users/${String(u.id)}/revoke-sessions`, { method: 'POST' }, token);
                        await onReload();
                        onToast('All sessions revoked.');
                      })}><KeyRound size={13} /> Revoke</button>
                      <button
                        className={`btn sm ${u.status === 'ACTIVE' ? 'danger' : ''}`}
                        disabled={isSelf && u.status === 'ACTIVE'}
                        title={isSelf ? 'Cannot deactivate your own Super Admin account' : undefined}
                        onClick={() => onConfirm(
                          u.status === 'ACTIVE' ? 'Suspend User' : 'Activate User',
                          `${u.status === 'ACTIVE' ? 'Suspend' : 'Activate'} ${String(u.email ?? u.displayName)}?`,
                          async () => {
                            await apiFetch(`/admin/users/${String(u.id)}/status`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' }),
                            }, token);
                            await onReload();
                          },
                        )}
                      >
                        {isSelf ? 'You' : u.status === 'ACTIVE' ? 'Disable' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pagedUsers && <ServerPager page={pagedUsers.page} totalPages={pagedUsers.totalPages} total={pagedUsers.total} onChange={setUserPage} />}
      </div>

      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>Shops / Businesses ({pagedBusinesses?.total ?? bizRows.length})</h3>
          <div className="row">
            <input placeholder="Search shop, city, mobile..." value={bizQuery} onChange={(e) => { setBizQuery(e.target.value); setBizPage(1); }} style={{ width: 200 }} />
            <select value={bizStatus} onChange={(e) => { setBizStatus(e.target.value); setBizPage(1); }} style={{ width: 130 }}>
              <option value="">All Status</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="SUSPENDED">SUSPENDED</option>
            </select>
            <button className="btn ghost sm" onClick={() => void downloadCsv('businesses', token)}><Download size={14} /> Export Shops</button>
          </div>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/admin/businesses', {
                method: 'POST',
                body: JSON.stringify({ ownerEmailOrPhone: shopOwner, name: shopName, city: shopCity || undefined }),
              }, token);
              setShopOwner('');
              setShopName('');
              setShopCity('');
              await onReload();
              onToast('Shop created.');
            } catch (err) {
              onToast((err as Error).message);
            }
          }}
          className="form-grid"
          style={{ marginBottom: 14 }}
        >
          <label className="field"><span>Owner Email or Phone</span><input required value={shopOwner} onChange={(e) => setShopOwner(e.target.value)} /></label>
          <label className="field"><span>Shop Name</span><input required value={shopName} onChange={(e) => setShopName(e.target.value)} /></label>
          <label className="field"><span>City</span><input value={shopCity} onChange={(e) => setShopCity(e.target.value)} /></label>
          <div style={{ display: 'flex', alignItems: 'end' }}><button className="btn" type="submit"><Plus size={14} /> Create Shop</button></div>
        </form>

        <div className="table-wrap">
          <table>
            <thead><tr><th>Shop Name</th><th>Owner</th><th>City</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {bizRows.map((b) => {
                const members = Array.isArray(b.members) ? (b.members as Rec[]) : [];
                const owner = members[0]?.user as Rec | undefined;
                const active = Boolean(b.isActive);
                return (
                  <tr key={String(b.id)}>
                    <td><strong>{String(b.name)}</strong></td>
                    <td>{String(owner?.email ?? owner?.phone ?? '-')}</td>
                    <td>{String(b.city ?? '-')}</td>
                    <td><span className={`badge ${active ? '' : 'off'}`}>{active ? 'ACTIVE' : 'SUSPENDED'}</span></td>
                    <td>
                      <button
                        className={`btn sm ${active ? 'danger' : ''}`}
                        onClick={() => onConfirm(
                          active ? 'Suspend Shop' : 'Activate Shop',
                          `Change status of "${String(b.name)}"?`,
                          async () => {
                            await apiFetch(`/admin/businesses/${String(b.id)}/status?active=${!active}`, {
                              method: 'PATCH',
                            }, token);
                            await onReload();
                          },
                        )}
                      >
                        {active ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pagedBusinesses && <ServerPager page={pagedBusinesses.page} totalPages={pagedBusinesses.totalPages} total={pagedBusinesses.total} onChange={setBizPage} />}
      </div>

      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>Shop Staff & Members ({pagedStaff?.total ?? staffRows.length})</h3>
          <input placeholder="Search staff or shop..." value={staffQuery} onChange={(e) => { setStaffQuery(e.target.value); setStaffPage(1); }} style={{ width: 200 }} />
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/admin/staff', {
                method: 'POST',
                body: JSON.stringify({ businessId: staffBizId, userEmailOrPhone: staffEmailOrPhone, role: staffRole }),
              }, token);
              setStaffEmailOrPhone('');
              await onReload();
              onToast('Staff member assigned.');
            } catch (err) {
              onToast((err as Error).message);
            }
          }}
          className="form-grid"
          style={{ marginBottom: 14 }}
        >
          <label className="field">
            <span>Shop</span>
            <select required value={staffBizId} onChange={(e) => setStaffBizId(e.target.value)}>
              <option value="">Select Shop</option>
              {businesses.map((b) => <option key={String(b.id)} value={String(b.id)}>{String(b.name)}</option>)}
            </select>
          </label>
          <label className="field"><span>User Email or Phone</span><input required value={staffEmailOrPhone} onChange={(e) => setStaffEmailOrPhone(e.target.value)} /></label>
          <label className="field">
            <span>Shop Role</span>
            <select value={staffRole} onChange={(e) => setStaffRole(e.target.value)}>
              {['OWNER', 'MANAGER', 'ACCOUNTANT', 'CASHIER', 'STAFF'].map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
          <div style={{ display: 'flex', alignItems: 'end' }}><button className="btn" type="submit">Assign Staff</button></div>
        </form>

        <div className="table-wrap">
          <table>
            <thead><tr><th>User</th><th>Shop</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {staffRows.map((m) => {
                const u = m.user as Rec | undefined;
                const b = m.business as Rec | undefined;
                return (
                  <tr key={String(m.id)}>
                    <td>{String(u?.displayName ?? u?.email ?? '-')}</td>
                    <td>{String(b?.name ?? '-')}</td>
                    <td>{String(m.role)}</td>
                    <td><span className={`badge ${m.isActive ? '' : 'off'}`}>{m.isActive ? 'ACTIVE' : 'INACTIVE'}</span></td>
                    <td>
                      <button className="btn ghost sm" onClick={async () => {
                        await apiFetch(`/admin/staff/${String(m.id)}/status?active=${!m.isActive}`, { method: 'PATCH' }, token);
                        await onReload();
                      }}>{m.isActive ? 'Deactivate' : 'Activate'}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pagedStaff && <ServerPager page={pagedStaff.page} totalPages={pagedStaff.totalPages} total={pagedStaff.total} onChange={setStaffPage} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. GRANULAR RBAC
// ---------------------------------------------------------------------------
export function RbacTab(props: OpsSharedProps) {
  const { token, rbac, users, onReload, onToast } = props;
  const [code, setCode] = useState('CUSTOM_AUDIT');
  const [name, setName] = useState('Custom Auditor');
  const [perms, setPerms] = useState<string[]>(['analytics:read', 'export:read']);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignRoleId, setAssignRoleId] = useState('');

  const togglePerm = (p: string) => {
    setPerms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  return (
    <div>
      <div className="panel">
        <h3 className="section-title">Granular Admin Role-Based Access Control (Backend-Enforced)</h3>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
          Permissions are enforced server-side in `SuperAdminGuard` on every admin API route, never only hidden in the UI.
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/admin/rbac/roles', {
                method: 'POST',
                body: JSON.stringify({ code, name, permissions: perms }),
              }, token);
              await onReload();
              onToast('Admin role saved.');
            } catch (err) {
              onToast((err as Error).message);
            }
          }}
        >
          <div className="form-grid" style={{ marginBottom: 10 }}>
            <label className="field"><span>Role Code</span><input required value={code} onChange={(e) => setCode(e.target.value)} /></label>
            <label className="field"><span>Role Name</span><input required value={name} onChange={(e) => setName(e.target.value)} /></label>
          </div>
          <div className="row" style={{ gap: 6, marginBottom: 12 }}>
            {rbac.availablePermissions.map((p) => (
              <button
                key={p}
                type="button"
                className={`btn sm ${perms.includes(p) ? '' : 'ghost'}`}
                onClick={() => togglePerm(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <button className="btn" type="submit">Save Role Definition</button>
        </form>
      </div>

      <div className="panel">
        <h3 className="section-title">Assign Admin Role to User</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/admin/rbac/assign', {
                method: 'POST',
                body: JSON.stringify({ userId: assignUserId, roleId: assignRoleId }),
              }, token);
              await onReload();
              onToast('Admin role assigned.');
            } catch (err) {
              onToast((err as Error).message);
            }
          }}
          className="form-grid"
          style={{ marginBottom: 14 }}
        >
          <label className="field">
            <span>User</span>
            <select required value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)}>
              <option value="">Select User</option>
              {users.map((u) => <option key={String(u.id)} value={String(u.id)}>{String(u.email ?? u.displayName)}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Role</span>
            <select required value={assignRoleId} onChange={(e) => setAssignRoleId(e.target.value)}>
              <option value="">Select Role</option>
              {rbac.roles.map((r) => <option key={String(r.id)} value={String(r.id)}>{String(r.name)} ({String(r.code)})</option>)}
            </select>
          </label>
          <div style={{ display: 'flex', alignItems: 'end' }}><button className="btn" type="submit">Assign Role</button></div>
        </form>

        <div className="table-wrap">
          <table>
            <thead><tr><th>Role</th><th>Code</th><th>Type</th><th>Permissions</th></tr></thead>
            <tbody>
              {rbac.roles.map((r) => (
                <tr key={String(r.id)}>
                  <td><strong>{String(r.name)}</strong></td>
                  <td><code>{String(r.code)}</code></td>
                  <td>{r.isSystem ? 'SYSTEM' : 'CUSTOM'}</td>
                  <td style={{ fontSize: 11.5 }}>{Array.isArray(r.permissionsJson) ? (r.permissionsJson as string[]).join(', ') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. MONETIZATION: PLANS, SUBSCRIPTIONS, COUPONS, REFERRALS
// ---------------------------------------------------------------------------
export function MonetizationTab(props: OpsSharedProps) {
  const { token, plans, subscriptions, coupons, referrals, onReload, onToast } = props;
  const [planCode, setPlanCode] = useState('PRO');
  const [planName, setPlanName] = useState('Dukan Sathi Pro');
  const [monthlyPrice, setMonthlyPrice] = useState('299');
  const [yearlyPrice, setYearlyPrice] = useState('2999');
  const [trialDays, setTrialDays] = useState('14');

  const [couponCode, setCouponCode] = useState('');
  const [discountValue, setDiscountValue] = useState('20');

  return (
    <div>
      <div className="panel">
        <h3 className="section-title">Subscription Plan Pricing & Trials</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/admin/plans', {
                method: 'POST',
                body: JSON.stringify({
                  code: planCode,
                  name: planName,
                  monthlyPrice: Number(monthlyPrice),
                  yearlyPrice: Number(yearlyPrice),
                  trialDays: Number(trialDays),
                  featuresJson: ['Unlimited Billing', 'Cloud Sync', 'GST Reports'],
                  limitsJson: { maxStaff: planCode === 'FREE' ? 1 : 10 },
                  isActive: true,
                }),
              }, token);
              await onReload();
              onToast(`Plan ${planCode} saved.`);
            } catch (err) {
              onToast((err as Error).message);
            }
          }}
          className="form-grid"
          style={{ marginBottom: 14 }}
        >
          <label className="field"><span>Code</span><select value={planCode} onChange={(e) => setPlanCode(e.target.value)}>{['FREE', 'STARTER', 'PRO', 'PREMIUM_AI', 'ENTERPRISE'].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="field"><span>Plan Name</span><input required value={planName} onChange={(e) => setPlanName(e.target.value)} /></label>
          <label className="field"><span>Monthly ₹</span><input type="number" value={monthlyPrice} onChange={(e) => setMonthlyPrice(e.target.value)} /></label>
          <label className="field"><span>Yearly ₹</span><input type="number" value={yearlyPrice} onChange={(e) => setYearlyPrice(e.target.value)} /></label>
          <label className="field"><span>Trial Days</span><input type="number" value={trialDays} onChange={(e) => setTrialDays(e.target.value)} /></label>
          <div style={{ display: 'flex', alignItems: 'end' }}><button className="btn" type="submit">Save Plan</button></div>
        </form>

        <div className="table-wrap">
          <table>
            <thead><tr><th>Code</th><th>Name</th><th>Monthly</th><th>Yearly</th><th>Trial</th><th>Active</th></tr></thead>
            <tbody>
              {plans.map((p) => (
                <tr key={String(p.id)}>
                  <td><strong>{String(p.code)}</strong></td>
                  <td>{String(p.name)}</td>
                  <td>₹{String(p.monthlyPrice)}</td>
                  <td>₹{String(p.yearlyPrice)}</td>
                  <td>{String(p.trialDays)}d</td>
                  <td><span className={`badge ${p.isActive ? '' : 'off'}`}>{p.isActive ? 'YES' : 'NO'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h3 className="section-title">Merchant Subscriptions ({subscriptions.length})</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Shop</th><th>Plan</th><th>Status</th><th>Expires</th><th>Quick Upgrade</th></tr></thead>
            <tbody>
              {subscriptions.map((s) => {
                const biz = s.business as Rec | undefined;
                return (
                  <tr key={String(s.id)}>
                    <td><strong>{String(biz?.name ?? s.businessId)}</strong></td>
                    <td>{String(s.plan)}</td>
                    <td><span className={`badge ${s.status === 'ACTIVE' || s.status === 'TRIALING' ? '' : 'warn'}`}>{String(s.status)}</span></td>
                    <td>{s.endsAt ? new Date(String(s.endsAt)).toLocaleDateString() : '-'}</td>
                    <td className="row">
                      <button className="btn sm" onClick={async () => {
                        await apiFetch(`/admin/subscriptions/${String(s.businessId)}`, {
                          method: 'PUT',
                          body: JSON.stringify({ plan: 'PRO', status: 'ACTIVE', days: 30 }),
                        }, token);
                        await onReload();
                        onToast('Upgraded to PRO for 30 days.');
                      }}>Grant PRO 30d</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h3 className="section-title">Coupons ({coupons.length}) & Referrals ({referrals.length})</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/admin/coupons', {
                method: 'POST',
                body: JSON.stringify({ code: couponCode.toUpperCase(), discountType: 'PERCENT', discountValue: Number(discountValue), isActive: true }),
              }, token);
              setCouponCode('');
              await onReload();
              onToast('Coupon created.');
            } catch (err) {
              onToast((err as Error).message);
            }
          }}
          className="form-grid"
          style={{ marginBottom: 14 }}
        >
          <label className="field"><span>Coupon Code</span><input required value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="FESTIVAL25" /></label>
          <label className="field"><span>Percent Off (%)</span><input type="number" min={1} max={100} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} /></label>
          <div style={{ display: 'flex', alignItems: 'end' }}><button className="btn" type="submit">Create Coupon</button></div>
        </form>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Code</th><th>Discount</th><th>Used</th><th>Status</th></tr></thead>
            <tbody>
              {coupons.map((c) => (
                <tr key={String(c.id)}>
                  <td><code>{String(c.code)}</code></td>
                  <td>{String(c.discountValue)}%</td>
                  <td>{String(c.usedCount)} / {String(c.maxUses ?? '∞')}</td>
                  <td><span className={`badge ${c.isActive ? '' : 'off'}`}>{c.isActive ? 'ACTIVE' : 'INACTIVE'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. NOTIFICATIONS & MULTI-LANGUAGE CMS
// ---------------------------------------------------------------------------
export function NotificationsAndCmsTab(props: OpsSharedProps) {
  const { token, reloadSeq = 0, notifications, cmsArticles, onReload, onToast, onConfirm } = props;
  const [nTitle, setNTitle] = useState('');
  const [nBody, setNBody] = useState('');
  const [nChannel, setNChannel] = useState('IN_APP');
  const [nPriority, setNPriority] = useState('NORMAL');
  const [nLang, setNLang] = useState('ALL');
  const [nPlan, setNPlan] = useState('ALL');
  const [nUserEmail, setNUserEmail] = useState('');
  const [nCta, setNCta] = useState('');
  const [nSchedule, setNSchedule] = useState('');
  const [nExpires, setNExpires] = useState('');
  const [nSending, setNSending] = useState(false);
  const [dispatchBanner, setDispatchBanner] = useState<Rec | null>(null);
  const [deviceStats, setDeviceStats] = useState<Rec | null>(null);
  const [deliveryModalId, setDeliveryModalId] = useState<string | null>(null);
  const [deliveryLogs, setDeliveryLogs] = useState<Rec[]>([]);

  const [cSlug, setCSlug] = useState('privacy-policy');
  const [cCat, setCCat] = useState('LEGAL');
  const [cLang, setCLang] = useState('en');
  const [cTitle, setCTitle] = useState('Privacy Policy');
  const [cBody, setCBody] = useState('# Dukan Saathi Privacy\nYour shop data belongs to you.');

  useEffect(() => {
    void apiFetch<Rec>('/admin/notifications/devices/summary', {}, token)
      .then(setDeviceStats)
      .catch(() => {});
  }, [token, reloadSeq]);

  const loadDeliveries = async (id: string) => {
    setDeliveryModalId(id);
    try {
      const rows = await apiFetch<Rec[]>(`/admin/notifications/${id}/deliveries`, {}, token);
      setDeliveryLogs(rows);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleDispatchFeedback = (res: Rec, fallbackToast: string) => {
    const sum = res.dispatchSummary as Rec | undefined;
    if (sum) {
      setDispatchBanner(sum);
      const sent = Number(sum.sentCount ?? 0);
      const fail = Number(sum.failureCount ?? 0);
      const elig = Number(sum.eligibleDevices ?? 0);
      if (sum.status === 'FAILED') {
        onToast(`Push FAILED: ${String(sum.lastError || 'Check Firebase Admin config')}`);
      } else {
        onToast(`FCM Push: ${sent}/${elig} sent, ${fail} failed.`);
      }
      return;
    }
    onToast(fallbackToast);
  };

  const submitNotification = async (publishNow: boolean) => {
    if (!nTitle.trim() || !nBody.trim() || nSending) return;
    setNSending(true);
    setDispatchBanner(null);
    try {
      const res = await apiFetch<Rec>('/admin/notifications', {
        method: 'POST',
        body: JSON.stringify({
          title: nTitle.trim(),
          body: nBody.trim(),
          channel: nChannel,
          priority: nPriority,
          language: nLang,
          ctaTarget: nCta.trim() || undefined,
          targetSegmentJson: {
            plan: nPlan,
            ...(nUserEmail.trim() ? { userEmail: nUserEmail.trim().toLowerCase() } : {}),
            ...(nExpires ? { expiresAt: new Date(nExpires).toISOString() } : {}),
          },
          scheduledFor: !publishNow && nSchedule ? new Date(nSchedule).toISOString() : undefined,
          publishNow,
        }),
      }, token);
      setNTitle('');
      setNBody('');
      setNUserEmail('');
      setNSchedule('');
      setNExpires('');
      await onReload();
      handleDispatchFeedback(
        res,
        publishNow ? 'Notification published!' : nSchedule ? 'Notification scheduled.' : 'Notification saved as draft.',
      );
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setNSending(false);
    }
  };

  return (
    <div>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>Notification & Real FCM Push Center</h3>
          {deviceStats && (
            <span className="badge info">
              Active FCM Devices: {String(deviceStats.activeTotal ?? 0)} (Inactive: {String(deviceStats.inactiveTotal ?? 0)})
            </span>
          )}
        </div>
        {dispatchBanner && (
          <div
            className="panel"
            style={{
              marginBottom: 12,
              padding: 12,
              background: 'var(--surface-2)',
              borderColor: dispatchBanner.status === 'FAILED' ? 'var(--danger)' : 'var(--ok)',
            }}
          >
            <strong>
              FCM Dispatch ({String(dispatchBanner.status)}):
            </strong>{' '}
            Eligible Devices: {String(dispatchBanner.eligibleDevices ?? 0)} • Sent: {String(dispatchBanner.sentCount ?? 0)} • Failed:{' '}
            {String(dispatchBanner.failureCount ?? 0)} • Cleared Invalid Tokens: {String(dispatchBanner.deactivatedTokens ?? 0)}
            {Boolean(dispatchBanner.lastError) && (
              <div style={{ fontSize: 12, color: '#fca5a5', marginTop: 4 }}>Last error: {String(dispatchBanner.lastError)}</div>
            )}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitNotification(true);
          }}
        >
          <div className="form-grid" style={{ marginBottom: 10 }}>
            <label className="field"><span>Title</span><input required value={nTitle} onChange={(e) => setNTitle(e.target.value)} /></label>
            <label className="field"><span>Message Body</span><input required value={nBody} onChange={(e) => setNBody(e.target.value)} /></label>
            <label className="field"><span>Channel</span><select value={nChannel} onChange={(e) => setNChannel(e.target.value)}><option value="IN_APP">IN_APP</option><option value="ANNOUNCEMENT">ANNOUNCEMENT</option><option value="PUSH">PUSH (Real FCM Android)</option></select></label>
            <label className="field"><span>Priority</span><select value={nPriority} onChange={(e) => setNPriority(e.target.value)}><option value="NORMAL">NORMAL</option><option value="HIGH">HIGH</option><option value="URGENT">URGENT</option></select></label>
            <label className="field"><span>Language</span><select value={nLang} onChange={(e) => setNLang(e.target.value)}><option value="ALL">ALL</option><option value="en">English (en)</option><option value="hi">Hindi (hi)</option><option value="mr">Marathi (mr)</option></select></label>
            <label className="field"><span>Target Plan</span><select value={nPlan} onChange={(e) => setNPlan(e.target.value)}><option value="ALL">ALL PLANS</option><option value="FREE">FREE</option><option value="STARTER">STARTER</option><option value="PRO">PRO</option><option value="PREMIUM_AI">PREMIUM_AI</option></select></label>
            <label className="field"><span>Target Specific User Email (Optional)</span><input type="email" placeholder="owner@shop.com" value={nUserEmail} onChange={(e) => setNUserEmail(e.target.value)} /></label>
            <label className="field">
              <span>Tap Destination</span>
              <select value={nCta} onChange={(e) => setNCta(e.target.value)}>
                <option value="">Default (/notifications)</option>
                <option value="/notifications">/notifications (Inbox)</option>
                <option value="/new-bill">/new-bill (New Bill)</option>
                <option value="/khata">/khata (Udhar Khata)</option>
                <option value="/products">/products (Stock)</option>
                <option value="/reports">/reports (Reports)</option>
                <option value="/subscription">/subscription (Plans)</option>
                <option value="/support">/support (Help & Tickets)</option>
              </select>
            </label>
            <label className="field"><span>Schedule (Local Time)</span><input type="datetime-local" value={nSchedule} onChange={(e) => setNSchedule(e.target.value)} /></label>
            <label className="field"><span>Auto-Expire (Optional)</span><input type="datetime-local" value={nExpires} onChange={(e) => setNExpires(e.target.value)} /></label>
          </div>
          <div className="row" style={{ marginBottom: 14 }}>
            <button className="btn ghost" type="button" disabled={nSending} onClick={() => void submitNotification(false)}>
              {nSchedule ? 'Schedule' : 'Save Draft'}
            </button>
            <button className="btn" type="submit" disabled={nSending}><Send size={14} /> {nSending ? 'Sending...' : 'Send Now'}</button>
          </div>
        </form>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Title & Target</th><th>Channel / Priority</th><th>Lang</th><th>Status</th><th>Sent / Failed / Clicks</th><th>Actions</th></tr></thead>
            <tbody>
              {notifications.length === 0 ? (
                <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No notifications sent yet.</td></tr>
              ) : notifications.map((n) => {
                const seg = (n.targetSegmentJson ?? {}) as Rec;
                const failCnt = Number(n.failureCount ?? 0);
                return (
                  <tr key={String(n.id)}>
                    <td>
                      <strong>{String(n.title)}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{String(n.body)}</div>
                      {Boolean(seg.plan) && String(seg.plan) !== 'ALL' ? <span className="badge info">Plan: {String(seg.plan)}</span> : null}
                      {Boolean(seg.userEmail) ? <span className="badge info" style={{ marginLeft: 4 }}>User: {String(seg.userEmail)}</span> : null}
                      {Boolean(n.lastError) && (
                        <div style={{ fontSize: 11, color: '#fca5a5', marginTop: 2 }}>{String(n.lastError)}</div>
                      )}
                    </td>
                    <td>{String(n.channel)} • <span className={`badge ${n.priority === 'URGENT' ? 'off' : n.priority === 'HIGH' ? 'warn' : 'info'}`}>{String(n.priority)}</span></td>
                    <td>{String(n.language ?? 'ALL')}</td>
                    <td><span className={`badge ${n.status === 'PUBLISHED' ? '' : n.status === 'FAILED' ? 'off' : 'warn'}`}>{String(n.status)}</span></td>
                    <td>{String(n.sentCount ?? 0)} / {failCnt} / {String(n.clickCount ?? 0)}</td>
                    <td className="row">
                      {n.status !== 'PUBLISHED' && (
                        <button className="btn sm" onClick={async () => {
                          try {
                            const res = await apiFetch<Rec>(`/admin/notifications/${String(n.id)}/publish`, { method: 'POST' }, token);
                            await onReload();
                            handleDispatchFeedback(res, 'Notification published.');
                          } catch (err) {
                            onToast((err as Error).message);
                          }
                        }}>Publish</button>
                      )}
                      {n.channel === 'PUSH' && (
                        <button className="btn ghost sm" onClick={() => void loadDeliveries(String(n.id))}>Deliveries</button>
                      )}
                      {n.channel === 'PUSH' && (failCnt > 0 || n.status === 'FAILED') && (
                        <button className="btn sm" onClick={async () => {
                          try {
                            const res = await apiFetch<Rec>(`/admin/notifications/${String(n.id)}/retry`, { method: 'POST' }, token);
                            await onReload();
                            handleDispatchFeedback(res, 'Retry executed.');
                          } catch (err) {
                            onToast((err as Error).message);
                          }
                        }}>Retry</button>
                      )}
                      <button className="btn danger sm" onClick={() => onConfirm('Delete Notification', 'Delete this notification?', async () => {
                        await apiFetch(`/admin/notifications/${String(n.id)}`, { method: 'DELETE' }, token);
                        await onReload();
                      })}><Trash2 size={13} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {deliveryModalId && (
          <div className="panel" style={{ marginTop: 14, background: 'var(--surface-2)' }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <strong>Per-Device FCM Delivery Audit ({deliveryModalId.slice(-8)})</strong>
              <button className="btn ghost sm" onClick={() => setDeliveryModalId(null)}>Close</button>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Device</th><th>Token (Masked)</th><th>Status</th><th>Attempts</th><th>Error / Msg ID</th></tr></thead>
                <tbody>
                  {deliveryLogs.length === 0 ? (
                    <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>No device delivery records logged for this notification.</td></tr>
                  ) : deliveryLogs.map((dl) => {
                    const dev = dl.deviceToken as Rec | undefined;
                    return (
                      <tr key={String(dl.id)}>
                        <td>{String(dev?.deviceName || dev?.platform || 'Android')} ({String(dev?.language || 'en')})</td>
                        <td><code>{String(dl.tokenMasked)}</code></td>
                        <td><span className={`badge ${dl.status === 'SENT' ? '' : 'off'}`}>{String(dl.status)}</span></td>
                        <td>{String(dl.attemptCount ?? 1)}</td>
                        <td style={{ fontSize: 11.5 }}>{String(dl.errorCode || dl.errorMessage || dl.providerMessageId || '-')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <h3 className="section-title">Multi-Language CMS (Legal, Help, FAQ, Tutorials)</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch('/admin/cms', {
                method: 'POST',
                body: JSON.stringify({ slug: cSlug, category: cCat, language: cLang, title: cTitle, bodyMarkdown: cBody, isPublished: true }),
              }, token);
              await onReload();
              onToast(`Saved CMS article (${cSlug}/${cLang}).`);
            } catch (err) {
              onToast((err as Error).message);
            }
          }}
        >
          <div className="form-grid" style={{ marginBottom: 10 }}>
            <label className="field"><span>Slug</span><input required value={cSlug} onChange={(e) => setCSlug(e.target.value)} /></label>
            <label className="field"><span>Category</span><select value={cCat} onChange={(e) => setCCat(e.target.value)}>{['LEGAL', 'HELP', 'FAQ', 'TUTORIAL', 'ONBOARDING', 'PROMO'].map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="field"><span>Language</span><select value={cLang} onChange={(e) => setCLang(e.target.value)}><option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option></select></label>
            <label className="field"><span>Title</span><input required value={cTitle} onChange={(e) => setCTitle(e.target.value)} /></label>
          </div>
          <label className="field" style={{ marginBottom: 10 }}><span>Markdown Content</span><textarea rows={4} value={cBody} onChange={(e) => setCBody(e.target.value)} /></label>
          <button className="btn" type="submit">Publish Article</button>
        </form>

        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table>
            <thead><tr><th>Slug</th><th>Lang</th><th>Category</th><th>Title</th><th>Action</th></tr></thead>
            <tbody>
              {cmsArticles.length === 0 ? (
                <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>No CMS articles published yet.</td></tr>
              ) : cmsArticles.map((a) => (
                <tr key={String(a.id)}>
                  <td><code>{String(a.slug)}</code></td>
                  <td>{String(a.language)}</td>
                  <td>{String(a.category)}</td>
                  <td>{String(a.title)}</td>
                  <td className="row">
                    <button className="btn ghost sm" onClick={() => {
                      setCSlug(String(a.slug));
                      setCCat(String(a.category));
                      setCLang(String(a.language));
                      setCTitle(String(a.title));
                      setCBody(String(a.bodyMarkdown));
                    }}>Load</button>
                    <button className="btn danger sm" onClick={async () => {
                      await apiFetch(`/admin/cms/${String(a.id)}`, { method: 'DELETE' }, token);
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
  );
}

// ---------------------------------------------------------------------------
// 5. MEDIA LIBRARY (S3 PRESIGN)
// ---------------------------------------------------------------------------
export function MediaLibraryTab(props: OpsSharedProps) {
  const { token, mediaAssets, onReload, onToast, onConfirm } = props;
  const [category, setCategory] = useState('BANNER');
  const [uploading, setUploading] = useState(false);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await uploadMediaViaPresign(file, category, token, ['admin']);
      await onReload();
      onToast(`Uploaded ${file.name} to S3!`);
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
        <div>
          <h3 className="section-title" style={{ marginBottom: 2 }}>AWS S3 Media Library</h3>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Upload Logos, Banners, Ad Creatives & Backgrounds via private S3 presigned URLs</div>
        </div>
        <div className="row">
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ width: 150 }}>
            {['LOGO', 'BANNER', 'AD_CREATIVE', 'BACKGROUND', 'ICON', 'VIDEO', 'DOC'].map((c) => <option key={c}>{c}</option>)}
          </select>
          <label className="btn" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> {uploading ? 'Uploading...' : 'Upload Asset'}
            <input type="file" hidden disabled={uploading} onChange={(e) => void handleFile(e)} />
          </label>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>File</th><th>Category</th><th>Type</th><th>Size</th><th>Created</th><th>Actions</th></tr></thead>
          <tbody>
            {mediaAssets.map((m) => (
              <tr key={String(m.id)}>
                <td><strong>{String(m.fileName)}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{String(m.key)}</div></td>
                <td><span className="badge info">{String(m.category)}</span></td>
                <td>{String(m.contentType)}</td>
                <td>{Math.round(Number(m.sizeBytes ?? 0) / 1024)} KB</td>
                <td>{new Date(String(m.createdAt)).toLocaleDateString()}</td>
                <td className="row">
                  <button className="btn ghost sm" onClick={async () => {
                    const res = await apiFetch<{ downloadUrl: string }>(`/admin/media/${String(m.id)}/presign-download`, { method: 'POST' }, token);
                    window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
                  }}>Open Presigned URL</button>
                  <button className="btn danger sm" onClick={() => onConfirm('Delete Asset', `Delete ${String(m.fileName)} from library?`, async () => {
                    await apiFetch(`/admin/media/${String(m.id)}`, { method: 'DELETE' }, token);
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
// 6. RELEASES, WHATSAPP, SUPPORT, SECURITY & BACKUPS
// ---------------------------------------------------------------------------
export function OpsAndSecurityTab(props: OpsSharedProps & { subTab: 'releases' | 'whatsapp' | 'support' | 'security' | 'backups' }) {
  const { subTab, token, reloadSeq = 0, systemHealth = {}, appVersions, whatsapp, tickets, securitySummary, backupStatus, auditLogs, onReload, onToast, onConfirm } = props;
  const [minVer, setMinVer] = useState('8.0.0');
  const [latestVer, setLatestVer] = useState('8.0.0');
  const [forceUpdate, setForceUpdate] = useState(false);
  const [maintMode, setMaintMode] = useState(false);
  const [notes, setNotes] = useState('');

  // Support ticket triage state
  const [ticketStatusFilter, setTicketStatusFilter] = useState('');
  const [ticketQuery, setTicketQuery] = useState('');
  const [ticketPage, setTicketPage] = useState(1);
  const [pagedTickets, setPagedTickets] = useState<PagedResponse | null>(null);
  const [editingTicketId, setEditingTicketId] = useState<string | null>(null);
  const [tStatus, setTStatus] = useState('IN_PROGRESS');
  const [tAssign, setTAssign] = useState('');
  const [tReply, setTReply] = useState('');
  const [tNotes, setTNotes] = useState('');

  // Audit log filter + pagination state
  const [auditAction, setAuditAction] = useState('');
  const [auditEntity, setAuditEntity] = useState('');
  const [auditQuery, setAuditQuery] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [pagedAudits, setPagedAudits] = useState<PagedResponse | null>(null);

  // Diagnostics pagination + filter state
  const [diagFeature, setDiagFeature] = useState('');
  const [diagQuery, setDiagQuery] = useState('');
  const [diagPage, setDiagPage] = useState(1);
  const [pagedDiags, setPagedDiags] = useState<PagedResponse | null>(null);

  useEffect(() => {
    if (subTab !== 'support') return;
    const qs = new URLSearchParams({ page: String(ticketPage), limit: '25' });
    if (ticketStatusFilter) qs.set('status', ticketStatusFilter);
    if (ticketQuery.trim()) qs.set('search', ticketQuery.trim());
    void apiFetch<PagedResponse>(`/admin/support/tickets?${qs.toString()}`, {}, token).then(setPagedTickets).catch(() => {});
  }, [subTab, token, ticketPage, ticketStatusFilter, ticketQuery, reloadSeq]);

  useEffect(() => {
    if (subTab !== 'security') return;
    const qs = new URLSearchParams({ page: String(auditPage), limit: '25' });
    if (auditAction) qs.set('action', auditAction);
    if (auditEntity.trim()) qs.set('entityType', auditEntity.trim());
    if (auditQuery.trim()) qs.set('search', auditQuery.trim());
    void apiFetch<PagedResponse>(`/admin/audit-logs?${qs.toString()}`, {}, token).then(setPagedAudits).catch(() => {});
  }, [subTab, token, auditPage, auditAction, auditEntity, auditQuery, reloadSeq]);

  useEffect(() => {
    if (subTab !== 'backups') return;
    const qs = new URLSearchParams({ page: String(diagPage), limit: '25' });
    if (diagFeature.trim()) qs.set('feature', diagFeature.trim());
    if (diagQuery.trim()) qs.set('search', diagQuery.trim());
    void apiFetch<PagedResponse>(`/admin/diagnostics?${qs.toString()}`, {}, token).then(setPagedDiags).catch(() => {});
  }, [subTab, token, diagPage, diagFeature, diagQuery, reloadSeq]);

  if (subTab === 'releases') {
    return (
      <div className="panel">
        <h3 className="section-title">App Versions & Maintenance Control</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiFetch('/admin/app-versions/ANDROID', {
              method: 'PUT',
              body: JSON.stringify({ minVersion: minVer, latestVersion: latestVer, forceUpdate, maintenanceMode: maintMode, releaseNotes: notes }),
            }, token);
            await onReload();
            onToast('Android release config updated.');
          }}
          className="form-grid"
          style={{ marginBottom: 14 }}
        >
          <label className="field"><span>Min Supported Version</span><input value={minVer} onChange={(e) => setMinVer(e.target.value)} /></label>
          <label className="field"><span>Latest Version</span><input value={latestVer} onChange={(e) => setLatestVer(e.target.value)} /></label>
          <label className="field"><span>Force Update</span><select value={String(forceUpdate)} onChange={(e) => setForceUpdate(e.target.value === 'true')}><option value="false">No</option><option value="true">Yes</option></select></label>
          <label className="field"><span>Maintenance Mode</span><select value={String(maintMode)} onChange={(e) => setMaintMode(e.target.value === 'true')}><option value="false">No</option><option value="true">Yes</option></select></label>
          <label className="field"><span>Release Notes</span><input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          <div style={{ display: 'flex', alignItems: 'end' }}><button className="btn" type="submit">Update ANDROID</button></div>
        </form>
        <table>
          <thead><tr><th>Platform</th><th>Min</th><th>Latest</th><th>Force</th><th>Maintenance</th></tr></thead>
          <tbody>
            {appVersions.map((v) => (
              <tr key={String(v.id)}>
                <td><strong>{String(v.platform)}</strong></td><td>{String(v.minVersion)}</td><td>{String(v.latestVersion)}</td>
                <td>{String(v.forceUpdate)}</td><td>{String(v.maintenanceMode)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (subTab === 'whatsapp') {
    const configs = (whatsapp.configs as Rec[] | undefined) ?? [];
    const logs = (whatsapp.recentMessages as Rec[] | undefined) ?? (whatsapp.recentLogs as Rec[] | undefined) ?? [];
    return (
      <div>
        <div className="panel">
          <h3 className="section-title">WhatsApp Business Configs ({configs.length})</h3>
          <table>
            <thead><tr><th>Shop</th><th>WABA ID</th><th>Phone Number</th><th>Status</th></tr></thead>
            <tbody>
              {configs.map((c) => {
                const biz = c.business as Rec | undefined;
                return (
                  <tr key={String(c.id)}>
                    <td>{String(biz?.name ?? c.businessId)}</td>
                    <td>{String(c.wabaId ?? c.verifiedName ?? '-')}</td>
                    <td>{String(c.displayPhoneNumber || c.phoneNumberId || '-')}</td>
                    <td><span className={`badge ${c.connectionStatus === 'CONFIGURED' || c.isActive ? '' : 'off'}`}>{String(c.connectionStatus ?? (c.isActive ? 'ACTIVE' : 'OFF'))}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="panel">
          <h3 className="section-title">Recent Delivery Logs ({logs.length})</h3>
          <table>
            <thead><tr><th>Recipient</th><th>Template</th><th>Status</th><th>Time</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={String(l.id)}><td>{String(l.recipientPhone)}</td><td>{String(l.templateName ?? '-')}</td><td><span className="badge">{String(l.status)}</span></td><td>{new Date(String(l.createdAt)).toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (subTab === 'support') {
    const rows = pagedTickets?.items ?? tickets;
    return (
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>Support Tickets ({pagedTickets?.total ?? rows.length})</h3>
          <div className="row">
            <input placeholder="Search description, ref, staff..." value={ticketQuery} onChange={(e) => { setTicketQuery(e.target.value); setTicketPage(1); }} style={{ width: 220 }} />
            <select value={ticketStatusFilter} onChange={(e) => { setTicketStatusFilter(e.target.value); setTicketPage(1); }} style={{ width: 170 }}>
              <option value="">All Statuses</option>
              {['OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>

        {editingTicketId && (
          <div className="panel" style={{ background: 'var(--surface-2)', marginBottom: 14 }}>
            <h4 style={{ marginTop: 0, marginBottom: 10 }}>Reply, Assign & Internal Notes (ID: {editingTicketId.slice(-8)})</h4>
            <div className="form-grid" style={{ marginBottom: 10 }}>
              <label className="field">
                <span>Status</span>
                <select value={tStatus} onChange={(e) => setTStatus(e.target.value)}>
                  {['OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Assigned Staff</span>
                <input value={tAssign} onChange={(e) => setTAssign(e.target.value)} placeholder="ops@dukansathi.in" />
              </label>
            </div>
            <label className="field" style={{ marginBottom: 10 }}>
              <span>Admin Reply (Visible to Merchant)</span>
              <textarea rows={2} value={tReply} onChange={(e) => setTReply(e.target.value)} placeholder="Write clear reply sent to merchant app..." />
            </label>
            <label className="field" style={{ marginBottom: 10 }}>
              <span>Internal Notes (Staff Only — Stripped from Merchant API)</span>
              <textarea rows={2} value={tNotes} onChange={(e) => setTNotes(e.target.value)} placeholder="Private root-cause notes..." />
            </label>
            <div className="row">
              <button className="btn sm" onClick={async () => {
                await apiFetch(`/admin/support/tickets/${editingTicketId}`, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    status: tStatus,
                    assignedStaff: tAssign,
                    adminReply: tReply,
                    internalNotes: tNotes,
                  }),
                }, token);
                setEditingTicketId(null);
                await onReload();
                onToast('Support ticket updated & audited.');
              }}>Save Ticket Update</button>
              <button className="btn ghost sm" onClick={() => setEditingTicketId(null)}>Cancel</button>
            </div>
          </div>
        )}

        <div className="table-wrap">
          <table>
            <thead><tr><th>Shop & Problem</th><th>Category / Ref</th><th>Assigned</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>No support tickets match filter.</td></tr>
              ) : rows.map((t) => {
                const biz = t.business as Rec | undefined;
                return (
                  <tr key={String(t.id)}>
                    <td>
                      <strong>{String(biz?.name ?? t.customerName ?? 'Merchant')}</strong>
                      <div style={{ fontSize: 12.5 }}>{String(t.problemDescription ?? t.subject ?? '')}</div>
                      {Boolean(t.adminReply) && (
                        <div style={{ fontSize: 11.5, color: 'var(--ok)', marginTop: 3 }}>Reply: {String(t.adminReply)}</div>
                      )}
                      {Boolean(t.internalNotes) && (
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Internal: {String(t.internalNotes)}</div>
                      )}
                    </td>
                    <td>
                      <div><span className="badge info">{String(t.category ?? 'general')}</span></div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3 }}>{String(t.feature ?? '')} {t.errorRefId ? `• ${String(t.errorRefId)}` : ''}</div>
                    </td>
                    <td>{String(t.assignedStaff || '-')}</td>
                    <td><span className={`badge ${t.status === 'RESOLVED' || t.status === 'CLOSED' ? '' : 'warn'}`}>{String(t.status)}</span></td>
                    <td className="row">
                      <button className="btn ghost sm" onClick={() => {
                        setEditingTicketId(String(t.id));
                        setTStatus(String(t.status ?? 'IN_PROGRESS'));
                        setTAssign(String(t.assignedStaff ?? ''));
                        setTReply(String(t.adminReply ?? ''));
                        setTNotes(String(t.internalNotes ?? ''));
                      }}>Reply / Notes</button>
                      {t.status !== 'RESOLVED' && (
                        <button className="btn sm" onClick={async () => {
                          await apiFetch(`/admin/support/tickets/${String(t.id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'RESOLVED' }) }, token);
                          await onReload();
                        }}>Resolve</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pagedTickets && <ServerPager page={pagedTickets.page} totalPages={pagedTickets.totalPages} total={pagedTickets.total} onChange={setTicketPage} />}
      </div>
    );
  }

  if (subTab === 'backups') {
    const recCounts = (backupStatus.recordCounts as Rec | undefined) ?? {};
    const mediaBackups = (backupStatus.mediaBackupAssets as Rec[] | undefined) ?? [];
    const fallbackDiags = (systemHealth.recentDiagnostics as Rec[] | undefined) ?? [];
    const diagRows = pagedDiags?.items ?? fallbackDiags;
    return (
      <div>
        <div className="panel">
          <h3 className="section-title">Backup & Sync Infrastructure Status</h3>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 12 }}>{String(backupStatus.provider ?? 'AWS RDS PostgreSQL')}</div>
          <div className="grid">
            <div className="card"><div className="stat-label">S3 Media Storage</div><div className="stat-value" style={{ fontSize: 18 }}>{backupStatus.s3BucketConfigured ? 'CONFIGURED' : 'NOT SET'}</div></div>
            <div className="card"><div className="stat-label">Businesses / Sales</div><div className="stat-value">{String(recCounts.businesses ?? 0)} / {String(recCounts.sales ?? 0)}</div></div>
            <div className="card"><div className="stat-label">Customers / Products</div><div className="stat-value">{String(recCounts.customers ?? 0)} / {String(recCounts.products ?? 0)}</div></div>
            <div className="card"><div className="stat-label">Total Sync Ops</div><div className="stat-value">{String(recCounts.syncOperations ?? 0)}</div></div>
          </div>
        </div>

        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <h3 className="section-title" style={{ marginBottom: 0 }}>
              <AlertTriangle size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              App Error & Crash Diagnostics Console ({pagedDiags?.total ?? diagRows.length})
            </h3>
            <div className="row">
              <input placeholder="Filter feature (e.g. invoice)" value={diagFeature} onChange={(e) => { setDiagFeature(e.target.value); setDiagPage(1); }} style={{ width: 170 }} />
              <input placeholder="Search ERR ref or message..." value={diagQuery} onChange={(e) => { setDiagQuery(e.target.value); setDiagPage(1); }} style={{ width: 210 }} />
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Ref ID</th><th>App / Feature</th><th>Message</th><th>Device</th><th>Reported</th></tr></thead>
              <tbody>
                {diagRows.length === 0 ? (
                  <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>No error diagnostics logged.</td></tr>
                ) : diagRows.map((d) => (
                  <tr key={String(d.id)}>
                    <td><code>{String(d.refId)}</code></td>
                    <td>{String(d.appVersion || 'v8')} • <span className="badge info">{String(d.feature)}</span></td>
                    <td style={{ fontSize: 12, maxWidth: 340 }}>{String(d.internalMessage)}</td>
                    <td style={{ fontSize: 11.5 }}>{String(d.deviceInfo || '-')}</td>
                    <td style={{ fontSize: 11.5 }}>{new Date(String(d.createdAt)).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pagedDiags && <ServerPager page={pagedDiags.page} totalPages={pagedDiags.totalPages} total={pagedDiags.total} onChange={setDiagPage} />}
        </div>

        <div className="panel">
          <h3 className="section-title">Uploaded Media & Doc Backups ({mediaBackups.length})</h3>
          <table>
            <thead><tr><th>File</th><th>Category</th><th>Created</th></tr></thead>
            <tbody>
              {mediaBackups.length === 0 ? (
                <tr><td colSpan={3} style={{ color: 'var(--muted)' }}>Automated RDS daily snapshots enabled. No manual doc backup assets uploaded yet.</td></tr>
              ) : (
                mediaBackups.map((m) => (
                  <tr key={String(m.id)}><td>{String(m.fileName)}</td><td>{String(m.category)}</td><td>{new Date(String(m.createdAt)).toLocaleString()}</td></tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Security & Audit Logs
  const activeSessions = (securitySummary.activeSessions as Rec[] | undefined) ?? [];
  const auditRows = pagedAudits?.items ?? auditLogs;
  return (
    <div>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>
            <ShieldCheck size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Active Authenticated Sessions ({activeSessions.length})
          </h3>
          <button className="btn ghost sm" onClick={() => void downloadCsv('audit-logs', token)}><Download size={14} /> Export Audit Logs</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>User</th><th>Device</th><th>Expires</th><th>Action</th></tr></thead>
            <tbody>
              {activeSessions.map((s) => {
                const u = s.user as Rec | undefined;
                return (
                  <tr key={String(s.id)}>
                    <td>{String(u?.email ?? u?.displayName ?? s.userId)}</td>
                    <td>{String(s.deviceName ?? s.userAgent ?? 'Mobile/Web')}</td>
                    <td>{new Date(String(s.expiresAt)).toLocaleString()}</td>
                    <td>
                      <button className="btn danger sm" onClick={() => onConfirm('Revoke Session', 'Terminate this session token immediately?', async () => {
                        await apiFetch(`/admin/security/sessions/${String(s.id)}/revoke`, { method: 'POST' }, token);
                        await onReload();
                        onToast('Session revoked.');
                      })}><Lock size={13} /> Revoke</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 className="section-title" style={{ marginBottom: 0 }}>Audit Logs ({pagedAudits?.total ?? auditRows.length})</h3>
          <div className="row">
            <select value={auditAction} onChange={(e) => { setAuditAction(e.target.value); setAuditPage(1); }} style={{ width: 130 }}>
              <option value="">All Actions</option>
              {['CREATE', 'UPDATE', 'DELETE', 'CANCEL', 'LOGIN', 'AI_ACTION'].map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <input placeholder="Entity (e.g. SupportTicket)" value={auditEntity} onChange={(e) => { setAuditEntity(e.target.value); setAuditPage(1); }} style={{ width: 160 }} />
            <input placeholder="Search actor email / entity ID..." value={auditQuery} onChange={(e) => { setAuditQuery(e.target.value); setAuditPage(1); }} style={{ width: 190 }} />
            <button className="btn ghost sm" onClick={() => void onReload()}><RefreshCw size={13} /> Refresh</button>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>
              {auditRows.map((l) => {
                const u = l.user as Rec | undefined;
                return (
                  <tr key={String(l.id)}>
                    <td>{new Date(String(l.createdAt)).toLocaleString()}</td>
                    <td>{String(u?.email ?? u?.displayName ?? l.userId ?? 'system')}</td>
                    <td><span className="badge info">{String(l.action)}</span></td>
                    <td>{String(l.entityType)}</td>
                    <td style={{ fontSize: 11.5, maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {JSON.stringify(l.after ?? {})}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pagedAudits && <ServerPager page={pagedAudits.page} totalPages={pagedAudits.totalPages} total={pagedAudits.total} onChange={setAuditPage} />}
      </div>
    </div>
  );
}
