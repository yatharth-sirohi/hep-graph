// export-lazy.js — the part of "Take it to a slide" that the first screen needs: the header's
// Save image button (whether it can be used, and why not) and the facility panel's print
// action. The dialog, the painters and the sheet (export.js, exportpaint.js) are fetched
// the first time one of them is pressed, once.

import * as state from './state.js';

export const LOAD_FAILED = 'This part could not be loaded. Check the connection and try again.';

let env = null; // { atlas, index, manifest, getGlobe, getLocalmap }
let views = null;
let modulePromise = null;
let loaded = null;
let loading = false;
let closeFailure = null;

/** Fetch export.js and start it, once. A failed fetch is forgotten, so it can be tried again. */
function load() {
  if (!modulePromise) {
    modulePromise = import('./export.js').then((module) => {
      module.init(env);
      if (views) module.attachViews(views);
      loaded = module;
      return module;
    });
    modulePromise.catch(() => { modulePromise = null; });
  }
  return modulePromise;
}

/** export.js, started: for the seminar kit, which saves the picture instead of showing the dialog. */
export const exportModule = () => load();

/** What the view host says about the view on screen (see views/host.js exportState), or null
 * where the picture is not a view's figure. Tours can be showing a chart or beam view even
 * while the URL names the tour. */
export function activeViewExportState(figure) {
  const entity = state.get().entity;
  if (entity?.type !== 'view' && entity?.type !== 'tour') return null;
  const slug = entity.type === 'view' ? entity.slug : undefined;
  const info = views ? views.exportState(slug, figure) : { ready: false, reason: 'Views cannot be exported yet.' };
  return entity.type === 'view' || info.open ? info : null;
}

// On a view the button is offered only while there is a figure to make the picture from. Where
// there is none (a table, an error, a view still loading) it is disabled and says why, in its
// tooltip and for a screen reader: it never opens a dialog that cannot do anything.
export function refreshExportButton() {
  const button = document.getElementById('export-btn');
  if (!button) return '';
  const info = activeViewExportState();
  // A map whose module never arrived (app.js) has nothing on screen to make a picture from.
  let reason = info && !info.ready ? info.reason || 'This view has no figure to export.' : '';
  if (document.querySelector('.map-load-error')) reason = 'The local map could not be loaded.';
  button.disabled = !!reason;
  button.title = reason ? `Save image: unavailable. ${reason}`
    : 'Save image: download what is on screen as a picture for a slide, with its title, year and citation';
  let reasonEl = document.getElementById('export-reason');
  if (!reasonEl) {
    reasonEl = document.createElement('span');
    reasonEl.className = 'visually-hidden';
    reasonEl.id = 'export-reason';
    button.after(reasonEl);
  }
  reasonEl.textContent = reason ? `Export is unavailable. ${reason}` : '';
  if (reason) button.setAttribute('aria-describedby', 'export-reason');
  else button.removeAttribute('aria-describedby');
  return reason;
}

function textButton(text, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'text-btn';
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

/** The dialog's place says that the dialog could not be fetched, with a way to try again. */
function showFailure(opener) {
  const popover = document.getElementById('export-popover');
  const button = document.getElementById('export-btn');
  if (!popover || !button) return;
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent = LOAD_FAILED;
  const onKey = (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close(true);
  };
  const onPointer = (event) => {
    if (!popover.contains(event.target) && !button.contains(event.target) && !opener.contains(event.target)) close(false);
  };
  function close(restoreFocus) {
    closeFailure = null;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer);
    popover.hidden = true;
    popover.replaceChildren();
    popover.removeAttribute('aria-label');
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) opener.focus({ preventScroll: true });
  }
  const actions = document.createElement('div');
  actions.className = 'export-actions';
  actions.append(
    textButton('Try again', () => { close(true); toggleDialog(opener); }),
    textButton('Close', () => close(true)),
  );
  popover.replaceChildren(message, actions);
  popover.setAttribute('aria-label', 'Save image');
  popover.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer);
  closeFailure = close;
  popover.focus({ preventScroll: true });
}

/** Toggle the image dialog from the header's button or another visible control (a phone view). */
export async function toggleDialog(opener) {
  const button = document.getElementById('export-btn');
  if (!button) return;
  let from = opener?.isConnected ? opener : button;
  // A row of the header's Menu is hidden again by the time the dialog closes.
  if (from.closest('.menu-popover')) from = document.getElementById('menu-btn') || from;
  // On a phone the row is in the Menu's sheet, which closes as the dialog opens.
  else if (from.closest('.phone-section')) from = document.getElementById('phone-filters-btn') || from;
  if (closeFailure) { closeFailure(true); return; }
  if (loaded) { loaded.toggleDialog(from); return; }
  if (loading || refreshExportButton()) return;
  const address = window.location.pathname;
  loading = true;
  button.setAttribute('aria-busy', 'true');
  let module = null;
  try {
    module = await load();
  } catch (error) {
    window.console.error(error);
  } finally {
    loading = false;
    button.removeAttribute('aria-busy');
  }
  // The reader has gone to another page while it was on its way: do not open over that one.
  if (window.location.pathname !== address) return;
  if (module) module.toggleDialog(from);
  else showFailure(from);
}

/** Close the dialog if it is open (a header popover is opening). Says whether it was. */
export function closeDialog() {
  const button = document.getElementById('export-btn');
  if (button?.getAttribute('aria-expanded') !== 'true') return false;
  if (closeFailure) closeFailure(false);
  else loaded?.toggleDialog(button);
  return true;
}

/** The "Print facility sheet" action for a facility panel (panels.js): a button and the
 * line that says what is happening, or what went wrong. */
export function facilityPrintAction(facilityId) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'text-btn print-sheet-btn';
  button.textContent = 'Print facility sheet';
  const note = document.createElement('span');
  note.className = 'print-sheet-note';
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');
  button.addEventListener('click', async () => {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Preparing the sheet\u2026';
    note.textContent = '';
    try {
      const module = await load().catch((error) => {
        window.console.error(error);
        throw new Error(LOAD_FAILED);
      });
      await module.printFacilitySheet(facilityId);
    } catch (error) {
      window.console.error(error);
      note.textContent = error.message === LOAD_FAILED ? LOAD_FAILED : `The sheet could not be made: ${error.message}`;
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
  const line = document.createElement('p');
  line.className = 'panel-actions';
  line.append(button, note);
  return line;
}

export function initExport(options) {
  env = options;
  window.__hepAtlasExport = window.__hepAtlasExport || {};
  const button = document.getElementById('export-btn');
  if (!button) return;
  button.addEventListener('click', () => toggleDialog(button));
  // Native export controls own their keys, including inside a presenter tour.
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  });
  const talk = document.getElementById('kit-add-btn');
  talk?.addEventListener('click', async () => {
    const status = document.getElementById('kit-status');
    try {
      await (await import('./research/kit-add.js')).addAndSay(status);
    } catch (error) {
      window.console.error(error);
      status.textContent = LOAD_FAILED;
    }
  });
  state.subscribe(() => {
    const status = document.getElementById('kit-status');
    if (status) status.textContent = '';
    if (closeFailure) closeFailure(false);
    refreshExportButton();
  });
  refreshExportButton();
}

/** The view host is made after initExport (app.js): it is handed over here, and the button
 * follows it from then on. */
export function attachViews(host) {
  views = host;
  views.onExportChange(() => refreshExportButton());
  loaded?.attachViews(views);
  refreshExportButton();
}
