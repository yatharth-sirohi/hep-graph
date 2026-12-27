// host.js — the frame every Atlas view is drawn in (see registry.js for the
// contract). It owns what is the same for all of them: the full-stage page (the way
// the local map's route takes over #atlas-main), a heading, a back control, the
// "Inputs and method" disclosure, a polite status line, and the error and loading
// states. It loads a view's module only when its route is opened.
//
//   const views = createViewHost({ main, atlas, index, loader, navigate });
//   views.show(state)   state.entity is { type: 'view', slug: '<name>/<arg>' }
//   views.hide(state)   any other route; remembers it as where "Back" should return to
//   views.back()        the back control (and Escape) do this
//   views.exportState(slug, choice) what "Export image" can do on this view: { ready, reason, title,
//                       subtitle, name, choices }; views.exportFigure(choice) the figure(s) to draw into the
//                       picture; views.onExportChange(cb) tells export.js when either changes

import { getView, parseViewSlug } from './registry.js';
import { headerPopupOpen } from '../header-menus.js';

function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (value !== null && value !== undefined) el.setAttribute(key, value);
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    el.appendChild((typeof child === 'string' || typeof child === 'number') ? document.createTextNode(String(child)) : child);
  }
  return el;
}

export function createViewHost({ main, atlas, index, loader, navigate }) {
  let dom = null;
  let opened = false;
  let current = null; // { slug, controller, back }
  let returnTo = null; // the last non-view route this page saw: where Back returns to
  let serial = 0;
  const exportListeners = new Set(); // export.js: told when the view's figure is ready, or goes
  const changed = () => { for (const listener of exportListeners) listener(); };

  function ensureDom() {
    if (dom) return dom;
    const back = h('button', { type: 'button', class: 'view-back', id: 'view-back' }, '← Back to the globe');
    back.addEventListener('click', () => goBack());
    const title = h('h2', { class: 'view-title', id: 'view-title', tabindex: '-1' });
    const subtitle = h('p', { class: 'view-subtitle', id: 'view-subtitle' });
    const head = h('header', { class: 'view-head' }, [back, h('div', { class: 'view-titles' }, [title, subtitle])]);
    const status = h('p', { class: 'visually-hidden', id: 'view-status', role: 'status', 'aria-live': 'polite' });
    const body = h('div', { class: 'view-body', id: 'view-body' });
    const methodBody = h('div', { class: 'view-method-body', id: 'view-method-body' });
    const method = h('details', { class: 'view-method', id: 'view-method' }, [
      h('summary', {}, 'Inputs and method'),
      methodBody,
    ]);
    const page = h('div', { class: 'view-page' }, [head, status, body, method]);
    const root = h('section', { class: 'view-host hidden', id: 'view-host', 'aria-labelledby': 'view-title' }, page);
    main.appendChild(root);
    dom = { root, back, title, subtitle, status, body, method, methodBody };
    return dom;
  }

  function setBack(spec) {
    ensureDom();
    const label = (spec && spec.label) || 'Back to the globe';
    dom.back.textContent = `← ${label.replace(/^←\s*/, '')}`;
    if (current) current.back = spec && spec.route ? spec : null;
  }

  /** Back goes where the reader came from inside this page (the record or the globe
   * they opened the view from); with no such place (a pasted link) to the view's own
   * parent; failing that, to the globe. */
  function goBack() {
    if (returnTo) {
      navigate({ entity: returnTo.entity, mode: returnTo.mode });
      return;
    }
    if (current && current.back && current.back.route) {
      navigate({ entity: current.back.route });
      return;
    }
    navigate({ entity: null });
  }

  function resetFrame() {
    ensureDom();
    dom.title.textContent = '';
    dom.subtitle.textContent = '';
    dom.body.replaceChildren();
    dom.methodBody.replaceChildren();
    dom.method.open = false;
    dom.method.hidden = false;
    dom.status.textContent = '';
    dom.back.textContent = '← Back to the globe';
  }

  function showError(message, retry) {
    ensureDom();
    dom.body.replaceChildren(h('div', { class: 'view-error', role: 'alert' }, [
      h('p', {}, message),
      retry ? (() => {
        const button = h('button', { type: 'button', class: 'text-btn' }, 'Retry');
        button.addEventListener('click', retry);
        return button;
      })() : null,
    ]));
    dom.method.hidden = true;
  }

  async function destroyCurrent() {
    const previous = current;
    current = null;
    if (previous && previous.controller && typeof previous.controller.destroy === 'function') {
      try { previous.controller.destroy(); } catch (error) { window.console.error(error); }
    }
  }

  function makeContext(state, name, arg, host) {
    return {
      arg,
      energyGeV: state.energy,
      mixingDeg: state.mixingDeg,
      keepRatio: state.keepRatio,
      undergroundPair: state.undergroundPair,
      collisionEnergyGeV: state.collisionEnergy,
      wimpProbe: state.wimpProbe,
      modelView: state.modelView,
      tourKey: state.tourKey, // set while a tour step is what put this view on screen
      fireView: state.fire,
      shaftDepth: state.shaftDepth,
      rideStop: state.rideStop,
      designView: state.designView,
      findView: state.findView,
      seesCase: state.seesCase,
      discovery: state.discovery,
      bend: state.bend,
      decay: state.decay,
      supernova: state.supernova,
      oneSecond: state.oneSecond,
      setLimit: state.setLimit,
      agreeView: state.agreeView,
      frontier: state.frontier,
      baseline: state.baseline,
      nearFar: state.nearFar,
      zPeak: state.zPeak,
      halfLifeMass: state.halfLifeMass,
      wiggle: state.wiggle,
      tritium: state.tritium,
      dbReach: state.dbReach,
      recoils: state.recoils,
      countRate: state.countRate,
      flavour: state.flavour,
      g2: state.g2,
      cpCounts: state.cpCounts,
      sterile: state.sterile,
      edm: state.edm,
      tof: state.tof,
      solar: state.solar,
      combineView: state.combineView,
      cosmicCount: state.cosmicCount,
      atlas,
      index,
      loader,
      navigate,
      timelineState: state.range ? { range: state.range } : { year: state.year },
      host,
    };
  }

  async function show(state) {
    ensureDom();
    opened = true;
    dom.root.classList.remove('hidden');
    const { name, arg } = parseViewSlug(state.entity.slug);
    const slug = state.entity.slug;

    // Same view, same argument: only the year or range moved. (This must not take a new
    // ticket: a mount still in flight for this very route would then be abandoned.) An
    // update that arrives before the view has mounted is applied the moment it has.
    if (current && current.slug === slug) {
      current.latest = makeContext(state, name, arg, current.host);
      if (current.controller && typeof current.controller.update === 'function') {
        current.controller.update(current.latest);
      }
      return;
    }

    const ticket = ++serial;
    const askedFrom = document.activeElement;
    await destroyCurrent();
    resetFrame();
    const view = getView(name);
    if (!view) {
      dom.title.textContent = 'No such view';
      showError(`The Atlas has no view called “${name}”.`);
      return;
    }
    dom.title.textContent = view.title;
    const parent = view.parent ? view.parent(arg, atlas) : null;
    // A view left while it was still loading goes on to the end of its mount before it can be
    // destroyed. Until then it writes on a spare page: the real one is another view's now.
    let mounted = false;
    const left = () => ticket !== serial && !mounted;
    const spare = h('div', {}, [h('div', {}), h('details', {}, h('div', {}))]);
    const host = {
      get body() { return left() ? spare.firstChild : dom.body; },
      get method() { return left() ? spare.lastChild.firstChild : dom.methodBody; },
      setTitle: (text) => { if (!left()) dom.title.textContent = text; },
      setSubtitle: (value) => { if (!left()) dom.subtitle.replaceChildren(value == null ? '' : value); },
      setBack: (spec) => { if (!left()) setBack(spec); },
      announce: (text) => { if (left()) return; dom.status.textContent = ''; window.setTimeout(() => { dom.status.textContent = text; }, 30); },
      fail: (message, options = {}) => {
        if (left()) return;
        if (current && current.host === host) current.failed = true;
        showError(message, options.retry);
        changed();
      },
      /** The view's figure for "Export image": `fn(choice)` returns (or resolves to)
       * `{ figures: [<svg>...], layout: 'row' | 'column', notes: [text...], release() }`, the SVGs
       * laid out in the document (on screen, or in a holder off it); `release` clears what the
       * call made. Optional choices have id/label and can override title/subtitle/name.
       * Without choices, fn is called without arguments. A view that draws
       * `svg[data-export-figure]` elements needs no exporter. */
      setExporter: (fn, choices = []) => { if (current && current.host === host) { current.exporter = fn; current.exportChoices = choices; changed(); } },
      // Local figure controls can change without publishing a new route.
      exportChanged: () => { if (current && current.host === host) changed(); },
      /** A view with no figure to make a picture from says why, in a sentence for the Export button
       * (instead of the default "this view is a table and text"). */
      setExportReason: (text) => { if (current && current.host === host) { current.exportReason = text; changed(); } },
    };
    current = {
      slug, controller: null, back: parent, host, latest: null, exporter: null, exportChoices: [], settled: false,
    };
    if (parent) setBack(parent);
    dom.body.replaceChildren(h('p', { class: 'loading-note', role: 'status' }, 'Loading…'));
    changed();

    let module;
    try {
      // With the parts of the records the first screen goes without (loader.js, getDetails).
      [module] = await Promise.all([view.load(), loader.getDetails()]);
    } catch (error) {
      if (ticket !== serial) return;
      current.failed = true;
      showError(`This view could not be loaded: ${error.message}. Check your connection and retry.`, () => {
        current = null;
        show(state);
      });
      changed();
      return;
    }
    if (ticket !== serial) return;
    dom.body.replaceChildren();
    try {
      const mountContext = makeContext(state, name, arg, host);
      const controller = await module.mount(mountContext);
      if (ticket !== serial) {
        if (controller && typeof controller.destroy === 'function') controller.destroy();
        return;
      }
      mounted = true;
      current.controller = controller || null;
      current.settled = true;
      if (controller && typeof controller.update === 'function' && current.latest) controller.update(current.latest);
      changed();
    } catch (error) {
      if (ticket !== serial) return;
      window.console.error(error);
      current.failed = true;
      showError(`This view could not be drawn: ${error.message}.`);
      changed();
      return;
    }
    // Focus moves to the heading on arrival (and never again for a year change), unless the reader
    // has put it somewhere else while the view was opening (search, a link), or a tour's card has it,
    // or a header menu is open: taking focus would close it.
    const at = document.activeElement;
    const readerMoved = at && at !== document.body && (at !== askedFrom || !!at.closest('#tour-card'));
    if (ticket === serial && !readerMoved && !headerPopupOpen() && !dom.root.contains(at)) {
      dom.title.focus({ preventScroll: true });
    }
  }

  function hide(state) {
    // Whatever the page shows now is where Back returns to.
    if (state) returnTo = { entity: state.entity || null, mode: state.mode || null };
    if (!opened) return;
    opened = false;
    serial += 1;
    destroyCurrent();
    if (dom) {
      dom.root.classList.add('hidden');
      dom.body.replaceChildren();
      dom.methodBody.replaceChildren();
    }
    changed();
  }

  // ---- "Export image": what the figure on this view is, for export.js
  const markedFigures = () => (dom ? [...dom.body.querySelectorAll('svg[data-export-figure]')] : []);

  /** The line under the title as words for the picture: a status badge ("Under construction")
   * is set off with a middle dot. */
  function subtitleText() {
    const copy = dom.subtitle.cloneNode(true);
    for (const badge of copy.querySelectorAll('.status-badge')) badge.prepend('· ');
    return copy.textContent.replace(/\s+/g, ' ').replace(/\s+·/g, ' ·').trim();
  }

  /** `{ open, ready, reason, title, subtitle, name, choices, choice }`. `ready` is true when this view has a figure the
   * picture can be made from; otherwise `reason` says why not, in words for the button. */
  function exportState(slug, requested) {
    if (!opened) return { open: false, ready: false, reason: 'No view is open.', title: '', subtitle: '', name: '' };
    if (!current) {
      return {
        open: true, ready: false, reason: 'This view is showing an error, so there is no figure to export.', title: '', subtitle: '', name: '',
      };
    }
    const { name, arg } = parseViewSlug(current.slug);
    const choices = current.exportChoices || [];
    const choice = choices.find(item => item.id === requested) || choices[0];
    const base = {
      open: true, slug: current.slug,
      title: choice?.title || dom.title.textContent.trim(),
      subtitle: choice?.subtitle || subtitleText(),
      name: choice?.name || [name, arg].filter(Boolean).join('-'),
      choices: choices.map(({ id, label }) => ({ id, label })),
      choice: choice?.id || null,
    };
    if (current.failed) return { ...base, ready: false, reason: 'This view is showing an error, so there is no figure to export.' };
    // A route that has not finished taking over from the view before it is not drawn yet.
    if (!current.settled || (slug && slug !== current.slug)) return { ...base, ready: false, reason: 'The figure is still being drawn.' };
    if (current.exporter || markedFigures().length) return { ...base, ready: true, reason: '' };
    return {
      ...base,
      ready: false,
      reason: current.exportReason
        || 'This view is a table and text, not a figure, so there is no image to export.',
    };
  }

  /** The figure to draw into the picture: `{ figures, layout, notes, release }` (see setExporter).
   * Throws when the view has none, or it is not drawn yet. */
  async function exportFigure(requested, options) {
    const state = exportState(null, requested);
    if (!state.ready) throw new Error(state.reason);
    // `options.poster` ({width, height}) asks a view that draws its own pixels for them at that size.
    let made = { figures: markedFigures() };
    if (current.exporter) {
      made = await (options ? current.exporter(state.choice, options)
        : state.choice ? current.exporter(state.choice) : current.exporter());
    }
    const figures = ((made && made.figures) || []).filter((svg) => svg && svg.isConnected);
    const poster = made?.poster || null;
    if (!figures.length && !poster?.picture) {
      made?.release?.();
      throw new Error('The figure has not been drawn yet. Try again in a moment.');
    }
    return {
      figures,
      layout: (made && made.layout) || 'column',
      notes: (made && made.notes) || [],
      release: (made && made.release) || (() => {}),
      poster,
    };
  }

  return {
    show,
    hide,
    back: goBack,
    isOpen: () => opened,
    exportState,
    exportFigure,
    onExportChange(listener) {
      exportListeners.add(listener);
      return () => exportListeners.delete(listener);
    },
  };
}
