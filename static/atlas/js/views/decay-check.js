// decay-check.js — /atlas/view/decay-check: can this decay happen, and how far does the particle
// fly? Pick a particle and its products; the page checks charge, baryon number, the three lepton
// numbers and energy one by one, and works out the mean flight length at the momentum you choose.
// The physics is decay-check-model.js; every number is in models/decay-check.json. HTML and SVG only.

import * as state from '../state.js';
import { routePath } from '../address.js';
import { accessDate, downloadFile, fileName } from '../research/files.js';
import {
  LOG_D_MAX, LOG_D_MIN, MAX_DAUGHTERS, P_MAX, P_MIN, bibtexText, check, citationText, csvText, decayText,
  energyText, findListed, flight, fractionText, inputs, lengthText, listedText, massText, particles, publishedCase, sig,
  surviving, twoBodyMomentum, usedSources, usedValues, verdict, powers,
} from './decay-check-model.js';

const CSS_HREF = '/atlas/decay-check.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const L = 52; const R = 14; const T = 72; const B = 48;

const CASES = [
  { id: 'kaon', label: 'Kaon at the KLOE experiment (published)', published: true },
  { id: 'pion', label: 'Pion at rest to a muon', parent: 'pi+', daughters: ['mu+', 'nu-mu'], p: 0, d: 0.01 },
  { id: 'neutron', label: 'Free neutron', parent: 'n', daughters: ['p', 'e-', 'anti-nu-e'], p: 0.001, d: 1000 },
  { id: 'proton-energy', label: 'Proton to neutron', parent: 'p', daughters: ['n', 'e+', 'nu-e'], p: 1, d: 1 },
  { id: 'proton-decay', label: 'Proton decay to e\u207a \u03c0\u2070', parent: 'p', daughters: ['e+', 'pi0'], p: 1, d: 1 },
  { id: 'muon-egamma', label: 'Muon to electron and photon', parent: 'mu-', daughters: ['e-', 'gamma'], p: 1, d: 100 },
  { id: 'higgs', label: 'Higgs to two photons', parent: 'h', daughters: ['gamma', 'gamma'], p: 100, d: 1e-12 },
];
const GROUPS = [['Leptons', ['lepton']], ['Mesons', ['light', 'strange', 'charm', 'bottom', 'ccbar']],
  ['Baryons', ['nucleon', 'lambda', 'sigma', 'xi', 'omega']], ['Gauge and Higgs bosons', ['boson']]];

function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child != null) el.append(child);
  return el;
}

function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined) el.setAttribute(key, value);
  for (const child of [].concat(children)) if (child != null) el.append(child);
  return el;
}

function styles() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); resolve(); };
    document.head.append(link);
  });
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail(`The decay checker has no page called \u201c${ctx.arg}\u201d.`);
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getDecayFacts(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const parts = particles(data);
  const published = publishedCase(data);
  let now = inputs(data, parts, ctx.decay);
  // The address as this view last wrote or read it: only a different one (a link, Back) moves the page.
  let address = JSON.stringify(ctx.decay ?? null);
  let urlTimer = 0;
  let sayTimer = 0;
  let destroyed = false;

  host.setTitle('Can this decay happen?');
  host.setSubtitle('And how far does the particle fly before it does? Numbers from the Particle Data Group.');

  const sourceLink = (id) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, src.title) : null;
  };
  const button = (id, words, act, cls = 'text-btn dk-btn') => {
    const el = h('button', { type: 'button', class: cls, id }, words);
    el.addEventListener('click', act);
    return el;
  };

  // ------------------------------------------------------------------ the controls
  const options = (select, ids) => {
    for (const [label, families] of GROUPS) {
      const group = h('optgroup', { label });
      for (const p of ids) {
        if (families.includes(p.family)) group.append(h('option', { value: p.id }, `${p.name} (${p.symbol})`));
      }
      select.append(group);
    }
    return select;
  };
  const all = [...parts.values()];
  const parentSelect = options(h('select', { id: 'dk-parent' }), all);
  parentSelect.addEventListener('change', () => set({ parent: parentSelect.value }));

  const productList = h('div', { class: 'dk-products', id: 'dk-products' });
  const addButton = button('dk-add', 'Add a product', () => {
    set({ daughters: [...now.daughters, 'gamma'] });
    productList.querySelector('.dk-product:last-child select').focus();
  });
  function drawProducts() {
    if (productList.children.length !== now.daughters.length) {
      productList.replaceChildren(...now.daughters.map((_, i) => {
        const select = options(h('select', { id: `dk-product-${i}`, 'aria-label': `Product ${i + 1}` }), all);
        select.addEventListener('change', () => set({ daughters: now.daughters.map((d, n) => (n === i ? select.value : d)) }));
        const remove = button(`dk-remove-${i}`, 'Remove', () => {
          set({ daughters: now.daughters.filter((_d, n) => n !== i) });
          (productList.querySelector(`#dk-remove-${Math.min(i, now.daughters.length - 1)}:not([disabled])`) || addButton).focus();
        });
        remove.setAttribute('aria-label', `Remove product ${i + 1}`);
        return h('div', { class: 'dk-product' }, [select, remove]);
      }));
    }
    now.daughters.forEach((id, i) => {
      productList.querySelector(`#dk-product-${i}`).value = id;
      productList.querySelector(`#dk-remove-${i}`).disabled = now.daughters.length <= 1;
    });
    addButton.disabled = now.daughters.length >= MAX_DAUGHTERS;
  }

  const logSlider = (id, min, max, label) => h('input', { type: 'range', id, min: String(min), max: String(max), step: '0.05', 'aria-label': label });
  const pSlider = logSlider('dk-p', Math.log10(P_MIN), Math.log10(P_MAX), 'Momentum of the parent, logarithmic');
  const pInput = h('input', { type: 'number', id: 'dk-p-number', min: '0', max: String(P_MAX), step: 'any', inputmode: 'decimal', 'aria-label': 'Momentum of the parent in GeV/c' });
  pSlider.addEventListener('input', () => set({ p: Number((10 ** Number(pSlider.value)).toPrecision(3)) }));
  pInput.addEventListener('change', () => { const v = Number(pInput.value); if (pInput.value !== '' && v >= 0) set({ p: Math.min(P_MAX, v) }); else refresh(); });
  const dSlider = logSlider('dk-d', LOG_D_MIN, LOG_D_MAX, 'Distance from where the particle was made, logarithmic');
  const dInput = h('input', { type: 'number', id: 'dk-d-number', min: '0', step: 'any', inputmode: 'decimal', 'aria-label': 'Distance in metres' });
  dSlider.addEventListener('input', () => set({ d: Number((10 ** Number(dSlider.value)).toPrecision(3)) }));
  dInput.addEventListener('change', () => { const v = Number(dInput.value); if (v > 0) set({ d: Math.min(10 ** LOG_D_MAX, Math.max(10 ** LOG_D_MIN, v)) }); else refresh(); });

  const caseButtons = h('div', { class: 'dk-cases', role: 'group', 'aria-label': 'Examples' }, CASES.map((c) => button(`dk-case-${c.id}`, c.label, () => {
    set(c.published ? { ...published, daughters: [...published.daughters] } : { parent: c.parent, daughters: [...c.daughters], p: c.p, d: c.d }, true);
  })));
  const landmarkButtons = h('p', { class: 'dk-landmarks' }, data.landmarks.map((mark) => button(`dk-mark-${mark.id}`,
    `${mark.label}: ${mark.radius.display}`, () => set({ d: mark.radius.value / (mark.radius.unit === 'cm' ? 100 : 1) }))));

  // ------------------------------------------------------------------ the answer
  const answer = h('p', { class: 'dk-verdict', id: 'dk-verdict' });
  const lawBody = h('tbody', {});
  const laws = h('div', { class: 'dk-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'dk-laws-caption' }, h('table', { class: 'dk-table', id: 'dk-laws' }, [
    h('caption', { id: 'dk-laws-caption' }, 'The laws, one by one'),
    h('thead', {}, h('tr', {}, ['Law', 'Parent', 'Products', 'Kept?'].map((w) => h('th', { scope: 'col' }, w)))),
    lawBody,
  ]));
  const notes = h('div', { class: 'dk-notes', id: 'dk-notes' });
  const listedLine = h('p', { id: 'dk-listed' });

  const read = (id) => h('dd', { id, class: 'dk-num' });
  const lengthOut = read('dk-length');
  const ctauOut = read('dk-ctau');
  const speedOut = read('dk-speed');
  const fractionOut = read('dk-fraction');
  const fractionLabel = h('dt', {});
  const flightNote = h('p', { id: 'dk-flight-note' });

  // ------------------------------------------------------------------ the figure
  const narrow = window.matchMedia('(max-width: 600px)');
  const title = s('title', { id: 'dk-svg-title' });
  const desc = s('desc', { id: 'dk-svg-desc' });
  const plot = s('g', {});
  const svg = s('svg', { class: 'dk-svg', role: 'img', 'aria-labelledby': 'dk-svg-title dk-svg-desc', 'data-export-figure': '' }, [title, desc, plot]);

  function drawFigure(result, way) {
    const [W, H] = narrow.matches ? [360, 340] : [640, 370];
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const parent = result.parent;
    title.textContent = `${parent.name}: fraction still undecayed against distance`;
    const head = [
      s('text', { class: 'dk-stamp', x: 4, y: 16 }, `${decayText(parent, result.daughters)}: ${result.allowed ? 'allowed' : 'forbidden'}`),
    ];
    if (!way || way.stable || way.length === 0) {
      const words = !way ? 'A massless particle has no rest frame and no decay length.'
        : way.stable ? `No decay of the ${parent.name.toLowerCase()} is known: it flies on.`
          : 'At rest: it decays where it is.';
      desc.textContent = words;
      svg.setAttribute('viewBox', `0 0 ${W} 48`);
      plot.replaceChildren(...head, s('text', { class: 'dk-small', x: 4, y: 38 }, words));
      return;
    }
    const centre = Math.log10(way.length);
    const at = Math.log10(now.d);
    // Two decades either side of the mean, widened to keep the chosen distance on the drawing.
    const lo = Math.floor(Math.min(centre - 2, at));
    const hi = Math.ceil(Math.max(centre + 1.5, at));
    const x = (logD) => L + ((W - L - R) * (logD - lo)) / (hi - lo);
    const y = (f) => H - B - (H - B - T) * f;
    const marks = [];
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      marks.push(s('line', { class: 'dk-grid', x1: L, x2: W - R, y1: y(f), y2: y(f) }),
        s('text', { class: 'dk-tick', x: L - 6, y: y(f) + 4, 'text-anchor': 'end' }, `${100 * f}%`));
    }
    const step = Math.max(1, Math.ceil((hi - lo) / (narrow.matches ? 4 : 7)));
    for (let e = lo; e <= hi; e += step) {
      marks.push(s('line', { class: 'dk-axis', x1: x(e), x2: x(e), y1: H - B, y2: H - B + 5 }),
        s('text', { class: 'dk-tick', x: x(e), y: H - B + 19, 'text-anchor': x(e) > W - R - 24 ? 'end' : 'middle' }, lengthText(10 ** e)));
    }
    const points = [];
    for (let i = 0; i <= 200; i += 1) {
      const logD = lo + ((hi - lo) * i) / 200;
      points.push(`${x(logD).toFixed(1)},${y(surviving(10 ** logD, way.length)).toFixed(1)}`);
    }
    // Detector radii of the data file that fall on the drawing.
    const drawn = data.landmarks.map((m) => ({ m, e: Math.log10(m.radius.value / (m.radius.unit === 'cm' ? 100 : 1)) }))
      .filter(({ e }) => e >= lo && e <= hi);
    // Each radius is written up its own line, so that the words never cross.
    const landmarks = drawn.flatMap(({ m, e }) => [
      s('line', { class: 'dk-landmark', x1: x(e), x2: x(e), y1: T, y2: H - B }),
      s('text', { class: 'dk-tick', 'text-anchor': 'end', transform: `translate(${x(e) - 4} ${T + 4}) rotate(-90)` },
        narrow.matches ? m.radius.display : `${m.radius.display}: ${m.label.replace(/^KLOE(-2)? /, '')}`),
    ]);
    const f = surviving(now.d, way.length);
    plot.replaceChildren(...head,
      s('text', { class: 'dk-small', x: 4, y: 34 }, `Mean flight ${lengthText(way.length)} at ${sig(now.p)} GeV/c`),
      s('text', { class: 'dk-small dk-key-you', x: 4, y: 52 }, `At ${lengthText(now.d)}: ${fractionText(f)} still flying`),
      ...marks, ...landmarks,
      s('line', { class: 'dk-axis', x1: L, x2: W - R, y1: H - B, y2: H - B }),
      s('line', { class: 'dk-mean', x1: x(centre), x2: x(centre), y1: y(Math.exp(-1)), y2: H - B }),
      s('polyline', { class: 'dk-curve', points: points.join(' ') }),
      s('line', { class: 'dk-you', x1: x(at), x2: x(at), y1: T, y2: H - B }),
      s('circle', { class: 'dk-dot', cx: x(at), cy: y(f), r: 5 }),
      s('text', { class: 'dk-small', x: (L + W - R) / 2, y: H - 8, 'text-anchor': 'middle' }, 'Distance (logarithmic)'),
    );
    desc.textContent = `A falling curve: the fraction of particles not yet decayed. The mean flight length is ${lengthText(way.length)}; at ${lengthText(now.d)} the fraction is ${fractionText(f)}.`;
  }

  // ------------------------------------------------------------------ the values and their sources
  const valueBody = h('tbody', {});
  const valueTable = h('div', { class: 'dk-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'dk-values-caption' }, h('table', { class: 'dk-table', id: 'dk-values' }, [
    h('caption', { id: 'dk-values-caption' }, 'Published values used now, as printed'),
    h('thead', {}, h('tr', {}, ['Quantity', 'Value', 'Printed in the source'].map((w) => h('th', { scope: 'col' }, w)))),
    valueBody,
  ]));
  const copyBox = h('div', { class: 'dk-copy' });
  const where = () => ({ link: window.location.origin + routePath({ type: 'view', slug: 'decay-check' }) + addressQuery(), accessed: accessDate() });
  const addressQuery = () => `?dk1=${encodeURIComponent(now.parent)}&dk2=${encodeURIComponent(now.daughters.join(','))}&dk3=${now.p}&dk4=${now.d}`;
  const name = (extension) => fileName(['decay-check', parts.get(now.parent).name], extension);
  const actions = h('div', { class: 'dk-actions' }, [
    button('dk-csv', 'Download the numbers (CSV)', () => downloadFile(name('csv'), csvText(data, parts, now, sources, where()), 'text/csv')),
    button('dk-cite', 'Copy citation', async () => {
      const text = citationText(data, parts, now, sources, where());
      copyBox.replaceChildren();
      try {
        await navigator.clipboard.writeText(text);
        host.announce('Citation copied.');
        copyBox.append(h('p', {}, 'Citation copied.'));
      } catch (error) {
        const area = h('textarea', { readonly: true, rows: 5, 'aria-label': 'Citation' }, text);
        copyBox.append(h('p', {}, 'Copying was not allowed here. The citation is selected below.'), area);
        area.focus();
        area.select();
      }
    }),
    button('dk-bib', 'Download BibTeX', () => downloadFile(name('bib'), bibtexText(data, parts, now, sources), 'application/x-bibtex')),
  ]);
  const sourceList = h('ul', { id: 'dk-sources' });

  // ------------------------------------------------------------------ one reading
  function refresh() {
    const result = check(parts, now.parent, now.daughters);
    const parent = result.parent;
    const way = flight(parent, now.p, data);
    parentSelect.value = now.parent;
    drawProducts();
    pSlider.value = String(Math.log10(Math.max(P_MIN, now.p)));
    pSlider.setAttribute('aria-valuetext', `${sig(now.p)} GeV/c`);
    // Also while the box has the focus: Enter on a value out of range must show the one that is used.
    if (pInput.value !== String(now.p)) pInput.value = String(now.p);
    dSlider.value = String(Math.log10(now.d));
    dSlider.setAttribute('aria-valuetext', lengthText(now.d));
    if (dInput.value !== String(now.d)) dInput.value = String(now.d);

    answer.textContent = verdict(result);
    answer.dataset.allowed = String(result.allowed);
    lawBody.replaceChildren(...result.rows.map((r) => h('tr', { 'data-law': r.key, 'data-ok': String(r.ok) }, [
      h('th', { scope: 'row' }, r.label), h('td', {}, r.before), h('td', {}, r.after),
      h('td', { class: r.ok ? 'dk-kept' : 'dk-broken' }, r.ok ? '\u2713 kept' : '\u2717 broken'),
    ])));

    const listed = findListed(data.decays, parts, now.parent, now.daughters);
    const searched = findListed(data.searches, parts, now.parent, now.daughters);
    const lines = result.notes.map((words) => h('p', {}, words));
    if (result.allowed) {
      lines.push(h('p', {}, `Energy released (Q): ${energyText(result.q)}. \u201cAllowed\u201d means only that these laws permit it, not that it is common or has been seen.`));
      if (result.daughters.length === 2) {
        const star = twoBodyMomentum(parent.mass, result.daughters[0].mass, result.daughters[1].mass);
        lines.push(h('p', { id: 'dk-star' }, `In the parent\u2019s rest frame each product leaves with ${sig(star / 1000 >= 1 ? star / 1000 : star)} ${star >= 1000 ? 'GeV/c' : 'MeV/c'}.`));
      }
    }
    if (result.broken.includes('baryon') && parent.family === 'nucleon') {
      lines.push(h('p', {}, ['Experiments watch huge tanks for exactly this: ', h('a', { href: '/atlas/view/plot/proton-decay' }, 'limits on the proton\u2019s lifetime'), '.']));
    }
    if (result.broken.some((k) => ['le', 'lmu', 'ltau'].includes(k))) {
      lines.push(h('p', {}, ['Lepton numbers are not exact: neutrinos change flavour, and some theories let lepton number break altogether, which is looked for in ',
        h('a', { href: '/atlas/view/plot/double-beta-decay' }, 'neutrinoless double beta decay'), '.']));
    }
    notes.replaceChildren(...lines);
    if (listed) {
      listedLine.replaceChildren(listedText(listed, now.parent));
    } else if (searched) {
      listedLine.replaceChildren(`Experiments have looked and not seen it: the fraction of decays is ${powers(searched.limit.display)}.`);
    } else {
      listedLine.replaceChildren(result.allowed ? 'This page holds no published figure for this decay.' : '');
    }

    ctauOut.textContent = parent.mass ? (way.stable ? 'not known to decay' : lengthText(way.ctau)) : parent.family === 'lepton' ? 'taken as massless' : 'massless';
    lengthOut.textContent = !way ? 'none' : way.stable ? 'no limit' : lengthText(way.length);
    lengthOut.dataset.metres = way ? String(way.length) : '';
    speedOut.textContent = !way ? 'the speed of light' : `\u03b2 = ${way.beta > 0.999 ? `1 \u2212 ${sig(1 / (way.gamma ** 2 * (1 + way.beta)), 2)}` : sig(way.beta)}, \u03b3 = ${sig(way.gamma)}`;
    fractionLabel.textContent = `Still undecayed after ${lengthText(now.d)}`;
    fractionOut.textContent = !way ? 'all' : fractionText(surviving(now.d, way.length));
    const atPublished = now.parent === published.parent && Math.abs(now.p - published.p) < 1e-9;
    flightNote.replaceChildren(atPublished
      ? `The KLOE experiment studied these kaons at a \u03c6 factory: a \u03c6 meson decaying at rest to K\u2070L K\u2070S gives each 110 MeV/c. The KLOE-2 inner tracker design report gives the flight as ${data.published.flight.display}; this page works out ${lengthText(way.length)}.`
      : (parent.broad || (way && !way.stable && way.ctau < 1e-9) ? 'Far too short to see: detectors only ever see what it decays into.' : ''));
    drawFigure(result, way);

    valueBody.replaceChildren(...usedValues(data, parts, now).map((u) => h('tr', {}, [
      h('th', { scope: 'row' }, u.what), h('td', {}, u.display),
      h('td', {}, [h('q', {}, u.node.quote), h('span', { class: 'dk-locator' }, u.node.locator)]),
    ])));
    sourceList.replaceChildren(...usedSources(data, parts, now, sources).map((src) => h('li', {}, sourceLink(src.id))));
    host.exportChanged();
    return result;
  }

  function remember() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (destroyed) return;
      const decay = { parent: now.parent, daughters: [...now.daughters], p: now.p, d: now.d };
      address = JSON.stringify(decay);
      state.patchQuietly({ decay });
    }, 250);
  }

  function set(patch, speakNow = false) {
    now = { ...now, ...patch };
    const result = refresh();
    remember();
    window.clearTimeout(sayTimer);
    const say = () => host.announce(`${verdict(result)} Mean flight ${lengthOut.textContent}.`);
    if (speakNow) say(); else sayTimer = window.setTimeout(say, 500);
  }

  // ------------------------------------------------------------------ the page
  const field = (label, forId, nodes) => h('div', { class: 'dk-field' }, [h('label', { for: forId }, label), ...nodes]);
  host.body.replaceChildren(h('div', { class: 'dk-page' }, [
    h('p', { class: 'dk-intro' }, 'Choose a particle and what it turns into. The page starts with a published case: a short-lived kaon at the KLOE experiment.'),
    caseButtons,
    h('div', { class: 'dk-stage' }, [
      h('section', { class: 'dk-controls', 'aria-label': 'The decay' }, [
        field('Particle that decays', 'dk-parent', [parentSelect]),
        h('fieldset', { class: 'dk-field' }, [h('legend', {}, 'What it decays into'), productList, addButton]),
        field('Its momentum (GeV/c)', 'dk-p-number', [pInput, pSlider]),
        field('Look at this distance (m)', 'dk-d-number', [dInput, dSlider]),
        landmarkButtons,
      ]),
      h('section', { class: 'dk-answer', 'aria-label': 'The answer' }, [answer, laws, notes, listedLine]),
    ]),
    h('section', { class: 'dk-flight', 'aria-label': 'How far it flies' }, [
      h('h2', {}, 'How far does it fly?'),
      h('dl', {}, [
        h('div', {}, [h('dt', {}, 'Mean flight length L at this momentum'), lengthOut]),
        h('div', {}, [h('dt', {}, 'c times its mean life, c\u03c4'), ctauOut]),
        h('div', {}, [h('dt', {}, 'Speed and time dilation'), speedOut]),
        h('div', {}, [fractionLabel, fractionOut]),
      ]),
      flightNote,
      h('figure', { class: 'dk-figure' }, svg),
    ]),
    h('section', { class: 'dk-method' }, [
      h('p', { id: 'dk-formula' }, 'Allowed: each of charge, baryon number and the three lepton numbers adds up to the same before and after, and the parent weighs more than its products together (M > \u03a3m).'),
      h('p', {}, 'Flight: L = (p / mc) c\u03c4, the momentum over the mass, times the distance light covers in one mean life. A fraction exp(\u2212d/L) is still there after a distance d. For a particle with a published width \u0393 instead of a life, c\u03c4 = \u0127c / \u0393.'),
      h('h2', {}, 'What this leaves out'),
      h('ul', { id: 'dk-left-out' }, [
        'Spin and angular momentum, parity, C parity and isospin: some decays that pass here are still forbidden by these.',
        'Strangeness, charm and beauty, and which force does the work. The weak force changes them; how often a decay happens depends on all of this.',
        'Neutrino masses are taken as zero, so a heavier neutrino decaying to a lighter one is not considered. Neutrino oscillation does not conserve the three lepton numbers separately.',
        'One mass for each particle: short-lived ones (W, Z, H, \u03c6) have a spread of masses, so a little below threshold is not quite impossible.',
        'The particle is free. Inside a nucleus the binding energy enters the sum: there a proton can turn into a neutron (\u03b2\u207a decay), and a neutron can be stable.',
        'The Higgs width is not a direct measurement: the published value assumes equal on-shell and off-shell couplings.',
        'The flight is a mean in empty space: no magnetic field, no energy loss, and no particle stopping or being captured in material.',
      ].map((words) => h('li', {}, words))),
    ]),
    h('section', { class: 'dk-numbers' }, [actions, copyBox, valueTable]),
  ]));
  host.method.replaceChildren(h('p', {}, 'Masses, mean lives, widths and decay momenta are the Particle Data Group\u2019s; the published kaon case is the KLOE collaboration\u2019s. The sources of the values in use:'), sourceList);
  refresh();
  const onWidth = () => refresh();
  narrow.addEventListener('change', onWidth);

  return {
    update(next) {
      const incoming = JSON.stringify(next.decay ?? null);
      if (incoming === address) return;
      address = incoming;
      window.clearTimeout(urlTimer);
      now = inputs(data, parts, next.decay);
      refresh();
    },
    destroy() {
      destroyed = true;
      narrow.removeEventListener('change', onWidth);
      window.clearTimeout(urlTimer);
      window.clearTimeout(sayTimer);
    },
  };
}
