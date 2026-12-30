import React, { useMemo, useState } from 'react';
import { History, Plus, RotateCcw, Scissors, Sparkles, Upload } from 'lucide-react';
import { apiFetch, uploadAdminMediaFile } from '../api';
import { AdjustedIconResult, IconAnalysis, analyzeIconFile, defaultDpForGroup } from '../utils/iconResizer';
import { IconResizerModal } from './IconResizerModal';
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

  const [widthDp, setWidthDp] = useState('56');
  const [heightDp, setHeightDp] = useState('56');
  const [animationSpeed, setAnimationSpeed] = useState('1.0');
  const [displayMode, setDisplayMode] = useState('CONTAIN');
  const [animationEnabled, setAnimationEnabled] = useState(true);
  const [mediaUrlInput, setMediaUrlInput] = useState('');

  // Smart Auto-Trim & Square Resizer state for icons
  const [pendingResizer, setPendingResizer] = useState<{
    iconKey: string;
    label: string;
    groupName: string;
    file: File;
    analysis: IconAnalysis;
  } | null>(null);

  // Add New Custom Icon Slot state (for future app options/buttons/pages)
  const [addSlotOpen, setAddSlotOpen] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newGroup, setNewGroup] = useState<'QUICK_ACTION' | 'MORE_MODULE' | 'HEADER' | 'BOTTOM_NAV'>('QUICK_ACTION');
  const [newFallbackIcon, setNewFallbackIcon] = useState('auto_awesome');
  const [creatingSlot, setCreatingSlot] = useState(false);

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
    const grp = String(ic.groupName ?? 'QUICK_ACTION');
    const slotDp = defaultDpForGroup(grp);
    setSelectedKey(String(ic.iconKey));
    setWidthDp(String(Number(ic.widthDp ?? slotDp)));
    setHeightDp(String(Number(ic.heightDp ?? slotDp)));
    setAnimationSpeed(String(ic.animationSpeed ?? 1.0));
    setDisplayMode(String(ic.displayMode ?? 'CONTAIN'));
    setAnimationEnabled(ic.animationEnabled !== false);
    setMediaUrlInput(String(ic.mediaUrl ?? ''));
  };

  const openIconResizerForFile = async (ic: Rec, file: File) => {
    const iconKey = String(ic.iconKey);
    const groupName = String(ic.groupName ?? 'QUICK_ACTION');
    const analysis = await analyzeIconFile(file, groupName);
    if (!analysis.valid) {
      onToast(analysis.error || 'Unsupported icon file.');
      return;
    }
    setPendingResizer({
      iconKey,
      label: String(ic.label ?? iconKey),
      groupName,
      file,
      analysis,
    });
  };

  const smartFixExistingIcon = async (ic: Rec) => {
    const url = String(ic.mediaUrl ?? '').trim();
    if (!url) return;
    const key = String(ic.iconKey);
    setUploadingKey(key);
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Could not fetch current icon (${resp.status})`);
      const blob = await resp.blob();
      const ext = blob.type.includes('gif') ? 'gif' : blob.type.includes('webp') ? 'webp' : 'png';
      const file = new File([blob], `${key}.${ext}`, { type: blob.type || `image/${ext}` });
      await openIconResizerForFile(ic, file);
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setUploadingKey(null);
    }
  };

  const confirmUploadIcon = async (res: AdjustedIconResult) => {
    if (!pendingResizer) return;
    const { iconKey, file, analysis } = pendingResizer;
    const dp = res.recommendedDp;
    setUploadingKey(iconKey);
    setUploadPct(5);
    try {
      const uploaded = await uploadAdminMediaFile(res.file, 'ICON', token, setUploadPct, ['dynamic-icon', iconKey]);
      await apiFetch(
        `/admin/icons/${iconKey}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            assetId: uploaded.id,
            mediaUrl: uploaded.publicUrl,
            mediaType: res.mediaType,
            widthDp: dp,
            heightDp: dp,
            displayMode: res.displayMode,
            sizeBytes: uploaded.sizeBytes,
            animationEnabled: true,
            isActive: true,
            note: `Smart-fit ${res.widthPx}×${res.heightPx} (${Math.round(uploaded.sizeBytes / 1024)} KB) from ${file.name}`,
          }),
        },
        token,
      );
      URL.revokeObjectURL(analysis.objectUrl);
      if (res.previewUrl !== analysis.objectUrl) URL.revokeObjectURL(res.previewUrl);
      setPendingResizer(null);
      await onReload();
      if (selectedKey === iconKey) {
        setMediaUrlInput(uploaded.publicUrl);
        setWidthDp(String(dp));
        setHeightDp(String(dp));
        setDisplayMode(res.displayMode);
      }
      if (uploaded.sizeWarning) {
        onToast(`Icon updated (${res.widthPx}×${res.heightPx}px)! Warning: ${uploaded.sizeWarning}`);
      } else {
        onToast(`Updated "${iconKey}" at full ${dp}×${dp} dp (${res.widthPx}×${res.heightPx}px)!`);
      }
    } finally {
      setUploadingKey(null);
      setUploadPct(0);
    }
  };

  const createCustomIconSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = newKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (cleanKey.length < 3 || !newLabel.trim()) {
      onToast('Enter a valid key (min 3 chars) and label.');
      return;
    }
    setCreatingSlot(true);
    try {
      const dp = defaultDpForGroup(newGroup);
      await apiFetch(
        '/admin/icons',
        {
          method: 'POST',
          body: JSON.stringify({
            iconKey: cleanKey,
            label: newLabel.trim(),
            groupName: newGroup,
            defaultIconName: newFallbackIcon.trim() || 'auto_awesome',
            widthDp: dp,
            heightDp: dp,
            displayMode: 'CONTAIN',
          }),
        },
        token,
      );
      setAddSlotOpen(false);
      setNewKey('');
      setNewLabel('');
      await onReload();
      onToast(`Created new icon slot "${cleanKey}" (${dp}×${dp} dp). Upload your PNG/GIF now!`);
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setCreatingSlot(false);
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
              Recommended size: <strong>128×128 px (1:1 Square, PNG/GIF/WebP &le; 250 KB)</strong>. Smart Auto-Trim crops blank margins & scales every uploaded icon to full slot size (Tiles <strong>56×56 dp</strong>, More Rows <strong>40×40 dp</strong>, Header <strong>32×32 dp</strong>, Bottom Nav <strong>28×28 dp</strong>).
            </div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn ghost" onClick={() => setAddSlotOpen(true)}>
              <Plus size={14} /> Add Icon Slot
            </button>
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
                            width: 56,
                            height: 56,
                            borderRadius: ic.displayMode === 'CIRCLE' ? '50%' : 14,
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
                                width: '100%',
                                height: '100%',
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
                            accept=".png,.webp,.gif,.jpg,.jpeg,image/png,image/webp,image/gif,image/jpeg"
                            disabled={uploadingKey === key}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void openIconResizerForFile(ic, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {url && type !== 'DEFAULT' && (
                          <button
                            className="btn ghost sm"
                            disabled={uploadingKey === key}
                            onClick={() => void smartFixExistingIcon(ic)}
                            title="Auto-trim blank margins & resize existing icon to 1:1 128×128"
                          >
                            <Scissors size={13} /> Fix 1:1
                          </button>
                        )}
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

        {selectedIcon && (() => {
          const grp = String(selectedIcon.groupName ?? 'QUICK_ACTION');
          const boxMaxDp = grp === 'QUICK_ACTION' ? 60 : grp === 'MORE_MODULE' ? 44 : grp === 'HEADER' ? 34 : 28;
          const clampedW = Math.max(16, Math.min(boxMaxDp, Number(widthDp || boxMaxDp)));
          const clampedH = Math.max(16, Math.min(boxMaxDp, Number(heightDp || boxMaxDp)));
          const shortTitle = String(selectedIcon.label ?? selectedKey).split(':').pop()?.trim() || 'Option';
          return (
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
              {/* Fixed outer tile/slot frame matching Android layout 1:1 — box stays fixed, inner icon resizes safely */}
              <div
                style={{
                  width: 106,
                  minHeight: 112,
                  borderRadius: 18,
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '10px 6px',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    width: boxMaxDp,
                    height: boxMaxDp,
                    borderRadius: grp === 'MORE_MODULE' || displayMode === 'CIRCLE' ? '50%' : 16,
                    background: 'rgba(13,148,136,0.12)',
                    border: '1px dashed rgba(13,148,136,0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    flexShrink: 0,
                  }}
                >
                  {mediaUrlInput.trim() ? (
                    <img
                      src={mediaUrlInput.trim()}
                      alt="Icon preview"
                      style={{
                        width: clampedW,
                        height: clampedH,
                        borderRadius: displayMode === 'CIRCLE' ? '50%' : 12,
                        objectFit: displayMode === 'COVER' || displayMode === 'CIRCLE' ? 'cover' : 'contain',
                      }}
                    />
                  ) : (
                    <span style={{ color: '#0F766E', fontSize: 11, fontWeight: 700 }}>{String(selectedIcon.defaultIconName)}</span>
                  )}
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#0f172a', textAlign: 'center', lineHeight: 1.15 }}>
                  {shortTitle}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                <div><strong>Key:</strong> <code>{selectedKey}</code></div>
                <div><strong>Fixed App Box:</strong> {boxMaxDp}×{boxMaxDp} dp</div>
                <div><strong>Inner Icon Size:</strong> {clampedW}×{clampedH} dp</div>
                <div><strong>Animation:</strong> {animationEnabled && globalAnimatedIconsEnabled ? `On (${animationSpeed}x)` : 'Static Frame'}</div>
              </div>
            </div>

            <form onSubmit={saveIconSettings} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="field">
                <span>Custom Icon URL (HTTPS PNG/WebP/GIF)</span>
                <input value={mediaUrlInput} onChange={(e) => setMediaUrlInput(e.target.value)} placeholder="https://..." />
              </label>
              <label className="field">
                <span>Inner Icon Size Slider ({clampedW}×{clampedH} dp inside fixed {boxMaxDp}×{boxMaxDp} box)</span>
                <input
                  type="range"
                  min={16}
                  max={boxMaxDp}
                  step={2}
                  value={Math.round((clampedW + clampedH) / 2)}
                  onChange={(e) => {
                    const v = e.target.value;
                    setWidthDp(v);
                    setHeightDp(v);
                  }}
                />
              </label>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn ghost sm" onClick={() => { setWidthDp(String(boxMaxDp)); setHeightDp(String(boxMaxDp)); }}>
                  Full Box ({boxMaxDp}dp)
                </button>
                <button type="button" className="btn ghost sm" onClick={() => { const m = Math.max(20, Math.round(boxMaxDp * 0.78)); setWidthDp(String(m)); setHeightDp(String(m)); }}>
                  Medium ({Math.max(20, Math.round(boxMaxDp * 0.78))}dp)
                </button>
                <button type="button" className="btn ghost sm" onClick={() => { const s = Math.max(16, Math.round(boxMaxDp * 0.55)); setWidthDp(String(s)); setHeightDp(String(s)); }}>
                  Compact ({Math.max(16, Math.round(boxMaxDp * 0.55))}dp)
                </button>
              </div>
              <div className="row">
                <label className="field" style={{ flex: 1 }}>
                  <span>Width (dp, max {boxMaxDp})</span>
                  <input type="number" min={16} max={boxMaxDp} value={widthDp} onChange={(e) => setWidthDp(e.target.value)} />
                </label>
                <label className="field" style={{ flex: 1 }}>
                  <span>Height (dp, max {boxMaxDp})</span>
                  <input type="number" min={16} max={boxMaxDp} value={heightDp} onChange={(e) => setHeightDp(e.target.value)} />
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
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={animationEnabled} onChange={(e) => setAnimationEnabled(e.target.checked)} />
                <span>Enable GIF / WebP animation for this icon</span>
              </label>
              <div className="row">
                <button className="btn" type="submit">Save Icon</button>
                <button className="btn ghost" type="button" onClick={() => setSelectedKey(null)}>Close</button>
              </div>
            </form>
          </div>
          );
        })()}
      </div>

      {pendingResizer && (
        <IconResizerModal
          iconKey={pendingResizer.iconKey}
          iconLabel={pendingResizer.label}
          groupName={pendingResizer.groupName}
          file={pendingResizer.file}
          analysis={pendingResizer.analysis}
          onCancel={() => {
            URL.revokeObjectURL(pendingResizer.analysis.objectUrl);
            setPendingResizer(null);
          }}
          onConfirmUpload={confirmUploadIcon}
        />
      )}

      {addSlotOpen && (
        <div className="modal-backdrop" onClick={() => setAddSlotOpen(false)}>
          <div className="modal-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Add New Feature Icon Slot</h3>
              <button className="btn ghost sm" type="button" onClick={() => setAddSlotOpen(false)}>Close</button>
            </div>
            <form onSubmit={createCustomIconSlot} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="field">
                <span>Icon Key * (e.g. tile_gst_filing or page_festive_offer)</span>
                <input
                  required
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="tile_my_new_option"
                />
              </label>
              <label className="field">
                <span>Display Label *</span>
                <input
                  required
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Home Tile: New Feature"
                />
              </label>
              <div className="row">
                <label className="field" style={{ flex: 1 }}>
                  <span>Placement Group</span>
                  <select value={newGroup} onChange={(e) => setNewGroup(e.target.value as typeof newGroup)}>
                    <option value="QUICK_ACTION">Home Quick Action (56×56 dp)</option>
                    <option value="MORE_MODULE">More & Settings Row (40×40 dp)</option>
                    <option value="HEADER">Header Action (32×32 dp)</option>
                    <option value="BOTTOM_NAV">Bottom Navigation (28×28 dp)</option>
                  </select>
                </label>
                <label className="field" style={{ flex: 1 }}>
                  <span>Fallback Material Name</span>
                  <input value={newFallbackIcon} onChange={(e) => setNewFallbackIcon(e.target.value)} />
                </label>
              </div>
              <div className="row" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                <button className="btn ghost" type="button" onClick={() => setAddSlotOpen(false)}>Cancel</button>
                <button className="btn" type="submit" disabled={creatingSlot}>
                  {creatingSlot ? 'Creating...' : 'Create Icon Slot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
