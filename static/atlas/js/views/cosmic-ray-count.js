// cosmic-ray-count.js — /atlas/view/cosmic-ray-count: how much ground, for how long, to catch the
// highest-energy cosmic rays. All arithmetic is cosmic-ray-count-model.js's; every published number
// is in models/cosmic-ray-count.json (A64). The chart is SVG; the footprint is a circle on a Leaflet
// map (the vendored copy the local maps use).

import * as state from '../state.js';
import { buildCsv, accessDate, downloadFile } from '../research/files.js';
import { citationFor } from '../research/bibtex.js';
import {
  CONTROLS, SITE_FALLBACK, counts, downloadRows, normaliseInputs, presetInputs, publishedChecks, publishedInputs,
} from './cosmic-ray-count-model.js';

const CSS_HREF = '/atlas/cosmic-ray-count.css';
const LEAFLET_JS = '/atlas/vendor/leaflet/leaflet.js';
const LEAFLET_CSS = '/atlas/vendor/leaflet/leaflet.css';
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const SVG_NS = 'http://www.w3.org/2000/svg';
const NAMES = Object.keys(CONTROLS);
const MOST_DOTS = 2500;           // more stations than this are not drawn one by one
const FLOOR = 0.1;                // the bottom of the chart's logarithmic axis, in events
const TITLE = 'How much ground for the highest-energy cosmic rays?';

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

function asset(tag, attrs) {
  const key = tag === 'link' ? 'href' : 'src';
  return new Promise((resolve) => {
    if (tag === 'link' && document.querySelector(`link[href="${attrs.href}"]`)) { resolve(); return; }
    const el = h(tag, attrs);
    el.onload = () => resolve();
    el.onerror = () => { el.remove(); console.warn(`could not load ${attrs[key]}`); resolve(); };
    document.head.append(el);
  });
}
const leaflet = () => (window.L ? Promise.resolve() : asset('script', { src: LEAFLET_JS }));

// ------------------------------------------------------------------ numbers as words
const UP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const sup = (n) => String(n).split('').map((c) => UP[Number(c)]).join('');
function energyText(e) {
  let exponent = Math.floor(Math.log10(e));
  let mantissa = Number((e / 10 ** exponent).toPrecision(3));
  if (mantissa >= 10) { mantissa /= 10; exponent += 1; }
  return `${mantissa} × 10${sup(exponent)} eV`;
}
/** A number of events to about three figures; four when large, more where its square root (the scatter) is smaller than that. */
function amount(n) {
  if (!Number.isFinite(n)) return 'never';
  if (n === 0) return '0';
  if (n < 0.001) return 'less than 0.001';
  const digits = n >= 1000 ? Math.max(4, Math.ceil(Math.log10(n) / 2) + 1) : n >= 1 ? 3 : 2;
  return Number(n.toPrecision(digits)).toLocaleString('en-US', { maximumFractionDigits: 6 });
}
const whole = (n) => Math.round(n).toLocaleString('en-US');
const percent = (p) => (p > 0.999 ? 'over 99.9%' : p < 0.001 ? 'under 0.1%' : `${Number((100 * p).toPrecision(2))}%`);
const tidy = (x) => Number(x.toPrecision(3));
/** An input as the visitor gave it: six figures, so that the box, the label and the sum agree. */
const given = (x) => Number(x.toPrecision(6));
const areaText = (v) => `${given(v).toLocaleString('en-US', { maximumFractionDigits: 3 })} km²`;
const yearsText = (v) => { const n = Number(v.toPrecision(4)); return `${n} ${n === 1 ? 'year' : 'years'}`; };
const span = ([low, high]) => (low === high ? whole(low) : `${whole(low)} to ${whole(high)}`);

export async function mount(ctx) {
  const { host, loader, atlas } = ctx;
  if (ctx.arg) {
    host.fail('There is no such page. “Cosmic-ray count” is at /atlas/view/cosmic-ray-count.');
    return null;
  }
  let data;
  let sources;
  try {
    [data, sources] = await Promise.all([loader.getCosmicRayCount(), loader.getSources(),
      asset('link', { rel: 'stylesheet', href: CSS_HREF }), asset('link', { rel: 'stylesheet', href: LEAFLET_CSS }), leaflet()]);
  } catch (error) {
    host.fail(`This view could not be shown: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }

  const fact = (key) => data.facts[key];
  const published = publishedInputs(data);
  let view = ctx.cosmicCount ?? null;
  let address = JSON.stringify(view);
  let now = normaliseInputs(data, view || {});
  let c = counts(data, now);
  let timer = 0;
  let spoken = 0;
  let destroyed = false;

  host.setTitle(TITLE);
  host.setSubtitle(h('span', { class: 'cc-badge', id: 'cc-badge' },
    'Simplified: an array that catches every shower, drawn as a plain circle, under one fitted spectrum.'));

  const link = (id, words) => {
    const src = sources.byId?.[id];
    return src?.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, words || src.title) : (words || data.references[id] || id);
  };
  const cite = (key, words) => link(fact(key).sources[0], words);
  const button = (id, words, act) => {
    const el = h('button', { type: 'button', class: 'text-btn cc-btn', id }, words);
    el.addEventListener('click', act);
    return el;
  };

  // ------------------------------------------------------------------ controls
  // Area and energy sliders are logarithmic, in 1000 steps.
  const toStep = (k, v) => Math.round((1000 * Math.log(v / k.min)) / Math.log(k.max / k.min));
  const fromStep = (k, n) => tidy(k.min * (k.max / k.min) ** (n / 1000));
  const inputs = {};
  const HINTS = {
    area: ['Auger’s array covers about ', fact('auger_area').display, ' (', cite('auger_area', fact('auger_area').locator), ').'],
    years: ['Years of the complete array, not calendar years. Auger’s ', String(Number(published.years.toPrecision(4))), ' is its exposure of ',
      fact('auger_exposure').display, ' (', cite('auger_exposure', fact('auger_exposure').locator),
      ') divided by the aperture of the full array. Its data run from 2004 to 2018, longer, because the array was still being built and only working parts count.'],
    theta: ['Degrees from straight down. Auger’s analysis stops at ', fact('auger_theta_max').display, ' (', cite('auger_theta_max', fact('auger_theta_max').locator), ').'],
    energy: ['Typed in units of 10¹⁸ eV. Auger’s array is fully efficient from ', fact('auger_threshold').display, ' (', cite('auger_threshold', fact('auger_threshold').locator), ').'],
  };
  const BOX = { area: 1, years: 1, theta: 1, energy: 1e18 };
  const SHOWN = { area: areaText, years: yearsText, theta: (v) => `${given(v)}°`, energy: energyText };
  const controls = h('div', { class: 'cc-controls' }, NAMES.map((name) => {
    const k = CONTROLS[name];
    const id = `cc-${name}`;
    const range = h('input', k.log ? { type: 'range', id, min: 0, max: 1000, step: 1 }
      : { type: 'range', id, min: k.min, max: k.max, step: name === 'theta' ? 1 : 0.1 });
    const box = h('input', { type: 'number', id: `${id}-box`, min: k.min / BOX[name], max: k.max / BOX[name], step: 'any', inputmode: 'decimal',
      'aria-label': `${k.label}, typed, in ${name === 'energy' ? 'units of 10 to the 18 eV' : k.unit}` });
    const out = h('output', { class: 'cc-num', for: id });
    range.addEventListener('input', () => change({ [name]: k.log ? fromStep(k, Number(range.value)) : Number(range.value) }));
    box.addEventListener('change', () => change({ [name]: box.value === '' ? null : Number(box.value) * BOX[name] }, true));
    inputs[name] = { range, box, out };
    return h('div', { class: 'cc-control' }, [
      h('div', { class: 'cc-head' }, [h('label', { for: id }, k.label), out]),
      h('div', { class: 'cc-row' }, [range, box]),
      h('p', { class: 'cc-hint', id: `${id}-hint` }, HINTS[name]),
    ]);
  }));

  const sameAs = (a, b) => NAMES.every((k) => Math.abs(a[k] - b[k]) <= 1e-6 * b[k]);
  const PRESET_WORDS = { auger: 'Auger, 2004–2018 (published)', ta: 'Telescope Array, 11 years', gcos: 'GCOS (planned), one year' };
  const presets = data.presets.map((p) => {
    const el = button(`cc-preset-${p.id}`, PRESET_WORDS[p.id] || p.name, () => {
      view = p.id === 'auger' ? null : presetInputs(data, p.id);
      change({}, true);
    });
    el.dataset.preset = p.id;
    return el;
  });

  // ------------------------------------------------------------------ the answer
  const verdict = h('p', { class: 'cc-verdict', id: 'cc-verdict' });
  const total = h('p', { class: 'cc-total', id: 'cc-total' });
  const warns = h('div', { id: 'cc-warnings' });

  // ------------------------------------------------------------------ the chart
  const chartTitle = s('title', { id: 'cc-chart-title' });
  const chartDesc = s('desc', { id: 'cc-chart-desc' });
  const chart = s('svg', { class: 'cc-chart', role: 'img', 'aria-labelledby': 'cc-chart-title cc-chart-desc', 'data-export-figure': '' });
  const legend = h('p', { class: 'cc-hint', id: 'cc-legend' });
  const chartBox = h('figure', { class: 'cc-figure' }, [chart, legend]);

  function drawChart() {
    const W = Math.round(Math.min(760, Math.max(300, chartBox.clientWidth || 720)));
    const H = 300;
    const L = 52; const R = 8; const T = 26; const B = 44;
    const first = Math.log10(fact('fit_first_edge').value);
    const last = first + data.bins.length * fact('bin_width').value;
    const top = Math.max(10, ...c.bins.map((b) => Math.max(b.range[1], b.expected, b.paper?.unfolded || 0))) * 1.5;
    const x = (v) => L + ((v - first) / (last - first)) * (W - L - R);
    const y = (n) => T + (1 - Math.log10(Math.max(FLOOR, n) / FLOOR) / Math.log10(top / FLOOR)) * (H - T - B);
    const parts = [chartTitle, chartDesc,
      s('text', { x: 4, y: 16, class: 'cc-axis-name' }, 'Events in each step (log scale)')];
    for (let d = FLOOR; d <= top; d *= 10) {
      const n = Number(d.toPrecision(1));
      parts.push(s('line', { class: 'cc-grid', x1: L, x2: W - R, y1: y(n), y2: y(n) }),
        s('text', { x: L - 6, y: y(n) + 4, 'text-anchor': 'end' }, n >= 1000 ? `${n / 1000}k` : String(n)));
    }
    for (let v = 18.5; v <= last; v += 0.5) {
      parts.push(s('line', { class: 'cc-grid', x1: x(v), x2: x(v), y1: H - B, y2: H - B + 5 }),
        s('text', { x: x(v), y: H - B + 19, 'text-anchor': 'middle' }, v.toFixed(1)));
    }
    parts.push(s('text', { x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle', class: 'cc-axis-name' }, 'Energy, log₁₀(E / eV)'));
    for (const b of c.bins) {
      const mid = (x(Math.log10(b.lo)) + x(Math.log10(b.hi))) / 2;
      const under = b.expected < FLOOR;
      const g = s('g', { class: 'cc-bin', 'data-bin': b.log10Centre.toFixed(2) });
      if (b.range[1] > 0) g.append(s('path', { class: 'cc-bar', d: `M ${mid} ${y(b.range[0])} V ${y(b.range[1])} M ${mid - 3} ${y(b.range[1])} h 6 M ${mid - 3} ${y(b.range[0])} h 6` }));
      g.append(under ? s('path', { class: 'cc-under', d: `M ${mid - 4} ${H - B - 8} h 8 l -4 7 z` })
        : s('circle', { class: 'cc-dot', cx: mid, cy: y(b.expected), r: 3.5 }));
      if (b.paper && b.paper.unfolded > 0) g.append(s('rect', { class: 'cc-paper', x: mid - 5, y: y(b.paper.unfolded) - 5, width: 10, height: 10 }));
      parts.push(g);
    }
    chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
    chart.style.maxWidth = `${W}px`;
    chartTitle.textContent = 'Expected number of cosmic rays in each step of 0.1 in log10 of the energy';
    chartDesc.textContent = `${amount(c.expected)} events in all from ${energyText(c.inputs.energy)}. The counts are in the table below.`;
    chart.replaceChildren(...parts);
    legend.textContent = `Dot: expected here, with its 68% Poisson range. ${c.isPublished ? 'Open square: Auger’s count after removing the resolution effect (Table VI).' : ''}${c.bins.some((b) => b.expected < FLOOR) ? ` Triangle: fewer than ${FLOOR} expected.` : ''}`;
  }

  // ------------------------------------------------------------------ the footprint
  const mapBox = h('div', { class: 'cc-map', id: 'cc-map', role: 'region', 'aria-label': 'Map: a circle with the area of the array' });
  const mapNote = h('p', { class: 'cc-hint', id: 'cc-map-note' });
  const tileNote = h('p', { class: 'cc-hint', id: 'cc-tiles', role: 'status', hidden: true },
    'The OpenStreetMap background could not be loaded, so the circle is drawn on a plain background.');
  let map = null;
  let shapes = null;

  /** The preset this state is: by its area, else by its angle and threshold. */
  function presetOf(inputsNow) {
    const all = data.presets.map((p) => [p, presetInputs(data, p.id)]);
    const by = (keys) => all.find(([, v]) => keys.every((k) => Math.abs(v[k] - inputsNow[k]) <= 1e-6 * v[k]))?.[0];
    return by(['area']) || by(['theta', 'energy']) || null;
  }

  function drawMap() {
    const L = window.L;
    const preset = presetOf(c.inputs);
    const siteId = preset?.site || SITE_FALLBACK;
    const site = atlas.sites?.[siteId];
    const spacing = Math.sqrt((2 * fact('auger_cell_area').value) / Math.sqrt(3));
    const stations = c.cells < 1 ? 'less than one station' : `about ${whole(c.cells)} stations`;
    mapNote.replaceChildren(`A circle of radius ${amount(c.radiusKm)} km: ${areaText(c.inputs.area)}, ${stations} on Auger’s grid, ${amount(spacing)} km apart (`,
      cite('auger_cell_area', 'one cell per station'), '). ',
      c.cells > MOST_DOTS ? 'Too many stations to draw one by one. ' : '',
      'A plain circle of this area, not the array’s outline. ',
      ...(preset?.id === 'gcos' ? ['GCOS would split its area over ', fact('gcos_sites').display, ' (', cite('gcos_sites', fact('gcos_sites').locator), '); the Atlas holds none of them, so the whole area is drawn as one circle at Auger’s, for scale. '] : []),
      site ? `Centred on the Atlas’s approximate point for ${site.name}, which is not the centre of the array. ` : '',
      site ? h('a', { href: `/atlas/map/${site.map_id?.replace(/^map:/, '')}` }, 'Open the local map') : '');
    mapNote.dataset.site = siteId;
    mapNote.dataset.stations = String(Math.round(c.cells));
    if (!L || !site || site.lat == null) { mapBox.hidden = true; return; }
    if (!map) {
      map = L.map(mapBox, { zoomSnap: 0.25, scrollWheelZoom: false, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, preferCanvas: true });
      L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
      const tiles = L.tileLayer(TILE_URL, { maxZoom: 19, crossOrigin: true,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' });
      tiles.on('tileerror', () => { tileNote.hidden = false; });
      tiles.addTo(map);
      shapes = L.layerGroup().addTo(map);
    }
    const centre = [site.lat, site.lon];
    map.invalidateSize({ animate: false });
    // Fit first: a circle cannot be projected before the map has a view.
    map.fitBounds(L.latLng(centre).toBounds(Math.max(2, 2.3 * c.radiusKm) * 1000), { animate: false });
    shapes.clearLayers();
    L.circle(centre, { radius: c.radiusKm * 1000, color: '#e8590c', weight: 3, fillOpacity: 0.08, className: 'cc-circle', interactive: false }).addTo(shapes);
    if (c.cells >= 1 && c.cells <= MOST_DOTS) {
      const perLat = 111.2; // km in a degree of latitude: the drawing only
      const perLon = perLat * Math.cos((site.lat * Math.PI) / 180);
      const rows = spacing * (Math.sqrt(3) / 2);
      for (let j = Math.ceil(-c.radiusKm / rows); j * rows <= c.radiusKm; j += 1) {
        const shift = (Math.abs(j) % 2) * (spacing / 2);
        const half = Math.sqrt(c.radiusKm ** 2 - (j * rows) ** 2);
        for (let i = Math.ceil((-half - shift) / spacing); i * spacing + shift <= half; i += 1) {
          L.circleMarker([site.lat + (j * rows) / perLat, site.lon + (i * spacing + shift) / perLon],
            { radius: c.cells > 400 ? 1 : 2, color: '#1c4966', weight: 1, fillOpacity: 1, interactive: false }).addTo(shapes);
        }
      }
    }
  }

  // ------------------------------------------------------------------ does the spectrum fall away?
  const fallWords = h('div', { id: 'cc-fall' });
  function drawFall() {
    const f = c.fall;
    const rows = [
      ['Expected with the fall (the fitted spectrum)', amount(f.expected), 'with'],
      ['Expected if the spectrum went on without it', amount(f.without), 'without'],
      ['Shortfall, in standard deviations of the second', f.sigmas.toFixed(1), 'sigmas'],
      ...f.yearsNeeded.map((z) => [`Years this array needs for ${z.z} standard deviations`, amount(z.years), `years${z.z}`]),
    ];
    fallWords.replaceChildren(
      h('p', {}, [`Above about ${energyText(fact('spectrum_e34').value)} the flux falls much faster (`, cite('spectrum_e34', fact('spectrum_e34').locator),
        `). Here are the events above ${energyText(f.from)} in ${yearsText(c.inputs.years)}.`]),
      h('dl', {}, rows.map(([dt, dd, id]) => h('div', {}, [h('dt', {}, dt), h('dd', { class: 'cc-num', 'data-fall': id }, dd)]))),
      h('p', { class: 'cc-hint' }, 'A simple counting test: everything else about the spectrum is taken as known exactly, so a real measurement needs longer.'),
    );
  }

  // ------------------------------------------------------------------ the table
  const HEADS = ['log₁₀(E / eV)', 'Expected events', '68% range', 'Auger, as detected', 'Auger, resolution removed'];
  const tbody = h('tbody', {});
  const table = h('div', { class: 'cc-scroll', tabindex: '0', role: 'region', 'aria-labelledby': 'cc-table-caption' }, h('table', { class: 'cc-table', id: 'cc-table' }, [
    h('caption', { id: 'cc-table-caption' }, 'The chart as numbers'),
    h('thead', {}, h('tr', {}, HEADS.map((w) => h('th', { scope: 'col' }, w)))),
    tbody,
  ]));
  function drawTable() {
    const sum = (key) => c.bins.reduce((n, b) => n + b.paper[key], 0);
    const paper = (b, key) => (b.paper ? whole(b.paper[key]) : '–');
    const row = (head, cells, attrs = {}) => h('tr', attrs, [h('th', { scope: 'row' }, head), ...cells.map((v) => h('td', { class: 'cc-num' }, v))]);
    tbody.replaceChildren(
      ...c.bins.map((b) => row(`${Math.log10(b.lo).toFixed(1)} to ${Math.log10(b.hi).toFixed(1)}`,
        [amount(b.expected), span(b.range), paper(b, 'events'), paper(b, 'unfolded')], { 'data-row': b.log10Centre.toFixed(2) })),
      row('all', [amount(c.expected), span(c.range),
        c.isPublished ? whole(sum('events')) : '–', c.isPublished ? whole(sum('unfolded')) : '–'], { 'data-row': 'all' }),
    );
  }

  function draw() {
    c = counts(data, now);
    const preset = data.presets.find((p) => sameAs(now, presetInputs(data, p.id)));
    for (const el of presets) el.setAttribute('aria-pressed', String(el.dataset.preset === preset?.id));
    for (const name of NAMES) {
      const k = CONTROLS[name];
      const { range, box, out } = inputs[name];
      range.value = String(k.log ? toStep(k, now[name]) : now[name]);
      range.setAttribute('aria-valuetext', SHOWN[name](now[name]));
      // Also while the box has the focus: it reports only finished entries, and one out of range must show what is used.
      box.value = String(name === 'years' ? Number(now[name].toPrecision(4)) : given(now[name] / BOX[name]));
      out.textContent = SHOWN[name](now[name]);
    }
    total.replaceChildren(h('strong', { id: 'cc-expected' }, amount(c.expected)),
      ` cosmic rays expected above ${energyText(Math.max(now.energy, published.energy))}. `,
      h('span', {}, `At least 68% of repeats would count ${c.range[1] === 0 ? 'none' : span(c.range)}.`),
      c.expected < 10 ? h('span', { id: 'cc-none' }, ` Chance of seeing none: ${percent(c.pZero)}.`) : '');
    if (c.isPublished) {
      const check = Object.fromEntries(publishedChecks(data).map((x) => [x.id, x]));
      verdict.replaceChildren('Published case, Auger: the fitted spectrum times the exposure gives ', h('strong', {}, amount(check.unfolded.computed)),
        ' events; the paper counts ', h('strong', {}, whole(check.unfolded.published)), ' after removing the resolution effect (',
        cite('auger_events_unfolded', fact('auger_events_unfolded').locator), `), and ${whole(check.detected.published)} as detected. Above 5 × 10¹⁹ eV: ${whole(check.above5e19.computed)} here, ${whole(check.above5e19.published)} in the paper. This checks the sum, not the spectrum, which was fitted to these same events.`);
    } else if (preset) {
      verdict.replaceChildren(`${preset.name}${preset.id === 'auger' ? '' : ', counted with the spectrum Auger measured'}. `,
        preset.duty ? `Its ${fact(preset.years).display} of running at a duty cycle of ${fact(preset.duty).display} make the years shown. ` : '',
        preset.note ? `${preset.note} ` : '', 'The “published” button brings back the case that can be checked against a count.');
    } else verdict.replaceChildren('Your array. The “published” button brings back the case that can be checked against a count.');
    verdict.dataset.published = c.isPublished ? 'yes' : 'no';
    // Full efficiency is stated for each array only from its own threshold and up to its own angle
    // (beyond Auger's 60° the model's own warning speaks).
    const own = data.presets.some((p) => {
      const at = presetInputs(data, p.id);
      return Math.abs(at.area - now.area) <= 1e-6 * now.area && now.energy >= at.energy * (1 - 1e-6)
        && (now.theta <= at.theta || now.theta > published.theta);
    });
    const notes = c.warnings.map((w) => [w.id, w.text]);
    if (!own) {
      notes.push(['threshold', `Here every shower is caught, whatever the array. A real array’s threshold depends on its detectors and their spacing. Auger (1.5 km grid) is fully efficient from ${fact('auger_threshold').display} to ${fact('auger_theta_max').display}; Telescope Array (1.2 km) from ${fact('ta_threshold').display} to ${fact('ta_theta_max').display}; the GCOS design names ${fact('gcos_threshold').display}.`]);
    }
    warns.replaceChildren(...notes.map(([id, text]) => h('p', { class: 'cc-warn', 'data-warning': id }, text)));
    drawChart();
    drawFall();
    drawTable();
    host.exportChanged();
  }

  function change(patch, atOnce = false) {
    const next = { ...(view || {}), ...patch };
    for (const name of NAMES) {
      if (next[name] == null || !Number.isFinite(next[name])) delete next[name];
      else next[name] = normaliseInputs(data, next)[name];
    }
    view = Object.keys(next).length && !sameAs(normaliseInputs(data, next), published) ? next : null;
    now = normaliseInputs(data, view || {});
    draw();
    window.clearTimeout(spoken);
    spoken = window.setTimeout(() => host.announce(`${amount(c.expected)} cosmic rays expected.`), atOnce ? 0 : 600);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (destroyed) return;
      address = JSON.stringify(view);
      state.patchQuietly({ cosmicCount: view });
      drawMap();
    }, 200);
  }

  // ------------------------------------------------------------------ taking the numbers away
  const where = () => `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const sourceIds = () => [...new Set([...Object.values(data.facts), ...data.bins].flatMap((n) => n.sources))];
  const citationList = () => [
    `HEP Atlas, “${TITLE}”, data version ${data.version}, ${where()}, accessed ${accessDate()}. Values from:`,
    ...sourceIds().map((id, i) => `[${i + 1}] ${data.references[id] || id}${sources.byId?.[id]?.url ? `, ${sources.byId[id].url}` : ''}`),
  ].join('\n');
  const bibtex = () => `${sourceIds().map((id) => {
    const src = sources.byId?.[id] || {};
    const made = citationFor({ type: 'document', id, name: src.title, date: src.date, reference: src.reference });
    if (made.ok) return made.text.trim();
    return `@misc{${id.replace(/^src:/, '')},\n  title = {{${src.title}}},\n  howpublished = {${src.publisher}},\n  year = {${String(src.date).slice(0, 4)}},\n  url = {${src.url}}\n}`;
  }).join('\n\n')}\n`;
  const csv = () => buildCsv({
    preamble: [`HEP Atlas: ${TITLE}`, `Link: ${where()}`, `Data version: ${data.version}`, `Accessed: ${accessDate()}`,
      'Outputs are this page’s estimates (fitted Auger spectrum, fully efficient flat array, no resolution effects).',
      'Quotes lose superscripts (“1019 eV” means 10^19 eV): read the as_printed column.'],
    header: ['kind', 'name', 'value', 'unit', 'as_printed', 'source_id', 'reference', 'quote', 'locator'],
    rows: downloadRows(data, now).map((r) => [r.kind, r.name, r.value, r.unit,
      r.kind === 'published' ? fact(r.name)?.display ?? '' : '', r.source, r.paper, r.quote, r.locator]),
  });
  const actions = h('div', { class: 'cc-row cc-actions' }, [
    button('cc-csv', 'Download the numbers (CSV)', () => downloadFile('cosmic-ray-count.csv', csv(), 'text/csv')),
    button('cc-cite', 'Download the sources (text)', () => downloadFile('cosmic-ray-count-sources.txt', `${citationList()}\n`, 'text/plain')),
    button('cc-bib', 'Download BibTeX', () => downloadFile('cosmic-ray-count.bib', bibtex(), 'application/x-bibtex')),
  ]);

  // ------------------------------------------------------------------ method and what is left out
  const section = (id, title, children, cls) => h('section', { class: cls, 'aria-labelledby': id }, [h('h3', { id }, title), ...children]);
  const method = section('cc-method-head', 'The method', [
    h('p', {}, 'N = π A sin²θ × T × ∫ J(E) dE, the integral taken from your lowest energy upward.'),
    h('p', {}, ['In words: the area, times how much sky a flat array sees out to the steepest angle, times the years, times the flux of cosmic rays above the energy. J(E) is Auger’s fitted spectrum (',
      cite('spectrum_j0', fact('spectrum_j0').locator), '); the counts scatter as Poisson numbers.']),
  ], 'cc-method');
  const omitted = section('cc-left-head', 'What this leaves out', [h('ul', {}, [
    `Energy resolution. The paper’s factors for it are up to about ${fact('correction_lowest').display} at the lowest energies and under ${fact('correction_highest').display} at the highest, so detected counts exceed those from the fitted spectrum.`,
    `The energy scale, known to about ${fact('energy_scale_uncertainty').display}. The spectrum is steep: moving every energy by that much moves this total by about a third, and the count above 5 × 10¹⁹ eV by about two thirds. The paper puts the whole uncertainty of the flux at ${fact('flux_uncertainty_highest').display} at the highest energies.`,
    'The edge of the array, stations out of service, and an array still being built.',
    'Which part of the sky is seen, and any difference between the northern and southern skies: Auger’s southern spectrum is used for every array, Telescope Array included.',
    `Showers steeper than ${fact('auger_theta_max').display} need a different reconstruction and have a different threshold.`,
    'Above log₁₀(E / eV) = 20.2 the paper has no events: numbers there are the fit carried on.',
    'Seeing the fall is a counting test with a normal approximation, against the third power law carried on unchanged.',
  ].map((w) => h('li', {}, w)))], 'cc-left');

  const root = h('div', { class: 'cc-page' }, [
    h('p', { class: 'cc-intro' }, 'The highest-energy cosmic rays are so rare that catching them takes thousands of square kilometres and years of waiting. Change the ground you cover, the time, the sky you accept and the energy.'),
    h('fieldset', { class: 'cc-presets' }, [h('legend', {}, 'Start from a real or planned array'), h('div', { class: 'cc-row' }, presets)]),
    controls,
    total, warns, verdict,
    h('div', { class: 'cc-pair' }, [chartBox, h('figure', { class: 'cc-figure' }, [
      h('p', { class: 'cc-hint' }, [h('span', { class: 'cc-badge' }, 'Illustrative'), ' circle and stations']), mapBox, tileNote, mapNote])]),
    section('cc-fall-head', 'Does the spectrum fall away?', [fallWords], 'cc-fall'),
    actions, table, method, omitted,
  ]);
  host.body.append(root);

  host.method.append(h('p', {}, 'Every input and comparison value, as published:'), h('ul', {}, Object.entries(data.facts).map(([, f]) => h('li', {}, [
    `${f.display}: `, h('q', {}, f.quote), ` (${f.locator}) `, link(f.sources[0], 'source')]))));

  root.addEventListener('click', (event) => {
    const a = event.target.closest?.('a[href^="/atlas/map/"]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    ctx.navigate(state.patchFromLink(a.getAttribute('href')));
  });

  host.setExporter(() => ({
    figures: [chart],
    layout: 'row',
    notes: [
      `${areaText(c.inputs.area)} for ${yearsText(c.inputs.years)}, to ${given(c.inputs.theta)}°, from ${energyText(c.inputs.energy)}: ${amount(c.expected)} events expected.`,
      'Simplified: a fully efficient flat array under Auger’s fitted spectrum (arXiv:2008.06486).',
    ],
  }));

  draw();
  drawMap();
  let width = chartBox.clientWidth;
  const resized = new ResizeObserver(() => {
    if (chartBox.clientWidth === width || !chartBox.clientWidth) return;
    width = chartBox.clientWidth;
    drawChart();
    drawMap();
  });
  resized.observe(chartBox);

  return {
    update(next) {
      const said = JSON.stringify(next.cosmicCount ?? null);
      if (said === address) return; // only the year moved
      address = said;
      view = next.cosmicCount ?? null;
      now = normaliseInputs(data, view || {});
      draw();
      drawMap();
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(spoken);
      resized.disconnect();
      map?.remove();
    },
  };
}
