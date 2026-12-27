// discovery-published.js — /atlas/view/discovery/{top,oscillation}: watch a discovery grow, checkpoint
// by checkpoint. Every number is one a paper prints (models/discovery-<key>.json): nothing is drawn at
// random, and nothing is drawn between checkpoints. discovery.js hands over its DOM helpers and the
// chooser; the words for the numbers are discovery-published-model.js's. SVG and HTML only.

import * as state from '../state.js';
import { assumedMass, chanceText, dataText, padded, quotesOf, readerNote, sigmaText, stepOf, totalError, unitText, valueText } from './discovery-published-model.js';

const PLAY_MS = 3500;                                 // on each checkpoint, when playing
const STRANDS = {
  atmospheric: 'neutrinos made by cosmic rays in the air',
  solar: 'neutrinos from the Sun',
  laboratory: 'neutrinos from reactors and accelerator beams',
};

export async function mount(ctx, { h, s, styles, chooser }) {
  const { host, loader, arg: key } = ctx;
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getDiscovery(key), loader.getSources(), styles()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const top = key === 'top';
  const { stages, facts } = data;
  const count = stages.length;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = window.matchMedia('(max-width: 600px)');
  let step = stepOf(ctx.discovery?.step, count);
  let timer = 0;
  let address = JSON.stringify(ctx.discovery ?? null);
  const name = top ? 'the top quark' : 'neutrino oscillation';

  host.setTitle(`Watch a discovery grow: ${name}`);
  host.setSubtitle(h('span', { class: 'dc-published-note', id: 'dc-published-note' }, 'Published results only. Nothing on this page is made up.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : null;
  };
  const said = (stage) => `${stage.experiment}, ${stage.when}`;

  // ------------------------------------------------------------------ controls
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn dc-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };
  const play = button('dc-play', 'Play', () => (timer ? stop() : start()));
  const back = button('dc-back', 'Earlier', () => { stop(); go(step - 1, { speak: true }); });
  const next = button('dc-next', 'Later', () => { stop(); go(step + 1, { speak: true }); });
  const slider = h('input', { type: 'range', id: 'dc-step', min: '1', max: String(count), step: '1' });
  const sliderText = h('span', { class: 'dc-num', id: 'dc-step-text' });
  slider.addEventListener('input', () => { stop(); go(Number(slider.value)); });

  // ------------------------------------------------------------------ the checkpoint in words
  const now = h('section', { class: 'dc-now', id: 'dc-now', 'aria-label': 'The checkpoint shown' });
  const fact = (label, value, id) => h('div', {}, [h('dt', {}, label), h('dd', { id, class: 'dc-num' }, value)]);

  function drawNow(stage) {
    const rows = [fact('Data used', dataText(stage), 'dc-data')];
    if (stage.events != null) rows.push(fact('Candidate events', String(stage.events), 'dc-candidates'));
    if (stage.probability != null) rows.push(fact('Chance from background alone, as stated', chanceText(stage.probability), 'dc-probability'));
    if (stage.cross_section_pb) rows.push(fact(`Production rate (pb, at ${stage.energy_tev} TeV${assumedMass(stage) && `, ${assumedMass(stage)}`})`, valueText(stage.cross_section_pb), 'dc-rate'));
    if (stage.mass_gev) rows.push(fact('Mass (GeV)', valueText(stage.mass_gev), 'dc-mass'));
    for (const value of stage.measured ?? []) {
      rows.push(fact(`${value.label}${value.unit ? ` (${unitText(value.unit)})` : ''}`, valueText(value), `dc-${value.name}`));
    }
    const gauge = top && stage.sigma != null ? [h('div', { class: `dc-gauge${stage.sigma >= 5 ? ' dc-passed' : ''}`, 'aria-hidden': 'true' }, [
      h('span', { class: 'dc-fill', style: `width:${(100 * stage.sigma) / 7}%` }), h('span', { class: 'dc-five', style: `left:${500 / 7}%` })]),
    h('p', { class: 'dc-scale', 'aria-hidden': 'true' }, [h('span', { style: 'left:0' }, '0'), h('span', { style: `left:${500 / 7}%` }, '5 \u03c3')])] : [];
    const note = readerNote(stage.note);
    now.replaceChildren(
      h('h3', { id: 'dc-now-head' }, stage.what),
      h('p', { class: 'dc-who' }, `${said(stage)}${stage.strand ? ` \u00b7 ${stage.strand}: ${STRANDS[stage.strand]}` : ''}. `),
      h('p', { class: 'dc-z', id: 'dc-z' }, stage.sigma == null ? 'No significance stated here'
        : [h('strong', {}, sigmaText(stage)), ' significance, as published']),
      ...gauge,
      h('dl', {}, rows),
      ...(note ? [h('p', { class: 'dc-note', id: 'dc-stage-note' }, note)] : []),
      h('p', { class: 'dc-note' }, link(stage.sources[0], 'The paper')),
    );
  }

  // ------------------------------------------------------------------ the figures
  const figures = [];
  function figure(id, label, redraw, wide = 640) {
    const title = s('title', { id: `${id}-title` });
    const body = s('g', {});
    const svg = s('svg', { class: 'dc-svg', id, role: 'img', 'aria-labelledby': `${id}-title`, 'data-export-figure': '' }, [title, body]);
    figures.push({ svg, draw: () => {
      const W = narrow.matches ? 360 : wide;
      const { height, parts, words } = redraw(W);
      svg.setAttribute('viewBox', `0 0 ${W} ${height}`);
      body.replaceChildren(...parts);
      title.textContent = `${label}. ${words}`;
    } });
    return h('figure', { class: 'dc-figure' }, svg);
  }
  const text = (x, y, words, attrs = {}) => s('text', { class: 'dc-small', x, y, ...attrs }, words);
  const whisker = (x1, x2, y, cls = 'dc-error') => [s('line', { class: cls, x1, x2, y1: y, y2: y }),
    s('line', { class: cls, x1, x2: x1, y1: y - 5, y2: y + 5 }), s('line', { class: cls, x1: x2, x2, y1: y - 5, y2: y + 5 })];

  // Top: what was counted at this checkpoint beside the background expected, on one scale for all.
  const most = Math.max(...stages.flatMap((stage) => (stage.counts ?? []).map((c) => Math.max(c.observed, c.background + (c.background_error ?? c.background_plus)))), 1);
  const countsFigure = () => figure('dc-counts', 'Counted and expected background at this checkpoint', (W) => {
    const stage = stages[step - 1];
    const x = (n) => 8 + ((W - 60) * n) / most;
    const parts = [text(8, 16, `${stage.experiment}, ${stage.when}${narrow.matches || !stage.counts ? '' : ': seen and expected without top'}`, { class: 'dc-stamp dc-real-stamp' })];
    const rows = stage.counts ?? [];
    rows.forEach((c, i) => {
      const y = 28 + i * 62;
      const plus = c.background_error ?? c.background_plus;
      const less = c.background_error ?? c.background_minus;
      // The backgrounds of these papers are printed with at least one decimal ("8.0 ± 1.0").
      const one = (n) => padded(n, 1);
      const error = plus === less ? `\u00b1 ${one(plus)}` : `+${one(plus)} \u2212${one(less)}`;
      parts.push(text(8, y + 10, `${c.label}: ${c.observed} seen, ${one(c.background)} ${error} expected`),
        s('rect', { class: 'dc-bar', 'data-observed': c.observed, x: 8, y: y + 16, width: x(c.observed) - 8, height: 16 }),
        s('rect', { class: 'dc-expect', 'data-background': c.background, x: 8, y: y + 34, width: x(c.background) - 8, height: 14 }),
        ...whisker(x(Math.max(0, c.background - less)), x(c.background + plus), y + 41));
    });
    if (!rows.length) parts.push(text(8, 46, 'No count beside a background is listed here for this paper.'));
    return { height: rows.length ? 30 + rows.length * 62 : 64, parts,
      words: rows.map((c) => `${c.label}: ${c.observed} seen, ${c.background} expected from background`).join('; ') || 'No count is listed here.' };
  });

  // A value at every checkpoint up to the one shown, with its error bars. Nothing joins them.
  const series = (id, label, field, lo, hi, tick) => figure(id, label, (W) => {
    const H = 210;
    const x = (i) => 46 + ((W - 56) * (i + 0.5)) / count;
    const y = (v) => H - 34 - ((H - 64) * (v - lo)) / (hi - lo);
    const parts = [text(8, 16, label, { class: 'dc-stamp dc-real-stamp' })];
    for (let v = lo; v <= hi; v += tick) {
      parts.push(s('line', { class: 'dc-grid', x1: 46, x2: W - 10, y1: y(v), y2: y(v) }), text(40, y(v) + 4, String(v), { 'text-anchor': 'end' }));
    }
    const words = [];
    stages.forEach((stage, i) => {
      parts.push(text(x(i), H - 18, `\u2019${stage.date.slice(2, 4)}`, { 'text-anchor': 'middle' }),
        text(x(i), H - 4, stage.experiment === 'CDF and D0' ? 'both' : stage.experiment, { 'text-anchor': 'middle' }));
      const v = stage[field];
      if (i >= step || !v) return;
      const total = totalError(v);
      const second = stage.energy_tev === 1.96;
      parts.push(s('line', { class: 'dc-total', x1: x(i), x2: x(i), y1: y(v.value + total.plus), y2: y(v.value - total.minus) }),
        s('line', { class: 'dc-error dc-stat', x1: x(i), x2: x(i), y1: y(v.value + v.plus), y2: y(v.value - v.minus) }),
        s('circle', { class: `dc-mark${second ? ' dc-hollow' : ''}${i === step - 1 ? ' dc-current' : ''}`, cx: x(i), cy: y(v.value), r: i === step - 1 ? 7 : 5 }));
      words.push(`${said(stage)}: ${valueText(v)}`);
    });
    return { height: H, parts, words: words.join('; ') || 'Nothing measured yet.' };
  }, 500);

  // Oscillation: the counts of the 1998 paper, from below and from above, beside no oscillation.
  function upDownFigure() {
    return figure('dc-updown', 'Up-going and down-going events in Super-Kamiokande, first 414 days, beside the simulation without oscillation', (W) => {
      const max = 200;
      const x = (n) => 90 + ((W - 136) * n) / max;
      const parts = [text(8, 16, 'Super-Kamiokande, 414 days (1998)', { class: 'dc-stamp dc-real-stamp' }),
        s('rect', { class: 'dc-bar', x: 8, y: 25, width: 14, height: 10 }), text(28, 34, 'data'),
        s('rect', { class: 'dc-expect', x: 80, y: 25, width: 14, height: 10 }), text(100, 34, 'simulation, no oscillation')];
      const words = [];
      let y = 44;
      for (const [flavour, label] of [['mu', 'Muon-like events'], ['e', 'Electron-like events (the control)']]) {
        parts.push(text(8, y + 14, label, { class: 'dc-small dc-bold' }));
        y += 22;
        for (const [way, wayName] of [['up', 'from below'], ['down', 'from above']]) {
          const seen = facts[`${way}_${flavour}`].value;
          const sim = facts[`${way}_${flavour}_mc`].value;
          parts.push(text(8, y + 20, wayName),
            s('rect', { class: 'dc-bar', 'data-fact': `${way}_${flavour}`, x: 90, y, width: x(seen) - 90, height: 15 }), text(x(seen) + 5, y + 12, String(seen)),
            s('rect', { class: 'dc-expect', x: 90, y: y + 17, width: x(sim) - 90, height: 15 }), text(x(sim) + 5, y + 29, String(sim)));
          words.push(`${label} ${wayName}: ${seen} seen, ${sim} simulated`);
          y += 40;
        }
      }
      return { height: y + 4, parts, words: words.join('; ') };
    }, 500);
  }

  // Every significance up to the checkpoint shown. They are of different measurements: not joined.
  function significanceFigure() {
    return figure('dc-timeline', 'Significance stated at each checkpoint', (W) => {
      const H = 274;
      const x = (i) => 38 + ((W - 48) * (i + 0.5)) / count;
      const y = (v) => H - 62 - ((H - 96) * v) / 13;
      const mark = (strand, cx, cy, current) => {
        const r = current ? 8 : 6;
        const cls = `dc-mark${current ? ' dc-current' : ''}`;
        if (strand === 'solar') return s('rect', { class: cls, 'data-strand': strand, x: cx - r, y: cy - r, width: 2 * r, height: 2 * r });
        if (strand === 'laboratory') return s('path', { class: cls, 'data-strand': strand, d: `M${cx} ${cy - r - 1}L${cx + r + 1} ${cy + r}L${cx - r - 1} ${cy + r}Z` });
        return s('circle', { class: cls, 'data-strand': strand, cx, cy, r });
      };
      const parts = [text(8, 16, 'Significance as published (\u03c3); dashed: 5 \u03c3', { class: 'dc-stamp dc-real-stamp' })];
      for (let v = 0; v <= 12; v += 2) {
        parts.push(s('line', { class: 'dc-grid', x1: 38, x2: W - 10, y1: y(v), y2: y(v) }), text(32, y(v) + 4, String(v), { 'text-anchor': 'end' }));
      }
      parts.push(s('line', { class: 'dc-expected', x1: 38, x2: W - 10, y1: y(5), y2: y(5) }),
        text(8, H - 28, 'none'));
      const words = [];
      stages.forEach((stage, i) => {
        parts.push(text(x(i), H - 46, `\u2019${stage.date.slice(2, 4)}`, { 'text-anchor': 'middle' }));
        if (i >= step) return;
        const cy = stage.sigma == null ? H - 32 : y(stage.sigma);
        parts.push(mark(stage.strand, x(i), cy, i === step - 1));
        if (stage.sigma != null) parts.push(text(x(i), stage.sigma < 5 ? cy + 22 : cy - 12, `${stage.more_than ? '>' : ''}${stage.sigma}`, { 'text-anchor': 'middle' }));
        words.push(`${said(stage)}: ${sigmaText(stage)}`);
      });
      Object.keys(STRANDS).forEach((strand, i) => {
        const at = 14 + i * (narrow.matches ? 116 : 130);
        parts.push(mark(strand, at, H - 9, false), text(at + 12, H - 5, strand));
      });
      return { height: H, parts, words: words.join('; ') };
    });
  }

  // The asymmetry against exposure, for the checkpoints that print both.
  function asymmetryFigure() {
    return figure('dc-asymmetry', 'Up-down asymmetry of muon-like events against exposure', (W) => {
      const H = 210;
      const x = (kt) => 50 + ((W - 64) * kt) / 40;
      const y = (a) => 32 + ((H - 74) * -a) / 0.45;
      const parts = [text(8, 16, 'Up\u2212down asymmetry, muon-like', { class: 'dc-stamp dc-real-stamp' })];
      for (const a of [0, -0.1, -0.2, -0.3, -0.4]) {
        parts.push(s('line', { class: a ? 'dc-grid' : 'dc-expected', x1: 50, x2: W - 14, y1: y(a), y2: y(a) }), text(44, y(a) + 4, String(a).replace('-', '\u2212'), { 'text-anchor': 'end' }));
      }
      for (let kt = 0; kt <= 40; kt += 10) parts.push(text(x(kt), H - 22, String(kt), { 'text-anchor': 'middle' }));
      parts.push(text((50 + W) / 2, H - 4, 'Exposure (kt\u00b7yr); dashed: no difference', { 'text-anchor': 'middle' }));
      const words = [];
      stages.forEach((stage, i) => {
        const v = stage.measured?.find((m) => m.name === 'asymmetry');
        if (i >= step || !v || !stage.exposure) return;
        const at = x(stage.exposure.value);
        const total = totalError(v);
        parts.push(s('line', { class: 'dc-total', x1: at, x2: at, y1: y(v.value + total.plus), y2: y(v.value - total.minus) }),
          s('line', { class: 'dc-error dc-stat', x1: at, x2: at, y1: y(v.value + v.plus), y2: y(v.value - v.minus) }),
          s('circle', { class: `dc-mark${i === step - 1 ? ' dc-current' : ''}`, 'data-exposure': stage.exposure.value, cx: at, cy: y(v.value), r: i === step - 1 ? 7 : 5 }));
        words.push(`${stage.exposure.value} kt\u00b7yr: ${valueText(v)}`);
      });
      return { height: H, parts, words: words.join('; ') || 'No asymmetry published yet.' };
    }, 500);
  }

  // ------------------------------------------------------------------ every checkpoint, as a table
  const columns = top ? ['Data', 'Events', 'Significance', 'Mass (GeV)', 'Rate (pb)', 'What'] : ['Strand', 'Data', 'Significance', 'Measured', 'What'];
  const cells = (stage) => (top
    ? [dataText(stage), stage.events ?? '\u2013', sigmaText(stage), stage.mass_gev ? valueText(stage.mass_gev) : '\u2013',
      stage.cross_section_pb ? valueText(stage.cross_section_pb) : '\u2013', stage.what]
    : [stage.strand, dataText(stage), sigmaText(stage),
      stage.measured ? stage.measured.map((v) => `${v.label}: ${valueText(v)}`).join('; ') : '\u2013', stage.what]);
  const tbody = h('tbody', { role: 'rowgroup' });
  const table = h('section', { class: 'dc-real', 'aria-labelledby': 'dc-real-head' }, [
    h('h3', { id: 'dc-real-head' }, 'The checkpoints so far'),
    h('div', { class: 'dc-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'dc-real-head' }, h('table', { class: 'dc-table dc-cards', id: 'dc-reported', role: 'table' }, [
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ['When', ...columns].map((c) => h('th', { scope: 'col', role: 'columnheader' }, c)))),
      tbody,
    ])),
  ]);
  function drawTable() {
    tbody.replaceChildren(...stages.slice(0, step).map((stage, i) => h('tr', { role: 'row', 'aria-current': i === step - 1 ? 'step' : null }, [
      h('th', { scope: 'row', role: 'rowheader' }, said(stage)),
      ...cells(stage).map((value, j) => h('td', { role: 'cell', 'data-label': columns[j] }, String(value))),
    ])));
  }

  // ------------------------------------------------------------------ words
  const list = (id, head, lines) => h('section', { class: 'dc-left', 'aria-labelledby': id }, [
    h('h3', { id }, head), h('ul', {}, lines.map((line) => h('li', {}, line)))]);
  const intro = h('p', { class: 'dc-intro', id: 'dc-intro' }, top
    ? `Press Play, or step from checkpoint to checkpoint. CDF and D0, the two experiments at Fermilab\u2019s Tevatron, published the ${count} results shown here: first evidence, then the discovery, then a mass known better and better.`
    : `Press Play, or step from checkpoint to checkpoint. There is no bump to watch here: neutrinos that change flavour on the way show up as a shortfall of one flavour, or as another flavour appearing. The ${count} checkpoints follow three strands: neutrinos from cosmic rays, from the Sun, and from reactors and beams.`);
  const charts = top
    ? [h('div', { class: 'dc-stage' }, [countsFigure(), now]),
      h('div', { class: 'dc-pair' }, [series('dc-mass-chart', 'Top quark mass (GeV)', 'mass_gev', 140, 240, 20),
        series('dc-rate-chart', 'Pair production rate (pb)', 'cross_section_pb', 0, 25, 5)]),
      h('p', { class: 'dc-note' }, 'Thick bar: the first uncertainty the paper prints. Thin bar: that and the systematic one, added in quadrature by this page. A hollow mark was measured at 1.96 TeV. Checkpoints are evenly spaced, not to scale in time, and nothing is drawn between them.')]
    : [h('div', { class: 'dc-stage' }, [significanceFigure(), now]),
      h('h3', { class: 'dc-head' }, 'The 1998 evidence: fewer muon neutrinos from below'),
      h('p', {}, `Neutrinos from straight above travel about ${facts.path_down.value} km to the detector; those from straight below cross the Earth, about ${facts.path_up.value.toLocaleString('en-US')} km. `
        + `The May 1998 paper counts an event as up-going when cos \u0398 is below ${String(facts.cos_up_max.value).replace('-', '\u2212')}, down-going when it is above ${facts.cos_down_min.value} (\u0398 is the angle from straight overhead).`),
      h('div', { class: 'dc-pair' }, [upDownFigure(), asymmetryFigure()]),
      h('p', { class: 'dc-note' }, `The asymmetry is (up \u2212 down) / (up + down). For the muon-like events at ${facts.exposure.display.replace('kiloton-years', 'kt\u00b7yr')} the paper prints ${String(facts.asymmetry_mu.value).replace('-', '\u2212')} \u00b1 ${facts.asymmetry_mu_stat.value} (statistical). `
        + 'Thick bar: statistical; thin bar: statistical and systematic added in quadrature by this page. The 2005 paper gives up / down instead, so it is in the list, not on this chart.')];
  const left = top ? data.caveats : [
    'The significances are of different measurements by different experiments. They do not continue one another, and a later number is not a larger version of an earlier one.',
    'These are chosen checkpoints, not every result.',
    'The counts and the simulation without oscillation are the 1998 paper\u2019s; the simulation has its own uncertainty, not drawn.',
    'No curve is drawn between checkpoints.',
  ];

  const root = h('div', { class: 'dc-page dc-published' }, [
    chooser(key),
    intro,
    h('div', { class: 'dc-controls dc-run' }, [
      play, back, next,
      h('label', { class: 'dc-slider' }, [h('span', {}, 'Checkpoint'), slider, sliderText]),
    ]),
    ...charts,
    table,
    list('dc-left-head', 'What to keep in mind', left),
  ]);
  host.body.append(root);

  // ------------------------------------------------------------------ the quotes behind the numbers
  const quoted = (label, row) => h('li', {}, [`${label} `, ...quotesOf(row).flatMap(({ quote, locator }) => [h('q', {}, quote), ` (${locator}) `]), link(row.sources[0], 'paper')]);
  host.method.append(
    ...(data.quantity ? [h('p', {}, data.quantity)] : []),
    h('p', {}, 'Each checkpoint, with the sentences its numbers are taken from:'),
    h('ul', {}, stages.map((stage) => quoted(`${said(stage)}.`, stage))),
    ...(top ? [] : [h('p', {}, 'The counts, cuts and flight paths:'),
      h('ul', {}, Object.entries(facts).map(([id, row]) => quoted(`${id.replaceAll('_', ' ')}: ${row.display}.`, row)))]),
  );

  // ------------------------------------------------------------------ moving
  function draw() {
    const stage = stages[step - 1];
    for (const one of figures) one.draw();
    drawNow(stage);
    drawTable();
    slider.value = String(step);
    slider.setAttribute('aria-valuetext', `${step} of ${count}: ${said(stage)}`);
    sliderText.textContent = `${step} of ${count}`;
    back.disabled = step === 1;
    next.disabled = step === count;
    play.textContent = timer ? 'Pause' : 'Play';
    play.hidden = motion.matches; // reduced motion: Earlier and Later only
    host.exportChanged();
  }

  function remember() {
    address = JSON.stringify({ step });
    state.patchQuietly({ discovery: { step } });
  }

  function go(to, { speak = false } = {}) {
    step = Math.min(count, Math.max(1, to));
    draw();
    remember();
    if (speak) host.announce(`${said(stages[step - 1])}: ${stages[step - 1].what}. Significance ${sigmaText(stages[step - 1])}.`);
  }

  function start() {
    if (step === count) go(1);
    timer = window.setInterval(() => {
      if (step + 1 >= count) stop();
      go(step + 1, { speak: true });
    }, PLAY_MS);
    draw();
  }

  function stop() {
    if (!timer) return;
    window.clearInterval(timer);
    timer = 0;
    play.textContent = 'Play';
  }

  host.setExporter(() => ({
    figures: figures.map((one) => one.svg),
    notes: [
      `Published results, checkpoint ${step} of ${count}: ${said(stages[step - 1])}.`,
      'Nothing is made up; the sources are listed under Inputs and method.',
    ],
  }));

  const redraw = () => { stop(); draw(); };
  motion.addEventListener('change', redraw);
  narrow.addEventListener('change', redraw);
  draw();
  remember();

  return {
    update(to) {
      const asked = JSON.stringify(to.discovery ?? null);
      if (asked === address) return; // only the year moved
      address = asked;
      const want = stepOf(to.discovery?.step ?? step, count);
      if (want === step) return;
      stop();
      step = want;
      draw();
    },
    destroy() {
      window.clearInterval(timer);
      motion.removeEventListener('change', redraw);
      narrow.removeEventListener('change', redraw);
    },
  };
}
