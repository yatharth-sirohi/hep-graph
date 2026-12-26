// discovery-published-model.js — the words and numbers of the two "Watch a discovery grow" pages that
// show published checkpoints only (views/discovery-published.js). No DOM, nothing drawn at random: it
// is tested in Node (tests/test_atlas_discovery_published.py).

export const PUBLISHED = ['top', 'oscillation'];

/** The checkpoint of the address: 1 to `count`, the first when it names none. */
export const stepOf = (value, count) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, count) : 1;
};

const minus = (n) => String(n).replace(/^-/, '\u2212');
const pair = (plus, less) => (plus === less ? `\u00b1 ${plus}` : `+${plus} \u2212${less}`);

const places = (n) => (String(n).split('.')[1] ?? '').length;
/** A number with at least `count` decimals: JSON forgets the last 0 of a printed "0.60". */
export const padded = (n, count) => n.toFixed(Math.max(count, places(n)));

/** A published value with the uncertainties its paper prints: "174 ± 10 +13 −12". The first is the
 * statistical one (or the only one), then the systematic one, then the theoretical one. */
export function valueText(v) {
  // The value keeps as many decimals as its first uncertainty is printed with.
  let text = minus(v.plus == null ? v.value : padded(v.value, Math.max(places(v.plus), places(v.minus))));
  if (v.plus != null) text += ` ${pair(v.plus, v.minus)}`;
  if (v.syst_plus != null) text += ` ${pair(v.syst_plus, v.syst_minus)}`;
  if (v.theory != null) text += ` \u00b1 ${v.theory}`;
  return text;
}

/** A probability as the paper words it: "0.26%", or "1 × 10⁻⁶". */
export function chanceText(p) {
  if (p >= 0.001) return `${Number((100 * p).toPrecision(2))}%`;
  const [digits, power] = p.toExponential().split('e-');
  return `${digits} \u00d7 10\u207b${[...power].map((d) => '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'[d]).join('')}`;
}

/** The two uncertainties added in quadrature, for the thin outer bar of a chart (our arithmetic). */
export const totalError = (v) => ({
  plus: Math.hypot(v.plus ?? 0, v.syst_plus ?? 0),
  minus: Math.hypot(v.minus ?? 0, v.syst_minus ?? 0),
});

/** The significance as the paper states it; a lower bound keeps its "more than". */
export function sigmaText(stage) {
  if (stage.sigma == null) return 'none stated';
  return `${stage.more_than ? 'more than ' : ''}${stage.sigma} \u03c3`;
}

const UNITS = { 'pb^-1': 'pb\u207b\u00b9', 'fb^-1': 'fb\u207b\u00b9', 'kt yr': 'kt\u00b7yr', '10^6 cm^-2 s^-1': '\u00d7 10\u2076 cm\u207b\u00b2 s\u207b\u00b9' };
export const unitText = (unit) => UNITS[unit] ?? unit;

/** How much data a checkpoint stands on, as far as its paper says. */
export function dataText(stage) {
  if (stage.lumi != null) {
    return `${stage.lumi_approx ? 'about ' : stage.lumi_up_to ? 'up to ' : ''}${stage.lumi} ${unitText(stage.lumi_unit)}`;
  }
  const parts = [];
  if (stage.exposure) parts.push(`${stage.exposure.value} ${unitText(stage.exposure.unit)}`);
  if (stage.livedays) parts.push(`${stage.livedays.value.toLocaleString('en-US')} days`);
  return parts.join(', ') || 'not listed on this page';
}

/** The top quark mass a rate was worked out for, as `result` words it: "for a mass of 173.3 GeV". */
export const assumedMass = (stage) => /\((for a mass of [\d.]+ GeV)\)/.exec(stage.result ?? '')?.[1] ?? '';

/** A note without the sentences that are only about how a quote was typed. */
export const readerNote = (note) => String(note ?? '').split(/(?<=\.)\s+/).filter((s) => !/written on one line/.test(s)).join(' ');

/** Every quoted sentence of a checkpoint or fact, each once, with where it stands. */
export function quotesOf(row) {
  const found = new Map();
  const walk = (node, locator) => {
    if (!node || typeof node !== 'object') return;
    const here = node.locator ?? locator;
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && /(^|_)quote$/.test(key)) {
        const where = node[key.replace(/quote$/, 'locator')] ?? here;
        if (!found.has(value)) found.set(value, where);
      } else if (typeof value === 'object') walk(value, here);
    }
  };
  walk(row, row.locator);
  return [...found].map(([quote, locator]) => ({ quote, locator }));
}
