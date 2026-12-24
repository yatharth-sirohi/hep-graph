// results-layout.js — the strip of "Results as a story": the words beside a mark, the years on the
// axis and where each mark and label goes. Pure arithmetic (no DOM), so the unit check runs it
// under Node; only results-story.js imports it, so the first screen does not carry it.

import { resultMoment } from './results-rows.js';

/** A few words for each landmark, written beside its mark on the results timeline; a second
 * entry replaces the experiment's name where that name would not say who. Editorial words, like
 * the list itself. */
export const LANDMARK_LABELS = {
  'result:atlas-higgs-observation-2012': 'Higgs boson',
  'result:cms-higgs-boson-observation-2012': 'Higgs boson',
  'result:cdf-top-quark-observation-1995': 'top quark',
  'result:d0-top-quark-observation-1995': 'top quark',
  'result:sk-atmospheric-oscillation-evidence-1998': ['neutrinos change type', 'Super-Kamiokande'],
  'result:sno-nc-evidence-2002': 'solar neutrinos change type',
  'result:ua1-w-boson-observation-1983': 'W boson',
  'result:ua2-w-boson-observation-1983': 'W boson',
  'result:ua1-z-boson-observation-1983': 'Z boson',
  'result:mark-j-three-jet-discovery-1979': 'the gluon',
  'result:gargamelle-neutral-currents-1973': 'neutral currents',
  'result:aubert-ting-j-particle-observation-1974': ['the J particle', 'Brookhaven'],
  'result:mark-i-psi-discovery-1974': 'the ψ particle',
  'result:herb-e288-upsilon-observation-1977': ['the Υ particle', 'Fermilab E288'],
  'result:slac-mit-bjorken-scaling-observation-1969': ['grains inside the proton', 'SLAC–MIT'],
  'result:barnes-omega-minus-observation-1964': ['the Ω⁻ particle', 'Brookhaven'],
  'result:cowan-reines-neutrino-detection-1956': ['first neutrinos seen', 'Cowan–Reines'],
  'result:ags-two-neutrinos-observation-1962': ['two kinds of neutrino', 'Brookhaven'],
  'result:mark-i-anomalous-lepton-evidence-1975': 'the tau lepton',
  'result:donut-tau-neutrino-observation-2001': 'the tau neutrino',
  'result:lep-three-neutrino-species-1989': ['three kinds of neutrino', 'LEP'],
  'result:garwin-lederman-weinrich-parity-observation-1957': ['mirror symmetry breaks', 'Nevis'],
  'result:christenson-cronin-fitch-turlay-k2-2pi-evidence-1964': ['CP symmetry breaks', 'Brookhaven'],
  'result:ktev-direct-cp-violation-1999': 'direct CP violation',
  'result:babar-b0-cp-violation-2001': 'CP violation in B mesons',
  'result:belle-cp-violation-observation-2001': 'CP violation in B mesons',
  'result:chamberlain-segre-antiproton-observation-1955': ['the antiproton', 'Bevatron'],
  'result:homestake-flux-measurement-1998': ['neutrinos from the Sun', 'Homestake'],
  'result:kamiokande-sn1987a-1987': 'supernova neutrinos',
  'result:imb-sn1987a-neutrino-burst-observation-1987': 'supernova neutrinos',
  'result:daya-bay-observation-2012': 'reactor neutrinos vanish',
  'result:icecube-evidence-extraterrestrial-neutrinos-2013': 'neutrinos from deep space',
  'result:coherent-observation-2017': 'neutrinos bounce off nuclei',
  'result:whipple-crab-observation-1989': ['gamma rays from the Crab', 'Whipple'],
  'result:dasi-first-cmb-polarization-detection-2002': 'polarised Big Bang glow',
};

/** The words beside a mark: a landmark says what it found and when ("★ Super-Kamiokande:
 * neutrinos change type, 1998"), any other result names its experiment. */
export function markLabel(result, experiment) {
  const landmark = LANDMARK_LABELS[result.id];
  if (!landmark) return experiment;
  const moment = resultMoment(result);
  const [words, who] = [].concat(landmark);
  return `★ ${[who || experiment, words].filter(Boolean).join(': ')}${moment ? `, ${moment.year}` : ''}`;
}

// ------------------------------------------------------------------- the strip
export const MARK = 24; // a mark's box

/** The years the axis names: the smallest round step that leaves `minGap` pixels between two. */
export function yearTicks(d0, d1, trackW, minGap = 52) {
  const perYear = trackW / (d1 - d0);
  const step = [1, 2, 5, 10, 20, 25, 50].find((n) => n * perYear >= minGap) || 100;
  const ticks = [];
  for (let year = Math.ceil(d0 / step) * step; year <= d1; year += step) ticks.push(year);
  return ticks;
}

/**
 * Lays out one lane. `items` (in date order) are `{ t, label, must, dim }`; `must` marks (a
 * landmark, or a result of the timeline's selected year) always keep their label: the rows are
 * packed with room for it, on the right of the mark or, at the strip's end, on its left, and it
 * may lie over the timeline's band. The other labels are placed where room remains, the dimmed
 * ones last, and never across a dashed edge of the band (a gridline would strike through them).
 * Returns `{ placed: [{ item, x, row, labelLeft }], rowsN }`; `labelLeft` is null without a label.
 */
export function layoutLane(items, { xOf, trackW, padL = 8, padR = 22, band = null, measure }) {
  const min = 2 - padL;
  const max = trackW + padR - 2;
  const rows = []; // the taken stretches of each row, [from, to]
  const clear = (row, from, to, gap) => rows[row].every(([a, b]) => to <= a - gap || from >= b);
  const placed = items.map((item) => {
    const x = xOf(item.t);
    const mark = [x - MARK / 2, x + MARK / 2];
    const width = item.label ? measure(item.label) : 0;
    let sides = [null];
    if (item.must && width) {
      const right = x + MARK / 2 - 1;
      const left = x - MARK / 2 + 1 - width;
      sides = [right + width <= max ? right : null, left >= min ? left : null].filter((v) => v !== null);
      if (!sides.length) sides = [null];
    }
    // Marks and owed labels are packed left to right: a row takes this one past its last stretch.
    const endOf = (row) => rows[row].reduce((m, [, b]) => Math.max(m, b), -Infinity);
    let row = -1;
    let labelLeft = null;
    for (let r = 0; row < 0 && r < rows.length; r += 1) {
      for (const side of sides) {
        const from = side === null ? mark[0] : Math.min(mark[0], side);
        if (from >= endOf(r)) { row = r; labelLeft = side; break; }
      }
    }
    if (row < 0) { row = rows.length; rows.push([]); [labelLeft] = sides; }
    rows[row].push(mark);
    if (labelLeft !== null) rows[row].push([labelLeft, labelLeft + width]);
    // An owed label that lies over a dashed edge of the band needs a solid ground of its own.
    const overBand = !!band && labelLeft !== null && [band.left, band.right].some((edge) => edge > labelLeft && edge < labelLeft + width);
    return { item, x, row, labelLeft, overBand };
  });
  const rest = placed.filter((p) => p.item.label && !p.item.must).sort((a, b) => Number(a.item.dim) - Number(b.item.dim));
  for (const p of rest) {
    const left = p.x + MARK / 2 - 1; // a clear 3 px beyond the mark's own edge
    const width = measure(p.item.label);
    let right = max;
    if (band) {
      // From a mark left of the band the label stops before it; from inside it, before its far edge.
      if (p.x < band.left) right = Math.min(right, band.left - 3);
      else if (p.x <= band.right) right = Math.min(right, band.right - 3);
    }
    if (left + width > right) continue;
    // Its own mark reaches 1 px past where the label starts.
    const own = p.x + MARK / 2;
    if (!rows[p.row].every(([a, b]) => b <= own || left + width <= a - 4)) continue;
    p.labelLeft = left;
    rows[p.row].push([left, left + width]);
  }
  return { placed, rowsN: Math.max(1, rows.length) };
}
