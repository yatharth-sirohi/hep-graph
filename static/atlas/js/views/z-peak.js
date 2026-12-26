// z-peak.js — /atlas/view/z-peak: count the families of light neutrinos from the Z resonance.
// The arithmetic is z-peak-model.js's (its design note says what is drawn and what is left out);
// every input, constant and measured point is in models/z-peak.json (A53). SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  COMPARED, DEFAULT_NU, PLOT_RANGE, RANGES, caseOf, clampInputs, curve, defaults, downloadRows, pointsMismatch,
  prediction, radiatedTop, result,
} from './z-peak-model.js';

const CSS_HREF = '/atlas/z-peak.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const KEYS = ['case', 'sigma', 'ratio', 'nu'];
export const BADGE = 'Simplified line shape: the count is computed from the peak formula, not from this drawing.';

function element(ns, tag, attrs, children) {
  const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) if (child != null && child !== false) el.append(child);
  return el;
}
const h = (tag, attrs = {}, children = []) => element(null, tag, attrs, children);
const s = (tag, attrs = {}, children = []) => element(SVG_NS, tag, attrs, children);
const f4 = (v) => v.toFixed(4);
function referenceText(source) {
  if (!source) return '';
  const r = source.reference || {};
  return [source.title, source.publisher, r.arxiv && `arXiv:${r.arxiv}`, r.doi && `doi:${r.doi}`, source.url].filter(Boolean).join('. ');
}
const signed = (v, digits) => `${v > 0 ? '+' : v < 0 ? '\u2212' : ''}${Math.abs(v).toFixed(digits)}`;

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
    host.fail('There is no such page. \u201cCount the neutrino families\u201d is at /atlas/view/z-peak.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getZPeak(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const narrow = window.matchMedia('(max-width: 700px)');
  let view = ctx.zPeak ?? null;
  let address = JSON.stringify(view);
  let now = clampInputs(data, view || {});
  let out = null;
  let radiationCurve = true;
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  host.setTitle('Count the neutrino families');
  host.setSubtitle(h('span', { class: 'zp-badge', id: 'zp-badge' }, BADGE));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const cite = (node, words) => link(node.sources[0], words || node.locator);

  // ------------------------------------------------------------------ controls
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn zp-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const caseSelect = h('select', { id: 'zp-case' }, data.cases.map((c) => h('option', { value: c.id }, c.label)));
  caseSelect.addEventListener('change', () => change({ case: caseSelect.value, sigma: null, ratio: null }, true));
  const sliders = {};
  function slider(key, id, label, unit, note) {
    const { min, max, step } = RANGES[key];
    const range = h('input', { type: 'range', id, min, max, step });
    const box = h('input', {
      type: 'number', id: `${id}-box`, min, max, step: 'any', inputmode: 'decimal',
      'aria-label': `${label}${unit ? ` in ${unit}` : ''}, typed`,
    });
    range.addEventListener('input', () => change({ [key]: Number(range.value) }));
    box.addEventListener('change', () => change({ [key]: box.value === '' ? null : Number(box.value) }, true));
    sliders[key] = { range, box, unit };
    return h('div', { class: 'zp-control' }, [
      h('label', { for: id, class: 'zp-label' }, label),
      h('div', { class: 'zp-row' }, [range, box, unit ? h('span', { class: 'zp-unit' }, unit) : null]),
      h('p', { class: 'zp-help' }, note),
    ]);
  }
  const radiation = h('input', { type: 'checkbox', id: 'zp-radiation', checked: true });
  radiation.addEventListener('change', () => { radiationCurve = radiation.checked; draw(); });

  const controls = h('div', { class: 'zp-controls' }, [
    h('div', { class: 'zp-control' }, [h('label', { for: 'zp-case', class: 'zp-label' }, 'Published inputs'), caseSelect]),
    h('div', { class: 'zp-row zp-apply' }, [
      button('zp-apply-2019', 'Apply the 2019 luminosity correction', () => change({ case: 'beam2019', sigma: null, ratio: null }, true)),
      button('zp-apply-2020', 'And the 2020 Bhabha calculation', () => change({ case: 'bhabha2020', sigma: null, ratio: null }, true)),
      button('zp-reset', 'Published case', () => change({ case: null, sigma: null, ratio: null, nu: null }, true)),
    ]),
    slider('sigma', 'zp-sigma', 'Peak cross-section to hadrons', 'nb', 'Measured. Changes the count and the dotted curve.'),
    slider('ratio', 'zp-ratio', 'Hadronic over leptonic decays', '', 'Measured. Changes the count only: it moves no curve.'),
    slider('nu', 'zp-nu', 'Neutrino species of the drawn prediction', '', 'A hypothesis to test against the peak. It does not change the count.'),
    h('label', { class: 'zp-check' }, [radiation, h('span', {}, 'Also draw the prediction without photon radiation')]),
  ]);

  // ------------------------------------------------------------------ the count
  const nOut = h('strong', { class: 'zp-n', id: 'zp-n' });
  const verdict = h('p', { class: 'zp-verdict', id: 'zp-verdict' });
  const words = h('div', { class: 'zp-headline' }, [
    h('p', {}, ['Light neutrino species counted from the peak: ', nOut]),
    verdict,
  ]);

  const rulerTitle = s('title', { id: 'zp-ruler-t' }, 'The count beside the published ones');
  const rulerDesc = s('desc', { id: 'zp-ruler-d' });
  const ruler = s('svg', { class: 'zp-svg zp-ruler', role: 'img', 'aria-labelledby': 'zp-ruler-t zp-ruler-d', 'data-export-figure': '' });
  // the count and, beside it, where it stands among the published ones
  const headline = h('div', { class: 'zp-top' }, [words, ruler]);
  const chartTitle = s('title', { id: 'zp-chart-t' }, 'The Z peak: cross-section to hadrons against collision energy');
  const chartDesc = s('desc', { id: 'zp-chart-d' });
  const chart = s('svg', { class: 'zp-svg zp-chart', id: 'zp-chart', role: 'img', 'aria-labelledby': 'zp-chart-t zp-chart-d', 'data-export-figure': '' });
  const thought = h('p', { class: 'zp-warn', id: 'zp-thought' });
  const pointsNote = h('p', { class: 'zp-help' }, [
    `Points: ${data.points.experiment}\u2019s ${data.points.rows.length} measured cross-sections (`,
    cite(data.points.rows[0], 'OPAL, Table 8'),
    '), one experiment\u2019s, not the four combined, and the same whichever published inputs you choose. They are the values OPAL corrected for the spread of the beam energy. The bars are statistical errors; most are smaller than the dots.',
  ]);

  const RULER = { from: 2.94, to: 3.04 };
  function drawRuler() {
    const W = narrow.matches ? 340 : 440;
    const rows = [...data.cases.map((c) => ({ id: c.id, name: c.published.value.toFixed(4), short: c.id === 'lep2006' ? '2006' : c.id === 'beam2019' ? '2019' : '2020', v: c.published.value, e: c.published.error })),
      { id: 'yours', name: f4(out.n), short: 'This page', v: out.n, e: out.error }];
    const L = 74; const R = W - 58;
    const H = 34 + rows.length * 24 + 24;
    const x = (v) => L + ((Math.min(RULER.to, Math.max(RULER.from, v)) - RULER.from) / (RULER.to - RULER.from)) * (R - L);
    const parts = [rulerTitle, rulerDesc,
      s('line', { class: 'zp-three', x1: x(3), x2: x(3), y1: 16, y2: H - 22 }),
      s('text', { x: x(3), y: 12, 'text-anchor': 'middle' }, '3 species')];
    rows.forEach((r, i) => {
      const y = 34 + i * 24;
      const yours = r.id === 'yours';
      const off = r.v < RULER.from || r.v > RULER.to;
      parts.push(s('g', { class: yours ? 'zp-mine' : 'zp-pub', 'data-mark': r.id }, [
        s('text', { x: 4, y: y + 4 }, r.short),
        off ? null : s('line', { x1: x(r.v - r.e), x2: x(r.v + r.e), y1: y, y2: y }),
        off ? s('path', { d: r.v < RULER.from ? `M ${L} ${y} l 9 -6 v 12 z` : `M ${R} ${y} l -9 -6 v 12 z` })
          : s('circle', { cx: x(r.v), cy: y, r: yours ? 5 : 3.5 }),
        s('text', { x: W - 4, y: y + 4, 'text-anchor': 'end' }, r.name),
      ]));
    });
    for (const v of [2.94, 2.96, 2.98, 3.02, 3.04]) {
      parts.push(s('text', { class: 'zp-tick', x: x(v), y: H - 6, 'text-anchor': 'middle' }, v.toFixed(2)));
    }
    parts.push(s('text', { class: 'zp-tick', x: x(3), y: H - 6, 'text-anchor': 'middle' }, '3.00'));
    ruler.setAttribute('viewBox', `0 0 ${W} ${H}`);
    ruler.replaceChildren(...parts);
    rulerDesc.textContent = `This page: ${f4(out.n)} plus or minus ${f4(out.error)}. Published: ${data.cases.map((c) => `${c.published.value.toFixed(4)} plus or minus ${c.published.error} (${c.label})`).join('; ')}.`;
  }

  // The predictions depend on the case and the species alone: kept, so that moving another control is quick.
  const kept = new Map();
  function keep(name, nu, make) {
    const key = `${name} ${now.case} ${nu}`;
    if (!kept.has(key)) {
      if (kept.size > 200) kept.clear();
      kept.set(key, make());
    }
    return kept.get(key);
  }

  function drawChart() {
    const small = narrow.matches;
    const W = small ? 340 : 720; const H = small ? 450 : 480;
    // on a phone the key is under the plot, where it covers no curve
    const L = 40; const R = W - 8; const T = 10; const B = H - (small ? 96 : 40);
    const step = 0.05;
    const predicted = (nu) => keep('curve', nu, () => curve(data, now, { nu, step }));
    const species = COMPARED.map((nu) => ({ nu, points: predicted(nu) }));
    const mine = predicted(now.nu);
    const bare = radiationCurve ? curve(data, now, { step, radiation: false }) : null;
    const measured = curve(data, now, { kind: 'measured', step });
    const biggest = Math.max(...[...species.map((c) => c.points), mine, bare || [], measured].flat().map((p) => p.sigma));
    const top = Math.max(45, Math.ceil((biggest + 1) / 5) * 5);
    const x = (e) => L + ((e - PLOT_RANGE.from) / (PLOT_RANGE.to - PLOT_RANGE.from)) * (R - L);
    const y = (v) => B - (v / top) * (B - T);
    const d = (points) => points.map((p, i) => `${i ? 'L' : 'M'} ${x(p.e).toFixed(2)} ${y(p.sigma).toFixed(2)}`).join(' ');
    const parts = [chartTitle, chartDesc];
    for (let v = 0; v <= top; v += 10) {
      parts.push(s('line', { class: 'zp-grid', x1: L, x2: R, y1: y(v), y2: y(v) }),
        s('text', { class: 'zp-tick', x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
    }
    for (let e = PLOT_RANGE.from; e <= PLOT_RANGE.to; e += 1) {
      parts.push(s('line', { class: 'zp-grid', x1: x(e), x2: x(e), y1: B, y2: B + 4 }),
        s('text', { class: 'zp-tick', x: x(e), y: B + 18, 'text-anchor': 'middle' }, String(e)));
    }
    parts.push(s('text', { x: (L + R) / 2, y: B + 34, 'text-anchor': 'middle' }, 'Collision energy (GeV)'),
      s('text', { x: L + 6, y: T + 12 }, '\u03c3(hadrons), nb'));
    for (const c of species) parts.push(s('path', { class: 'zp-species', 'data-species': c.nu, d: d(c.points) }));
    if (bare) parts.push(s('path', { class: 'zp-bare', 'data-curve': 'bare', d: d(bare) }));
    parts.push(s('path', { class: 'zp-mine-curve', 'data-curve': 'predicted', d: d(mine) }),
      s('path', { class: 'zp-measured', 'data-curve': 'measured', d: d(measured) }));
    for (const p of data.points.rows) {
      parts.push(s('line', { class: 'zp-bar', x1: x(p.energy), x2: x(p.energy), y1: y(p.sigma - p.error), y2: y(p.sigma + p.error) }),
        s('circle', { class: 'zp-point', cx: x(p.energy).toFixed(2), cy: y(p.sigma).toFixed(2), r: small ? 2.6 : 3.4 }));
    }
    // each comparison curve is named at its own top
    for (const c of species) {
      const peak = c.points.reduce((a, b) => (b.sigma > a.sigma ? b : a));
      parts.push(s('text', { class: 'zp-halo', x: x(peak.e), y: y(peak.sigma) - 5, 'text-anchor': 'middle' }, String(c.nu)));
    }
    const keys = [['zp-mine-curve', `Predicted, ${now.nu} species`], ['zp-species', 'Predicted, 2, 3 and 4'],
      bare ? ['zp-bare', 'No photon radiation'] : null, ['zp-measured', 'From your peak value'], ['zp-point', 'Measured by OPAL']].filter(Boolean);
    keys.forEach(([cls, words], i) => {
      const kx = small ? 4 + (i % 2) * 170 : R - 200;
      const ky = small ? B + 56 + Math.floor(i / 2) * 17 : T + 14 + i * 19;
      parts.push(cls === 'zp-point' ? s('circle', { class: cls, cx: kx + 11, cy: ky - 4, r: 3 })
        : s('path', { class: cls, d: `M ${kx} ${ky - 4} h 22` }), s('text', { class: 'zp-key', x: kx + 28, y: ky }, words));
    });
    chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
    chart.replaceChildren(...parts);
    chart.dataset.top = String(top);
    const at = (points) => points.reduce((a, b) => (b.sigma > a.sigma ? b : a));
    const p = at(mine);
    chartDesc.textContent = `With ${now.nu} neutrino species the predicted peak, as measured, reaches ${p.sigma.toFixed(1)} nb at ${p.e.toFixed(2)} GeV; ${species.map((c) => `with ${c.nu} it reaches ${at(c.points).sigma.toFixed(1)} nb`).join(', ')}. The table below gives the numbers.`;
  }

  // ------------------------------------------------------------------ the tables
  const readings = h('dl', { class: 'zp-readings', id: 'zp-readings' });
  const partsBody = h('tbody', {});
  const speciesBody = h('tbody', {});
  const pointsBody = h('tbody', {});
  const table = (id, caption, heads, body) => h('div', { class: 'zp-scroll', tabindex: '0', role: 'region', 'aria-labelledby': `${id}-c` },
    h('table', { class: 'zp-table', id }, [h('caption', { id: `${id}-c` }, caption),
      h('thead', {}, h('tr', {}, heads.map((w) => h('th', { scope: 'col' }, w)))), body]));
  const row = (heads, label, cells, attrs = {}) => h('tr', attrs, [h('th', { scope: 'row' }, label),
    ...cells.map((v, i) => h('td', { 'data-label': heads[i + 1] }, v))]);
  const PART_HEADS = ['Input', 'Its value', 'Moves the count by'];
  const SPECIES_HEADS = ['Species', 'Total width (GeV)', 'Peak, no radiation (nb)', 'Peak as measured (nb)', 'Typical distance from OPAL\u2019s points'];
  const POINT_HEADS = ['Energy (GeV)', 'OPAL (nb)', 'Your species', 'From your peak value'];
  const whenInputs = h('p', { class: 'zp-help' });

  function fillTables() {
    const c = caseOf(data, now.case);
    partsBody.replaceChildren(...[
      ['peak', 'Peak cross-section', `${now.sigma} \u00b1 ${c.peak.error} nb`],
      ['ratio', 'Hadronic over leptonic', `${now.ratio} \u00b1 ${c.ratio.error}`],
      ['mass', 'Z mass', `${c.mass.value} \u00b1 ${c.mass.error} GeV`],
      ['nu_ratio', 'Theory: neutrino over lepton width', `${c.nu_ratio.value} \u00b1 ${c.nu_ratio.error}`],
    ].map(([key, label, v]) => row(PART_HEADS, label, [v, `\u00b1 ${f4(out.parts[key])}`], { 'data-part': key })));
    const nus = [...new Set([...COMPARED, now.nu])].sort((a, b) => a - b);
    speciesBody.replaceChildren(...nus.map((nu) => {
      const p = prediction(data, nu, c.id);
      const high = keep('top', nu, () => radiatedTop(data, now, nu));
      return row(SPECIES_HEADS, String(nu), [p.width.toFixed(4), p.peak.toFixed(3), high.toFixed(2),
        `${keep('mismatch', nu, () => pointsMismatch(data, now, { nu })).toFixed(1)}%`], { 'data-species-row': nu });
    }));
    pointsBody.replaceChildren(...data.points.rows.map((p) => {
      const at = (kind) => curve(data, now, { kind, from: p.energy, to: p.energy + 0.001, step: 0.001 })[0].sigma.toFixed(3);
      return row(POINT_HEADS, p.energy.toFixed(3), [`${p.sigma} \u00b1 ${p.error}`, at('predicted'), at('measured')]);
    }));
  }

  const gapWords = (c) => {
    const first = data.cases[0].published.value.toFixed(4);
    if (c.id === 'lep2006') return ['The difference is rounding, as ', cite(data.formulae.count, 'arXiv:1912.02067, footnote 1'), ', also finds.'];
    if (c.id === 'beam2019') return `That paper adds its shift to the 2006 report\u2019s ${first}, so it carries the same small difference.`;
    return 'This paper starts again from the unrounded value: only the last digit of its printed inputs is left.';
  };

  function draw() {
    out = result(data, now);
    const c = caseOf(data, now.case);
    nOut.textContent = `${f4(out.n)} \u00b1 ${f4(out.error)}`;
    const from3 = (out.n - 3) / out.error;
    const beside = `That is ${Math.abs(from3).toFixed(1)} standard errors ${from3 < 0 ? 'below' : 'above'} 3.`;
    if (!out.changed) {
      verdict.replaceChildren(`Published case: ${c.label}. The paper prints `,
        h('strong', {}, `${c.published.value.toFixed(4)} \u00b1 ${c.published.error}`), ' (', cite(c.published, c.published.locator), '). ', ...[gapWords(c)].flat(), ` ${beside}`);
    } else {
      verdict.replaceChildren(`You have left the published inputs (the paper\u2019s count is ${c.published.value.toFixed(4)}). ${beside} The errors are kept as published.`);
    }
    verdict.dataset.published = out.changed ? 'no' : 'yes';

    const pull = (v) => `${Math.abs(v).toFixed(1)} measurement errors ${v < 0 ? 'below' : 'above'}`;
    const shift = out.luminosityShift;
    const lumi = data.comparisons.error_per_luminosity;
    readings.replaceChildren(...[
      ['peak', `Peak predicted for ${now.nu} species`, `${out.predicted.peak.toFixed(3)} nb, ${pull(out.peakPull)} your ${now.sigma} nb`],
      ['width', `Width predicted for ${now.nu} species`, `${out.predicted.width.toFixed(4)} GeV, ${pull(out.widthPull)} the measured ${c.width.value} GeV`],
      ['one', 'One species more would', `lower the peak by ${Math.abs(out.perNeutrino.peak).toFixed(2)} nb and widen the Z by ${(1000 * out.perNeutrino.width).toFixed(0)} MeV`],
      ['lumi', 'Your peak value as a luminosity error', [Math.abs(shift) < 0.0005 ? 'none: it is the published value. ' : `the published case with its luminosity ${signed(shift, 3)}% off. `,
        'The report\u2019s rule: \u03b4N is about ', cite(lumi, `${lumi.value} \u03b4L/L`), '.']],
    ].map(([key, dt, dd]) => h('div', { 'data-reading': key }, [h('dt', {}, dt), h('dd', {}, dd)])));

    thought.textContent = now.nu === DEFAULT_NU ? ''
      : `A thought experiment: the bold curve is a Z with ${now.nu} light neutrino species${Number.isInteger(now.nu) ? '' : ' (a fraction of a species does not exist)'}.`;
    thought.hidden = now.nu === DEFAULT_NU;
    whenInputs.textContent = `Predictions use ${c.label}; the hadron and lepton widths are the 2006 fit\u2019s in every case.`;

    caseSelect.value = c.id;
    for (const [key, { range, box, unit }] of Object.entries(sliders)) {
      range.value = String(now[key]);
      range.setAttribute('aria-valuetext', `${now[key]}${unit ? ` ${unit === 'nb' ? 'nanobarns' : unit}` : ''}`);
      // Also while the box has the focus: Enter on a value out of range must show the one that is used.
      if (box.value !== String(now[key])) box.value = String(now[key]);
    }
    drawRuler();
    drawChart();
    fillTables();
    host.exportChanged();
  }

  // What the address holds: only what differs from the published case.
  function tidy(patch) {
    const next = { ...(view || {}), ...patch };
    const wanted = clampInputs(data, next);
    for (const key of ['sigma', 'ratio', 'nu']) wanted[key] = Number(wanted[key].toFixed(4));
    const base = { ...defaults(data, wanted.case), case: data.default_case };
    const said = {};
    for (const key of KEYS) if (wanted[key] !== base[key]) said[key] = wanted[key];
    return Object.keys(said).length ? said : null;
  }

  function change(patch, atOnce = false) {
    view = tidy(patch);
    now = clampInputs(data, view || {});
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => host.announce(`${f4(out.n)} plus or minus ${f4(out.error)} neutrino species.`), atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ zPeak: view });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const idsOf = (rows) => [...new Set(rows.flatMap((r) => r.source.split(' ')).filter(Boolean))];
  const csv = () => buildCsv({
    preamble: ['HEP Atlas: Count the neutrino families from the Z peak', `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      BADGE, 'Outputs and curves are this page\u2019s calculation. Published rows carry the paper\u2019s own words.'],
    header: ['kind', 'name', 'value', 'unit', 'source_id', 'reference', 'quote', 'locator'],
    rows: downloadRows(data, now).map((r) => [r.section, r.name, r.value, r.unit, r.source,
      r.source.split(' ').filter(Boolean).map((id) => referenceText(sources.byId?.[id])).join('; '), r.quote, r.locator]),
  });
  const citationList = () => [
    `HEP Atlas, \u201cCount the neutrino families from the Z peak\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...idsOf(downloadRows(data, now)).map((id, i) => `[${i + 1}] ${referenceText(sources.byId?.[id]) || id}`),
  ].join('\n');
  const bibtex = () => `${idsOf(downloadRows(data, now)).map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // A review with neither a DOI nor an arXiv number on file: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const actions = h('div', { class: 'zp-row zp-actions' }, [
    button('zp-csv', 'Download the numbers (CSV)', () => downloadFile('z-peak-neutrino-count.csv', csv(), 'text/csv')),
    button('zp-cite', 'Download the sources (text)', () => downloadFile('z-peak-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('zp-bib', 'Download BibTeX', () => downloadFile('z-peak.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const k = data.formulae;
  const method = h('section', { class: 'zp-method', 'aria-labelledby': 'zp-method-head' }, [
    h('h3', { id: 'zp-method-head' }, 'The method'),
    h('p', {}, ['N (\u0393\u03bd\u03bd/\u0393\u2113\u2113) = \u221a(12\u03c0 R / (m\u00b2 \u03c3)) \u2212 R \u2212 3 \u2212 \u03b4\u03c4. In words: the height of the peak \u03c3 and the ratio R of hadronic to leptonic decays fix the Z\u2019s total width in units of its width to one lepton pair; take away the quarks and the three charged leptons, and divide what is left, which is unseen, by the width the Standard Model gives one neutrino species. ',
      cite(k.count, 'arXiv:1912.02067, eq. 1'), '.']),
    h('p', {}, ['The curves are a resonance with an energy-dependent width, \u03c3(s) = \u03c3peak s \u0393\u00b2 / ((s \u2212 m\u00b2)\u00b2 + s\u00b2\u0393\u00b2/m\u00b2) (', cite(k.shape, 'LEP report, eq. 1.40'),
      '), smeared by the photons the beams radiate before they collide (', cite(k.radiator, 'Erler, appendix B'), '). More species make the Z decay faster: a wider, lower peak.']),
  ]);
  const omitted = h('section', { class: 'zp-left', 'aria-labelledby': 'zp-left-head' }, [
    h('h3', { id: 'zp-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Photon exchange and its interference with the Z (both are in the experiments\u2019 fits).',
      'Radiation from the final state, and radiation beyond one loop: the experiments used third-order calculations.',
      'The experiments\u2019 acceptance beyond one cut on the energy left after radiation.',
      'The predicted curves take the hadron and lepton widths fitted to this same peak in 2006. So \u201cthree species fit\u201d is a consistency check, not an independent prediction, and those widths\u2019 errors are not in the distances quoted above.',
      'The width of the dotted curve stays the published one when you move the peak value.',
      'The count assumes the three charged leptons behave alike, Standard Model couplings for every neutrino, and that everything unseen is a neutrino lighter than half the Z mass.',
      'The plus-or-minus keeps the published errors and correlations when you move an input.',
    ].map((w) => h('li', {}, w))),
  ]);

  const root = h('div', { class: 'zp-page' }, [
    h('p', { class: 'zp-intro' }, 'The Z boson can decay to neutrinos that no detector sees. Each kind makes it decay faster, so its peak is lower and wider. LEP measured the peak and counted the kinds. Change the measured numbers and watch the count.'),
    headline,
    h('div', { class: 'zp-grid-cols' }, [
      h('div', { class: 'zp-side' }, [controls]),
      h('div', { class: 'zp-main' }, [chart, thought, pointsNote, readings]),
    ]),
    actions,
    table('zp-parts', 'Where the plus-or-minus of the count comes from (the parts are correlated, so they do not simply add)', PART_HEADS, partsBody),
    table('zp-species', 'The curves as numbers', SPECIES_HEADS, speciesBody),
    whenInputs,
    h('details', { class: 'zp-points' }, [h('summary', {}, 'The measured points beside the curves'),
      table('zp-point-table', 'OPAL\u2019s points and the two curves at the same energies, in nb', POINT_HEADS, pointsBody)]),
    method, omitted,
    h('p', { class: 'zp-links' }, ['The four detectors that measured this peak: ', ...['aleph', 'delphi', 'l3', 'opal'].flatMap((id, i) => [i ? ', ' : '',
      h('a', { href: `/atlas/view/model/${id}` }, `${id.toUpperCase()} in 3D`)]), '.']),
  ]);
  host.body.append(root);

  const quoted = (name, node) => h('li', {}, [`${name}: ${node.display ?? ''} `, h('q', {}, node.quote), ` (${node.locator}) `, link(node.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'Every input, as published:'),
    ...data.cases.map((c) => h('div', {}, [h('h4', {}, c.label), h('ul', {}, [
      quoted('Z mass', c.mass), quoted('Z width', c.width), quoted('Peak cross-section', c.peak),
      quoted('Hadronic over leptonic', c.ratio), quoted('Neutrino over lepton width', c.nu_ratio), quoted('Published count', c.published),
      quoted('Correlations', c.correlations),
    ])])),
    h('h4', {}, 'Constants and widths'),
    h('ul', {}, Object.entries(data.facts).map(([key, node]) => quoted(key.replaceAll('_', ' '), node))),
  );

  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: [chart, ruler],
    layout: narrow.matches ? 'column' : 'row',
    notes: [BADGE, `Neutrino species counted: ${f4(out.n)} \u00b1 ${f4(out.error)}. Points: OPAL; inputs: ${caseOf(data, now.case).label}.`],
  }));

  const onWidth = () => draw();
  narrow.addEventListener('change', onWidth);
  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.zPeak ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.zPeak ?? null;
      now = clampInputs(data, view || {});
      draw();
    },
    destroy() {
      destroyed = true;
      narrow.removeEventListener('change', onWidth);
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
