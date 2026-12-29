import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { API_BASE, apiFetch, uploadNotificationImage } from '../api';

export type Rec = Record<string, unknown>;

export interface NotificationsCenterProps {
  token: string;
  reloadSeq?: number;
  notifications: Rec[];
  cmsArticles: Rec[];
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onConfirm: (title: string, message: string, action: () => Promise<void>) => void;
}

const DESTINATIONS = [
  { value: '', label: 'Default (/notifications)' },
  { value: '/notifications', label: '/notifications (Inbox)' },
  { value: '/new-bill', label: '/new-bill (New Bill)' },
  { value: '/khata', label: '/khata (Udhar Khata)' },
  { value: '/products', label: '/products (Stock)' },
  { value: '/reports', label: '/reports (Reports)' },
  { value: '/subscription', label: '/subscription (Plans)' },
  { value: '/support', label: '/support (Help & Tickets)' },
  { value: '/profile', label: '/profile (Settings & Opt-In)' },
];

function applySampleTokens(raw: string): string {
  return raw
    .replace(/\{\{\s*FirstName\s*\}\}/gi, 'Vijay')
    .replace(/\{\{\s*Name\s*\}\}/gi, 'Vijay Nagare')
    .replace(/\{\{\s*ShopName\s*\}\}/gi, 'Sharma Kirana')
    .replace(/\{\{\s*City\s*\}\}/gi, 'Pune')
    .replace(/\{\{\s*Plan\s*\}\}/gi, 'PRO')
    .replace(/\{\{\s*LastOrder(Amount)?\s*\}\}/gi, '₹1,240')
    .replace(/\{\{\s*LastOrderDate\s*\}\}/gi, '2026-12-28');
}

export function NotificationsAndCmsTab(props: NotificationsCenterProps) {
  const { token, reloadSeq = 0, notifications, cmsArticles, onReload, onToast, onConfirm } = props;
  const [subTab, setSubTab] = useState<'compose' | 'history' | 'segments' | 'templates' | 'settings' | 'cms'>('compose');

  // Stats, segments, templates & QoS settings from backend
  const [deviceStats, setDeviceStats] = useState<Rec | null>(null);
  const [segments, setSegments] = useState<Rec[]>([]);
  const [templates, setTemplates] = useState<Rec[]>([]);
  const [rateSettings, setRateSettings] = useState<Rec>({
    maxPerHour: 1000,
    maxCampaignsPerHour: 10,
    quietStartHour: 22,
    quietEndHour: 7,
    requireApprovalForUrgent: true,
    undoHoldSeconds: 30,
  });

  // Compose state
  const [nTitle, setNTitle] = useState('');
  const [nBody, setNBody] = useState('');
  const [activeLangTab, setActiveLangTab] = useState<'default' | 'hi' | 'mr'>('default');
  const [hiTitle, setHiTitle] = useState('');
  const [hiBody, setHiBody] = useState('');
  const [mrTitle, setMrTitle] = useState('');
  const [mrBody, setMrBody] = useState('');

  const [nChannel, setNChannel] = useState<'PUSH' | 'IN_APP' | 'ANNOUNCEMENT'>('PUSH');
  const [nCategory, setNCategory] = useState<'MARKETING' | 'ALERTS' | 'UPDATES' | 'BILLING'>('MARKETING');
  const [nPriority, setNPriority] = useState<'NORMAL' | 'HIGH' | 'URGENT'>('NORMAL');
  const [nLang, setNLang] = useState('ALL');
  const [nSyncInApp, setNSyncInApp] = useState(true);
  const [nCta, setNCta] = useState('/notifications');
  const [nImageUrl, setNImageUrl] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadWarning, setUploadWarning] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [imgPreviewStatus, setImgPreviewStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [imgPreviewError, setImgPreviewError] = useState('');
  const [validatingUrl, setValidatingUrl] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [act1Label, setAct1Label] = useState('');
  const [act1Dest, setAct1Dest] = useState('/new-bill');
  const [act2Label, setAct2Label] = useState('');
  const [act2Dest, setAct2Dest] = useState('/subscription');

  // Targeting / Segmentation state
  const [selectedSegmentId, setSelectedSegmentId] = useState('');
  const [segPlans, setSegPlans] = useState<string[]>([]);
  const [segCity, setSegCity] = useState('');
  const [segActivity, setSegActivity] = useState('ALL');
  const [segPlatform, setSegPlatform] = useState('ALL');
  const [nUserEmail, setNUserEmail] = useState('');
  const [reachPreview, setReachPreview] = useState<Rec | null>(null);

  // Scheduling & Quiet Hours & Triggers
  const [scheduleMode, setScheduleMode] = useState<'ABSOLUTE' | 'USER_LOCAL_TIME' | 'RECURRING'>('ABSOLUTE');
  const [nSchedule, setNSchedule] = useState('');
  const [localSendTime, setLocalSendTime] = useState('09:00');
  const [recurrenceRule, setRecurrenceRule] = useState('NONE');
  const [triggeredByEvent, setTriggeredByEvent] = useState('NONE');
  const [respectQuietHours, setRespectQuietHours] = useState(true);
  const [nExpires, setNExpires] = useState('');
  const [submitForApproval, setSubmitForApproval] = useState(false);
  const [useUndoHold, setUseUndoHold] = useState(true);

  // A/B Testing state
  const [abEnabled, setAbEnabled] = useState(false);
  const [abTitleB, setAbTitleB] = useState('');
  const [abBodyB, setAbBodyB] = useState('');
  const [abSplitPct, setAbSplitPct] = useState(50);

  // Preview / Test / Sending state
  const [testEmail, setTestEmail] = useState('');
  const [nSending, setNSending] = useState(false);
  const [dispatchBanner, setDispatchBanner] = useState<Rec | null>(null);
  const [activeHold, setActiveHold] = useState<{ id: string; title: string; secondsLeft: number } | null>(null);

  // Analytics & Delivery Audit modal state
  const [deliveryModalId, setDeliveryModalId] = useState<string | null>(null);
  const [deliveryLogs, setDeliveryLogs] = useState<Rec[]>([]);
  const [analyticsModalData, setAnalyticsModalData] = useState<Rec | null>(null);

  // Segment Builder form state
  const [newSegName, setNewSegName] = useState('');
  const [newSegDesc, setNewSegDesc] = useState('');

  // CMS state
  const [cSlug, setCSlug] = useState('privacy-policy');
  const [cCat, setCCat] = useState('LEGAL');
  const [cLang, setCLang] = useState('en');
  const [cTitle, setCTitle] = useState('Privacy Policy');
  const [cBody, setCBody] = useState('# Dukan Saathi Privacy\nYour shop data belongs to you.');

  const refreshMeta = async () => {
    try {
      const [stats, segs, tpls, settings] = await Promise.all([
        apiFetch<Rec>('/admin/notifications/devices/summary', {}, token),
        apiFetch<Rec[]>('/admin/notifications/segments', {}, token),
        apiFetch<Rec[]>('/admin/notifications/templates', {}, token),
        apiFetch<Rec>('/admin/notifications/settings', {}, token),
      ]);
      setDeviceStats(stats);
      setSegments(segs);
      setTemplates(tpls);
      if (settings && typeof settings === 'object') setRateSettings(settings);
    } catch {
      /* handled softly when tab loads with restricted permissions */
    }
  };

  useEffect(() => {
    void refreshMeta();
  }, [token, reloadSeq]);

  // Countdown timer for active 30-second Undo Hold
  useEffect(() => {
    if (!activeHold) return;
    if (activeHold.secondsLeft <= 0) {
      setActiveHold(null);
      void onReload();
      return;
    }
    const timer = setTimeout(() => {
      setActiveHold((prev) => (prev ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [activeHold]);

  const currentInlineRules = (): Rec => {
    if (selectedSegmentId) {
      const found = segments.find((s) => String(s.id) === selectedSegmentId);
      if (found && found.rulesJson && typeof found.rulesJson === 'object') {
        return { ...(found.rulesJson as Rec), ...(nUserEmail.trim() ? { userEmail: nUserEmail.trim().toLowerCase() } : {}) };
      }
    }
    return {
      ...(segPlans.length > 0 ? { plans: segPlans } : { plan: 'ALL' }),
      ...(segCity.trim() ? { city: segCity.trim() } : {}),
      ...(segActivity !== 'ALL' ? { activityStatus: segActivity } : {}),
      ...(segPlatform !== 'ALL' ? { platform: segPlatform } : {}),
      ...(nLang !== 'ALL' ? { language: nLang } : {}),
      ...(nUserEmail.trim() ? { userEmail: nUserEmail.trim().toLowerCase() } : {}),
      ...(nExpires ? { expiresAt: new Date(nExpires).toISOString() } : {}),
    };
  };

  const buildActions = () => {
    const out: Array<{ label: string; destination: string }> = [];
    if (act1Label.trim()) out.push({ label: act1Label.trim(), destination: act1Dest || '/notifications' });
    if (act2Label.trim()) out.push({ label: act2Label.trim(), destination: act2Dest || '/notifications' });
    return out;
  };

  const buildTranslations = () => {
    const out: Record<string, { title?: string; body?: string }> = {};
    if (hiTitle.trim() || hiBody.trim()) out.hi = { title: hiTitle.trim(), body: hiBody.trim() };
    if (mrTitle.trim() || mrBody.trim()) out.mr = { title: mrTitle.trim(), body: mrBody.trim() };
    return Object.keys(out).length > 0 ? out : undefined;
  };

  const estimateReach = async () => {
    try {
      const res = await apiFetch<Rec>(
        '/admin/notifications/segments/preview',
        {
          method: 'POST',
          body: JSON.stringify({ rulesJson: currentInlineRules(), category: nCategory }),
        },
        token,
      );
      setReachPreview(res);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!nTitle.trim() || !nBody.trim()) {
      onToast('Enter Title & Body before saving a template.');
      return;
    }
    try {
      await apiFetch(
        '/admin/notifications/templates',
        {
          method: 'POST',
          body: JSON.stringify({
            name: nTitle.trim().slice(0, 50),
            category: nCategory,
            language: nLang,
            titleTemplate: nTitle.trim(),
            bodyTemplate: nBody.trim(),
            ctaTarget: nCta || undefined,
            imageUrl: nImageUrl.trim() || undefined,
            actionsJson: buildActions(),
            translationsJson: buildTranslations(),
          }),
        },
        token,
      );
      await refreshMeta();
      onToast('Saved draft as reusable template.');
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const applyTemplate = (tplId: string) => {
    const tpl = templates.find((t) => String(t.id) === tplId);
    if (!tpl) return;
    setNTitle(String(tpl.titleTemplate ?? ''));
    setNBody(String(tpl.bodyTemplate ?? ''));
    setNCategory((String(tpl.category ?? 'MARKETING') as typeof nCategory));
    setNLang(String(tpl.language ?? 'ALL'));
    setNCta(String(tpl.ctaTarget ?? '/notifications'));
    setNImageUrl(String(tpl.imageUrl ?? ''));
    const acts = Array.isArray(tpl.actionsJson) ? (tpl.actionsJson as Array<{ label: string; destination: string }>) : [];
    setAct1Label(acts[0]?.label ?? '');
    setAct1Dest(acts[0]?.destination ?? '/new-bill');
    setAct2Label(acts[1]?.label ?? '');
    setAct2Dest(acts[1]?.destination ?? '/subscription');
    const trMap = (tpl.translationsJson ?? {}) as Record<string, { title?: string; body?: string }>;
    setHiTitle(trMap.hi?.title ?? '');
    setHiBody(trMap.hi?.body ?? '');
    setMrTitle(trMap.mr?.title ?? '');
    setMrBody(trMap.mr?.body ?? '');
    onToast(`Loaded template "${String(tpl.name)}"`);
  };

  const handleImageFile = async (file: File) => {
    setUploadError('');
    setUploadWarning('');
    setImgPreviewError('');
    try {
      const uploaded = await uploadNotificationImage(file, token, (pct) => setUploadProgress(pct));
      setNImageUrl(uploaded.publicUrl);
      setImgPreviewStatus('loading');
      if (uploaded.sizeWarning) setUploadWarning(uploaded.sizeWarning);
      onToast(`Uploaded ${file.name} (${Math.round(uploaded.sizeBytes / 1024)} KB)`);
    } catch (err) {
      setUploadError((err as Error).message);
      onToast((err as Error).message);
    } finally {
      setTimeout(() => setUploadProgress(null), 700);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImageUrlChange = (raw: string) => {
    setNImageUrl(raw);
    setUploadError('');
    setUploadWarning('');
    const trimmed = raw.trim();
    if (!trimmed) {
      setImgPreviewStatus('idle');
      setImgPreviewError('');
      return;
    }
    if (!trimmed.startsWith('https://')) {
      setImgPreviewStatus('error');
      setImgPreviewError('Image URL must start with https:// (required by Android & FCM).');
      return;
    }
    setImgPreviewError('');
    setImgPreviewStatus('loading');
  };

  const validateImageUrlLive = async () => {
    const clean = nImageUrl.trim();
    if (!clean) return;
    setValidatingUrl(true);
    setImgPreviewError('');
    setUploadWarning('');
    try {
      const res = await apiFetch<{
        valid: boolean;
        reachable: boolean;
        contentType?: string;
        sizeBytes?: number;
        fcmSizeWarning?: string | null;
        error?: string;
      }>('/admin/notifications/validate-image', { method: 'POST', body: JSON.stringify({ url: clean }) }, token);
      if (!res.valid || !res.reachable) {
        setImgPreviewStatus('error');
        setImgPreviewError(res.error || 'Image URL is unreachable.');
      } else {
        setImgPreviewStatus('loaded');
        if (res.fcmSizeWarning) setUploadWarning(res.fcmSizeWarning);
        onToast(`Image verified (${res.contentType}, ${Math.round((res.sizeBytes ?? 0) / 1024)} KB)`);
      }
    } catch (err) {
      setImgPreviewError((err as Error).message);
    } finally {
      setValidatingUrl(false);
    }
  };

  const handleDispatchFeedback = (res: Rec, fallbackToast: string) => {
    if (res.status === 'HOLD' && res.holdUntil) {
      const secs = Math.max(5, Math.round((new Date(String(res.holdUntil)).getTime() - Date.now()) / 1000));
      setActiveHold({ id: String(res.id), title: String(res.title), secondsLeft: secs });
      onToast(`Queued with ${secs}s safety hold — click Undo to cancel before send.`);
      return;
    }
    if (res.status === 'PENDING_APPROVAL') {
      onToast('Submitted for Super Admin approval before dispatch.');
      return;
    }
    const sum = res.dispatchSummary as Rec | undefined;
    if (sum) {
      setDispatchBanner(sum);
      const sent = Number(sum.sentCount ?? 0);
      const fail = Number(sum.failureCount ?? 0);
      const deferred = Number(sum.deferredQuietDevices ?? 0);
      const elig = Number(sum.eligibleDevices ?? 0);
      if (sum.status === 'FAILED') {
        onToast(`Push FAILED: ${String(sum.lastError || 'Check Firebase Admin config')}`);
      } else {
        onToast(`FCM Push: ${sent}/${elig} sent, ${deferred} quiet-deferred, ${fail} failed.`);
      }
      return;
    }
    onToast(fallbackToast);
  };

  const submitNotification = async (publishNow: boolean) => {
    if (!nTitle.trim() || !nBody.trim() || nSending) {
      onToast('Title and Message Body are required.');
      return;
    }
    const holdSeconds = publishNow && nChannel === 'PUSH' && useUndoHold && !submitForApproval
      ? Number(rateSettings.undoHoldSeconds ?? 30)
      : 0;

    setNSending(true);
    setDispatchBanner(null);
    try {
      const res = await apiFetch<Rec>(
        '/admin/notifications',
        {
          method: 'POST',
          body: JSON.stringify({
            title: nTitle.trim(),
            body: nBody.trim(),
            channel: nChannel,
            category: nCategory,
            priority: nPriority,
            language: nLang,
            ctaTarget: nCta.trim() || undefined,
            imageUrl: nImageUrl.trim() || undefined,
            actionsJson: buildActions(),
            translationsJson: buildTranslations(),
            segmentId: selectedSegmentId || undefined,
            targetSegmentJson: currentInlineRules(),
            scheduleMode,
            localSendTime: scheduleMode === 'USER_LOCAL_TIME' ? localSendTime : undefined,
            recurrenceRule: scheduleMode === 'RECURRING' ? recurrenceRule : 'NONE',
            respectQuietHours,
            quietStartHour: Number(rateSettings.quietStartHour ?? 22),
            quietEndHour: Number(rateSettings.quietEndHour ?? 7),
            abEnabled,
            abVariantBTitle: abEnabled ? abTitleB.trim() : undefined,
            abVariantBBody: abEnabled ? abBodyB.trim() : undefined,
            abSplitPercent: abSplitPct,
            syncInApp: nSyncInApp,
            triggeredByEvent,
            holdSeconds,
            submitForApproval,
            scheduledFor: !publishNow && scheduleMode !== 'USER_LOCAL_TIME' && nSchedule
              ? new Date(nSchedule).toISOString()
              : undefined,
            publishNow,
          }),
        },
        token,
      );
      setNTitle('');
      setNBody('');
      setHiTitle('');
      setHiBody('');
      setMrTitle('');
      setMrBody('');
      setNSchedule('');
      setNExpires('');
      await Promise.all([onReload(), refreshMeta()]);
      handleDispatchFeedback(
        res,
        publishNow ? 'Notification published!' : 'Notification saved / scheduled.',
      );
      setSubTab('history');
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setNSending(false);
    }
  };

  const triggerLiveSend = () => {
    const desc =
      nChannel === 'PUSH'
        ? `Send "${nTitle.trim()}" to matching segment (${reachPreview ? `${String(reachPreview.eligibleDevices)} devices` : 'all matching active devices'})?`
        : `Publish ${nChannel} notification "${nTitle.trim()}" now?`;
    onConfirm('Confirm Live Notification Broadcast', desc, async () => {
      await submitNotification(true);
    });
  };

  const sendTestPush = async () => {
    if (!nTitle.trim() || !nBody.trim()) {
      onToast('Enter Title & Body first.');
      return;
    }
    try {
      const res = await apiFetch<Rec>(
        '/admin/notifications/test-send',
        {
          method: 'POST',
          body: JSON.stringify({
            title: nTitle.trim(),
            body: nBody.trim(),
            priority: nPriority,
            language: nLang === 'ALL' ? 'en' : nLang,
            ctaTarget: nCta || '/notifications',
            imageUrl: nImageUrl.trim() || undefined,
            actionsJson: buildActions(),
            targetEmail: testEmail.trim() || undefined,
          }),
        },
        token,
      );
      if (Number(res.sent ?? 0) > 0) {
        onToast(`Test push sent to ${String(res.testedDevices)} device(s) for ${String(res.targetEmail)}.`);
      } else {
        onToast(String(res.lastError || 'No test device found for target user.'));
      }
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const downloadAuthenticatedCsv = async (notifId: string) => {
    const res = await fetch(`${API_BASE}/admin/notifications/${notifId}/export.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `notification_${notifId.slice(-8)}_deliveries.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Determine quiet hour warning for current/scheduled hour
  const checkHour = nSchedule ? new Date(nSchedule).getHours() : scheduleMode === 'USER_LOCAL_TIME' ? Number(localSendTime.split(':')[0] ?? 9) : new Date().getHours();
  const qStart = Number(rateSettings.quietStartHour ?? 22);
  const qEnd = Number(rateSettings.quietEndHour ?? 7);
  const isQuietWarning = qStart > qEnd ? (checkHour >= qStart || checkHour < qEnd) : (checkHour >= qStart && checkHour < qEnd);

  const previewTitle = applySampleTokens(activeLangTab === 'hi' && hiTitle ? hiTitle : activeLangTab === 'mr' && mrTitle ? mrTitle : nTitle || 'Festive Offer for {{ShopName}}!');
  const previewBody = applySampleTokens(activeLangTab === 'hi' && hiBody ? hiBody : activeLangTab === 'mr' && mrBody ? mrBody : nBody || 'Hi {{FirstName}}, your last bill {{LastOrder}} is ready.');

  return (
    <div>
      {/* Top Status & QoS Bar */}
      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="section-title" style={{ marginBottom: 2 }}>Enterprise Notification & FCM Campaign Center</h3>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Segmented multi-language FCM pushes, quiet hours, A/B testing, approvals, QoS rate-limiting & engagement tracking
            </div>
          </div>
          {deviceStats && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <span className="badge info">Active FCM: {String(deviceStats.activeTotal ?? 0)}</span>
              <span className="badge warn">Hourly Quota: {String(deviceStats.hourlySent ?? 0)}/{String(rateSettings.maxPerHour ?? 1000)}</span>
              <span className="badge off">Marketing Opt-Out: {String(deviceStats.optedOutMarketing ?? 0)}</span>
            </div>
          )}
        </div>

        {/* Sub-Navigation Pills */}
        <div className="row" style={{ marginTop: 12, flexWrap: 'wrap', gap: 6 }}>
          {[
            { id: 'compose', label: 'Compose & Preview', icon: <Send size={13} /> },
            { id: 'history', label: `Campaigns & Analytics (${notifications.length})`, icon: <BarChart3 size={13} /> },
            { id: 'segments', label: `Segments (${segments.length})`, icon: <Users size={13} /> },
            { id: 'templates', label: `Templates (${templates.length})`, icon: <Layers size={13} /> },
            { id: 'settings', label: 'Quiet Hours & Safeguards', icon: <Settings2 size={13} /> },
            { id: 'cms', label: `Multi-Lang CMS (${cmsArticles.length})`, icon: <Bell size={13} /> },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`btn sm ${subTab === t.id ? '' : 'ghost'}`}
              onClick={() => setSubTab(t.id as typeof subTab)}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 30-second Undo Hold Banner */}
      {activeHold && (
        <div className="panel" style={{ borderColor: '#f59e0b', background: 'rgba(245, 158, 11, 0.1)', marginBottom: 14 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <strong><Clock size={14} style={{ verticalAlign: 'middle' }} /> Safety Hold Active:</strong> "{activeHold.title}" dispatches in <strong>{activeHold.secondsLeft}s</strong>.
            </div>
            <button
              className="btn danger sm"
              onClick={async () => {
                try {
                  await apiFetch(`/admin/notifications/${activeHold.id}/cancel`, { method: 'POST' }, token);
                  setActiveHold(null);
                  await onReload();
                  onToast('Campaign cancelled during hold window!');
                } catch (err) {
                  onToast((err as Error).message);
                }
              }}
            >
              <Undo2 size={13} /> Undo / Cancel Send
            </button>
          </div>
        </div>
      )}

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
          <strong>FCM Dispatch ({String(dispatchBanner.status)}):</strong>{' '}
          Eligible: {String(dispatchBanner.eligibleDevices ?? 0)} • Sent: {String(dispatchBanner.sentCount ?? 0)} • Quiet-Deferred:{' '}
          {String(dispatchBanner.deferredQuietDevices ?? 0)} • Opted-Out Excluded: {String(dispatchBanner.optedOutExcluded ?? 0)} • Failed:{' '}
          {String(dispatchBanner.failureCount ?? 0)} • Retries: {String(dispatchBanner.retryAttempts ?? 0)}
          {Boolean(dispatchBanner.lastError) && (
            <div style={{ fontSize: 12, color: '#fca5a5', marginTop: 4 }}>Last error: {String(dispatchBanner.lastError)}</div>
          )}
        </div>
      )}

      {/* SUBTAB 1: COMPOSE + LIVE PREVIEW */}
      {subTab === 'compose' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(280px, 1fr)', gap: 14, alignItems: 'start' }}>
          <div className="panel">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap' }}>
              <h4 style={{ margin: 0 }}>1. Message, Translations & Personalization</h4>
              <div className="row">
                <select onChange={(e) => { if (e.target.value) applyTemplate(e.target.value); }} defaultValue="" style={{ maxWidth: 190 }}>
                  <option value="">Load Saved Template...</option>
                  {templates.map((t) => <option key={String(t.id)} value={String(t.id)}>{String(t.name)}</option>)}
                </select>
                <button type="button" className="btn ghost sm" onClick={() => void handleSaveAsTemplate()}>
                  <Plus size={13} /> Save Template
                </button>
              </div>
            </div>

            <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 4 }}>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>Tokens:</span>
              {['{{FirstName}}', '{{ShopName}}', '{{City}}', '{{Plan}}', '{{LastOrder}}'].map((tok) => (
                <button
                  key={tok}
                  type="button"
                  className="btn ghost sm"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                  onClick={() => setNBody((b) => `${b}${b ? ' ' : ''}${tok}`)}
                >
                  {tok}
                </button>
              ))}
            </div>

            <div className="row" style={{ marginBottom: 8, gap: 6 }}>
              {(['default', 'hi', 'mr'] as const).map((lt) => (
                <button key={lt} type="button" className={`btn sm ${activeLangTab === lt ? '' : 'ghost'}`} onClick={() => setActiveLangTab(lt)}>
                  {lt === 'default' ? 'Default / EN' : lt === 'hi' ? 'Hindi (hi)' : 'Marathi (mr)'}
                </button>
              ))}
            </div>

            {activeLangTab === 'default' && (
              <div className="form-grid" style={{ marginBottom: 10 }}>
                <label className="field"><span>Title *</span><input required value={nTitle} onChange={(e) => setNTitle(e.target.value)} placeholder="Hello {{FirstName}}, new offer!" /></label>
                <label className="field"><span>Message Body *</span><input required value={nBody} onChange={(e) => setNBody(e.target.value)} placeholder="Your shop {{ShopName}} unlocked..." /></label>
              </div>
            )}
            {activeLangTab === 'hi' && (
              <div className="form-grid" style={{ marginBottom: 10 }}>
                <label className="field"><span>Hindi Title (Optional)</span><input value={hiTitle} onChange={(e) => setHiTitle(e.target.value)} placeholder="नमस्ते {{FirstName}}!" /></label>
                <label className="field"><span>Hindi Body (Optional)</span><input value={hiBody} onChange={(e) => setHiBody(e.target.value)} /></label>
              </div>
            )}
            {activeLangTab === 'mr' && (
              <div className="form-grid" style={{ marginBottom: 10 }}>
                <label className="field"><span>Marathi Title (Optional)</span><input value={mrTitle} onChange={(e) => setMrTitle(e.target.value)} placeholder="नमस्कार {{FirstName}}!" /></label>
                <label className="field"><span>Marathi Body (Optional)</span><input value={mrBody} onChange={(e) => setMrBody(e.target.value)} /></label>
              </div>
            )}

            <div className="form-grid" style={{ marginBottom: 10 }}>
              <label className="field"><span>Channel</span><select value={nChannel} onChange={(e) => setNChannel(e.target.value as typeof nChannel)}><option value="PUSH">PUSH (Real FCM)</option><option value="IN_APP">IN_APP Inbox</option><option value="ANNOUNCEMENT">ANNOUNCEMENT</option></select></label>
              <label className="field"><span>Preference Category</span><select value={nCategory} onChange={(e) => setNCategory(e.target.value as typeof nCategory)}><option value="MARKETING">MARKETING (Offers)</option><option value="ALERTS">ALERTS (Shop Alerts)</option><option value="UPDATES">UPDATES (App Updates)</option><option value="BILLING">BILLING (Payments)</option></select></label>
              <label className="field"><span>Priority</span><select value={nPriority} onChange={(e) => setNPriority(e.target.value as typeof nPriority)}><option value="NORMAL">NORMAL</option><option value="HIGH">HIGH</option><option value="URGENT">URGENT</option></select></label>
              <label className="field"><span>Language Filter</span><select value={nLang} onChange={(e) => setNLang(e.target.value)}><option value="ALL">ALL</option><option value="en">en</option><option value="hi">hi</option><option value="mr">mr</option></select></label>
            </div>

            <h4 style={{ margin: '12px 0 8px' }}>2. Rich Media Image Upload & Action Buttons</h4>
            <div className="panel" style={{ background: 'var(--surface-2)', marginBottom: 10, padding: 12 }}>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) void handleImageFile(dropped);
                }}
                style={{
                  border: `2px dashed ${dragOver ? 'var(--accent)' : 'var(--border)'}`,
                  borderRadius: 12,
                  padding: 14,
                  textAlign: 'center',
                  background: dragOver ? 'rgba(15, 118, 110, 0.08)' : 'transparent',
                  transition: 'all 0.15s ease',
                  marginBottom: 10,
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImageFile(f);
                  }}
                />
                <div className="row" style={{ justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <ImageIcon size={18} />
                  <span style={{ fontSize: 12.5 }}>Drag & drop JPG, JPEG, PNG or WEBP here (max 5 MB, recommended ≤ 1 MB)</span>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={uploadProgress !== null}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={13} /> {nImageUrl.trim() ? 'Replace Image' : 'Upload Image'}
                  </button>
                  {nImageUrl.trim() && (
                    <button
                      type="button"
                      className="btn danger sm"
                      onClick={() => handleImageUrlChange('')}
                    >
                      <Trash2 size={13} /> Remove Image
                    </button>
                  )}
                </div>

                {uploadProgress !== null && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                      <div style={{ width: `${uploadProgress}%`, height: '100%', background: '#14b8a6', transition: 'width 0.15s ease' }} />
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>Uploading to S3... {uploadProgress}%</div>
                  </div>
                )}

                {uploadError && (
                  <div style={{ marginTop: 8, color: '#fca5a5', fontSize: 12 }}>
                    <AlertTriangle size={13} style={{ verticalAlign: 'middle' }} /> {uploadError}
                  </div>
                )}
                {uploadWarning && (
                  <div style={{ marginTop: 6, color: '#fbbf24', fontSize: 12 }}>
                    <AlertTriangle size={13} style={{ verticalAlign: 'middle' }} /> {uploadWarning}
                  </div>
                )}
              </div>

              <div className="row" style={{ gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
                <label className="field" style={{ flex: 1, minWidth: 220 }}>
                  <span>Or Enter Public HTTPS Image URL</span>
                  <input
                    value={nImageUrl}
                    onChange={(e) => handleImageUrlChange(e.target.value)}
                    placeholder="https://dukan-sathi-api.ds-worker-proxy.workers.dev/api/v1/public/media/..."
                  />
                </label>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={!nImageUrl.trim() || validatingUrl}
                  onClick={() => void validateImageUrlLive()}
                >
                  {validatingUrl ? <Loader2 size={13} /> : <RefreshCw size={13} />} Verify URL
                </button>
              </div>

              {nImageUrl.trim() && (
                <div style={{ marginTop: 10 }}>
                  {imgPreviewStatus === 'loading' && (
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Loading image preview...</div>
                  )}
                  {imgPreviewStatus === 'error' && (
                    <div style={{ fontSize: 12, color: '#fca5a5', marginBottom: 6 }}>
                      <XCircle size={13} style={{ verticalAlign: 'middle' }} /> {imgPreviewError || 'Failed to load image preview. Check URL permissions/HTTPS.'}
                    </div>
                  )}
                  {nImageUrl.trim().startsWith('https://') && (
                    <img
                      key={nImageUrl.trim()}
                      src={nImageUrl.trim()}
                      alt="Notification banner thumbnail"
                      onLoad={() => {
                        setImgPreviewStatus('loaded');
                        setImgPreviewError('');
                      }}
                      onError={() => {
                        setImgPreviewStatus('error');
                        setImgPreviewError('Image could not be loaded by browser. Verify public HTTPS accessibility.');
                      }}
                      style={{
                        display: imgPreviewStatus === 'error' ? 'none' : 'block',
                        maxHeight: 110,
                        maxWidth: '100%',
                        borderRadius: 10,
                        objectFit: 'cover',
                        border: '1px solid var(--border)',
                      }}
                    />
                  )}
                </div>
              )}
            </div>

            <div className="form-grid" style={{ marginBottom: 10 }}>
              <label className="field"><span>Primary Tap Destination</span><select value={nCta} onChange={(e) => setNCta(e.target.value)}>{DESTINATIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
              <label className="field"><span>Button 1 Label</span><input value={act1Label} onChange={(e) => setAct1Label(e.target.value)} placeholder="e.g. Create Bill" /></label>
              <label className="field"><span>Button 1 Action</span><select value={act1Dest} onChange={(e) => setAct1Dest(e.target.value)}>{DESTINATIONS.filter((d) => d.value).map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
              <label className="field"><span>Button 2 Label</span><input value={act2Label} onChange={(e) => setAct2Label(e.target.value)} placeholder="e.g. Upgrade Plan" /></label>
              <label className="field"><span>Button 2 Action</span><select value={act2Dest} onChange={(e) => setAct2Dest(e.target.value)}>{DESTINATIONS.filter((d) => d.value).map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
            </div>

            <h4 style={{ margin: '12px 0 8px' }}>3. Flexible Audience Segmentation & Geo Filters</h4>
            <div className="form-grid" style={{ marginBottom: 8 }}>
              <label className="field">
                <span>Saved Segment (Optional)</span>
                <select value={selectedSegmentId} onChange={(e) => setSelectedSegmentId(e.target.value)}>
                  <option value="">Custom Inline Rules</option>
                  {segments.map((s) => <option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}
                </select>
              </label>
              <label className="field"><span>Cities / Region (comma separated)</span><input value={segCity} onChange={(e) => setSegCity(e.target.value)} placeholder="Delhi, Pune, Bangalore" disabled={Boolean(selectedSegmentId)} /></label>
              <label className="field"><span>User Activity</span><select value={segActivity} onChange={(e) => setSegActivity(e.target.value)} disabled={Boolean(selectedSegmentId)}><option value="ALL">All Users</option><option value="ACTIVE_7D">Active (last 7d)</option><option value="INACTIVE_7D">Inactive (7d+)</option><option value="INACTIVE_30D">Dormant (30d+)</option><option value="NEW_7D">New Signups (&lt;7d)</option></select></label>
              <label className="field"><span>Device OS</span><select value={segPlatform} onChange={(e) => setSegPlatform(e.target.value)} disabled={Boolean(selectedSegmentId)}><option value="ALL">ALL</option><option value="ANDROID">ANDROID</option><option value="IOS">IOS</option><option value="WEB">WEB</option></select></label>
              <label className="field"><span>Single User Email Override</span><input type="email" value={nUserEmail} onChange={(e) => setNUserEmail(e.target.value)} placeholder="owner@shop.com" /></label>
            </div>
            {!selectedSegmentId && (
              <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 10 }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>Plans:</span>
                {['FREE', 'STARTER', 'PRO', 'PREMIUM_AI'].map((pl) => (
                  <label key={pl} style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={segPlans.includes(pl)}
                      onChange={() => setSegPlans((p) => (p.includes(pl) ? p.filter((x) => x !== pl) : [...p, pl]))}
                    />
                    {pl}
                  </label>
                ))}
                <button type="button" className="btn ghost sm" onClick={() => void estimateReach()}>
                  <Users size={13} /> Estimate Reach & Opt-In
                </button>
              </div>
            )}
            {reachPreview && (
              <div className="panel" style={{ padding: 10, background: 'var(--surface-2)', marginBottom: 10, fontSize: 12 }}>
                <strong>Reach Estimate:</strong> {String(reachPreview.eligibleUsers)} users ({String(reachPreview.eligibleDevices)} active devices) • Opted-out excluded: {String(reachPreview.optedOutExcluded)}
                {Number(reachPreview.eligibleDevices ?? 0) === 0 && Number(reachPreview.optedOutExcluded ?? 0) > 0 && (
                  <span style={{ color: '#fca5a5', marginLeft: 8 }}><ShieldAlert size={13} /> Alert: 0 reachable devices due to user opt-out preferences!</span>
                )}
              </div>
            )}

            <h4 style={{ margin: '12px 0 8px' }}>4. Scheduling, Quiet Hours, A/B Test & Safeguards</h4>
            <div className="form-grid" style={{ marginBottom: 8 }}>
              <label className="field"><span>Schedule Strategy</span><select value={scheduleMode} onChange={(e) => setScheduleMode(e.target.value as typeof scheduleMode)}><option value="ABSOLUTE">Fixed Date/Time</option><option value="USER_LOCAL_TIME">User Local Clock (Per-Timezone)</option><option value="RECURRING">Recurring Campaign</option></select></label>
              {scheduleMode === 'USER_LOCAL_TIME' ? (
                <label className="field"><span>User Local Time (HH:MM)</span><input type="time" value={localSendTime} onChange={(e) => setLocalSendTime(e.target.value)} /></label>
              ) : (
                <label className="field"><span>Scheduled Date/Time</span><input type="datetime-local" value={nSchedule} onChange={(e) => setNSchedule(e.target.value)} /></label>
              )}
              {scheduleMode === 'RECURRING' && (
                <label className="field"><span>Recurrence</span><select value={recurrenceRule} onChange={(e) => setRecurrenceRule(e.target.value)}><option value="DAILY">DAILY</option><option value="WEEKLY_MON">WEEKLY (Monday)</option><option value="WEEKLY_FRI">WEEKLY (Friday)</option><option value="MONTHLY">MONTHLY</option></select></label>
              )}
              <label className="field"><span>Auto-Expire (Optional)</span><input type="datetime-local" value={nExpires} onChange={(e) => setNExpires(e.target.value)} /></label>
              <label className="field"><span>Event Trigger</span><select value={triggeredByEvent} onChange={(e) => setTriggeredByEvent(e.target.value)}><option value="NONE">Manual / Scheduled</option><option value="INACTIVE_7D">User Inactive 7d</option><option value="SIGNUP_INCOMPLETE_7D">Incomplete Signup 7d</option></select></label>
            </div>

            <div className="row" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 10, fontSize: 12.5 }}>
              <label><input type="checkbox" checked={respectQuietHours} onChange={(e) => setRespectQuietHours(e.target.checked)} /> Respect Quiet Hours ({qStart}:00–{qEnd}:00 user local)</label>
              <label><input type="checkbox" checked={nSyncInApp} onChange={(e) => setNSyncInApp(e.target.checked)} /> Also Sync in App Inbox</label>
              <label><input type="checkbox" checked={useUndoHold} onChange={(e) => setUseUndoHold(e.target.checked)} /> 30s Undo Hold before Broadcast</label>
              <label><input type="checkbox" checked={submitForApproval} onChange={(e) => setSubmitForApproval(e.target.checked)} /> Submit for Approval Queue</label>
              <label><input type="checkbox" checked={abEnabled} onChange={(e) => setAbEnabled(e.target.checked)} /> <FlaskConical size={12} /> Enable A/B Test</label>
            </div>

            {isQuietWarning && respectQuietHours && (
              <div style={{ fontSize: 12, color: '#fbbf24', marginBottom: 8 }}>
                Quiet Hours Notice: Target hour ({checkHour}:00) falls inside Quiet Hours ({qStart}:00–{qEnd}:00). Devices in night zones will automatically defer until {qEnd}:00 AM local time.
              </div>
            )}

            {abEnabled && (
              <div className="panel" style={{ background: 'var(--surface-2)', marginBottom: 10 }}>
                <div className="form-grid">
                  <label className="field"><span>Variant B Title</span><input value={abTitleB} onChange={(e) => setAbTitleB(e.target.value)} /></label>
                  <label className="field"><span>Variant B Body</span><input value={abBodyB} onChange={(e) => setAbBodyB(e.target.value)} /></label>
                  <label className="field"><span>Variant A Share %</span><input type="number" min={10} max={90} value={abSplitPct} onChange={(e) => setAbSplitPct(Number(e.target.value))} /></label>
                </div>
              </div>
            )}

            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn ghost" disabled={nSending} onClick={() => void submitNotification(false)}>
                {nSchedule || scheduleMode === 'USER_LOCAL_TIME' ? 'Schedule / Save' : submitForApproval ? 'Submit for Approval' : 'Save Draft'}
              </button>
              <button type="button" className="btn" disabled={nSending} onClick={triggerLiveSend}>
                <Send size={14} /> {nSending ? 'Processing...' : submitForApproval ? 'Submit Approval' : 'Send Now'}
              </button>
            </div>
          </div>

          {/* Right Panel: Expanded Android Notification Preview & Test Mode */}
          <div className="panel">
            <h4 style={{ marginTop: 0 }}><Eye size={15} style={{ verticalAlign: 'middle' }} /> Android Expanded Shade Preview ({activeLangTab.toUpperCase()})</h4>
            <div style={{
              borderRadius: 18,
              padding: 14,
              background: 'linear-gradient(145deg, #0f172a, #1e293b)',
              border: '1px solid rgba(255,255,255,0.14)',
              color: '#f8fafc',
              marginBottom: 14,
              boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
            }}>
              <div className="row" style={{ justifyContent: 'space-between', fontSize: 11, color: '#94a3b8', marginBottom: 8 }}>
                <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                  <span style={{
                    width: 20,
                    height: 20,
                    borderRadius: 6,
                    background: 'linear-gradient(135deg, #0f766e, #14b8a6)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    fontSize: 10,
                    color: '#fff',
                  }}>₹</span>
                  <span>Dukan Saathi • {nCategory} • now</span>
                </div>
                <span className={`badge ${nPriority === 'URGENT' ? 'off' : 'info'}`}>{nPriority}</span>
              </div>
              <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 4 }}>{previewTitle}</div>
              <div style={{ fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.4 }}>{previewBody}</div>
              {nImageUrl.trim() && (
                <div style={{ marginTop: 10 }}>
                  {imgPreviewStatus === 'error' ? (
                    <div style={{
                      padding: 10,
                      borderRadius: 10,
                      background: 'rgba(239, 68, 68, 0.14)',
                      border: '1px solid rgba(239, 68, 68, 0.4)',
                      fontSize: 11.5,
                      color: '#fca5a5',
                    }}>
                      {imgPreviewError || 'Attached image cannot be loaded.'}
                    </div>
                  ) : nImageUrl.trim().startsWith('https://') ? (
                    <>
                      <img
                        src={nImageUrl.trim()}
                        alt="Android BigPicture expanded preview"
                        style={{ width: '100%', maxHeight: 165, objectFit: 'cover', borderRadius: 10 }}
                      />
                      <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>Expanded Android BigPictureStyle</div>
                    </>
                  ) : null}
                </div>
              )}
              {(act1Label.trim() || act2Label.trim()) && (
                <div className="row" style={{ marginTop: 10, gap: 10, borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 8 }}>
                  {act1Label.trim() && <span style={{ color: '#5eead4', fontWeight: 700, fontSize: 12 }}>{act1Label.trim()}</span>}
                  {act2Label.trim() && <span style={{ color: '#5eead4', fontWeight: 700, fontSize: 12 }}>{act2Label.trim()}</span>}
                </div>
              )}
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              <strong style={{ fontSize: 13 }}>Send Test Notification (Single Device)</strong>
              <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: '4px 0 8px' }}>
                Dispatches only to the specified email's active device (defaults to your signed-in admin account).
              </p>
              <input
                type="email"
                placeholder="Test email (blank = your admin account)"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                style={{ width: '100%', marginBottom: 8 }}
              />
              <button type="button" className="btn ghost sm" style={{ width: '100%' }} onClick={() => void sendTestPush()}>
                <Sparkles size={13} /> Send Test to Device
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: CAMPAIGN HISTORY, APPROVALS & ANALYTICS */}
      {subTab === 'history' && (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Title, Category & Tags</th>
                  <th>Channel / Priority</th>
                  <th>Status / Approval</th>
                  <th>Sent / Delivered / Opened / Clicked / Failed</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {notifications.length === 0 ? (
                  <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>No notifications recorded yet.</td></tr>
                ) : notifications.map((n) => {
                  const id = String(n.id);
                  const sent = Number(n.sentCount ?? 0);
                  const deliv = Number(n.deliveredCount ?? 0);
                  const open = Number(n.openCount ?? 0);
                  const click = Number(n.clickCount ?? 0);
                  const fail = Number(n.failureCount ?? 0);
                  const openPct = sent > 0 ? Math.round((open / sent) * 100) : 0;
                  const ctrPct = sent > 0 ? Math.round((click / sent) * 100) : 0;
                  return (
                    <tr key={id}>
                      <td>
                        <strong>{String(n.title)}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{String(n.body)}</div>
                        <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                          <span className="badge info">{String(n.category ?? 'MARKETING')}</span>
                          {Boolean(n.abEnabled) && <span className="badge warn">A/B Test</span>}
                          {Boolean(n.syncInApp) && <span className="badge">In-App Sync</span>}
                          {Boolean(n.recurrenceRule && n.recurrenceRule !== 'NONE') && <span className="badge info">{String(n.recurrenceRule)}</span>}
                        </div>
                      </td>
                      <td>{String(n.channel)} • <span className={`badge ${n.priority === 'URGENT' ? 'off' : n.priority === 'HIGH' ? 'warn' : 'info'}`}>{String(n.priority)}</span></td>
                      <td>
                        <span className={`badge ${n.status === 'PUBLISHED' ? '' : ['FAILED', 'REJECTED', 'CANCELLED'].includes(String(n.status)) ? 'off' : 'warn'}`}>{String(n.status)}</span>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Approval: {String(n.approvalStatus ?? 'APPROVED')}</div>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        <div>Sent: <strong>{sent}</strong> • Deliv: {deliv} • Fail: {fail}</div>
                        <div style={{ color: 'var(--muted)' }}>Opened: {open} ({openPct}%) • Clicked: {click} ({ctrPct}%)</div>
                      </td>
                      <td className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
                        {n.approvalStatus === 'PENDING_APPROVAL' && (
                          <>
                            <button className="btn sm" onClick={async () => {
                              try {
                                const res = await apiFetch<Rec>(`/admin/notifications/${id}/approve`, { method: 'POST' }, token);
                                await onReload();
                                handleDispatchFeedback(res, 'Approved & dispatched.');
                              } catch (err) { onToast((err as Error).message); }
                            }}><CheckCircle2 size={12} /> Approve</button>
                            <button className="btn danger sm" onClick={async () => {
                              await apiFetch(`/admin/notifications/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason: 'Rejected by Super Admin' }) }, token);
                              await onReload();
                            }}><XCircle size={12} /> Reject</button>
                          </>
                        )}
                        {['HOLD', 'SCHEDULED'].includes(String(n.status)) && (
                          <button className="btn ghost sm" onClick={async () => {
                            await apiFetch(`/admin/notifications/${id}/cancel`, { method: 'POST' }, token);
                            await onReload();
                            onToast('Cancelled.');
                          }}>Cancel</button>
                        )}
                        {['DRAFT', 'SCHEDULED'].includes(String(n.status)) && n.approvalStatus === 'APPROVED' && (
                          <button className="btn sm" onClick={async () => {
                            try {
                              const res = await apiFetch<Rec>(`/admin/notifications/${id}/publish`, { method: 'POST' }, token);
                              await onReload();
                              handleDispatchFeedback(res, 'Published.');
                            } catch (err) { onToast((err as Error).message); }
                          }}>Publish</button>
                        )}
                        {n.channel === 'PUSH' && (
                          <>
                            <button className="btn ghost sm" onClick={async () => {
                              const data = await apiFetch<Rec>(`/admin/notifications/${id}/analytics`, {}, token);
                              setAnalyticsModalData(data);
                            }}>Analytics</button>
                            <button className="btn ghost sm" onClick={async () => {
                              setDeliveryModalId(id);
                              setDeliveryLogs(await apiFetch<Rec[]>(`/admin/notifications/${id}/deliveries`, {}, token));
                            }}>Deliveries</button>
                            <button className="btn ghost sm" onClick={() => void downloadAuthenticatedCsv(id).catch((e) => onToast((e as Error).message))}><Download size={12} /> CSV</button>
                          </>
                        )}
                        {n.channel === 'PUSH' && (fail > 0 || n.status === 'FAILED') && (
                          <button className="btn sm" onClick={async () => {
                            const res = await apiFetch<Rec>(`/admin/notifications/${id}/retry`, { method: 'POST' }, token);
                            await onReload();
                            handleDispatchFeedback(res, 'Retry executed.');
                          }}>Retry</button>
                        )}
                        <button className="btn danger sm" onClick={() => onConfirm('Delete Notification', 'Delete this notification?', async () => {
                          await apiFetch(`/admin/notifications/${id}`, { method: 'DELETE' }, token);
                          await onReload();
                        })}><Trash2 size={12} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {analyticsModalData && (() => {
            const ov = (analyticsModalData.overall ?? {}) as Rec;
            const va = (analyticsModalData.variantA ?? {}) as Rec;
            const vb = (analyticsModalData.variantB ?? {}) as Rec;
            const nMeta = (analyticsModalData.notification ?? {}) as Rec;
            return (
              <div className="panel" style={{ marginTop: 14, background: 'var(--surface-2)' }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <strong>Engagement & A/B Comparison — {String(nMeta.title)}</strong>
                  <button className="btn ghost sm" onClick={() => setAnalyticsModalData(null)}>Close</button>
                </div>
                <div className="kpi-grid" style={{ marginBottom: 10 }}>
                  <div className="kpi-card"><span>Sent</span><strong>{String(ov.sent ?? 0)}</strong></div>
                  <div className="kpi-card"><span>Delivered</span><strong>{String(ov.delivered ?? 0)}</strong></div>
                  <div className="kpi-card"><span>Open Rate</span><strong>{String(ov.openRatePct ?? 0)}%</strong></div>
                  <div className="kpi-card"><span>Click CTR</span><strong>{String(ov.ctrPct ?? 0)}%</strong></div>
                  <div className="kpi-card"><span>Retry Rounds</span><strong>{String(nMeta.retryAttempts ?? 0)}</strong></div>
                </div>
                {Boolean(nMeta.abEnabled) && (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Variant</th><th>Sent</th><th>Opened (Rate)</th><th>Clicked (CTR)</th></tr></thead>
                      <tbody>
                        <tr><td><strong>Variant A</strong></td><td>{String(va.sent ?? 0)}</td><td>{String(va.opened ?? 0)} ({String(va.openRatePct ?? 0)}%)</td><td>{String(va.clicked ?? 0)} ({String(va.ctrPct ?? 0)}%)</td></tr>
                        <tr><td><strong>Variant B</strong></td><td>{String(vb.sent ?? 0)}</td><td>{String(vb.opened ?? 0)} ({String(vb.openRatePct ?? 0)}%)</td><td>{String(vb.clicked ?? 0)} ({String(vb.ctrPct ?? 0)}%)</td></tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}

          {deliveryModalId && (
            <div className="panel" style={{ marginTop: 14, background: 'var(--surface-2)' }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <div>
                  <strong>Per-Device FCM Delivery & Image Render Audit</strong>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                    Notification ID: <code>{deliveryModalId}</code> • FCM Acceptance is tracked separately from actual device image render
                  </div>
                </div>
                <button className="btn ghost sm" onClick={() => setDeliveryModalId(null)}>Close</button>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Device / City / TZ</th>
                      <th>Token</th>
                      <th>Image URL & Device Render</th>
                      <th>FCM Status</th>
                      <th>Attempts</th>
                      <th>Failure / Image Error Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveryLogs.length === 0 ? (
                      <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>No device delivery logs recorded yet.</td></tr>
                    ) : deliveryLogs.map((dl) => {
                      const dev = dl.deviceToken as Rec | undefined;
                      const dlImg = String(dl.imageUrl || '');
                      const imgStat = String(dl.imageStatus || (dlImg ? 'FCM_ACCEPTED' : 'NONE'));
                      return (
                        <tr key={String(dl.id)}>
                          <td>{String(dev?.platform ?? 'ANDROID')} • {String(dev?.city || '-')} ({String(dl.deviceTimezone || dev?.timezone || '')})</td>
                          <td><code>{String(dl.tokenMasked)}</code> • <span className="badge info">{String(dl.abVariant ?? 'A')}</span></td>
                          <td>
                            {dlImg ? (
                              <div style={{ fontSize: 11 }}>
                                <span className={`badge ${imgStat === 'RENDERED' ? '' : imgStat === 'FAILED' ? 'off' : 'warn'}`}>
                                  {imgStat === 'FCM_ACCEPTED' ? 'FCM ACCEPTED (Device Unconfirmed)' : imgStat}
                                </span>
                                <div style={{ marginTop: 3 }}>
                                  <a href={dlImg} target="_blank" rel="noreferrer" style={{ color: '#5eead4' }}>
                                    {dlImg.length > 42 ? `${dlImg.slice(0, 40)}...` : dlImg}
                                  </a>
                                </div>
                              </div>
                            ) : (
                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>Text Only</span>
                            )}
                          </td>
                          <td><span className={`badge ${['SENT', 'DELIVERED', 'OPENED', 'CLICKED'].includes(String(dl.status)) ? '' : 'off'}`}>{String(dl.status)}</span></td>
                          <td>{String(dl.attemptCount ?? 1)}</td>
                          <td style={{ fontSize: 11.5 }}>{String(dl.imageError || dl.errorCode || dl.errorMessage || dl.providerMessageId || '-')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: SEGMENTS MANAGER */}
      {subTab === 'segments' && (
        <div className="panel">
          <h4 style={{ marginTop: 0 }}>Create Reusable Audience Segment (uses Compose Filters)</h4>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch('/admin/notifications/segments', {
                  method: 'POST',
                  body: JSON.stringify({
                    name: newSegName.trim(),
                    description: newSegDesc.trim(),
                    rulesJson: {
                      ...(segPlans.length ? { plans: segPlans } : { plan: 'ALL' }),
                      ...(segCity.trim() ? { city: segCity.trim() } : {}),
                      ...(segActivity !== 'ALL' ? { activityStatus: segActivity } : {}),
                      ...(segPlatform !== 'ALL' ? { platform: segPlatform } : {}),
                      ...(nLang !== 'ALL' ? { language: nLang } : {}),
                    },
                  }),
                }, token);
                setNewSegName('');
                setNewSegDesc('');
                await refreshMeta();
                onToast('Saved reusable segment.');
              } catch (err) { onToast((err as Error).message); }
            }}
            className="form-grid"
            style={{ marginBottom: 14 }}
          >
            <label className="field"><span>Segment Name *</span><input required value={newSegName} onChange={(e) => setNewSegName(e.target.value)} placeholder="e.g. Delhi PRO Shops" /></label>
            <label className="field"><span>City Filter</span><input value={segCity} onChange={(e) => setSegCity(e.target.value)} placeholder="Delhi" /></label>
            <label className="field"><span>Activity</span><select value={segActivity} onChange={(e) => setSegActivity(e.target.value)}><option value="ALL">All</option><option value="INACTIVE_7D">Inactive 7d+</option><option value="ACTIVE_7D">Active 7d</option></select></label>
            <label className="field"><span>Description</span><input value={newSegDesc} onChange={(e) => setNewSegDesc(e.target.value)} /></label>
            <div style={{ display: 'flex', alignItems: 'end' }}><button className="btn" type="submit"><Plus size={13} /> Save Segment</button></div>
          </form>

          <table>
            <thead><tr><th>Name</th><th>Rules</th><th>Actions</th></tr></thead>
            <tbody>
              {segments.map((s) => (
                <tr key={String(s.id)}>
                  <td><strong>{String(s.name)}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{String(s.description)}</div></td>
                  <td><code style={{ fontSize: 11 }}>{JSON.stringify(s.rulesJson)}</code></td>
                  <td className="row">
                    <button className="btn ghost sm" onClick={() => { setSelectedSegmentId(String(s.id)); setSubTab('compose'); }}>Use</button>
                    <button className="btn danger sm" onClick={async () => {
                      await apiFetch(`/admin/notifications/segments/${String(s.id)}`, { method: 'DELETE' }, token);
                      await refreshMeta();
                    }}><Trash2 size={12} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SUBTAB 4: TEMPLATES MANAGER */}
      {subTab === 'templates' && (
        <div className="panel">
          <h4 style={{ marginTop: 0 }}>Reusable Personalized Notification Templates</h4>
          <p style={{ fontSize: 12, color: 'var(--muted)' }}>Click "Save Template" inside Compose & Preview to add new templates with dynamic tokens and multi-language copy.</p>
          <table>
            <thead><tr><th>Name</th><th>Category</th><th>Template Copy</th><th>Actions</th></tr></thead>
            <tbody>
              {templates.map((t) => (
                <tr key={String(t.id)}>
                  <td><strong>{String(t.name)}</strong></td>
                  <td><span className="badge info">{String(t.category)}</span></td>
                  <td><div>{String(t.titleTemplate)}</div><div style={{ fontSize: 11, color: 'var(--muted)' }}>{String(t.bodyTemplate)}</div></td>
                  <td className="row">
                    <button className="btn sm" onClick={() => { applyTemplate(String(t.id)); setSubTab('compose'); }}>Use</button>
                    <button className="btn danger sm" onClick={async () => {
                      await apiFetch(`/admin/notifications/templates/${String(t.id)}`, { method: 'DELETE' }, token);
                      await refreshMeta();
                    }}><Trash2 size={12} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SUBTAB 5: QUIET HOURS, QoS RATE LIMITS & APPROVAL SETTINGS */}
      {subTab === 'settings' && (
        <div className="panel">
          <h4 style={{ marginTop: 0 }}>Quiet Hours, Rate-Limiting & Approval Safeguards</h4>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const updated = await apiFetch<Rec>(
                  '/admin/notifications/settings',
                  {
                    method: 'PUT',
                    body: JSON.stringify({
                      maxPerHour: Number(rateSettings.maxPerHour ?? 1000),
                      maxCampaignsPerHour: Number(rateSettings.maxCampaignsPerHour ?? 10),
                      quietStartHour: Number(rateSettings.quietStartHour ?? 22),
                      quietEndHour: Number(rateSettings.quietEndHour ?? 7),
                      undoHoldSeconds: Number(rateSettings.undoHoldSeconds ?? 30),
                      requireApprovalForUrgent: Boolean(rateSettings.requireApprovalForUrgent),
                    }),
                  },
                  token,
                );
                setRateSettings(updated);
                onToast('Safeguard & QoS settings saved.');
              } catch (err) { onToast((err as Error).message); }
            }}
            className="form-grid"
          >
            <label className="field"><span>Max Device Pushes / Hour</span><input type="number" min={1} value={Number(rateSettings.maxPerHour ?? 1000)} onChange={(e) => setRateSettings((s) => ({ ...s, maxPerHour: Number(e.target.value) }))} /></label>
            <label className="field"><span>Max Campaigns / Hour</span><input type="number" min={1} value={Number(rateSettings.maxCampaignsPerHour ?? 10)} onChange={(e) => setRateSettings((s) => ({ ...s, maxCampaignsPerHour: Number(e.target.value) }))} /></label>
            <label className="field"><span>Quiet Hours Start (0-23)</span><input type="number" min={0} max={23} value={Number(rateSettings.quietStartHour ?? 22)} onChange={(e) => setRateSettings((s) => ({ ...s, quietStartHour: Number(e.target.value) }))} /></label>
            <label className="field"><span>Quiet Hours End (0-23)</span><input type="number" min={0} max={23} value={Number(rateSettings.quietEndHour ?? 7)} onChange={(e) => setRateSettings((s) => ({ ...s, quietEndHour: Number(e.target.value) }))} /></label>
            <label className="field"><span>Undo Hold Window (Seconds)</span><input type="number" min={0} max={300} value={Number(rateSettings.undoHoldSeconds ?? 30)} onChange={(e) => setRateSettings((s) => ({ ...s, undoHoldSeconds: Number(e.target.value) }))} /></label>
            <label className="field">
              <span>Require Super Admin Approval for URGENT</span>
              <select value={String(Boolean(rateSettings.requireApprovalForUrgent))} onChange={(e) => setRateSettings((s) => ({ ...s, requireApprovalForUrgent: e.target.value === 'true' }))}>
                <option value="true">Enabled</option>
                <option value="false">Disabled</option>
              </select>
            </label>
            <div style={{ display: 'flex', alignItems: 'end' }}><button className="btn" type="submit">Save Safeguards</button></div>
          </form>
        </div>
      )}

      {/* SUBTAB 6: MULTI-LANGUAGE CMS */}
      {subTab === 'cms' && (
        <div className="panel">
          <h4 style={{ marginTop: 0 }}>Multi-Language CMS (Legal, Help, FAQ, Tutorials)</h4>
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
                {cmsArticles.map((a) => (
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
      )}
    </div>
  );
}
