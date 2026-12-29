/* ===== CSV import dialog ===== */
import { api } from './api.js';
import { state } from './state.js';
import { $, escapeHTML, parseCSV, parseLooseInt } from './util.js';
import { toastSuccess } from './toast.js';
import { setBusy } from './product-helpers.js';

const $id = (id) => document.getElementById(id);

const ALIASES = {
  name: ['nama', 'name', 'namaproduk', 'product', 'produk'],
  sku: ['sku', 'kode', 'kodesku', 'kodebarang'],
  motif: ['motif'],
  category: ['kategori', 'category', 'jenis'],
  material: ['bahan', 'material'],
  origin: ['asal', 'asaldaerah', 'origin'],
  supplier: ['supplier', 'pemasok'],
  description: ['deskripsi', 'description', 'keterangan', 'catatan'],
  price: ['harga', 'hargajual', 'price'],
  cost: ['hargapokok', 'hpp', 'cost', 'modal', 'hargabeli'],
  stock: ['stok', 'stock', 'jumlah', 'qty'],
  min_stock: ['stokmin', 'stokminimum', 'minstock', 'minstok', 'minimum']
};

let handlers = {};
let importBusy = false;

function normHeader(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function mapHeaders(headerRow) {
  const normalized = headerRow.map(normHeader);
  const map = {};
  for (const [key, aliases] of Object.entries(ALIASES)) {
    const idx = normalized.findIndex((h) => aliases.includes(h));
    if (idx >= 0) map[key] = idx;
  }
  return map;
}

function showImportResult(message, kind = '', details = []) {
  const el = $id('importResult');
  if (!el) return;
  el.className = `import-result show${kind ? ` ${kind}` : ''}`;
  const list = details.length
    ? `<ul>${details.slice(0, 10).map((d) => `<li>${escapeHTML(d)}</li>`).join('')}${details.length > 10 ? `<li>…dan ${details.length - 10} masalah lainnya.</li>` : ''}</ul>`
    : '';
  el.innerHTML = `${escapeHTML(message)}${list}`;
}

export function openImportDialog() {
  const dialog = $id('importDialog');
  const file = $id('importFile');
  const result = $id('importResult');
  if (!dialog) return;
  importBusy = false;
  if (file) file.value = '';
  if (result) {
    result.className = 'import-result';
    result.innerHTML = '';
  }
  if (!dialog.open) dialog.showModal();
  requestAnimationFrame(() => file?.focus());
}

async function submitImport() {
  if (importBusy) return;
  const fileInput = $id('importFile');
  const file = fileInput?.files?.[0];
  if (!file) {
    showImportResult('Pilih file CSV terlebih dahulu.', 'err');
    fileInput?.focus();
    return;
  }

  const btn = $id('doImportBtn');
  importBusy = true;
  setBusy(btn, true);
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('Ukuran file melebihi 2 MB. Pecah file menjadi beberapa bagian.');
    const text = await file.text();
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('File CSV kosong atau hanya berisi baris header.');

    const map = mapHeaders(rows[0]);
    const missing = [];
    if (map.name == null) missing.push('Nama');
    if (map.category == null) missing.push('Kategori');
    if (missing.length) {
      throw new Error(`Header wajib memuat kolom ${missing.join(' dan ')}. Contoh: Nama,Motif,Kategori,Harga,Stok`);
    }

    const dataRows = rows.slice(1);
    if (dataRows.length > 500) throw new Error('Maksimal 500 baris produk per impor. Pecah file menjadi beberapa bagian.');

    const errors = [];
    const valid = [];
    dataRows.forEach((cells, index) => {
      const rowNo = index + 2;
      const get = (key) => (map[key] == null ? '' : String(cells[map[key]] ?? '').trim());
      const name = get('name');
      const category = get('category');
      if (!name) { errors.push(`Baris ${rowNo}: nama produk wajib diisi.`); return; }
      if (!category) { errors.push(`Baris ${rowNo}: kategori wajib diisi.`); return; }
      const sku = get('sku').toUpperCase();
      if (sku && !/^[A-Z0-9-]{1,24}$/.test(sku)) {
        errors.push(`Baris ${rowNo}: SKU hanya boleh huruf, angka, dan tanda hubung (maks. 24 karakter).`);
        return;
      }
      const price = get('price') === '' ? 0 : parseLooseInt(get('price'), NaN);
      const cost = get('cost') === '' ? 0 : parseLooseInt(get('cost'), NaN);
      const stock = get('stock') === '' ? 0 : parseLooseInt(get('stock'), NaN);
      const minRaw = get('min_stock');
      const minStock = minRaw === '' ? 5 : parseLooseInt(minRaw, NaN);
      if (![price, cost, stock, minStock].every((n) => Number.isFinite(n) && n >= 0)) {
        errors.push(`Baris ${rowNo}: harga, harga pokok, stok, atau stok minimum tidak valid.`);
        return;
      }
      valid.push({
        rowNo,
        payload: {
          sku,
          name,
          motif: get('motif'),
          category,
          material: get('material'),
          origin: get('origin'),
          supplier: get('supplier'),
          description: get('description'),
          price,
          cost,
          stock,
          min_stock: minStock
        }
      });
    });

    if (!valid.length) {
      showImportResult('Tidak ada baris valid untuk diimpor.', 'err', errors);
      return;
    }

    let ok = 0;
    for (const item of valid) {
      try {
        await api('/api/products', { method: 'POST', body: item.payload });
        ok++;
      } catch (err) {
        errors.push(`Baris ${item.rowNo}: ${err.message}`);
      }
    }

    if (ok > 0) {
      state.selected.clear();
      await handlers.refresh?.();
    }
    const summary = `${ok} produk berhasil diimpor${errors.length ? `, ${errors.length} baris bermasalah` : ''}.`;
    showImportResult(summary, errors.length ? (ok > 0 ? 'warn' : 'err') : 'ok', errors);
    if (ok > 0) toastSuccess(`${ok} produk diimpor dari CSV.`);
  } catch (err) {
    showImportResult(err.message || 'Gagal mengimpor file CSV.', 'err');
  } finally {
    importBusy = false;
    setBusy(btn, false);
  }
}

export function initImportDialog(nextHandlers = {}) {
  handlers = nextHandlers;
  $id('doImportBtn')?.addEventListener('click', submitImport);
  $id('cancelImportBtn')?.addEventListener('click', () => $id('importDialog')?.close());
  $id('importFile')?.addEventListener('change', () => {
    const result = $id('importResult');
    if (result) {
      result.className = 'import-result';
      result.innerHTML = '';
    }
  });
}
