// shaft.js — /atlas/view/shaft/<site-slug>: ride from the surface down to an underground
// laboratory, the rock growing overhead and the cosmic-ray muons through a hand counting down
// (models 4.2). SVG and HTML only. The arithmetic and the words are shaft-model.js's.

import * as state from '../state.js';
import { annotatePage } from '../glossary.js';
import { fluxText } from './underground-rows.js';
import {
  DEFAULT_SITE, HAND_AREA_CM2, RIDE_MS, SLIDER_STEPS, accessText, cageMetres, clampDepth, fluxAt, fluxPerDay,
  handRate, hasLift, metresText, pickerSites, placeName, rateSentence, ridePoints, rideSites, siteNotes, sliderDepth,
  sliderIndex, statusText, stopFrom, waypointPoints,
} from './shaft-model.js';

const CSS_HREF = '/atlas/model3d.css';
const SVG_NS = 'http://www.w3.org/2000/svg';

// The picture's box: the surface line, the foot of the rock column (the laboratory's depth)
// and the column's sides, in viewBox units.
const TOP = 92;
const FOOT = 462;
const LEFT = 66;
const RIGHT = 350;
const SHAFT_X = 118;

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

/** A round step giving at most six ticks over `max`. */
function tickStep(max) {
  const power = 10 ** Math.floor(Math.log10(max / 5));
  return power * ([1, 2, 5, 10].find((m) => max / (m * power) <= 6) ?? 10);
}

export async function mount(ctx) {
  const { host, loader, atlas } = ctx;
  const sites = rideSites(atlas);
  const slug = ctx.arg || DEFAULT_SITE;
  const site = sites.find((row) => row.slug === slug);
  if (!site) {
    host.fail(`The shaft ride has no laboratory called \u201c${slug}\u201d: it needs a sourced depth and muon flux.`);
    return null;
  }

  let bundle;
  let sources;
  let provenance;
  try {
    [bundle, sources, provenance] = await Promise.all([
      loader.getShaftRide(), loader.getSources(), loader.getProvenance(), styles()]);
  } catch (error) {
    host.fail(`The shaft ride could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const points = ridePoints(waypointPoints(bundle), site);
  // The waypoints carry their sources; the laboratory's are in its record's provenance.
  const cited = (p) => (p.site ? provenance[site.id]?.['/muon_flux']?.sources : p.quantity.sources) || [];
  const depthCited = provenance[site.id]?.['/depth_mwe']?.sources || [];
  const max = site.depthMwe;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let depth = clampDepth(ctx.shaftDepth ?? 0, site);
  let frame = 0;
  let urlTimer = 0;
  let destroyed = false;

  host.setTitle(`Ride down to ${site.name}`);
  host.setSubtitle(placeName(site.site));

  const yOf = (mwe) => TOP + ((FOOT - TOP) * mwe) / max;
  const sourceLinks = (ids) => (ids || []).map((id) => sources.byId?.[id]).filter((src) => src?.url)
    .map((src) => h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, src.title || src.url));

  // ------------------------------------------------------------------ controls
  const select = h('select', { id: 'sh-site' }, pickerSites(sites, site.slug)
    .map((row) => h('option', { value: row.slug, selected: row.slug === site.slug }, row.name)));
  select.addEventListener('change', () => {
    ctx.navigate({ entity: { type: 'view', slug: `shaft/${select.value}` }, shaftDepth: null });
  });

  const slider = h('input', { type: 'range', id: 'sh-depth', min: '0', max: String(SLIDER_STEPS), step: '1' });
  const depthText = h('span', { class: 'sh-depth-text' });
  slider.addEventListener('input', () => { stop(); setDepth(sliderDepth(Number(slider.value), points, max)); });
  slider.addEventListener('keydown', (event) => {
    if (event.key !== 'PageUp' && event.key !== 'PageDown') return;
    event.preventDefault();
    stop();
    setDepth(stopFrom(points, depth, event.key === 'PageUp' ? 1 : -1));
  });

  const ride = h('button', { type: 'button', class: 'text-btn sh-btn', id: 'sh-ride' });
  const rideLabel = () => {
    ride.textContent = motion.matches ? 'Go to the bottom' : (frame ? 'Pause' : 'Ride down');
    svg.classList.toggle('sh-riding', Boolean(frame)); // the dots move only while riding
  };
  const frameView = () => {
    if (!window.matchMedia('(max-width: 900px)').matches) return;
    // Only the view's own scroller: scrollIntoView would also push the page under its header.
    const scroller = reading.closest('.view-host');
    if (scroller) scroller.scrollTop += reading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 4;
  };
  ride.addEventListener('click', () => {
    if (frame) { stop(); return; }
    frameView();
    if (motion.matches) { setDepth(max); return; }
    start();
  });
  const onMotion = () => { stop(); rideLabel(); drawDots(); };
  motion.addEventListener('change', onMotion);

  const stops = points.map((point, n) => {
    const button = h('button', { type: 'button', class: 'text-btn sh-btn', id: `sh-stop-${n}` }, point.label);
    button.addEventListener('click', () => { stop(); frameView(); setDepth(point.mwe, { speak: true }); });
    return button;
  });

  // ------------------------------------------------------------------ the reading
  const reading = h('p', { class: 'sh-reading', id: 'sh-reading' });
  const status = h('p', { class: 'sh-status', id: 'sh-status' });
  const sourceLine = h('p', { class: 'sh-source', id: 'sh-source' });
  const fluxLine = h('p', { class: 'sh-flux', id: 'sh-flux' });
  // Three spans: the words that explain m.w.e. never change, so their glossary button stays.
  const depthNow = h('span');
  const depthWhy = h('span', { 'data-gloss': '' }, '(metres of water equivalent: the depth of water that would stop as much)');
  const depthRock = h('span');
  const depthLine = h('p', { class: 'sh-depthline' }, [depthNow, depthWhy, depthRock]);

  // ------------------------------------------------------------------ the picture
  const overheadText = s('text', { class: 'sh-label sh-strong', x: 208, y: 20, 'text-anchor': 'middle' });
  const noteText = s('text', { class: 'sh-small', x: 208, y: 38, 'text-anchor': 'middle' });
  const overhead = s('rect', { class: 'sh-rock', x: LEFT, y: TOP, width: RIGHT - LEFT, height: 0 });
  const channel = s('rect', { class: 'sh-channel', x: SHAFT_X - 16, y: TOP, width: 32, height: 0 });
  const cable = s('line', { class: 'sh-cable', x1: SHAFT_X, x2: SHAFT_X, y1: TOP - 12, y2: TOP });
  const cage = s('g', { class: 'sh-cage' }, [
    s('rect', { x: SHAFT_X - 12, y: 0, width: 24, height: 26, rx: 2 }),
    s('circle', { cx: SHAFT_X, cy: 8, r: 3.5 }),
    s('path', { d: `M${SHAFT_X} 12v7M${SHAFT_X - 5} 15h10M${SHAFT_X} 19l-4 6M${SHAFT_X} 19l4 6` }),
  ]);
  const dots = s('g', { class: 'sh-dots' });

  const step = tickStep(max);
  const scale = [s('line', { class: 'sh-axis', x1: LEFT - 8, x2: LEFT - 8, y1: TOP, y2: FOOT }),
    s('text', { class: 'sh-small', x: 4, y: TOP - 14 }, 'm.w.e.')];
  for (let value = 0; value <= max; value += step) {
    scale.push(s('line', { class: 'sh-axis', x1: LEFT - 13, x2: LEFT - 8, y1: yOf(value), y2: yOf(value) }));
    scale.push(s('text', { class: 'sh-small', x: LEFT - 16, y: yOf(value) + 4, 'text-anchor': 'end' }, value.toLocaleString('en-US')));
  }
  const marks = points.filter((p) => !p.site && p.mwe > 0).flatMap((p) => [
    s('line', { class: 'sh-mark', x1: LEFT, x2: RIGHT, y1: yOf(p.mwe), y2: yOf(p.mwe) }),
    s('text', { class: 'sh-small', x: RIGHT - 4, y: yOf(p.mwe) - 3, 'text-anchor': 'end' }, `${p.label}, ${p.mwe} m.w.e.`),
  ]);

  const title = s('title', { id: 'sh-svg-title' });
  const desc = s('desc', { id: 'sh-svg-desc' });
  const svg = s('svg', {
    class: 'sh-svg', viewBox: '0 0 360 516', role: 'img', 'aria-labelledby': 'sh-svg-title sh-svg-desc',
  }, [
    title, desc,
    s('rect', { class: 'sh-ahead', x: LEFT, y: TOP, width: RIGHT - LEFT, height: FOOT - TOP }),
    overhead,
    hasLift(site) ? channel : null,
    hasLift(site) ? cable : null,
    s('rect', { class: 'sh-cavern', x: SHAFT_X - 30, y: FOOT, width: RIGHT - SHAFT_X + 20, height: 46, rx: 14 }),
    s('text', { class: 'sh-label sh-strong', x: (SHAFT_X + RIGHT) / 2 + 12, y: FOOT + 29, 'text-anchor': 'middle' }, site.name),
    ...marks,
    s('line', { class: 'sh-surface', x1: LEFT - 8, x2: 354, y1: TOP, y2: TOP }),
    s('text', { class: 'sh-small', x: RIGHT, y: TOP - 6, 'text-anchor': 'end' }, 'Surface'),
    hasLift(site) ? s('path', { class: 'sh-head', d: `M${SHAFT_X - 16} ${TOP}l8-22h16l8 22M${SHAFT_X - 8} ${TOP - 22}h16` }) : null,
    ...scale,
    dots, cage, overheadText, noteText,
  ]);

  const dotsNote = h('p', { class: 'sh-note sh-dots-note' }, 'The dots are for show; read the number.');

  /** Dots that fall from the surface and stop, while riding. A drawing: how many
   * stop where is spread on the same log scale as the flux, not counted. */
  function drawDots() {
    dots.replaceChildren();
    dotsNote.hidden = motion.matches;
    if (motion.matches) return;
    const top = Math.log10(points[0].flux);
    const span = top - Math.log10(points[points.length - 1].flux);
    for (let n = 0; n < 36; n += 1) {
      const target = top - span * ((n + 1) / 36);
      let lo = 0;
      let hi = max;
      for (let i = 0; i < 24; i += 1) {
        const mid = (lo + hi) / 2;
        if (Math.log10(fluxAt(points, mid).flux) > target) lo = mid; else hi = mid;
      }
      const x = LEFT + 6 + ((n * 37) % 90); // left of the stops' labels
      const circle = s('circle', { class: 'sh-dot', cx: x, cy: TOP - 8, r: 2 });
      const fall = Math.round(yOf(lo) - TOP + 8);
      circle.style.setProperty('--fall', `${fall}px`);
      circle.style.setProperty('--rest', `${Math.round((fall * ((n * 23) % 36)) / 36)}px`);
      circle.style.animationDelay = `${(((n * 61) % 36) / 36) * -3}s`;
      dots.append(circle);
    }
  }

  // ------------------------------------------------------------------ one depth
  function show() {
    const { flux, point } = fluxAt(points, depth);
    const rock = cageMetres(site, depth);
    const overheadWords = depth === 0 ? 'No rock overhead yet' : `${depth === max && !site.site.depth.approx ? '' : 'about '}${metresText(rock)} m of rock overhead`;
    const cageY = yOf(depth);

    reading.textContent = rateSentence(flux);
    reading.dataset.flux = String(flux);
    status.className = point ? 'sh-status' : 'sh-status sh-between';
    reading.className = point ? 'sh-reading' : 'sh-reading sh-between';
    status.textContent = statusText(point, site);
    sourceLine.replaceChildren();
    const ids = point ? [...new Set([...cited(point), ...(point.site ? depthCited : [])])] : [];
    for (const link of sourceLinks(ids)) sourceLine.append(sourceLine.childNodes.length ? '; ' : 'Source: ', link);
    const rough = !point || Boolean(point.quantity.approx);
    fluxLine.textContent = `${rough ? 'About ' : ''}${fluxPerDay(flux, rough ? 2 : 3)} muons per square metre per day`
      + (point?.site ? `. The record: ${point.quantity.display}.` : '.');
    depthNow.textContent = `${metresText(depth)} m.w.e. `;
    depthRock.textContent = ' \u00b7 '
      + (depth === 0 ? overheadWords : `${overheadWords}${depth === max ? '' : ', as if the rock were the same all the way'}`);

    slider.value = String(sliderIndex(depth, max));
    const depthWords = `Depth: ${metresText(depth)} m.w.e.`;
    depthText.textContent = depthWords;
    slider.setAttribute('aria-valuetext', `${depthWords}, ${rateSentence(flux)}`);
    points.forEach((p, n) => stops[n].setAttribute('aria-pressed', String(p.mwe === depth)));

    overhead.setAttribute('height', String(cageY - TOP));
    channel.setAttribute('height', String(cageY - TOP));
    cable.setAttribute('y2', String(cageY));
    cage.setAttribute('transform', `translate(0 ${cageY})`);
    overheadText.textContent = overheadWords;
    noteText.textContent = depth === 0 || depth === max ? '' : 'as if the rock were the same all the way';
    title.textContent = `Ride down to ${site.name}: ${overheadWords}`;
    desc.textContent = `A cross-section, to scale in depth only: the surface, ${metresText(site.depthM)} metres of rock and the laboratory `
      + `at the bottom. The cage is at ${depthWords.slice(7)} ${rateSentence(flux)}.`;
    host.exportChanged();
  }

  function setDepth(next, { speak = false } = {}) {
    const before = depth;
    depth = clampDepth(next, site);
    show();
    const passed = points.filter((p) => (p.mwe > before && p.mwe <= depth) || (p.mwe < before && p.mwe >= depth));
    const here = points.find((p) => p.mwe === depth);
    const said = here || passed[passed.length - 1];
    if (said && (speak || said.mwe !== before)) host.announce(`${said.label}: ${rateSentence(said.flux)}. ${statusText(said, site)}.`);
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      if (!destroyed) state.patchQuietly({ shaftDepth: depth || null });
    }, 200);
  }

  function start() {
    if (depth >= max) setDepth(0);
    let last = null;
    let exact = depth;
    const tick = (now) => {
      if (last !== null) exact = Math.min(max, exact + (max * (now - last)) / RIDE_MS);
      last = now;
      frame = exact < max ? window.requestAnimationFrame(tick) : 0;
      if (Math.round(exact) !== depth) setDepth(exact);
      if (!frame) rideLabel();
    };
    frame = window.requestAnimationFrame(tick);
    rideLabel();
  }

  function stop() {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    rideLabel();
  }

  // ------------------------------------------------------------------ the page
  const table = h('table', { class: 'sh-table' }, [
    h('caption', {}, `All ${['two', 'three', 'four'][points.length - 2]} sourced points`),
    h('thead', {}, h('tr', {}, ['Point', 'Depth (m.w.e.)', 'Flux (cm\u207b\u00b2 s\u207b\u00b9)', 'Muons through a hand', 'Source']
      .map((words) => h('th', { scope: 'col' }, words)))),
    h('tbody', {}, points.map((p) => {
      const rate = handRate(p.flux);
      const links = sourceLinks(cited(p));
      return h('tr', {}, [
        h('th', { scope: 'row' }, p.label),
        h('td', {}, metresText(p.mwe)),
        h('td', {}, p.id === 'sea-level' ? '1/60 (about 1 per cm\u00b2 per minute)' : fluxText(p.flux)),
        h('td', {}, `${rate.number} ${rate.period}`),
        h('td', {}, links.flatMap((link, i) => (i ? ['; ', link] : [link]))),
      ]);
    })),
  ]);

  const list = (items) => h('ul', {}, items.map((text) => h('li', {}, text)));
  const root = h('div', { class: 'sh-root' }, [
    h('p', { class: 'sh-lead', 'data-gloss': '' }, 'Cosmic-ray muons rain through you all day. Go down and watch the rain stop.'),
    h('p', { class: 'sh-pick' }, [h('label', { for: 'sh-site' }, 'Laboratory '), select, ' ',
      h('a', { class: 'sh-more', href: '/atlas/view/activities' }, 'More things to do')]),
    h('div', { class: 'sh-grid' }, [
      h('div', { class: 'sh-number' }, [
        reading,
        status,
      ]),
      h('div', { class: 'sh-controls' }, [
        ride,
        h('div', { class: 'sh-slider' }, [h('label', { for: 'sh-depth' }, depthText), slider]),
      ]),
      h('figure', { class: 'sh-picture' }, [svg, dotsNote]),
      h('div', { class: 'sh-stops', role: 'group', 'aria-label': 'Stops' }, stops),
      h('div', { class: 'sh-detail' }, [
        h('p', { class: 'sh-note' }, `Your hand: about ${HAND_AREA_CM2} cm\u00b2, held flat (a nominal size).`),
        sourceLine, fluxLine, depthLine,
        h('p', { class: 'sh-access' }, accessText(site)),
        list(siteNotes(site)),
      ]),
    ]),
    h('h3', {}, 'What this leaves out'),
    list([
      'Only the numbers at the four stops are sourced. Between them the page draws a straight line on a log scale, '
        + 'which puts the rate too high just below the surface.',
      `Daya Bay is another laboratory, in China. Its halls are not above ${site.name}: they are stops because the muons `
        + 'were counted there at those depths.',
      'The cage, the person and the laboratory are drawn far too big. Only the depth is to scale.',
      'The rock is treated as the same all the way down. No kinds of rock are drawn.',
      'The surface number is a rule of thumb for sea level, whatever the height of the ground here. It is for muons with about 1 GeV or more; recent measurements suggest 10 to 15% fewer.',
      'The Daya Bay numbers count muons crossing a sphere, not a flat hand. Laboratories also differ in which '
        + 'angles and energies they count.',
      'Muons arrive at random: \u201cabout 1 a year\u201d is an average.',
      'The ride\u2019s speed is not real.',
    ]),
    table,
  ]);
  host.body.append(root);

  host.method.append(
    h('p', {}, `Muons through your hand = flux \u00d7 ${HAND_AREA_CM2} cm\u00b2, in the shortest of a minute, an hour, a day, `
      + 'a year or ten years that holds at least one.'),
    h('p', {}, 'Between two sourced points: log\u2081\u2080(flux) changes evenly with depth in m.w.e.'),
    h('p', {}, `Rock overhead in metres = the laboratory\u2019s depth (${site.depthQuantity.display}; ${site.site.depth.display}) `
      + '\u00d7 the fraction of its m.w.e. reached.'),
    h('p', {}, 'Only laboratories with a sourced muon flux and a depth both in metres and in m.w.e. are offered.'),
  );

  host.setExporter(() => {
    dots.style.display = 'none'; // a picture that does not move has no use for the dots
    const { flux, point } = fluxAt(points, depth);
    return {
      figures: [svg],
      notes: [
        `${rateSentence(flux)} (${HAND_AREA_CM2} cm\u00b2 hand). ${statusText(point, site)}.`,
        'Only the depth is to scale; the rock is treated as the same all the way.',
        `Sources: Particle Data Group 2022 (surface); Daya Bay, arXiv:1708.01265 and 1407.0275; the Atlas record of ${site.name}.`,
        ...siteNotes(site),
      ],
      release: () => { dots.style.display = ''; },
    };
  });

  rideLabel();
  drawDots();
  show();
  annotatePage(root);

  return {
    update(next) {
      const wanted = clampDepth(next.shaftDepth ?? 0, site);
      if (wanted !== depth) { stop(); setDepth(wanted); }
    },
    destroy() {
      destroyed = true;
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(urlTimer);
      motion.removeEventListener('change', onMotion);
    },
  };
}
