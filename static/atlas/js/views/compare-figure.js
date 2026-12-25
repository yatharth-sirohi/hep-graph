// compare-figure.js — the picture that opens "Compare experiments": the compared detectors side
// by side at one scale beside a person, in the detector line-up's own shapes and from the same
// sourced sizes (scale-detectors.js). A detector without them is named, never drawn from a guess.

import { PERSON_HEIGHT_M, lineupEntry } from './scale-detectors.js';
import { outlinePath, person, rimPath } from './detector-scale.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HEIGHT_PX = 200; // the tallest shape
const PERSON_PX = 34; // the person's column
const GAP_PX = 14;

function s(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'text') el.textContent = value;
    else el.setAttribute(key, String(value));
  }
  for (const child of children) if (child) el.appendChild(child);
  return el;
}

const size = (spec) => `${spec.approx ? '~' : ''}${Number(spec.metres.toFixed(spec.metres >= 100 ? 0 : 1)).toLocaleString('en-US')}`;

/** The detectors of the compared experiments: those with a sourced width and height, and the names of the rest. */
export function compareSizes(atlas, experiments) {
  const drawn = [];
  const missing = [];
  for (const experiment of experiments) {
    for (const id of experiment.detector_ids || []) {
      const record = (atlas.detectors || {})[id];
      if (!record || drawn.some((entry) => entry.id === id)) continue;
      const entry = lineupEntry(record);
      if (entry) drawn.push(entry);
      else missing.push(record.name);
    }
  }
  return { drawn, missing };
}

/** A `<figure>` for the width it is given, or null when no compared detector has sizes to draw. */
export function compareFigure(atlas, experiments, width) {
  const { drawn, missing } = compareSizes(atlas, experiments);
  if (!drawn.length) return null;
  const tallest = Math.max(PERSON_HEIGHT_M, ...drawn.map((e) => e.height.metres));
  const total = drawn.reduce((sum, e) => sum + e.width.metres, 0);
  // One scale for every shape: as large as the row and the height allow.
  const usable = Math.max(160, width - PERSON_PX - GAP_PX * drawn.length - 16);
  const ppm = Math.min(HEIGHT_PX / tallest, usable / total);
  // Each drawing is as tall as its shape, and the row lines up their ground lines (align-items:
  // baseline), so a small detector that wraps to a second row brings no empty space with it.
  const heightOf = (metres) => Math.ceil(metres * ppm) + 6;
  const items = drawn.map((entry) => {
    const w = entry.width.metres * ppm;
    const hgt = entry.height.metres * ppm;
    const boxW = Math.max(w + 2, 2);
    const figH = heightOf(entry.height.metres);
    const base = figH - 2;
    const rim = rimPath(entry.shape, 1, base - hgt, w, hgt);
    const svg = s('svg', { class: 'ds-svg', width: boxW, height: figH, viewBox: `0 0 ${boxW} ${figH}`, 'aria-hidden': 'true' }, [
      s('path', { class: 'ds-shape', d: outlinePath(entry.shape, 1, base - hgt, w, hgt) }),
      rim ? s('path', { class: 'ds-rim', d: rim }) : null,
      s('line', { class: 'ds-ground', x1: 0, x2: boxW, y1: base, y2: base }),
    ]);
    const item = document.createElement('li');
    item.className = 'cmp-fig-item';
    item.dataset.detector = entry.id;
    const name = document.createElement('strong');
    name.textContent = entry.label;
    const dims = document.createElement('span');
    dims.textContent = `${size(entry.width)} × ${size(entry.height)} m${entry.part ? ` (${entry.part})` : ''}`;
    item.append(svg, name, dims);
    return item;
  });
  const figPerson = document.createElement('li');
  figPerson.className = 'cmp-fig-item cmp-fig-person';
  const figH = heightOf(PERSON_HEIGHT_M);
  const figSvg = s('svg', { class: 'ds-svg', width: PERSON_PX, height: figH, viewBox: `0 0 ${PERSON_PX} ${figH}`, 'aria-hidden': 'true' }, [
    person(PERSON_PX / 2, figH - 2, PERSON_HEIGHT_M * ppm),
    s('line', { class: 'ds-ground', x1: 0, x2: PERSON_PX, y1: figH - 2, y2: figH - 2 }),
  ]);
  const label = document.createElement('span');
  label.textContent = `${PERSON_HEIGHT_M} m`;
  figPerson.append(figSvg, label);
  const list = document.createElement('ul');
  list.className = 'cmp-fig-row';
  list.setAttribute('aria-label', 'The compared detectors at one scale, beside a person');
  list.append(figPerson, ...items);
  const caption = document.createElement('figcaption');
  caption.textContent = `One scale for every shape. Sizes from the detector records; each is sourced in the table below.${
    missing.length ? ` Not drawn, for want of two sourced sizes: ${missing.join('; ')}.` : ''}`;
  const figure = document.createElement('figure');
  figure.className = 'cmp-figure';
  figure.append(list, caption);
  return figure;
}
