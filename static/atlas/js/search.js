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

import { readableName } from './tex.js';
import { createMatcher, buildRelatedTopics, typeWord } from './searchrank.js';

// Said when a query matches nothing: the same partial-coverage honesty as every other empty state.
export const NO_MATCH = 'No match in the Atlas. Coverage is partial, so this is not evidence the experiment doesn\u2019t exist.';

export function init({ inputEl, listEl, entries, navigate, atlas = null, results = [] }) {
  let active = -1;
  let shown = [];
  let reached = []; // per shown entry: the topic it was found through, or null
  const matcher = createMatcher(entries, atlas ? buildRelatedTopics(atlas, results) : new Map());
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

  function isOpen() {
    return !listEl.classList.contains('hidden');
  }

  function close() {
    listEl.innerHTML = '';
    listEl.classList.add('hidden');
    inputEl.setAttribute('aria-expanded', 'false');
    inputEl.removeAttribute('aria-activedescendant');
    shown = [];
    reached = [];
    active = -1;
    announce('');
  }

  function select(entry) {
    inputEl.value = '';
    close();
    navigate(entry.patch || { entity: { type: entry.type, slug: entry.id.split(/:(.+)/)[1] } });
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
    const found = matcher(query);
    shown = found.map((row) => row.entry);
    reached = found.map((row) => row.via);
    listEl.innerHTML = '';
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
      ? `${shown.length} result${shown.length === 1 ? '' : 's'}; press Enter to open ${label(shown[0])}`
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
  inputEl.addEventListener('focus', () => clearTimeout(blurTimer));
  // Words typed before the page was ready are answered now.
  if (inputEl.value && document.activeElement === inputEl) render(inputEl.value);
  document.addEventListener('click', (event) => {
    if (!listEl.contains(event.target) && event.target !== inputEl) close();
  });
}
