// app.js — HEP Atlas bootstrap. Wires loader, state, globe (or fallback),
// timeline, panels, modes and search together. No inline scripts anywhere:
// this file and everything it imports are same-origin <script type="module">.

import * as loader from './loader.js';
import * as state from './state.js';
import * as globeModule from './globe.js';
import { createTimeline } from './timeline.js';
import * as panels from './panels.js';
import * as modes from './modes.js';
import * as search from './search.js';
import * as filtersModule from './filters.js';
import { createChrome } from './chrome.js';
import { createHeaderMenus } from './header-menus.js';
import * as classroom from './classroom.js';
import * as startModule from './start.js';
import { createViewHost } from './views/host.js';
import { mountTray } from './research/compare-tray.js';
import * as tourModule from './tours.js';
import { getView, parseViewSlug, viewSearchEntries } from './views/registry.js';
import { syncPageTitle } from './page-title.js';
import * as exportLazy from './export-lazy.js';
import {
  buildIndex, topicMarkerIds, statusForTimeline,
} from './model.js';
import {
  facilityKeyEntries, buildGlyph, cssToken, beamKeyGlyph,
} from './globeicons.js';

const els = {
  dataNotice: document.getElementById('data-notice'),
  versionLabel: document.getElementById('data-version-label'),
  bannerLabel: document.getElementById('fixture-banner'),
  globeContainer: document.getElementById('globe-container'),
  fallbackContainer: document.getElementById('fallback-container'),
  modePanel: document.getElementById('mode-panel'),
  detailPanel: document.getElementById('detail-panel'),
  timelineBar: document.getElementById('timeline-bar'),
  modeButtons: document.getElementById('mode-buttons'),
  arcsToggle: document.getElementById('arcs-toggle'),
  arcsAutoOffNote: document.getElementById('arcs-auto-off-note'),
  filtersControls: document.getElementById('filters-controls'),
  legend: document.getElementById('marker-legend'),
  keyGlobe: document.getElementById('key-globe'),
  searchInput: document.getElementById('atlas-search'),
  searchResults: document.getElementById('search-results'),
  shareBtn: document.getElementById('share-link'),
  shareStatus: document.getElementById('share-status'),
  errorBanner: document.getElementById('atlas-error'),
  errorMessage: document.getElementById('atlas-error-message'),
  retryBtn: document.getElementById('atlas-retry'),
};

// P1-4 (docs/atlas-worklog/REVIEW_performance.md): on a slow or offline
// connection the page used to sit blank with no spinner and no text. These
// two states are the fix — both are plain visible text in an aria-live
// region, not a purely visual spinner, and the error state names what
// failed and offers a real retry instead of leaving the globe stage empty.
function showError(message) {
  if (els.errorMessage) els.errorMessage.textContent = message;
  if (els.errorBanner) els.errorBanner.classList.remove('hidden');
  setNotice(null);
}

if (els.retryBtn) {
  els.retryBtn.addEventListener('click', () => window.location.reload());
}

/** Loads a vendored script. `dropFrames`: an animation frame the script asks for while it
 * is itself being read is not granted. globe.gl makes throw-away copies of its layers as
 * its file is read (to list their settings) and each starts a frame ticker that nothing
 * ever stops: four callbacks on every animation frame for as long as the page lives, with
 * nothing to do. The globe that is drawn is made later and is not touched by this. */
function loadVendorScript(src, { dropFrames = false } = {}) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    let restore = () => {};
    if (dropFrames) {
      const request = window.requestAnimationFrame;
      window.requestAnimationFrame = (callback) => (document.currentScript === script ? 0 : request.call(window, callback));
      restore = () => { window.requestAnimationFrame = request; };
    }
    script.onload = () => { restore(); resolve(); };
    script.onerror = () => { restore(); reject(new Error(`Failed to load ${src}`)); };
    document.head.appendChild(script);
  });
}

function setNotice(text) {
  if (!text) {
    els.dataNotice.classList.add('hidden');
    els.dataNotice.textContent = '';
    return;
  }
  els.dataNotice.textContent = text;
  els.dataNotice.classList.remove('hidden');
}

function legendItem(art, label) {
  const item = document.createElement('span');
  item.className = 'legend-item';
  if (art) {
    art.setAttribute('aria-hidden', 'true');
    item.classList.add('has-art');
    item.append(art);
  }
  item.append(label);
  return item;
}

function legendGroup(title, items, { id } = {}) {
  const group = document.createElement('div');
  group.className = 'legend-group';
  if (id) group.id = id;
  const heading = document.createElement('strong');
  heading.textContent = title;
  group.append(heading, ...items);
  return group;
}

// A picture of something the Key explains, in a box of one width so the words beside
// the pictures of a group start at one place.
function keyArt(...nodes) {
  const art = document.createElement('span');
  art.className = 'key-art';
  art.append(...nodes);
  return art;
}

function renderLegend() {
  // Everything drawn here is the thing the globe draws — the facility glyphs are the
  // very SVGs the globe's markers are, the cluster badge and the site dots come from
  // the same glyph builder, the beam arcs are copies of the arcs' own colours and
  // dashes — so the Key cannot drift from what it explains.
  els.legend.innerHTML = `
    <div class="legend-group" id="legend-facility-kinds"><strong>Shape and colour: what kind of place</strong></div>
    <div class="legend-group"><strong>Dots: member institutions (with a collaboration)</strong>
      <span class="legend-item"><i class="dot solid"></i>Confirmed / counted</span>
      <span class="legend-item"><i class="dot hollow"></i>Uncounted / historical</span>
    </div>
    <div class="legend-group"><strong>Location precision</strong>
      <span class="legend-item"><i class="dot approximate"></i>Approximate location (campus-grade coordinate)</span>
    </div>`;
  const kinds = els.legend.querySelector('#legend-facility-kinds');
  for (const entry of facilityKeyEntries()) {
    const item = document.createElement('span');
    item.className = 'legend-item';
    entry.svg.setAttribute('aria-hidden', 'true');
    item.append(entry.svg, entry.label);
    kinds.append(item);
  }

  if (!els.keyGlobe) return;
  // A cluster: the dark disc with its amber ring, and the count the globe prints in it.
  const badge = document.createElement('span');
  badge.className = 'key-badge';
  const count = document.createElement('b');
  count.textContent = '3';
  badge.append(buildGlyph({
    shape: 'cluster', color: cssToken('--globe-amber', '#f2b441'), size: 26,
  }), count);
  els.keyGlobe.replaceChildren(
    legendGroup('Rings', [
      legendItem(keyArt(badge), 'Cluster of places close together; the number is how many'),
    ]),
    legendGroup('Lines: particle beams', [
      legendItem(keyArt(beamKeyGlyph({ running: true })), 'Beam running: a bright line, flowing'),
      legendItem(keyArt(beamKeyGlyph({ running: false })), 'Beam under construction or ended: a dotted, dimmer line'),
    ]),
  );
}

// The local map (js/localmap.js, with its styles) is fetched with the first map route, not on
// the first screen.
let localmap = null;
let mapTicket = 0; // each route change: a map still on its way for an older one is dropped

/** True for a route that takes the whole stage, so that the globe is not on screen. */
function coversGlobe(entity) {
  return !!entity && (entity.type === 'view' || entity.type === 'map');
}

/** Where the map would have been, when its module could not be fetched. */
/** In the map's place while its code and the records' details are on their way. */
function showMapLoading() {
  const box = document.createElement('section');
  box.className = 'map-view map-loading';
  box.style.display = 'block';
  const note = document.createElement('p');
  note.className = 'loading-note';
  note.setAttribute('role', 'status');
  note.style.margin = 'var(--space-4)';
  note.textContent = 'Loading the local map…';
  box.appendChild(note);
  document.getElementById('atlas-main').appendChild(box);
}

function showMapLoadError(retry, leave) {
  const box = document.createElement('section');
  box.className = 'map-view map-load-error';
  box.style.display = 'block';
  const inner = document.createElement('div');
  inner.className = 'view-error';
  inner.setAttribute('role', 'alert');
  inner.style.margin = 'var(--space-4)';
  const message = document.createElement('p');
  message.textContent = exportLazy.LOAD_FAILED;
  inner.appendChild(message);
  for (const [label, action] of [['Try again', retry], ['Back to globe', leave]]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'text-btn';
    button.textContent = label;
    button.style.marginRight = 'var(--space-3)';
    button.addEventListener('click', action);
    inner.appendChild(button);
  }
  box.appendChild(inner);
  document.getElementById('atlas-main').appendChild(box);
  exportLazy.refreshExportButton();
}

async function main() {
  // The header's Browse and Menu popovers. First, so that an open one takes Escape before the
  // map, the tour or a record behind it; `chrome` is made below, before anything can be pressed.
  let chrome = null;
  createHeaderMenus({
    pairs: [['browse-btn', 'browse-popover'], ['menu-btn', 'menu-popover']],
    onOpen: (button) => {
      chrome?.closeKey();
      // Closing the save-image dialog puts focus back where it was opened from: not here.
      if (exportLazy.closeDialog()) button.focus({ preventScroll: true });
    },
  });
  // The map's Escape (the depth diagram, then the drawer) answers first, ahead of every other
  // capture listener registered below.
  document.addEventListener('keydown', (event) => localmap?.onEscape(event), true);

  // Read the URL before anything else. The components created below call
  // state.navigate() as they initialise, and navigate() rebuilds the address
  // from the current state — so if the route has not been parsed yet, the
  // entity in a shared link is written out of the URL before it is ever read,
  // and every deep link opens the globe with no panel.
  // Decided from the address as it arrived — the timeline rewrites it (?y=) as it starts.
  const firstVisit = startModule.isFirstVisit();
  state.init();
  state.openLinksInPage();

  // The header's Key and Filters buttons answer from the first paint, not only once
  // the data has arrived (the Key's marker legend needs none of it).
  renderLegend();
  chrome = createChrome();
  // Projector theme button, embed link and timeline (answers from the first paint too).
  classroom.init();

  // Visible text in an aria-live region (#data-notice is role="status"),
  // shown for the whole cold-load fetch below, not just the initial probe —
  // on a throttled connection this is what used to be a blank globe stage
  // with no explanation (P1-4).
  setNotice('Loading HEP Atlas… this can take a few seconds on a slow connection.');

  const { notice, error } = await loader.init();
  // On a non-dev host with no generated bundle, loader.init() reports an
  // error instead of a base path (see loader.js's resolveBase): showing the
  // fixture tree there would masquerade development data as the real atlas.
  // Stop before any get*() call, which would otherwise fail against a null
  // base with a confusing "nullmanifest.json" message.
  if (error) {
    showError(error);
    return;
  }

  // Only what the first view needs. institutions.json is half a megabyte and
  // is not read until a collaboration or an institution is opened; search.json
  // waits for the first use of the search box (search.init below).
  const [manifest, atlas] = await Promise.all([loader.getManifest(), loader.getAtlas()]);
  // results.json and documents.json are not part of the first screen either. Each arrives
  // with the first thing that reads it: a record panel, the Results or Documents list
  // (modes.js), the search box, a view, the globe's selection for a result (applyEffective)
  // or the page without WebGL (useFallback). An address that opens on one of the two lists
  // is given its data before the first draw, as it always was.
  const opening = state.get();
  const lists = {
    results: opening.mode === 'results' ? await loader.getResults() : null,
    documents: opening.mode === 'docs' ? await loader.getDocuments() : null,
  };

  // Replace the loading text with the fixture-fallback notice, if any, or
  // clear it now that the cold load has actually finished.
  setNotice(notice);

  // Coverage is partial and the footer says so: the atlas holds what its
  // registry has researched, not every experiment in the field (spec §104).
  // "the coverage report" is a real link to the methodology page's live
  // Coverage section (about.html reads the same manifest/coverage bundles,
  // so it can never drift from these numbers) — built with DOM calls rather
  // than an HTML string so nothing here depends on escaping manifest text.
  const counts = manifest.counts || {};
  // The reader's line first (what is here, and that it is not all of it); the data
  // version and its date, which a citation needs, close it in smaller type.
  els.versionLabel.textContent = '';
  const countWords = [
    [counts.experiments, 'experiment'], [counts.facilities, 'facility', 'facilities'], [counts.results, 'result'],
  ].filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : (many || `${one}s`)}`);
  if (countWords.length) {
    els.versionLabel.appendChild(document.createTextNode(`${countWords.join(' \u00b7 ')} \u2014 partial coverage of the field, see `));
    const coverageLink = document.createElement('a');
    coverageLink.href = '/atlas/about.html#coverage';
    coverageLink.className = 'footer-link';
    coverageLink.textContent = 'the coverage report';
    els.versionLabel.appendChild(coverageLink);
  } else {
    els.versionLabel.appendChild(document.createTextNode('Partial coverage of the field'));
  }
  const versionText = document.createElement('span');
  versionText.className = 'data-version-id';
  versionText.textContent = ` \u00b7 data version ${manifest.data_version || manifest.version || ''}, updated ${manifest.coverage_updated || manifest.build_date || ''}`;
  versionText.title = 'The version of the Atlas data on screen: cite it with anything you take from here';
  els.versionLabel.appendChild(versionText);
  classroom.carryTheme(); // the coverage link above was made after classroom.init()
  if (manifest.fixture && manifest.banner) {
    els.bannerLabel.textContent = manifest.banner;
    els.bannerLabel.classList.remove('hidden');
  }

  const index = buildIndex(atlas);
  const defaultYear = (manifest.timeline && manifest.timeline.default_year) || new Date().getFullYear();

  // Guided tours (js/tours.js) are only offered when the data build carries tours.json
  // (the fixture tree does not): the header's Tours button, the Start card's row.
  const hasTours = await loader.isBundleListed('tours.json');
  const tourRows = counts.tours || 0;

  // ---- filters (docs/HEP_ATLAS_ARCHITECTURE.md "Clustering and filters")
  const topicIndex = filtersModule.buildTopicIndex(atlas.topics);
  // Built once and reused (mirrors topicIndex above), rather than inside the
  // fallback's own render() on every state change — same site->experiment
  // lookup globe.js already builds for marker visibility (filters.js's
  // siteMatches needs it because a site carries no kind/topic_ids of its own).
  const siteExperimentIndex = filtersModule.buildSiteExperimentIndex(atlas);
  const filterPanel = filtersModule.createFilterPanel(els.filtersControls, {
    atlas,
    topicIndex,
    onChange: (nextFilters) => {
      state.navigate(filtersModule.filtersToPatch(nextFilters), { replace: true });
    },
  });

  let globeApi = null;
  let fallbackActive = false;
  const startHere = startModule.createStartHere({
    card: document.getElementById('start-card'),
    reopenButton: document.getElementById('start-here-link'),
    helpButton: document.getElementById('help-btn'),
    searchInput: els.searchInput,
    getGlobe: () => globeApi,
    firstVisit,
    tours: hasTours,
    tourCount: tourRows || null,
    defaultYear,
  });
  const hasGL2 = globeModule.supportsWebGL2();
  // "Take it to a slide": the header's Export image control and the facility sheet.
  exportLazy.initExport({
    atlas, index, manifest, getGlobe: () => globeApi, getLocalmap: () => localmap,
  });

  // Without WebGL the page is tables, and one of them lists the results. The code that
  // draws them (fallback.js) is fetched only then: a page with a globe never reads it.
  let fallback = null;
  let fallbackResults = null;
  function renderFallbackIfActive(current) {
    if (!fallbackActive) return;
    const filters = filtersModule.filtersFromState(current);
    const timelineState = current.range ? { range: current.range } : { year: current.year };
    fallback.render(els.fallbackContainer, {
      atlas, results: fallbackResults, navigate: state.navigate, filters, timelineState, topicIndex, siteExperimentIndex,
    });
  }
  async function useFallback() {
    els.globeContainer.classList.add('hidden');
    els.fallbackContainer.classList.remove('hidden');
    [fallback, fallbackResults] = await Promise.all([import('./fallback.js'), loader.getResults()]);
    fallbackActive = true;
    renderFallbackIfActive(state.get());
  }

  // The camera follows the *selection* (applyState -> globeApi.select), which
  // runs the moment the route changes. The panels also announce an id when
  // they finish rendering, and re-render on every filter and timeline change;
  // flying the camera on each of those is what used to pull it back after the
  // person had moved it, so this callback is deliberately inert.
  function focusGlobe() {}

  async function viewOnGlobe(collaborationId) {
    // `collab` keeps the context in the URL, so a link to an institution can say
    // which collaboration it is being viewed within.
    const slug = collaborationId.split(':')[1];
    state.navigate({ entity: { type: 'collaboration', slug }, mode: 'collab', collab: slug });
  }

  // The guided-tour player. It is created before the Escape handler below, so a tour takes
  // Escape first (it closes presenter mode, then the record beside the card, then the tour).
  const tourPlayer = tourModule.createPlayer({
    card: document.getElementById('tour-card'),
    main: document.getElementById('atlas-main'),
    getGlobe: () => globeApi,
    getState: state.get,
    navigate: state.navigate,
    refresh: () => applyState(state.get()),
    index,
    searchInput: els.searchInput,
  });
  // The record panel's × means "close the record" while a tour is open, not "leave the tour".
  const panelNavigate = (patch, options) => {
    if (tourPlayer.interceptPanelNavigate(patch)) return;
    state.navigate(patch, options);
  };

  panels.init({
    el: els.detailPanel, atlas, index, navigate: panelNavigate, focusGlobe, viewOnGlobe,
  });

  // The compare tray (js/research/compare-tray.js): the experiments chosen with "Add to
  // compare", in a corner of the stage while it holds any.
  mountTray({ main: document.getElementById('atlas-main'), atlas, navigate: state.navigate });

  // The views' frame (js/views/host.js): mounted lazily, only when a `/atlas/view/...` route opens.
  const views = createViewHost({
    main: document.getElementById('atlas-main'), atlas, index, loader, navigate: state.navigate,
  });
  // "Export image" makes a picture from a view's figure: the host says whether it has one.
  exportLazy.attachViews(views);

  modes.init({
    container: els.modePanel,
    atlas,
    results: lists.results,
    documents: lists.documents,
    loadResults: loader.getResults,
    loadDocuments: loader.getDocuments,
    navigate: state.navigate,
    getState: state.get,
    setTimelineYear: (year) => timeline.setYear(year),
  });

  // The rows are fetched on the first focus of the box, not with the first screen.
  // Views (js/views/registry.js) add their own rows, so "beam through the Earth" and
  // "DUNE beam" reach the beam section without the build knowing about views.
  search.init({
    inputEl: els.searchInput,
    listEl: els.searchResults,
    load: async () => {
      // The words the search knows beyond those rows, the glossary it defines from, and the
      // specifications by which the views' own rows below are chosen and worded.
      const beyond = Promise.all([import('./searchwords.js'), loader.getGlossary().catch(() => ({ terms: [] })),
        loader.getDetails()]);
      const [rows, results] = await Promise.all([loader.getSearchEntries(), loader.getResults()]);
      const [words, glossary] = await beyond;
      const { entries, hints } = words.searchData({
        entries: [...rows, ...viewSearchEntries(atlas)], atlas, results: results.list, terms: glossary.terms,
      });
      return {
        entries,
        hints,
        // Experiments, facilities and results are also found through the research
        // topic they are filed under (search "Higgs", reach ATLAS, CMS and CERN).
        atlas,
        results: results.list,
      };
    },
    navigate: state.navigate,
  });

  if (hasGL2) {
    try {
      if (!window.Globe) await loadVendorScript('/atlas/vendor/globe.gl.min.js', { dropFrames: true });
      globeApi = globeModule.createGlobe(els.globeContainer, {
        atlas,
        index,
        onSelect: (route) => state.navigate({ entity: route }),
        coverElements: [els.detailPanel, els.modePanel],
        sideElements: [els.modePanel, document.getElementById('start-card')],
      });
      // A link opened straight onto a full-page view or a local map: the globe rests from
      // the start, whatever start-up still waits for before the route is applied, and is
      // not drawn until it is first shown.
      globeApi.setPaused(coversGlobe(state.get().entity));
      globeApi.ready();
      window.addEventListener('resize', () => globeApi.resize());
    } catch (error) {
      window.console.error(error);
      await useFallback();
    }
  } else {
    await useFallback();
  }

  // ---- timeline -------------------------------------------------------
  // The globe and the filter panel follow the timeline position. The slider announces
  // its own moves (onChange below); a position that arrives with the address instead
  // (Back and Forward, or a tour step's year) reaches the same two places from
  // applyState, and only when it differs from what they were last given.
  let appliedTimeline = null;
  function applyTimelineToGlobe(timelineState) {
    const key = timelineState.range ? `r${timelineState.range[0]}-${timelineState.range[1]}`
      : timelineState.year != null ? `y${timelineState.year}` : null;
    if (key === null || key === appliedTimeline) return;
    appliedTimeline = key;
    if (globeApi) {
      if (timelineState.range) globeApi.setRange(timelineState.range[0], timelineState.range[1]);
      else globeApi.setYear(timelineState.year);
    }
    filterPanel.updateForTimeline(timelineState);
    sayIfNoPlaces(filterPanel.getFilters(), timelineState);
  }
  // A filter that leaves nothing on the globe says so there, with the way out.
  function sayIfNoPlaces(filters, timelineState) {
    const box = document.getElementById('filter-empty');
    if (!box) return;
    const shown = filtersModule.isEmptyFilterState(filters) ? null
      : filtersModule.shownPlaceCounts(atlas, filters, timelineState, siteExperimentIndex, topicIndex);
    box.hidden = !shown || shown.facilities > 0;
    if (box.hidden) return;
    document.getElementById('filter-empty-text').textContent = shown.sites
      ? `No laboratories match. Zoom in to see the matching site${shown.sites === 1 ? '' : 's'} (${shown.sites}).`
      : 'No places match.';
  }
  document.getElementById('filter-empty-clear')?.addEventListener('click', () => {
    state.navigate(filtersModule.filtersToPatch(filtersModule.emptyFilterState()), { replace: true });
  });
  // Playing from the early years: the first places are in North America, so the resting
  // globe turns there, and east across the Atlantic as Europe's laboratories open. Once only
  // under reduced motion; never after the reader has taken the camera, or with a record open.
  let following = false;
  function followPlay(year, starting) {
    if (!globeApi) return;
    if (starting) {
      following = year <= 1945 && !state.get().entity;
      if (following) globeApi.showView({ lat: 38, lng: -98, altitude: globeApi.overviewAltitude() });
      return;
    }
    if (!following || state.get().entity || !globeApi.viewHeld()) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (year === 1950) globeApi.showView({ lat: 42, lng: -48, altitude: globeApi.overviewAltitude() });
    if (year === 1954) globeApi.showView({ lat: 40, lng: -15, altitude: globeApi.overviewAltitude() });
  }
  const timeline = createTimeline(els.timelineBar, {
    minYear: (manifest.timeline && manifest.timeline.min_year) || 1950,
    maxYear: (manifest.timeline && manifest.timeline.max_year) || new Date().getFullYear() + 10,
    defaultYear,
    describeYear: (year) => {
      const there = Object.values(atlas.facilities || {})
        .filter((f) => statusForTimeline(f.state_segments, { year })).length;
      return `${there} ${there === 1 ? 'laboratory' : 'laboratories'}`;
    },
    onPlayYear: followPlay,
    onChange: (t) => {
      const timelineState = t.mode === 'year' ? { year: t.year } : { range: t.range };
      applyTimelineToGlobe(timelineState);
      state.navigate(t.mode === 'year' ? { year: t.year, range: null } : { year: null, range: t.range }, { replace: true });
    },
  });

  // The status legend the timeline builds is part of the Key popover now, not a
  // row of the timeline bar.
  chrome.adoptStatusLegend(document.getElementById('timeline-legend'));

  // ---- mode buttons / arcs toggle --------------------------------------
  els.modeButtons.addEventListener('click', (event) => {
    const btn = event.target.closest('.mode-toggle');
    if (!btn) return;
    const mode = btn.dataset.mode || null;
    // A map and a view cover the lists and the globe, so choosing one from there leaves them.
    const { entity } = state.get();
    // On a phone a record covers the lists too: a list chosen from Menu must not open under it.
    const covering = ['map', 'view'].includes(entity?.type)
      || (entity && mode && window.matchMedia('(max-width: 900px)').matches);
    state.navigate(covering ? { mode, entity: null } : { mode });
  });
  els.arcsToggle.addEventListener('change', () => {
    state.navigate({ arcs: els.arcsToggle.checked }, { replace: true });
  });
  // The Tours button appears once its click is wired (and only when the build has tours).
  const toursButton = document.getElementById('tours-mode-btn');
  if (toursButton) toursButton.hidden = !hasTours;

  // ---- Escape closes the open panel (§23) -------------------------------
  // The detail panel and the topic/results/docs mode panel are the only two
  // dismissible overlays; the filters panel and legend are always-visible
  // <details> that don't need this. panels.js's own render(null, ...) branch
  // returns focus to whatever opened the panel, so this only needs to decide
  // *which* panel Escape should close, in "closest" order: detail panel
  // first (it renders on top of the mode panel), then the mode panel.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const current = state.get();
    if (current.entity && current.entity.type === 'view') {
      views.back();
    } else if (current.entity) {
      state.navigate({ entity: null });
    } else if (current.mode && current.mode !== 'collab') {
      state.navigate({ mode: null });
    }
  });

  // ---- share link -------------------------------------------------------
  // Copying needs clipboard permission, which many phones (and any page on a
  // non-secure origin) do not give. Then the address goes into a read-only field
  // that is already selected, with the instruction for the device in use, rather
  // than being dumped into the status line as an unexplained URL.
  let shareTimer = 0;
  function clearShareStatus() {
    window.clearTimeout(shareTimer);
    els.shareStatus.textContent = '';
    els.shareStatus.classList.remove('is-fallback');
  }
  function showShareFallback(url) {
    const touch = window.matchMedia('(max-width: 900px), (pointer: coarse)').matches;
    const message = document.createElement('span');
    message.className = 'share-status-text';
    message.textContent = touch ? 'Press and hold to copy' : 'Press Ctrl+C (⌘C on a Mac) to copy';
    const field = document.createElement('input');
    field.type = 'text';
    field.readOnly = true;
    field.className = 'share-url';
    field.value = url;
    field.setAttribute('aria-label', 'Share link');
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'text-btn share-done';
    done.textContent = 'Done';
    done.addEventListener('click', () => { clearShareStatus(); els.shareBtn.focus({ preventScroll: true }); });
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation(); // dismisses this, not the record panel behind it
      done.click();
    });
    els.shareStatus.replaceChildren(message, field, done);
    els.shareStatus.classList.add('is-fallback');
    // Selected on the tap itself (iOS only honours it inside the gesture), so
    // press-and-hold or the keyboard shortcut copies the whole link.
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, url.length);
  }
  els.shareBtn.addEventListener('click', async () => {
    clearShareStatus();
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
    } catch (error) {
      showShareFallback(url);
      return;
    }
    els.shareStatus.textContent = 'Link copied.';
    shareTimer = window.setTimeout(clearShareStatus, 4000);
  });

  // What the globe selects for an open record. A result has no place of its own, but
  // it says where it was done, so the globe goes to that facility and marks it
  // (the panel's "Where:" line names the same place). Anything else is selected as itself.
  let resultsById = lists.results && lists.results.byId;
  let documentsById = lists.documents && lists.documents.byId;
  function selectionFor(entity) {
    if (!entity || entity.type === 'map' || entity.type === 'view') return null;
    if (entity.type === 'result' && resultsById) {
      const result = resultsById.get(`result:${entity.slug}`);
      const facilityId = ((result && result.facility_ids) || []).find((fid) => atlas.facilities[fid]);
      if (facilityId) return facilityId;
    }
    // A document has no place either: the globe goes to the first thing it describes.
    if (entity.type === 'document' && documentsById) {
      const record = documentsById.get(`document:${entity.slug}`);
      const owner = ((record && record.owner_ids) || []).find((oid) => index.has(oid) && !oid.startsWith('topic:'));
      if (owner) return owner;
    }
    return `${entity.type}:${entity.slug}`;
  }

  // An institution's position is in its own bundle: turn to it when that has arrived. With no
  // position recorded, go to the host of a collaboration it belongs to.
  async function selectInstitution(entity, options) {
    const id = `institution:${entity.slug}`;
    let record = null;
    try { record = (await loader.getInstitutions())[id]; } catch (error) { /* the panel reports it */ }
    const current = state.get().entity;
    if (!current || current.type !== 'institution' || current.slug !== entity.slug) return;
    const c = record && record.coordinates;
    if (c && c.lat != null && c.lon != null) {
      globeApi.select(id, { ...options, point: { lat: c.lat, lon: c.lon, name: record.name } });
      return;
    }
    const host = ((record && record.collaboration_ids) || []).map((cid) => atlas.collaborations[cid])
      .map((collab) => collab && (collab.host_facility_id || collab.host_site_id)).find(Boolean);
    globeApi.select(host || id, options);
  }

  // ---- state <-> UI -----------------------------------------------------
  let lastCollabShown = null;
  // Which topic the globe is currently highlighting for (or null).
  let highlightedTopic = null;

  // A tour route (`/atlas/tour/<slug>?step=<n>`) is drawn as the state its current step names (a
  // selection beside the globe, a local map or a view), by the code that draws each of
  // those; the player holds the card. `/atlas/view/tour/<slug>` is the same route by another name.
  async function applyState(raw) {
    if (raw.entity && raw.entity.type === 'view' && raw.entity.slug.startsWith('tour/')) {
      state.navigate({
        entity: { type: 'tour', slug: raw.entity.slug.slice('tour/'.length) }, step: raw.step, present: raw.present,
      }, { replace: true });
      return;
    }
    syncPageTitle(raw, { atlas, loader });
    let current = raw;
    if (raw.entity && raw.entity.type === 'tour') {
      current = await tourPlayer.resolve(raw);
      if (!current) return;
    } else {
      tourPlayer.leave();
    }
    await applyEffective(current);
    tourPlayer.settle(current);
  }

  async function applyEffective(current) {
    const ticket = ++mapTicket;
    document.querySelector('.map-loading')?.remove();
    const mapError = document.querySelector('.map-load-error');
    if (mapError) {
      mapError.remove();
      exportLazy.refreshExportButton();
    }
    for (const btn of els.modeButtons.querySelectorAll('.mode-toggle')) {
      const on = (btn.dataset.mode || null) === (current.mode || null);
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    els.arcsToggle.checked = !!current.arcs;
    if (globeApi) globeApi.setArcsEnabled(!!current.arcs);

    const filters = filtersModule.filtersFromState(current);
    filterPanel.setFilters(filters);
    chrome.setFilterCount(Object.values(filters).reduce((sum, list) => sum + list.length, 0));
    if (globeApi) globeApi.setFilters(filters);
    sayIfNoPlaces(filters, current.range ? { range: current.range } : { year: current.year });
    renderFallbackIfActive(current);

    // An open topic highlights the facilities and sites of its experiments and
    // mutes the rest, for exactly as long as that topic is the open route. It is
    // derived from the route here — not set by the Topics list when a link is
    // clicked — so it survives the panel opening, and a link, a search result or
    // Back/Forward reaches the same picture.
    if (globeApi) {
      const topicId = current.entity && current.entity.type === 'topic'
        ? `topic:${current.entity.slug}` : null;
      if (topicId !== highlightedTopic) {
        highlightedTopic = topicId;
        const markers = topicId ? topicMarkerIds(atlas, topicId) : null;
        globeApi.setHighlight(markers && markers.size ? markers : null);
        // The camera goes to what is lit: the places the topic is about (a tour step names
        // its own camera).
        if (markers && markers.size && !tourPlayer.ownsCamera()) globeApi.fitHighlight();
      }
    }

    // The open panel's entity: highlight its markers and fly the camera there
    // (a no-op while it is unchanged). In collaboration mode setCollaboration()
    // below owns the camera, so only the highlight is applied.
    if (globeApi) {
      const opened = current.entity && current.entity.type;
      if ((opened === 'result' && !resultsById) || (opened === 'document' && !documentsById)) {
        // The place of a result is named in results.json and that of a document in
        // documents.json, which the record's panel reads too. A failure is the panel's to
        // report; the globe then has no place to mark.
        try {
          if (opened === 'result') resultsById = (await loader.getResults()).byId;
          else documentsById = (await loader.getDocuments()).byId;
        } catch (error) {
          window.console.error(error);
        }
        // Another route was opened while it travelled: that call draws everything.
        if (ticket !== mapTicket) return;
      }
      const entity = selectionFor(current.entity);
      const cameraOwnedByCollaboration = current.mode === 'collab'
        && !!current.entity && current.entity.type === 'collaboration';
      const options = {
        fly: !cameraOwnedByCollaboration && !tourPlayer.ownsCamera(),
        // A result's beams are those of its experiments (the globe holds no results).
        experimentIds: opened === 'result' && resultsById
          ? (resultsById.get(`result:${current.entity.slug}`) || {}).experiment_ids : [],
      };
      if (current.entity && current.entity.type === 'institution') selectInstitution(current.entity, options);
      else globeApi.select(entity, options);
    }

    timeline.syncFromState(current);
    applyTimelineToGlobe(current.range ? { range: current.range } : { year: current.year });

    // A shared institution link carries its collaboration in `c`.
    if (current.collab) panels.setCollaborationContext(`collaboration:${current.collab}`);

    const isCollabMode = current.mode === 'collab' && current.entity && current.entity.type === 'collaboration';
    if (isCollabMode) {
      const collabId = `collaboration:${current.entity.slug}`;
      if (collabId !== lastCollabShown) {
        lastCollabShown = collabId;
        panels.setCollaborationContext(collabId);
        if (current.collab !== current.entity.slug) {
          state.navigate({ collab: current.entity.slug }, { replace: true });
        }
        if (globeApi) {
          const membership = await loader.getMembership(collabId);
          if (!membership) {
            // The build wrote no roster for this collaboration (a shared link
            // can still ask for one): there are no institutions to put on the
            // globe, so leave collaboration mode. The record panel says why.
            lastCollabShown = null;
            panels.setCollaborationContext(null);
            state.navigate({ mode: null, collab: null }, { replace: true });
            return;
          }
          await globeApi.setCollaboration(collabId, membership);
          // §75: default the arcs off for very large collaborations
          // (INSTITUTION_ARC_THRESHOLD, docs/atlas-worklog/REVIEW_performance.md
          // "Closure of P1-3"). This only resets the default on first
          // *entering* a large collaboration — the checkbox stays a normal,
          // bidirectional toggle afterwards (it always reflects exactly
          // what's drawn; see globe.js's arcsData assembly).
          const forcedOff = globeApi.isArcsForcedOff();
          els.arcsAutoOffNote.classList.toggle('hidden', !forcedOff);
          els.arcsAutoOffNote.textContent = forcedOff
            ? `Institution connections are off by default for collaborations over ${globeModule.INSTITUTION_ARC_THRESHOLD} institutions. Open Filters and tick \u201cShow institution connections\u201d to show them anyway.`
            : '';
          if (forcedOff && current.arcs) {
            state.navigate({ arcs: false }, { replace: true });
            return;
          }
        }
      }
    } else if (lastCollabShown) {
      lastCollabShown = null;
      if (globeApi) globeApi.clearCollaboration();
      els.arcsAutoOffNote.classList.add('hidden');
      els.arcsAutoOffNote.textContent = '';
    }

    // ---- views (js/views/) -- begin ---------------------------------------
    // `/atlas/view/<name>/<arg>` takes over #atlas-main the way the local map does: the
    // globe stage, the lists and the record panel step aside and the view's frame
    // (views/host.js) holds the whole stage. A view loads its module only now.
    const viewRoute = current.entity && current.entity.type === 'view' ? current.entity : null;
    const mainEl = document.getElementById('atlas-main');
    // Hidden, the globe would still draw every frame: it rests under every full-page view
    // and local map, and draws again when the stage is back.
    globeApi?.setPaused(coversGlobe(current.entity));
    mainEl.classList.toggle('is-view-route', !!viewRoute);
    document.body.classList.toggle('is-view-route', !!viewRoute);
    // A view that does not follow the year (registry.js, readsYear) has the room the year bar took.
    els.timelineBar.style.display = viewRoute && getView(parseViewSlug(viewRoute.slug).name)?.readsYear === false ? 'none' : '';
    if (viewRoute) {
      mainEl.classList.remove('is-map-route');
      document.body.classList.remove('is-map-route');
      chrome.closeAll();
      modes.show(null);
      els.detailPanel.classList.add('hidden');
      els.detailPanel.innerHTML = '';
      if (localmap?.isOpen()) {
        localmap.hide();
        panels.init({
          el: els.detailPanel, atlas, index, navigate: panelNavigate, focusGlobe, viewOnGlobe,
        });
      }
      await views.show(current);
      return;
    }
    views.hide(current);
    // ---- views -- end -----------------------------------------------------

    if (current.mode && current.mode !== 'collab') {
      modes.show(current.mode, current);
    } else {
      modes.show(null);
    }
    // ---- local map view (docs/HEP_ATLAS_GEOMETRY.md §4) -- begin --------
    // `/atlas/map/<slug>` takes over #atlas-main: filters, globe stage and mode
    // panel step aside for a three-column map layout, and panels.js is
    // re-pointed at the map's drawer so the selected entity gets its normal
    // detail panel there rather than in the (now hidden) side panel.
    const mapRoute = current.entity && current.entity.type === 'map' ? current.entity : null;
    document.getElementById('atlas-main').classList.toggle('is-map-route', !!mapRoute);
    document.body.classList.toggle('is-map-route', !!mapRoute);
    if (mapRoute) chrome.closeAll();
    if (mapRoute) {
      const mapTimeline = current.range ? { range: current.range } : { year: current.year };
      modes.show(null);
      els.detailPanel.classList.add('hidden');
      els.detailPanel.innerHTML = '';
      if (!localmap) {
        let module = null;
        showMapLoading();
        try {
          // With the parts of the records its cards show (loader.js, getDetails).
          [module] = await Promise.all([import('./localmap.js'), loader.getDetails()]);
        } catch (error) {
          window.console.error(error);
        }
        localmap = module || localmap;
        if (ticket !== mapTicket) return;
        document.querySelector('.map-loading')?.remove();
        if (!localmap) {
          showMapLoadError(() => applyState(state.get()), () => state.navigate({ entity: null }));
          return;
        }
      }
      panels.init({
        el: localmap.drawerPanelEl(), atlas, index, navigate: state.navigate, focusGlobe, viewOnGlobe,
        closeButton: false,
      });
      await localmap.show(current, {
        atlas, index, navigate: state.navigate, panels, timelineState: mapTimeline,
        loaderBase: loader.base(),
        // A tour step's map frames its own subject (js/tours.js), not the whole campus.
        ...(tourPlayer.mapFraming(current) || {}),
      });
      return;
    }
    if (localmap?.isOpen()) {
      localmap.hide();
      panels.init({
        el: els.detailPanel, atlas, index, navigate: panelNavigate, focusGlobe, viewOnGlobe,
      });
    }
    // ---- local map view -- end ------------------------------------------

    // Same shape the timeline itself tracks: a range takes precedence over a
    // single year (matches timeline.js's own onChange payload and globe.js's
    // setYear/setRange split), so the detail panel's status badge always
    // reflects exactly what's currently selected.
    const timelineState = current.range ? { range: current.range } : { year: current.year };
    if (tourPlayer.active()) {
      // The globe stage is showing: the step's camera, then its record beside the card.
      tourPlayer.frame(current);
      await panels.render(tourPlayer.panelRoute(current), timelineState, { focus: tourPlayer.takePanelFocus() });
      return;
    }
    await panels.render(current.entity, timelineState);
  }

  // Seed the timeline from the URL before it announces anything, so a shared
  // link that names a year or a range keeps it.
  timeline.syncFromState(state.get());
  timeline.start();

  state.subscribe((current) => { applyState(current); });
  // The URL was read before components initialized; their changes are already in state.
  // Read that state here instead of registering a second history listener.
  const initial = state.get();
  await applyState(initial);
  startHere.openFirstVisit();
}

main().catch((error) => {
  window.console.error('HEP Atlas failed to start', error);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  showError(offline
    ? 'You appear to be offline, so HEP Atlas could not load. Check your connection and retry.'
    : `HEP Atlas could not load: ${error.message}. Check your connection and retry.`);
});
