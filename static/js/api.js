/* ===== HTTP client ===== */
function readCookie(name) {
  for (const part of document.cookie.split(';')) {
    const [key, value] = part.trim().split('=');
    if (key === name) return decodeURIComponent(value || '');
  }
  return '';
}

export async function api(path, options = {}) {
  const { method = 'GET', body, auth = true, signal } = options;
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());

  const buildInit = (csrf) => {
    const headers = { Accept: 'application/json' };
    if (isMutation && csrf) headers['X-CSRF-Token'] = csrf;
    const tenant = localStorage.getItem('tenant') || '';
    if (tenant) headers['X-Tenant-Id'] = tenant;
    const init = { method, headers, signal };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return init;
  };

  let res;
  try {
    res = await fetch(path, buildInit(readCookie('csrf_token')));
    // Hanya 403 karena token CSRF basi yang diulang; quota/tenant suspended
    // diteruskan sebagai error jelas ke UI tanpa retry atau redirect.
    if (res.status === 403 && isMutation && path !== '/api/csrf') {
      let csrfError = false;
      try {
        const body = await res.clone().json();
        csrfError = Boolean(body && !body.code && /csrf/i.test(String(body.error || '')));
      } catch {
        csrfError = false;
      }
      if (csrfError) {
        const probe = await fetch('/api/csrf', { headers: { Accept: 'application/json' } });
        if (probe.ok) {
          const fresh = readCookie('csrf_token');
          if (fresh) res = await fetch(path, buildInit(fresh));
        }
      }
    }
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    const e = new Error('Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.');
    e.network = true;
    throw e;
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }

  if (!res.ok) {
    // 403 quota/suspended dan 404 tenant: error jelas untuk toast/panel pemanggil.
    // Hanya 401 yang memicu kb:unauthorized → redirect login (lihat bawah).
    let message = (data && data.error) || `Permintaan gagal (${res.status}).`;
    if (data?.code === 'quota_exceeded') {
      const resource = { products: 'produk', users: 'pengguna', locations: 'lokasi' }[data.resource] || data.resource || '';
      const limit = Number.isFinite(data.limit) ? ` (batas ${data.limit})` : '';
      message = `Kuota ${resource ? `${resource} ` : ''}tercapai${limit}.`.replace('  ', ' ');
    } else if (data?.code === 'tenant_suspended') {
      message = data.error || 'Workspace sedang dinonaktifkan.';
    } else if (res.status === 404 && /tenant/i.test(message)) {
      message = 'Tenant tidak ditemukan. Periksa tenant aktif lalu coba lagi.';
    }
    const err = new Error(message);
    err.status = res.status;
    err.code = data?.code || '';
    err.resource = data?.resource || '';
    err.limit = data?.limit;
    if (auth && res.status === 401) {
      window.dispatchEvent(new CustomEvent('kb:unauthorized'));
    }
    throw err;
  }
  return data;
}
