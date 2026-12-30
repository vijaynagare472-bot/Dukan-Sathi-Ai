import React from 'react';

export interface PreviewProps {
  themeTokens: Record<string, unknown>;
  remoteConfig: Record<string, unknown>;
  banners?: Array<Record<string, unknown>>;
  activePage?: Record<string, unknown> | null;
  adSample?: Record<string, unknown> | null;
}

export function PhonePreview({ themeTokens, remoteConfig, banners = [], activePage, adSample }: PreviewProps) {
  const primary = String(themeTokens.primaryColor ?? '#0F766E');
  const bg = String(themeTokens.backgroundColor ?? '#FFFFFF');
  const cardBg = String(themeTokens.cardColor ?? '#FFFFFF');
  const textPrimary = String(themeTokens.textPrimaryColor ?? '#111827');
  const textMuted = String(themeTokens.textMutedColor ?? '#6B7280');
  const radius = Number(themeTokens.cardRadius ?? 18);
  const screens = (remoteConfig.screens ?? {}) as Record<string, Record<string, unknown>>;
  const home = screens.home ?? {};
  const nav = (remoteConfig.navigation ?? {}) as Record<string, unknown>;
  const bottomNav = Array.isArray(nav.bottomNav) ? (nav.bottomNav as Array<Record<string, unknown>>) : [];
  const killSwitch = Boolean(remoteConfig.globalKillSwitch);

  if (activePage) {
    const sections = Array.isArray(activePage.sectionsJson) ? (activePage.sectionsJson as Array<Record<string, unknown>>) : [];
    return (
      <div className="phone-frame" style={{ background: bg, color: textPrimary }}>
        <div style={{ background: primary, color: '#fff', padding: '18px 16px 14px' }}>
          <div style={{ fontSize: 11, opacity: 0.85 }}>/{String(activePage.slug ?? 'page')}</div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{String(activePage.title ?? 'Dynamic Page')}</div>
          {activePage.subtitle ? <div style={{ fontSize: 12, opacity: 0.9 }}>{String(activePage.subtitle)}</div> : null}
        </div>
        <div style={{ padding: 14, flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {sections.length === 0 && <div style={{ color: textMuted, fontSize: 13 }}>Add sections on the left to preview this dynamic page.</div>}
          {sections.map((s, idx) => {
            const type = String(s.type ?? 'text');
            if (type === 'hero') {
              return (
                <div key={idx} style={{ background: `linear-gradient(135deg, ${primary}, #1D4ED8)`, color: '#fff', borderRadius: radius, padding: 14 }}>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{String(s.title ?? 'Hero Banner')}</div>
                  <div style={{ fontSize: 12, opacity: 0.9, marginTop: 4 }}>{String(s.body ?? '')}</div>
                </div>
              );
            }
            if (type === 'image' && s.imageUrl) {
              return <img key={idx} src={String(s.imageUrl)} alt="" style={{ width: '100%', height: 115, objectFit: 'cover', borderRadius: radius }} />;
            }
            if (type === 'button') {
              return (
                <div key={idx} style={{ background: primary, color: '#fff', textAlign: 'center', padding: '10px 12px', borderRadius: 12, fontWeight: 700, fontSize: 13 }}>
                  {String(s.label ?? s.title ?? 'Action Button')}
                </div>
              );
            }
            return (
              <div key={idx} style={{ background: cardBg, border: '1px solid #e2e8f0', borderRadius: radius, padding: 12 }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: primary, textTransform: 'uppercase' }}>{type}</div>
                <div style={{ fontWeight: 700, fontSize: 13.5, marginTop: 2 }}>{String(s.title ?? 'Section')}</div>
                {s.body ? <div style={{ fontSize: 12, color: textMuted, marginTop: 3 }}>{String(s.body)}</div> : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="phone-frame" style={{ background: bg, color: textPrimary }}>
      <div
        style={{
          background: primary,
          color: '#fff',
          padding: '18px 16px 18px',
          borderBottomLeftRadius: 24,
          borderBottomRightRadius: 24,
        }}
      >
        <div style={{ fontSize: 11, opacity: 0.85 }}>{String(home.subtitle ?? 'Smart Billing & Khata')}</div>
        <div style={{ fontSize: 19, fontWeight: 800, marginTop: 2 }}>{String(home.title ?? 'Dukan Sathi')}</div>
        <div style={{ fontSize: 28, fontWeight: 900, marginTop: 10 }}>₹12,450</div>
        <div style={{ fontSize: 11, opacity: 0.8 }}>Today's sales preview</div>
      </div>

      <div style={{ padding: 12, flex: 1, display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' }}>
        {killSwitch && (
          <div style={{ background: '#FEF3C7', color: '#92400E', padding: '8px 10px', borderRadius: 10, fontSize: 11.5, fontWeight: 700 }}>
            Maintenance: {String(remoteConfig.killSwitchMessage ?? '')}
          </div>
        )}
        {home.announcement ? (
          <div style={{ background: '#E0F2FE', color: '#075985', padding: '8px 10px', borderRadius: 10, fontSize: 11.5, fontWeight: 600 }}>
            {String(home.announcement)}
          </div>
        ) : null}

        {banners.length > 0 ? (
          <div
            style={{
              background: 'linear-gradient(135deg,#0F766E,#14B8A6)',
              color: '#fff',
              borderRadius: 22,
              overflow: 'hidden',
              aspectRatio: '2.6667',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {banners[0].imageUrl ? (
              <img
                src={String(banners[0].imageUrl)}
                alt={String(banners[0].title ?? '')}
                style={{ width: '100%', height: '100%', objectFit: String(banners[0].fitMode ?? 'CONTAIN') === 'COVER' ? 'cover' : 'contain' }}
              />
            ) : (
              <div style={{ padding: 12 }}>
                <div style={{ fontSize: 10, fontWeight: 700 }}>{String(banners[0].type ?? 'PROMO')}</div>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{String(banners[0].title ?? '')}</div>
                <div style={{ fontSize: 11.5, opacity: 0.9 }}>{String(banners[0].body ?? '')}</div>
              </div>
            )}
          </div>
        ) : null}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div style={{ background: cardBg, border: '1px solid #e2e8f0', borderRadius: radius, padding: 10 }}>
            <div style={{ fontSize: 11, color: textMuted }}>Udhar Due</div>
            <div style={{ fontWeight: 800, color: '#D64545', fontSize: 16 }}>₹4,200</div>
          </div>
          <div style={{ background: cardBg, border: '1px solid #e2e8f0', borderRadius: radius, padding: 10 }}>
            <div style={{ fontSize: 11, color: textMuted }}>Low Stock</div>
            <div style={{ fontWeight: 800, color: '#1B9E5A', fontSize: 16 }}>3 items</div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {['New Bill', 'Khata', 'Expenses', 'History', 'Staff', 'Reports'].map((lbl) => (
            <div key={lbl} style={{ background: cardBg, border: '1px solid #e2e8f0', borderRadius: radius - 4, padding: '12px 6px', textAlign: 'center', fontSize: 11, fontWeight: 700 }}>
              {lbl}
            </div>
          ))}
        </div>
      </div>

      <div style={{ borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-around', padding: '8px 4px', background: '#fff' }}>
        {bottomNav.filter((b) => b.visible !== false).slice(0, 5).map((b) => (
          <div key={String(b.key)} style={{ fontSize: 10.5, fontWeight: 700, color: b.key === 'home' ? primary : textMuted }}>
            {String(b.labelEn ?? b.key)}
          </div>
        ))}
      </div>
    </div>
  );
}
