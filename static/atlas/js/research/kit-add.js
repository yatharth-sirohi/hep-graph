// kit-add.js — "Add to my talk": put what is on screen (or a named record) in the seminar kit's
// tray and, where the page has a picture (Save image), keep that picture as it is now. Loaded
// the first time one of the buttons is pressed.

import { isItemKey, itemFromAddress, parseItem, tray } from './kit-store.js';
import { putPicture } from './kit-pictures.js';
import { stampWarning, warningFor } from './kit-warning.js';

// Records are words and numbers: the picture behind their panel is the globe, not theirs.
const PICTURED = new Set(['plot', 'model', 'page', 'map', 'globe']);

const blobOf = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

async function capture(key, item) {
  const lazy = await import('../export-lazy.js');
  if (lazy.refreshExportButton()) return 'none'; // the page says it has no figure
  const module = await lazy.exportModule();
  const made = await module.composeView({ preset: 'slide' });
  const badge = [...document.querySelectorAll('.view-host [class*="badge"]')]
    .map((el) => el.textContent.trim()).find((words) => /made[- ]up|illustrat|simplified/i.test(words));
  const warning = warningFor(item) || badge || '';
  const png = await blobOf(warning ? stampWarning(made.canvas, warning) : made.canvas);
  if (!png) return 'failed';
  await putPicture(key, { png, title: made.title, subtitle: made.subtitle, warning });
  return 'taken';
}

/** Adds `key` (default: the page on screen) and returns the sentence that says what happened. */
export async function addToTalk(key = null) {
  const wanted = key || itemFromAddress(window.location.pathname, window.location.search);
  if (!isItemKey(wanted)) return 'This page cannot be added to a talk.';
  const item = parseItem(wanted);
  if (item.path === 'view/kit' || item.path.startsWith('view/kit/')) return 'This is the kit itself.';
  const result = tray.add(wanted);
  if (result === 'full') return 'Your talk kit is full. Remove something first.';
  if (result === 'blocked') return 'This browser did not let the Atlas keep the list, so nothing was added.';
  let picture = 'none';
  // A record named by a button (Cite) is not necessarily what the screen shows.
  if (PICTURED.has(item.kind) && (!key || key === itemFromAddress(window.location.pathname, window.location.search))) {
    try { picture = await capture(wanted, item); } catch (error) { window.console.error(error); picture = 'failed'; }
  }
  const count = tray.read().items.length;
  const words = result === 'there' ? 'Already in your talk kit' : 'Added to your talk kit';
  const extra = { taken: ', with its picture', failed: ', but its picture could not be made', none: '' }[picture];
  return `${words} (${count})${extra}.`;
}

/** Fill a status element with the sentence and a link to the kit. */
export async function addAndSay(status, key = null) {
  status.textContent = 'Adding to your talk kit…';
  const words = await addToTalk(key);
  const link = document.createElement('a');
  link.href = '/atlas/view/kit';
  link.textContent = 'Open the kit';
  status.replaceChildren(document.createTextNode(`${words} `), link);
  return words;
}

/** A small "Add to my talk" button and its status line, for a page's own row of actions. */
export function talkAction(key = null) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'text-btn kit-add';
  button.textContent = 'Add to my talk';
  const status = document.createElement('span');
  status.className = 'kit-add-status';
  status.setAttribute('role', 'status');
  button.addEventListener('click', () => addAndSay(status, key));
  return [button, status];
}
