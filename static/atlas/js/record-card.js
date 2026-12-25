// record-card.js — the card that opens every record: a lifecycle bar (or a sentence saying
// no dates are recorded) and three to five key numbers. The numbers come from card-facts.js
// (pure); this file draws them. The plain sentence under it is the panel's own summary,
// folded by summary.js. Loaded the first time a record is opened, never for the first screen.
//
// The card holds no .status-badge, .panel-subtitle, [data-summary], .kv-list or
// .panel-section: the panel's own are the first of each in the record.
import { cardFacts, experimentName } from './card-facts.js';
import { monthIndex, monthToYear, statusForTimeline, fmtInterval, titleCase } from './model.js';
import { readableText } from './tex.js';
import * as loader from './loader.js';
import * as provenance from './provenance.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const c of [].concat(children)) if (c != null) el.append(c);
  return el;
}
const s = (tag, attrs) => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
// A figure may carry plain-text exponents ("1.75 x 10^-40") and TeX.
const readable = (text) => readableText(String(text).replace(/~/g, '≈').replace(/(\d)\s*x\s*10\^/g, '$1 × 10^').replace(/\^([+-]?\d+(?:\.\d+)?)/g, '^{$1}'));

const thisYear = () => new Date().getFullYear();

// ---- numbers ----------------------------------------------------------------
const MARK = {
  sourced: ['source', 'Show the source of this number'],
  date: ['source', 'Show the source of this date'],
  count: ['counted', 'Counted from the records in the Atlas'],
  derived: ['worked out', 'Worked out from recorded values'],
};
let evidenceBoxes = 0;

function factTile(fact, ownerId, evidence, opener) {
  const sourced = (fact.kind === 'sourced' || fact.kind === 'date') && fact.pointer;
  const opens = fact.kind === 'count' && fact.opens && opener && opener.has(fact.opens);
  const [word, why] = MARK[fact.kind];
  const figure = h('span', { class: `rc-figure${fact.worded ? ' is-worded' : ''}` },
    [readable(fact.figure), fact.unit ? h('span', { class: 'rc-unit' }, ` ${readable(fact.unit)}`) : null]);
  const label = h('span', { class: 'rc-label' }, fact.note ? `${readable(fact.label)} (${readable(fact.note)})` : readable(fact.label));
  const kids = [figure, ' ', label, ' ', h('span', { class: 'rc-mark', title: fact.detail ? readable(fact.detail) : why }, fact.mark || word),
    fact.kind === 'derived' && fact.detail ? h('span', { class: 'visually-hidden' }, ` ${fact.detail}`) : null];
  const attrs = { class: 'rc-fact', 'data-key': fact.key, 'data-kind': fact.kind };
  if (!sourced && !opens) return h('li', attrs, kids);
  const button = h('button', { type: 'button', class: 'rc-fact-btn' }, kids);
  if (sourced) {
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', evidence.id);
    button.addEventListener('click', () => showEvidence(button, fact, fact.of || ownerId, evidence));
  } else {
    button.addEventListener('click', () => opener.open(fact.opens));
  }
  return h('li', attrs, button);
}

async function showEvidence(button, fact, id, box) {
  const wasOpen = button.getAttribute('aria-expanded') === 'true';
  for (const b of box.parentNode.querySelectorAll('.rc-fact-btn[aria-expanded]')) b.setAttribute('aria-expanded', 'false');
  box.hidden = wasOpen;
  if (wasOpen) return;
  button.setAttribute('aria-expanded', 'true');
  const isOpen = () => button.getAttribute('aria-expanded') === 'true';
  box.replaceChildren(h('p', { class: 'loading-note', role: 'status' }, 'Loading the source…'));
  try {
    const [claims, sources] = await Promise.all([loader.getProvenance(), loader.getSources()]);
    if (!isOpen()) return;
    const mine = Object.fromEntries(Object.entries(claims[id] || {}).filter(([p]) => p === fact.pointer || p.startsWith(`${fact.pointer}/`)));
    const items = provenance.renderClaimItems(mine, sources, box.recordOf(id));
    box.replaceChildren(...[
      fact.detail ? h('p', { class: 'rc-detail' }, readable(fact.detail)) : null,
      items.length ? h('ul', { class: 'source-list' }, items)
        : h('p', { class: 'empty-note' }, 'The Atlas holds no quote for this value. Its record’s sources are listed under Sources.'),
    ].filter(Boolean));
  } catch (error) {
    if (!isOpen()) return;
    box.replaceChildren(h('p', { class: 'error-note', role: 'alert' }, `Could not load the source: ${error.message}`));
  }
}

// ---- lifecycle bar ----------------------------------------------------------
const BAND = { active: 'active', upgrade: 'upgrade', commissioning: 'construction', construction: 'construction', proposed: 'planned', approved: 'planned', planned: 'planned', completed: 'completed', decommissioned: 'retired', shutdown: 'retired', cancelled: 'retired' };
const monthOf = (d) => {
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(typeof d === 'string' ? d : (d && d.date) || '');
  return m ? monthIndex(Number(m[1]), Number(m[2] || 1)) : null;
};
const plannedRows = (record, last) => (record.intervals || [])
  .filter((iv) => (iv.start && iv.start.planned) || iv.status === 'planned')
  .map((iv) => [monthOf(iv.start), monthOf(iv.end), iv]).filter(([a]) => a != null && a >= last - 1);

/** `{ from, to, bands, words }` in months from a record's status segments, or null. */
export function lifecycleOf(record) {
  const segments = (record.state_segments || []).filter(([, , status]) => status !== 'unrecorded');
  if (!segments.length) return null;
  const from = segments[0][0];
  const last = segments[segments.length - 1][1];
  const plans = plannedRows(record, last);
  const bands = segments.map(([a, b, status, certainty]) => ({ a, b: b + 1, tone: BAND[status] || 'completed', soft: certainty !== 'certain' }));
  for (const [a, b] of plans) bands.push({ a: Math.max(a, last), b: b != null ? b : a + 24, tone: 'planned', planned: true });
  return { from, to: Math.max(last + 1, ...bands.map((x) => x.b)), bands, words: words(segments, plans) };
}
function words(segments, plans) {
  const runs = [];
  for (const [a, b, status, certainty] of segments) {
    const prev = runs[runs.length - 1];
    if (prev && prev.status === status) prev.b = b;
    else if (certainty === 'certain' || b - a > 11) runs.push({ a, b, status });
  }
  return [...runs.map((r) => `${titleCase(r.status)} ${monthToYear(r.a)}${monthToYear(r.b) !== monthToYear(r.a) ? `–${monthToYear(r.b)}` : ''}`),
    ...plans.map(([a, , iv]) => `Planned ${monthToYear(a)}: ${readable(iv.label || 'next step')}`)].join('; ');
}

function drawBar(life, { mark = null, markText = '', caption, title = '' }) {
  const span = Math.max(12, life.to - life.from);
  const x = (m) => ((m - life.from) / span) * 100;
  const svg = s('svg', { class: 'rc-bar-svg', viewBox: '0 0 100 10', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });
  svg.append(s('rect', { class: 'rc-bar-track', x: 0, y: 0, width: 100, height: 10 }));
  for (const b of life.bands) svg.append(s('rect', { class: `rc-band is-${b.tone}${b.soft ? ' is-soft' : ''}${b.planned ? ' is-plan' : ''}`, x: x(b.a), y: 0, width: Math.max(0.6, x(b.b) - x(b.a)), height: 10 }));
  if (mark != null && mark >= life.from && mark <= life.to) svg.append(s('rect', { class: 'rc-bar-now', x: Math.min(99.2, x(mark)), y: 0, width: 0.8, height: 10 }));
  const running = life.to - 1 >= monthIndex(thisYear(), 1) && !life.bands.some((b) => b.planned);
  return h('span', { class: 'rc-bar' }, [title ? h('span', { class: 'rc-bar-title' }, title) : null, svg, h('span', { class: 'rc-bar-ends' }, [
    h('span', {}, String(monthToYear(life.from))),
    // Under its mark, as far as the two end years leave room.
    markText ? h('span', mark != null ? { class: 'rc-bar-mark is-placed', style: `left:${Math.min(85, Math.max(15, x(mark))).toFixed(1)}%` } : { class: 'rc-bar-mark' }, markText) : null,
    h('span', {}, running ? 'today' : String(monthToYear(life.to - 1)))]),
  h('span', { class: 'visually-hidden' }, caption)]);
}

/** For what has no lifecycle of its own (a topic, an institution, a person): how many of
 * its records ran each year, up to the present. Null when none has a date. */
export function activityOf(rows, toYear = thisYear()) {
  const starts = rows.flatMap((r) => (r.state_segments || []).slice(0, 1).map((g) => monthToYear(g[0])));
  const first = Math.min(...starts);
  if (!Number.isFinite(first) || first > toYear) return null;
  const years = [];
  for (let y = first; y <= toYear; y += 1) {
    years.push([y, rows.filter((r) => { const st = statusForTimeline(r.state_segments, { year: y }); return st && st.status === 'active'; }).length]);
  }
  return years.some(([, n]) => n) ? years : null;
}
function drawActivity(years, noun) {
  const max = Math.max(1, ...years.map(([, n]) => n));
  const w = 100 / years.length;
  const svg = s('svg', { class: 'rc-bar-svg is-activity', viewBox: '0 0 100 24', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });
  years.forEach(([, n], i) => { const t = (n / max) * 24; svg.append(s('rect', { class: 'rc-band is-active', x: i * w, y: 24 - t, width: w * 0.8, height: t })); });
  const top = years.find(([, n]) => n === max);
  const text = `${noun} active each year, ${years[0][0]} to ${years[years.length - 1][0]}: most in ${top[0]}, ${max}.`;
  return h('span', { class: 'rc-bar' }, [svg, h('span', { class: 'rc-bar-ends' }, [
    h('span', {}, String(years[0][0])), h('span', { class: 'rc-bar-mark' }, `${noun} active`), h('span', {}, String(years[years.length - 1][0]))]),
  h('span', { class: 'visually-hidden' }, text)]);
}

// ---- the card ---------------------------------------------------------------
/** "11 active in 2026": the status of a record that has no lifecycle of its own. */
export function activeLine(rows, timelineState = {}) {
  const when = timelineState.range ? `${timelineState.range[0]}–${timelineState.range[1]}` : String(timelineState.year || thisYear());
  const state = timelineState.range || timelineState.year ? timelineState : { year: thisYear() };
  const n = rows.filter((r) => { const st = statusForTimeline(r.state_segments, state); return st && st.status === 'active'; }).length;
  return `${n || 'None'} active in ${when}`;
}

/**
 * The card of one record. `ctx`: { atlas, results, documents, institutions, membership,
 * timelineState, recordOf(id), life, opener }. `life` is `{ record, date }` when the bar is
 * another record's (a result is dated on its experiment's bar) or `{ rows, noun }` for an
 * activity strip. `opener` is `{ has(name), open(name) }` over the panel's sections, so a
 * counted number is a button only where there is something to open.
 */
export function recordCard(type, id, record, ctx) {
  const { atlas, results = [], documents = [], timelineState = {}, institutions = null, membership = null, life = null, recordOf = () => record, opener = null } = ctx;
  const facts = cardFacts(type, record, { atlas, results, documents, timelineState, institutions, membership });
  const card = h('section', { class: 'record-card', 'aria-label': 'At a glance', 'data-type': type });
  let bar = null;
  let rows = [];
  if (life && life.rows) {
    const years = activityOf(life.rows);
    bar = years && drawActivity(years, life.noun);
  } else {
    const owner = life ? life.record : record;
    const span = owner && lifecycleOf(owner);
    if (span) {
      const at = life && life.date ? monthOf(life.date) : timelineState.range ? null : monthIndex(timelineState.year || thisYear(), 7);
      if (life && at != null) { span.from = Math.min(span.from, at); span.to = Math.max(span.to, at + 6); }
      bar = drawBar(span, {
        mark: at,
        markText: life && life.date ? String(life.date).slice(0, 4) : '',
        // A bar borrowed from another record says whose it is.
        title: life ? `Life of the ${experimentName(owner)} experiment` : '',
        caption: `${life ? `${owner.name}: ` : ''}${span.words}`,
      });
      rows = owner.intervals || [];
    }
  }
  if (bar && rows.length) {
    card.append(h('details', { class: 'rc-life' }, [h('summary', {}, bar),
      h('ul', { class: 'entity-list rc-life-list' }, rows.map((iv) => h('li', {}, readable(`${iv.label ? `${titleCase(iv.label)}: ` : ''}${titleCase(iv.status || '')} (${fmtInterval(iv.start, iv.end) || '?–present'})`))))]));
  } else if (bar) card.append(h('div', { class: 'rc-life is-plain' }, bar));
  else {
    // A record can have dates and no active year (every experiment of a topic still only
    // proposed): "no dates" would then be untrue.
    const dated = life && life.rows && life.rows.some((r) => (r.state_segments || []).length);
    card.append(h('p', { class: 'rc-life-none' }, dated
      ? `None of the ${life.noun.toLowerCase()} here has a recorded active year.`
      : 'No dates recorded in the Atlas.'));
  }
  if (facts.length) {
    evidenceBoxes += 1;
    const evidence = h('div', { class: 'rc-evidence', id: `rc-evidence-${evidenceBoxes}`, 'aria-live': 'polite', hidden: '' });
    evidence.recordOf = recordOf;
    card.append(h('ul', { class: 'rc-facts', 'data-count': facts.length }, facts.map((f) => factTile(f, id, evidence, opener))), evidence);
  }
  if (facts.length < 3) card.append(h('p', { class: 'rc-few' }, 'The Atlas holds few numbers for this record.'));
  if (facts.some((f) => f.kind === 'count')) card.append(h('p', { class: 'rc-note' }, 'Counted: records in the Atlas, which is not complete.'));
  return card;
}
