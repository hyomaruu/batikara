/* ===== Client state ===== */
const PREFS_KEY = 'kb-prefs';
const SORT_KEYS = ['name', 'category', 'motif', 'price', 'stock', 'value', 'updated_at'];
const PAGE_SIZES = [5, 10, 25, 50, 100];

export const state = {
  user: null,
  products: [],
  movements: [],
  orders: [],
  users: [],
  activities: [],
  view: 'overview',
  lastLogin: null,
  filters: { query: '', category: '', motif: '', status: '', priceMin: '', priceMax: '' },
  sort: { key: 'name', dir: 'asc' },
  page: 1,
  pageSize: 10,
  display: 'table',
  selected: new Set(),
  detailId: null
};

function validSort(sort) {
  return sort && SORT_KEYS.includes(sort.key) && (sort.dir === 'asc' || sort.dir === 'desc');
}

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return;
    const prefs = JSON.parse(raw);
    if (prefs && validSort(prefs.sort)) state.sort = { key: prefs.sort.key, dir: prefs.sort.dir };
    if (prefs && PAGE_SIZES.includes(Number(prefs.pageSize))) state.pageSize = Number(prefs.pageSize);
    if (prefs && (prefs.display === 'table' || prefs.display === 'grid')) state.display = prefs.display;
  } catch {
    /* localStorage tidak tersedia â€” pakai bawaan */
  }
}

export function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ sort: state.sort, pageSize: state.pageSize, display: state.display }));
  } catch {
    /* abaikan */
  }
}

export function resetPrefs() {
  state.sort = { key: 'name', dir: 'asc' };
  state.pageSize = 10;
  state.display = 'table';
  state.page = 1;
  savePrefs();
}
