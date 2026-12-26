// "One sterile neutrino, three kinds of experiment": all the physics, as pure functions of
// data/atlas/models/sterile-consistency.json (`data`), the three panel bundles of the
// sterile-neutrinos plot (`panels` = {electron, appearance, muon}, each the object in
// plots/sterile-neutrinos--<panel>.json, `{panel, papers}`) and the visitor's inputs. No DOM.
// Stage 2 draws the page at /atlas/view/sterile-consistency.
//
// CONTROLS (every default is the published case)
//   st1  |Ue4|^2, electron mixing     1e-4 to 0.3, log slider    default 0.01
//   st2  |Um4|^2, muon mixing         1e-4 to 0.3, log slider    default 0.15775
//   st3  mass splitting dm2_41, eV^2  0.01 to 100, log slider    default 0.559
//   st4  experiment left out          select: '' (none) or a slug of `experiments()`; default ''
// The default is the appearance best fit of arXiv:1803.10661 (dm2 = 0.559 eV^2,
// sin^2 2theta_mue = 6.31e-3). Appearance fixes only the PRODUCT |Ue4|^2 |Um4|^2, so the split is
// OUR CHOICE, and the page must say so: |Ue4|^2 is that paper's electron-disappearance best fit
// (|Ue4| = 0.1), and |Um4|^2 is what the product then requires. Buttons: `presets()`.
// Send values to the address unrounded (or round only the label): a bound at one mass is judged
// only within 1% of that mass (MASS_TOLERANCE).
//
// WHAT THE PAGE DRAWS
//   * the three panels of the sterile plot (electron, appearance, muon), each with the visitor's
//     ONE point at (`evaluate().axes[panel]`, dm2); on the muon panel the axis is shared by
//     sin^2 theta_24 and |Um4|^2, which differ by 1/(1 - |Ue4|^2): draw the point as |Um4|^2 and
//     say that each line is compared in its own variable (rows[i].value);
//   * a table of every published search: excludes / allows / silent, its confidence level, and
//     why it is silent; superseded results are listed as silent and not counted;
//   * the headline (`summary`, `excluders`), then `doors`: who still excludes if one experiment is
//     left out, and whether one experiment alone closes the door (`onlyExperiment`);
//   * the hints (`hints`): inside or outside MiniBooNE's allowed regions, ratios to best fits;
//   * beside them, always, the paper's real combined answer (data.tension: 4.7 sigma, p < 2.6e-6,
//     reactor fluxes fixed) and, for the left-out experiment, its table VII row (`evaluate().pg`,
//     reactor fluxes free; null where the paper prints none). The choice "DeepCore" has none: the
//     paper's row "w/o IceCube" removes IceCube's high-energy sample and keeps DeepCore's, which
//     its table IV counts apart. The combined statement's row carries a `note`: print it.
//
// ILLUSTRATIVE, and the page must say so in these words:
//   "Not a joint fit. Each search only says which side of its own published line your point is on,
//    at that line's own confidence level; lines at different levels and methods are not added up."
//   "Not excluded means no drawn line excludes it, not that the data favour it."
//
// WHAT THE SIMPLE MODEL LEAVES OUT (list it on the page)
//   * the joint likelihood (only the paper's 4.7 sigma is the combined answer);
//   * 3+1 only, short-baseline formulae; no CP phases, no theta_34, no matter effects (the lines
//     from IceCube, MINOS+ and NOvA were fitted with their own assumptions about them);
//   * the other mixing in a one-mixing limit: Super-Kamiokande's |Um4|^2 < 0.041 assumes
//     |Ue4|^2 = 0, and its paper (figure 9) finds the sensitivity to |Um4|^2 is less when |Ue4|^2 is
//     free, so its verdict is least safe at large st1;
//   * near the bottom of st3 (0.01 eV^2) the new splitting is only about four times the
//     atmospheric one: the mixings still convert exactly, but sin^2 2theta_mue is no longer simply
//     the size of the appearance signal (equations 3 and 4 need 1.27 dm2_31 L/E to be small);
//   * results published only as figures or grids (MicroBooNE 2025 among them) are silent;
//   * single-mass limits and bars are never extrapolated; limits at maximal mixing say nothing
//     about the mixings reachable here;
//   * the combined Daya Bay + MINOS+ + Bugey-3 statement is applied to MiniBooNE's 2020 allowed
//     regions; the paper (February 2020) wrote about the LSND and MiniBooNE regions of its day, so
//     the LSND region itself is not tested, and nothing is said outside the drawn regions;
//   * MINOS+'s small second region and NOvA's small low-mass regions are not drawn (the plot's note).
//
// PUBLISHED CASE AGAINST THE PAPER
//   The paper gives no verdict per experiment at its appearance best fit; it says appearance and
//   disappearance data are incompatible (4.7 sigma), driven by MINOS+ and IceCube in the muon
//   channel. sin^2 2theta_mue = 6.31e-3 comes back BY CONSTRUCTION (st2 was chosen from it), so it
//   tests only the arithmetic; what the tool adds is the verdicts. The point is excluded by muon
//   disappearance lines (MINOS+, NOvA 2026, Super-Kamiokande) while the other appearance limits
//   still allow it. IceCube's 2024 result is printed in sin^2 2theta_24, so it is silent here
//   although the paper counts IceCube. Leaving MINOS+ out still leaves lines that exclude, in step
//   with the paper's p = 4.7e-6 without MINOS(+).
//   The verdict on this very fit is printed, though: arXiv:2002.00301 shows (figures 3 and 4) that the
//   region allowed by Dentler and others' fit to all appearance data, updated with MiniBooNE 2018,
//   is excluded by the Daya Bay + MINOS+ + Bugey-3 combination. That agrees with the default here.
//   The paper's best fit to ALL data (dm2 = 6.03, |Ue4| = 0.2, |Um4| = 0.1) is excluded here by
//   PROSPECT 2024, KATRIN 2025 and NOvA 2026, all newer than the paper (2018).

export const RANGES = {
  ue4: { min: 1e-4, max: 0.3 },
  um4: { min: 1e-4, max: 0.3 },
  dm2: { min: 0.01, max: 100 },
};
export const PANELS = ['electron', 'appearance', 'muon'];
/** A limit printed at one mass splitting is applied within this many decades of it (about 1%). */
export const MASS_TOLERANCE = 0.005;

export function defaults(data) {
  const { appearance, nue_disappearance: nue } = data.best_fits;
  const ue4 = Number((nue.ue4.value ** 2).toPrecision(12));
  return { ue4, um4: appearance.sin22_mue.value / (4 * ue4), dm2: appearance.dm2.value, without: '' };
}

export function presets(data) {
  const g = data.best_fits.global;
  return [
    { id: 'appearance', label: 'Appearance data’s best fit', inputs: defaults(data) },
    { id: 'global', label: 'Best fit to all data',
      inputs: { ue4: Number((g.ue4.value ** 2).toPrecision(12)), um4: Number((g.um4.value ** 2).toPrecision(12)),
        dm2: g.dm2.value, without: '' } },
  ];
}

/** The inputs as the controls can hold them: an unreadable one takes the default. */
export function clampInputs(data, raw = {}) {
  const out = defaults(data);
  for (const [key, { min, max }] of Object.entries(RANGES)) {
    const v = raw[key] === '' || raw[key] == null ? NaN : Number(raw[key]);
    if (Number.isFinite(v)) out[key] = Math.min(max, Math.max(min, v));
  }
  if (typeof raw.without === 'string') out.without = raw.without;
  return out;
}

/** The point in every convention the searches use. |Um4| = cos(theta14) sin(theta24). */
export function mixings({ ue4, um4 }) {
  return {
    ue4,
    um4,
    sin22_14: 4 * ue4 * (1 - ue4),
    sin2_24: um4 / (1 - ue4),
    sin22_mue: 4 * ue4 * um4,
  };
}

/** Where a drawn line (segments of [x, y], both axes logarithmic) crosses the mass `y`, sorted. */
export function crossingsAt(segments, y) {
  let top = 0;
  for (const s of segments) for (const p of s) top = Math.max(top, p[1]);
  const at = y === top ? y * (1 - 1e-12) : y;       // the last printed mass belongs to the line
  const out = [];
  for (const s of segments) {
    for (let i = 1; i < s.length; i += 1) {
      const [x1, y1] = s[i - 1];
      const [x2, y2] = s[i];
      if ((y1 <= at && at < y2) || (y2 <= at && at < y1)) {
        const t = (Math.log(at) - Math.log(y1)) / (Math.log(y2) - Math.log(y1));
        out.push(x1 * (x2 / x1) ** t);
      }
    }
  }
  return out.sort((a, b) => a - b);
}

const experimentOf = (papers, from) => {
  const paper = papers[from];
  if (paper && paper.experiment_id) return paper.experiment_id.replace(/^experiment:/, '');
  return from.replace(/-\d{4}-sterile$/, '');
};

/** Every entry of the three panels, drawn or not, with its axis variable. */
export function entries(data, panels) {
  const muon = new Map(data.muon_variables.map((v) => [v.point, v.variable]));
  const out = [];
  for (const panel of PANELS) {
    const { panel: body, papers } = panels[panel];
    for (const [drawn, list] of [[true, body.points], [false, body.not_drawn]]) {
      for (const point of list) {
        const paper = papers[point.from] || {};
        out.push({
          point,
          panel,
          drawn,
          experiment: experimentOf(papers, point.from),
          label: paper.short_label || point.from,
          paper,
          superseded: point.superseded_by || null,
          supersededBy: papers[point.superseded_by]?.short_label || point.superseded_by || '',
          variable: panel === 'electron' ? 'sin22_14' : panel === 'appearance' ? 'sin22_mue' : muon.get(point.id) || null,
        });
      }
    }
  }
  return out;
}

const silent = (reason) => ({ verdict: 'silent', limit: null, reason });
const sided = (value, limit) => ({ verdict: value > limit ? 'excludes' : 'allows', limit, reason: '' });

/** One exclusion bound or curve against the point `x` (its variable) at `dm2`. */
export function judge(point, x, dm2) {
  if (point.kind === 'curve') {
    const at = crossingsAt(point.segments, dm2);
    if (!at.length) return silent('the line is not drawn at this mass splitting');
    // Left of the line (no mixing) is allowed; each crossing changes sides.
    const excluded = at.filter((c) => x > c).length % 2 === 1;
    return { verdict: excluded ? 'excludes' : 'allows', limit: at[0], reason: '' };
  }
  if (point.excluded === 'above') {
    return x >= point.x ? sided(dm2, point.y) : silent('a limit at maximal mixing, which this mixing does not reach');
  }
  if (Array.isArray(point.y)) {
    const [low, high] = point.y;
    if (dm2 < low || (high != null && dm2 > high)) {
      return silent(high == null ? `stated only for ${low} eV² and above` : `stated only from ${low} to ${high} eV²`);
    }
  } else if (Math.abs(Math.log10(dm2 / point.y)) > MASS_TOLERANCE) {
    return silent(`stated only at ${point.y} eV²`);
  }
  return sided(x, point.x);
}

/** The experiments that take part in at least one current verdict: the choices of st4. */
export function experiments(data, panels) {
  // Bugey-3 enters only through the combined statement: its own 1995 line is not drawn.
  const out = new Map([['bugey', 'Bugey']]);
  for (const e of entries(data, panels)) {
    if (e.drawn && !e.superseded && e.point.kind !== 'best_fit' && e.point.excluded) {
      if (!out.has(e.experiment)) out.set(e.experiment, e.label.replace(/\s+\d{4}$/, ''));
    }
  }
  return [...out].map(([slug, label]) => ({ slug, label })).sort((a, b) => a.slug.localeCompare(b.slug));
}

const combinedRows = (data, hints, m, dm2) => data.combined.statements.map((s) => {
  const region = hints.find((h) => h.id === s.region);
  let out;
  if (dm2 >= s.value) out = silent(`stated only for mass splittings below ${s.value} eV²`);
  else if (!region || !region.inside) out = silent('a statement about the LSND and MiniBooNE allowed regions; the point is outside the drawn one');
  else out = { verdict: 'excludes', limit: null, reason: '' };
  // Our reading, not the paper's words: its regions are MiniBooNE's of 2018, the drawn one is of 2020.
  const note = out.verdict === 'excludes'
    ? 'our reading: the paper wrote about the LSND and MiniBooNE regions of its day; here it is applied to MiniBooNE’s region of 2020' : '';
  return { id: `combined#${s.region.split('#')[1]}`, panel: 'appearance', experiment: 'combined', experiments: data.combined.experiments,
    label: data.combined.label, kind: 'statement', channel: 'disappearance', variable: 'sin22_mue', value: m.sin22_mue,
    level: s.level, sources: s.sources, quote: s.quote, locator: s.locator, counted: true, note, ...out };
});

/** Every published search against the point. */
export function evaluate(data, panels, inputs) {
  const m = mixings(inputs);
  const { dm2, without = '' } = inputs;
  const rows = [];
  const hints = [];
  for (const e of entries(data, panels)) {
    const p = e.point;
    const value = e.variable ? m[e.variable] : null;
    const region = p.kind === 'curve' && p.allowed;
    if (e.drawn && (region || p.kind === 'best_fit')) {
      const hint = { id: p.id, panel: e.panel, experiment: e.experiment, label: e.label,
        kind: region ? 'region' : 'best_fit', level: p.level ? p.level.display : '', superseded: e.superseded,
        sources: p.sources, quote: p.quote, locator: p.locator };
      if (region) {
        hint.inside = crossingsAt(p.segments, dm2).filter((c) => value > c).length % 2 === 1;
      } else {
        hint.mixing = p.x.value;
        hint.dm2 = p.y.value;
        hint.ratio = value === null ? null : value / p.x.value;     // your mixing over the hint's
      }
      hints.push(hint);
      continue;
    }
    let out;
    if (e.superseded) out = silent(`replaced by a later result (${e.supersededBy})`);
    else if (!e.drawn) out = silent(p.why_not);
    else if (value === null) out = silent('which muon variable this line is in is not recorded');
    else out = judge(p, value, dm2);
    rows.push({ id: p.id, panel: e.panel, experiment: e.experiment, experiments: [e.experiment], label: e.label,
      kind: p.kind, channel: e.panel === 'appearance' ? 'appearance' : 'disappearance', variable: e.variable, value,
      level: p.level ? p.level.display : '', sources: p.sources, quote: p.quote, locator: p.locator,
      counted: e.drawn && !e.superseded, ...out });
  }
  rows.push(...combinedRows(data, hints, m, dm2));
  for (const row of rows) {
    row.leftOut = !!without && row.experiments.includes(without);
    if (row.leftOut) row.counted = false;
  }
  const excluding = rows.filter((r) => r.counted && r.verdict === 'excludes');
  const excluders = {
    appearance: excluding.filter((r) => r.channel === 'appearance'),
    disappearance: excluding.filter((r) => r.channel === 'disappearance'),
  };
  // The one experiment without which nothing excludes: it takes part in every excluding row.
  const shared = excluding.length
    ? excluding[0].experiments.filter((x) => excluding.every((r) => r.experiments.includes(x))) : [];
  const lsnd = hints.find((h) => h.id === data.compare_points[0]);
  const pg = data.pg_rows.find((r) => r.experiment === without) || null;
  return {
    mixings: m,
    axes: { electron: m.sin22_14, appearance: m.sin22_mue, muon: m.um4 },
    rows,
    hints,
    excluders,
    summary: excluding.length ? 'excluded' : 'not excluded',
    onlyExperiment: shared.length === 1 ? shared[0] : null,
    ratios: {
      appearanceFit: m.sin22_mue / data.best_fits.appearance.sin22_mue.value,
      lsnd: lsnd ? m.sin22_mue / lsnd.mixing : null,
    },
    pg,
  };
}

/** For each experiment that excludes the point: who still does if it is left out (alone). */
export function doors(data, panels, inputs) {
  const all = evaluate(data, panels, { ...inputs, without: '' });
  const names = new Set([...all.excluders.appearance, ...all.excluders.disappearance].flatMap((r) => r.experiments));
  return [...names].sort().map((leftOut) => {
    const out = evaluate(data, panels, { ...inputs, without: leftOut });
    const rest = [...out.excluders.appearance, ...out.excluders.disappearance];
    return { leftOut, stillExcluding: [...new Set(rest.map((r) => r.experiment))].sort() };
  });
}

const row = (section, name, value, unit, node) => ({
  section, name, value, unit,
  source: node ? node.sources.join(' ') : '',
  quote: node ? node.quote : '',
  locator: node ? node.locator : '',
});

/** The rows of "Download the numbers": inputs, outputs, every published value used. */
export function downloadRows(data, panels, inputs) {
  const out = evaluate(data, panels, inputs);
  const m = out.mixings;
  const rows = [
    row('input', 'electron mixing |Ue4|^2', inputs.ue4, ''),
    row('input', 'muon mixing |Um4|^2', inputs.um4, ''),
    row('input', 'mass splitting dm2_41', inputs.dm2, 'eV^2'),
    row('input', 'experiment left out', inputs.without || 'none', ''),
    row('output', 'sin^2 2theta_14', m.sin22_14, ''),
    row('output', 'sin^2 theta_24', m.sin2_24, ''),
    row('output', '|Um4|^2', m.um4, ''),
    row('output', 'sin^2 2theta_mue', m.sin22_mue, ''),
    row('output', 'verdict of the drawn lines', out.summary, ''),
    row('output', 'sin^2 2theta_mue over the appearance best fit', out.ratios.appearanceFit, ''),
  ];
  for (const r of out.rows) {
    const note = r.leftOut ? ' (left out)' : r.reason || r.note ? ` (${r.reason || r.note})` : '';
    rows.push(row('search', `${r.label}, ${r.id}${r.level ? `, ${r.level}` : ''}`, `${r.verdict}${note}`, '', r));
    if (r.limit != null) {
      // A number printed in the quote, or one we read between the points of a published line.
      rows.push(r.kind === 'curve'
        ? row('read from line', `${r.id}: ${r.variable} of the published line at this mass splitting, interpolated`, r.limit, '', r)
        : row('published', `${r.id}: limit on ${r.variable}`, r.limit, '', r));
    }
  }
  for (const h of out.hints) {
    if (h.kind === 'region') {
      rows.push(row('search', `${h.label}, ${h.id}, ${h.level}`, h.inside ? 'inside the allowed region' : 'outside the allowed region', '', h));
    } else {
      rows.push(row('published', `${h.id}: best-fit mixing`, h.mixing, '', h),
        row('published', `${h.id}: best-fit mass splitting`, h.dm2, 'eV^2', h));
    }
  }
  for (const [key, fit] of Object.entries(data.best_fits)) {
    for (const [name, node] of Object.entries(fit)) {
      if (name !== 'label') rows.push(row('published', `best fit, ${fit.label}: ${name}`, node.value, node.unit, node));
    }
  }
  rows.push(row('published', 'appearance against disappearance: p-value below', data.tension.p_value.value, '', data.tension.p_value),
    row('published', 'appearance against disappearance: excluded at', data.tension.sigma.value, 'sigma', data.tension.sigma));
  for (const r of data.pg_rows) rows.push(row('published', `p-value, ${r.label}`, r.value, '', r));
  for (const s of data.combined.statements) rows.push(row('published', `${data.combined.label}, ${s.level}: below`, s.value, 'eV^2', s));
  for (const v of data.muon_variables) rows.push(row('published', `${v.point}: muon variable`, v.variable, '', v));
  for (const [key, node] of Object.entries(data.formulae)) rows.push(row('published', `formula: ${key}`, node.note, '', node));
  return rows;
}
