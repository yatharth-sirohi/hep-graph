// kit-store.js — the seminar kit's tray: which pages the reader put in it, kept in this browser
// (localStorage) and writable as text for the address (`kt1`). No account, nothing is sent.
// Loaded only when something is added or /atlas/view/kit is opened. Pure but for `tray`.

export const MAX_ITEMS = 40;
export const STORE_KEY = 'hepAtlas.kit';
// Query keys that say how the page looks or what the kit page holds, never what the item is.
const DROP = ['kt1', 'kt2', 'theme', 'embed'];

const KEY_PATTERN = /^[a-z0-9-]+(\/[A-Za-z0-9_.~,-]+){0,3}(\?[A-Za-z0-9=&%_.,~+-]*)?$/;

export const isItemKey = (key) => typeof key === 'string' && key.length <= 300 && KEY_PATTERN.test(key);

/** The item an address stands for: the path after /atlas/ ('globe' for the globe) and its query. */
export function itemFromAddress(pathname, search = '') {
  const path = String(pathname).replace(/^\/atlas\/?/, '').replace(/\/+$/, '') || 'globe';
  const params = new URLSearchParams(search);
  for (const key of DROP) params.delete(key);
  // The year changes what a comparison, a map or the globe shows, not a paper's plot or record:
  // kept there, it would make two items of one thing.
  if (/^view\/(plot|model|kit)(\/|$)/.test(path) || !/^(view|map|tour|globe)(\/|$)/.test(path)) { params.delete('y'); params.delete('r'); }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** What kind of thing a key names: { key, kind, path, parts, query }. */
export function parseItem(key) {
  const [path, query = ''] = String(key).split('?');
  const parts = path.split('/');
  let kind = 'page';
  if (parts[0] === 'view' && parts[1] === 'plot' && parts[2]) kind = 'plot';
  else if (parts[0] === 'view' && parts[1] === 'compare' && parts[2]) kind = 'compare';
  else if (parts[0] === 'view' && parts[1] === 'model' && parts[2]) kind = 'model';
  else if (parts[0] === 'view') kind = 'page';
  else if (parts[0] === 'map') kind = 'map';
  else if (parts[0] === 'globe') kind = 'globe';
  else if ((parts[0] === 'result' || parts[0] === 'document') && parts[1]) kind = parts[0];
  else if (parts[1] && parts[0] !== 'tour') kind = 'record'; // a tour is a page, not a record
  return { key, kind, path, parts, query };
}

export const hrefOfItem = (key) => {
  const [path, query] = key.split('?');
  return `/atlas/${path === 'globe' ? '' : path}${query ? `?${query}` : ''}`;
};

export const encodeItems = (keys) => keys.join(';');

export function decodeItems(text) {
  return [...new Set(String(text || '').split(';').filter(isItemKey))].slice(0, MAX_ITEMS);
}

function storage() {
  try { return globalThis.localStorage || null; } catch (error) { return null; }
}

export const tray = {
  read() {
    try {
      const held = JSON.parse(storage()?.getItem(STORE_KEY) || 'null');
      return {
        items: (held?.items || []).filter(isItemKey).slice(0, MAX_ITEMS),
        title: typeof held?.title === 'string' ? held.title : '',
      };
    } catch (error) {
      return { items: [], title: '' };
    }
  },
  /** False when the browser would not keep it (private window, full storage). */
  write({ items, title = '' }) {
    try {
      storage().setItem(STORE_KEY, JSON.stringify({ items, title }));
      return true;
    } catch (error) {
      return false;
    }
  },
  /** Adds one key: 'added', 'there' (already in it), 'full' or 'blocked'. */
  add(key) {
    const held = this.read();
    if (held.items.includes(key)) return 'there';
    if (held.items.length >= MAX_ITEMS) return 'full';
    return this.write({ ...held, items: [...held.items, key] }) ? 'added' : 'blocked';
  },
};
