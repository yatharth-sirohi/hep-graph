// find-particle.js — /atlas/view/find-particle: real pairs of muons recorded by CMS. The reader
// moves a mass window and muon cuts and sees the J/psi, the upsilons, the Z and others stand out,
// each fitted by this page beside the published mass. The physics is find-particle-model.js's;
// the published numbers are sourced in models/find-particle.json; the events are the CERN Open
// Data table, packed by scripts/atlas_dimuon.py and fetched only when this page opens.

import * as state from '../state.js';
import { h, s } from './chart.js';
import { accessDate, downloadFile, fileName } from '../research/files.js';
import {
  BINS_MAX, BINS_MIN, DEFAULTS, ETA_MAX, ETA_MIN, FIT_BINS, LOG_FROM, M_HI, M_LO, NAMES, PT_MAX, SHORT, WINDOWS,
  bibtexText, citationText, decode, derive, eventsCsv, fitWindow, histogram, inGeV, massText,
  normalise, numbersCsv, offset, passing, peakRows, publishedText, signed, typedEdge, windowOf,
} from './find-particle-model.js';

const CSS_HREF = '/atlas/find-particle.css';
const EVENTS_ROOT = '/atlas/';
const L = 62; const R = 12; const T = 68; const B = 44;

function styles() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); resolve(); };
    document.head.append(link);
  });
}

async function loadEvents(spec) {
  if (typeof window.DecompressionStream !== 'function') throw new Error('this browser cannot unpack the events file');
  const response = await fetch(`${EVENTS_ROOT}${spec.path}`);
  if (!response.ok) throw new Error(`the events file could not be fetched (${response.status})`);
  const packed = response.body.pipeThrough(new window.DecompressionStream('gzip'));
  return decode(await new Response(packed).arrayBuffer(), spec.count);
}

const count = (n) => n.toLocaleString('en-US');
const gev = (v) => `${Number(v.toPrecision(5))}`;

export async function mount(ctx) {
  const { host, loader, navigate } = ctx;
  if (ctx.arg) {
    host.fail(`There is no page \u201cfind-particle/${ctx.arg}\u201d.`);
    return null;
  }
  host.setTitle('Find a particle in real collision data');
  let data;
  let sources;
  let events;
  try {
    host.body.append(h('p', { class: 'fd-loading', role: 'status' }, 'Loading the events\u2026'));
    [data, sources] = await Promise.all([loader.getFindParticle(), loader.getSources(), styles()]);
    host.body.firstChild.textContent = `Loading ${count(data.events.count)} real events (${(data.events.bytes / 1e6).toFixed(1)} MB)\u2026`;
    events = await loadEvents(data.events);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  host.body.replaceChildren();

  const facts = data.facts;
  const derived = derive(events, inGeV(facts.muon_mass));
  let view = normalise(ctx.findView || DEFAULTS);
  let address = JSON.stringify(ctx.findView ?? null);
  let pass = passing(derived, view);
  let rows = peakRows(derived.mass, pass, facts);
  let hist = null;
  let urlTimer = 0;
  let destroyed = false;

  host.setSubtitle(h('span', { class: 'fd-badge', id: 'fd-badge' },
    'Real data: CMS collisions of 2011. A selected teaching sample, not enough for a measurement; no efficiency or background correction.'));

  const sourceLink = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words) : words;
  };
  const appLink = (route, words) => {
    const a = h('a', { href: `/atlas/${route.type}/${route.slug}` }, words);
    a.addEventListener('click', (event) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate({ entity: route });
    });
    return a;
  };
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn fd-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };

  // ------------------------------------------------------------------ controls
  const chips = WINDOWS.map((w) => button(`fd-w-${w.id}`, w.words, () => set({ lo: w.lo, hi: w.hi, bins: w.bins }, { speak: true })));
  chips[0].setAttribute('aria-label', 'Everything, 0.3 to 300 GeV');
  const number = (id) => h('input', { type: 'number', id, min: String(M_LO), max: String(M_HI), step: 'any', inputmode: 'decimal' });
  const lo = number('fd-lo');
  const hi = number('fd-hi');
  lo.addEventListener('change', () => set(typedEdge(view, 'lo', lo.value), { speak: true }));
  hi.addEventListener('change', () => set(typedEdge(view, 'hi', hi.value), { speak: true }));
  const range = (id, min, max, step, key) => {
    const input = h('input', { type: 'range', id, min: String(min), max: String(max), step: String(step) });
    input.addEventListener('input', () => set({ [key]: Number(input.value) }));
    return input;
  };
  const pt = range('fd-pt', 0, PT_MAX, 0.5, 'pt');
  const eta = range('fd-eta', ETA_MIN, ETA_MAX, 0.1, 'eta');
  const bins = range('fd-bins', BINS_MIN, BINS_MAX, 1, 'bins');
  const ptOut = h('output', { class: 'fd-num', id: 'fd-pt-text', for: 'fd-pt' });
  const etaOut = h('output', { class: 'fd-num', id: 'fd-eta-text', for: 'fd-eta' });
  const binsOut = h('output', { class: 'fd-num', id: 'fd-bins-text', for: 'fd-bins' });
  const both = h('input', { type: 'checkbox', id: 'fd-global' });
  both.addEventListener('change', () => set({ global: both.checked }, { speak: true }));
  const reset = button('fd-reset', 'As the record selected them', () => set({ ...DEFAULTS }, { speak: true }));
  const slider = (words, input, out) => h('label', { class: 'fd-slider' }, [h('span', {}, words), input, out]);

  // ------------------------------------------------------------------ the figure
  const narrow = window.matchMedia('(max-width: 600px)');
  const svg = s('svg', { class: 'fd-svg', role: 'img', 'aria-labelledby': 'fd-svg-title fd-svg-desc', 'data-export-figure': '' });

  function drawFigure() {
    const [W, H] = narrow.matches ? [360, 320] : [760, 400];
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const { log, edges, heights } = hist;
    const x = log
      ? (m) => L + ((W - L - R) * Math.log(m / view.lo)) / Math.log(view.hi / view.lo)
      : (m) => L + ((W - L - R) * (m - view.lo)) / (view.hi - view.lo);
    const max = Math.max(...heights, 1);
    // Logarithmic height for a wide window: from the smallest bar there is to the tallest.
    const floor = log ? Math.min(...heights.filter((v) => v > 0), max) / 2 : 0;
    const top = log ? max * 2 : max * 1.12;
    const y = log
      ? (v) => (v <= floor ? H - B : H - B - ((H - B - T) * Math.log(v / floor)) / Math.log(top / floor))
      : (v) => H - B - ((H - B - T) * v) / top;
    const grid = s('g');
    const yTick = (v, words) => grid.append(s('line', { class: 'fd-grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }),
      s('text', { class: 'fd-tick', x: L - 6, y: y(v) + 4, 'text-anchor': 'end', text: words }));
    const short = (v) => (v >= 10000 ? `${v / 1000}k` : String(Number(v.toPrecision(3))));
    if (log) {
      for (let p = Math.ceil(Math.log10(floor)); 10 ** p <= top; p += 1) yTick(10 ** p, short(10 ** p));
    } else {
      const raw = top / 5;
      const power = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
      const step = Math.max(1, [1, 2, 5, 10].find((m) => m * power >= raw) * power);
      for (let v = 0; v <= top; v += step) yTick(v, short(v));
    }
    const xAt = [];
    if (log) {
      const marks = narrow.matches ? [1] : [1, 2, 5];
      for (let p = -1; p <= 2; p += 1) for (const m of marks) if (m * 10 ** p >= view.lo && m * 10 ** p <= view.hi) xAt.push(Number((m * 10 ** p).toPrecision(1)));
    } else {
      const raw = (view.hi - view.lo) / (narrow.matches ? 3 : 6);
      const power = 10 ** Math.floor(Math.log10(raw));
      const step = [1, 2, 5, 10].find((m) => m * power >= raw) * power;
      for (let v = Math.ceil(view.lo / step) * step; v <= view.hi + 1e-9; v += step) xAt.push(Number(v.toPrecision(6)));
    }
    const axes = s('g', {}, [
      s('line', { class: 'fd-axis', x1: L, x2: W - R, y1: H - B, y2: H - B }),
      ...xAt.flatMap((m) => [
        s('line', { class: 'fd-axis', x1: x(m), x2: x(m), y1: H - B, y2: H - B + 5 }),
        s('text', { class: 'fd-tick', x: x(m), y: H - B + 19, 'text-anchor': x(m) > W - R - 14 ? 'end' : 'middle', text: String(m) })]),
      s('text', { class: 'fd-small', x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle', text: `Mass of the muon pair (GeV)${log ? ', logarithmic' : ''}` }),
      s('text', { class: 'fd-small', x: 13, y: (T + H - B) / 2, 'text-anchor': 'middle', transform: `rotate(-90 13 ${(T + H - B) / 2})`, text: log ? 'Events per GeV, logarithmic' : 'Events per bin' }),
    ]);
    // One outline for the whole histogram.
    let d = `M${x(edges[0])},${H - B}`;
    heights.forEach((v, i) => { d += `V${y(v).toFixed(1)}H${x(edges[i + 1]).toFixed(1)}`; });
    const bars = s('path', { class: 'fd-bars', d: `${d}V${H - B}Z` });

    // The published masses inside the window.
    const marks = s('g', { class: 'fd-marks' });
    let lastX = -100;
    let level = 0;
    for (const id of Object.keys(NAMES)) {
      const mass = inGeV(facts[`mass_${id}`]);
      if (mass < view.lo || mass > view.hi) continue;
      const at = x(mass);
      marks.append(s('line', { class: 'fd-mark', 'data-mark': id, x1: at, x2: at, y1: T - 6, y2: H - B }));
      const words = log ? SHORT[id] : NAMES[id].split(',')[0];
      if (!words) continue;
      level = at - lastX < 46 ? (level + 1) % 2 : 0;
      lastX = at;
      marks.append(s('text', { class: 'fd-name', x: at, y: T - 10 - level * 15, 'text-anchor': at > W - R - 20 ? 'end' : 'middle', text: words }));
    }
    // This page's own fit, over the window it was made in.
    const fits = s('g');
    if (!log) {
      const binWidth = (view.hi - view.lo) / view.bins;
      for (const w of WINDOWS.filter((one) => one.peaks && one.hi > view.lo && one.lo < view.hi && view.hi - view.lo < 6 * (one.hi - one.lo))) {
        const fit = fitWindow(w, derived.mass, pass, facts);
        if (!fit) continue;
        const from = Math.max(w.lo, view.lo);
        const to = Math.min(w.hi, view.hi);
        const points = Array.from({ length: 241 }, (_, i) => from + ((to - from) * i) / 240)
          .map((m, i) => `${i ? 'L' : 'M'}${x(m).toFixed(1)},${Math.max(T - 20, y((fit.curve(m) * binWidth) / fit.binWidth)).toFixed(1)}`);
        fits.append(s('path', { class: 'fd-fit', 'data-fit': w.id, d: points.join('') }));
      }
    }
    const stamp = s('text', { class: 'fd-stamp', x: L, y: 12, text: `CMS OPEN DATA: ${count(hist.inside)} events` });
    const key = fits.childNodes.length
      ? [s('line', { class: 'fd-fit', x1: L, x2: L + 26, y1: 24, y2: 24 }), s('text', { class: 'fd-small', x: L + 32, y: 28, text: 'this page\u2019s own simple fit' })]
      : [];
    const sentence = `${count(hist.inside)} real muon pairs with mass from ${gev(view.lo)} to ${gev(view.hi)} GeV. Dashed lines mark published particle masses.`;
    svg.replaceChildren(
      s('title', { id: 'fd-svg-title', text: `Histogram of the mass of muon pairs from ${gev(view.lo)} to ${gev(view.hi)} GeV` }),
      s('desc', { id: 'fd-svg-desc', text: sentence }),
      grid, bars, marks, fits, axes, stamp, ...key,
    );
  }

  // ------------------------------------------------------------------ the reading
  const passed = h('dd', { id: 'fd-passed', class: 'fd-num' });
  const inside = h('dd', { id: 'fd-inside', class: 'fd-num' });
  const headline = h('p', { id: 'fd-headline', class: 'fd-headline' });
  const readout = h('section', { class: 'fd-readout', 'aria-label': 'What the cuts give now' }, [
    h('dl', {}, [
      h('div', {}, [h('dt', {}, 'Events in the record\u2019s file'), h('dd', { class: 'fd-num', id: 'fd-total' }, count(events.count))]),
      h('div', {}, [h('dt', {}, 'Pass your muon cuts'), passed]),
      h('div', {}, [h('dt', {}, 'Of those, in your mass window'), inside]),
    ]),
    headline,
  ]);

  // ------------------------------------------------------------------ the particles
  const PEAK_COLUMNS = ['Particle', 'Published mass (GeV)', 'This page\u2019s fit (GeV)', 'Difference', 'Width of the peak (MeV)', 'Natural width (MeV)', 'Events in the peak'];
  const peakBody = h('tbody', { role: 'rowgroup' });
  const peaksTable = h('section', { class: 'fd-peaks', 'aria-labelledby': 'fd-peaks-head' }, [
    h('h3', { id: 'fd-peaks-head' }, 'What stands out, beside what is published'),
    h('p', { class: 'fd-note' }, 'Published masses and widths: Particle Data Group, 2025. The fit, its uncertainty (statistical only) and the peak\u2019s width are this page\u2019s own, made again whenever a muon cut moves; it does not change with the window or the bins you draw. The width is the Gaussian sigma of the peak, except for the Z, where it is the full width at half maximum of a Breit\u2013Wigner curve.'),
    h('p', { class: 'fd-note', id: 'fd-blur' }, `Why are the narrow peaks so wide? The J/\u03c8\u2019s natural width is only ${facts.width_jpsi.display}. Its peak is hundreds of times wider because the detector measures each muon\u2019s momentum with a small error, which spreads the pair\u2019s mass. So for the J/\u03c8, \u03c8(2S) and \u03a5 the width you see is the detector\u2019s resolution, not a property of the particle. Lower the largest |\u03b7| to 1 and the J/\u03c8 peak narrows. The Z is different: its natural width, ${facts.width_z.display}, is most of what you see. Natural widths are full widths at half maximum; multiply a sigma by 2.35 to compare.`),
    h('div', { class: 'fd-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'fd-peaks-head' }, h('table', { class: 'fd-table', id: 'fd-peaks', role: 'table' }, [
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, PEAK_COLUMNS.map((words) => h('th', { scope: 'col', role: 'columnheader' }, words)))),
      peakBody,
    ])),
  ]);
  const mev = (v) => Number((v * 1000).toPrecision(3)).toLocaleString('en-US', { maximumSignificantDigits: 3 });
  function drawPeaks() {
    peakBody.replaceChildren(...rows.map((row) => {
      const zoom = h('button', { type: 'button', class: 'fd-zoom', 'aria-label': `Look at the ${NAMES[row.id]}` }, NAMES[row.id]);
      const w = WINDOWS.find((one) => one.id === row.window);
      zoom.addEventListener('click', () => { set({ lo: w.lo, hi: w.hi, bins: w.bins }, { speak: true }); svg.scrollIntoView({ block: 'nearest' }); });
      const cells = [
        h('span', {}, sourceLink(row.published.sources[0], publishedText(row.published, 'GeV'))),
        row.fit ? `${massText(row.fit.mass, row.fit.massError)} \u00b1 ${massText(row.fit.massError, row.fit.massError)}` : 'no clear peak',
        row.fit ? `${signed(offset(row))}%` : '\u2013',
        row.fit ? mev(row.fit.width) : '\u2013',
        publishedText(row.width, 'MeV'),
        row.fit ? count(Math.round(row.fit.events)) : '\u2013',
      ];
      return h('tr', { role: 'row', 'data-peak': row.id }, [
        h('th', { scope: 'row', role: 'rowheader' }, zoom),
        ...cells.map((value, i) => h('td', { role: 'cell', 'data-label': PEAK_COLUMNS[i + 1] }, value)),
      ]);
    }));
  }

  function headlineText() {
    const found = windowOf(view);
    const mine = rows.filter((row) => row.window === found?.id);
    if (mine.length) {
      return mine.map((row) => (row.fit
        ? `${NAMES[row.id]}: fitted ${massText(row.fit.mass, row.fit.massError)} GeV, published ${publishedText(row.published, 'GeV')} GeV (${signed(offset(row))}%).`
        : `${NAMES[row.id]}: no clear peak with these cuts.`)).join(' ');
    }
    const clear = rows.filter((row) => row.fit).length;
    return `${clear} of the ${rows.length} particles below ${clear === 1 ? 'has' : 'have'} a clear peak with these cuts. Choose one to look closer.`;
  }

  // ------------------------------------------------------------------ the histogram as a table
  const binBody = h('tbody');
  const binTable = h('details', { class: 'fd-bintable' }, [
    h('summary', {}, 'The histogram as a table'),
    h('div', { class: 'fd-scroll', tabindex: '0', role: 'region', 'aria-label': 'The histogram as a table' }, h('table', { class: 'fd-table', id: 'fd-bins-table' }, [
      h('thead', {}, h('tr', {}, ['From (GeV)', 'To (GeV)', 'Events'].map((w) => h('th', { scope: 'col' }, w)))),
      binBody,
    ])),
  ]);
  const drawBinTable = () => {
    if (!binTable.open) { binBody.replaceChildren(); return; }
    binBody.replaceChildren(...hist.counts.map((n, i) => h('tr', {}, [gev(hist.edges[i]), gev(hist.edges[i + 1]), count(n)].map((v) => h('td', {}, v)))));
  };
  binTable.addEventListener('toggle', drawBinTable);

  // ------------------------------------------------------------------ downloads
  // The link in a file is the address of what is on screen, so write it first if it is still waiting.
  const where = () => {
    window.clearTimeout(urlTimer);
    address = JSON.stringify(view);
    state.patchQuietly({ findView: view });
    return { link: window.location.href, accessed: accessDate() };
  };
  const name = (parts, extension) => fileName(['cms-dimuon', ...parts], extension);
  const copyBox = h('div', { class: 'fd-copy' });
  const downloads = h('section', { class: 'fd-get', 'aria-labelledby': 'fd-get-head' }, [
    h('h3', { id: 'fd-get-head' }, 'Take it with you'),
    h('p', { class: 'fd-note' }, 'The numbers: your choices, the fits, every bin, and each published value with its source and quote. The events: the rows in your window that pass your cuts, as the record prints them.'),
    h('div', { class: 'fd-actions' }, [
      button('fd-csv', 'Download the numbers (CSV)', () => downloadFile(name([], 'csv'), numbersCsv({ view, data: { ...data, events }, hist, rows, sources, ...where() }), 'text/csv')),
      button('fd-events', 'Download these events (CSV)', () => downloadFile(name(['events', String(view.lo), String(view.hi)], 'csv'), eventsCsv({ events, derived, pass, view, ...where() }), 'text/csv')),
      button('fd-cite', 'Copy citation', async () => {
        const text = citationText(data, sources, where());
        copyBox.replaceChildren();
        try {
          await navigator.clipboard.writeText(text);
          host.announce('Citation copied.');
          copyBox.append(h('p', { class: 'fd-note' }, 'Citation copied.'));
        } catch (error) {
          const area = h('textarea', { readonly: true, rows: 5, 'aria-label': 'Citation' }, text);
          copyBox.append(h('p', { class: 'fd-note' }, 'Copying was not allowed here. The citation is selected below.'), area);
          area.focus();
          area.select();
        }
      }),
      button('fd-bib', 'Download BibTeX', () => downloadFile(name([], 'bib'), bibtexText(data, sources), 'application/x-bibtex')),
    ]),
    copyBox,
  ]);

  const about = h('section', { class: 'fd-about', 'aria-labelledby': 'fd-about-head' }, [
    h('h3', { id: 'fd-about-head' }, 'Where these events come from'),
    h('p', {}, ['Each entry is one collision in the CMS detector that left two muons of opposite charge. The table is from ',
      sourceLink(data.record.purpose.sources[0], 'CERN Open Data record 545'), ' (Thomas McCauley, CMS), released under CC0. The record says: ',
      h('q', {}, data.record.purpose.quote), ' And of the selection: ', h('q', {}, data.record.selection.quote)]),
    h('p', {}, ['See the detector that recorded them: ', appLink({ type: 'view', slug: 'model/cms' }, 'walk into CMS'),
      '. The \u03a5 was discovered in muon pairs; the Z in four electron pairs and one muon pair: ',
      appLink({ type: 'result', slug: 'herb-e288-upsilon-observation-1977' }, 'the \u03a5 at Fermilab, 1977'), ' and ',
      appLink({ type: 'result', slug: 'ua1-z-boson-observation-1983' }, 'the Z at CERN, 1983'), '.']),
  ]);

  const omitted = h('section', { class: 'fd-left', 'aria-labelledby': 'fd-left-head' }, [
    h('h3', { id: 'fd-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Efficiency: not every muon is found, and no correction is made. So peak heights say nothing about how often each particle is produced.',
      'The trigger. CMS kept only a small part of all collisions, chosen online by rules the record does not describe. Steps and bumps in the continuum can come from those rules, not from particles.',
      'Background. Under each peak lie pairs that did not come from one particle. The fit draws them as a straight line inside its window.',
      'Peak shapes. A Gaussian ignores the tail to low mass left by muons that radiate a photon, and the Breit\u2013Wigner for the Z ignores both that and the detector\u2019s blur. Expect the fitted masses to sit a few tenths of a per cent from the published ones.',
      'Muon momentum calibration and every systematic uncertainty. The \u00b1 shown is statistical only, so a fit far outside it is not a discovery.',
      'The \u03c1 and \u03c9 are too close to separate here; the fit reports one peak and compares it with the \u03c9.',
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'fd-page' }, [
    h('p', { class: 'fd-intro' }, 'Add up the energy and momentum of two muons. If one particle made them both, you get its mass. Where many pairs share a mass, a narrow peak stands above the rest.'),
    h('div', { class: 'fd-controls fd-windows', role: 'group', 'aria-label': 'Look at' }, chips),
    h('div', { class: 'fd-stage' }, [h('figure', { class: 'fd-figure' }, svg), readout]),
    h('div', { class: 'fd-controls fd-cuts' }, [
      slider('Smallest muon pT (GeV)', pt, ptOut),
      slider('Largest muon |\u03b7|', eta, etaOut),
      h('label', { class: 'fd-check' }, [both, h('span', {}, 'Both muons global')]),
      h('span', { class: 'fd-range' }, [
        h('label', { class: 'fd-mass' }, [h('span', {}, 'Mass from (GeV)'), lo]),
        h('label', { class: 'fd-mass' }, [h('span', {}, 'to (GeV)'), hi]),
      ]),
      slider('Bins', bins, binsOut),
      reset,
    ]),
    h('p', { class: 'fd-note' }, 'pT is a muon\u2019s momentum across the beam; |\u03b7| (pseudorapidity) says how close to the beam it flies, 0 being at right angles. A \u201cglobal\u201d muon was rebuilt from both the inner tracker and the outer muon chambers.'),
    peaksTable, about, downloads, binTable, omitted,
  ]);
  host.body.append(root);

  const published = (label, node) => h('li', {}, [`${label}: ${node.display}. `, h('q', {}, node.quote), ` (${node.locator}) `, sourceLink(node.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'Mass of a pair, with c = 1: m\u00b2 = (E\u2081 + E\u2082)\u00b2 \u2212 |p\u2081 + p\u2082|\u00b2, where each muon\u2019s energy is E = \u221a(|p|\u00b2 + m\u03bc\u00b2). In words: the energy the two muons carry together, less the part that is only their motion as a pair.'),
    h('p', {}, `The fit: a straight line plus a peak (several peaks sharing one resolution for the \u03a5 states), by least squares on ${FIT_BINS} equal bins of a fixed window, each bin weighted by one over the curve\u2019s value. It starts from the published mass. \u201cNo clear peak\u201d means fewer than 20 events in it or a peak under three times its uncertainty. A mass window whose upper edge is at least ${LOG_FROM} times its lower edge is drawn on logarithmic axes.`),
    h('p', {}, 'Fit windows (GeV): ' + WINDOWS.filter((w) => w.peaks).map((w) => `${w.words} ${w.lo} to ${w.hi}`).join('; ') + '.'),
    h('ul', {}, [
      published('Muon mass', facts.muon_mass),
      ...Object.keys(NAMES).flatMap((id) => [published(`${NAMES[id]}, mass`, facts[`mass_${id}`]), published(`${NAMES[id]}, natural width`, facts[`width_${id}`])]),
      published('Licence', { ...data.record.licence, display: 'CC0 1.0' }),
      published('The file\u2019s checksum', { ...data.record.file, display: data.events.source_checksum }),
    ]),
  );

  host.setExporter(() => ({
    figures: [svg],
    notes: [
      `Real CMS events, CERN Open Data record 545 (CC0). A teaching sample, not a measurement. ${count(hist.inside)} events, ${gev(view.lo)} to ${gev(view.hi)} GeV, muon pT from ${view.pt} GeV, |eta| up to ${view.eta}${view.global ? ', both global' : ''}.`,
      'Dashed lines: Particle Data Group masses. Curves: this page\u2019s own simple fit.',
    ],
  }));

  // ------------------------------------------------------------------ drawing and state
  function draw() {
    hist = histogram(derived.mass, pass, view);
    drawFigure();
    passed.textContent = count(hist.passed);
    inside.textContent = count(hist.inside);
    headline.textContent = headlineText();
    const found = windowOf(view);
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(found === WINDOWS[i])));
    // Also while the box has the focus: Enter on a value out of range must show the one that is used.
    for (const [input, value] of [[lo, view.lo], [hi, view.hi]]) if (input.value !== String(value)) input.value = String(value);
    pt.value = String(view.pt); eta.value = String(view.eta); bins.value = String(view.bins);
    both.checked = view.global;
    ptOut.textContent = `${view.pt} GeV`;
    etaOut.textContent = String(view.eta);
    binsOut.textContent = String(view.bins);
    pt.setAttribute('aria-valuetext', `${view.pt} GeV`);
    drawBinTable();
    host.exportChanged();
  }

  function remember() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ findView: view });
    }, 250);
  }

  function apply(next) {
    const cuts = next.pt !== view.pt || next.eta !== view.eta || next.global !== view.global;
    view = next;
    if (cuts) {
      pass = passing(derived, view);
      rows = peakRows(derived.mass, pass, facts);
      drawPeaks();
    }
    draw();
  }

  function set(change, { speak = false } = {}) {
    apply(normalise({ ...view, ...change }));
    if (speak) host.announce(`${count(hist.inside)} events from ${gev(view.lo)} to ${gev(view.hi)} GeV. ${headline.textContent}`);
    remember();
  }

  const onNarrow = () => draw();
  narrow.addEventListener('change', onNarrow);
  drawPeaks();
  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.findView ?? null);
      if (said === address) return; // only the year moved
      address = said;
      apply(normalise(next.findView || DEFAULTS));
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(urlTimer);
      narrow.removeEventListener('change', onNarrow);
    },
  };
}
