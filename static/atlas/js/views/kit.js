// kit.js — /atlas/view/kit: the seminar kit. What the reader put in the tray with "Add to my
// talk" (plots, detector pictures, comparisons, results, documents), in the order of the talk,
// and one ZIP of it: pictures, captions, numbers as CSV and one BibTeX file.
// /atlas/view/kit/<topic> shows a ready-made list from data/atlas/models/seminar-kits.json.
//
// The list lives in this browser (research/kit-store.js) and in the address (`kt1`, `kt2`), so a
// link reproduces it without any account. This file draws; research/kit-gather.js reads the
// records and kit-model.js writes the files.

import { h, dataTable } from './chart.js';
import * as state from '../state.js';
import { routeHref, isPlainClick } from '../address.js';
import { accessDate, downloadFile } from '../research/files.js';
import { MAX_ITEMS, decodeItems, encodeItems, tray } from '../research/kit-store.js';
import { gather, noPicture, pictureOf } from '../research/kit-gather.js';
import { dropPicture } from '../research/kit-pictures.js';
import {
  bibText, captionText, captionsFile, fileStem, makeZip, mergeReferences, numbersCsv, readmeFile, slugOf, sourcesFile,
} from './kit-model.js';

const DEFAULT_TITLE = 'My talk';

function ensureStyles() {
  if (!document.querySelector('link[data-kit]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/atlas/kit.css', 'data-kit': '' }));
  }
}

function saveBytes(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  const topic = String(ctx.arg || '').replace(/\/$/, '');
  ensureStyles();
  host.setExportReason('The kit is a list, not a figure: “Download the kit” saves its pictures.');

  const [manifest, ready] = await Promise.all([loader.getManifest(), loader.getKits()]);
  const version = manifest.data_version || manifest.version || 'unknown';
  const made = topic ? ready.kits.find((k) => k.id === topic) : null;

  let destroyed = false;
  let serial = 0;
  let entries = [];
  let shownKeys = null;
  const urls = [];

  const root = h('div', { class: 'kit' });
  host.body.append(root);
  if (topic && !made) {
    host.fail(`The Atlas has no ready-made kit called “${topic}”.`);
    host.body.append(h('ul', {}, ready.kits.map((k) => h('li', {}, appLink(`kit/${k.id}`, k.title)))));
    return null;
  }

  function appLink(slug, text) {
    const route = { type: 'view', slug };
    const link = h('a', { href: routeHref(route) }, text);
    link.addEventListener('click', (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      ctx.navigate({ entity: route });
    });
    return link;
  }

  /** What this page shows: { keys, title, mine }. `mine`: it is the list kept in this browser. */
  function view() {
    if (made) return { keys: made.items, title: made.title, mine: false };
    const address = state.get().kit;
    const held = tray.read();
    if (!address?.items) return { keys: held.items, title: address?.title || held.title, mine: true };
    const keys = decodeItems(address.items);
    return { keys, title: address.title || '', mine: encodeItems(keys) === encodeItems(held.items) };
  }

  /** Write the list into the address (and the tray, when it is the reader's own). */
  function keep(keys, title, mine) {
    if (mine) tray.write({ items: keys, title });
    state.patchQuietly({ kit: keys.length ? { items: encodeItems(keys), title } : null });
  }

  const status = h('p', { class: 'kit-status', role: 'status', 'aria-live': 'polite' });
  const say = (words, error = false) => {
    status.classList.toggle('is-error', error);
    status.textContent = words;
  };

  // ------------------------------------------------------------------ the files

  const facts = () => {
    const { title } = view();
    return {
      title: title || DEFAULT_TITLE, version, accessed: accessDate(), link: window.location.href,
    };
  };

  /** The entries that can be read, with their reference keys and full captions. */
  function assembled() {
    const good = entries.filter((e) => !e.problem);
    const { entries: refs, keys } = mergeReferences(good.map((e) => e.refs));
    return {
      refs,
      items: good.map((entry, i) => ({ ...entry, keys: keys[i], captionFull: captionText(entry, keys[i]) })),
    };
  }

  const leftOutWords = () => {
    const bad = entries.filter((e) => e.problem).length;
    return bad ? ` ${bad} item${bad === 1 ? ' that could not be read is' : 's that could not be read are'} left out.` : '';
  };

  async function downloadKit() {
    const meta = facts();
    const { refs, items } = assembled();
    if (!items.length) { say('There is nothing to download yet.', true); return; }
    const files = [];
    let pictures = 0;
    const missing = [];
    for (const [i, item] of items.entries()) {
      say(`Preparing item ${i + 1} of ${items.length}: ${item.title}…`);
      const stem = fileStem(i + 1, item.title);
      const png = await pictureOf(item);
      if (destroyed) return;
      if (png) {
        item.pictureFile = `pictures/${stem}.png`;
        files.push({ name: item.pictureFile, data: new Uint8Array(await png.arrayBuffer()) });
        pictures += 1;
      } else {
        item.noPicture = noPicture(item);
        if (item.draw || item.kind === 'page' || item.kind === 'map' || item.kind === 'globe') missing.push(item.title);
      }
      if (item.csv) {
        item.csvFile = `numbers/${stem}.csv`;
        files.push({ name: item.csvFile, data: item.csv });
      }
    }
    files.unshift(
      { name: 'README.txt', data: readmeFile({ ...meta, hasMap: items.some((i) => i.kind === 'map') }) },
      { name: 'captions.txt', data: captionsFile(meta.title, items) },
      { name: 'references.bib', data: bibText(refs) },
      { name: 'sources.txt', data: sourcesFile(items) },
    );
    const name = `hep-atlas-kit-${slugOf(meta.title)}.zip`;
    saveBytes(name, makeZip(files), 'application/zip');
    say(`Downloaded ${name}: ${items.length} items, ${pictures} pictures, ${refs.length} references.`
      + `${missing.length ? ` No picture for ${missing.join(', ')}: open the page and add it again.` : ''}${leftOutWords()}`);
  }

  function downloadNumbers() {
    const meta = facts();
    const { items, refs } = assembled();
    const name = `hep-atlas-kit-${slugOf(meta.title)}.csv`;
    downloadFile(name, numbersCsv(meta, items, refs), 'text/csv');
    say(`Downloaded ${name}: ${items.reduce((n, i) => n + i.rows.length, 0)} numbers from ${items.length} items.${leftOutWords()}`);
  }

  function downloadBib() {
    const { refs } = assembled();
    if (!refs.length) { say('Nothing in the kit has a paper to cite.', true); return; }
    const name = `hep-atlas-kit-${slugOf(facts().title)}.bib`;
    downloadFile(name, bibText(refs), 'application/x-bibtex');
    say(`Downloaded ${name}: ${refs.length} references, each once.${leftOutWords()}`);
  }

  // ------------------------------------------------------------------ the page

  const action = (text, run, attrs = {}) => {
    const button = h('button', { type: 'button', class: 'text-btn', ...attrs }, text);
    button.addEventListener('click', run);
    return button;
  };

  function thumb(entry) {
    const box = h('div', { class: 'kit-thumb' });
    if (entry.kept) {
      const url = URL.createObjectURL(entry.kept);
      urls.push(url);
      box.append(h('img', { src: url, alt: `Picture kept for ${entry.title}` }));
    } else if (entry.draw) box.textContent = entry.kind === 'model' ? 'Picture: a side view, drawn at download.' : 'Picture: drawn at download.';
    else box.textContent = `No picture: ${noPicture(entry)}.`;
    return box;
  }

  function itemRow(entry, i, keys, shown, editable) {
    const move = (to) => {
      const next = [...shown.keys];
      next.splice(i, 1);
      if (to !== null) next.splice(to, 0, entry.key);
      keep(next, shown.title, shown.mine);
      if (to === null && shown.mine) dropPicture(entry.key);
      render().then(() => {
        say(to === null ? `Removed ${entry.title}.` : `${entry.title} is now number ${to + 1}.`);
        const row = root.querySelectorAll('.kit-item')[to === null ? Math.min(i, next.length - 1) : to];
        (row?.querySelector('button:not([disabled])') || root.querySelector('input'))?.focus();
      });
    };
    const open = h('a', { href: entry.href }, entry.title);
    return h('li', { class: 'kit-item', 'data-key': entry.key }, [
      thumb(entry),
      h('div', { class: 'kit-body' }, [
        h('p', { class: 'kit-kind' }, `${i + 1}. ${entry.kindWords}`),
        h('h3', {}, open),
        entry.problem
          ? h('p', { class: 'kit-warning', role: 'alert' }, `This item cannot be read: ${entry.problem}.`)
          // A plot can cite thirty papers: on screen they are counted, in captions.txt named.
          : h('p', { class: 'kit-caption' }, keys.length > 6
          ? captionText(entry, keys, `${keys.length}, named in the table below and in captions.txt`)
          : captionText(entry, keys)),
        entry.warning ? h('p', { class: 'kit-warning' }, entry.warning) : null,
        editable ? h('div', { class: 'kit-moves' }, [
          action('Move up', () => move(i - 1), { disabled: i === 0 ? '' : null, 'aria-label': `Move ${entry.title} up` }),
          action('Move down', () => move(i + 1), { disabled: i === shown.keys.length - 1 ? '' : null, 'aria-label': `Move ${entry.title} down` }),
          action('Remove', () => move(null), { 'aria-label': `Remove ${entry.title}` }),
        ]) : null,
      ]),
    ]);
  }

  const readySection = () => h('section', { class: 'kit-ready' }, [
    h('h3', {}, 'Ready-made kits'),
    h('ul', {}, ready.kits.map((k) => h('li', {}, [
      k.id === topic ? h('strong', {}, k.title) : appLink(`kit/${k.id}`, k.title), ` — ${k.lede}`,
    ]))),
  ]);

  async function render() {
    const ticket = ++serial;
    const shown = view();
    shownKeys = `${encodeItems(shown.keys)}|${shown.title}`;
    // The address names what is on screen, so that copying it shares this list.
    if (!made && shown.keys.length) keep(shown.keys, shown.title, shown.mine);
    const context = {
      atlas: ctx.atlas, index: ctx.index, loader, version, accessed: accessDate(),
      // The kit does not follow the year bar (it is hidden here): a link must give the same kit.
      presentYear: manifest.timeline?.default_year || new Date().getFullYear(),
    };
    const found = await Promise.all(shown.keys.map((key) => gather(key, context)));
    if (destroyed || ticket !== serial) return;
    entries = found;
    for (const url of urls.splice(0)) URL.revokeObjectURL(url);

    host.setTitle(made ? `Seminar kit: ${made.title}` : 'Seminar kit');
    host.setSubtitle(`${found.length} item${found.length === 1 ? '' : 's'}`);
    const parts = [];
    if (made) {
      const mine = action('Add all of these to my talk', () => {
        const held = tray.read();
        const merged = [...new Set([...held.items, ...made.items])];
        tray.write({ items: merged.slice(0, MAX_ITEMS), title: held.title || made.title });
        ctx.navigate({ entity: { type: 'view', slug: 'kit' } });
      }, { id: 'kit-take' });
      parts.push(h('p', {}, made.lede), h('p', { class: 'kit-note' }, ['A ready-made list. ', mine, ' ', appLink('kit', 'Open my own kit')]));
    } else {
      parts.push(h('p', {}, `Press “Add to my talk” on a plot, a comparison or a result (or in Menu on any page), then take everything away at once. The list stays in this browser and in this page’s address; up to ${MAX_ITEMS} items.`));
      if (!shown.mine) {
        parts.push(h('p', { class: 'kit-note', id: 'kit-shared' }, [
          'This link holds its own list, not the one kept in this browser. ',
          action('Add these to my talk', () => {
            const held = tray.read();
            const merged = [...new Set([...held.items, ...shown.keys])].slice(0, MAX_ITEMS);
            tray.write({ items: merged, title: held.title || shown.title });
            state.patchQuietly({ kit: null });
            render();
          }, { id: 'kit-adopt' }),
        ]));
      }
    }

    if (found.length) {
      const input = h('input', {
        type: 'text', id: 'kit-title', maxlength: 120, value: shown.title, placeholder: DEFAULT_TITLE, readonly: made ? '' : null,
      });
      input.addEventListener('change', () => {
        const now = view();
        keep(now.keys, input.value.trim(), now.mine);
        shownKeys = `${encodeItems(now.keys)}|${input.value.trim()}`;
        say('Title kept.');
      });
      const { items } = assembled();
      const keysOf = new Map(items.map((item) => [item.key, item.keys]));
      parts.push(
        h('div', {}, [h('label', { for: 'kit-title' }, 'Title of the talk'), input]),
        h('div', { class: 'kit-actions' }, [
          action('Download the kit (ZIP)', () => downloadKit().catch((error) => say(`The kit could not be made: ${error.message}. Try again.`, true)), { id: 'kit-zip' }),
          action('Download the numbers (CSV)', downloadNumbers, { id: 'kit-csv' }),
          action('Download BibTeX', downloadBib, { id: 'kit-bib' }),
          made || !shown.keys.length ? null : action('Empty the kit', () => {
            keep([], '', shown.mine);
            if (shown.mine) shown.keys.forEach(dropPicture);
            render().then(() => say('The kit is empty.'));
          }, { id: 'kit-empty' }),
        ]),
        status,
        h('ol', { class: 'kit-items' }, found.map((entry, i) => itemRow(entry, i, keysOf.get(entry.key) || [], shown, !made))),
        h('section', {}, [h('h3', {}, 'The kit as a table'), dataTable({
          className: 'kit-table',
          caption: 'What the download holds for each item',
          columns: [
            { label: 'Item', header: true, cell: (e) => e.title },
            { label: 'Kind', cell: (e) => e.kindWords },
            { label: 'Numbers', cell: (e) => (e.problem ? 'not read' : String(e.rows.length)) },
            { label: 'References', cell: (e) => (keysOf.get(e.key) || []).join(', ') || 'none' },
          ],
          rows: found,
          rowId: (e) => e.key,
        })]),
      );
    } else {
      parts.push(h('p', { class: 'kit-note', id: 'kit-none' }, 'Your kit is empty.'), status);
    }
    parts.push(readySection(), h('section', { class: 'kit-left' }, [h('h3', {}, 'What this leaves out'), h('ul', {}, [
      h('li', {}, 'A picture is kept as the page looked when you added it. It stays in this browser: a shared link carries the list, not the pictures.'),
      h('li', {}, 'Without a kept picture, a plot is drawn afresh and a detector as a flat side view. Other pages have no picture until you add them again.'),
      h('li', {}, 'Only plots, comparisons, detectors and records bring numbers and references. For any other page the kit holds its picture, caption and link.'),
      h('li', {}, 'A web page with no DOI or arXiv number is listed in sources.txt, not in the BibTeX file. An entry has no author where the Atlas holds none: complete it from its DOI or arXiv number.'),
    ])]));
    root.replaceChildren(...parts);
  }

  host.method.append(h('ul', {}, [
    h('li', {}, 'Numbers, quotes and references are read from the same records as the pages they came from; nothing is recomputed here.'),
    h('li', {}, 'Two references are the same paper when their arXiv identifier or DOI is the same; it is then listed once.'),
  ]));
  await render();

  return {
    // Back, Forward or a pasted link changed the list; the year moved otherwise.
    update() {
      const shown = view();
      if (`${encodeItems(shown.keys)}|${shown.title}` !== shownKeys) render();
    },
    destroy() {
      destroyed = true;
      for (const url of urls.splice(0)) URL.revokeObjectURL(url);
    },
  };
}
