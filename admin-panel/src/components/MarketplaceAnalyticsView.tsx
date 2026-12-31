import { Award, BarChart3, Gavel, TrendingUp } from 'lucide-react';

type Rec = Record<string, any>;

interface Props {
  dashboard: Rec;
  charts: Rec | null;
}

export function MarketplaceAnalyticsView({ dashboard, charts }: Props) {
  const totals = (charts?.totals ?? {}) as Rec;
  const cityPerf = (charts?.cityEngagementChart ?? []) as Rec[];
  const revenueChart = (charts?.revenueChart ?? []) as Rec[];
  const recentBids = (charts?.recentBidActivity ?? []) as Rec[];

  const maxImp = Math.max(1, ...cityPerf.map((c) => Number(c.impressions ?? 0) + Number(c.clicks ?? 0) * 4));
  const maxRev = Math.max(1, ...revenueChart.map((r) => Number(r.revenue ?? 0)));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Executive KPI Cards */}
      <div className="grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
        {[
          ['Total States', totals.totalStates ?? 0, 'Active Indian state seeds'],
          ['Cities Covered', dashboard.totalCities ?? 0, 'Normalized city auctions'],
          ['Registered Shops', totals.registeredUsers ?? 0, 'Active platform merchants'],
          ['Active Advertisers', dashboard.totalAdvertisers ?? 0, 'Distinct bidding shops'],
          ['Scheduled / Live Auctions', `${totals.scheduledAuctions ?? 0} / ${dashboard.activeAuctions ?? 0}`, 'Scheduled vs Live'],
          ['Total Slots / Filled', `${dashboard.totalSlots ?? 0} / ${dashboard.occupiedSlots ?? 0}`, `Free: ${dashboard.availableSlots ?? 0}`],
          ['Auction Revenue', `₹${Number(dashboard.collectedRevenue ?? 0).toLocaleString('en-IN')}`, 'Verified Razorpay + UPI'],
          ['Refunded / Pending', `₹${Number(totals.refundedAmount ?? 0).toLocaleString('en-IN')} / ${dashboard.pendingRefunds ?? 0}`, 'Processed vs pending queue'],
        ].map(([k, v, sub]) => (
          <div key={String(k)} className="card">
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{k}</div>
            <div style={{ fontSize: 24, fontWeight: 700, margin: '6px 0' }}>{v}</div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{sub}</div>
          </div>
        ))}
      </div>

      {/* Visual Bar Charts */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <div className="card">
          <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BarChart3 size={16} /> City Participation & Ad Engagement
          </h3>
          {cityPerf.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>No city engagement data yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {cityPerf.slice(0, 8).map((c) => {
                const score = Number(c.impressions ?? 0) + Number(c.clicks ?? 0) * 4;
                const pct = Math.max(4, Math.round((score / maxImp) * 100));
                return (
                  <div key={c.normalizedGeoKey || c.city}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                      <strong>
                        {c.city} ({c.adsCount} ads)
                      </strong>
                      <span style={{ color: 'var(--muted)' }}>
                        {c.impressions} views • {c.clicks} clicks • {c.likes ?? 0} likes
                      </span>
                    </div>
                    <div style={{ height: 10, borderRadius: 99, background: 'var(--bg)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          borderRadius: 99,
                          background: 'linear-gradient(90deg, #6D28D9, #10B981)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <TrendingUp size={16} /> Auction Revenue Breakdown
          </h3>
          {revenueChart.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>No verified auction payments recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {revenueChart.slice(0, 8).map((r) => {
                const pct = Math.max(6, Math.round((Number(r.revenue ?? 0) / maxRev) * 100));
                return (
                  <div key={r.auctionId}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                      <strong>{r.auctionTitle}</strong>
                      <span>
                        ₹{Number(r.revenue ?? 0).toLocaleString('en-IN')} ({r.paidCount} paid)
                      </span>
                    </div>
                    <div style={{ height: 10, borderRadius: 99, background: 'var(--bg)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          borderRadius: 99,
                          background: 'linear-gradient(90deg, #F59E0B, #059669)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Live Recent Bid Activity */}
      <div className="card">
        <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Gavel size={16} /> Live Recent Bidding Activity ({recentBids.length})
        </h3>
        {recentBids.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>No bids recorded yet.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Seq</th>
                  <th>Shop / Ad</th>
                  <th>City</th>
                  <th>Bid ₹</th>
                  <th>Rank at Placement</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {recentBids.slice(0, 10).map((b) => (
                  <tr key={b.id}>
                    <td>#{b.serverSequence}</td>
                    <td>
                      <strong>{b.ad?.businessName ?? 'Shop'}</strong> — {b.ad?.title ?? ''}
                    </td>
                    <td>{b.ad?.city ?? ''}</td>
                    <td>
                      <strong>₹{Number(b.amount ?? 0).toLocaleString('en-IN')}</strong>
                    </td>
                    <td>
                      <span className={`badge ${(b.rankAtPlacement ?? 99) <= 5 ? 'success' : ''}`}>
                        {b.rankAtPlacement ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            {b.rankAtPlacement <= 5 && <Award size={12} />} Rank #{b.rankAtPlacement}
                          </span>
                        ) : (
                          '—'
                        )}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--muted)' }}>{new Date(b.serverTimestamp).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
