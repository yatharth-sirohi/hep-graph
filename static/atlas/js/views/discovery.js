// discovery.js — /atlas/view/discovery/{higgs,z,w}: watch a discovery grow. (The top and oscillation
// pages are discovery-published.js: published checkpoints, nothing made up.) MADE-UP events fill a
// histogram as "data collected" rises, and the page says how many standard deviations the window's
// count is above the expected background. The arithmetic is discovery-model.js's and the words of
// each page are discovery-cases.js's; the numbers they start from, and what the experiments really
// reported, are sourced in models/discovery-<key>.json. SVG and HTML only.

import * as state from '../state.js';
import {
  CASES, DEFAULT_SEED, FIVE, SEED_MAX, eventsForFive, expectedBackground, firstReaches, lumiHolding, lumiText,
  makeRun, parameters, poissonTail, seedOf, significance, snapshot, typicalLumi, zText,
} from './discovery-model.js';
import { LINKS, words } from './discovery-cases.js';
import { PUBLISHED } from './discovery-published-model.js';

const CSS_HREF = '/atlas/discovery.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PLAY_MS = 30000;                              // the whole slider, when playing
const REPORT_COLUMNS = ['Experiment', 'Data', 'What', 'Reported (\u03c3)', 'Expected for a Higgs (\u03c3)', 'Source'];
const COUNT_COLUMNS = ['Experiment', 'Paper', 'What', 'Events seen', 'Data (nb\u207b\u00b9)', 'Background the paper expects', 'Result', 'Source'];
const L = 44; const R = 10; const T = 50; const B = 46;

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

const oneIn = (p) => (p >= 0.5 ? 'about an even chance or more' : p < 1e-12 ? 'less than 1 in a million million' : p > 0.01 ? `about 1 in ${Math.round(1 / p)}`
  : `about 1 in ${Number((1 / p).toPrecision(2)).toLocaleString('en-US')}`);
const events = (n) => `${n} event${n === 1 ? '' : 's'}`;

function chooser(key) {
  const nav = h('nav', { class: 'dc-cases', 'aria-label': 'Which discovery' }, Object.entries(LINKS).map(([name, label]) => h('a', {
    class: 'text-btn dc-btn', href: `/atlas/view/discovery/${name}`, 'aria-current': name === key ? 'page' : null,
  }, label)));
  // On a phone the row slides: bring the page's own name into sight once the row is on the page.
  window.requestAnimationFrame(() => {
    const own = nav.querySelector('[aria-current]');
    if (own) nav.scrollLeft = own.offsetLeft - (nav.clientWidth - own.offsetWidth) / 2;
  });
  return nav;
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  const key = ctx.arg;
  // The top quark and neutrino oscillation show published checkpoints, not a toy: their own module.
  if (PUBLISHED.includes(key)) return (await import('./discovery-published.js')).mount(ctx, { h, s, styles, chooser });
  if (!CASES.includes(key)) {
    host.fail(`There is no discovery called \u201c${ctx.arg}\u201d to watch.`);
    return null;
  }
  let files;
  let sources;
  try {
    // All three files: each page compares how many events its discovery needed with the others.
    [files, sources] = await Promise.all([Promise.all(CASES.map((name) => loader.getDiscovery(name))), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const data = files[CASES.indexOf(key)];
  const p = parameters(data.facts, key);
  const c = words(key, data, p);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let seed = seedOf(ctx.discovery?.seed ?? DEFAULT_SEED);
  let lumi = Math.min(p.lumiMax, ctx.discovery?.lumi ?? 0);
  let higgs = ctx.discovery?.higgs ?? true;
  let run = makeRun(p, seed, { higgs });
  let first = firstReaches(p, run);
  let frame = 0;
  let urlTimer = 0;
  let shown = 0;       // events drawn last time, so that only new ones fall
  let destroyed = false;
  // The address as this view last wrote or read it: only a different one (a link, Back) moves the toy.
  let address = JSON.stringify(ctx.discovery ?? null);

  host.setTitle(`Watch a discovery grow: ${c.title}`);
  host.setSubtitle(h('span', { class: 'dc-madeup', id: 'dc-madeup' },
    'Made-up events, drawn at random from a simple model. This is not data.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : null;
  };

  // ------------------------------------------------------------------ controls
  const intro = h('p', { class: 'dc-intro', id: 'dc-intro' });
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn dc-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const play = button('dc-play', 'Play', () => {
    if (motion.matches) { step(); return; }
    if (frame) stop(); else start();
  });
  const slider = h('input', { type: 'range', id: 'dc-lumi', min: '0', max: String(p.lumiMax * 10), step: '1' });
  const sliderText = h('span', { class: 'dc-num', id: 'dc-lumi-text' });
  slider.addEventListener('input', () => { stop(); setLumi(Number(slider.value) / 10); });
  const paper = button('dc-paper', `As in ${c.paperName} (${lumiText(p.lumi)} ${c.unit})`, () => { stop(); setLumi(p.lumi, { speak: true }); });
  const restart = button('dc-restart', 'Start again', () => { stop(); setLumi(0, { speak: true }); });
  const another = button('dc-another', 'Another run', () => { setSeed(seed >= SEED_MAX ? 1 : seed + 1); });
  const seedInput = h('input', { type: 'number', id: 'dc-seed', min: '1', max: String(SEED_MAX), step: '1', inputmode: 'numeric' });
  seedInput.addEventListener('change', () => setSeed(seedOf(seedInput.value)));
  const noHiggs = h('input', { type: 'checkbox', id: 'dc-nohiggs' });
  noHiggs.addEventListener('change', () => { higgs = !noHiggs.checked; redraw(); host.announce(higgs ? `${c.name} signal switched on.` : `No ${c.name}: background events only.`); });

  // ------------------------------------------------------------------ the figure
  // A phone gets a narrower drawing, so that its words stay readable.
  const narrow = window.matchMedia('(max-width: 600px)');
  let W = 640;
  let H = 360;
  const x = (mass) => L + ((W - L - R) * (mass - p.lo)) / (p.hi - p.lo);
  const title = s('title', { id: 'dc-svg-title' });
  const desc = s('desc', { id: 'dc-svg-desc' });
  const stamp = s('text', { class: 'dc-stamp', x: L, y: 14 });
  const amount = s('text', { class: 'dc-small', x: L, y: 30 });
  const grid = s('g', {});
  const bars = s('g', { class: 'dc-bars' });
  const falls = s('g', { class: 'dc-falls' });
  const expected = s('line', { class: 'dc-expected' });
  const keyLine = s('line', { class: 'dc-expected', y1: 41, y2: 41 });
  const keyWords = s('text', { class: 'dc-small', y: 45 }, 'expected background');
  const axes = s('g', {});
  const windowBand = s('rect', { class: 'dc-window', y: T });
  const svg = s('svg', { class: 'dc-svg', role: 'img', 'aria-labelledby': 'dc-svg-title dc-svg-desc', 'data-export-figure': '' },
    [title, desc, windowBand, grid, bars, falls, expected, keyLine, keyWords, axes, stamp, amount]);
  function layout() {
    [W, H] = narrow.matches ? [360, 320] : [640, 370];
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    windowBand.setAttribute('x', String(x(p.window[0])));
    windowBand.setAttribute('width', String(x(p.window[1]) - x(p.window[0])));
    windowBand.setAttribute('height', String(H - B - T));
    expected.setAttribute('x1', String(L));
    expected.setAttribute('x2', String(W - R));
    keyLine.setAttribute('x1', String(L));
    keyLine.setAttribute('x2', String(L + 30));
    keyWords.setAttribute('x', String(L + 36));
    axes.replaceChildren(
      s('line', { class: 'dc-axis', x1: L, x2: W - R, y1: H - B, y2: H - B }),
      ...Array.from({ length: Math.floor((p.hi - p.lo) / c.xStep) + 1 }, (_, i) => p.lo + i * c.xStep).flatMap((m) => [
        s('line', { class: 'dc-axis', x1: x(m), x2: x(m), y1: H - B, y2: H - B + 5 }),
        s('text', { class: 'dc-tick', x: x(m), y: H - B + 20, 'text-anchor': m === p.hi ? 'end' : 'middle' }, String(m))]),
      s('text', { class: 'dc-small', x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle' }, c.axis),
      s('text', { class: 'dc-small', x: 12, y: (T + H - B) / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${(T + H - B) / 2})` }, `Events per ${p.binGev} GeV`),
    );
  }

  // ------------------------------------------------------------------ the reading
  const read = (id) => h('dd', { id, class: 'dc-num' });
  const total = read('dc-total');
  const inside = read('dc-inside');
  const background = read('dc-background');
  const zOut = h('p', { class: 'dc-z', id: 'dc-z' });
  const gaugeFill = h('span', { class: 'dc-fill' });
  const gaugeMax = 7;
  const gauge = h('div', { class: 'dc-gauge', 'aria-hidden': 'true' }, [gaugeFill,
    h('span', { class: 'dc-five', style: `left:${(100 * FIVE) / gaugeMax}%` })]);
  const gaugeScale = h('p', { class: 'dc-scale', 'aria-hidden': 'true' }, [
    h('span', { style: 'left:0' }, '0'), h('span', { style: `left:${(100 * FIVE) / gaugeMax}%` }, '5: discovery'),
  ]);
  const chance = h('p', { class: 'dc-chance', id: 'dc-chance' });
  const firstLine = h('p', { class: 'dc-first', id: 'dc-first' });

  const readout = h('section', { class: 'dc-readout', 'aria-label': 'What this run shows now' }, [
    h('dl', {}, [
      h('div', {}, [h('dt', {}, key === 'w' ? 'Events so far, whole plot' : 'Events so far, all masses'), total]),
      h('div', {}, [h('dt', {}, `Events in the window, ${p.window[0]}\u2013${p.window[1]} GeV`), inside]),
      h('div', {}, [h('dt', {}, 'Expected there from background alone'), background]),
    ]),
    zOut, gauge, gaugeScale, chance, firstLine,
    h('p', { class: 'dc-formula', id: 'dc-formula' }, `How this significance is worked out: suppose there were no ${c.name}, only background, and that we knew exactly how much to expect. `
      + 'We count the events in the window and add up the chance (Poisson) of seeing as many '
      + 'as this or more, and say how many standard deviations out on a bell curve has the same chance, on one side. '
      + 'Five standard deviations is a chance of about 1 in 3.5 million. If background alone would do as well at least half the time, we write 0.'),
  ]);

  const sized = (n) => (n > 0 && n < 0.1 ? String(Number(n.toPrecision(2))) : Number(n.toFixed(n < 10 ? 2 : 1)).toLocaleString('en-US'));

  function draw() {
    const now = snapshot(p, run, lumi);
    const perBin = expectedBackground(p, lumi) * (p.binGev / (p.window[1] - p.window[0]));
    const max = Math.max(5, ...now.bins, Math.ceil(perBin * 1.6));
    const tick = max <= 6 ? 1 : max <= 12 ? 2 : max <= 30 ? 5 : 10;
    const top = Math.ceil(max / tick) * tick;
    const y = (n) => H - B - ((H - B - T - 8) * n) / top;
    grid.replaceChildren();
    for (let n = 0; n <= top; n += tick) {
      grid.append(s('line', { class: 'dc-grid', x1: L, x2: W - R, y1: y(n), y2: y(n) }),
        s('text', { class: 'dc-tick', x: L - 6, y: y(n) + 4, 'text-anchor': 'end' }, String(n)));
    }
    const width = x(p.lo + p.binGev) - x(p.lo);
    bars.replaceChildren(...now.bins.map((n, i) => s('rect', {
      class: 'dc-bar', 'data-bin': String(i), 'data-count': String(n),
      x: x(p.lo + i * p.binGev) + 1, width: width - 2, y: y(n), height: H - B - y(n),
    })));
    // The newest events drop into their columns (not with reduced motion, and not on a jump).
    falls.replaceChildren();
    if (!motion.matches && now.total > shown && now.total - shown <= 6) {
      for (const event of run.slice(shown, now.total)) {
        const bin = Math.floor((event.mass - p.lo) / p.binGev);
        if (bin < 0 || bin >= now.bins.length) continue;
        const dot = s('circle', { class: 'dc-dot', cx: x(p.lo + (bin + 0.5) * p.binGev), cy: y(now.bins[bin]), r: 4 });
        dot.style.setProperty('--from', `${T - y(now.bins[bin])}px`);
        falls.append(dot);
      }
    }
    shown = now.total;
    expected.setAttribute('y1', String(y(perBin)));
    expected.setAttribute('y2', String(y(perBin)));
    stamp.textContent = `MADE-UP EVENTS, run ${seed}${higgs ? '' : `, ${c.name} switched off`}`;
    amount.textContent = `Data collected: ${lumiText(lumi)} ${c.unit}; in the window: ${zText(now.z)} \u03c3`;
    title.textContent = `Made-up ${c.made} events, run ${seed}, after ${lumiText(lumi)} ${c.unitWords}`;
    const sentence = `${events(now.window)} in the window where ${sized(now.background)} are expected from background alone: ${zText(now.z)} standard deviations.`;
    desc.textContent = `A histogram of ${events(now.total)} between ${p.lo} and ${p.hi} GeV; the dashed line is the expected background. ${sentence}`;

    total.textContent = String(now.total);
    inside.textContent = String(now.window);
    background.textContent = sized(now.background);
    zOut.replaceChildren(h('strong', {}, `${zText(now.z)} \u03c3`), ' standard deviations above background');
    zOut.dataset.z = String(now.z);
    gaugeFill.style.width = `${(100 * Math.min(now.z, gaugeMax)) / gaugeMax}%`;
    gauge.classList.toggle('dc-passed', now.z >= FIVE);
    chance.textContent = now.window === 0 ? 'No events in the window yet.'
      : `Chance of ${now.window} or more from background alone: ${oneIn(poissonTail(now.window, now.background))}.`;
    const atFirst = first !== null && first <= lumi;
    firstLine.textContent = atFirst
      ? `This run first passed five standard deviations at ${lumiText(first)} ${c.unit}${now.z < FIVE ? ', then fell back: chance goes both ways' : ''}.`
      : 'This run has not passed five standard deviations yet.';
    firstLine.dataset.first = atFirst ? String(first) : '';

    slider.value = String(Math.round(lumi * 10));
    slider.setAttribute('aria-valuetext', `${lumiText(lumi)} ${c.unitWords}, ${zText(now.z)} standard deviations`);
    sliderText.textContent = `${lumiText(lumi)} ${c.unit}`;
    seedInput.value = String(seed);
    noHiggs.checked = !higgs;
    playLabel();
    host.exportChanged();
    return now;
  }

  function playLabel() {
    play.textContent = motion.matches ? 'Next step' : frame ? 'Pause' : 'Play';
    intro.textContent = c.intro(`Press ${motion.matches ? 'Next step' : 'Play'}`);
  }

  function remember() {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (destroyed) return;
      const discovery = { seed, lumi: Math.round(lumi * 10) / 10, higgs };
      address = JSON.stringify(discovery);
      state.patchQuietly({ discovery });
    }, 250);
  }

  function setLumi(next, { speak = false } = {}) {
    const before = lumi;
    lumi = Math.min(p.lumiMax, Math.max(0, next));
    if (lumi < before) shown = Infinity; // nothing falls when going back
    const now = draw();
    if (speak) host.announce(`${lumiText(lumi)} ${c.unitWords}: ${events(now.window)} in the window, ${zText(now.z)} standard deviations.`);
    else if (first !== null && before < first && lumi >= first) host.announce(`Five standard deviations passed at ${lumiText(first)} ${c.unitWords}.`);
    remember();
  }

  function step() {
    setLumi(lumi >= p.lumiMax ? 0 : c.steps.find((v) => v > lumi + 1e-9) ?? p.lumiMax, { speak: true });
  }

  function start() {
    if (lumi >= p.lumiMax) setLumi(0);
    let last = null;
    let exact = lumi;
    const tick = (now) => {
      // Slow at the start, where the first events matter, faster later.
      if (last !== null) exact = Math.min(p.lumiMax, exact + ((now - last) / PLAY_MS) * p.lumiMax * (0.35 + exact / (0.77 * p.lumiMax)));
      last = now;
      frame = exact < p.lumiMax ? window.requestAnimationFrame(tick) : 0;
      setLumi(exact);
    };
    frame = window.requestAnimationFrame(tick);
    playLabel();
  }

  function stop() {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    playLabel();
  }

  function redraw() {
    run = makeRun(p, seed, { higgs });
    first = firstReaches(p, run);
    shown = Infinity;
    draw();
    drawTable();
    remember();
  }

  function setSeed(next) {
    stop();
    seed = next;
    redraw();
    host.announce(`Run ${seed}: the same model, drawn again.`);
  }

  // ------------------------------------------------------------------ the stages of this run
  const tbody = h('tbody', {});
  const table = h('div', { class: 'dc-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'dc-stages-caption' }, h('table', { class: 'dc-table', id: 'dc-stages' }, [
    h('caption', { id: 'dc-stages-caption' }, 'This made-up run at six amounts of data (the reading as numbers)'),
    h('thead', {}, h('tr', {}, [`Data (${c.unit})`, 'All events', 'In window', 'Expected background', '\u03c3']
      .map((words) => h('th', { scope: 'col' }, words)))),
    tbody,
  ]));
  function drawTable() {
    tbody.replaceChildren(...c.tableAt.map((at) => {
      const row = snapshot(p, run, at);
      return h('tr', {}, [h('th', { scope: 'row' }, `${at}${at === p.lumi ? ' (paper)' : ''}`),
        ...[row.total, row.window, sized(row.background), zText(row.z)].map((v) => h('td', {}, String(v)))]);
    }));
  }

  // ------------------------------------------------------------------ what was really reported
  const dash = '\u2013';
  const paperLink = (row) => link(row.sources[0], c.sourceWords
    ?? (row.sources[0].includes('atlas') ? 'ATLAS paper, 2012' : 'CMS paper, 2012'));
  const columns = key === 'higgs' ? REPORT_COLUMNS : COUNT_COLUMNS;
  const cells = (row) => (key === 'higgs'
    ? [row.when, row.what, row.sigma.toFixed(1), row.expected ? row.expected.toFixed(1) : dash, paperLink(row)]
    : [row.when, row.what, String(row.events), String(row.lumi), row.background, row.result, paperLink(row)]);

  const reportedTable = h('div', { class: 'dc-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'dc-real-head' }, h('table', { class: 'dc-table', id: 'dc-reported', role: 'table' }, [
    h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, columns
      .map((head) => h('th', { scope: 'col', role: 'columnheader' }, head)))),
    h('tbody', { role: 'rowgroup' }, data.stages.map((row) => h('tr', { role: 'row' }, [
      h('th', { scope: 'row', role: 'rowheader' }, row.experiment),
      ...cells(row).map((value, i) => h('td', { role: 'cell', 'data-label': columns[i + 1] }, value)),
    ]))),
  ]));

  // Every value with the decimals of its paper's table (94.0, not 94).
  const printed = (row) => row.values.map((value) => value.toFixed(row.values.every(Number.isInteger) ? 0 : 1)).join(', ');

  // The published events of 1983, one dot each at its measured value: real, unlike the toy.
  function realEvents() {
    const across = (value) => 60 + ((value - p.lo) / (p.hi - p.lo)) * 290;
    // Each dot is stacked on the ones it would touch; a row is as tall as its tallest stack.
    const rows = data.stages.map((row) => {
      const dots = [];
      for (const value of row.values) {
        const at = across(value);
        let level = 0;
        while (dots.some((dot) => dot.level === level && Math.abs(dot.at - at) < 9)) level += 1;
        dots.push({ at, level });
      }
      return { row, dots, height: 26 + 9 * Math.max(...dots.map((dot) => dot.level)) };
    });
    const height = rows.reduce((total, one) => total + one.height, 0) + 24;
    const figure = s('svg', { class: 'dc-events', viewBox: `0 0 360 ${height}`, role: 'img', 'aria-label': `The published events, one dot each, on the same scale as the histogram above. ${data.stages
      .map((row) => `${row.experiment}, ${row.values_label}: ${printed(row)}.`).join(' ')}` });
    let base = 0;
    for (const one of rows) {
      base += one.height;
      figure.append(s('text', { x: 0, y: base + 4 }, one.row.experiment),
        s('line', { class: 'dc-grid', x1: 60, x2: 350, y1: base, y2: base }),
        ...one.dots.map((dot) => s('circle', { class: 'dc-real-dot', cx: dot.at, cy: base - 9 * dot.level, r: 4 })));
    }
    for (let value = p.lo; value <= p.hi; value += c.xStep) {
      figure.append(s('text', { x: across(value), y: height - 6, 'text-anchor': 'middle' }, String(value)));
    }
    return h('div', { id: 'dc-events' }, [
      h('h4', {}, 'The events themselves, as published (real data)'),
      figure,
      h('ul', {}, data.stages.map((row) => h('li', {}, `${row.experiment}, ${row.values_label}: ${printed(row)}.`))),
    ]);
  }

  const reported = h('section', { class: 'dc-real', 'aria-labelledby': 'dc-real-head' }, [
    h('h3', { id: 'dc-real-head' }, 'Reported by the experiments (real results, not this toy)'),
    ...(key === 'higgs' ? [
      h('p', {}, 'These are the significances ATLAS and CMS published. They come from the experiments\u2019 own analyses of real collisions, '
        + 'which fit the shapes of the mass distributions; none of them was worked out by this page.'),
      reportedTable,
      h('p', { class: 'dc-note' }, `The 2011 values are as the ATLAS paper prints them for both experiments. In these papers neither experiment\u2019s four-lepton result reached five on its own: the discovery combined several channels. The four-lepton and combined values are local: each is for a bump at that one mass, before allowing for the look-elsewhere effect described below. A dash means that the paper prints no expected value for that number. For its combined result ATLAS prints 4.9 expected beside 6.0 observed; uncertainties in the energy scale and resolution then bring the observed value to 5.9.`),
    ] : [
      h('p', {}, 'What UA1 and UA2 published in 1983 from real collisions at CERN. None of these papers prints a significance in standard deviations, so none is shown.'),
      reportedTable,
      realEvents(),
      ...data.stages.filter((row) => row.caveat).map((row) => h('p', { class: 'dc-note dc-caveat' }, row.caveat)),
    ]),
  ]);

  // ------------------------------------------------------------------ why
  const need = eventsForFive(p.backgroundInWindow);
  const whyHead = key === 'higgs' ? 'Why five sigma takes data' : 'Why a handful of events was enough';
  const typicalLine = key === 'higgs'
    ? `In this toy a typical run reaches five at about ${Math.round(typicalLumi(p))} ${c.unit}, about ${(typicalLumi(p) / p.lumi).toFixed(0)} times `
      + `the ${lumiText(p.lumi)} ${c.unit} behind the four-lepton table of the 2012 ATLAS paper it copies. Some runs get there much sooner, some much later.`
    : `With ${p.backgroundIsLimit ? 'the background limits this paper gives' : 'the background this paper expects'}, ${need} events in the window are enough to count five standard deviations. In this toy a run holds `
      + `that many, on average, after about ${Math.round(lumiHolding(p, need))} ${c.unit}; the paper had ${lumiText(p.lumi)}. Some runs get there much sooner, some much later.`
      + (p.observed < need
        // Said where the reader meets the heading: this counting alone does not reach five for the W.
        ? ` ${c.paperRow} counted ${p.observed}, which by this counting alone is ${zText(significance(p.observed, p.backgroundInWindow))} standard deviations: `
          + 'its case also rested on what each event looked like.'
        : '');
  const why = h('section', { class: 'dc-why', 'aria-labelledby': 'dc-why-head' }, [
    h('h3', { id: 'dc-why-head' }, whyHead),
    h('p', {}, key === 'higgs'
      ? 'The signal events add up in step with the data. The chance bumps of the background also grow, but more slowly (like the square root). '
        + 'So the significance creeps up like the square root of the data: four times the data roughly doubles it.'
      : 'What counts is how many events chance alone would put in the window. When that number is far below one, '
        + 'even a few events there are very hard to explain by chance.'),
    h('p', { id: 'dc-typical' }, typicalLine),
    h('p', { class: 'dc-note' }, key === 'higgs'
      ? 'fb\u207b\u00b9 (inverse femtobarn) measures how much data has been collected: twice as many means about twice as many collisions.'
      : 'nb\u207b\u00b9 (inverse nanobarn) measures how much data has been collected: a million of them make one fb\u207b\u00b9, the unit of the Higgs page.'),
  ]);

  // The same counting for all three, each with its paper's own background and count.
  const enoughColumns = ['Discovery', 'Background expected in the window', 'Events needed there for 5 \u03c3', 'Events the paper counted', 'Counting alone gives (\u03c3)'];
  const enough = h('section', { class: 'dc-enough', 'aria-labelledby': 'dc-enough-head' }, [
    h('h3', { id: 'dc-enough-head' }, 'How many events are enough?'),
    h('p', {}, 'Worked out by this page from the background and the count in one paper for each discovery. The experiments did not argue this way, or only this way.'),
    h('div', { class: 'dc-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'dc-enough-head' }, h('table', { class: 'dc-table', id: 'dc-enough' }, [
      h('thead', {}, h('tr', {}, enoughColumns.map((head) => h('th', { scope: 'col' }, head)))),
      h('tbody', {}, CASES.map((name, i) => {
        const other = parameters(files[i].facts, name);
        const its = words(name, files[i], other);
        return h('tr', { 'data-case': name }, [
          h('th', { scope: 'row' }, h('a', { href: `/atlas/view/discovery/${name}`, 'aria-current': name === key ? 'page' : null }, `${its.link}, ${its.paperRow}`)),
          ...[`${other.backgroundIsLimit ? 'under ' : ''}${sized(other.backgroundInWindow)}`, eventsForFive(other.backgroundInWindow), other.observed,
            zText(significance(other.observed, other.backgroundInWindow))].map((value) => h('td', {}, String(value))),
        ]);
      })),
    ])),
  ]);

  const omitted = h('section', { class: 'dc-left', 'aria-labelledby': 'dc-left-head' }, [
    h('h3', { id: 'dc-left-head' }, 'What this leaves out'),
    h('ul', {}, c.left.map((line) => h('li', {}, line))),
  ]);

  const root = h('div', { class: 'dc-page' }, [
    chooser(key),
    intro,
    h('div', { class: 'dc-controls dc-run' }, [
      play,
      h('label', { class: 'dc-slider' }, [h('span', {}, 'Data collected'), slider, sliderText]),
      paper, restart,
    ]),
    h('div', { class: 'dc-stage' }, [h('figure', { class: 'dc-figure' }, svg), readout]),
    h('div', { class: 'dc-controls' }, [
      another,
      h('label', { class: 'dc-seed' }, [h('span', {}, 'Run number'), seedInput]),
      h('label', { class: 'dc-check' }, [noHiggs, h('span', {}, c.off)]),
    ]),
    why, enough, reported, table, omitted,
  ]);
  host.body.append(root);

  const fact = (name) => data.facts[name];
  const row = (label, name) => h('li', {}, [`${label}: ${fact(name).display}. `, h('q', {}, fact(name).quote), ` (${fact(name).locator}) `, link(fact(name).sources[0], 'paper')]);
  const tailWords = 'The significance is the exact Poisson tail for a counting experiment with a known background: p = P(N \u2265 n | b), Z = the one-sided Gaussian equivalent. ';
  if (key === 'higgs') {
    const observation = data.stages.find((stage) => stage.id === 'atlas-all');
    host.method.append(
      h('p', {}, 'Sourced inputs, all from the 2012 ATLAS observation paper:'),
      h('ul', {}, [
        row('Signal expected in the window, four muons', 'signal_4mu'), row('two electrons and two muons', 'signal_2e2mu'), row('four electrons', 'signal_4e'),
        row('ZZ background, four muons', 'zz_4mu'), row('two and two', 'zz_2e2mu'), row('four electrons', 'zz_4e'),
        row('Z+jets and top background, four muons', 'zjets_4mu'), row('two and two', 'zjets_2e2mu'), row('four electrons', 'zjets_4e'),
        row('Data, 2011', 'lumi_7tev'), row('Data, 2012', 'lumi_8tev'), row('Window half-width', 'window_half'),
        row('Higgs mass', 'higgs_mass'), row('Mass resolution, four muons', 'resolution_4mu'),
        row('two electrons then two muons', 'resolution_2e2mu'), row('two muons then two electrons', 'resolution_2mu2e'), row('four electrons', 'resolution_4e'),
        h('li', {}, [`Significance allowing for the look-elsewhere effect: ${observation.global_sigma} \u03c3. `, h('q', {}, observation.global_quote),
          ' (arXiv:1207.7214, section 9) ', link(observation.sources[0], 'paper')]),
      ]),
      h('p', {}, `Added up: ${p.signalInWindow.toFixed(2)} signal and ${p.backgroundInWindow.toFixed(2)} background events expected in the window for ${lumiText(p.lumi)} fb\u207b\u00b9. `
        + `Our assumptions: both grow in step with the data; the background is flat from ${p.lo} to ${p.hi} GeV; the signal is a Gaussian of width ${p.sigma.toFixed(1)} GeV `
        + `(the printed resolutions weighted by expected signal) about ${p.mass.toFixed(1)} GeV; ${(100 * p.inside).toFixed(0)}% of it falls in the window.`),
      h('p', {}, [tailWords + 'The \u201ctypical run\u201d uses the large-sample form Z\u00b2 = 2[(s+b) ln(1+s/b) \u2212 s], equation 97 of ',
        h('a', { href: 'https://arxiv.org/abs/1007.1727', target: '_blank', rel: 'noopener noreferrer' }, 'Cowan, Cranmer, Gross and Vitells'), '.']),
      h('p', {}, `As a check of how much counting loses: the paper\u2019s own table has ${p.observed} observed events where ${p.backgroundInWindow.toFixed(2)} background are expected. `
        + `This page\u2019s counting formula would give ${zText(significance(p.observed, p.backgroundInWindow))} \u03c3; ATLAS, fitting the shapes, reported ${data.stages.find((stage) => stage.id === 'atlas-4l').sigma.toFixed(1)} \u03c3.`),
    );
  } else {
    const quoted = (label, text, where, source) => h('li', {}, [`${label} `, h('q', {}, text), ` (${where}) `, link(source, 'paper')]);
    host.method.append(
      h('p', {}, 'Sourced inputs of the toy, from scans of the 1983 journal pages:'),
      h('ul', {}, Object.keys(data.facts).map((name) => row({ signal: 'Signal the paper expected', observed: 'Events seen',
        background: key === 'w' ? 'Background, central calorimeter' : 'Background', background_forward: 'Background, forward detectors', lumi: 'Data', peak: `${c.name} mass`, spread: 'Spread of the masses' }[name], name))),
      h('p', {}, `Our assumptions: signal and background grow in step with the data; the background is flat from ${p.lo} to ${p.hi} GeV; `
        + `${(100 * p.inside).toFixed(0)}% of the signal made falls in the window, ${p.window[0]}\u2013${p.window[1]} GeV. ${tailWords}`),
      h('p', {}, 'Behind the table of what was published:'),
      h('ul', {}, data.stages.flatMap((stage) => [
        quoted(`${stage.experiment}, the events:`, stage.quote, stage.locator, stage.sources[0]),
        quoted(`${stage.experiment}, the data:`, stage.lumi_quote, stage.locator.split(', ')[0], stage.sources[0]),
        quoted(`${stage.experiment}, the background:`, stage.background_quote, stage.locator.split(', ')[0], stage.sources[0]),
        quoted(`${stage.experiment}, the result:`, stage.result_quote, stage.locator.split(', ')[0], stage.sources[0]),
        ...(stage.caveat ? [quoted(`${stage.experiment}, its own caution:`, stage.caveat_quote, stage.locator.split(', ')[0], stage.sources[0])] : []),
        quoted(`${stage.experiment}, the value of each event, from the table`, stage.values_quote, stage.values_locator, stage.sources[0]),
      ])),
    );
  }

  host.setExporter(() => ({
    figures: [svg],
    notes: [
      `Made-up events from a simple model, not data. Run ${seed}${higgs ? '' : `, ${c.name} switched off`}, ${lumiText(lumi)} ${c.unit}.`,
      key === 'higgs' ? 'Expected numbers from the four-lepton table of ATLAS, arXiv:1207.7214; the shapes are assumptions.'
        : 'Numbers from the UA2 paper, Phys. Lett. B (1983); the shapes are assumptions.',
    ],
  }));

  const onMotion = () => { stop(); playLabel(); };
  const onNarrow = () => { layout(); shown = Infinity; draw(); };
  motion.addEventListener('change', onMotion);
  narrow.addEventListener('change', onNarrow);
  layout();
  drawTable();
  draw();
  remember();

  return {
    update(next) {
      const said = JSON.stringify(next.discovery ?? null);
      if (said === address) return; // only the year moved
      address = said;
      const want = {
        seed: seedOf(next.discovery?.seed ?? seed), lumi: next.discovery?.lumi ?? lumi, higgs: next.discovery?.higgs ?? higgs,
      };
      if (want.seed === seed && want.higgs === higgs && Math.abs(want.lumi - lumi) < 0.05) return;
      stop();
      seed = want.seed; higgs = want.higgs; lumi = want.lumi;
      redraw();
    },
    destroy() {
      destroyed = true;
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(urlTimer);
      motion.removeEventListener('change', onMotion);
      narrow.removeEventListener('change', onNarrow);
    },
  };
}
