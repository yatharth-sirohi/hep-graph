// layer-list.js — the DOM half of a model view: the list of parts that mirrors the model and
// the panel that says what one part does and where its numbers come from. No three.js: it
// works the same beside the 3D stage and beside the flat drawing.
//
// The panel prints facts as the bundle gives them (each quantity's own `display`, quote,
// locator and sources); nothing is converted or computed here.

import { annotatePage, closePopover } from '../glossary.js';
import { renderEvidenceItem } from '../provenance.js';
import {
  WORDS, fieldText, ghostWords, layerRole, listHeading, listRows, panelNotes, rowDetail, visibilityLabel,
} from './describe.js';
import { roleColour } from './palette.js';
import { readerNote } from '../model.js';

export function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (value !== null && value !== undefined && value !== false) el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child);
  }
  return el;
}

/**
 * The list of parts and, under it, what is not drawn.
 *   createLayerList({bundle, onPick(id, fromKeyboard), onToggle(id)})
 *   -> {element, update({selected, hidden: Set}), setTheme(theme)}
 */
export function createLayerList({ bundle, onPick, onToggle }) {
  const rows = new Map();
  const list = h('ul', { class: 'm3-list', id: 'm3-list' });
  const groups = []; // {details, swatch, layers}
  const addRow = (layer, into) => {
    const swatch = h('span', { class: 'm3-swatch', 'aria-hidden': 'true' });
    const pick = h('button', {
      type: 'button', class: 'm3-pick', 'data-layer': layer.id, 'aria-pressed': 'false',
    }, [swatch, h('span', { class: 'm3-row-name' }, layer.name), h('span', { class: 'm3-row-detail' }, rowDetail(layer))]);
    pick.addEventListener('click', (event) => onPick(layer.id, event.detail === 0));
    const eye = h('button', { type: 'button', class: 'm3-eye', 'data-layer': layer.id }, 'Hide');
    eye.addEventListener('click', () => onToggle(layer.id));
    const row = h('li', { class: `m3-row${layer.ghost ? ' is-ghost' : ''}` }, [pick, eye]);
    rows.set(layer.id, { layer, row, pick, eye, swatch });
    into.append(row);
  };
  for (const item of listRows(bundle.layers)) {
    if (item.layer) {
      addRow(item.layer, list);
      continue;
    }
    const swatch = h('span', { class: 'm3-swatch', 'aria-hidden': 'true' });
    const inner = h('ul', { class: 'm3-list' });
    for (const layer of item.layers) addRow(layer, inner);
    const details = h('details', {}, [h('summary', {}, [swatch, item.group]), inner]);
    groups.push({ details, swatch, layers: item.layers });
    list.append(h('li', { class: 'm3-group' }, details));
  }
  const element = h('div', { class: 'm3-parts' }, [
    h('h3', { class: 'm3-heading', id: 'm3-list-heading' }, listHeading(bundle.template)),
    list,
    bundle.not_drawn?.length ? h('div', { class: 'm3-not-drawn' }, [
      h('h3', { class: 'm3-heading' }, WORDS.notDrawn),
      h('ul', {}, bundle.not_drawn.map((n) => h('li', {}, [h('strong', {}, n.name), `: ${n.reason}`]))),
    ]) : null,
  ]);
  return {
    element,
    update({ selected, hidden }) {
      // The chosen part's row is shown, also when it was chosen on the picture.
      for (const { details, layers } of groups) if (layers.some((l) => l.id === selected)) details.open = true;
      for (const [id, { layer, row, pick, eye }] of rows) {
        const visible = !hidden.has(id);
        pick.setAttribute('aria-pressed', String(id === selected));
        row.classList.toggle('is-selected', id === selected);
        row.classList.toggle('is-hidden', !visible);
        eye.textContent = visible ? 'Hide' : 'Show';
        eye.setAttribute('aria-label', visibilityLabel(layer, visible));
      }
    },
    setTheme(theme) {
      for (const { layer, swatch } of rows.values()) swatch.style.background = roleColour(layer.role, theme);
      for (const { layers, swatch } of groups) swatch.style.background = roleColour(layers[0].role, theme);
    },
  };
}

/** A fact's claim in the Sources shape of every panel. */
function evidence(label, quantity) {
  const notes = [quantity.note, quantity.from_spec ? 'The same number the detector’s own record holds.' : ''];
  return {
    label: `${label}: ${quantity.display ?? quantity.value}`,
    note: readerNote(notes.filter(Boolean).join(' ')) || null,
    quote: quantity.quote, locator: quantity.locator, confidence: quantity.confidence,
    sourceIds: quantity.sources,
  };
}

/** Every sourced claim a part rests on: its sizes, its material and the field inside it. */
export function layerClaims(bundle, layer) {
  const claims = layer.facts.map((f) => evidence(f.label, f.quantity));
  if (layer.material) claims.push(evidence('Material', layer.material));
  for (const field of bundle.field ?? []) {
    if (field.region === layer.id) {
      claims.push(evidence(fieldLabel(field), { ...field.quantity, display: fieldText(field) }));
    }
  }
  return claims;
}

const fieldLabel = (field) => (field.integral !== undefined ? 'Bending power' : 'Magnetic field');

/** A <details> whose sources are fetched when first opened; the numbers stay if they fail. */
export function evidenceDetails(claims, loadSources) {
  const body = h('div', { class: 'm3-evidence-body' });
  const details = h('details', { class: 'm3-evidence' }, [h('summary', {}, WORDS.evidence), body]);
  let loading = false;
  async function load() {
    if (loading) return;
    loading = true;
    body.replaceChildren(h('p', { class: 'loading-note' }, 'Loading…'));
    try {
      const sources = await loadSources();
      body.replaceChildren(h('ul', { class: 'claim-list' }, claims.map((c) => renderEvidenceItem(c, sources))));
    } catch (error) {
      window.console.error(error);
      loading = false;
      const retry = h('button', { type: 'button', class: 'text-btn' }, WORDS.tryAgain);
      retry.addEventListener('click', load);
      body.replaceChildren(
        h('p', { role: 'alert' }, WORDS.sourcesFailed),
        h('ul', {}, claims.map((c) => h('li', {}, c.label))),
        retry,
      );
    }
  }
  details.addEventListener('toggle', () => { if (details.open && !body.firstChild) load(); });
  return details;
}

/**
 * The panel of the chosen part.
 *   createLayerPanel({bundle, loadSources, onStep(+1 | -1)})
 *   -> {element, show(id | null, {extraNote, focus})}
 */
export function createLayerPanel({ bundle, loadSources, onStep }) {
  const element = h('section', {
    class: 'm3-panel', 'aria-live': 'off', 'aria-labelledby': 'm3-panel-name', hidden: true,
  });
  let shown = null; // the part and note on screen; the note arrives with the 3D stage
  const step = (words, by) => {
    const button = h('button', { type: 'button', class: 'text-btn m3-step', 'data-step': String(by) }, words);
    button.addEventListener('click', () => onStep(by));
    return button;
  };
  const previous = step(WORDS.previous, -1);
  const next = step(WORDS.next, 1);

  function show(id, { extraNote = null, focus = false } = {}) {
    const layer = bundle.layers.find((l) => l.id === id);
    element.hidden = !layer;
    if (!layer) {
      shown = null;
      element.replaceChildren();
      return;
    }
    const heading = h('h3', { class: 'm3-panel-name', id: 'm3-panel-name', tabindex: '-1' }, layer.name);
    const key = `${id}|${extraNote ?? ''}`;
    if (shown !== key) {
      const facts = layer.facts.map((f) => [f.label, f.quantity.display]);
      if (layer.material) facts.push(['Material', layer.material.display ?? layer.material.value]);
      for (const field of bundle.field ?? []) {
        if (field.region === layer.id) facts.push([fieldLabel(field), fieldText(field)]);
      }
      const hadFocus = element.contains(document.activeElement) ? document.activeElement.dataset.step : null;
      closePopover({ restoreFocus: false }); // its term may be about to go
      element.replaceChildren(
        ...[
          heading,
          h('p', { class: 'm3-role' }, layerRole(layer)),
          layer.ghost ? h('p', { class: 'm3-ghost' }, [
            h('strong', {}, ghostWords(layer)),
            ` ${[layer.ghost_reason, WORDS.ghostDrawing].filter(Boolean).join(' ')}`,
          ]) : null,
          h('p', { 'data-gloss': '' }, layer.what),
          facts.length ? h('dl', { class: 'm3-facts' }, facts.map(([label, value]) => h('div', {}, [
            h('dt', {}, `${label}:`), ' ', h('dd', {}, value),
          ]))) : null,
          ...panelNotes(layer, extraNote)
            .map((note) => h('p', { class: 'm3-note' }, note)),
          layer.facts.length || layer.material || (bundle.field ?? []).some((f) => f.region === id)
            ? evidenceDetails(layerClaims(bundle, layer), loadSources) : null,
          h('div', { class: 'm3-steps' }, [previous, next]),
        ].filter(Boolean),
      );
      // "Next part" pressed from the keyboard keeps its place while the panel is rebuilt.
      if (hadFocus) element.querySelector(`[data-step="${hadFocus}"]`)?.focus({ preventScroll: true });
      annotatePage(element);
      shown = key;
    }
    if (focus) element.querySelector('#m3-panel-name').focus({ preventScroll: true });
  }

  return { element, show };
}
