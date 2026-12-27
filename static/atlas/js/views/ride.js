// ride.js — "Ride the beam" (models 5.2; build plan correction 11).
//
//   /atlas/view/ride/lhc                       a proton through CERN's chain to a collision
//   /atlas/view/ride/<beamline>[~<row>]        a neutrino through the Earth to a far detector
//
// Both are one page: a picture, the same transport (previous, play, next, a slider), a card
// for the stop the reader is at, every stop written out, and "What this leaves out". The
// proton's picture is a schematic tunnel (ride-3d.js, three.js, fetched only here) beside a
// map strip; the neutrino's is a cross-section of the Earth in SVG. With
// prefers-reduced-motion nothing moves by itself: the ride goes stop by stop. The stop is in
// the address (`rs`).

import * as state from '../state.js';
import { routeHref } from '../address.js';
import { renderEvidenceItem } from '../provenance.js';
import { EXAGGERATIONS, niceLength, surfaceProfile } from './beam-geometry.js';
import { beamRows, beamStatusAt, offAxisFor, resolveRow } from './beam-rows.js';
import {
  FRAME_EVERY_M, GEOMETRY_BUNDLE, TUNNEL_RADIUS_M, depthAlong, lengthWords, neutrinoRide, notYet,
  pointAt, protonRide, roundTimes, slowdown, timeWords,
} from './ride-model.js';

const CSS_HREF = '/atlas/ride.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
const OSM = 'Ring outlines: © OpenStreetMap contributors (ODbL).';

let styles = null;
function ensureStyles() {
  styles ??= new Promise((resolve) => {
    if (document.querySelector(`link[href="${CSS_HREF}"]`)) { resolve(); return; }
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); styles = null; resolve(); };
    document.head.append(link);
  });
  return styles;
}

function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') el.className = value;
    else if (value !== null && value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...[].concat(children).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined) el.setAttribute(key, String(value));
  el.append(...[].concat(children).filter((c) => c !== null && c !== undefined));
  return el;
}

const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');
const link = (href, words) => h('a', { href }, words);
const recordHref = (id) => routeHref({ type: id.split(':')[0], slug: id.split(':')[1] });
const viewHref = (slug) => routeHref({ type: 'view', slug });
const sentence = (text) => `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;

/** Every ride there is: the proton's, then one for each beam the Earth section can draw. */
function allRides(atlas) {
  return [
    { arg: 'lhc', label: 'A proton to a collision' },
    ...beamRows(atlas).filter((row) => row.sourcedKm).map((row) => ({ arg: row.arg, label: `A neutrino, ${row.label}` })),
  ];
}

export async function mount(ctx) {
  const { atlas, loader, host, arg } = ctx;
  const loading = h('p', { class: 'loading-note', role: 'status' }, 'Loading…');
  host.body.replaceChildren(loading);
  await ensureStyles();
  if (!loading.isConnected) return {}; // the reader has gone on: the page is another view's now
  const isProton = arg === 'lhc';
  const resolved = isProton ? null : resolveRow(atlas, arg);
  if (resolved?.error) { host.fail(resolved.error); return {}; }
  let factsBundle;
  let prov;
  let geometry = null;
  try {
    [factsBundle, prov, geometry] = await Promise.all([
      loader.getRideFacts(), loader.getProvenance(), isProton ? loader.getGeometry(GEOMETRY_BUNDLE) : null,
    ]);
  } catch (error) {
    if (!loading.isConnected) return {};
    host.fail(`The numbers for this ride could not be loaded: ${error.message}.`);
    return {};
  }
  const facts = factsBundle.facts;
  let ride;
  try {
    ride = isProton ? protonRide(atlas, geometry, facts) : neutrinoRide(resolved.row, facts);
  } catch (error) {
    host.fail(sentence(`${error.message}.`));
    return {};
  }

  // ---------------------------------------------------------------- facts with sources
  /** A number from a record: what provenance.json holds about it. */
  const fromRecord = (label, value, entity, pointer) => {
    const entry = (prov[entity] || {})[pointer];
    return {
      label, value,
      claim: entry ? { quote: entry.quote, locator: entry.locator, confidence: entry.confidence, sourceIds: entry.sources } : null,
    };
  };
  const fromFact = (label, quantity) => ({
    label, value: quantity.display,
    claim: { quote: quantity.quote, locator: quantity.locator, confidence: quantity.confidence, sourceIds: quantity.sources },
  });
  const computed = (label, value, how) => ({ label, value, how });
  const words = (label, value) => ({ label, value });

  let view;
  if (isProton) {
    view = protonStops(ride, fromRecord, fromFact, computed, words);
  } else {
    const modelled = new Set();
    for (const d of farDetectors(atlas, resolved.row)) {
      const slug = d.id.split(':')[1];
      if (await loader.isBundleListed(`models/${slug}.json`)) modelled.add(slug);
    }
    ride.facts = facts;
    view = neutrinoStops(ride, resolved.row, atlas, modelled, prov, fromRecord, fromFact, computed, words);
  }

  if (!loading.isConnected) return {};
  // ---------------------------------------------------------------- the page
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  host.setTitle('Ride the beam');
  host.setSubtitle(view.subtitle);
  host.setBack(isProton
    ? { route: { type: 'facility', slug: 'cern' }, label: 'Back to CERN' }
    : { route: { type: 'beamline', slug: resolved.row.beamline.id.split(':')[1] }, label: `Back to ${resolved.row.beamline.name}` });

  const rides = allRides(atlas);
  const picker = h('details', { class: 'ride-pick' }, [
    h('summary', {}, `Other rides (${rides.length - 1})`),
    h('nav', { 'aria-label': 'Rides' }, h('ul', {}, rides.map((r) => h('li', {}, h('a', {
      href: viewHref(`ride/${r.arg}`), 'aria-current': r.arg === arg ? 'page' : null,
    }, r.label))))),
  ]);
  const stage = h('div', { class: `ride-stage ${isProton ? 'ride-tunnel' : 'ride-earth'}` });
  const badge = h('p', { class: 'ride-badge' }, view.badge);
  const prev = h('button', { type: 'button', class: 'text-btn ride-btn', id: 'ride-prev' }, 'Previous stop');
  const play = h('button', { type: 'button', class: 'text-btn ride-btn', id: 'ride-play' }, 'Play');
  const next = h('button', { type: 'button', class: 'text-btn ride-btn', id: 'ride-next' }, 'Next stop');
  const slider = h('input', { type: 'range', id: 'ride-slider', min: 0, max: view.count * 100, step: 1, value: 0 });
  const readout = h('output', { class: 'ride-readout', for: 'ride-slider' });
  const card = h('section', { class: 'ride-stop', 'aria-labelledby': 'ride-stop-title' });
  const strip = isProton ? h('div', { class: 'ride-strip' }) : null;
  const leaves = h('details', { class: 'ride-leaves', open: true }, [
    h('summary', {}, 'What this leaves out'),
    h('ul', {}, view.leaves.map((t) => h('li', {}, t))),
  ]);
  const all = h('section', { class: 'ride-all', 'aria-label': 'All the stops' }, [
    h('h3', {}, 'All the stops'),
    h('ol', {}, view.stops.map((stop, i) => {
      const go = h('button', { type: 'button', class: 'text-btn ride-btn', 'data-stop': i }, stop.title);
      go.addEventListener('click', () => { jump(i); card.scrollIntoView({ block: 'nearest' }); });
      return h('li', {}, [go, h('p', {}, stop.text), h('p', { class: 'ride-line' }, stop.facts.map((f) => `${f.label}: ${f.value}`).join('. '))]);
    })),
  ]);
  const controls = h('div', { class: 'ride-controls' }, [
    prev, play, next,
    h('label', { class: 'ride-slide' }, [h('span', {}, 'Along the ride'), slider]),
    readout,
  ]);
  const root = h('div', { class: 'ride' }, [
    h('p', { class: 'ride-lead' }, view.lead),
    h('p', { class: 'ride-more' }, h('a', { href: viewHref('activities') }, 'More things to do')),
    badge, stage, controls, card, strip, picker, leaves, all,
  ]);
  host.body.replaceChildren(root);
  host.method.replaceChildren(...view.method.map((t) => h('p', {}, t)));

  // ---------------------------------------------------------------- the transport
  let u = 0; // how far along: whole numbers are the stops
  let playing = false;
  let frame = 0;
  let destroyed = false;
  let shown = -1;
  let picture = null;
  const top = view.stops.length - 1;
  const stopAt = (value) => Math.min(top, Math.floor(value + 1e-9));
  const startOf = (i) => (i <= view.count ? i : view.count);

  function sourcesButton(claims) {
    const body = h('div', {});
    const details = h('details', { class: 'ride-evidence' }, [h('summary', {}, 'Where these numbers come from'), body]);
    details.addEventListener('toggle', async () => {
      if (!details.open || body.firstChild) return;
      body.textContent = 'Loading…';
      try {
        const sources = await loader.getSources();
        body.replaceChildren(h('ul', { class: 'claim-list' }, claims.map((f) => renderEvidenceItem({ label: `${f.label}: ${f.value}`, ...f.claim }, sources))));
      } catch (error) {
        body.textContent = `The sources could not be loaded: ${error.message}. Close this and open it again.`;
      }
    });
    return details;
  }

  function writeCard(i) {
    const stop = view.stops[i];
    const sourced = stop.facts.filter((f) => f.claim);
    card.replaceChildren(...[
      h('p', { class: 'ride-count' }, `Stop ${i + 1} of ${view.stops.length}`),
      h('h3', { id: 'ride-stop-title' }, stop.title),
      h('p', {}, stop.text),
      h('dl', { class: 'ride-facts' }, stop.facts.map((f) => h('div', {}, [
        h('dt', {}, f.label),
        h('dd', {}, [f.value, f.how ? h('span', { class: 'ride-how' }, ` (computed: ${f.how})`) : null]),
      ]))),
      stop.links?.length ? h('p', { class: 'ride-links' }, stop.links.flatMap((l, n) => [n ? ' · ' : '', link(l.href, l.words)])) : null,
      sourced.length ? sourcesButton(sourced) : null,
    ].filter(Boolean));
  }

  function paint({ announce = false } = {}) {
    const i = stopAt(u);
    if (i !== shown) {
      shown = i;
      writeCard(i);
      for (const button of all.querySelectorAll('[data-stop]')) {
        if (Number(button.dataset.stop) === i) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
      }
      state.patchQuietly({ rideStop: i ? i + 1 : null });
      host.exportChanged();
    }
    const where = view.where(u);
    slider.value = String(Math.round(u * 100));
    slider.setAttribute('aria-valuetext', `${view.stops[i].title}: ${where}`);
    readout.textContent = where;
    picture?.draw(u);
    if (announce) host.announce(`${view.stops[i].title}. ${where}`);
    const off = (button, value) => button.setAttribute('aria-disabled', String(value));
    off(prev, u <= 0);
    off(next, u >= view.count);
    play.textContent = playing ? 'Pause' : (u >= view.count ? 'Play again' : 'Play');
    play.hidden = reduced.matches;
    root.dataset.playing = String(playing);
    root.dataset.stop = String(i);
    root.dataset.u = u.toFixed(3);
  }

  function pause() {
    playing = false;
    window.cancelAnimationFrame(frame);
  }
  function jump(value) {
    pause();
    u = startOf(Math.max(0, value));
    paint({ announce: true });
  }
  let last = 0;
  function tick(now) {
    if (!playing || destroyed) return;
    // A slow machine draws fewer pictures; the ride takes the same time.
    u = Math.min(view.count, u + Math.min(1, Math.max(0, now - last) / 1000) / view.secondsAt(u));
    last = now;
    if (u >= view.count) playing = false;
    paint({ announce: !playing });
    if (playing) frame = window.requestAnimationFrame(tick);
  }
  function toggle() {
    if (playing) { pause(); paint(); return; }
    if (reduced.matches) return;
    if (u >= view.count) u = 0;
    playing = true;
    last = window.performance.now();
    paint();
    frame = window.requestAnimationFrame(tick);
  }
  play.addEventListener('click', toggle);
  prev.addEventListener('click', () => { if (u > 0) jump(Math.ceil(u - 1e-9) - 1); });
  next.addEventListener('click', () => { if (u < view.count) jump(Math.floor(u + 1e-9) + 1); });
  slider.addEventListener('input', () => { pause(); u = Number(slider.value) / 100; paint(); });
  const onMotion = () => { pause(); paint(); };
  reduced.addEventListener('change', onMotion);

  // ---------------------------------------------------------------- the picture
  picture = isProton ? await tunnelPicture(ride, stage, strip, () => destroyed) : earthPicture(ride, resolved.row, view, stage, controls);
  if (destroyed) { picture?.destroy(); return {}; }
  const fromAddress = Number(ctx.rideStop) - 1;
  if (fromAddress > 0) u = startOf(Math.min(fromAddress, top));
  paint();

  const onTheme = () => { picture.setTheme(themeNow()); picture.draw(u); };
  document.addEventListener('atlas:themechange', onTheme);

  host.setExporter(async () => {
    const notes = [view.badge, ...view.stops[stopAt(u)].facts.map((f) => `${f.label}: ${f.value}${f.how ? ' (computed)' : ''}`)];
    try {
      const sources = await loader.getSources();
      const ids = new Set(view.stops[stopAt(u)].facts.flatMap((f) => f.claim?.sourceIds ?? []));
      for (const id of ids) {
        const source = sources.byId[id];
        notes.push(`Source: ${source ? [source.title, source.url].filter(Boolean).join('. ') : id}`);
      }
    } catch (error) {
      notes.push('The sources could not be loaded.');
    }
    return { ...picture.figure(u), notes: [...notes, ...(isProton ? [OSM] : [])] };
  });

  return {
    update(now) {
      const want = Number(now.rideStop) - 1;
      if (now.rideStop && want !== stopAt(u)) jump(Math.min(want, top));
    },
    destroy() {
      destroyed = true;
      pause();
      reduced.removeEventListener('change', onMotion);
      document.removeEventListener('atlas:themechange', onTheme);
      picture?.destroy();
    },
  };
}

// ==================================================================== the proton
function protonStops(ride, fromRecord, fromFact, computed, words) {
  const q = (spec) => spec.quantity.display;
  const percent = (beta) => (beta > 0.99999 ? 'more than 99.999%' : `${(beta * 100).toFixed(beta > 0.99 ? 3 : 0)}%`);
  const told = {
    linac4: 'A straight machine gives the particle its first push. It starts as a hydrogen ion: a proton with two electrons.',
    psb: 'The two electrons are stripped off on the way in, leaving a proton. The Booster is four rings stacked on one another; this ride goes once round one.',
    ps: 'The Proton Synchrotron takes the protons from the Booster and hands them on to the next, much larger ring.',
    sps: 'The Super Proton Synchrotron, the last machine before the LHC.',
    lhc: 'The Large Hadron Collider. Two beams go round opposite ways; this ride goes once round with one of them, and ends at the ATLAS detector.',
  };
  const stops = ride.stages.map((stage) => {
    const slow = slowdown(stage);
    const e = stage.energyIn;
    const scale = stage.drawnLength ? stage.length / stage.drawnLength : null;
    const lengthLabel = stage.kind === 'ring' ? 'Once round' : 'Length';
    return {
      title: stage.name,
      text: told[stage.slug],
      facts: [
        e ? fromRecord('Energy on the way in', q(e), stage.id, e.pointer) : words('Energy on the way in', 'not recorded: the beam starts here'),
        fromRecord('Energy on the way out', q(stage.energyOut), stage.id, stage.energyOut.pointer),
        fromRecord(lengthLabel, q(stage.lengthSpec), stage.id, stage.lengthSpec.pointer),
        computed('Speed on the way out', `${percent(stage.beta)} of light’s`, 'from the energy and the proton’s rest energy'),
        computed('This ride', `${stage.seconds} seconds, about ${roundTimes(slow.times)} times slower than the proton`, `the real pass would take ${timeWords(slow.realSeconds)} at that speed`),
        ...(scale ? [computed('Map outline', `scaled ${scale >= 1 ? 'up' : 'down'} by ${(Math.abs(scale - 1) * 100).toFixed(1)}% to match the length`, `the drawn ring is ${lengthWords(stage.drawnLength)} round`)] : []),
      ],
      links: [{ href: recordHref(stage.id), words: `Open the record of ${stage.name}` }],
    };
  });
  const energy = ride.collision.energy;
  stops.push({
    title: 'Collision',
    text: 'At the middle of the ATLAS detector the proton meets a proton from the beam going the other way. Most protons pass by each other and go round again.',
    facts: [
      fromRecord(`Energy of the collision, ${ride.year}`, q(energy), 'accelerator:lhc', energy.pointer),
      words('Where', ride.collision.site.name),
      computed('Distance ridden', `about ${lengthWords(ride.total)}`, 'one pass through each machine, added up'),
    ],
    links: [
      { href: viewHref('model/atlas'), words: 'Walk into the ATLAS detector' },
      { href: viewHref('one-second'), words: 'See what one second of collisions holds' },
      { href: recordHref(ride.collision.site.id), words: 'The collision point on record' },
    ],
  });
  const count = ride.stages.length;
  const at = (u) => {
    const i = Math.min(count - 1, Math.floor(u + 1e-9));
    const stage = ride.stages[i];
    const metres = Math.min(1, Math.max(0, u - i)) * stage.length;
    return { i, stage, metres };
  };
  const lhcRest = stops.length - 1;
  return {
    count,
    stops,
    at,
    subtitle: 'A proton through CERN’s accelerators to a collision',
    lead: `Follow one proton from Linac4 to the LHC, as CERN’s machines ran in ${ride.year}. They stopped in 2026 for a long shutdown.`,
    badge: 'Illustration: a schematic tunnel, much slower than the real thing. The energies and lengths are the published ones.',
    where: (u) => {
      const { i, stage, metres } = at(u);
      const done = stage.before + metres;
      return `${u >= lhcRest ? 'At the collision point' : `In ${ride.stages[i].name}`}, ${lengthWords(done)} ridden of ${lengthWords(ride.total)}`;
    },
    secondsAt: (u) => at(u).stage.seconds,
    leaves: [
      `The tunnel is a drawing: a tube ${TUNNEL_RADIUS_M} m in radius. It is not the size or shape of any of these tunnels.`,
      `The hoops every ${FRAME_EVERY_M} m are there to show movement. They are not where the magnets or cavities are.`,
      'The ride is slowed enormously: each stop says by how much. Every ring takes the same time on screen whatever its size, so how fast the tunnel goes by says nothing about how fast the proton is.',
      'The real ride is far longer: a proton goes round each ring very many times while it is pushed faster. This goes round once.',
      'The pipes that carry the beam from one machine to the next are not drawn, so the ride jumps between machines. Where each lap starts is chosen for the picture.',
      'The real machines are underground. Their depths and any slope are not shown: the whole ride is at one level.',
      'Where a published length is a round figure (the Booster’s, the SPS’s), the ride uses that figure.',
      'The energy is given only on the way in and on the way out. How it rises in between is not shown.',
      'The ring outlines are OpenStreetMap drawings, stretched or shrunk to the published length. Linac4’s line is drawn straight inside its building, which is all the map shows.',
      'A real beam is bunches of many protons, not one proton. The speeds take the published energies as energy of motion.',
    ],
    method: [
      `Speed = √(1 − 1/γ²) of light’s, with γ = 1 + energy ÷ the proton’s rest energy. The time of one pass is its length ÷ that speed; “times slower” is the ride’s time ÷ that time.`,
      'Each ring’s outline from the map is scaled about its middle so that its length equals the published circumference.',
      'The chain and its energies come from the accelerator records, the same ones “Follow the proton” reads on the CERN map.',
    ],
  };
}

async function tunnelPicture(ride, box, strip, isGone) {
  const note = h('p', { class: 'ride-webgl' });
  let tunnel = null;
  let Tunnel = null;
  const canvasBox = h('div', { class: 'ride-canvas-box' });
  const flash = h('p', { class: 'ride-flash', hidden: true }, 'Collision point: the other proton arrives from the opposite direction.');
  box.append(canvasBox, flash);
  try {
    Tunnel = await import('./ride-3d.js');
    if (isGone()) return null;
    tunnel = Tunnel.createTunnel(canvasBox, { theme: themeNow() });
  } catch (error) {
    window.console.warn('the 3D tunnel is not available', error);
    note.textContent = 'The 3D tunnel cannot be drawn on this device. The map below follows the proton instead.';
    box.replaceChildren(note, flash);
    box.classList.add('is-flat');
  }

  const mapNow = buildMaps(ride);
  strip.append(...mapNow.figures.map(([caption, svg]) => h('figure', {}, [svg, h('figcaption', {}, caption)])), h('p', { class: 'ride-osm' }, OSM));

  const place = (u) => {
    const i = Math.min(ride.stages.length - 1, Math.floor(u + 1e-9));
    const stage = ride.stages[i];
    return { stage, metres: Math.min(1, Math.max(0, u - i)) * stage.length };
  };

  return {
    draw(u) {
      const { stage, metres } = place(u);
      tunnel?.show(stage, metres);
      flash.hidden = u < ride.stages.length;
      mapNow.draw(stage, metres);
    },
    setTheme(name) { tunnel?.setTheme(name); },
    destroy() { tunnel?.destroy(); },
    /** The picture to save: the tunnel as it is now over the map. */
    figure() {
      const colour = (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim();
      const width = 800;
      const tunnelHeight = tunnel ? Math.round((width * canvasBox.clientHeight) / canvasBox.clientWidth) : 0;
      const svg = s('svg', { viewBox: `0 0 ${width} ${tunnelHeight + 320}`, width, height: tunnelHeight + 320 });
      svg.append(s('rect', { width, height: tunnelHeight + 320, fill: colour('--paper') }));
      if (tunnel) svg.append(s('image', { href: tunnel.snapshot(), width, height: tunnelHeight }));
      mapNow.figures.forEach(([, map], n) => {
        if (map.closest('figure')?.hidden) return;
        const copy = map.cloneNode(true);
        for (const el of [copy, ...copy.querySelectorAll('*')]) {
          const source = el === copy ? map : map.querySelectorAll('*')[[...copy.querySelectorAll('*')].indexOf(el)];
          const style = getComputedStyle(source);
          for (const key of ['fill', 'stroke', 'stroke-width', 'font-size', 'font-family']) el.style.setProperty(key, style.getPropertyValue(key));
        }
        copy.setAttribute('x', String(n * 400));
        copy.setAttribute('y', String(tunnelHeight + 10));
        copy.setAttribute('width', '400');
        copy.setAttribute('height', '300');
        svg.append(copy);
      });
      const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
      holder.append(svg);
      document.body.append(holder);
      return { figures: [svg], release: () => holder.remove() };
    },
  };
}

/** The map strip: the whole chain, and the machine the proton is in, both to scale. */
function buildMaps(ride) {
  const W = 400;
  const H = 300;
  const boundsOf = (points) => {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const fit = (box) => {
    const scale = Math.min((W - 40) / (box.x1 - box.x0 || 1), (H - 60) / (box.y1 - box.y0 || 1));
    return ([x, y]) => [W / 2 + (x - (box.x0 + box.x1) / 2) * scale, (H - 20) / 2 - (y - (box.y0 + box.y1) / 2) * scale];
  };
  const pathData = (path, to) => path.map((p, i) => `${i ? 'L' : 'M'}${to(p).map((v) => v.toFixed(1)).join(' ')}`).join('');
  const panel = (box, label) => {
    const to = fit(box);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ride-map', role: 'img', 'aria-label': label });
    const paths = new Map(ride.stages.map((stage) => [stage.id, s('path', { d: pathData(stage.path, to), class: 'ride-map-ring' })]));
    const dot = s('circle', { r: 6, class: 'ride-map-dot' });
    const bar = niceLength((box.x1 - box.x0) / 4);
    const barPx = Math.abs(to([bar, 0])[0] - to([0, 0])[0]);
    svg.append(...paths.values(), dot, s('path', { d: `M12 ${H - 22}v8h${barPx.toFixed(1)}v-8`, class: 'ride-map-scale' }),
      s('text', { x: 12 + barPx + 8, y: H - 14, class: 'ride-map-text' }, lengthWords(bar)));
    return { svg, paths, dot, to };
  };
  const whole = boundsOf(ride.stages.flatMap((stage) => stage.path));
  const all = panel(whole, 'Map of the whole chain, to scale, with the proton as a dot.');
  const collision = all.to(ride.collision.at);
  all.svg.append(s('circle', { cx: collision[0], cy: collision[1], r: 4, class: 'ride-map-point' }),
    s('text', { x: collision[0] + 8, y: collision[1] + 4, class: 'ride-map-text' }, 'ATLAS'));
  const near = h('div', {});
  const caption = h('span', {});
  let current = null;
  let zoom = null;
  const zoomFor = (stage) => {
    const box = boundsOf(stage.path);
    const pad = Math.max(box.x1 - box.x0, box.y1 - box.y0) * 0.1;
    const made = panel({ x0: box.x0 - pad, x1: box.x1 + pad, y0: box.y0 - pad, y1: box.y1 + pad }, `Map of ${stage.name}, to scale, with the proton as a dot.`);
    made.paths.get(stage.id).classList.add('is-here');
    return made;
  };
  zoom = zoomFor(ride.stages[0]);
  near.append(zoom.svg);
  const figures = [['The whole chain', all.svg], [caption, zoom.svg]];
  return {
    figures,
    draw(stage, metres) {
      if (stage !== current) {
        current = stage;
        for (const [id, path] of all.paths) path.classList.toggle('is-here', id === stage.id);
        const made = zoomFor(stage);
        zoom.svg.replaceWith(made.svg);
        zoom = made;
        figures[1][1] = made.svg;
        caption.textContent = `Close up: ${stage.name}`;
        // A close-up of the LHC is the map of the whole chain over again: it is left out.
        const figure = zoom.svg.closest('figure');
        if (figure) figure.hidden = stage.id === 'accelerator:lhc';
      }
      const p = pointAt(stage.path, metres, stage.kind === 'ring');
      for (const panelNow of [all, zoom]) {
        const [x, y] = panelNow.to([p.x, p.y]);
        panelNow.dot.setAttribute('cx', x.toFixed(1));
        panelNow.dot.setAttribute('cy', y.toFixed(1));
      }
    },
  };
}

// ==================================================================== the neutrino
/** The detectors at the far end of a beam that belong to one of the beam's experiments: a
 * laboratory also houses detectors that have nothing to do with the beam. */
function farDetectors(atlas, row) {
  const ofBeam = new Set(row.beamline.experiment_ids || []);
  return Object.values(atlas.detectors || {}).filter((d) => (d.experiment_ids || []).some((id) => ofBeam.has(id))
    && (d.placements || []).some((p) => p.site_id === row.to.id && (p.role === 'far' || p.role === 'main')));
}

function neutrinoStops(ride, row, atlas, modelled, prov, fromRecord, fromFact, computed, words) {
  const { beamline, baseline } = row;
  const { geometry, chord, crust } = ride;
  const id = beamline.id;
  const status = beamStatusAt(row, null);
  const ended = status.status === 'completed' || status.status === 'decommissioned';
  const unbuilt = ['construction', 'approved', 'proposed', 'planned', 'absent'].includes(status.status);
  // A row's own status is about its far end: the beam itself may be running (Hyper-K).
  const farEndOnly = unbuilt && beamline.status === 'active';
  // A beam can outlive its far detector (NuMI runs on after MINOS).
  const detectors = farDetectors(atlas, row);
  const retired = !ended && detectors.length > 0
    && detectors.every((d) => d.status === 'completed' || d.status === 'decommissioned');
  let standing = '';
  if (retired) standing = ` ${row.to.short} has stopped taking data. This ride shows a neutrino from the years when it ran.`;
  else if (ended) standing = ' This beam has stopped. This ride shows a neutrino from the years when it ran.';
  else if (farEndOnly) standing = ` ${row.to.short} is ${status.phrase}: it has recorded none of these neutrinos yet.`;
  else if (unbuilt) standing = ` This beam is ${status.phrase}: no neutrino has made this trip yet.`;
  else if (!status.flowing) standing = ` This beam is ${status.phrase} at present.`;
  const coming = notYet({ unbuilt, farEndOnly, phrase: status.phrase, farName: row.to.short });
  const km = (v) => `${v.toFixed(v < 10 ? 2 : 1)} km`;
  const distance = fromRecord('From the target to the detector', baseline.distance.display, id, `/baselines/${row.index}/distance`);
  const radius = fromFact('The Earth’s mean radius', ride.facts.earth_radius);
  const crustFact = fromFact('Average thickness of the crust under continents', ride.facts.continental_crust);
  const deepest = computed('Deepest point of the path', `${km(geometry.sagittaKm)} below the surface`,
    'R − √(R² − (c/2)²), with c the distance above and R the Earth’s radius');
  const time = (s) => computed('Time since the start', s ? timeWords(s / 299792.458) : 'none', 'the distance covered at the speed of light');
  const spec = beamline.specs || {};
  const primary = beamline.primary_beam; // the bundle holds the values without their sources
  const offAxis = offAxisFor(atlas, row);
  const site = row.to.record;
  const depth = site.depth
    ? fromRecord('The detector’s depth', site.depth.display, site.id, '/depth')
    : site.depth_mwe
      ? fromRecord('Cover over the detector', site.depth_mwe.display, site.id, '/depth_mwe')
      : words('The detector’s depth', 'not recorded');
  const deeper = geometry.sagittaKm > crust;
  const compare = geometry.sagittaKm < crust / 2
    ? 'far less than the average thickness of the crust under continents, so the path stays near the top of it'
    : `${deeper ? 'more' : 'less'} than the average thickness of the crust under continents. The crust under this route may be thinner or thicker than the average, and that is not sourced here`;
  // A record's words on the beam's direction are about its first far detector.
  const rock = beamline.direction && row.index === 0
    ? fromRecord('The route, on record', beamline.direction, id, '/direction')
    : words('What is in the way', 'rock, with no tunnel dug for the neutrinos');
  const stops = [
    {
      title: `At ${row.from.short}: the target`,
      text: coming.target,
      facts: [
        primary?.energy ? fromRecord('Energy of the protons', primary.energy.display, id, '/primary_beam/value/energy') : words('Energy of the protons', 'not recorded'),
        ...(beamline.target ? [fromRecord('The target', beamline.target, id, '/target')] : []),
        ...(beamline.secondary_beam ? [fromRecord('What the beam is', beamline.secondary_beam, id, '/secondary_beam')] : []),
        ...(spec.beam_power ? [fromRecord('Beam power', spec.beam_power.display, id, '/specs/beam_power')] : []),
        distance,
        computed('Angle below the horizontal at the start', `${geometry.dipDeg.toFixed(2)}° (${(geometry.dipRad * 1000).toFixed(1)} mrad)`, 'arcsin(c ÷ 2R)'),
        radius,
      ],
      links: [{ href: recordHref(id), words: `Open the record of the ${beamline.name}` }],
    },
    {
      title: 'Into the rock',
      text: 'A neutrino hardly ever hits anything, so it goes straight on through the ground.',
      facts: [
        computed('Depth here, a quarter of the way', km(depthAlong(ride, chord / 4)), 'the circle of the surface minus the straight path'),
        time(chord / 4),
        rock,
      ],
    },
    {
      title: 'The deepest point',
      text: `Half way, the path is as far below the surface as it gets: ${compare}.`,
      facts: [deepest, crustFact, distance, radius, time(chord / 2)],
    },
    {
      title: `Arrival at ${row.to.short}`,
      text: `The path comes up again at ${site.name}. ${ended || retired
        ? 'Only a very few of the neutrinos left a mark in the detector; the rest carried on into space.'
        : unbuilt
          ? 'Once the detector runs, only a very few of the neutrinos will leave a mark in it; the rest will carry on into space.'
          : 'Only a very few of the neutrinos leave a mark in the detector; the rest carry on into space.'}`,
      facts: [
        distance,
        computed('Time for the whole trip', timeWords(ride.realSeconds), 'distance ÷ the speed of light'),
        computed('This ride', `${ride.seconds} seconds, about ${roundTimes(ride.times)} times slower than the neutrino`, 'the ride’s time ÷ the trip’s time'),
        ...offAxis.map((o) => fromRecord(`Angle off the beam’s axis (${o.experiment.name})`, o.quantity.display, o.experiment.id, o.pointer)),
        depth,
      ],
      links: [
        ...detectors.map((d) => {
          const slug = d.id.split(':')[1];
          return modelled.has(slug)
            ? { href: viewHref(`model/${slug}`), words: `Walk into ${d.name}` }
            : { href: recordHref(d.id), words: `Open the record of ${d.name}` };
        }),
        { href: viewHref(`beam-section/${row.arg}`), words: 'The same beam in section, with the numbers' },
      ],
    },
  ];
  const positions = [0, chord / 4, chord / 2, chord];
  const alongAt = (u) => {
    const k = Math.min(2, Math.floor(u + 1e-9));
    return positions[k] + (positions[k + 1] - positions[k]) * Math.min(1, Math.max(0, u - k));
  };
  return {
    count: 3,
    stops,
    alongAt,
    subtitle: `A neutrino from ${row.from.short} to ${row.to.short}${coming.subtitle}`,
    lead: `Follow a neutrino ${Number.isInteger(chord) && !baseline.distance.approx ? '' : 'about '}${Math.round(chord)} km through the Earth, from ${row.from.short} to ${row.to.short}.${standing}`,
    badge: 'Illustration: depth is stretched, one dot stands for the whole beam, and the ride is much slower than the real thing.',
    where: (u) => {
      const s_ = alongAt(u);
      return `${s_.toFixed(0)} of ${chord.toFixed(0)} km covered, ${km(Math.max(0, depthAlong(ride, s_)))} below the surface`;
    },
    secondsAt: (u) => (ride.seconds * (positions[Math.min(2, Math.floor(u + 1e-9)) + 1] - positions[Math.min(2, Math.floor(u + 1e-9))])) / chord,
    leaves: [
      'The Earth is drawn as a perfect ball of its mean radius.',
      'The sourced distance, from the target to the detector, is used as a straight line between two points on the surface. How deep the target and the detector sit is left out of the depth.',
      'Depth is stretched in the large picture, by the factor written on it. The small picture of the whole Earth is not stretched.',
      'The ride is slowed enormously: the last stop says by how much.',
      'One dot stands for a whole beam of neutrinos, which spreads out as it goes and is far wider than a dot by the end.',
      'Mountains, rivers and the layers of rock under this route are not drawn. The crust line is a world average, not a measurement of this route.',
      'Neutrinos change from one kind to another on the way. The ride does not show it; the section view of this beam does.',
      'The neutrino is taken to travel at the speed of light. Its speed differs from that by far too little to matter here.',
    ],
    method: [
      'The path is the chord of a circle: its length is the sourced distance c, and R is the Earth’s sourced mean radius.',
      'Deepest point = R − √(R² − (c/2)²). Angle below the horizontal at each end = arcsin(c ÷ 2R). Time = c ÷ 299,792.458 km/s.',
      'The sites’ coordinates give names only; the section view of the same beam also computes the distance from them.',
    ],
  };
}

function earthPicture(ride, row, view, box, controls) {
  const { chord, radius, crust, geometry } = ride;
  const sagitta = geometry.sagittaKm;
  const showCrust = sagitta >= crust / 4;
  const low = showCrust ? -crust : 0;
  let k = 1;
  const half = geometry.centralAngleRad / 2;
  const section = s('svg', { class: 'ride-section', 'data-export-figure': true, role: 'img' });
  const globe = s('svg', { class: 'ride-globe', 'data-export-figure': true, viewBox: '0 0 220 220', role: 'img' });
  const sectionBox = h('div', { class: 'ride-section-box' }, section);
  box.append(sectionBox);
  // On a phone the whole Earth sits under the buttons, so that they stay on the first screen.
  const narrow = window.matchMedia('(max-width: 600px)');

  const R = 90;
  const end = (sign) => [110 + sign * R * Math.sin(half), 110 - R * Math.cos(half)];
  globe.append(
    s('title', {}, ['The whole Earth, true to scale']),
    s('circle', { cx: 110, cy: 110, r: R, class: 'ride-ground' }),
    s('circle', { cx: 110, cy: 110, r: R - (R * crust) / radius / 2, class: 'ride-crust-ring', 'stroke-width': Math.max(0.6, (R * crust) / radius) }),
    s('path', { d: `M${end(-1).join(' ')}L${end(1).join(' ')}`, class: 'ride-path' }),
    s('text', { x: 110, y: 46, class: 'ride-svg-text', 'text-anchor': 'middle' }, ['The trip is this']),
    s('text', { x: 110, y: 214, class: 'ride-svg-text', 'text-anchor': 'middle' }, ['The whole Earth, to scale']),
  );

  let dot;
  let done;
  let toX;
  let y0;
  let width = 0;
  let last = 0;
  function build() {
    // A projector's text is larger (ride.css), and every line of the section makes room for it.
    const g = themeNow() === 'projector' ? 1.4 : 1;
    if (narrow.matches) controls.after(globe);
    else box.append(globe);
    width = Math.max(280, Math.round(sectionBox.clientWidth));
    const pad = 24;
    const scale = (width - pad * 2) / chord;
    const above = 46 * g;
    // The most stretch that leaves the picture and the controls on one screen.
    const cap = Math.max(150, Math.min(380, window.innerHeight * 0.42) - above - 74 * g);
    k = [...EXAGGERATIONS].reverse().find((f) => (sagitta - low) * f * scale <= cap) ?? EXAGGERATIONS[0];
    // With no crust line the note about it needs a line of its own under the sites' names.
    const height = Math.round((sagitta - low) * k * scale + above + (showCrust ? 74 : 92) * g);
    toX = (x) => pad + (x + chord / 2) * scale;
    const toY = (y) => above + (sagitta - y) * k * scale;
    y0 = toY(0);
    const surface = surfaceProfile(geometry.centralAngleRad, radius);
    const line = (drop) => surface.map((p, i) => `${i ? 'L' : 'M'}${toX(p.x).toFixed(1)} ${toY(p.y - drop).toFixed(1)}`).join('');
    const bar = niceLength(chord / 5);
    const deep = niceLength(sagitta);
    section.setAttribute('viewBox', `0 0 ${width} ${height}`);
    section.setAttribute('width', String(width));
    section.setAttribute('height', String(height));
    dot = s('circle', { r: 7, class: 'ride-dot' });
    done = s('path', { class: 'ride-done' });
    const label = (x, y, textNow, anchor = 'start') => s('text', { x, y, class: 'ride-svg-text', 'text-anchor': anchor }, [textNow]);
    section.replaceChildren(...[
      s('title', {}, [`Section of the Earth from ${row.from.short} to ${row.to.short}, depth stretched ${k} times`]),
      s('desc', {}, [`The neutrinos go ${chord} km in a straight line, at most ${sagitta.toFixed(1)} km below the surface.`]),
      s('path', { d: `${line(0)}L${toX(chord / 2)} ${height - 40 * g}L${toX(-chord / 2)} ${height - 40 * g}Z`, class: 'ride-ground' }),
      s('path', { d: line(0), class: 'ride-surface' }),
      showCrust ? s('path', { d: line(crust), class: 'ride-crust' }) : null,
      s('path', { d: `M${toX(-chord / 2)} ${y0}L${toX(chord / 2)} ${y0}`, class: 'ride-path' }),
      done,
      s('path', { d: `M${toX(0)} ${toY(sagitta)}L${toX(0)} ${y0}`, class: 'ride-depth' }),
      label(toX(0), toY(sagitta) - 8, `${sagitta.toFixed(sagitta < 10 ? 2 : 1)} km deep at most`, 'middle'),
      s('circle', { cx: toX(-chord / 2), cy: y0, r: 5, class: 'ride-end' }),
      s('circle', { cx: toX(chord / 2), cy: y0, r: 5, class: 'ride-end' }),
      label(toX(-chord / 2) - 4, y0 + 20 * g, row.from.short),
      label(toX(chord / 2) + 4, y0 + 20 * g, row.to.short, 'end'),
      label(pad, height - 46 * g, showCrust
        ? (width < 520 * g ? `Dashed: ${crust} km, average crust` : `Dashed: ${crust} km down, the average foot of the crust`)
        : (width < 520 * g ? `Crust: about ${crust} km, far below` : `The crust goes on to about ${crust} km, far below this picture`)),
      s('path', { d: `M${pad} ${height - 26 * g}v8h${bar * scale}v-8`, class: 'ride-scale' }),
      label(pad + bar * scale + 8, height - 18 * g, `${bar} km along`),
      // The depth bar stands in the sky above the start, where no line or name can cross it.
      s('path', { d: `M${pad - 4} 12h8M${pad} 12v${deep * k * scale}m-4 0h8`, class: 'ride-scale' }),
      label(pad + 9, 22 * g, `${deep} km down`),
      label(width / 2, height - 3 * g - (g > 1 ? 2 : 0), `Depth stretched ×${k}`, 'middle'),
      dot,
    ].filter(Boolean));
  }
  const draw = (u) => {
    last = u;
    const x = view.alongAt(u) - chord / 2;
    dot.setAttribute('cx', toX(x).toFixed(1));
    dot.setAttribute('cy', String(y0));
    done.setAttribute('d', `M${toX(-chord / 2)} ${y0}L${toX(x).toFixed(1)} ${y0}`);
  };
  build();
  const observer = new ResizeObserver(() => {
    if (Math.abs(sectionBox.clientWidth - width) > 8) { build(); draw(last); }
  });
  observer.observe(sectionBox);
  return {
    draw,
    setTheme() { build(); },
    destroy() { observer.disconnect(); },
    figure: () => ({ figures: [section, globe], layout: 'column' }),
  };
}
