// Port dari static/js/api.js: cookie sesi + X-CSRF-Token + X-Tenant-Id,
// retry CSRF sekali pada 403 csrf murni, dan pemetaan error quota/suspended/tenant.
export class ApiError extends Error {
  status: number;
  code: string;
  resource: string;
  limit?: number;
  network: boolean;

  constructor(message: string, init: { status?: number; code?: string; resource?: string; limit?: number; network?: boolean } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = init.status ?? 0;
    this.code = init.code ?? '';
    this.resource = init.resource ?? '';
    this.limit = init.limit;
    this.network = init.network ?? false;
  }
}

function readCookie(name: string): string {
  for (const part of document.cookie.split(';')) {
    const [key, value] = part.trim().split('=');
    if (key === name) {
      try {
        return decodeURIComponent(value || '');
      } catch {
        return value || '';
      }
    }
  }
  return '';
}

export type ApiOptions = {
  method?: string;
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
};

type ErrorBody = { error?: string; code?: string; resource?: string; limit?: number };

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, signal } = options;
  const upper = method.toUpperCase();
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(upper);

  const buildInit = (csrf: string): RequestInit => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (isMutation && csrf) headers['X-CSRF-Token'] = csrf;
    let tenant = '';
    try {
      tenant = localStorage.getItem('tenant') || '';
    } catch {
      tenant = '';
    }
    if (tenant) headers['X-Tenant-Id'] = tenant;
    const init: RequestInit = { method: upper, headers, signal, credentials: 'same-origin' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return init;
  };

  let res: Response;
  try {
    res = await fetch(path, buildInit(readCookie('csrf_token')));
    if (res.status === 403 && isMutation && path !== '/api/csrf') {
      let csrfError = false;
      try {
        const parsed = (await res.clone().json()) as ErrorBody;
        csrfError = Boolean(parsed && !parsed.code && /csrf/i.test(String(parsed.error || '')));
      } catch {
        csrfError = false;
      }
      if (csrfError) {
        const probe = await fetch('/api/csrf', { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        if (probe.ok) {
          const fresh = readCookie('csrf_token');
          if (fresh) res = await fetch(path, buildInit(fresh));
        }
      }
    }
  } catch (err) {
    if (err && (err as Error).name === 'AbortError') throw err;
    throw new ApiError('Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.', { network: true });
  }

  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const bodyObj = (data && typeof data === 'object' ? data : {}) as ErrorBody;
    let message = bodyObj.error || `Permintaan gagal (${res.status}).`;
    if (bodyObj.code === 'quota_exceeded') {
      const resource = { products: 'produk', users: 'pengguna', locations: 'lokasi' }[bodyObj.resource ?? ''] || bodyObj.resource || '';
      const limit = Number.isFinite(bodyObj.limit) ? ` (batas ${bodyObj.limit})` : '';
      message = `Kuota ${resource ? `${resource} ` : ''}tercapai${limit}.`.replace('  ', ' ');
    } else if (bodyObj.code === 'tenant_suspended') {
      message = bodyObj.error || 'Workspace sedang dinonaktifkan.';
    } else if (res.status === 404 && /tenant/i.test(message)) {
      message = 'Tenant tidak ditemukan. Periksa tenant aktif lalu coba lagi.';
    }
    if (auth && res.status === 401) {
      window.dispatchEvent(new CustomEvent('kb:unauthorized'));
    }
    throw new ApiError(message, {
      status: res.status,
      code: bodyObj.code || '',
      resource: bodyObj.resource || '',
      limit: bodyObj.limit,
    });
  }
  return data as T;
}
