// discovery.js — /atlas/view/discovery/higgs: watch a discovery grow. MADE-UP four-lepton events
// fill a mass histogram as "data collected" rises, and the page says how many standard deviations
// the window's count is above the expected background. The arithmetic is discovery-model.js's; the
// numbers it starts from, and the significances the experiments really reported, are sourced in
// models/discovery-higgs.json. SVG and HTML only.

import * as state from '../state.js';
import {
  BIN_GEV, DEFAULT_SEED, FIVE, LUMI_MAX, MASS_HI, MASS_LO, SEED_MAX, expectedBackground, firstReaches, lumiText,
  makeRun, parameters, poissonTail, seedOf, snapshot, typicalLumi, zText,
} from './discovery-model.js';

const CSS_HREF = '/atlas/discovery.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PLAY_MS = 30000;                              // the whole slider, when playing
const STEPS = [0, 1, 2.5, 5, 10.6, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100]; // reduced motion
const TABLE_AT = [1, 5, 10.6, 25, 50, 100];
const REPORT_COLUMNS = ['Experiment', 'Data', 'What', 'Reported (\u03c3)', 'Expected for a Higgs (\u03c3)', 'Source'];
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

const oneIn = (p) => (p >= 0.5 ? 'about an even chance or more' : p > 0.01 ? `about 1 in ${Math.round(1 / p)}`
  : `about 1 in ${Number((1 / p).toPrecision(2)).toLocaleString('en-US')}`);
const events = (n) => `${n} event${n === 1 ? '' : 's'}`;

export async function mount(ctx) {
  const { host, loader } = ctx;
  if (ctx.arg !== 'higgs') {
    host.fail(`There is no discovery called \u201c${ctx.arg}\u201d to watch.`);
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getDiscovery(), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const p = parameters(data.facts);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const typical = typicalLumi(p);
  let seed = seedOf(ctx.discovery?.seed ?? DEFAULT_SEED);
  let lumi = ctx.discovery?.lumi ?? 0;
  let higgs = ctx.discovery?.higgs ?? true;
  let run = makeRun(p, seed, { higgs });
  let first = firstReaches(p, run);
  let frame = 0;
  let urlTimer = 0;
  let shown = 0;       // events drawn last time, so that only new ones fall
  let destroyed = false;
  // The address as this view last wrote or read it: only a different one (a link, Back) moves the toy.
  let address = JSON.stringify(ctx.discovery ?? null);

  host.setTitle('Watch a discovery grow');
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
  const slider = h('input', { type: 'range', id: 'dc-lumi', min: '0', max: String(LUMI_MAX * 10), step: '1' });
  const sliderText = h('span', { class: 'dc-num', id: 'dc-lumi-text' });
  slider.addEventListener('input', () => { stop(); setLumi(Number(slider.value) / 10); });
  const paper = button('dc-paper', `As in the 2012 paper (${lumiText(p.lumi)} fb\u207b\u00b9)`, () => { stop(); setLumi(p.lumi, { speak: true }); });
  const restart = button('dc-restart', 'Start again', () => { stop(); setLumi(0, { speak: true }); });
  const another = button('dc-another', 'Another run', () => { setSeed(seed >= SEED_MAX ? 1 : seed + 1); });
  const seedInput = h('input', { type: 'number', id: 'dc-seed', min: '1', max: String(SEED_MAX), step: '1', inputmode: 'numeric' });
  seedInput.addEventListener('change', () => setSeed(seedOf(seedInput.value)));
  const noHiggs = h('input', { type: 'checkbox', id: 'dc-nohiggs' });
  noHiggs.addEventListener('change', () => { higgs = !noHiggs.checked; redraw(); host.announce(higgs ? 'Higgs signal switched on.' : 'No Higgs: background events only.'); });

  // ------------------------------------------------------------------ the figure
  // A phone gets a narrower drawing, so that its words stay readable.
  const narrow = window.matchMedia('(max-width: 600px)');
  let W = 640;
  let H = 360;
  const x = (mass) => L + ((W - L - R) * (mass - MASS_LO)) / (MASS_HI - MASS_LO);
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
      ...[100, 110, 120, 130, 140, 150, 160].flatMap((m) => [
        s('line', { class: 'dc-axis', x1: x(m), x2: x(m), y1: H - B, y2: H - B + 5 }),
        s('text', { class: 'dc-tick', x: x(m), y: H - B + 20, 'text-anchor': m === MASS_HI ? 'end' : 'middle' }, String(m))]),
      s('text', { class: 'dc-small', x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle' }, `Four-lepton mass (GeV); shaded: the window`),
      s('text', { class: 'dc-small', x: 12, y: (T + H - B) / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${(T + H - B) / 2})` }, `Events per ${BIN_GEV} GeV`),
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
      h('div', {}, [h('dt', {}, 'Events so far, all masses'), total]),
      h('div', {}, [h('dt', {}, `Events in the window, ${p.window[0]}\u2013${p.window[1]} GeV`), inside]),
      h('div', {}, [h('dt', {}, 'Expected there from background alone'), background]),
    ]),
    zOut, gauge, gaugeScale, chance, firstLine,
    h('p', { class: 'dc-formula', id: 'dc-formula' }, 'How this significance is worked out: suppose there were no Higgs, only background, and that we knew exactly how much to expect. '
      + 'We count the events in the window and add up the chance (Poisson) of seeing as many '
      + 'as this or more, and say how many standard deviations out on a bell curve has the same chance, on one side. '
      + 'Five standard deviations is a chance of about 1 in 3.5 million. If background alone would do as well at least half the time, we write 0.'),
  ]);

  const sized = (n) => Number(n.toFixed(n < 10 ? 2 : 1)).toLocaleString('en-US');

  function draw() {
    const now = snapshot(p, run, lumi);
    const perBin = expectedBackground(p, lumi) * (BIN_GEV / (p.window[1] - p.window[0]));
    const max = Math.max(5, ...now.bins, Math.ceil(perBin * 1.6));
    const tick = max <= 6 ? 1 : max <= 12 ? 2 : max <= 30 ? 5 : 10;
    const top = Math.ceil(max / tick) * tick;
    const y = (n) => H - B - ((H - B - T - 8) * n) / top;
    grid.replaceChildren();
    for (let n = 0; n <= top; n += tick) {
      grid.append(s('line', { class: 'dc-grid', x1: L, x2: W - R, y1: y(n), y2: y(n) }),
        s('text', { class: 'dc-tick', x: L - 6, y: y(n) + 4, 'text-anchor': 'end' }, String(n)));
    }
    const width = x(MASS_LO + BIN_GEV) - x(MASS_LO);
    bars.replaceChildren(...now.bins.map((n, i) => s('rect', {
      class: 'dc-bar', 'data-bin': String(i), 'data-count': String(n),
      x: x(MASS_LO + i * BIN_GEV) + 1, width: width - 2, y: y(n), height: H - B - y(n),
    })));
    // The newest events drop into their columns (not with reduced motion, and not on a jump).
    falls.replaceChildren();
    if (!motion.matches && now.total > shown && now.total - shown <= 6) {
      for (const event of run.slice(shown, now.total)) {
        const bin = Math.floor((event.mass - MASS_LO) / BIN_GEV);
        if (bin < 0 || bin >= now.bins.length) continue;
        const dot = s('circle', { class: 'dc-dot', cx: x(MASS_LO + (bin + 0.5) * BIN_GEV), cy: y(now.bins[bin]), r: 4 });
        dot.style.setProperty('--from', `${T - y(now.bins[bin])}px`);
        falls.append(dot);
      }
    }
    shown = now.total;
    expected.setAttribute('y1', String(y(perBin)));
    expected.setAttribute('y2', String(y(perBin)));
    stamp.textContent = `MADE-UP EVENTS, run ${seed}${higgs ? '' : ', Higgs switched off'}`;
    amount.textContent = `Data collected: ${lumiText(lumi)} fb\u207b\u00b9; in the window: ${zText(now.z)} \u03c3`;
    title.textContent = `Made-up four-lepton events, run ${seed}, after ${lumiText(lumi)} inverse femtobarns`;
    const sentence = `${events(now.window)} in the window where ${sized(now.background)} are expected from background alone: ${zText(now.z)} standard deviations.`;
    desc.textContent = `A histogram of ${events(now.total)} between ${MASS_LO} and ${MASS_HI} GeV; the dashed line is the expected background. ${sentence}`;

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
      ? `This run first passed five standard deviations at ${lumiText(first)} fb\u207b\u00b9${now.z < FIVE ? ', then fell back: chance goes both ways' : ''}.`
      : 'This run has not passed five standard deviations yet.';
    firstLine.dataset.first = atFirst ? String(first) : '';

    slider.value = String(Math.round(lumi * 10));
    slider.setAttribute('aria-valuetext', `${lumiText(lumi)} inverse femtobarns, ${zText(now.z)} standard deviations`);
    sliderText.textContent = `${lumiText(lumi)} fb\u207b\u00b9`;
    seedInput.value = String(seed);
    noHiggs.checked = !higgs;
    playLabel();
    host.exportChanged();
    return now;
  }

  function playLabel() {
    play.textContent = motion.matches ? 'Next step' : frame ? 'Pause' : 'Play';
    intro.textContent = `Press ${motion.matches ? 'Next step' : 'Play'}, or drag \u201cData collected\u201d. At first the bump near 126 GeV looks like any other bump chance makes. `
      + 'Then switch the Higgs off, or try another run.';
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
    lumi = Math.min(LUMI_MAX, Math.max(0, next));
    if (lumi < before) shown = Infinity; // nothing falls when going back
    const now = draw();
    if (speak) host.announce(`${lumiText(lumi)} inverse femtobarns: ${events(now.window)} in the window, ${zText(now.z)} standard deviations.`);
    else if (first !== null && before < first && lumi >= first) host.announce(`Five standard deviations passed at ${lumiText(first)} inverse femtobarns.`);
    remember();
  }

  function step() {
    setLumi(lumi >= LUMI_MAX ? 0 : STEPS.find((v) => v > lumi + 1e-9) ?? LUMI_MAX, { speak: true });
  }

  function start() {
    if (lumi >= LUMI_MAX) setLumi(0);
    let last = null;
    let exact = lumi;
    const tick = (now) => {
      // Slow at the start, where the first events matter, faster later.
      if (last !== null) exact = Math.min(LUMI_MAX, exact + ((now - last) / PLAY_MS) * LUMI_MAX * (0.35 + exact / 77));
      last = now;
      frame = exact < LUMI_MAX ? window.requestAnimationFrame(tick) : 0;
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
    h('thead', {}, h('tr', {}, ['Data (fb\u207b\u00b9)', 'All events', 'In window', 'Expected background', '\u03c3']
      .map((words) => h('th', { scope: 'col' }, words)))),
    tbody,
  ]));
  function drawTable() {
    tbody.replaceChildren(...TABLE_AT.map((at) => {
      const row = snapshot(p, run, at);
      return h('tr', {}, [h('th', { scope: 'row' }, `${at}${at === p.lumi ? ' (paper)' : ''}`),
        ...[row.total, row.window, sized(row.background), zText(row.z)].map((v) => h('td', {}, String(v)))]);
    }));
  }

  // ------------------------------------------------------------------ what was really reported
  const dash = '\u2013';
  const reported = h('section', { class: 'dc-real', 'aria-labelledby': 'dc-real-head' }, [
    h('h3', { id: 'dc-real-head' }, 'Reported by the experiments (real results, not this toy)'),
    h('p', {}, 'These are the significances ATLAS and CMS published. They come from the experiments\u2019 own analyses of real collisions, '
      + 'which fit the shapes of the mass distributions; none of them was worked out by this page.'),
    h('div', { class: 'dc-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'dc-real-head' }, h('table', { class: 'dc-table', id: 'dc-reported', role: 'table' }, [
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, REPORT_COLUMNS
        .map((words) => h('th', { scope: 'col', role: 'columnheader' }, words)))),
      h('tbody', { role: 'rowgroup' }, data.stages.map((row) => h('tr', { role: 'row' }, [
        h('th', { scope: 'row', role: 'rowheader' }, row.experiment),
        ...[row.when, row.what, row.sigma.toFixed(1), row.expected ? row.expected.toFixed(1) : dash,
          link(row.sources[0], row.sources[0].includes('atlas') ? 'ATLAS paper, 2012' : 'CMS paper, 2012')]
          .map((value, i) => h('td', { role: 'cell', 'data-label': REPORT_COLUMNS[i + 1] }, value)),
      ]))),
    ])),
    h('p', { class: 'dc-note' }, `The 2011 values are as the ATLAS paper prints them for both experiments. In these papers neither experiment\u2019s four-lepton result reached five on its own: the discovery combined several channels. The four-lepton and combined values are local: each is for a bump at that one mass, before allowing for the look-elsewhere effect described below. A dash means that the paper prints no expected value for that number. For its combined result ATLAS prints 4.9 expected beside 6.0 observed; uncertainties in the energy scale and resolution then bring the observed value to 5.9.`),
  ]);

  const why = h('section', { class: 'dc-why', 'aria-labelledby': 'dc-why-head' }, [
    h('h3', { id: 'dc-why-head' }, 'Why five sigma takes data'),
    h('p', {}, 'The signal events add up in step with the data. The chance bumps of the background also grow, but more slowly (like the square root). '
      + 'So the significance creeps up like the square root of the data: four times the data roughly doubles it.'),
    h('p', { id: 'dc-typical' }, `In this toy a typical run reaches five at about ${Math.round(typical)} fb\u207b\u00b9, about ${(typical / p.lumi).toFixed(0)} times `
      + `the ${lumiText(p.lumi)} fb\u207b\u00b9 behind the four-lepton table of the 2012 ATLAS paper it copies. Some runs get there much sooner, some much later.`),
    h('p', { class: 'dc-note' }, 'fb\u207b\u00b9 (inverse femtobarn) measures how much data has been collected: twice as many means about twice as many collisions.'),
  ]);

  const observation = data.stages.find((row) => row.id === 'atlas-all');

  const omitted = h('section', { class: 'dc-left', 'aria-labelledby': 'dc-left-head' }, [
    h('h3', { id: 'dc-left-head' }, 'What this leaves out'),
    h('ul', {}, [
      'One channel only (two Z bosons decaying to four electrons or muons). The discovery combined several channels, which is how ATLAS and CMS reached five.',
      'Counting in one window. The real analyses fit the shape of the mass distribution, separately for each mix of electrons and muons, so they do better than counting.',
      `The look-elsewhere effect. A bump could turn up at any mass, so a chance bump somewhere is more likely than one at a mass chosen beforehand. ATLAS reports ${observation.sigma.toFixed(1)} \u03c3 at its mass and about ${observation.global_sigma.toFixed(1)} \u03c3 allowing for that, over masses from 110 to 600 GeV.`,
      'The window and the mass here are chosen knowing where the answer is.',
      'Systematic uncertainties: the expected background is treated as exactly known. It is not.',
      'Looking after every new event, as this page does, gives chance more tries at a high number. A real analysis fixes its plan before looking.',
      'The background is drawn flat from 100 to 160 GeV. Real backgrounds have shapes; only the number expected in the window is from the paper.',
      'One Gaussian shape for the signal. Real resolutions differ between electrons and muons, and have tails.',
      'The two collision energies of 2011 and 2012 are mixed into one rate per amount of data.',
      'Real events are not drawn from a formula: each is picked out of an enormous number of collisions and reconstructed from the tracks and energy its particles leave.',
    ].map((words) => h('li', {}, words))),
  ]);

  const root = h('div', { class: 'dc-page' }, [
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
      h('label', { class: 'dc-check' }, [noHiggs, h('span', {}, 'No Higgs (background only)')]),
    ]),
    why, reported, table, omitted,
  ]);
  host.body.append(root);

  const fact = (key) => data.facts[key];
  const row = (words, key) => h('li', {}, [`${words}: ${fact(key).display}. `, h('q', {}, fact(key).quote), ` (${fact(key).locator}) `, link(fact(key).sources[0], 'paper')]);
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
      + `Our assumptions: both grow in step with the data; the background is flat from ${MASS_LO} to ${MASS_HI} GeV; the signal is a Gaussian of width ${p.sigma.toFixed(1)} GeV `
      + `(the printed resolutions weighted by expected signal) about ${p.mass.toFixed(1)} GeV; ${(100 * p.inside).toFixed(0)}% of it falls in the window.`),
    h('p', {}, ['The significance is the exact Poisson tail for a counting experiment with a known background: p = P(N \u2265 n | b), Z = the one-sided Gaussian equivalent. '
      + 'The \u201ctypical run\u201d uses the large-sample form Z\u00b2 = 2[(s+b) ln(1+s/b) \u2212 s], equation 97 of ',
    h('a', { href: 'https://arxiv.org/abs/1007.1727', target: '_blank', rel: 'noopener noreferrer' }, 'Cowan, Cranmer, Gross and Vitells'), '.']),
    h('p', {}, `As a check of how much counting loses: the paper\u2019s own table has ${p.observed} observed events where ${p.backgroundInWindow.toFixed(2)} background are expected. `
      + `This page\u2019s counting formula would give ${zText(snapshotOfPaper())} \u03c3; ATLAS, fitting the shapes, reported ${data.stages.find((s_) => s_.id === 'atlas-4l').sigma.toFixed(1)} \u03c3.`),
  );

  function snapshotOfPaper() {
    const events_ = Array.from({ length: p.observed }, () => ({ at: 0, mass: p.mass }));
    return snapshot(p, events_, p.lumi).z;
  }

  host.setExporter(() => ({
    figures: [svg],
    notes: [
      `Made-up events from a simple model, not data. Run ${seed}${higgs ? '' : ', Higgs switched off'}, ${lumiText(lumi)} fb\u207b\u00b9.`,
      'Expected numbers from the four-lepton table of ATLAS, arXiv:1207.7214; the shapes are assumptions.',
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
