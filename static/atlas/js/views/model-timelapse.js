// model-timelapse.js — "Watch it being built" on a layer model (models 5.3, amendment A35).
// A model with at least four dated parts gets a button, a slider over months, Play (or, with
// reduced motion, steps only), and the dated steps as text with their sources. At a month,
// exactly the parts dated on or before it are shown; a part with no date appears with the last
// dated one. views/model.js owns the picture: this module only says which parts are not there
// yet (`onChange`). Nothing here knows about three.js.

import { evidenceDetails, h } from '../model3d/layer-list.js';

export const MIN_DATED = 4;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const PLAY_MS = 160;
export const NO_DATE = 'Date not found';
/** A part with no date is left out until the last step, which says nothing about when it went in. */
export const NO_DATE_ROW = `${NO_DATE}: shown at the last step.`;

// ---- pure: which parts, at which month ---------------------------------------
/** "2007-12" -> a count of months, so that months can be walked. */
export const monthNumber = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
export const monthOf = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
export const monthWords = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

export const datedLayers = (bundle) => bundle.layers.filter((l) => l.installed);
export const hasTimelapse = (bundle) => datedLayers(bundle).length >= MIN_DATED;

/** The slider's ends: the month before the first date (nothing is there yet) and the last. */
export function monthRange(bundle) {
  const all = datedLayers(bundle).flatMap((l) => [l.installed, ...(l.installed.count?.steps ?? [])])
    .map((d) => monthNumber(d.month));
  return { min: Math.min(...all) - 1, max: Math.max(...all) };
}

/** The ids of the parts shown at `month`. */
export function visibleAt(bundle, month) {
  const at = monthNumber(month);
  const dated = datedLayers(bundle);
  const last = Math.max(...dated.map((l) => monthNumber(l.installed.month)));
  return new Set(bundle.layers
    .filter((l) => (l.installed ? monthNumber(l.installed.month) <= at : at >= last))
    .map((l) => l.id));
}

/** What a part's row in the list says of its date. Only a dated part can be "not there yet". */
export const rowDate = (layer, absent) => (layer.installed
  ? `Date: ${layer.installed.text}${absent ? '. Not there yet.' : ''}` : NO_DATE_ROW);

/** "6 of 17 parts shown", and while parts with no date are held back, how many those are. */
export function shownWords(bundle, month) {
  const shown = visibleAt(bundle, month);
  const held = bundle.layers.filter((l) => !l.installed && !shown.has(l.id)).length;
  const why = held ? `; ${held} ${held > 1 ? 'have no date and appear' : 'has no date and appears'} at the end` : '';
  return `${shown.size} of ${bundle.layers.length} parts shown${why}.`;
}

/** How many of a group had gone in by `month`. */
export function countAt(count, month) {
  const at = monthNumber(month);
  return count.steps.reduce((n, s) => (monthNumber(s.month) <= at ? s.count : n), 0);
}

/** The groups that went in over time, each once (two parts may hang on the same strings). */
export function countGroups(bundle) {
  const seen = new Map();
  for (const layer of datedLayers(bundle)) {
    const { count } = layer.installed;
    if (!count) continue;
    const key = JSON.stringify([count.total, count.steps.map((s) => [s.month, s.count])]);
    if (!seen.has(key)) seen.set(key, { layer, count });
  }
  return [...seen.values()];
}

/** The dated steps in order: {month, text, what, note, quote, locator, sources}. */
export function steps(bundle) {
  const rows = new Map();
  const add = (date, what) => {
    const key = JSON.stringify([date.month, date.text, date.quote, date.note]);
    if (!rows.has(key)) rows.set(key, { ...date, what: [] });
    if (!rows.get(key).what.includes(what)) rows.get(key).what.push(what);
  };
  // A named group whose parts all share one date reads as the group, not as a list of its parts.
  const together = (layer) => layer.group && bundle.layers.every((l) => l.group !== layer.group
    || (l.installed && l.installed.text === layer.installed.text && l.installed.quote === layer.installed.quote));
  const grouped = new Set(countGroups(bundle).map((g) => g.layer.id));
  for (const layer of datedLayers(bundle)) {
    const { count } = layer.installed;
    if (grouped.has(layer.id)) {
      for (const step of count.steps) add(step, `${step.count} of ${count.total} ${count.word}`);
    }
    add(layer.installed, `${together(layer) ? layer.group : layer.name}${count ? ', all in place' : ''}`);
  }
  return [...rows.values()].sort((a, b) => monthNumber(a.month) - monthNumber(b.month));
}

/** Whether a date reads "by" a month: its source only says the part was in by then. */
export const saysBy = (bundle) => datedLayers(bundle).some((l) => l.installed.text.startsWith('by '));

/** The months at which something changes. */
export const stepMonths = (bundle) => [...new Set(steps(bundle).map((s) => monthNumber(s.month)))];

/** The address's month held inside the model's own range. */
export function clampMonth(bundle, month) {
  const { min, max } = monthRange(bundle);
  return monthOf(Math.min(Math.max(monthNumber(month), min), max));
}

// ---- the controls ---------------------------------------------------------------
/**
 * createTimelapse({bundle, loadSources, reducedMotion, onChange(month | null), announce})
 *   -> {button, transport, element, month, set(month | null), stop(), decorate(listElement, userHidden),
 *       destroy()}
 */
export function createTimelapse({ bundle, loadSources, reducedMotion, onChange, announce }) {
  const { min, max } = monthRange(bundle);
  const changes = stepMonths(bundle);
  let month = null; // "YYYY-MM" while open
  let timer = 0;

  const button = (id, words, on) => {
    const el = h('button', { type: 'button', class: 'text-btn m3-btn', id }, words);
    el.addEventListener('click', on);
    return el;
  };
  const open = button('m3-build', 'Watch it being built', () => {
    set(month ? null : monthOf(changes[0]), { byUser: true });
    if (!month) return;
    transport.parentElement.scrollIntoView({ block: 'start' });
    slider.focus({ preventScroll: true });
  });
  open.setAttribute('aria-pressed', 'false');
  open.setAttribute('aria-controls', 'm3-transport m3-timelapse');

  const slider = h('input', {
    type: 'range', id: 'm3-month', min: String(min), max: String(max), step: '1',
  });
  slider.addEventListener('input', () => { stop(); set(monthOf(Number(slider.value)), { byUser: true }); });
  const now = h('p', { class: 'm3-month-words', id: 'm3-month-words' });
  const earlier = button('m3-earlier', 'Step back', () => jump(-1));
  const later = button('m3-later', 'Next step', () => jump(1));
  const play = reducedMotion ? null : button('m3-play', 'Play', () => (timer ? stop() : start()));
  const tallies = countGroups(bundle).map(({ count }) => {
    const words = h('p', { class: 'm3-tally-words' });
    const marks = h('div', { class: 'm3-tally-marks', 'aria-hidden': 'true' },
      Array.from({ length: count.total }, () => h('span')));
    return { count, words, marks, element: h('div', { class: 'm3-tally' }, [words, marks]) };
  });
  const list = h('ol', { class: 'm3-steps' });
  let rows = [];
  // Built on the first opening: a closed time-lapse adds nothing to the page's own parts and sources.
  const fill = () => { rows = steps(bundle).map((step) => {
    const go = h('button', { type: 'button', class: 'text-btn m3-step-date' }, step.text);
    go.addEventListener('click', () => { stop(); set(step.month, { byUser: true }); });
    const what = step.what.join('; ');
    const element = h('li', { class: 'm3-step-row' }, [
      go, h('span', { class: 'm3-step-what' }, what),
      step.note ? h('span', { class: 'm3-step-note' }, step.note) : null,
      evidenceDetails([{
        label: `${step.text}: ${what}`, quote: step.quote, locator: step.locator, sourceIds: step.sources,
      }], loadSources),
    ]);
    list.append(element);
    return { step, element };
  }); };
  const undated = bundle.layers.filter((l) => !l.installed);
  const by = saysBy(bundle)
    ? ' A date that starts with “by” comes from a source that only says the part was in by then: it may have gone in earlier.' : '';
  // Under the picture, so that what moves and what moves it are seen together.
  const transport = h('div', { class: 'm3-transport', id: 'm3-transport', hidden: true }, [
    now,
    // (above the counts: on a phone two tallies would push the slider off the first screen)
    h('div', { class: 'm3-slider' }, [h('label', { for: 'm3-month' }, 'Month'), slider]),
    ...tallies.map((t) => t.element),
    h('div', { class: 'm3-controls' }, [play, earlier, later]),
  ]);
  const element = h('section', {
    class: 'm3-timelapse', id: 'm3-timelapse', 'aria-labelledby': 'm3-timelapse-name', hidden: true,
  }, [
    h('h3', { class: 'm3-heading', id: 'm3-timelapse-name' }, 'Watch it being built: the dated steps'),
    h('p', { class: 'm3-note', id: 'm3-timelapse-limits' },
      'A simplified picture: each part appears, finished and in its final place, in the month its source '
      + 'gives for putting it in or finishing it; how it was carried and assembled is not drawn. Parts under "not drawn" are '
      + `left out.${by}${tallies.length ? ' The picture adds a group once all of it is in. Which units went in '
        + 'first is not drawn from data: the marks count them and are not positions.' : ''}`),
    list,
    undated.length ? h('p', { class: 'm3-note', id: 'm3-undated' },
      `${NO_DATE}, so shown with the last dated step: ${undated.map((l) => l.name).join('; ')}.`) : null,
  ]);

  /** `spoken` carries the counts too: on screen they stand beside their marks. */
  function summary(spoken = false) {
    const shown = visibleAt(bundle, month).size;
    const counted = spoken
      ? tallies.map((t) => ` ${countAt(t.count, month)} of ${t.count.total} ${t.count.word}.`) : [];
    const empty = shown ? '' : ' The picture stays empty until a part is all in.';
    return `${monthWords(month)}: ${shownWords(bundle, month)}${counted.join('')}${empty}`;
  }

  let said = '';
  function paint() {
    open.setAttribute('aria-pressed', String(Boolean(month)));
    element.hidden = !month;
    transport.hidden = !month;
    if (!month) return;
    if (!rows.length) fill();
    const at = monthNumber(month);
    slider.value = String(at);
    slider.setAttribute('aria-valuetext', monthWords(month));
    now.textContent = summary();
    earlier.disabled = !changes.some((m) => m < at);
    later.disabled = !changes.some((m) => m > at);
    for (const tally of tallies) {
      const n = countAt(tally.count, month);
      tally.words.textContent = `${n} of ${tally.count.total} ${tally.count.word}`;
      [...tally.marks.children].forEach((mark, i) => mark.classList.toggle('is-in', i < n));
    }
    for (const { step, element: row } of rows) {
      row.classList.toggle('is-done', monthNumber(step.month) <= at);
      row.classList.toggle('is-now', monthNumber(step.month) === at);
    }
  }

  /** `byUser`: say what changed; an address being restored is not announced. */
  function set(next, { byUser = false } = {}) {
    const value = next ? clampMonth(bundle, next) : null;
    if (value === month) return;
    month = value;
    if (!month) stop();
    paint();
    onChange(month, byUser);
    // Said when the parts or a count change, not at every month the slider passes.
    const words = month ? summary(true) : 'The whole detector is shown.';
    const key = month ? words.replace(/^[^:]*:/, '') : '';
    if (byUser && key !== said) announce(words);
    said = key;
  }

  function jump(by) {
    stop();
    const at = monthNumber(month);
    const target = by > 0 ? changes.find((m) => m > at) : [...changes].reverse().find((m) => m < at);
    if (target !== undefined) set(monthOf(target), { byUser: true });
  }

  function start() {
    if (monthNumber(month) >= max) set(monthOf(min), { byUser: true });
    play.textContent = 'Pause';
    timer = window.setInterval(() => {
      set(monthOf(monthNumber(month) + 1), { byUser: true });
      if (monthNumber(month) >= max) stop();
    }, PLAY_MS);
  }

  function stop() {
    window.clearInterval(timer);
    timer = 0;
    if (play) play.textContent = 'Play';
  }

  /** Each row of the list of parts says when it went in; a part not there yet cannot be shown. */
  function decorate(list, userHidden) {
    const there = month ? visibleAt(bundle, month) : null;
    for (const pick of list.querySelectorAll('button.m3-pick[data-layer]')) {
      const layer = bundle.layers.find((l) => l.id === pick.dataset.layer);
      pick.querySelector('.m3-row-date')?.remove();
      const eye = pick.parentElement.querySelector('.m3-eye');
      const absent = Boolean(there && !there.has(layer.id));
      eye.disabled = absent;
      if (!there) continue;
      pick.append(h('span', { class: 'm3-row-detail m3-row-date' }, rowDate(layer, absent)));
      if (absent && !userHidden.has(layer.id)) pick.parentElement.classList.add('is-hidden');
    }
  }

  return {
    button: open,
    transport,
    element,
    get month() { return month; },
    set,
    stop,
    decorate,
    destroy: stop,
  };
}
