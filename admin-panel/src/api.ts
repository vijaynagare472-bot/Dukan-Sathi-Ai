const DEFAULT_PROD_API = 'https://dukan-sathi-api.ds-worker-proxy.workers.dev/api/v1';

export const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  (import.meta.env.PROD ? DEFAULT_PROD_API : '/api/v1');

export interface AdminSession {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    displayName: string | null;
    email: string | null;
    phone: string | null;
    isSuperAdmin: boolean;
  };
}

const STORAGE_KEY = 'ds_admin_session_v1';

export function loadSession(): AdminSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AdminSession;
  } catch {
    return null;
  }
}

export function saveSession(s: AdminSession | null) {
  if (!s) {
    sessionStorage.removeItem(STORAGE_KEY);
  } else {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  }
}

let refreshInFlight: Promise<AdminSession | null> | null = null;

async function tryRefreshSession(): Promise<AdminSession | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const cur = loadSession();
    if (!cur?.refreshToken) return null;
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: cur.refreshToken }),
      });
      if (!res.ok) return null;
      const next = (await res.json()) as AdminSession;
      if (!next?.accessToken) return null;
      saveSession(next);
      window.dispatchEvent(new CustomEvent('ds-session-updated', { detail: next }));
      return next;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
  _retried = false,
): Promise<T> {
  const latestToken = token ? loadSession()?.accessToken || token : undefined;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (latestToken) headers.Authorization = `Bearer ${latestToken}`;

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && latestToken && !_retried && !path.startsWith('/auth/')) {
    const refreshed = await tryRefreshSession();
    if (refreshed?.accessToken) {
      return apiFetch<T>(path, options, refreshed.accessToken, true);
    }
    saveSession(null);
    window.dispatchEvent(new CustomEvent('ds-session-expired'));
    throw new Error('Session expired — please sign in again.');
  }

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { message?: string | string[] };
      if (err.message) {
        msg = Array.isArray(err.message) ? err.message.join(', ') : err.message;
      }
    } catch {
      /* ignore non-JSON body */
    }
    throw new Error(msg);
  }
  const text = await res.text();
  if (!text) return {} as T;
  if (text.trimStart().startsWith('<')) {
    throw new Error(`Received HTML instead of API JSON from ${API_BASE}${path}`);
  }
  return JSON.parse(text) as T;
}

export async function downloadCsv(entity: string, token: string) {
  const res = await fetch(`${API_BASE}/admin/export/${encodeURIComponent(entity)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dukan-saathi-${entity}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function uploadMediaViaPresign(
  file: File,
  category: string,
  token: string,
  tags: string[] = [],
) {
  const pre = await apiFetch<{ bucket: string; key: string; uploadUrl: string }>(
    '/admin/media/presign-upload',
    {
      method: 'POST',
      body: JSON.stringify({
        category,
        fileName: file.name,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
      }),
    },
    token,
  );
  const putRes = await fetch(pre.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  if (!putRes.ok) throw new Error(`S3 upload failed (HTTP ${putRes.status})`);

  return apiFetch<{ id: string; key: string; downloadUrl: string; publicUrl?: string; fileName: string }>(
    '/admin/media/confirm',
    {
      method: 'POST',
      body: JSON.stringify({
        key: pre.key,
        fileName: file.name,
        category,
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        tags,
      }),
    },
    token,
  );
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4']);

function inferMediaMime(file: File): string {
  const t = (file.type || '').toLowerCase();
  if (ALLOWED_MEDIA_TYPES.has(t)) return t;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  return '';
}

async function computeSha256Hex(file: File): Promise<string> {
  try {
    if (!window.crypto?.subtle) return '';
    const buf = await file.arrayBuffer();
    const hash = await window.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

function readMediaDimensions(file: File, mime: string): Promise<{ widthPx?: number; heightPx?: number; durationMs?: number }> {
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(file);
    if (mime === 'video/mp4') {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => {
        const res = {
          widthPx: v.videoWidth || undefined,
          heightPx: v.videoHeight || undefined,
          durationMs: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : undefined,
        };
        URL.revokeObjectURL(objUrl);
        resolve(res);
      };
      v.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve({});
      };
      v.src = objUrl;
      return;
    }
    const img = new window.Image();
    img.onload = () => {
      const res = { widthPx: img.naturalWidth || undefined, heightPx: img.naturalHeight || undefined };
      URL.revokeObjectURL(objUrl);
      resolve(res);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve({});
    };
    img.src = objUrl;
  });
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
}

function xhrUploadWithProgress(
  method: string,
  url: string,
  body: XMLHttpRequestBodyInit,
  headers: Record<string, string>,
  onProgress: (pct: number) => void,
): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(95, Math.round((evt.loaded / evt.total) * 95)));
      }
    };
    xhr.onload = () => resolve({ status: xhr.status, responseText: xhr.responseText || '' });
    xhr.onerror = () => reject(new Error('Network upload error'));
    xhr.ontimeout = () => reject(new Error('Upload timed out'));
    xhr.timeout = 120_000;
    xhr.send(body);
  });
}

export interface UploadedMediaResult {
  id: string;
  publicUrl: string;
  sizeBytes: number;
  contentType: string;
  widthPx?: number;
  heightPx?: number;
  durationMs?: number;
  duplicateWarning?: string | null;
  sizeWarning?: string;
}

export async function uploadAdminMediaFile(
  file: File,
  category: string,
  token: string,
  onProgress: (pct: number) => void,
  tags: string[] = ['admin'],
  options?: { imagesOnly?: boolean },
): Promise<UploadedMediaResult> {
  const mime = inferMediaMime(file);
  if (!mime || (options?.imagesOnly && !ALLOWED_IMAGE_TYPES.has(mime))) {
    throw new Error(
      options?.imagesOnly
        ? 'Unsupported format. Please upload JPG, JPEG, PNG, or WEBP.'
        : 'Unsupported format. Supported formats: JPG, JPEG, PNG, WEBP, GIF, MP4.',
    );
  }
  if (file.size <= 0) {
    throw new Error('Selected file is empty.');
  }
  const maxBytes = mime === 'video/mp4' ? 25 * 1024 * 1024 : 10 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(`File exceeds ${Math.round(maxBytes / (1024 * 1024))} MB upload limit.`);
  }
  const sizeWarning =
    mime === 'image/gif' && file.size > 350 * 1024
      ? `GIF is ${Math.round(file.size / 1024)} KB. Keeping GIFs under 350 KB ensures ultra-smooth Android scrolling.`
      : mime !== 'video/mp4' && file.size > 1024 * 1024
        ? `File is ${(file.size / (1024 * 1024)).toFixed(2)} MB.`
        : undefined;

  onProgress(5);
  const [dims, sha256] = await Promise.all([readMediaDimensions(file, mime), computeSha256Hex(file)]);
  const effectiveCategory = mime === 'video/mp4' ? 'VIDEO' : category;

  try {
    const pre = await apiFetch<{ bucket: string; key: string; uploadUrl: string }>(
      '/admin/media/presign-upload',
      {
        method: 'POST',
        body: JSON.stringify({
          category: effectiveCategory,
          fileName: file.name,
          contentType: mime,
          sizeBytes: file.size,
        }),
      },
      token,
    );
    const put = await xhrUploadWithProgress('PUT', pre.uploadUrl, file, { 'Content-Type': mime }, onProgress);
    if (put.status < 200 || put.status >= 300) {
      throw new Error(`Direct S3 PUT HTTP ${put.status}`);
    }
    const conf = await apiFetch<{ id: string; publicUrl?: string; downloadUrl?: string; duplicateWarning?: string | null }>(
      '/admin/media/confirm',
      {
        method: 'POST',
        body: JSON.stringify({
          key: pre.key,
          fileName: file.name,
          category: effectiveCategory,
          contentType: mime,
          sizeBytes: file.size,
          ...dims,
          sha256,
          tags,
        }),
      },
      token,
    );
    onProgress(100);
    return {
      id: conf.id,
      publicUrl: conf.publicUrl || conf.downloadUrl || '',
      sizeBytes: file.size,
      contentType: mime,
      ...dims,
      duplicateWarning: conf.duplicateWarning,
      sizeWarning,
    };
  } catch {
    if (file.size > 11 * 1024 * 1024) {
      throw new Error('Large video upload requires direct S3 PUT; please verify S3 CORS or pick a file under 11 MB.');
    }
    const latestToken = loadSession()?.accessToken || token;
    const base64Data = await readFileAsBase64(file);
    const res = await xhrUploadWithProgress(
      'POST',
      `${API_BASE}/admin/media/upload-base64`,
      JSON.stringify({
        category: effectiveCategory,
        fileName: file.name,
        contentType: mime,
        base64Data,
        ...dims,
        tags,
      }),
      {
        'Content-Type': 'application/json',
        ...(latestToken ? { Authorization: `Bearer ${latestToken}` } : {}),
      },
      onProgress,
    );
    if (res.status < 200 || res.status >= 300) {
      let msg = `Upload failed (HTTP ${res.status})`;
      try {
        const parsed = JSON.parse(res.responseText) as { message?: string | string[] };
        if (parsed.message) msg = Array.isArray(parsed.message) ? parsed.message.join(', ') : parsed.message;
      } catch {
        /* ignore */
      }
      throw new Error(msg);
    }
    const data = JSON.parse(res.responseText) as { id: string; publicUrl?: string; downloadUrl?: string; duplicateWarning?: string | null };
    onProgress(100);
    return {
      id: data.id,
      publicUrl: data.publicUrl || data.downloadUrl || '',
      sizeBytes: file.size,
      contentType: mime,
      ...dims,
      duplicateWarning: data.duplicateWarning,
      sizeWarning,
    };
  }
}

export async function uploadNotificationImage(
  file: File,
  token: string,
  onProgress: (pct: number) => void,
): Promise<UploadedMediaResult> {
  return uploadAdminMediaFile(file, 'NOTIFICATION_IMAGE', token, onProgress, ['notification'], { imagesOnly: true });
}
