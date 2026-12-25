// kit-model.js — what goes into a seminar kit's archive: the merged references, the captions,
// the numbers as CSV and the ZIP itself. Pure (no DOM), so the unit tests run it under Node.

import { buildCsv } from '../research/files.js';

// -------------------------------------------------------------------- references

const idsOf = (entry) => [
  entry.arxiv && `arxiv:${String(entry.arxiv).toLowerCase().replace(/^arxiv:\s*/, '').replace(/v\d+$/, '')}`,
  entry.doi && `doi:${String(entry.doi).toLowerCase()}`,
].filter(Boolean);

/**
 * One list of BibTeX entries from many. `groups` is one list per kit item of
 * `{ key, text, arxiv, doi, fields }`. The same paper (arXiv id or DOI) appears once, as the
 * entry with most fields; two papers never share a key. Returns `{ entries, keys }`, where
 * `keys[i]` are the cite keys of item i.
 */
export function mergeReferences(groups) {
  const slots = [];
  const byId = new Map();
  const refs = groups.map((group) => group.map((entry) => {
    const ids = idsOf(entry);
    const found = [...new Set(ids.map((id) => byId.get(id)).filter(Boolean))];
    let slot = found[0];
    if (!slot) {
      slot = { entry, ids: new Set(), into: null };
      slots.push(slot);
    } else if ((entry.fields?.length || 0) > (slot.entry.fields?.length || 0)) slot.entry = entry;
    // This entry joins two that looked different until now (one by arXiv, one by DOI).
    for (const other of found.slice(1)) {
      if ((other.entry.fields?.length || 0) > (slot.entry.fields?.length || 0)) slot.entry = other.entry;
      other.into = slot;
      for (const id of other.ids) { slot.ids.add(id); byId.set(id, slot); }
    }
    for (const id of ids) { slot.ids.add(id); byId.set(id, slot); }
    return slot;
  }));
  const taken = new Set();
  const entries = [];
  for (const slot of slots) {
    if (slot.into) continue;
    let key = slot.entry.key;
    for (let n = 2; taken.has(key); n += 1) key = `${slot.entry.key}-${n}`;
    taken.add(key);
    slot.key = key;
    entries.push({ ...slot.entry, ids: [...slot.ids], key, text: slot.entry.text.replace(/^(@\w+\{)[^,]*,/, `$1${key},`) });
  }
  const root = (slot) => (slot.into ? root(slot.into) : slot);
  return { entries, keys: refs.map((list) => [...new Set(list.map((slot) => root(slot).key))]) };
}

/** The cite keys of the papers one row names (its `reference`: "arXiv:…; doi:…"). */
export function keysOfRow(row, entries) {
  const named = new Set(String(row.reference || '').split('; ').map((text) => text.trim().toLowerCase().replace(/^(arxiv:.*?)v\d+$/, '$1')));
  return entries.filter((entry) => entry.ids.some((id) => named.has(id))).map((entry) => entry.key);
}

export const bibText = (entries) => `${entries.map((e) => e.text.trim()).join('\n\n')}\n`;

// -------------------------------------------------------------------- names and words

export function slugOf(text) {
  return String(text).normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase()
    .replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 50).replace(/-$/, '') || 'item';
}

export const fileStem = (n, title) => `${String(n).padStart(2, '0')}-${slugOf(title)}`;

/** The caption of one item: its sentence, the warning if it is made up, what it cites, where it is.
 * `cited` replaces the list of keys where a page only counts them. */
export function captionText(item, keys, cited = keys.map((k) => `[${k}]`).join(' ')) {
  return [
    item.caption,
    item.warning ? item.warning : null,
    cited ? `References: ${cited}.` : null,
    `HEP Atlas, ${item.link}`,
  ].filter(Boolean).join(' ');
}

export function captionsFile(title, items) {
  const blocks = items.map((item, i) => [
    `${i + 1}. ${item.title}`,
    item.captionFull,
    `Picture: ${item.pictureFile || `none (${item.noPicture || 'this item is words and numbers'})`}`,
    `Numbers: ${item.csvFile || 'none'}`,
  ].join('\n'));
  return `${title}\n\n${blocks.join('\n\n')}\n`;
}

export function readmeFile({ title, link, version, accessed, hasMap }) {
  return `${[
    title,
    `Made with the HEP Atlas seminar kit: ${link}`,
    `Atlas data version ${version}, accessed ${accessed}.`,
    '',
    'captions.txt   a caption for each item, ready to paste under its picture',
    'pictures/      one picture for each item that has one',
    'numbers/       the numbers of each item as CSV',
    'references.bib every paper cited, each once',
    'sources.txt    every source, including web pages that have no BibTeX entry',
    '',
    'An entry in references.bib has no author where the Atlas holds none: complete it from its DOI or arXiv number.',
    'The numbers belong to the papers they are quoted from: cite the paper, not only the Atlas.',
    'Pictures are drawn by HEP Atlas from those numbers. Check each quote against its source before a talk.',
    ...(hasMap ? ['Map pictures show map data © OpenStreetMap contributors, under the Open Database License (ODbL) 1.0: keep the credit line printed in the picture.'] : []),
  ].join('\n')}\n`;
}

export function sourcesFile(items) {
  const seen = new Set();
  const lines = [];
  for (const item of items) {
    for (const row of item.rows) {
      for (const { title, url } of row.sources?.length ? row.sources : [{ title: row.reference, url: row.url }]) {
        if (!url || seen.has(url)) continue;
        seen.add(url);
        lines.push(`${title || url}\n  ${url}`);
      }
    }
  }
  return `${lines.join('\n') || 'No sources beyond references.bib.'}\n`;
}

// -------------------------------------------------------------------- numbers

export const NUMBERS_HEADER = ['item', 'item_title', 'quantity', 'value', 'unit', 'quote', 'locator', 'source_id', 'reference', 'bibtex_keys', 'source_url', 'link'];

export function numbersCsv({ title, version, accessed, link }, items, refs = []) {
  return buildCsv({
    preamble: [`HEP Atlas seminar kit: ${title}`, `Link: ${link}`, `Data version: ${version}`, `Accessed: ${accessed}`,
      'One row for each value, with the words of its source where the Atlas holds them.'],
    header: NUMBERS_HEADER,
    rows: items.flatMap((item, i) => (item.rows.length ? item.rows : [{ quantity: 'no numbers: open the link' }])
      .map((r) => [i + 1, item.title, r.quantity, r.value, r.unit, r.quote, r.locator, r.sourceId, r.reference, keysOfRow(r, refs).join(' '), r.url, item.link])),
  });
}

// -------------------------------------------------------------------- ZIP (stored, no compression)

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function record(size, fields) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  for (const [at, width, value] of fields) {
    if (width === 4) view.setUint32(at, value, true);
    else view.setUint16(at, value, true);
  }
  return bytes;
}

/** A ZIP archive of `files` ([{ name, data: string | Uint8Array }]) as one Uint8Array. */
export function makeZip(files, when = new Date()) {
  const encoder = new TextEncoder();
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const UTF8 = 0x0800;
  const parts = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = typeof file.data === 'string' ? encoder.encode(file.data) : file.data;
    const crc = crc32(data);
    const local = record(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, UTF8], [10, 2, time], [12, 2, date],
      [14, 4, crc], [18, 4, data.length], [22, 4, data.length], [26, 2, name.length]]);
    const entry = record(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, UTF8], [12, 2, time], [14, 2, date],
      [16, 4, crc], [20, 4, data.length], [24, 4, data.length], [28, 2, name.length], [42, 4, offset]]);
    parts.push(local, name, data);
    central.push(entry, name);
    offset += local.length + name.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = record(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, size], [16, 4, offset]]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of all) { out.set(part, at); at += part.length; }
  return out;
}
