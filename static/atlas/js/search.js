// search.js — a typed global search over search.json, rendered as a
// keyboard-navigable combobox ("DUNE — Experiment", "Fermilab — Facility").
//
// ARIA 1.2 editable combobox with list autocomplete: focus stays in the text
// box; the highlighted option is named by aria-activedescendant. The first
// option is active as soon as a list appears, so typing a name and pressing
// Enter opens the best match; ArrowUp/ArrowDown move through the options,
// Escape closes the list (a second Escape clears the box).
//
// What matches, and in what order, is searchrank.js's job.
//
// The search data (search.json, about 140 kB compressed) is not part of the first screen:
// `load()` is called the first time the box takes focus, and the matcher is made when it
// answers. A query typed before that is answered when the data arrives; Enter pressed on
// it opens the best match then. Until then a note under the box says the search is loading,
// or that it could not be loaded (the next keystroke asks again).

import { readableName } from './tex.js';
import { createMatcher, buildRelatedTopics, typeWord } from './searchrank.js';

// Said when a query matches nothing: the same partial-coverage honesty as every other empty state.
export const NO_MATCH = 'No match in the Atlas. Coverage is partial, so this is not evidence the experiment doesn\u2019t exist.';
// Said under the box while the search data travels, and when it did not arrive.
export const LOADING = 'Loading the search\u2026';
export const PARTIAL = 'No exact match. These pages match some of your words.';
export const LOAD_FAILED = 'The search could not be loaded. Check the connection and try again.';

/**
 * `load()` resolves to `{ entries, atlas, results }`: the rows to search, and what
 * searchrank.js needs to reach a record through its research topics. It is called once,
 * on the first focus of the box (again after a failure).
 */
export function init({ inputEl, listEl, load, navigate }) {
  let active = -1;
  let shown = [];
  let reached = []; // per shown entry: the topic it was found through, or null
  let matcher = null; // made when the search data arrives
  let loading = null; // the request in flight, if any
  let waiting = false; // a query was typed before the matcher existed
  let enterWaiting = false; // and Enter was pressed on it
  // A polite live region that says how many options the list holds, so a
  // screen-reader user hears that typing produced results (or none).
  const statusEl = document.getElementById('search-status');

  function label(entry) {
    const type = typeWord(entry);
    return type ? `${readableName(entry)} — ${type}` : readableName(entry);
  }

  function announce(text) {
    if (statusEl) statusEl.textContent = text;
  }

  // The note that stands where the list will be. It is not part of the listbox (it holds
  // no option), so it is a box of its own with the list's look; the live region says it.
  const noteEl = Object.assign(document.createElement('div'), { className: 'search-results search-note hidden' });
  noteEl.appendChild(Object.assign(document.createElement('div'), { className: 'search-empty' }));
  listEl.after(noteEl);

  function showNote(text) {
    noteEl.firstChild.textContent = text;
    noteEl.classList.remove('hidden');
    announce(text);
  }

  function isOpen() {
    return !listEl.classList.contains('hidden') || !noteEl.classList.contains('hidden');
  }

  function clearList() {
    listEl.innerHTML = '';
    listEl.classList.add('hidden');
    inputEl.setAttribute('aria-expanded', 'false');
    inputEl.removeAttribute('aria-activedescendant');
    shown = [];
    reached = [];
    active = -1;
  }

  function close() {
    clearList();
    noteEl.classList.add('hidden');
    waiting = false;
    enterWaiting = false;
    announce('');
  }

  // Fetch the search data, once. What was typed meanwhile is answered when it is here.
  function ensure() {
    if (matcher || loading) return;
    loading = Promise.resolve().then(load).then(({ entries, atlas = null, results = [], hints = {} }) => {
      matcher = createMatcher(entries, atlas ? buildRelatedTopics(atlas, results) : new Map(), hints);
      loading = null;
      if (!waiting) return;
      const open = enterWaiting;
      render(inputEl.value);
      if (open && shown.length) select(shown[0]);
    }, () => {
      loading = null;
      enterWaiting = false;
      if (waiting) showNote(LOAD_FAILED);
    });
  }

  function press(id) {
    const button = document.getElementById(id);
    // A switch that is already on (projector mode) stays on.
    if (button && button.getAttribute('aria-pressed') !== 'true') button.click();
  }

  function select(entry) {
    inputEl.value = '';
    close();
    // A word of the glossary opens its definition, beside the box; a row for part of the interface
    // presses its button or follows its address, once this click is over.
    if (entry.define) import('./glossary.js').then((glossary) => glossary.showTerm(inputEl, entry.define));
    else if (entry.press) setTimeout(() => press(entry.press), 0);
    else if (entry.href) window.location.assign(entry.href);
    else navigate(entry.patch || { entity: { type: entry.type, slug: entry.id.split(/:(.+)/)[1] } });
  }

  function setActive(index) {
    const items = listEl.querySelectorAll('.search-result');
    items.forEach((el, i) => {
      el.classList.toggle('is-active', i === index);
      el.setAttribute('aria-selected', i === index ? 'true' : 'false');
    });
    if (index >= 0 && items[index]) {
      items[index].scrollIntoView({ block: 'nearest' });
      inputEl.setAttribute('aria-activedescendant', items[index].id);
    } else {
      inputEl.removeAttribute('aria-activedescendant');
    }
    active = index;
  }

  function render(query) {
    if (!query.trim()) { close(); return; }
    if (!matcher) {
      clearList();
      waiting = true;
      enterWaiting = false; // Enter was for the query as it stood
      showNote(LOADING);
      ensure();
      return;
    }
    noteEl.classList.add('hidden');
    waiting = false;
    enterWaiting = false;
    const found = matcher(query);
    shown = found.map((row) => row.entry);
    reached = found.map((row) => row.via);
    listEl.innerHTML = '';
    const partial = found.partial ? PARTIAL : '';
    if (partial) {
      const note = Object.assign(document.createElement('li'), { className: 'search-empty search-partial', textContent: partial });
      note.setAttribute('role', 'presentation');
      listEl.appendChild(note);
    }
    if (!shown.length) {
      // Not an option: it can never be activated or chosen. role=presentation
      // keeps it out of the listbox's option count; the live region says it.
      listEl.appendChild(Object.assign(document.createElement('li'), {
        className: 'search-empty', textContent: NO_MATCH,
      }));
      listEl.lastChild.setAttribute('role', 'presentation');
    } else {
      shown.forEach((entry, i) => {
        const li = document.createElement('li');
        li.className = 'search-result';
        li.id = `search-result-${i}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        // One inline box, so the phone's flex rows keep the label and the note in one line of text.
        const text = document.createElement('span');
        text.textContent = readableName(entry);
        const type = typeWord(entry);
        if (type) {
          // The dash is for a screen reader and for copying; the eye has the small grey word.
          text.append(
            Object.assign(document.createElement('span'), { className: 'search-sep', textContent: ' — ' }),
            Object.assign(document.createElement('span'), { className: 'search-type', textContent: type }),
          );
        }
        // A row reached through a research topic (ATLAS for "Higgs") says so, so
        // it is not mistaken for a record that has the word in its own name.
        if (reached[i]) {
          text.appendChild(Object.assign(document.createElement('span'), {
            className: 'search-via', textContent: ` · via ${reached[i]}`,
          }));
        }
        li.appendChild(text);
        li.addEventListener('mousedown', (event) => {
          event.preventDefault();
          select(entry);
        });
        // One highlighted row at a time: hovering moves the active option
        // instead of leaving the keyboard's row and the pointer's both lit.
        li.addEventListener('mousemove', () => { if (active !== i) setActive(i); });
        listEl.appendChild(li);
      });
    }
    listEl.classList.remove('hidden');
    inputEl.setAttribute('aria-expanded', 'true');
    // The best match is highlighted from the start, so Enter has a target.
    setActive(shown.length ? 0 : -1);
    announce(shown.length
      ? `${partial ? `${partial} ` : ''}${shown.length} result${shown.length === 1 ? '' : 's'}; press Enter to open ${label(shown[0])}`
      : NO_MATCH);
  }

  inputEl.addEventListener('input', () => render(inputEl.value));
  inputEl.addEventListener('keydown', (event) => {
    // Enter confirming an IME composition is not a request to open anything.
    if (event.isComposing || event.keyCode === 229) return;
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      // Alt+arrow is the combobox shorthand for "show the list" and must not
      // move the highlight; a closed list with text in the box reopens.
      if (!isOpen()) {
        if (!inputEl.value.trim()) return;
        event.preventDefault();
        render(inputEl.value);
        return;
      }
      event.preventDefault();
      if (event.altKey || !shown.length) return;
      const step = key === 'ArrowDown' ? 1 : -1;
      setActive((active + step + shown.length) % shown.length);
    } else if (key === 'Enter') {
      if (!matcher) {
        // Asked before the search data is here: the best match opens when it arrives.
        if (!inputEl.value.trim()) return;
        event.preventDefault();
        render(inputEl.value);
        enterWaiting = true;
        return;
      }
      if (!isOpen()) {
        // The list was dismissed (Escape) but the box still holds a query:
        // Enter asks for it again rather than doing nothing.
        if (!inputEl.value.trim()) return;
        render(inputEl.value);
      }
      if (active >= 0 && shown[active]) {
        event.preventDefault();
        select(shown[active]);
      } else if (isOpen()) {
        event.preventDefault(); // no match — nothing to open
      }
    } else if (key === 'Escape') {
      // Escape belongs to the search box while it has something to dismiss;
      // otherwise it falls through to app.js, which closes the record panel.
      if (isOpen()) {
        event.stopPropagation();
        close();
      } else if (inputEl.value) {
        event.stopPropagation();
        inputEl.value = '';
      }
    }
  });
  // Closing on blur waits a moment so a click on an option still lands; coming
  // back into the box cancels it, or a stale timer from leaving it a moment ago
  // would shut the list the reader is typing into.
  let blurTimer = 0;
  inputEl.addEventListener('blur', () => { blurTimer = setTimeout(close, 120); });
  inputEl.addEventListener('focus', () => { clearTimeout(blurTimer); ensure(); });
  // The box can hold the focus, and words typed in it, before this runs: they are answered now.
  if (document.activeElement === inputEl) { if (inputEl.value) render(inputEl.value); else ensure(); }
  document.addEventListener('click', (event) => {
    if (!listEl.contains(event.target) && !noteEl.contains(event.target) && event.target !== inputEl) close();
  });
}
