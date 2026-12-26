// half-life-to-mass.js — /atlas/view/half-life-to-mass: turn a half-life limit on neutrinoless
// double-beta decay into an upper limit on the effective Majorana mass, and see it against what
// oscillations allow. The physics is half-life-to-mass-model.js's; every constant and published
// number is in models/half-life-to-mass.json (A52). SVG and HTML only.

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CSV_HEADER, METHODS, RANGES, addressValues, band, calculations, chosenElement, compareByCalculation, compareLimits,
  compute, csvRows, effectiveMass, formatInputs, isotopeOf, nmeSpan, parseInputs, publishedCase, publishedSpan,
  referenceText, sourceIds,
} from './half-life-to-mass-model.js';

const CSS_HREF = '/atlas/half-life-to-mass.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const TITLE = 'From a half-life limit to a neutrino mass';
// The two drawings share the mass axis: 0.5 to 1000 meV, logarithmic, the same height on each.
const MASS = [0.5, 1000];
const H = 420; const TOP = 30; const BOTTOM = 362; const LEFT = 52;
const ORDERINGS = { IO: 'Inverted ordering', NO: 'Normal ordering' };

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

function styles() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); resolve(); };
    document.head.append(link);
  });
}

// ---------------------------------------------------------------- words for numbers
const three = (x) => (x >= 1000 ? Math.round(Number(x.toPrecision(3))).toLocaleString('en-US') : String(Number(x.toPrecision(3))));
const meV = (x) => `${three(x)} meV`;
const SUPER = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079';
const years = (t) => {
  const [mantissa, exponent] = t.toExponential(2).split('e+');
  return `${Number(mantissa)} \u00d7 10${[...exponent].map((d) => SUPER[Number(d)]).join('')} yr`;
};
const span = (low, high) => (three(low) === three(high) ? meV(low) : `${three(low)}\u2013${meV(high)}`);

// The two logarithmic sliders: hundredths of a power of ten. Three digits, so that every step keeps
// a value of its own (two would round some steps back to the one before, and an arrow key would stick).
const toStep = (x) => Math.round(100 * Math.log10(x));
const fromStep = (n) => Number((10 ** (n / 100)).toPrecision(3));

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail(`There is no such page. \u201c${TITLE}\u201d is at /atlas/view/half-life-to-mass.`);
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getHalfLife(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  let view = ctx.halfLifeMass ?? null;
  let address = JSON.stringify(view);
  let inputs = parseInputs(data, view || {});
  let out;
  let typedMass = false;
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  // The allowed regions do not depend on any input: worked out once.
  const xs = Array.from({ length: 121 }, (_, i) => RANGES.lightest[0] * (RANGES.lightest[1] / RANGES.lightest[0]) ** (i / 120));
  const regions = Object.fromEntries(Object.keys(ORDERINGS).map((o) => [o, {
    best: xs.map((x) => band(data, o, x, 'best')), wide: xs.map((x) => band(data, o, x, '3sigma')),
  }]));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || id);
  };
  const cited = (node, words) => link(node.sources[0], words);

  host.setTitle(TITLE);
  host.setSubtitle(h('span', { class: 'hm-badge', id: 'hm-badge' },
    'A one-line formula with published inputs. Assumes light Majorana neutrinos; changing gA by hand is a rough stand-in, not a nuclear calculation.'));

  // ------------------------------------------------------------------ controls
  const range = (id, min, max) => h('input', { type: 'range', id, min, max, step: 1 });
  const number = (id, min, max, label) => h('input', { type: 'number', id, min, max, step: 'any', inputmode: 'decimal', 'aria-label': label });
  const field = (label, input, output) => h('label', { class: 'hm-control' }, [h('span', { class: 'hm-label' }, label), input, output]);
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn hm-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };

  const isotope = h('select', { id: 'hm-isotope' }, data.isotopes.map((i) => h('option', { value: i.id }, `${i.label}${i.limit ? ` (${i.limit.label.split(',')[0]})` : ''}`)));
  const lifeRange = range('hm-life', toStep(RANGES.halfLife[0]), toStep(RANGES.halfLife[1]));
  const lifeBox = number('hm-life-box', RANGES.halfLife[0], RANGES.halfLife[1], 'Half-life limit in years, typed, for example 3.8e26');
  const nmeSelect = h('select', { id: 'hm-nme' });
  const nmeBox = number('hm-nme-box', RANGES.nme[0], RANGES.nme[1], 'Nuclear matrix element, typed');
  const gaRange = h('input', { type: 'range', id: 'hm-ga', min: RANGES.gA[0], max: RANGES.gA[1], step: 0.01 });
  const lightRange = range('hm-light', toStep(RANGES.lightest[0]), toStep(RANGES.lightest[1]));
  const lifeOut = h('output', { class: 'hm-num', for: 'hm-life' });
  const gaOut = h('output', { class: 'hm-num', for: 'hm-ga' });
  const lightOut = h('output', { class: 'hm-num', for: 'hm-light' });

  isotope.addEventListener('change', () => {
    // A new isotope brings its own published limit; the calculation is kept where it covers it.
    change({ hm1: isotope.value }, true);
  });
  lifeRange.addEventListener('input', () => {
    // The step a published limit falls in is that limit itself, not a neighbour of it.
    const step = Number(lifeRange.value);
    const known = isotopeOf(data, inputs.isotope).limit?.value;
    change({ hm1: `${inputs.isotope}_${known && toStep(known) === step ? known : fromStep(step)}` });
  });
  lifeBox.addEventListener('change', () => change({ hm1: lifeBox.value === '' ? inputs.isotope : `${inputs.isotope}_${Number(lifeBox.value)}` }, true));
  nmeSelect.addEventListener('change', () => {
    typedMass = nmeSelect.value === 'typed';
    change({ hm2: typedMass ? String(chosenElement(data, inputs).value) : nmeSelect.value }, true);
  });
  nmeBox.addEventListener('change', () => change(nmeBox.value === '' ? {} : { hm2: nmeBox.value }, true));
  gaRange.addEventListener('input', () => change({ hm3: gaRange.value }));
  lightRange.addEventListener('input', () => change({ hm4: String(fromStep(Number(lightRange.value))) }));

  const reset = button('hm-reset', 'Published case', () => {
    typedMass = false;
    inputs = parseInputs(data);
    change({}, true);
  });
  const controls = h('div', { class: 'hm-controls' }, [
    h('fieldset', {}, [h('legend', {}, 'The measurement'),
      h('div', { class: 'hm-row' }, [h('label', { class: 'hm-inline' }, [h('span', {}, 'Isotope'), isotope]),
        field('Half-life limit: longer than', lifeRange, lifeOut), lifeBox])]),
    h('fieldset', {}, [h('legend', {}, 'The nucleus'),
      h('div', { class: 'hm-row' }, [h('label', { class: 'hm-inline hm-grow' }, [h('span', {}, 'Matrix element M'), nmeSelect]), nmeBox,
        field('Axial coupling gA', gaRange, gaOut)])]),
    h('fieldset', {}, [h('legend', {}, 'The neutrino'),
      h('div', { class: 'hm-row' }, [field('Lightest neutrino mass', lightRange, lightOut), reset])]),
  ]);

  function fillElements() {
    const rows = calculations(data, inputs.isotope);
    nmeSelect.replaceChildren(...Object.entries(METHODS).map(([method, words]) => {
      const mine = rows.filter((c) => c.method === method);
      return mine.length ? h('optgroup', { label: words }, mine.map((c) => h('option', { value: c.key }, `${c.value} \u2014 ${c.label}`))) : null;
    }), h('option', { value: 'typed' }, 'a number I type'));
  }

  // ------------------------------------------------------------------ what comes out
  const verdict = h('p', { class: 'hm-verdict', id: 'hm-verdict' });
  const answer = h('p', { class: 'hm-answer', id: 'hm-answer' });
  const reach = h('p', { id: 'hm-reach' });
  const gaNote = h('p', { class: 'hm-warn', id: 'hm-ga-note' }, 'You changed gA by hand: the rate is multiplied by gA\u2074 with M held fixed. That is a rough stand-in for \u201cquenching\u201d, not a nuclear calculation: every M here was computed with the bare gA.');
  const weakNote = h('p', { class: 'hm-warn', id: 'hm-weak' });

  // ------------------------------------------------------------------ the two drawings
  const yOf = (m) => BOTTOM - ((BOTTOM - TOP) * Math.log10(m / MASS[0])) / Math.log10(MASS[1] / MASS[0]);
  const inside = (m) => Math.min(MASS[1], Math.max(MASS[0], m));
  const y = (m) => Number(yOf(inside(m)).toFixed(2));

  function figure(id, width, caption) {
    const title = s('title', { id: `hm-t-${id}` });
    const desc = s('desc', { id: `hm-d-${id}` });
    const svg = s('svg', { class: 'hm-svg', viewBox: `0 0 ${width} ${H}`, role: 'img', 'aria-labelledby': `hm-t-${id} hm-d-${id}`, 'data-export-figure': '', id: `hm-${id}` });
    return { svg, title, desc, width, figure: h('figure', { class: `hm-figure hm-figure-${id}` }, [svg, h('figcaption', {}, caption)]) };
  }
  const bandFigure = figure('plane', 440, 'Solid teal: inverted ordering. Dashed periwinkle: normal ordering. Darker: best-fit oscillation values; paler: their 3\u03c3 ranges. The unknown Majorana phases fill each region; where it reaches the bottom they can cancel, down to zero. Amber: your limit (line) and its spread over the published calculations (strip).');
  const limitFigure = figure('limits', 400, 'Published half-life limits, and yours, as limits on the same mass. Each bar runs over the published calculations for that isotope; the dot is your chosen calculation, where it covers the isotope. Lower is stronger. The limits are not all quoted the same way (90% confidence or credible interval). Anything beyond the axis is drawn at its edge.');

  const axis = (fig) => [
    ...[1, 10, 100, 1000].flatMap((m) => [s('line', { class: 'hm-grid', x1: LEFT, x2: fig.width - 6, y1: y(m), y2: y(m) }),
      s('text', { class: 'hm-tick', x: LEFT - 6, y: y(m) + 5, 'text-anchor': 'end' }, String(m))]),
    s('text', { class: 'hm-axis', x: 8, y: 16 }, 'effective mass m\u03b2\u03b2 (meV)'),
  ];

  function drawPlane() {
    const right = bandFigure.width - 6;
    const x = (m) => Number((LEFT + ((right - LEFT) * Math.log10(m / RANGES.lightest[0])) / Math.log10(RANGES.lightest[1] / RANGES.lightest[0])).toFixed(2));
    const area = (rows) => `M ${rows.map((r, i) => `${x(xs[i])} ${y(r.max)}`).join(' L ')} L ${rows.map((r, i) => `${x(xs[i])} ${y(r.min)}`).reverse().join(' L ')} Z`;
    const limitY = y(out.mass);
    const off = out.mass > MASS[1] ? ' (above the drawing)' : out.mass < MASS[0] ? ' (below the drawing)' : '';
    const at = x(inputs.lightest);
    bandFigure.title.textContent = 'Effective Majorana mass against the lightest neutrino mass';
    bandFigure.desc.textContent = `Your limit is ${meV(out.mass)}. At a lightest mass of ${meV(inputs.lightest)} the inverted ordering allows ${span(out.orderings.IO.best.min, out.orderings.IO.best.max)} and the normal ordering ${span(out.orderings.NO.best.min, out.orderings.NO.best.max)} at best fit.`;
    bandFigure.svg.replaceChildren(bandFigure.title, bandFigure.desc, ...axis(bandFigure),
      ...[0.1, 1, 10, 100, 1000].flatMap((m) => [s('line', { class: 'hm-grid', x1: x(m), x2: x(m), y1: TOP, y2: BOTTOM }),
        s('text', { class: 'hm-tick', x: x(m), y: BOTTOM + 18, 'text-anchor': m === 1000 ? 'end' : 'middle' }, String(m))]),
      s('text', { class: 'hm-axis', x: (LEFT + right) / 2, y: H - 12, 'text-anchor': 'middle' }, 'lightest neutrino mass (meV)'),
      s('rect', { class: 'hm-strip', x: LEFT, y: y(out.span.high), width: right - LEFT, height: Math.max(0, y(out.span.low) - y(out.span.high)) }),
      ...Object.keys(ORDERINGS).flatMap((o) => [
        s('path', { class: `hm-region hm-${o} hm-wide`, d: area(regions[o].wide), 'data-region': o }),
        s('path', { class: `hm-region hm-${o} hm-best`, d: area(regions[o].best) })]),
      s('text', { class: 'hm-name hm-IO-text', x: x(0.13), y: y(regions.IO.wide[0].max) - 8 }, 'inverted'),
      s('text', { class: 'hm-name hm-NO-text', x: x(0.13), y: y(regions.NO.wide[0].max) - 8 }, 'normal'),
      s('line', { class: 'hm-limit', x1: LEFT, x2: right, y1: limitY, y2: limitY }),
      s('text', { class: 'hm-name hm-limit-text', x: right - 6, 'text-anchor': 'end', y: Math.max(TOP + 14, limitY - 7) }, `your limit ${meV(out.mass)}${off}`),
      s('line', { class: 'hm-mark', x1: at, x2: at, y1: TOP, y2: BOTTOM }),
      ...Object.keys(ORDERINGS).flatMap((o) => {
        const b = out.orderings[o].best;
        return [b.min, b.max].map((m) => s('circle', { class: `hm-dot hm-${o}`, cx: at, cy: y(m), r: 4 }));
      }),
    );
  }

  function drawLimits() {
    const list = compareLimits(data, inputs.gA);
    const chosen = out.nme.row;
    const columns = [...data.isotopes.filter((i) => i.limit).map((i) => ({ isotope: i.id, name: i.limit.label.split(',')[0].split(' (')[0], ...list.find((l) => l.isotope === i.id) })),
      { isotope: inputs.isotope, name: 'yours', low: out.span.low, high: out.span.high, yours: true }];
    const right = limitFigure.width - 6;
    const step = (right - LEFT) / columns.length;
    const dotFor = (c) => {
      if (c.yours) return out.mass;
      // The same calculation's value for that nucleus. A typed number says nothing about other nuclei.
      const match = chosen && calculations(data, c.isotope).find((r) => r.key === chosen.key);
      return match ? effectiveMass(data, c.isotope, c.halfLife, match.value, inputs.gA) : null;
    };
    const floor = out.floor;
    limitFigure.title.textContent = 'Published limits on the effective mass, side by side';
    limitFigure.desc.textContent = columns.map((c) => `${c.name}, ${isotopeOf(data, c.isotope).label}: ${span(c.low, c.high)}`).join('. ');
    limitFigure.svg.replaceChildren(limitFigure.title, limitFigure.desc, ...axis(limitFigure),
      s('line', { class: 'hm-floor', x1: LEFT, x2: right, y1: y(floor), y2: y(floor) }),
      s('text', { class: 'hm-name hm-IO-text', x: LEFT + 4, y: y(floor) + 18 }, `inverted-ordering floor ${meV(floor)}`),
      ...columns.flatMap((c, i) => {
        const mid = LEFT + step * (i + 0.5);
        const dot = dotFor(c);
        return [
          s('rect', { class: `hm-bar${c.yours ? ' hm-yours' : ''}`, x: mid - 11, y: y(c.high), width: 22, height: Math.max(2, y(c.low) - y(c.high)), 'data-limit': c.yours ? 'yours' : c.isotope }),
          dot === null ? null : s('circle', { class: 'hm-bardot', cx: mid, cy: y(dot), r: 5, 'data-dot': c.yours ? 'yours' : c.isotope, 'data-mass': three(dot) }),
          s('text', { class: 'hm-tick', x: mid, y: BOTTOM + 18, 'text-anchor': 'middle' }, isotopeOf(data, c.isotope).label),
          s('text', { class: 'hm-small', x: mid, y: BOTTOM + 34 + (i % 2) * 15, 'text-anchor': 'middle' }, c.name),
        ];
      }),
    );
  }

  // ------------------------------------------------------------------ the tables (the drawings as text)
  const scroll = (id, caption, heads, body) => {
    const capId = `${id}-cap`;
    return h('div', { class: 'hm-scroll', tabindex: '0', role: 'region', 'aria-labelledby': capId }, h('table', { class: 'hm-table', id }, [
      h('caption', { id: capId }, caption), h('thead', {}, h('tr', {}, heads.map((words) => h('th', { scope: 'col' }, words)))), body,
    ]));
  };
  const calcBody = h('tbody', {});
  const calcTable = scroll('hm-table', 'Your half-life under every published calculation', ['Calculation', 'Method', 'M', 'Effective mass below'], calcBody);
  const orderBody = h('tbody', {});
  const ORDER_HEADS = ['Ordering', 'Allowed at best fit', 'Allowed at 3\u03c3', 'Sum of the three masses', 'Beta-decay mass', 'Largest lightest mass your limit allows (best fit; 3\u03c3)'];
  const orderTable = scroll('hm-orderings', 'At your lightest mass', ORDER_HEADS, orderBody);
  const limited = data.isotopes.filter((i) => i.limit);
  const BY_HEADS = ['Calculation', ...limited.map((i) => `${i.limit.label.split(',')[0].split(' (')[0]}, ${i.label}`), 'Strongest'];
  const byBody = h('tbody', {});
  const byTable = scroll('hm-by-calculation', 'Which published limit is strongest? One calculation at a time (meV)',
    BY_HEADS, byBody);
  const probes = data.other_probes;
  const probeNote = h('p', { class: 'hm-small-print' }, [
    'For comparison, from other methods: beta-decay mass ', cited(probes.beta_decay, `${probes.beta_decay.display} (${probes.beta_decay.label}, ${probes.beta_decay.level})`),
    '; sum of masses ', cited(probes.cosmology_planck, `${probes.cosmology_planck.display} (${probes.cosmology_planck.label}, ${probes.cosmology_planck.level})`),
    ' and ', cited(probes.cosmology_desi, `${probes.cosmology_desi.display} (${probes.cosmology_desi.label}, ${probes.cosmology_desi.level})`),
    ' (both read through the standard model of cosmology). The 3\u03c3 region varies each oscillation value over its own range and ignores how they are correlated, so it is a little wide.']);

  const row = (heads, cells, attrs = {}) => h('tr', attrs, [h('th', { scope: 'row' }, cells[0]),
    ...cells.slice(1).map((v, c) => h('td', { 'data-label': heads[c + 1] }, v))]);

  function fillTables() {
    const chosen = out.nme.row?.key;
    const rows = out.table.map((c) => row(['Calculation', 'Method', 'M', 'Effective mass below'],
      [c.key === chosen ? `${c.label} (chosen)` : c.label, METHODS[c.method], String(c.value), meV(c.mass)],
      { 'data-row': c.key, class: c.key === chosen ? 'hm-chosen' : null }));
    calcBody.replaceChildren(...rows);
    orderBody.replaceChildren(...Object.entries(ORDERINGS).map(([o, words]) => {
      const b = out.orderings[o];
      const allowed = (v, m) => (v === null ? 'none: excluded' : v >= 10 * m && v >= 1000 ? 'no useful limit' : meV(v));
      return row(ORDER_HEADS, [words, span(b.best.min, b.best.max), span(b.wide.min, b.wide.max), meV(b.sum), meV(b.beta),
        `${allowed(out.lightestAllowed[o].best, out.mass)}; ${allowed(out.lightestAllowed[o].wide, out.mass)}`], { 'data-row': o });
    }));
    byBody.replaceChildren(...compareByCalculation(data, inputs.gA).map((c) => {
      const have = limited.filter((i) => c.masses[i.id]);
      const best = have.reduce((a, i) => (c.masses[i.id].high < c.masses[a.id].high ? i : a));
      return row(BY_HEADS, [c.label, ...limited.map((i) => {
        const m = c.masses[i.id];
        if (!m) return 'not calculated';
        const words = three(m.low) === three(m.high) ? three(m.low) : `${three(m.low)}\u2013${three(m.high)}`;
        return i === best && have.length > 1 ? h('strong', {}, words) : words;
      }), have.length > 1 ? best.label : 'only one'], { 'data-row': c.id });
    }));
  }

  // ------------------------------------------------------------------ reading it
  function verdictWords() {
    const key = publishedCase(data, inputs);
    verdict.dataset.published = key || 'no';
    if (!key) {
      verdict.replaceChildren('You have left the published results. The \u201cPublished case\u201d button brings back KamLAND-Zen\u2019s.');
      return;
    }
    const c = data.comparisons[key];
    const got = publishedSpan(data, key);
    const who = { kamland_zen: 'KamLAND-Zen, xenon-136', gerda: 'GERDA, germanium-76', legend_200_plan: 'LEGEND-200\u2019s planned reach (not a result), germanium-76' }[key];
    const how = key === 'kamland_zen' ? `with the ${calculations(data, c.isotope).length} values of ${isotopeOf(data, c.isotope).matrix_elements.length} published calculations`
      : `with matrix elements from ${c.matrix_low} to ${c.matrix_high}${key === 'gerda' ? ' (LEGEND\u2019s range: GERDA names its own only by reference)' : ''}`;
    verdict.replaceChildren(`Published case: ${who}, half-life longer than ${years(c.half_life)}. This page finds `,
      h('strong', {}, span(got.low, got.high)), ` ${how}; the paper prints `, h('strong', {}, `${c.low}\u2013${c.high} meV`),
      ' (', link(c.sources[0], c.locator), ').');
  }

  function draw() {
    out = compute(data, inputs);
    const node = isotopeOf(data, inputs.isotope);
    const published = node.limit && node.limit.value === inputs.halfLife;
    verdictWords();
    answer.replaceChildren('With your matrix element (M = ', String(out.nme.value), '), the effective mass is below ',
      h('strong', { id: 'hm-mass' }, meV(out.mass)), `. Over the ${out.table.length} published values used here for `, node.label, ': below ',
      h('span', { id: 'hm-span' }, span(out.span.low, out.span.high)), '.');
    reach.replaceChildren(out.mass <= out.floor
      ? `This reaches below ${meV(out.floor)}, the floor of the inverted ordering: with this M, that whole ordering would be ruled out (at best-fit values).`
      : `To reach the floor of the inverted ordering (${meV(out.floor)}) with this M needs a half-life limit of ${years(out.halfLifeForFloor)}, ${three(out.halfLifeForFloor / inputs.halfLife)} times longer.`);
    gaNote.hidden = inputs.gA === data.axial_coupling.value;
    const katrin = probes.beta_decay.value * 1000;
    weakNote.hidden = out.mass <= katrin;
    weakNote.textContent = `This is weaker than the direct limit on the beta-decay mass (${probes.beta_decay.display}), which the effective mass cannot exceed: at this half-life the decay search says nothing new.`;
    drawPlane();
    drawLimits();
    fillTables();

    isotope.value = inputs.isotope;
    if (nmeSelect.dataset.isotope !== inputs.isotope) { fillElements(); nmeSelect.dataset.isotope = inputs.isotope; }
    const typed = typeof inputs.nme === 'number';
    nmeSelect.value = typed || typedMass ? 'typed' : inputs.nme;
    nmeBox.hidden = !typed;
    // The boxes always show the value in use: one typed beyond its range is brought to the end.
    nmeBox.value = String(out.nme.value);
    lifeRange.value = String(toStep(inputs.halfLife));
    lifeRange.setAttribute('aria-valuetext', years(inputs.halfLife));
    lifeBox.value = String(inputs.halfLife);
    lifeOut.textContent = `${years(inputs.halfLife)}${published ? ` (${node.limit.label.split(',')[0]}, ${node.limit.level})` : ''}`;
    gaRange.value = String(inputs.gA);
    gaOut.textContent = String(inputs.gA);
    lightRange.value = String(toStep(inputs.lightest));
    lightRange.setAttribute('aria-valuetext', meV(inputs.lightest));
    lightOut.textContent = meV(inputs.lightest);
    host.exportChanged();
  }

  /** `patch` holds address keys; a new `hm1` without a half-life takes the isotope's published one. */
  function change(patch, atOnce = false) {
    const next = { ...formatInputs(inputs), ...patch };
    inputs = parseInputs(data, next);
    if (typeof inputs.nme !== 'number') typedMass = false;
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => {
      host.announce(`${isotopeOf(data, inputs.isotope).label}, half-life above ${years(inputs.halfLife)}: effective mass below ${meV(out.mass)}.`);
    }, atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      const said = addressValues(data, inputs);
      const halfLifeMass = Object.keys(said).length ? said : null;
      address = JSON.stringify(halfLifeMass);
      view = halfLifeMass;
      state.patchQuietly({ halfLifeMass });
    }, 250);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const citationList = () => [
    `HEP Atlas, \u201c${TITLE}\u201d, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...sourceIds(data).map((id, i) => `[${i + 1}] ${referenceText(sources.byId?.[id]) || id}`),
  ].join('\n');
  const bibtex = () => `${sourceIds(data).map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    // Neither a DOI nor an arXiv number on file: cited by its address.
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n${src.date ? `  year = {${String(src.date).slice(0, 4)}},\n` : ''}  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: [`HEP Atlas: ${TITLE}`, `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page\u2019s arithmetic (light Majorana neutrino exchange only). Published rows carry the paper\u2019s own words.'],
    header: [...CSV_HEADER],
    rows: csvRows(data, inputs, sources),
  });
  const actions = h('div', { class: 'hm-row hm-actions' }, [
    button('hm-csv', 'Download the numbers (CSV)', () => downloadFile('half-life-to-mass.csv', csv(), 'text/csv')),
    button('hm-cite', 'Download the sources (text)', () => downloadFile('half-life-to-mass-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('hm-bib', 'Download BibTeX', () => downloadFile('half-life-to-mass.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the method, and what is left out
  const method = h('section', { class: 'hm-method', 'aria-labelledby': 'hm-method-head' }, [
    h('h3', { id: 'hm-method-head' }, 'The method'),
    h('p', {}, ['1/T = G gA\u2074 |M|\u00b2 (m\u03b2\u03b2/m\u2091)\u00b2: the decay rate is the room the decay has (the phase-space factor G) times how readily the nucleus makes it (gA and the matrix element M) times the square of the effective mass. So a half-life longer than T means m\u03b2\u03b2 < m\u2091 / (gA\u00b2 M \u221a(G T)). G is used without gA, as ',
      cited(data.convention, 'Kotila and Iachello'), ' tabulate it.']),
    h('p', {}, ['m\u03b2\u03b2 = |\u03a3 U\u2091\u1d62\u00b2 m\u1d62| adds the three neutrino masses with their mixing to the electron and unknown Majorana phases; oscillation values from ',
      link(data.oscillation.NO.s12.sources[0], 'NuFIT 6.0'), '.']),
  ]);
  const omitted = h('section', { class: 'hm-left', 'aria-labelledby': 'hm-left-head' }, [
    h('h3', { id: 'hm-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Any way of making the decay other than the exchange of a light Majorana neutrino. If neutrinos are not their own antiparticles, the decay does not happen at all.',
      'The short-range (contact) term of the matrix element: none of the published values here includes it.',
      'The uncertainty of each matrix element beyond the spread between calculations, and the uncertainty of the phase-space factor.',
      'The statistics behind each half-life limit (90% confidence level or credible interval, which differ between experiments), so two limits compare only roughly.',
      'How the oscillation values are correlated with each other.',
    ].map((words) => h('li', {}, words))),
    h('p', {}, 'How close the published case is: with the quoted 3.8 \u00d7 10\u00b2\u2076 yr each value comes out 0.5 to 0.7% below the paper\u2019s Table II (28.3 where it prints 28.4 meV). A rounded half-life or gA would explain that; the paper does not say. Its lightest-mass range, 84\u2013353 meV, used an older oscillation fit.'),
  ]);

  const root = h('div', { class: 'hm-page' }, [
    h('p', { class: 'hm-intro' }, 'Neutrinoless double-beta decay has not been seen. Each search says the half-life is longer than some number. What does that say about the mass of the neutrino?'),
    verdict, controls, answer, reach, gaNote, weakNote,
    h('div', { class: 'hm-figures' }, [bandFigure.figure, limitFigure.figure]),
    actions, orderTable, probeNote, byTable, calcTable, method, omitted,
    h('p', {}, ['See also the ', h('a', { href: '/atlas/view/plot/double-beta-decay' }, 'plot of double-beta half-life limits'), '.']),
  ]);
  host.body.append(root);

  const sourced = (words, node) => h('li', {}, [`${words}: `, h('q', {}, node.quote), ` (${node.locator}) `, link(node.sources[0], 'source')]);
  host.method.append(
    h('p', {}, 'Every published value, in its paper\u2019s own words:'),
    h('ul', {}, [sourced('Electron mass', data.electron_mass), sourced('gA', data.axial_coupling), sourced('Phase-space convention', data.convention),
      ...data.isotopes.flatMap((i) => [sourced(`${i.label} phase-space factor`, i.phase_space), i.limit ? sourced(`${i.label} half-life limit, ${i.limit.label}`, i.limit) : null]),
      ...Object.entries(data.oscillation).flatMap(([o, parts]) => Object.entries(parts).map(([key, p]) => sourced(`${o} ${key}`, p)))]),
    h('p', {}, 'The matrix elements, isotope by isotope, are in the downloaded CSV with their quotes.'),
  );

  // Links inside the Atlas stay in the page.
  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/view/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: [bandFigure.svg, limitFigure.svg],
    layout: 'row',
    notes: [
      `${isotopeOf(data, inputs.isotope).label}, half-life above ${years(inputs.halfLife)}, M = ${out.nme.value}, gA = ${inputs.gA}: effective mass below ${meV(out.mass)}.`,
      'Teal: inverted ordering; periwinkle: normal ordering; amber: your limit. NuFIT 6.0; light Majorana neutrino exchange only.',
    ],
  }));

  draw();

  return {
    update(next) {
      const said = JSON.stringify(next.halfLifeMass ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.halfLifeMass ?? null;
      typedMass = false;
      inputs = parseInputs(data, view || {});
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
    },
  };
}
