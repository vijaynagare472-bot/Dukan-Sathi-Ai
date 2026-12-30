import React, { useMemo, useState } from 'react';
import { History, RotateCcw, Sparkles, Upload } from 'lucide-react';
import { apiFetch, uploadAdminMediaFile } from '../api';
import { Rec } from './StudioTabs';

interface DynamicIconsTabProps {
  token: string;
  icons: Rec[];
  globalAnimatedIconsEnabled: boolean;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}

export function DynamicIconsTab(props: DynamicIconsTabProps) {
  const { token, icons, globalAnimatedIconsEnabled, onReload, onToast, onConfirm } = props;
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [historyKey, setHistoryKey] = useState<string | null>(null);
  const [historyRows, setHistoryRows] = useState<Rec[]>([]);

  const selectedIcon = useMemo(
    () => icons.find((ic) => String(ic.iconKey) === selectedKey) ?? null,
    [icons, selectedKey],
  );

  const [widthDp, setWidthDp] = useState('32');
  const [heightDp, setHeightDp] = useState('32');
  const [animationSpeed, setAnimationSpeed] = useState('1.0');
  const [displayMode, setDisplayMode] = useState('CONTAIN');
  const [animationEnabled, setAnimationEnabled] = useState(true);
  const [mediaUrlInput, setMediaUrlInput] = useState('');

  const filteredIcons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return icons.filter((ic) => {
      if (groupFilter !== 'ALL' && String(ic.groupName) !== groupFilter) return false;
      if (!q) return true;
      return (
        String(ic.label ?? '').toLowerCase().includes(q) ||
        String(ic.iconKey ?? '').toLowerCase().includes(q) ||
        String(ic.defaultIconName ?? '').toLowerCase().includes(q)
      );
    });
  }, [icons, search, groupFilter]);

  const selectForEdit = (ic: Rec) => {
    setSelectedKey(String(ic.iconKey));
    setWidthDp(String(ic.widthDp ?? 32));
    setHeightDp(String(ic.heightDp ?? 32));
    setAnimationSpeed(String(ic.animationSpeed ?? 1.0));
    setDisplayMode(String(ic.displayMode ?? 'CONTAIN'));
    setAnimationEnabled(ic.animationEnabled !== false);
    setMediaUrlInput(String(ic.mediaUrl ?? ''));
  };

  const handleUploadIcon = async (iconKey: string, file: File) => {
    const mime = (file.type || '').toLowerCase();
    const ext = file.name.toLowerCase();
    if (!['image/png', 'image/webp', 'image/gif'].includes(mime) && !/\.(png|webp|gif)$/.test(ext)) {
      onToast('Icons support PNG, Animated WebP, or Animated GIF only.');
      return;
    }
    setUploadingKey(iconKey);
    setUploadPct(0);
    try {
      const uploaded = await uploadAdminMediaFile(file, 'ICON', token, setUploadPct, ['dynamic-icon', iconKey]);
      const mediaType = uploaded.contentType === 'image/gif' ? 'GIF' : uploaded.contentType === 'image/webp' ? 'WEBP' : 'PNG';
      await apiFetch(
        `/admin/icons/${iconKey}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            assetId: uploaded.id,
            mediaUrl: uploaded.publicUrl,
            mediaType,
            sizeBytes: uploaded.sizeBytes,
            animationEnabled: true,
            isActive: true,
            note: `Uploaded ${file.name} (${Math.round(uploaded.sizeBytes / 1024)} KB)`,
          }),
        },
        token,
      );
      await onReload();
      if (uploaded.sizeWarning) {
        onToast(`Icon updated! Warning: ${uploaded.sizeWarning}`);
      } else {
        onToast(`Updated dynamic icon "${iconKey}"!`);
      }
      if (selectedKey === iconKey) {
        setMediaUrlInput(uploaded.publicUrl);
      }
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setUploadingKey(null);
      setUploadPct(0);
    }
  };

  const openHistory = async (iconKey: string) => {
    setHistoryKey(iconKey);
    try {
      const rows = await apiFetch<Rec[]>(`/admin/icons/${iconKey}/history`, {}, token);
      setHistoryRows(rows);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const saveIconSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKey) return;
    try {
      const cleanUrl = mediaUrlInput.trim();
      const guessedType = cleanUrl
        ? cleanUrl.toLowerCase().includes('.gif')
          ? 'GIF'
          : cleanUrl.toLowerCase().includes('.webp')
            ? 'WEBP'
            : 'PNG'
        : 'DEFAULT';
      await apiFetch(
        `/admin/icons/${selectedKey}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            mediaUrl: cleanUrl,
            mediaType: guessedType,
            widthDp: Number(widthDp || 32),
            heightDp: Number(heightDp || 32),
            animationSpeed: Number(animationSpeed || 1.0),
            displayMode,
            animationEnabled,
            note: 'Updated display settings from Dynamic Icon Manager',
          }),
        },
        token,
      );
      await onReload();
      onToast(`Saved settings for ${selectedKey}`);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  return (
    <div>
      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 className="section-title" style={{ marginBottom: 2 }}>
              <Sparkles size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Dynamic GIF Icon Manager ({icons.length} App Feature Slots)
            </h3>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Replace navigation, Home tile & module icons with PNG, Animated WebP, or Animated GIFs live without APK rebuild.
              Recommended GIF size &le; 250 KB. Functional controls (Back/Close/Save) stay native.
            </div>
          </div>
          <div className="row">
            <button
              className={`btn ${globalAnimatedIconsEnabled ? 'danger' : ''}`}
              onClick={async () => {
                await apiFetch('/admin/icons/global-animation', {
                  method: 'POST',
                  body: JSON.stringify({ enabled: !globalAnimatedIconsEnabled }),
                }, token);
                await onReload();
                onToast(`Global GIF icon animations ${!globalAnimatedIconsEnabled ? 'enabled' : 'disabled'}.`);
              }}
            >
              {globalAnimatedIconsEnabled ? 'Disable All GIF Animations' : 'Enable Global GIF Animations'}
            </button>
          </div>
        </div>
      </div>

      <div className={selectedIcon ? 'split-studio' : undefined}>
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <input
              placeholder="Search icons by name or key..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: 250 }}
            />
            <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} style={{ width: 170 }}>
              <option value="ALL">All Groups</option>
              <option value="BOTTOM_NAV">Bottom Navigation</option>
              <option value="QUICK_ACTION">Home Quick Actions</option>
              <option value="MORE_MODULE">More & Settings</option>
              <option value="HEADER">Header Icons</option>
            </select>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Preview</th>
                  <th>Feature Icon</th>
                  <th>Group</th>
                  <th>Format / Size</th>
                  <th>Animation</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredIcons.map((ic) => {
                  const key = String(ic.iconKey);
                  const url = String(ic.mediaUrl ?? '');
                  const type = String(ic.mediaType ?? 'DEFAULT');
                  const kb = Math.round(Number(ic.sizeBytes ?? 0) / 1024);
                  const isHeavy = type === 'GIF' && kb > 250;
                  const animOn = ic.animationEnabled !== false && globalAnimatedIconsEnabled;
                  return (
                    <tr key={key}>
                      <td>
                        <div
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: ic.displayMode === 'CIRCLE' ? '50%' : 12,
                            background: 'var(--surface-2)',
                            border: '1px solid var(--border)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            overflow: 'hidden',
                          }}
                        >
                          {url && type !== 'DEFAULT' ? (
                            <img
                              src={url}
                              alt={key}
                              style={{
                                width: Math.min(40, Number(ic.widthDp ?? 30)),
                                height: Math.min(40, Number(ic.heightDp ?? 30)),
                                objectFit: ic.displayMode === 'COVER' ? 'cover' : 'contain',
                                filter: animOn ? undefined : 'grayscale(0.15)',
                              }}
                            />
                          ) : (
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)' }}>
                              {String(ic.defaultIconName)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <strong>{String(ic.label)}</strong>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          <code>{key}</code> • v{String(ic.version ?? 1)}
                        </div>
                        {isHeavy && (
                          <div style={{ fontSize: 11, color: 'var(--amber)' }}>
                            Large GIF ({kb} KB) — keep under 250 KB for fast mobile performance
                          </div>
                        )}
                      </td>
                      <td><span className="badge info">{String(ic.groupName)}</span></td>
                      <td>
                        <div>{type}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {Number(ic.widthDp ?? 28)}×{Number(ic.heightDp ?? 28)}dp {kb > 0 ? `• ${kb} KB` : ''}
                        </div>
                      </td>
                      <td>
                        {type === 'DEFAULT' ? (
                          <span style={{ color: 'var(--muted)', fontSize: 12 }}>Native Icon</span>
                        ) : (
                          <button
                            className={`badge ${ic.animationEnabled !== false ? '' : 'warn'}`}
                            style={{ cursor: 'pointer', border: 0 }}
                            onClick={async () => {
                              await apiFetch(
                                `/admin/icons/${key}`,
                                {
                                  method: 'PUT',
                                  body: JSON.stringify({
                                    animationEnabled: !(ic.animationEnabled !== false),
                                    note: `Toggled animation`,
                                  }),
                                },
                                token,
                              );
                              await onReload();
                            }}
                          >
                            {ic.animationEnabled !== false ? 'ANIMATE ON' : 'STATIC ONLY'}
                          </button>
                        )}
                      </td>
                      <td className="row" style={{ flexWrap: 'wrap' }}>
                        <label className="btn sm" style={{ cursor: 'pointer' }}>
                          <Upload size={13} /> {uploadingKey === key ? `${uploadPct}%` : 'Upload GIF/PNG'}
                          <input
                            type="file"
                            hidden
                            accept=".png,.webp,.gif,image/png,image/webp,image/gif"
                            disabled={uploadingKey === key}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleUploadIcon(key, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button className="btn ghost sm" onClick={() => selectForEdit(ic)}>Customize</button>
                        <button className="btn ghost sm" onClick={() => void openHistory(key)} title="History">
                          <History size={13} />
                        </button>
                        {type !== 'DEFAULT' && (
                          <button
                            className="btn ghost sm"
                            title="Restore original app icon"
                            onClick={() => onConfirm('Restore Original Icon', `Restore "${String(ic.label)}" back to original built-in Material icon?`, async () => {
                              await apiFetch(`/admin/icons/${key}/restore`, { method: 'POST' }, token);
                              await onReload();
                              onToast('Original icon restored.');
                            })}
                          >
                            <RotateCcw size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {selectedIcon && (
          <div className="panel" style={{ alignSelf: 'start' }}>
            <h3 className="section-title">Customize: {String(selectedIcon.label)}</h3>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 16,
                padding: 14,
                background: 'var(--surface-2)',
                borderRadius: 12,
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: displayMode === 'CIRCLE' ? '50%' : 16,
                  background: '#ffffff',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                {mediaUrlInput.trim() ? (
                  <img
                    src={mediaUrlInput.trim()}
                    alt="Icon preview"
                    style={{
                      width: Math.min(56, Number(widthDp || 32)),
                      height: Math.min(56, Number(heightDp || 32)),
                      objectFit: displayMode === 'COVER' ? 'cover' : 'contain',
                    }}
                  />
                ) : (
                  <span style={{ color: '#0F766E', fontSize: 12, fontWeight: 700 }}>{String(selectedIcon.defaultIconName)}</span>
                )}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                <div><strong>Key:</strong> <code>{selectedKey}</code></div>
                <div><strong>Size:</strong> {widthDp}×{heightDp} dp</div>
                <div><strong>Animation:</strong> {animationEnabled && globalAnimatedIconsEnabled ? `On (${animationSpeed}x)` : 'Static Frame'}</div>
              </div>
            </div>

            <form onSubmit={saveIconSettings} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="field">
                <span>Custom Icon URL (HTTPS PNG/WebP/GIF)</span>
                <input value={mediaUrlInput} onChange={(e) => setMediaUrlInput(e.target.value)} placeholder="https://..." />
              </label>
              <div className="row">
                <label className="field" style={{ flex: 1 }}>
                  <span>Width (dp)</span>
                  <input type="number" min={16} max={96} value={widthDp} onChange={(e) => setWidthDp(e.target.value)} />
                </label>
                <label className="field" style={{ flex: 1 }}>
                  <span>Height (dp)</span>
                  <input type="number" min={16} max={96} value={heightDp} onChange={(e) => setHeightDp(e.target.value)} />
                </label>
              </div>
              <div className="row">
                <label className="field" style={{ flex: 1 }}>
                  <span>Display Mode</span>
                  <select value={displayMode} onChange={(e) => setDisplayMode(e.target.value)}>
                    <option value="CONTAIN">CONTAIN</option>
                    <option value="COVER">COVER</option>
                    <option value="CIRCLE">CIRCLE</option>
                  </select>
                </label>
                <label className="field" style={{ flex: 1 }}>
                  <span>Anim Speed</span>
                  <input type="number" step="0.25" min={0.25} max={3} value={animationSpeed} onChange={(e) => setAnimationSpeed(e.target.value)} />
                </label>
              </div>
              <label className="row" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input type="checkbox" checked={animationEnabled} onChange={(e) => setAnimationEnabled(e.target.checked)} />
                <span>Enable GIF / WebP animation for this icon</span>
              </label>
              <div className="row">
                <button className="btn" type="submit">Save Icon</button>
                <button className="btn ghost" type="button" onClick={() => setSelectedKey(null)}>Close</button>
              </div>
            </form>
          </div>
        )}
      </div>

      {historyKey && (
        <div className="modal-backdrop" onClick={() => setHistoryKey(null)}>
          <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Icon History: {historyKey}</h3>
              <button className="btn ghost sm" onClick={() => setHistoryKey(null)}>Close</button>
            </div>
            <table>
              <thead><tr><th>Ver</th><th>Type</th><th>Mode</th><th>Anim</th><th>Note</th><th>Date</th></tr></thead>
              <tbody>
                {historyRows.length === 0 ? (
                  <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No changes recorded yet.</td></tr>
                ) : historyRows.map((h) => (
                  <tr key={String(h.id)}>
                    <td>v{String(h.version)}</td>
                    <td>{String(h.mediaType)}</td>
                    <td>{String(h.displayMode)}</td>
                    <td>{h.animationEnabled ? 'ON' : 'OFF'}</td>
                    <td>{String(h.note)}</td>
                    <td>{new Date(String(h.createdAt)).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
