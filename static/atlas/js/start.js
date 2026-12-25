// start.js — the front door (#start-card).
//
// A first visit (a bare /atlas: no hash, no query, nothing remembered) opens on a
// card over the stage with four picture tiles (a detector to walk into, a beam, the
// underground, the big results), each a real deep link, and the globe itself. The
// questions, the tour, the how-to, Browse results and Search are one click down in
// "Questions and help". The header's "Start" button reopens it with that closed; the
// Menu's "Questions, tours and help" opens it with that open. Return visitors
// and anyone arriving through a shared link — which always carries a hash or a query
// — never see it unasked.
//
// A "Take a tour" row leads those options when the data build carries guided tours (js/tours.js):
// it opens the Tours list. The row is hidden otherwise, and its text counts the tours.
//
// The card is a non-modal dialog: labelled, described, focused when it opens,
// dismissed by Escape or its close button. Dismissing it by any route remembers that
// (localStorage, wrapped in try/catch: a private window or blocked storage just means
// it shows again next time). `?welcome=0` skips it for one load, which is what the
// browser tests and an embedder want; nothing is stored for that.

import * as state from './state.js';
import { visitHref } from './tour-link.js';
import { routeOf } from './address.js';

export const STORAGE_KEY = 'hep-atlas.start-here';

// The camera the globe frames behind the card, for a globe that can be told where to
// look (`globeApi.showView`): North America and the western edge of Europe, one hemisphere
// that holds Fermilab, its neutrino beam to South Dakota and CERN with Gran Sasso at the far
// limb. Nothing is named at this height (globe.js LABEL_ALTITUDE): the glyphs, the cluster
// numbers and the beam arcs are what show.
export const FIRST_VIEW = { lat: 44, lng: -70, altitude: 1.8 };

function readDismissed() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'dismissed';
  } catch (error) {
    return false;
  }
}

function writeDismissed() {
  try {
    window.localStorage.setItem(STORAGE_KEY, 'dismissed');
  } catch (error) {
    // Storage is unavailable; the card will simply show again next visit.
  }
}

/** True for a bare /atlas with nothing remembered: the only time the card opens unasked. */
export function isFirstVisit(loc = window.location) {
  if (routeOf(loc) || loc.hash || loc.search) return false;
  return !readDismissed();
}

/**
 * Wires the card. `getGlobe()` returns the globe API once it exists (or null).
 * Returns { openFirstVisit, open, close }.
 */
export function createStartHere({
  card, reopenButton, helpButton = null, searchInput, getGlobe, firstVisit, tours = false, tourCount = null, defaultYear = null,
}) {
  // The header's "Start" and the Menu's "Questions, tours and help" both open the card.
  const openers = [reopenButton, helpButton].filter(Boolean);
  if (!card) return { openFirstVisit() {}, open() {}, close() {} };
  const toursRow = document.getElementById('start-tours');
  if (toursRow) {
    toursRow.hidden = !tours;
    const hint = document.getElementById('start-tours-hint');
    if (hint && tourCount) {
      hint.textContent = `${tourCount} short, sourced walk${tourCount === 1 ? '' : 's'} through the Atlas, each with a question or two on the way`;
    }
  }
  const more = card.querySelector('#start-more');
  const arrivedAt = window.location?.pathname;
  let opener = null;
  let before = null; // what had focus when the card opened, for a card that was opened by no control
  let lastRoute = null;

  const isOpen = () => !card.hidden;

  function refreshLinks() {
    for (const link of card.querySelectorAll('a[data-start-link]')) {
      const target = link.dataset.startHref || link.getAttribute('href');
      link.dataset.startHref = target;
      link.setAttribute('href',visitHref(target,window.location.search));
    }
  }


  function frameGlobe() {
    const globe = getGlobe && getGlobe();
    // `clearOf` frames the view in the part of the stage the card leaves free.
    if (globe && typeof globe.showView === 'function') globe.showView({ ...FIRST_VIEW }, { clearOf: card });
  }

  function open({ trigger = null, frame = false } = {}) {
    refreshLinks();
    // A row of the Menu (or of the phone's sheet) is hidden again by now: focus goes back to Menu.
    opener = (trigger?.closest('.menu-popover') && document.getElementById('menu-btn'))
      || (trigger?.closest('.phone-section') && document.getElementById('phone-filters-btn'))
      || trigger;
    before = document.activeElement && document.activeElement !== document.body && !card.contains(document.activeElement)
      ? document.activeElement : null;
    card.hidden = false;
    document.body.classList.add('door-open');
    // Set on every opening, so what was open last time never carries over.
    const help = !!helpButton && trigger === helpButton;
    if (more) more.open = help;
    card.scrollTop = 0;
    for (const button of openers) button.setAttribute('aria-expanded', 'true');
    lastRoute = routeKey(state.get());
    (help && more ? more.querySelector('summary') : card).focus({ preventScroll: true });
    if (frame) frameGlobe();
  }

  function close({ remember = true, restoreFocus = true } = {}) {
    if (!isOpen()) return;
    // Focus was in the card, or had fallen to the page (a click on the card's empty space): it goes back
    // to what opened the card, else to what had it before, else to the search box. Never to the body.
    const hadFocus = card.contains(document.activeElement) || document.activeElement === document.body;
    card.hidden = true;
    document.body.classList.remove('door-open');
    for (const button of openers) button.setAttribute('aria-expanded', 'false');
    if (remember) writeDismissed();
    if (restoreFocus && hadFocus) {
      const back = [opener, before, searchInput].find((el) => el && el.isConnected && !el.disabled);
      if (back) back.focus({ preventScroll: true });
    }
    opener = null;
    before = null;
  }

  // A list (the results) has no control of its own to take the focus that the card held: it goes
  // to the list's heading, once drawn, so a keyboard or screen-reader user is not left on the page.
  function focusList() {
    window.requestAnimationFrame(() => {
      const heading = document.querySelector('#mode-panel h2');
      if (!heading || (document.activeElement !== document.body && !card.contains(document.activeElement))) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    });
  }

  card.addEventListener('keydown', (event) => {
    const blank = document.getElementById('tour-blank');
    if ((!blank || blank.hidden) && ['Enter',' '].includes(event.key) && event.target.closest('a,button')) event.stopPropagation();
  });

  card.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-start-link]');
    if (link) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      close({ restoreFocus: false });
      const patch=state.destinationFromLink(link.getAttribute('href'),{defaultYear});
      const previous=state.get()?.entity;
      const sameView=patch.entity?.type==='view' && previous?.type==='view' && patch.entity.slug===previous.slug;
      // Starting a question is an entry point even when its view is already open.
      if(patch.entity?.type==='view'){
        const view=document.getElementById('view-host');if(view)view.scrollTop=0;
      }
      state.navigate(patch);
      if(sameView)document.getElementById('view-title')?.focus({preventScroll:true});
      if(patch.mode && !patch.entity)focusList();
      return;
    }
    const button = event.target.closest('[data-start-action]');
    if (!button) return;
    const action = button.dataset.startAction;
    close({ restoreFocus: false });
    if (action === 'results') { state.navigate({ mode: 'results', entity: null }); focusList(); }
    else if (action === 'search' && searchInput) searchInput.focus();
    // "globe" and "close": closing is all there is to do.
  });

  for (const button of openers) {
    button.addEventListener('click', () => {
      // "Start" opens and closes; the help row only ever opens.
      if (isOpen() && button !== helpButton) close({ remember: false });
      else open({ trigger: button });
    });
  }

  // Escape closes the card before it closes anything behind it; the search box keeps
  // its own Escape (it closes its suggestion list).
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen() || event.target === searchInput) return;
    const blank = document.getElementById('tour-blank');
    if (blank && !blank.hidden) return; // The presenter consumes the first key to unblank.
    event.stopPropagation();
    close();
  }, true);

  // Picking something elsewhere — a marker, a search result, a mode — is the person
  // having started; the card gets out of the way (and is remembered as done).
  state.subscribe((current) => {
    if (!isOpen()) return;
    const key = routeKey(current);
    if (key !== lastRoute) close({ restoreFocus: false });
    else refreshLinks();
  });

  return {
    open,
    close,
    /** The one place the card opens unasked: a first visit. */
    openFirstVisit() {
      if (!firstVisit) return;
      // Nor does it open over a record or a page picked while the rest was still loading.
      if (window.location?.pathname !== arrivedAt) return;
      // Someone who is already typing a search has found a way in: the card would take the keyboard and shut the list.
      if (searchInput && (searchInput.value.trim() || document.activeElement === searchInput)) return;
      open({ frame: true });
    },
  };
}

function routeKey(current) {
  if (!current) return '';
  const entity = current.entity ? `${current.entity.type}/${current.entity.slug}` : '';
  return `${entity}|${current.mode || ''}`;
}
