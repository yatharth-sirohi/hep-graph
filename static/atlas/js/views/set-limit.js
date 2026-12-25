// set-limit.js — /atlas/view/set-limit: set the proton-lifetime limit yourself. Four quantities
// (exposure, efficiency, background rate, events seen) make a 90% lower limit on the lifetime of
// the proton with one counting bin; it stands beside the limits Super-Kamiokande published, and
// starts at the inputs of one of those searches. The arithmetic is set-limit-model.js's; every
// published number is in models/set-limit.json with its quote. SVG and HTML only, nothing moves.

import * as state from '../state.js';
import { accessDate, buildCsv, downloadFile } from '../research/files.js';
import { bibtexEscape, bibtexVerbatim, citationFor } from '../research/bibtex.js';
import {
  INPUT_KEYS, RANGES, caseInputs, compute, differenceReason, differenceText, expectedBackground, expectedLifetime,
  held, posterior, protonsPerKiloton, published, scientific,
} from './set-limit-model.js';

const CSS_HREF = '/atlas/set-limit.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
export const CSV_HEADER = ['what', 'name', 'value', 'unit', 'source id', 'paper', 'where in the source', 'quote'];

const QUANTITIES = {
  exposure: { label: 'Exposure: mass of water × time watched', unit: 'kiloton-years', log: true, step: 'any' },
  efficiency: { label: 'Efficiency: share of decays that would be recognised', unit: '%', step: 'any' },
  rate: { label: 'Background expected, per unit of exposure', unit: 'events per megaton-year', step: 'any' },
  observed: { label: 'Candidate events seen', unit: 'events', step: '1' },
};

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
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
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

/** A number as it is read: up to `digits` figures, no trailing zeros. */
const plain = (value, digits = 4) => Number(value.toPrecision(digits)).toLocaleString('en-US', { maximumFractionDigits: 4 });
const events = (n) => `${n} event${n === 1 ? '' : 's'}`;
const paperOf = (paper) => [paper.arxiv ? `arXiv:${paper.arxiv}` : null, paper.journal].filter(Boolean).join(', ');

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg) {
    host.fail('This page takes no name after \u201cset-limit\u201d.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getSetLimit(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const ppk = protonsPerKiloton(data.constants);
  const caseById = new Map(data.cases.map((row) => [row.id, row]));
  const channelOf = (row) => data.channels.find((c) => c.id === row.channel);
  const nameOf = (row) => `${row.label}, ${channelOf(row).label}`;
  const narrow = window.matchMedia('(max-width: 600px)');

  const bestEfficiency = Math.max(...data.cases.map((c) => caseInputs(c).efficiency));

  let row;          // the published search the inputs started from
  let inputs;       // the four quantities now
  function read(view) {
    row = caseById.get(view?.case) || caseById.get(data.start);
    inputs = caseInputs(row);
    for (const key of INPUT_KEYS) {
      const value = view?.[key] == null ? null : held(key, view[key]);
      if (value !== null) inputs[key] = value;
    }
  }
  read(ctx.setLimit);
  let address = JSON.stringify(ctx.setLimit ?? null);
  let urlTimer = 0;
  let sayTimer = 0;
  let destroyed = false;

  const changedKeys = () => {
    const start = caseInputs(row);
    return INPUT_KEYS.filter((key) => inputs[key] !== start[key]);
  };
  /** The published background count itself when nothing that makes it has moved. */
  function result() {
    const keys = changedKeys();
    if (!keys.includes('exposure') && !keys.includes('rate')) {
      const out = compute({ ...inputs, rate: (row.background.value / inputs.exposure) * 1000 }, ppk);
      return { ...out, background: row.background.value };
    }
    return compute(inputs, ppk);
  }

  host.setTitle('Set the proton-lifetime limit yourself');
  const badge = h('span', { class: 'sl-badge', id: 'sl-badge' });
  host.setSubtitle(badge);

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : null;
  };

  // ------------------------------------------------------------------ controls
  const select = h('select', { id: 'sl-case' }, data.channels.map((channel) => h('optgroup', { label: channel.label },
    data.cases.filter((c) => c.channel === channel.id).map((c) => h('option', { value: c.id }, `${c.label}, ${channel.label}`)))));
  select.addEventListener('change', () => {
    row = caseById.get(select.value);
    inputs = caseInputs(row);
    draw();
    say();
  });
  const back = h('button', { type: 'button', class: 'text-btn sl-btn', id: 'sl-reset' }, 'Back to the published inputs');
  back.addEventListener('click', () => { inputs = caseInputs(row); draw(); say(); });
  const ten = h('button', { type: 'button', class: 'text-btn sl-btn', id: 'sl-ten' }, 'Ten times the exposure');
  ten.addEventListener('click', () => { inputs.exposure = held('exposure', inputs.exposure * 10); draw(); say(); });

  const fields = {};
  const controls = INPUT_KEYS.map((key) => {
    const spec = QUANTITIES[key];
    const [low, high] = RANGES[key];
    const range = h('input', spec.log
      ? { type: 'range', id: `sl-${key}-range`, min: '0', max: '1000', step: '1' }
      : { type: 'range', id: `sl-${key}-range`, min: String(low), max: String(key === 'observed' ? 30 : high), step: key === 'observed' ? '1' : '0.1' });
    const number = h('input', {
      type: 'number', id: `sl-${key}`, min: String(low), max: String(high), step: spec.step, inputmode: 'decimal',
    });
    const note = h('span', { class: 'sl-note', id: `sl-${key}-note` });
    const fromRange = (v) => (spec.log ? Number((low * (high / low) ** (v / 1000)).toPrecision(3)) : v);
    range.addEventListener('input', () => { inputs[key] = held(key, fromRange(Number(range.value))); draw(); say(); });
    number.addEventListener('change', () => {
      const value = number.value === '' ? null : held(key, Number(number.value));
      if (value !== null) inputs[key] = value;
      draw();
      number.value = String(inputs[key]);
      say();
    });
    range.setAttribute('aria-label', `${spec.label}, ${spec.unit}`);
    fields[key] = { range, number, note, toRange: (v) => (spec.log ? (1000 * Math.log(v / low)) / Math.log(high / low) : v) };
    return h('div', { class: 'sl-field' }, [
      h('label', { for: `sl-${key}` }, `${spec.label} (${spec.unit})`),
      h('div', { class: 'sl-pair' }, [range, number]),
      note,
    ]);
  });

  // ------------------------------------------------------------------ the answer
  const big = h('p', { class: 'sl-big', id: 'sl-result' });
  const meaning = h('p', { id: 'sl-meaning' });
  const verdict = h('p', { class: 'sl-verdict', id: 'sl-verdict' });
  const steps = h('p', { class: 'sl-steps', id: 'sl-steps' });
  const warning = h('p', { class: 'sl-warning', id: 'sl-warning' });
  const answer = h('section', { class: 'sl-answer', 'aria-label': 'The limit these inputs give' }, [big, meaning, verdict, warning, steps]);

  // ------------------------------------------------------------------ the figures
  const chart = s('svg', { class: 'sl-svg', id: 'sl-chart', role: 'img', 'aria-labelledby': 'sl-chart-title sl-chart-desc', 'data-export-figure': '' });
  const post = s('svg', { class: 'sl-svg', id: 'sl-post', role: 'img', 'aria-labelledby': 'sl-post-title sl-post-desc' });
  const postWords = h('p', { class: 'sl-note', id: 'sl-post-words' });

  const pointsOf = (channel) => data.cases.filter((c) => c.channel === channel);

  function drawChart(out) {
    const [W, H] = narrow.matches ? [360, 340] : [660, 400];
    const L = 46; const R = 12; const T = 30; const B = 44;
    const search = pointsOf(row.channel).map((c) => ({ c, ...published(c, ppk) }));
    const xLow = Math.log10(Math.min(10, inputs.exposure));
    const xHigh = Math.max(4, Math.ceil(Math.log10(inputs.exposure * 10) - 1e-9));
    const x = (v) => L + ((W - L - R) * (Math.log10(v) - xLow)) / (xHigh - xLow);
    const curve = (rate) => Array.from({ length: 61 }, (_, i) => {
      const e = 10 ** (xLow + ((xHigh - xLow) * i) / 60);
      return [e, expectedLifetime(e, inputs.efficiency, rate, ppk)];
    });
    const withRate = curve(inputs.rate);
    const free = curve(0);
    const all = [...search.map((p) => p.paper), out.lifetime, ...free.map((p) => p[1]), ...withRate.map((p) => p[1])];
    const yLow = Math.floor(Math.log10(Math.min(...all)) - 0.15);   // room for the ring above the axis
    const yHigh = Math.ceil(Math.log10(Math.max(...all)) + 0.05);
    const y = (v) => H - B - ((H - B - T) * (Math.log10(v) - yLow)) / (yHigh - yLow);
    const path = (list) => list.map(([e, v], i) => `${i ? 'L' : 'M'}${x(e).toFixed(1)},${y(v).toFixed(1)}`).join('');
    const marks = [];
    for (let d = Math.ceil(xLow); d <= xHigh; d += 1) {
      marks.push(s('line', { class: 'sl-grid', x1: x(10 ** d), x2: x(10 ** d), y1: T, y2: H - B }),
        s('text', { class: 'sl-tick', x: x(10 ** d), y: H - B + 17, 'text-anchor': d === xHigh ? 'end' : 'middle' }, (10 ** d).toLocaleString('en-US')));
    }
    const every = yHigh - yLow > 7 ? 2 : 1;
    for (let d = yLow; d <= yHigh; d += every) {
      marks.push(s('line', { class: 'sl-grid', x1: L, x2: W - R, y1: y(10 ** d), y2: y(10 ** d) }),
        s('text', { class: 'sl-tick', x: L - 5, y: y(10 ** d) + 4, 'text-anchor': 'end' }, scientific(10 ** d, 1).replace('1 × ', '')));
    }
    // Published points: a filled square with an arrow up (a lower limit) and its year. The years
    // go to the right and below, so that they stay off the curve that runs above them.
    // One that would run into the year before it stands to the right of its square instead.
    const marked = search.map((p, i) => {
      const cx = x(p.inputs.exposure);
      const cy = y(p.paper);
      const beside = i > 0 && cx - x(search[i - 1].inputs.exposure) < 36;
      return s('g', { class: 'sl-pub', 'data-case': p.c.id, 'data-value': String(p.paper) }, [
        s('line', { x1: cx, x2: cx, y1: cy, y2: cy - 16 }),
        s('path', { d: `M${cx - 4},${cy - 11}L${cx},${cy - 17}L${cx + 4},${cy - 11}` }),
        s('rect', { x: cx - 4.5, y: cy - 4.5, width: 9, height: 9 }),
        s('text', { class: 'sl-small', x: cx + (beside ? 13 : 2), y: cy + (beside ? (narrow.matches ? 5 : 12) : 19), 'text-anchor': beside ? 'start' : 'middle' }, String(p.c.year)),
      ]);
    });
    const mine = changedKeys().length > 0;
    const cx = x(inputs.exposure);
    const cy = y(out.lifetime);
    const nearRight = cx > 210;            // the space up and to the left is clear of the curves
    const you = s('g', { class: mine ? 'sl-you' : 'sl-you sl-same', id: 'sl-you' }, [
      s('line', { x1: cx, x2: cx, y1: cy, y2: H - B }),
      s('circle', { cx, cy, r: 8 }),
      s('text', { class: 'sl-small', x: cx + (nearRight ? -12 : 12), y: cy - 20, 'text-anchor': nearRight ? 'end' : 'start' },
        mine ? 'your made-up experiment' : 'published inputs, our sum'),
    ]);
    const title = s('title', { id: 'sl-chart-title' }, `Lower limit on the proton lifetime against exposure, ${channelOf(row).label}`);
    const desc = s('desc', { id: 'sl-chart-desc' }, `${search.length} published Super-Kamiokande limits, and ${mine ? 'your made-up experiment' : 'the one-bin sum of the published inputs'}: `
      + `${scientific(out.lifetime)} years at ${plain(inputs.exposure)} kiloton-years.`);
    chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
    chart.replaceChildren(title, desc, ...marks,
      s('line', { class: 'sl-axis', x1: L, x2: W - R, y1: H - B, y2: H - B }),
      s('path', { class: 'sl-free', d: path(free) }),
      s('path', { class: 'sl-curve', d: path(withRate) }),
      ...marked, you,
      s('text', { class: 'sl-small', x: 2, y: 13 }, `τ/B lower limit (years), 90% CL, ${channelOf(row).label}`),
      s('text', { class: 'sl-small', x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle' }, 'Exposure (kiloton-years)'),
    );
  }

  function drawPosterior(out) {
    const [W, H] = narrow.matches ? [360, 190] : [480, 200];
    const L = 12; const R = 12; const T = 20; const B = 36;
    const { observed } = inputs;
    const b = out.background;
    const sMax = Math.max(out.sUp * 1.6, 1);
    const curve = Array.from({ length: 161 }, (_, i) => [(sMax * i) / 160, posterior((sMax * i) / 160, observed, b)]);
    const top = Math.max(...curve.map((p) => p[1])) * 1.08;
    const x = (v) => L + ((W - L - R) * v) / sMax;
    const y = (v) => H - B - ((H - B - T) * v) / top;
    const line = curve.map(([a, v], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)},${y(v).toFixed(1)}`).join('');
    const under = curve.filter(([a]) => a < out.sUp).concat([[out.sUp, posterior(out.sUp, observed, b)]]);
    const area = `M${x(0)},${H - B}${under.map(([a, v]) => `L${x(a).toFixed(1)},${y(v).toFixed(1)}`).join('')}L${x(out.sUp).toFixed(1)},${H - B}Z`;
    const step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((v) => sMax / v <= 8) || 200;
    const ticks = [];
    for (let v = 0; v <= sMax; v += step) {
      ticks.push(s('text', { class: 'sl-tick', x: x(v), y: H - B + 16, 'text-anchor': v === 0 ? 'start' : 'middle' }, String(v)));
    }
    const words = `The 90% limit: at most ${out.sUp.toFixed(2)} decays`;
    post.setAttribute('viewBox', `0 0 ${W} ${H}`);
    post.replaceChildren(
      s('title', { id: 'sl-post-title' }, 'How likely each mean number of decays is, given what was seen'),
      s('desc', { id: 'sl-post-desc' }, `${words}. The shaded part below it holds 90% of the probability.`),
      s('path', { class: 'sl-area', d: area }),
      s('path', { class: 'sl-curve', d: line }),
      s('line', { class: 'sl-axis', x1: L, x2: W - R, y1: H - B, y2: H - B }),
      s('line', { class: 'sl-mark', x1: x(out.sUp), x2: x(out.sUp), y1: T, y2: H - B }),
      s('text', { class: 'sl-small', x: W - R, y: 14, 'text-anchor': 'end' }, words),
      s('text', { class: 'sl-small', x: (W) / 2, y: H - 4, 'text-anchor': 'middle' }, 's: mean number of decays that would be seen'),
      ...ticks,
    );
    postWords.textContent = `Shaded: 90% of the probability. In words: if decays gave ${out.sUp.toFixed(2)} events on average, `
      + `seeing ${observed === 0 ? 'none' : `${observed} or fewer`} would be only a tenth as likely as with background alone.`
      + (observed === 0 ? ' With no events seen this is always 2.30, whatever the background: e\u207b\u00b2\u22c5\u00b3 = 0.10.' : '');
  }

  // ------------------------------------------------------------------ tables (the figures as words)
  function table(id, caption, columns, rows) {
    return h('div', { class: 'sl-scroll', tabindex: '0', role: 'region', 'aria-labelledby': `${id}-caption` }, h('table', { class: 'sl-table', id }, [
      h('caption', { id: `${id}-caption` }, caption),
      h('thead', {}, h('tr', {}, columns.map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, rows.map((cells) => h('tr', { class: cells.mine ? 'sl-mine' : null }, cells.map((v, i) => (i
        ? h('td', { 'data-label': columns[i] }, v) : h('th', { scope: 'row' }, v)))))),
    ]));
  }
  const tenBox = h('div', {});
  const tenWords = h('p', { id: 'sl-ten-words' });
  const pubBox = h('div', {});

  function tenTimes() {
    const at = (factor, rate) => expectedLifetime(inputs.exposure * factor, inputs.efficiency, rate, ppk);
    return [['No background', 0], [`Your ${plain(inputs.rate, 3)} per megaton-year`, inputs.rate]].map(([name, rate]) => {
      const now = at(1, rate);
      const then = at(10, rate);
      return { name, rate, background: expectedBackground(inputs.exposure * 10, rate), now, then, gain: then / now };
    });
  }

  function drawTables(out) {
    const gains = tenTimes();
    tenBox.replaceChildren(table('sl-ten-table', 'What ten times the exposure is worth, if no decay is there (expected limits, years)',
      ['Background', `${plain(inputs.exposure)} kt-yr`, `${plain(inputs.exposure * 10)} kt-yr`, 'Gain', 'Background events expected then'],
      gains.map((g) => [g.name, scientific(g.now), scientific(g.then), `× ${g.gain.toFixed(1)}`, plain(g.background, 3)])));
    tenWords.textContent = `With no background ten times the exposure gains exactly ten times. With background the chance events grow too, `
      + `and the gain falls towards the square root of ten, 3.2. Here it is ${gains[1].gain.toFixed(1)}. `
      + 'The expected limit is the average over many repeats of an experiment that sees only background.';
    const mine = changedKeys().length > 0;
    const rows = pointsOf(row.channel).map((c) => {
      const p = published(c, ppk);
      return [
        h('span', {}, [`${c.label} `, link(c.published.sources[0], `arXiv:${c.published.paper.arxiv}`)]),
        plain(p.inputs.exposure), `${plain(p.inputs.efficiency, 3)}%`, String(c.background.value), String(c.observed.value),
        scientific(c.published.value), scientific(p.lifetime, 3), differenceText(p.lifetime, c.published.value),
      ];
    });
    const yours = [mine ? 'Your made-up experiment' : 'The inputs above', plain(inputs.exposure), `${plain(inputs.efficiency, 3)}%`,
      plain(out.background, 3), String(inputs.observed), '\u2013', scientific(out.lifetime, 3), '\u2013'];
    yours.mine = true;
    pubBox.replaceChildren(table('sl-published', `Super-Kamiokande\u2019s published limits for ${channelOf(row).label}, and the same inputs in one bin`,
      ['Search', 'Exposure (kt-yr)', 'Efficiency', 'Background', 'Seen', 'Published limit (yr)', 'One-bin sum (yr)', 'Sum compared with paper'],
      [...rows, yours]));
  }

  // ------------------------------------------------------------------ everything that follows the inputs
  function draw() {
    const out = result();
    const keys = changedKeys();
    const mine = keys.length > 0;
    const own = published(row, ppk);
    select.value = row.id;
    for (const key of INPUT_KEYS) {
      const f = fields[key];
      if (document.activeElement !== f.number) f.number.value = String(inputs[key]);
      f.range.value = String(f.toRange(inputs[key]));
      f.range.setAttribute('aria-valuetext', `${plain(inputs[key])} ${QUANTITIES[key].unit}`);
    }
    const years = inputs.exposure / data.constants.fiducial_mass.value;
    fields.exposure.note.textContent = `Like Super-Kamiokande\u2019s ${data.constants.fiducial_mass.value} kt conventional fiducial volume watched for ${plain(years, 3)} years.`;
    fields.efficiency.note.textContent = inputs.efficiency > bestEfficiency
      ? `Higher than any of these searches reached (at most ${plain(bestEfficiency, 3)}%, averaged over its periods): 8 of water\u2019s 10 protons sit in oxygen, where the pion often interacts before it escapes.` : '';
    fields.rate.note.textContent = `${plain(out.background, 3)} background events expected in this exposure.`;
    fields.observed.note.textContent = '';

    badge.textContent = mine ? 'Your made-up experiment: not a real search' : `Published inputs of ${nameOf(row)}, added into one bin`;
    badge.classList.toggle('sl-made', mine);
    back.disabled = !mine;
    ten.disabled = inputs.exposure * 10 > RANGES.exposure[1];   // a held value would not be ten times
    big.replaceChildren('τ/B > ', h('strong', {}, scientific(out.lifetime, 3)), ' years');
    big.dataset.value = String(out.lifetime);
    meaning.textContent = `At 90% confidence: if every proton decayed as ${channelOf(row).label}, the average proton would live at least this long.`;
    verdict.textContent = mine
      ? `For comparison, ${row.label} published ${scientific(row.published.value)} years.`
      : `${row.label} published ${scientific(row.published.value)} years. This one-bin sum is ${differenceText(own.lifetime, own.paper)}: `
        + differenceReason(row.observed.value);
    warning.textContent = out.excess < 0.0013
      ? `${events(inputs.observed)} where ${plain(out.background, 3)} are expected is far more than chance gives (less than 1 time in 750). A real search would report an excess, not only a limit.`
      : (inputs.observed + 3 * Math.sqrt(out.background) < out.background
        ? 'Far fewer events than the background expected: check the background before believing a limit this strong.' : '');
    warning.hidden = !warning.textContent;
    steps.textContent = `${scientific(out.protonYears, 3)} proton-years × ${plain(inputs.efficiency, 3)}% efficiency ÷ ${out.sUp.toFixed(2)} decays`;
    drawChart(out);
    drawPosterior(out);
    drawTables(out);
    host.exportChanged();
    remember();
  }

  function say() {
    window.clearTimeout(sayTimer);
    sayTimer = window.setTimeout(() => {
      if (destroyed) return;
      host.announce(`Limit ${scientific(result().lifetime)} years${changedKeys().length ? ', your made-up experiment' : ', published inputs'}.`);
    }, 600);
  }

  /** What the address holds: the search, and only the quantities that differ from it. */
  function view() {
    const changed = changedKeys();
    if (row.id === data.start && !changed.length) return null;
    return { case: row.id, ...Object.fromEntries(INPUT_KEYS.map((key) => [key, changed.includes(key) ? inputs[key] : null])) };
  }
  function remember() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (destroyed) return;
      const setLimit = view();
      address = JSON.stringify(setLimit);
      state.patchQuietly({ setLimit });
    }, 250);
  }

  // ------------------------------------------------------------------ taking it away
  const where = () => {
    window.clearTimeout(urlTimer);                 // the link must hold the inputs as they are now
    const setLimit = view();
    address = JSON.stringify(setLimit);
    state.patchQuietly({ setLimit });
    return { link: window.location.href, accessed: accessDate() };
  };
  const channelCases = () => pointsOf(row.channel);

  function csv() {
    const out = result();
    const { link: at, accessed } = where();
    const made = changedKeys();
    const rows = [];
    const from = (fact, how) => [fact.sources[0], paperOf(row.published.paper), how];
    const inputSource = {
      exposure: from(row.periods[0].exposure[0], 'sum of the published exposures of its data periods'),
      efficiency: from(row.periods[0].efficiency[0], 'published efficiencies, momentum regions added, averaged by exposure'),
      rate: from(row.background, 'published background divided by the exposure'),
      observed: from(row.observed, row.observed.locator),
    };
    for (const key of INPUT_KEYS) {
      const start = [`input from ${row.label}`, QUANTITIES[key].label, inputs[key], QUANTITIES[key].unit, ...inputSource[key]];
      rows.push(made.includes(key) ? ['your input (made up)', ...start.slice(1, 4), '', 'your own choice'] : start);
    }
    rows.push(['computed', 'background events expected', out.background, 'events'],
      ['computed', 'proton-years', out.protonYears, 'proton yr'],
      ['computed', '90% limit on signal events', out.sUp, 'events'],
      ['computed', `90% lower limit on lifetime/branching fraction, ${channelOf(row).label}`, out.lifetime, 'yr']);
    for (const g of tenTimes()) {
      rows.push(['computed', `expected limit now, ${g.rate === 0 ? 'no background' : 'with your background'}`, g.now, 'yr'],
        ['computed', `expected limit at ten times the exposure, ${g.rate === 0 ? 'no background' : 'with your background'}`, g.then, 'yr']);
    }
    for (const c of channelCases()) rows.push(['computed', `${c.label}: one-bin sum of its published inputs`, published(c, ppk).lifetime, 'yr']);
    for (const made of rows) if (made[0] === 'computed') made.push('', 'computed on this page by HEP Atlas', 'from the inputs and published values in this file');
    const used = (name, fact, paper) => rows.push(['published', name, fact.value, fact.unit, fact.sources[0],
      paper || sources.byId?.[fact.sources[0]]?.title || '', fact.locator, fact.quote]);
    used('protons per gram of water, <Z/A>', data.constants.proton_fraction);
    used('Avogadro constant', data.constants.avogadro);
    used('Super-Kamiokande conventional fiducial mass', data.constants.fiducial_mass);
    used('unified (Feldman-Cousins) 90% limit for no events seen and no background', data.unified_zero);
    for (const c of channelCases()) {
      const paper = paperOf(c.published.paper);
      used(`${c.label}: published limit, ${channelOf(c).label}`, c.published, paper);
      for (const period of c.periods) {
        for (const f of period.exposure) used(`${c.label} ${period.name}: exposure`, f, paper);
        for (const f of period.efficiency) used(`${c.label} ${period.name}: efficiency`, f, paper);
      }
      used(`${c.label}: background expected`, c.background, paper);
      used(`${c.label}: candidates seen`, c.observed, paper);
    }
    const methods = { formula: 'counting limit', prior: 'flat prior', paper: 'method of the 2020 paper', oxygen: 'protons in oxygen', pion: 'pions in oxygen' };
    for (const [key, name] of Object.entries(methods)) {
      const fact = data.method[key];
      rows.push(['method', name, '', '', fact.sources[0], sources.byId?.[fact.sources[0]]?.title || '', fact.locator, fact.quote]);
    }
    return buildCsv({
      preamble: [
        'HEP Atlas: set the proton-lifetime limit yourself', `Link: ${at}`, `Data version: ${data.version}`, `Accessed: ${accessed}`,
        made.length ? 'The limit computed here is from a made-up experiment, not a real search.' : `Published inputs of ${nameOf(row)}; the limit computed here is HEP Atlas's one-bin sum, not the paper's analysis.`,
        'One counting bin, flat prior on the number of decays, no systematic uncertainties.',
      ],
      header: CSV_HEADER,
      rows,
    });
  }

  /** Every source behind the numbers on screen, once each. */
  function sourceIds() {
    const ids = new Set(Object.values(data.constants).flatMap((f) => f.sources));
    for (const c of channelCases()) for (const id of [...c.published.sources, ...c.background.sources]) ids.add(id);
    for (const fact of [...Object.values(data.method), data.unified_zero]) for (const id of fact.sources) ids.add(id);
    return [...ids];
  }
  function citationList() {
    const { link: at, accessed } = where();
    const lines = sourceIds().map((id) => {
      const src = sources.byId?.[id];
      return src ? `${src.title}. ${src.publisher}. ${src.url}` : id;
    });
    return `HEP Atlas, “Set the proton-lifetime limit yourself”, data version ${data.version}, ${at}, accessed ${accessed}. Sources:\n${lines.join('\n')}\n`;
  }
  function bibtex() {
    const entries = channelCases().map((c) => citationFor({
      type: 'result', id: `measurement:${c.measurement}`, title: c.published.paper.title, date: c.published.date,
      date_kind: c.published.date_kind, publication: c.published.paper,
    })).filter((made) => made.ok).map((made) => made.text.trim());
    // The reviews and tables have neither a DOI nor an arXiv number: entries of their own.
    const papers = new Set(channelCases().flatMap((c) => c.published.sources));
    for (const id of sourceIds()) {
      const src = sources.byId?.[id];
      if (!src || papers.has(id) || src.source_type !== 'pdg') continue;
      entries.push(`@misc{${id.replace(/^src:/, '')},\n  title = {{${bibtexEscape(src.title)}}},\n  howpublished = {${bibtexEscape(src.publisher)}},\n`
        + `  year = {${String(src.date).slice(0, 4)}},\n  url = {${bibtexVerbatim(src.url)}}\n}`);
    }
    return `${entries.join('\n\n')}\n`;
  }

  const copyBox = h('div', {});
  const action = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn sl-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const downloads = h('div', { class: 'sl-controls' }, [
    action('sl-csv', 'Download the numbers (CSV)', () => downloadFile('atlas-set-limit.csv', csv(), 'text/csv')),
    action('sl-cite', 'Copy citation list', async () => {
      const text = citationList();
      copyBox.replaceChildren();
      try {
        await navigator.clipboard.writeText(text);
        copyBox.append(h('p', { class: 'sl-note' }, 'Citation list copied.'));
        host.announce('Citation list copied.');
      } catch (error) {
        const area = h('textarea', { class: 'sl-citation', readonly: true, rows: 8, 'aria-label': 'Citation list' }, text);
        copyBox.append(h('p', { class: 'sl-note' }, 'Copying was not allowed here. The list is selected below.'), area);
        area.focus();
        area.select();
      }
    }),
    action('sl-bib', 'Download BibTeX', () => downloadFile('atlas-set-limit.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ the page
  const omitted = h('section', { class: 'sl-left', 'aria-labelledby': 'sl-left-head' }, [
    h('h3', { id: 'sl-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'Systematic uncertainties. The efficiency, background and exposure are treated as exactly known. The papers average the limit over their uncertainties, which mostly weakens it.',
      'Separate bins. The papers keep each data period, and since 2016 two momentum regions, apart. Here all are added into one count, with the efficiency averaged by exposure. With no events seen this changes nothing; with events seen it does.',
      'The uncertainty of a large background. With many background events, how well their number is known limits a real search, and more exposure can gain less than shown here.',
      `The choice of method. This is the flat-prior (Bayesian) limit the Super-Kamiokande papers use. The frequentist \u201cunified\u201d interval of Feldman and Cousins gives ${data.unified_zero.value} rather than 2.30 decays for no events seen and no background.`,
      'Efficiency and background do not stay the same when a detector changes, or when the cuts do: here the four controls move independently.',
      'A limit is for one way of decaying. τ/B is the lifetime divided by the fraction of decays that go this way.',
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'sl-page' }, [
    h('p', { class: 'sl-intro' }, 'No proton has ever been seen to decay. Watching more protons for longer and seeing none pushes up the shortest lifetime the proton can have. '
      + 'Change a quantity and the limit follows.'),
    h('div', { class: 'sl-controls' }, [h('label', { class: 'sl-case' }, [h('span', {}, 'Start from a published search'), select]), back, ten]),
    h('div', { class: 'sl-top' }, [h('div', { class: 'sl-fields' }, controls), answer]),
    h('div', { class: 'sl-figures' }, [
      h('figure', {}, [chart, h('figcaption', {}, 'Squares with arrows: published lower limits. Ring: the inputs above. Solid line: the limit expected with your efficiency and background if nothing decays; dotted: the same with no background.')]),
      h('figure', {}, [post, h('figcaption', {}, postWords)]),
    ]),
    h('section', { 'aria-label': 'Ten times the exposure' }, [tenBox, tenWords]),
    pubBox, downloads, copyBox, omitted,
  ]);
  host.body.append(root);

  const cite = (words, fact) => h('li', {}, [`${words}: `, h('q', {}, fact.quote), ` (${fact.locator}) `, link(fact.sources[0], 'source')]);
  host.method.append(
    h('p', { id: 'sl-formula' }, 'τ/B > (proton-years × efficiency) ÷ s\u2089\u2080. In words: the protons watched, times how long, times the share of decays you would recognise, divided by the most decays the data still allow.'),
    h('p', {}, 'proton-years = exposure in grams × years × <Z/A> × Avogadro\u2019s number. s\u2089\u2080 is the signal below which 90% of the probability lies, with a flat prior on s \u2265 0: '
      + 'P(N \u2264 n | s\u2089\u2080 + b) = 0.1 \u00d7 P(N \u2264 n | b), for n events seen and b expected from background.'),
    h('ul', {}, [
      cite('The counting problem', data.method.formula), cite('The prior', data.method.prior), cite('What the 2020 paper did', data.method.paper),
      cite('Protons per gram of water', data.constants.proton_fraction), cite('Avogadro constant', data.constants.avogadro),
      cite('Fiducial mass', data.constants.fiducial_mass),
      cite('Protons in oxygen', data.method.oxygen), cite('Pions in oxygen', data.method.pion),
      cite('The unified interval for no events seen', data.unified_zero),
    ]),
    h('p', {}, 'The inputs of each search, as printed:'),
    h('ul', {}, data.cases.map((c) => h('li', {}, [`${nameOf(c)}: published limit `, h('q', {}, c.published.quote), '; background ', h('q', {}, c.background.quote),
      '; seen ', h('q', {}, c.observed.quote), '. ', link(c.published.sources[0], `arXiv:${c.published.paper.arxiv}`)]))),
  );

  const onNarrow = () => draw();
  narrow.addEventListener('change', onNarrow);
  draw();

  return {
    update(next) {
      const incoming = JSON.stringify(next.setLimit ?? null);
      if (incoming === address) return;
      address = incoming;
      read(next.setLimit);
      draw();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(urlTimer);
      window.clearTimeout(sayTimer);
      narrow.removeEventListener('change', onNarrow);
    },
  };
}
