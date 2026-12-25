// powers.js — /atlas/view/powers: one logarithmic zoom from a person to CMS, its cavern,
// the LHC ring and the Earth, in SVG and in one frame of metres (powers-model.js). Every
// object is drawn at the size the caption beside it quotes. The zoom is one slider; keys,
// the five buttons, a pinch and Ctrl + wheel move the same number, kept in the address (`pt`).

import * as state from '../state.js';
import { evidenceDetails, h } from '../model3d/layer-list.js';
import { flatOutlines } from '../model3d/flat.js';
import { roleColour, stageColours } from '../model3d/palette.js';
import { ensureStyles } from './model.js';
import {
  PT_MAX, PT_MIN, barFor, between, centreFor, clampPt, detectorSize, lengthWords, middleOf,
  objects, orthographic, personAt, ringPoints, scaleFor,
} from './powers-model.js';

const CSS_HREF = '/atlas/powers.css';
let styles = null;
function ownStyles() {
  styles ??= new Promise((resolve) => {
    const link = h('link', { rel: 'stylesheet', href: CSS_HREF });
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); styles = null; resolve(); };
    document.head.append(link);
  });
  return styles;
}

const themeNow = () => (document.documentElement.getAttribute('data-theme') === 'projector' ? 'projector' : 'standard');
const EARTH = {
  standard: { sea: '#163a5c', land: '#2f5a43', cavern: '#6f7f8a', ring: '#54c6ba' },
  projector: { sea: '#cfe3f5', land: '#a9d1a5', cavern: '#5f6d77', ring: '#00695c' },
};

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;

const LEAD = 'Drag the slider, or pinch the picture, to zoom out from a person to the Earth. Everything is drawn to one scale.';
const simplified = (shift) => [
  'One scale, but not one viewpoint: the person, the detector and the cavern are seen from the side; the ring and the Earth from above.',
  'The person is a nominal 1.8 m figure, placed beside the detector for scale.',
  'The cavern is a plain box of its three published sizes, centred on the detector, with its length drawn along the beam. The source does not give its shape, its direction or where the detector stands in it.',
  'The ring is drawn flat: its depth and tilt are not shown, and its outline, from OpenStreetMap, is stretched slightly so that its length equals the published circumference.',
  `The mapped outline passes about ${Math.round(shift)} m from the detector’s published position. The whole ring is moved by that much, so that it runs through the detector as the beam does.`,
  'The Earth is a perfect sphere of its mean radius, with coarse coastlines.',
];

export async function mount(ctx) {
  const { host, loader } = ctx;
  const loading = h('p', { class: 'loading-note', role: 'status' }, 'Loading…');
  host.body.replaceChildren(loading);
  let data;
  let model;
  try {
    [data] = await Promise.all([loader.getScaleStops(), ensureStyles(), ownStyles()]);
    model = await loader.getModel(data.detector_slug);
  } catch (error) {
    if (!loading.isConnected) return null;
    host.fail(`The zoom could not be drawn: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  if (!loading.isConnected) return null; // the reader has gone on: the page is another view's now
  let land = null;
  loader.getLandOutline().then((outline) => { land = outline; draw(); }).catch(() => {});

  const rows = objects(data, model);
  const detector = detectorSize(model);
  const person = personAt(data, model);
  const ring = ringPoints(data.ring);
  const ringMiddle = middleOf(ring);
  const layers = flatOutlines(model, { view: 'side' });
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const circumference = data.ring.circumference;
  const notDrawnAsIs = simplified(data.ring.shift_m);
  const sizes = {
    person: `${lengthWords(data.person.m)} tall (nominal)`,
    detector: `${detector.lengthFact.display} long, ${detector.diameterFact.display} across`,
    cavern: `${data.cavern.length.display} long, ${data.cavern.width.display} wide, ${data.cavern.height.display} high`,
    ring: `${circumference.display} round`,
    earth: `${data.earth.mean_radius.display} in radius`,
  };

  let pt = clampPt(state.get().powersPt ?? rows[0].pt);
  let destroyed = false;
  let urlTimer = 0;
  let written = null;
  let tween = 0;
  let shownCard = null;

  host.setTitle('Powers of ten');
  host.setSubtitle('From a person to the Earth, to scale');

  // ------------------------------------------------------------------ the page
  const stage = h('div', {
    class: 'pw-stage', id: 'pw-stage', tabindex: '0', role: 'application',
    'aria-label': 'The zoom. Plus and minus zoom in and out; 1 to 5 go to each object.', 'aria-describedby': 'pw-text',
  });
  const slider = h('input', {
    type: 'range', id: 'pw-zoom', min: String(PT_MIN), max: String(PT_MAX), step: '0.01',
  });
  const stops = rows.map((row, i) => {
    const button = h('button', { type: 'button', class: 'text-btn', 'data-stop': row.id }, row.short);
    button.addEventListener('click', () => goTo(row.pt, { say: true }));
    button.title = `Key ${i + 1}`;
    return button;
  });
  const card = h('section', { class: 'pw-card', id: 'pw-card', 'aria-labelledby': 'pw-card-name' });
  const textParagraphs = [
    `Five objects share one scale. ${rows.map((r) => `${r.name}: ${sizes[r.id]}`).join('. ')}.`,
    `Each step of one on the slider shows ten times more. The ring passes through the detector at ${data.ring.site}. The Earth is about ${Math.round(rows[4].across / rows[0].across / 1e6)} million times as wide as a person is tall.`,
  ];
  const describe = h('details', { class: 'pw-describe' }, [
    h('summary', {}, 'Describe this in words'),
    h('div', { id: 'pw-text' }, [
      ...textParagraphs.map((words) => h('p', {}, words)),
      h('table', { class: 'pw-table' }, [
        h('thead', {}, h('tr', {}, ['Object', 'Size'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, rows.map((r) => h('tr', {}, [h('th', { scope: 'row' }, r.name), h('td', {}, sizes[r.id])]))),
      ]),
    ]),
  ]);
  const keys = h('details', { class: 'pw-keys' }, [
    h('summary', {}, 'Keyboard'),
    h('p', {}, 'On the picture: +, ↓ or ← zooms in; −, ↑ or → zooms out; Page Up and Page Down zoom by half a power of ten, Home and End go to the ends, 1 to 5 go to the objects, N and P to the next and previous object.'),
  ]);
  const notes = h('section', { class: 'pw-notes' }, [
    h('h3', {}, 'An illustration: what is simplified'),
    h('ul', {}, notDrawnAsIs.map((words) => h('li', {}, words))),
  ]);
  const root = h('div', { class: 'pw-root' }, [
    h('p', { class: 'pw-lead' }, LEAD),
    h('div', { class: 'pw-grid' }, [
      h('div', { class: 'pw-main' }, [
        stage,
        h('div', { class: 'pw-slider' }, [h('label', { for: 'pw-zoom' }, 'Zoom out'), slider]),
        h('div', { class: 'pw-stops', role: 'group', 'aria-label': 'Go to an object' }, stops),
        keys, describe,
      ]),
      h('div', { class: 'pw-side' }, [card, notes]),
    ]),
  ]);
  host.body.replaceChildren(root);
  host.method.append(h('p', {}, 'All five objects are placed in one frame of metres with its origin at the CMS collision point and drawn with one number of pixels for each metre. The slider is the power of ten of the metres across the shorter side of the picture; the corner of the picture gives its width. The sizes are quoted beside the picture, except the person’s, which is nominal.'));

  // ------------------------------------------------------------------ the captions
  const loadSources = () => loader.getSources();
  const claim = (label, fact) => ({
    label, quote: fact.quote ?? '', locator: fact.locator ?? '', note: fact.note || null,
    confidence: fact.confidence ?? '', sourceIds: fact.sources ?? [],
  });
  const captions = {
    person: { words: 'Seen from the side. A nominal height for scale, not a measurement of anyone.', claims: [] },
    detector: {
      words: [
        'Seen from the side.',
        'Its outline and parts come from the walk-in model, built from the CMS detector paper. The faint dashed parts have no published size.',
        model.layers.find((l) => l.beyond_envelope) ? `The ${model.layers.find((l) => l.beyond_envelope).name.toLowerCase()} reaches past the published length.` : '',
      ].join(' '),
      claims: [claim('Length', detector.lengthFact), claim('Diameter', detector.diameterFact)],
      link: { href: `/atlas/view/model/${data.detector_slug}`, words: 'Walk into this detector' },
    },
    cavern: {
      words: 'The hall under ground that holds the detector, seen from the side. Drawn as a plain box centred on the detector with its length along the beam: an assumption, not a plan of the hall.',
      claims: ['length', 'width', 'height'].map((k) => claim(`Cavern ${k}`, data.cavern[k])),
    },
    ring: {
      words: `${data.ring.name}, seen from above. Outline © OpenStreetMap contributors.`,
      claims: [
        claim('Circumference', circumference),
        { label: 'Outline on the map', locator: data.ring.outline_locator, sourceIds: data.ring.outline_sources },
      ],
    },
    earth: {
      words: 'Seen from above CERN, which sits in the middle of the disc.',
      claims: [claim('Mean radius', data.earth.mean_radius)],
    },
  };

  function paintCard() {
    const where = between(pt, rows);
    const near = where.near;
    const words = where.at ? 'At this zoom' : `Between ${where.from.short} and ${where.to.short}; nearest`;
    stops.forEach((button) => button.setAttribute('aria-pressed', String(where.at?.id === button.dataset.stop)));
    if (shownCard === near.id) {
      card.querySelector('.pw-where').textContent = words;
      return;
    }
    shownCard = near.id;
    const { words: what, claims, link } = captions[near.id];
    card.dataset.object = near.id;
    card.replaceChildren(
      h('p', { class: 'pw-where' }, words),
      h('h3', { id: 'pw-card-name' }, near.name),
      h('p', { class: 'pw-size' }, sizes[near.id]),
      h('p', {}, what),
      ...(link ? [h('p', {}, h('a', { href: link.href }, link.words))] : []),
      ...(claims.length ? [evidenceDetails(claims, loadSources)] : []),
    );
  }

  // ------------------------------------------------------------------ the picture
  function picture(width, height) {
    const theme = themeNow();
    const colours = stageColours(theme);
    const tints = EARTH[theme];
    const font = theme === 'projector' ? 17 : 13;
    const k = scaleFor(pt, width, height);
    const [cx, cy] = centreFor(pt, person, ringMiddle, data.person.m);
    const X = (x) => n2(width / 2 + (x - cx) * k);
    const Y = (y) => n2(height / 2 - (y - cy) * k);
    const line = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x)} ${Y(y)}`).join('');
    const most = Math.max(width, height);
    /** An object is drawn while it is neither lost in a pixel nor far bigger than the picture. */
    const shown = (across) => across * k >= 1.5 && across * k <= 40 * most;
    const out = [`<rect width="${width}" height="${height}" fill="${colours.background}"/>`];
    const labels = [];
    const taken = []; // boxes of the names already placed
    /** A name centred on x with its baseline at y; `above` grows upwards when it must break. */
    const label = (x, y, words, id, above = true) => {
      if (x < 0 || x > width) return; // an object whose middle is off the picture is not named
      const wide = (text) => text.length * font * 0.58;
      const parts = wide(words) > width - 12 ? words.split(': ').map((t, i, all) => (i < all.length - 1 ? `${t}:` : t)) : [words];
      const w = Math.max(...parts.map(wide));
      const at = Math.min(Math.max(x, w / 2 + 4), width - w / 2 - 4);
      const extra = (parts.length - 1) * (font + 3);
      let first = Math.min(Math.max(above ? y - extra : y, font + 4), height - 48 - extra);
      // A name that would be written over an earlier one moves below it.
      for (const box of taken) {
        if (Math.abs(at - box.at) < (w + box.w) / 2 && first - font < box.bottom && first + extra + 3 > box.top) {
          first = box.bottom + font;
        }
      }
      taken.push({ at, w, top: first - font, bottom: first + extra + 3 });
      const spans = parts.map((t, i) => `<tspan x="${n2(at)}" y="${n2(first + i * (font + 3))}">${esc(t)}</tspan>`).join('');
      labels.push(`<text data-label="${id}" text-anchor="middle" fill="${colours.text}" font-size="${font}" stroke="${colours.background}" stroke-width="3" paint-order="stroke">${spans}</text>`);
    };
    const roomy = (across) => across * k >= 70 && across * k <= 2.5 * most;

    const R = data.earth.mean_radius.m;
    // The Earth fades in: close up it would fill the whole picture with one colour at once.
    const earthFade = Math.min(1, Math.max(0, (pt - 5.3) / 0.5));
    if (earthFade > 0 && shown(2 * R)) {
      out.push(`<g opacity="${n2(earthFade)}">`);
      out.push(`<circle data-object="earth" cx="${X(0)}" cy="${Y(0)}" r="${R * k}" fill="${tints.sea}" stroke="${colours.text}" stroke-width="1"/>`);
      if (land && R * k < 20 * most) {
        const paths = [];
        for (const feature of land.features) {
          const g = feature.geometry;
          for (const polygon of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
            const points = polygon[0].map((p) => orthographic(p, data.earth.centre, R));
            if (points.some((p) => p.near)) paths.push(`${line(points.map((p) => p.at))}Z`);
          }
        }
        out.push(`<path data-land d="${paths.join('')}" fill="${tints.land}"/>`);
      }
      out.push('</g>');
      if (roomy(2 * R)) label(X(0), Y(R) - 8, `${data.earth.name}: radius ${data.earth.mean_radius.display}`, 'earth');
    }

    const ringAcross = rows[3].across;
    // The ring is seen from above; up close its line would cut across the side views.
    const ringFade = Math.min(1, Math.max(0, (pt - 2.2) / 0.4));
    if (ringFade > 0 && shown(ringAcross)) {
      out.push(`<path data-object="ring" d="${line(ring)}Z" fill="none" stroke="${tints.ring}" stroke-width="2" opacity="${n2(ringFade)}"/>`);
      if (roomy(ringAcross)) label(X(ringMiddle[0]), Y(Math.max(...ring.map((p) => p[1]))) - 8, `${data.ring.name}: ${circumference.display} round`, 'ring');
    }

    const { length: cl, height: ch } = data.cavern;
    if (shown(cl.m)) {
      out.push(`<rect data-object="cavern" x="${X(-cl.m / 2)}" y="${Y(ch.m / 2)}" width="${cl.m * k}" height="${ch.m * k}" fill="${tints.cavern}" fill-opacity="0.18" stroke="${tints.cavern}" stroke-width="1.5" stroke-dasharray="7 4"/>`);
      if (roomy(cl.m)) label(X(0), Y(ch.m / 2) - 8, `Cavern: ${cl.display} long, ${ch.display} high`, 'cavern');
    }

    const long = detector.length;
    const wide = detector.diameter;
    if (shown(long)) {
      if (long * k >= 24) {
        for (const layer of layers) {
          const colour = roleColour(layer.role, theme);
          for (const s of layer.shapes) {
            if (s.type !== 'polygon') continue;
            out.push(`<path d="${line(s.points)}Z${s.hole ? `${line(s.hole)}Z` : ''}" fill="${colour}" fill-opacity="${layer.ghost ? 0.12 : 0.55}" fill-rule="evenodd" stroke="${colour}" stroke-width="1"${layer.ghost ? ' stroke-dasharray="4 3"' : ''}/>`);
          }
        }
      }
      // The published overall size, as an outline.
      out.push(`<rect data-object="detector" x="${X(-long / 2)}" y="${Y(wide / 2)}" width="${long * k}" height="${wide * k}" fill="none" stroke="${colours.text}" stroke-width="1.5"/>`);
      if (roomy(long)) label(X(0), Y(-wide / 2) + font + 4, `${model.name}: ${detector.lengthFact.display} long, ${detector.diameterFact.display} across`, 'detector', false);
    }

    const tall = data.person.m;
    if (shown(tall)) {
      const [px, py] = person;
      // Feet at (px, py), the top of the head `tall` above them.
      const body = [[-0.13, 0], [-0.03, 0], [0, 0.42], [0.03, 0], [0.13, 0], [0.1, 0.55], [0.13, 0.8], [0.17, 0.5],
        [0.21, 0.52], [0.16, 0.83], [0.05, 0.85], [-0.05, 0.85], [-0.16, 0.83], [-0.21, 0.52], [-0.17, 0.5], [-0.13, 0.8], [-0.1, 0.55]];
      const head = 0.075 * tall;
      const hy = py + tall - head;
      out.push(`<g data-object="person" fill="${colours.person}"><path d="${line(body.map(([u, v]) => [px + u * tall, py + v * tall]))}Z"/>`
        + `<circle cx="${X(px)}" cy="${Y(hy)}" r="${head * k}"/></g>`);
      if (tall * k >= 40) label(X(px), Y(py + tall) - 8, `Person: ${lengthWords(tall)} (nominal)`, 'person');
    }

    // Something too small to be made out is marked where it is, in words.
    const lost = rows[3].across * k < 60 ? { id: 'ring', words: 'The LHC ring is here', across: rows[3].across }
      : data.cavern.length.m * k < 60 ? { id: 'detector', words: 'CMS is here', across: rows[1].across } : null;
    if (lost) {
      out.push(`<circle data-marker="${lost.id}" cx="${X(0)}" cy="${Y(0)}" r="7" fill="none" stroke="${colours.selected}" stroke-width="1.5"/>`);
      label(X(0), Y(0) + font + 12, `${lost.words}${lost.across * k < 6 ? ': too small to see' : ''}`, 'marker', false);
    }

    const bar = barFor(k, Math.min(width / 3, 220));
    const foot = height - 14;
    const span = `${lengthWords(width / k)} across`; // the picture's width: 10 ** pt is its shorter side
    out.push(`<rect x="6" y="${foot - 30}" width="${n2(Math.max(bar.px + 16, span.length * font * 0.6 + 16))}" height="40" rx="6" fill="${colours.background}" fill-opacity="0.85"/>`);
    out.push(`<path data-scalebar="${bar.m}" d="M14 ${foot - 6}v6h${n2(bar.px)}v-6" fill="none" stroke="${colours.text}" stroke-width="2"/>`);
    out.push(`<text data-scaletext x="14" y="${foot - 12}" fill="${colours.text}" font-size="${font}">${esc(bar.label)}</text>`);
    out.push(`<text data-span x="${n2(width - 10)}" y="${foot}" text-anchor="end" fill="${colours.text}" font-size="${font}" stroke="${colours.background}" stroke-width="3" paint-order="stroke">${esc(span)}</text>`);

    const title = `Powers of ten: a picture ${span}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" data-pt="${n2(pt)}" data-k="${k}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(title)}" font-family="Inter, system-ui, sans-serif"><title>${esc(title)}</title><desc>${esc(textParagraphs[0])}</desc>${out.join('')}${labels.join('')}</svg>`;
  }

  function draw() {
    if (destroyed) return;
    const width = Math.max(240, stage.clientWidth || 640);
    const height = Math.max(240, stage.clientHeight || 420);
    stage.innerHTML = picture(width, height);
    slider.value = String(pt);
    const across = lengthWords(width / scaleFor(pt, width, height));
    slider.setAttribute('aria-valuetext', `${across} across, nearest ${between(pt, rows).near.short}`);
    paintCard();
  }

  // ------------------------------------------------------------------ the zoom
  function writeURL() {
    window.clearTimeout(urlTimer);
    urlTimer = 0;
    if (destroyed) return;
    written = n2(pt);
    const current = state.get();
    if (current.entity?.type === 'view' && String(current.entity.slug).startsWith('powers')) {
      state.patchQuietly({ powersPt: written });
    }
  }

  let announced = null;
  function set(next, { say = false, write = true } = {}) {
    pt = clampPt(next);
    draw();
    const { near, at } = between(pt, rows);
    if (at && (say || announced !== at.id)) host.announce(`${near.name}: ${sizes[near.id]}.`);
    announced = at?.id ?? null;
    if (write && !urlTimer) urlTimer = window.setTimeout(writeURL, 250);
  }

  function stop() {
    window.cancelAnimationFrame(tween);
    tween = 0;
  }

  /** Go to a zoom: at once, or in under a second when the reader has not asked for less motion. */
  function goTo(target, { say = false } = {}) {
    stop();
    if (reducedMotion.matches) { set(target, { say }); return; }
    const from = pt;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / 700));
      set(from + (target - from) * (t * t * (3 - 2 * t)), { say: say && t === 1 });
      tween = t < 1 ? window.requestAnimationFrame(step) : 0;
    };
    tween = window.requestAnimationFrame(step);
  }

  slider.addEventListener('input', () => { stop(); set(Number(slider.value)); });
  stage.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const index = rows.indexOf(between(pt, rows).near);
    const step = {
      '+': -0.1, '=': -0.1, ArrowDown: -0.1, ArrowLeft: -0.1, '-': 0.1, _: 0.1, ArrowUp: 0.1, ArrowRight: 0.1,
      PageUp: 0.5, PageDown: -0.5,
    }[event.key];
    let target = null;
    if (/^[1-5]$/.test(event.key)) target = rows[Number(event.key) - 1].pt;
    else if (event.key.toLowerCase() === 'n') target = (rows.find((r) => r.pt > pt + 0.01) ?? rows[index]).pt;
    else if (event.key.toLowerCase() === 'p') target = ([...rows].reverse().find((r) => r.pt < pt - 0.01) ?? rows[index]).pt;
    else if (event.key === 'Home') target = PT_MIN;
    else if (event.key === 'End') target = PT_MAX;
    if (step === undefined && target === null) return;
    event.preventDefault();
    event.stopPropagation();
    stop();
    if (step !== undefined) set(pt + step); else goTo(target, { say: true });
  });

  // Pinch: spreading two fingers zooms in, as on a map.
  const fingers = new Map();
  let pinch = null;
  const apart = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  stage.addEventListener('pointerdown', (event) => {
    stage.focus({ preventScroll: true });
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.size === 2) { stop(); pinch = { apart: apart(), pt }; }
  });
  stage.addEventListener('pointermove', (event) => {
    if (!fingers.has(event.pointerId)) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && fingers.size === 2 && apart() > 0) set(pinch.pt - Math.log10(apart() / pinch.apart));
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    stage.addEventListener(type, (event) => {
      fingers.delete(event.pointerId);
      if (fingers.size < 2) pinch = null;
    });
  }
  // A trackpad's pinch arrives as Ctrl + wheel; a plain wheel still scrolls the page.
  stage.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    stop();
    set(pt + Math.max(-50, Math.min(50, event.deltaY)) * 0.006);
  }, { passive: false });

  // ------------------------------------------------------------------ Save image
  host.setExporter(async () => {
    const holder = h('div', { class: 'export-holder', 'aria-hidden': 'true' });
    holder.innerHTML = picture(960, 640);
    document.body.append(holder);
    const near = between(pt, rows).near;
    const used = new Set(Object.values(captions).flatMap((c) => c.claims.flatMap((claimed) => claimed.sourceIds)));
    const lines = [`${near.name}: ${sizes[near.id]}.`, ...notDrawnAsIs, 'Outline of the ring © OpenStreetMap contributors.'];
    try {
      const sources = await loadSources();
      for (const id of used) {
        const source = sources.byId[id];
        lines.push(`Source: ${source ? [source.title, source.url].filter(Boolean).join('. ') : id}`);
      }
    } catch (error) {
      lines.push(`Sources: ${[...used].join(', ')}`);
    }
    return { figures: [holder.querySelector('svg')], notes: lines, release: () => holder.remove() };
  });

  const onTheme = () => draw();
  document.addEventListener('atlas:themechange', onTheme);
  const resized = new ResizeObserver(() => draw());
  resized.observe(stage);
  draw();
  if (state.get().powersPt != null) written = n2(pt);

  return {
    update() {
      const next = state.get().powersPt;
      if (next != null && n2(next) !== written) { stop(); written = n2(next); set(next, { write: false }); }
    },
    destroy() {
      destroyed = true;
      stop();
      window.clearTimeout(urlTimer);
      document.removeEventListener('atlas:themechange', onTheme);
      resized.disconnect();
    },
  };
}
