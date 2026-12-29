/* ===== Orders local preferences (sort, hide cancelled) and draft storage ===== */
const PREFS_KEY = 'kb-order-prefs';
const DRAFT_KEY = 'kb-order-draft';

export const ORDER_SORTS = [
  { value: 'newest', label: 'Terbaru' },
  { value: 'oldest', label: 'Terlama' },
  { value: 'total-desc', label: 'Total terbesar' },
  { value: 'total-asc', label: 'Total terkecil' },
  { value: 'customer', label: 'Pelanggan A–Z' }
];

export const orderPrefs = {
  sort: 'newest',
  hideCancelled: false
};

export function loadOrderPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return orderPrefs;
    const p = JSON.parse(raw);
    if (p && ORDER_SORTS.some((s) => s.value === p.sort)) orderPrefs.sort = p.sort;
    orderPrefs.hideCancelled = Boolean(p?.hideCancelled);
  } catch { /* pakai bawaan */ }
  return orderPrefs;
}

export function saveOrderPrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ sort: orderPrefs.sort, hideCancelled: orderPrefs.hideCancelled }));
  } catch { /* abaikan */ }
}

export function sortOrderList(list, sort) {
  const arr = [...list];
  const time = (o) => Date.parse(o.created_at) || 0;
  switch (sort) {
    case 'oldest': return arr.sort((a, b) => time(a) - time(b));
    case 'total-desc': return arr.sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
    case 'total-asc': return arr.sort((a, b) => (Number(a.total) || 0) - (Number(b.total) || 0));
    case 'customer': return arr.sort((a, b) => String(a.customer || '').localeCompare(String(b.customer || ''), 'id', { sensitivity: 'base' }));
    default: return arr.sort((a, b) => time(b) - time(a) || (Number(b.id) || 0) - (Number(a.id) || 0));
  }
}

export function readOrderDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return null;
    return {
      customer: String(d.customer || ''),
      note: String(d.note || ''),
      items: Array.isArray(d.items) ? d.items.filter((it) => Number(it?.product_id) > 0).map((it) => ({ product_id: Number(it.product_id), qty: Math.max(1, Math.trunc(Number(it.qty) || 1)) })) : []
    };
  } catch {
    return null;
  }
}

export function saveOrderDraft(draft) {
  try {
    if (!draft || (!draft.customer?.trim() && !draft.note?.trim() && !draft.items?.length)) localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch { /* abaikan */ }
}

export function clearOrderDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* abaikan */ }
}
