import { normaliseLimitProbe } from './views/limit-probe-model.js';
import { normaliseCollisionEnergy } from './views/collision-model.js';
import { normaliseEnergy, normaliseMixing, readEnergy } from './views/oscillation-model.js';
import { normaliseFluxPair } from './views/underground-compare.js';
import { ROUTE_TYPES, isPlainClick, routeOf, routeOfHash, routePath } from './address.js';
// state.js — the single source of truth for "what is on screen": the route in the
// path (/atlas/facility/<slug> etc., address.js), plus short query state (?y=, ?r=, ?t=, ?s=,
// ?m=, ?arcs=, a tour's ?step= and ?present=, the Results list's own ?ry=/?rx=/?rf=/?rt=/?rk=/?rs=/?rb=;
// on a local map also ?cmp=<facility> and ?cmpc=<lat>,<lon>, the footprint laid
// over it and the map point it is centred on).
// Back/forward and copy-pasted URLs both restore the view.

// ---- Results list (modes.js) ------------------------------------------------
// The Results panel's year / experiment / facility / topic / type filters, its
// sort order and its grouping. They are part of the view, so they live in the
// URL while the panel is open: opening a result and pressing Back, or sending
// the link, brings back the same list. Only values that differ from the
// defaults are written, and only while `m=results` — leaving the panel must not
// strand them in the address of a view that cannot honour them.
const RESULTS_PARAMS = {
  year: 'ry', experiment: 'rx', facility: 'rf', topic: 'rt', type: 'rk', sort: 'rs', group: 'rb',
};
const RESULTS_SORTS = ['highlights', 'date', 'experiment', 'type'];
const RESULTS_GROUPS = ['none', 'year', 'experiment'];

export function defaultResultsView() {
  return { year: '', experiment: '', facility: '', topic: '', type: '', sort: 'highlights', group: 'none' };
}

function parseResultsView(params) {
  const view = defaultResultsView();
  for (const key of ['year', 'experiment', 'facility', 'topic', 'type']) {
    const value = params.get(RESULTS_PARAMS[key]);
    if (value) view[key] = value;
  }
  const sort = params.get(RESULTS_PARAMS.sort);
  if (RESULTS_SORTS.includes(sort)) view.sort = sort;
  const group = params.get(RESULTS_PARAMS.group);
  if (RESULTS_GROUPS.includes(group)) view.group = group;
  return view;
}

// ---- walk-in model view (views/model.js) -- begin ---------------------------
const MODEL_ID = /^[a-z0-9][a-z0-9-]*$/;

function parseModelView(params) {
  const layer = /^([a-z0-9][a-z0-9-]*\/)?[a-z0-9][a-z0-9-]*$/.test(params.get('ml') || '') ? params.get('ml') : null;
  const hidden = (params.get('mh') || '').split(',').filter((id) => MODEL_ID.test(id));
  const walk = /^(100|\d{1,2})$/.test(params.get('mi') || '') ? Number(params.get('mi')) : null;
  // null: the model's own default (cut open, except for an array).
  const cut = { 0: false, 1: true }[params.get('mc')] ?? null;
  // `mt`: the month of the build time-lapse; the view holds it inside the model's own range.
  const month = /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(params.get('mt') || '') ? params.get('mt') : null;
  return { layer, hidden, cut, walk, month };
}

const onModel = (entity) => entity?.type === 'view' && String(entity.slug).startsWith('model/');

function writeModelView(params, view) {
  if (!view) return;
  if (view.layer) params.set('ml', view.layer);
  if (view.hidden?.length) params.set('mh', view.hidden.join(','));
  if (view.cut === false || view.cut === true) params.set('mc', view.cut ? '1' : '0');
  if (view.walk != null) params.set('mi', String(view.walk));
  if (view.month) params.set('mt', view.month);
}
// ---- walk-in model view -- end -----------------------------------------------

// ---- Fire a particle (views/fire.js) -- begin --------------------------------
// `fp` particle, `fm` energy in GeV, `fq` charge: the last track fired. In a detector with its
// own particles (models/fire-<slug>.json): `fs` which, `fe` its energy in that file's unit.
// At KATRIN: `fa` the electron's starting angle in degrees, `fx` its energy above the filter in eV.
const FIRE_KINDS = ['electron', 'photon', 'muon', 'pion', 'neutron', 'neutrino'];
const onFire = (entity) => entity?.type === 'view' && String(entity.slug).split('/')[0] === 'fire';

function parseFire(params) {
  const signal = params.get('fs');
  if (signal && /^[a-z0-9-]{1,24}$/.test(signal)) {
    const fe = Number(params.get('fe'));
    return { signal, energy: Number.isFinite(fe) && fe > 0 ? fe : null };
  }
  if (params.has('fa') || params.has('fx')) {
    const number = (key) => { const n = Number(params.get(key) || NaN); return Number.isFinite(n) ? n : null; };
    return { angle: number('fa'), surplus: number('fx') };
  }
  const kind = params.get('fp');
  if (!FIRE_KINDS.includes(kind)) return null;
  const gev = Number(params.get('fm') ?? 20);
  return {
    kind,
    energy: Number.isFinite(gev) ? Number(Math.min(Math.max(gev, 0.5), 100).toPrecision(3)) : 20,
    charge: params.get('fq') === '1' ? 1 : -1,
  };
}

function writeFire(params, fire) {
  if (!fire) return;
  if (fire.signal) {
    params.set('fs', fire.signal);
    if (fire.energy) params.set('fe', String(fire.energy));
    return;
  }
  if ('angle' in fire) {
    if (fire.angle != null) params.set('fa', String(fire.angle));
    if (fire.surplus != null) params.set('fx', String(fire.surplus));
    return;
  }
  params.set('fp', fire.kind);
  params.set('fm', String(fire.energy));
  if (['electron', 'muon', 'pion'].includes(fire.kind)) params.set('fq', String(fire.charge));
}
// ---- Fire a particle -- end --------------------------------------------------
// ---- shaft ride (views/shaft.js): `sd`, the depth in whole m.w.e. -------------
const onShaft = (entity) => entity?.type === 'view' && /^shaft(\/|$)/.test(String(entity.slug));
const shaftDepth = (value) => (/^\d{1,5}$/.test(String(value ?? '')) ? Number(value) : null);
// ---- watch a discovery grow (views/discovery.js): `ds` the seed, `df` the data (fb^-1 for the Higgs,
// nb^-1 for the W and Z), `dh=0` the signal switched off.
// `dc` the checkpoint shown on the pages of published checkpoints (top, oscillation).
// (`dl` is a key of "design a detector" below: no key belongs to two pages.)
const onDiscovery = (entity) => entity?.type === 'view' && /^discovery\/(higgs|z|w|top|oscillation)$/.test(String(entity.slug));
function parseDiscovery(params) {
  if (params.has('dc')) {
    const step = Number(params.get('dc'));
    return { step: Number.isInteger(step) && step >= 1 && step <= 99 ? step : null };
  }
  if (!params.has('ds') && !params.has('df') && !params.has('dh')) return null;
  const seed = Number(params.get('ds'));
  const lumi = parseFloat(params.get('df'));
  return {
    seed: Number.isInteger(seed) && seed >= 1 && seed <= 999999 ? seed : null,
    lumi: Number.isFinite(lumi) ? Math.round(Math.min(400, Math.max(0, lumi)) * 10) / 10 : null,
    higgs: params.get('dh') !== '0',
  };
}
function writeDiscovery(params, view) {
  if (!view) return;
  if (view.step) params.set('dc', String(view.step));
  if (view.seed) params.set('ds', String(view.seed));
  if (view.lumi != null) params.set('df', String(view.lumi));
  if (view.higgs === false) params.set('dh', '0');
}
// ---- the decay checker (views/decay-check.js): `dk1` the parent, `dk2` the products (commas),
// `dk3` the momentum in GeV/c, `dk4` the distance in metres. Particle ids are checked by the view.
const onDecay = (entity) => entity?.type === 'view' && /^decay-check\/?$/.test(entity.slug);
const DECAY_ID = /^[a-z][a-z0-9+-]{0,15}$/;
function parseDecay(params) {
  if (!['dk1', 'dk2', 'dk3', 'dk4'].some((key) => params.has(key))) return null;
  const positive = (key) => { const n = Number(params.get(key) || NaN); return n > 0 && n <= 1e15 ? n : null; };
  const daughters = (params.get('dk2') || '').split(',').filter((id) => DECAY_ID.test(id)).slice(0, 4);
  return {
    parent: DECAY_ID.test(params.get('dk1') || '') ? params.get('dk1') : null,
    daughters: daughters.length ? daughters : null,
    p: params.get('dk3') === '0' ? 0 : positive('dk3'),
    d: positive('dk4'),
  };
}
function writeDecay(params, view) {
  if (!view) return;
  if (view.parent) params.set('dk1', view.parent);
  if (view.daughters) params.set('dk2', view.daughters.join(','));
  if (view.p != null) params.set('dk3', String(view.p));
  if (view.d != null) params.set('dk4', String(view.d));
}
// ---- the 1987 supernova (views/supernova-1987a.js): `sn1` mass in eV, `sn2` distance in kpc, `sn3` the
// events counted, `sn4` the shift of Kamiokande's clock in s. The view clamps them.
const onSupernova = (entity) => entity?.type === 'view' && /^supernova-1987a\/?$/.test(String(entity.slug));
const SUPERNOVA_PARAMS = [['sn1', 'mass'], ['sn2', 'distance'], ['sn3', 'set'], ['sn4', 'shift']];
const parseSupernova = (params) => (SUPERNOVA_PARAMS.some(([k]) => params.has(k))
  ? Object.fromEntries(SUPERNOVA_PARAMS.filter(([k]) => params.has(k)).map(([k, name]) => [name, params.get(k).slice(0, 12)])) : null);
// ---- find a particle (views/find-particle.js): `od1`, `od2` the mass window in GeV, `od3` the
// smallest muon pT, `od4` the largest muon |eta|, `od5` the bins drawn, `od6=1` both muons global.
const onFind = (entity) => entity?.type === 'view' && /^find-particle\/?$/.test(entity.slug);
const FIND_PARAMS = [['od1', 'lo'], ['od2', 'hi'], ['od3', 'pt'], ['od4', 'eta'], ['od5', 'bins'], ['od6', 'global']];
function parseFind(params) {
  if (!FIND_PARAMS.some(([k]) => params.has(k))) return null;
  return Object.fromEntries(FIND_PARAMS.map(([k, name]) => [name, name === 'global' ? params.get(k) === '1' : params.get(k)]));
}
function writeFind(params, view) {
  if (!view) return;
  const usual = { lo: 0.3, hi: 300, pt: 0, eta: 2.4, bins: 150, global: false }; // find-particle-model.js DEFAULTS
  for (const [k, name] of FIND_PARAMS) {
    const value = view[name];
    if (value === null || value === undefined || value === '' || value === false || Number(value) === usual[name]) continue;
    params.set(k, value === true ? '1' : String(value));
  }
}
// ---- set a proton-lifetime limit (views/set-limit.js): `lm1` the published search, `lm2` exposure in
// kt yr, `lm3` efficiency in %, `lm4` background per Mt yr, `lm5` candidates seen.
const onSetLimit = (entity) => entity?.type === 'view' && /^set-limit\/?$/.test(String(entity.slug));
const SET_LIMIT_PARAMS = [['lm1', 'case'], ['lm2', 'exposure'], ['lm3', 'efficiency'], ['lm4', 'rate'], ['lm5', 'observed']];
const limitValue = (name, value) => ((name === 'case' ? /^[a-z0-9-]{1,30}$/ : /^\d{1,6}(\.\d{1,6})?$/).test(value ?? '') ? value : null);
const parseSetLimit = (params) => (SET_LIMIT_PARAMS.some(([k]) => params.has(k))
  ? Object.fromEntries(SET_LIMIT_PARAMS.map(([k, name]) => [name, limitValue(name, params.get(k))])) : null);
// ---- today's best and the next goals (views/frontier.js): `nx1` the question, `nx2=bg` the
// square-root rule, `nx3` the exposure multiple.
const onFrontier = (entity) => entity?.type === 'view' && /^frontier\/?$/.test(String(entity.slug));
function parseFrontier(params) {
  if (!['nx1', 'nx2', 'nx3'].some((k) => params.has(k))) return null;
  const k = Number(params.get('nx3'));
  return {
    q: /^[a-z0-9-]{1,40}$/.test(params.get('nx1') || '') ? params.get('nx1') : null,
    regime: params.get('nx2') === 'bg' ? 'bg' : 'free',
    k: Number.isFinite(k) && k > 1 ? Math.min(k, 10000) : 1,
  };
}
function writeFrontier(params, view) {
  if (!view) return;
  if (view.q) params.set('nx1', view.q);
  if (view.regime === 'bg') params.set('nx2', 'bg');
  if (view.k > 1) params.set('nx3', String(view.k));
}
// ---- where neutrino experiments sit (views/baseline.js): `le1` the mass splitting in eV^2, `le2` the
// distance in km, `le3` the energy in MeV, `le4` sin^2 2theta, `le5` the experiment started from.
const onBaseline = (entity) => entity?.type === 'view' && /^baseline\/?$/.test(String(entity.slug));
const BASELINE_PARAMS = [['le1', 'dm2'], ['le2', 'L'], ['le3', 'E'], ['le4', 's2']];
function parseBaseline(params) {
  const view = {};
  for (const [k, name] of BASELINE_PARAMS) {
    const value = parseFloat(params.get(k));
    if (Number.isFinite(value) && value > 0) view[name] = value;
  }
  if (/^[a-z0-9-]{1,60}$/.test(params.get('le5') || '')) view.exp = params.get('le5');
  return Object.keys(view).length ? view : null;
}
function writeBaseline(params, view) {
  if (!view) return;
  for (const [k, name] of BASELINE_PARAMS) if (view[name] != null) params.set(k, String(view[name]));
  if (view.exp) params.set('le5', view.exp);
}
// ---- half-life to neutrino mass (views/half-life-to-mass.js): `hm1` isotope and half-life, `hm2`
// matrix element, `hm3` gA, `hm4` lightest mass in meV. Only what was changed; the model reads them.
const onHalfLife = (entity) => entity?.type === 'view' && /^half-life-to-mass\/?$/.test(entity.slug);
const HALF_LIFE_KEYS = ['hm1', 'hm2', 'hm3', 'hm4'];
function parseHalfLife(params) {
  const out = Object.fromEntries(HALF_LIFE_KEYS.filter((k) => /^[a-z0-9.+_ -]{1,40}$/.test(params.get(k) || '')).map((k) => [k, params.get(k)]));
  return Object.keys(out).length ? out : null;
}
function writeHalfLife(params, view) {
  for (const k of HALF_LIFE_KEYS) if (view?.[k] != null) params.set(k, view[k]);
}
// ---- weigh the neutrino at the tritium endpoint (views/tritium-endpoint.js): `te1` mass squared
// (eV^2), `te2` endpoint shift (eV), `te3` resolution (eV), `te4` background (per 1000 s), `te5`
// days; `te6` best fit and `te7` its error (eV^2). Only what was changed.
const onTritium = (entity) => entity?.type === 'view' && /^tritium-endpoint\/?$/.test(entity.slug);
const TRITIUM_PARAMS = [['te1', 'massSquared'], ['te2', 'shift'], ['te3', 'resolution'], ['te4', 'background'], ['te5', 'days'], ['te6', 'bestFit'], ['te7', 'error']];
function parseTritium(params) {
  const out = {};
  for (const [param, key] of TRITIUM_PARAMS) {
    const text = params.get(param);
    if (text !== null && /^-?\d{1,4}(\.\d{1,3})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeTritium(params, view) {
  for (const [param, key] of TRITIUM_PARAMS) if (view?.[key] != null) params.set(param, String(view[key]));
}
// ---- how big and how clean (views/double-beta-reach.js): `db1` isotope, `db2` exposure in kg yr,
// `db3` background in counts/(keV kg yr), `db4` FWHM in keV, `db5` efficiency in %, `db6` the
// criterion. Only what was changed; the view holds each number inside its range.
const onReach = (entity) => entity?.type === 'view' && /^double-beta-reach\/?$/.test(entity.slug);
const REACH_PARAMS = [['db1', 'isotope', /^[a-z]{1,2}\d{2,3}$/], ['db2', 'exposure'], ['db3', 'background'], ['db4', 'fwhm'],
  ['db5', 'efficiency'], ['db6', 'criterion', /^(limit|discovery)$/]];
function parseReach(params) {
  const out = {};
  for (const [param, key, word] of REACH_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (word) { if (word.test(text)) out[key] = text; }
    else if (/^\d{1,7}(\.\d{1,8})?(e-?\d{1,2})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeReach(params, view) {
  for (const [param, key] of REACH_PARAMS) {
    const value = view?.[key];
    // a small number is written with a power of ten, so that the reader above takes it again
    if (value != null) params.set(param, typeof value === 'number' && value < 1e-3 ? value.toExponential() : String(value));
  }
}
// ---- would a detector have seen it (views/recoils.js): `wr1` WIMP mass in GeV/c2, `wr2` cross-section
// in cm2, `wr3` exposure in tonne days, `wr4` threshold in keV, `wr5` target, `wr6` escape speed in
// km/s. Only what differs from the published case; the page keeps the values inside its controls.
const onRecoils = (entity) => entity?.type === 'view' && /^recoils\/?$/.test(entity.slug);
const RECOIL_PARAMS = [['wr1', 'mass'], ['wr2', 'sigma'], ['wr3', 'exposure'], ['wr4', 'threshold'], ['wr5', 'target'], ['wr6', 'vesc']];
function parseRecoils(params) {
  const out = {};
  for (const [param, key] of RECOIL_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (key === 'target') { if (/^[a-z]{2}$/.test(text)) out.target = text; }
    else if (/^\d{1,6}(\.\d{1,4})?(e-\d{1,2})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeRecoils(params, view) {
  for (const [param, key] of RECOIL_PARAMS) if (view?.[key] != null) params.set(param, String(view[key]));
}
// ---- CP violation or mass ordering (views/cp-counts.js): `cp1` the CP phase in degrees, `cp2` the
// mass ordering, `cp3` sin^2 theta23, `cp4` the exposure multiple, `cp5` the rock density. Only
// what differs from the opening case.
const onCpCounts = (entity) => entity?.type === 'view' && /^cp-counts\/?$/.test(entity.slug);
const CP_PARAMS = [['cp1', 'delta'], ['cp2', 'ordering'], ['cp3', 'sin2Theta23'], ['cp4', 'exposure'], ['cp5', 'density']];
function parseCpCounts(params) {
  const out = {};
  for (const [param, key] of CP_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (key === 'ordering') { if (text === 'no' || text === 'io') out.ordering = text; }
    else if (/^-?\d{1,3}(\.\d{1,3})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeCpCounts(params, view) {
  for (const [param, key] of CP_PARAMS) if (view?.[key] != null) params.set(param, String(view[key]));
}
// ---- one sterile neutrino (views/sterile-consistency.js): `st1` |Ue4|^2, `st2` |Um4|^2,
// `st3` the mass splitting in eV^2, `st4` the experiment left out. Only what was changed.
const onSterile = (entity) => entity?.type === 'view' && /^sterile-consistency\/?$/.test(entity.slug);
const STERILE_PARAMS = [['st1', 'ue4'], ['st2', 'um4'], ['st3', 'dm2'], ['st4', 'without']];
function parseSterile(params) {
  const out = {};
  for (const [param, key] of STERILE_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (key === 'without') { if (/^[a-z0-9-]{1,30}$/.test(text)) out[key] = text; }
    else if (/^\d{1,3}(\.\d{1,20})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeSterile(params, view) {
  for (const [param, key] of STERILE_PARAMS) if (view?.[key] != null && view[key] !== '') params.set(param, String(view[key]));
}
// ---- solar neutrinos from three reactions (views/solar-neutrinos-three.js): `so1` the total flux,
// `so2` the share still electron type in %, `so3` the reactions counted. Only what was changed.
const onSolar = (entity) => entity?.type === 'view' && /^solar-neutrinos-three\/?$/.test(entity.slug);
const SOLAR_PARAMS = [['so1', /^\d{1,2}(\.\d{1,2})?$/], ['so2', /^\d{1,3}(\.\d)?$/], ['so3', /^(cc|es|nc)(\.(cc|es|nc)){0,2}$/]];
function parseSolar(params) {
  const out = {};
  for (const [key, shape] of SOLAR_PARAMS) if (shape.test(params.get(key) ?? '')) out[key] = params.get(key);
  return Object.keys(out).length ? out : null;
}
function writeSolar(params, view) {
  for (const [key] of SOLAR_PARAMS) if (view?.[key] != null) params.set(key, view[key]);
}

// ---- two detectors in one room (views/room.js): `ml` (<detector>/<part>) and `mc` ----
const onRoom = (entity) => entity?.type === 'view' && /^room(\/|$)/.test(String(entity.slug));
// ---- room -- end --------------------------------------------------------------
// ---- powers of ten (views/powers.js): `pt`, the power of ten of the metres shown
const onPowers = (entity) => entity?.type === 'view' && /^powers\/?$/.test(entity.slug);
// ---- muon g-2 inputs (views/g-2-inputs.js): `gt1` the hadronic term, `gt2` the other terms and
// light-by-light, `gt3` the measurement. Kept as written; g-2-inputs-model.js reads them.
const onG2 = (entity) => entity?.type === 'view' && /^g-2-inputs\/?$/.test(String(entity.slug));
function parseG2(params) {
  const out = {};
  for (const key of ['gt1', 'gt2', 'gt3']) {
    const text = params.get(key);
    if (text !== null && /^[a-z0-9.~]{1,40}$/.test(text)) out[key] = text;
  }
  return Object.keys(out).length ? out : null;
}
function writeG2(params, view) {
  for (const key of ['gt1', 'gt2', 'gt3']) if (view?.[key]) params.set(key, view[key]);
}

const powersPt = (value) => (Number.isFinite(value) ? Math.round(Math.min(7.4, Math.max(0.4, value)) * 100) / 100 : null);
// ---- ride the beam (views/ride.js): `rs`, the stop of the ride, counted from 1.
const onRide = (entity) => entity?.type === 'view' && String(entity.slug).startsWith('ride/');
const parseRideStop = (params) => (/^[1-9]$/.test(params.get('rs') || '') ? Number(params.get('rs')) : null);
// ---- design a detector (views/design.js): `dl` layers, `dp` particle, `dg` goal.
const onDesign = (entity) => entity?.type === 'view' && /^design\/?$/.test(entity.slug);
const DESIGN_PARAMS = [['dl', 'layers'], ['dp', 'particle'], ['dg', 'goal']];
const parseDesign = (params) => (DESIGN_PARAMS.some(([k]) => params.has(k))
  ? Object.fromEntries(DESIGN_PARAMS.map(([k, name]) => [name, params.get(k)])) : null);

// ---- do these measurements agree (views/agree.js): `ag1` the ticked results, `ag2` the shared
// error, `ag3=0` no scale factor, `ag4` what to compare with.
const onAgree = (entity) => entity?.type === 'view' && /^agree(\/|$)/.test(String(entity.slug));
const AGREE_PARAMS = ['ag1', 'ag2', 'ag3', 'ag4'];
const parseAgree = (params) => (AGREE_PARAMS.some((k) => params.has(k))
  ? Object.fromEntries(AGREE_PARAMS.filter((k) => params.has(k)).map((k) => [k, params.get(k)])) : null);

// ---- the seminar kit (views/kit.js): `kt1` the items, `kt2` the talk's title. Raw text here:
// research/kit-store.js reads it.
const onKit = (entity) => entity?.type === 'view' && /^kit(\/|$)/.test(String(entity.slug));
const parseKit = (params) => (params.has('kt1') || params.has('kt2')
  ? { items: (params.get('kt1') || '').slice(0, 9000) || null, title: (params.get('kt2') || '').slice(0, 120) } : null);

// ---- combine the W mass (views/combine.js): `cw1` the experiments, `cw2` the PDF set, `cw3` an
// assumed correlation, `cw4=1` the error scaled.
const onCombine = (entity) => entity?.type === 'view' && /^combine(\/|$)/.test(String(entity.slug));
const COMBINE_PARAMS = ['cw1', 'cw2', 'cw3', 'cw4'];
const parseCombine = (params) => (COMBINE_PARAMS.some((k) => params.has(k))
  ? Object.fromEntries(COMBINE_PARAMS.filter((k) => params.has(k)).map((k) => [k, params.get(k)])) : null);

// ---- what the detector sees (views/sees.js): `cs`, the made-up event "kind.way.number" ----
const onSees = (entity) => entity?.type === 'view' && /^sees(\/|$)/.test(String(entity.slug));
const seesCase = (value) => (/^[a-z]{1,10}\.[a-z]{1,10}\.\d{1,4}$/.test(String(value ?? '')) ? String(value) : null);

// ---- bend a track (views/bend.js): `bt1` pT in GeV/c, `bt2` charge, `bt3` the layout of the
// visitor's tracker, `bt4` its field in T, `bt5` its outer radius in m. Only what was changed.
const onBend = (entity) => entity?.type === 'view' && /^bend\/?$/.test(entity.slug);
const BEND_PARAMS = [['bt1', 'pt'], ['bt2', 'q'], ['bt3', 'det'], ['bt4', 'b'], ['bt5', 'r']];
function parseBend(params) {
  const out = {};
  for (const [param, key] of BEND_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (key === 'det') { if (/^[a-z]{1,12}$/.test(text)) out.det = text; }
    else if (/^-?\d{1,4}(\.\d{1,3})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeBend(params, view) {
  for (const [param, key] of BEND_PARAMS) if (view?.[key] != null) params.set(param, String(view[key]));
}

// ---- one second at the LHC (views/one-second.js): `os1` experiment, `os2` the window (a stop, or
// log10 of its seconds), `os3` bunches per beam, `os4` luminosity in 10^34, `os5` collision energy in TeV.
const onOneSecond = (entity) => entity?.type === 'view' && /^one-second\/?$/.test(entity.slug);
const ONE_SECOND_PARAMS = [['os1', 'exp', /^(atlas|cms)$/], ['os2', 'window', /^(lap|crossing|kept|-?\d(\.\d{1,3})?)$/],
  ['os3', 'bunches', /^\d{1,4}$/], ['os4', 'lumi', /^\d(\.\d)?$/], ['os5', 'energy', /^(7|8|13|13\.6)$/]];
function parseOneSecond(params) {
  const found = ONE_SECOND_PARAMS.filter(([k, , ok]) => ok.test(params.get(k) || '')).map(([k, name]) => [name, params.get(k)]);
  return found.length ? Object.fromEntries(found) : null;
}

// ---- what the plus-or-minus is made of (views/error-budget.js): `eb1` the result, `eb2`
// the data factor, `eb3` the systematic part in per cent, `eb4=total` bars together.
const onBudget = (entity) => entity?.type === 'view' && /^error-budget(\/|$)/.test(String(entity.slug));
const BUDGET_PARAMS = [['eb1', 'result', /^[a-z0-9-]{1,80}\.[a-z0-9-]{1,30}$/], ['eb2', 'data', /^\d{1,3}(\.\d{1,3})?$/],
  ['eb3', 'syst', /^\d{1,3}$/], ['eb4', 'view', /^total$/]];
const parseBudget = (params) => {
  const found = BUDGET_PARAMS.filter(([k, , good]) => good.test(params.get(k) || ''));
  return found.length ? Object.fromEntries(found.map(([k, name]) => [name, params.get(k)])) : null;
};

// ---- near and far (views/near-far.js): `nf1` sin^2 2theta13, `nf2` dm2 in 10^-3 eV^2, `nf3` days,
// `nf4` flux uncertainty in %, `nf5` detector uncertainty in %, `nf6=0` near detectors off.
const onNearFar = (entity) => entity?.type === 'view' && /^near-far\/?$/.test(entity.slug);
const NEAR_FAR_PARAMS = [['nf1', 's2'], ['nf2', 'dm2'], ['nf3', 'days'], ['nf4', 'flux'], ['nf5', 'det'], ['nf6', 'near']];
function parseNearFar(params) {
  const out = {};
  for (const [param, key] of NEAR_FAR_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (key === 'near') { if (text === '0') out.near = false; }
    else if (/^\d{1,6}(\.\d{1,4})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeNearFar(params, view) {
  for (const [param, key] of NEAR_FAR_PARAMS) {
    if (view?.[key] != null) params.set(param, key === 'near' ? (view.near ? '1' : '0') : String(view[key]));
  }
}

// ---- count the neutrino families (views/z-peak.js): `zp1` the published case, `zp2` the peak
// cross-section in nb, `zp3` the hadronic over leptonic ratio, `zp4` the species of the drawn
// curve. Only what was changed; the view keeps each in its range.
const onZPeak = (entity) => entity?.type === 'view' && /^z-peak\/?$/.test(entity.slug);
const ZPEAK_PARAMS = [['zp1', 'case'], ['zp2', 'sigma'], ['zp3', 'ratio'], ['zp4', 'nu']];
function parseZPeak(params) {
  const out = {};
  for (const [param, key] of ZPEAK_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (key === 'case') { if (/^[a-z0-9]{1,16}$/.test(text)) out.case = text; }
    else if (/^\d{1,3}(\.\d{1,4})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeZPeak(params, view) {
  for (const [param, key] of ZPEAK_PARAMS) if (view?.[key] != null) params.set(param, String(view[key]));
}

// ---- the muon g-2 storage ring (views/muon-wiggle.js): `mw1` field in T, `mw2` momentum in
// GeV/c, `mw3` positrons, `mw4` the anomaly in 1e-3, `mw5` the focusing. Only what was changed.
const onWiggle = (entity) => entity?.type === 'view' && /^muon-wiggle\/?$/.test(entity.slug);
const WIGGLE_PARAMS = [['mw1', 'field'], ['mw2', 'momentum'], ['mw3', 'positrons'], ['mw4', 'anomaly'], ['mw5', 'ring']];
function parseWiggle(params) {
  const out = {};
  for (const [param, key] of WIGGLE_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (key === 'ring') { if (/^(electric|none)$/.test(text)) out.ring = text; }
    else if (/^\d{1,13}(\.\d{1,10})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeWiggle(params, view) {
  for (const [param, key] of WIGGLE_PARAMS) if (view?.[key] != null) params.set(param, String(view[key]));
}

// ---- from events to a branching ratio (views/count-to-rate.js): `cr1` the published case, `cr2`
// events seen, `cr3` "background,uncertainty", `cr4` single event sensitivity, `cr5` "method,cl".
// Kept as text; count-to-rate-model.js reads it and holds it in range.
const onCountRate = (entity) => entity?.type === 'view' && /^count-to-rate\/?$/.test(entity.slug);
const COUNT_PARAMS = ['cr1', 'cr2', 'cr3', 'cr4', 'cr5'];
function parseCountRate(params) {
  const out = {};
  for (const key of COUNT_PARAMS) {
    const text = params.get(key);
    if (text !== null && /^[a-z0-9.,+-]{1,30}$/i.test(text)) out[key] = text;
  }
  return Object.keys(out).length ? out : null;
}
function writeCountRate(params, view) {
  for (const key of COUNT_PARAMS) if (view?.[key] != null) params.set(key, view[key]);
}

// ---- three muon searches (views/flavour-reach.js): `fl1` kappa, `fl2` the three rates as powers
// of ten "eg,eee,conv", `fl3` the target nucleus, `fl4` what else is drawn. Only what was changed.
const onFlavour = (entity) => entity?.type === 'view' && /^flavour-reach\/?$/.test(entity.slug);
const FLAVOUR_PARAMS = [['fl1', 'kappa', /^\d{1,4}(\.\d{1,6})?$/], ['fl2', 'reach', /^\d\d(\.\d)?(,\d\d(\.\d)?){2}$/],
  ['fl3', 'nucleus', /^[a-z]{1,4}$/], ['fl4', 'show', /^(none|limits|aims)$/]];
function parseFlavour(params) {
  const out = {};
  for (const [param, key, form] of FLAVOUR_PARAMS) {
    const text = params.get(param);
    if (text !== null && form.test(text)) out[key] = key === 'kappa' ? Number(text) : text;
  }
  return Object.keys(out).length ? out : null;
}
function writeFlavour(params, view) {
  for (const [param, key] of FLAVOUR_PARAMS) if (view?.[key] != null) params.set(param, String(view[key]));
}

// ---- neutron electric dipole (views/neutron-edm.js): `ed1` field in kV/cm, `ed2` precession time in s,
// `ed3` neutrons per cycle "x" cycles, `ed4` fringe visibility. Only what was changed; the model clamps.
const onEdm = (entity) => entity?.type === 'view' && /^neutron-edm\/?$/.test(entity.slug);
const EDM_PARAMS = ['ed1', 'ed2', 'ed3', 'ed4'];
function parseEdm(params) {
  const out = {};
  for (const key of EDM_PARAMS) {
    const text = params.get(key);
    const form = key === 'ed3' ? /^\d{1,7}x\d{1,7}$/ : /^\d{1,4}(\.\d{1,3})?$/;
    if (text !== null && form.test(text)) out[key] = text;
  }
  return Object.keys(out).length ? out : null;
}

// ---- kaon or pion by timing (views/time-of-flight.js): `tf1` momentum in GeV/c, `tf2` flight path
// in m, `tf3` time resolution in ps, `tf4` the pair (`pik`, `kp`). Only what was changed.
const onTof = (entity) => entity?.type === 'view' && /^time-of-flight\/?$/.test(entity.slug);
const TOF_PARAMS = [['tf1', 'momentum'], ['tf2', 'path'], ['tf3', 'resolution'], ['tf4', 'pair']];
function parseTof(params) {
  const out = {};
  for (const [param, key] of TOF_PARAMS) {
    const text = params.get(param);
    if (text === null) continue;
    if (key === 'pair') { if (/^(pik|kp)$/.test(text)) out.pair = text; }
    else if (/^\d{1,4}(\.\d{1,3})?$/.test(text)) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeTof(params, view) {
  for (const [param, key] of TOF_PARAMS) if (view?.[key] != null) params.set(param, String(view[key]));
}

// ---- how much ground for cosmic rays (views/cosmic-ray-count.js): `cc1` area in km², `cc2` years,
// `cc3` steepest angle in degrees, `cc4` lowest energy in eV (as 1e19). Only what was changed.
const onCosmicCount = (entity) => entity?.type === 'view' && /^cosmic-ray-count\/?$/.test(entity.slug);
const COSMIC_PARAMS = [['cc1', 'area'], ['cc2', 'years'], ['cc3', 'theta'], ['cc4', 'energy']];
function parseCosmicCount(params) {
  const out = {};
  for (const [param, key] of COSMIC_PARAMS) {
    const text = params.get(param);
    if (/^\d{1,21}(\.\d{1,17})?(e\+?\d{1,2})?$/.test(text ?? '')) out[key] = Number(text);
  }
  return Object.keys(out).length ? out : null;
}
function writeCosmicCount(params, view) {
  for (const [param, key] of COSMIC_PARAMS) {
    const v = view?.[key];
    if (v != null) params.set(param, v >= 1e6 ? v.toExponential().replace('e+', 'e') : String(v));
  }
}

const subscribers = new Set();
let current = null;

// Short addresses of the views that have several pages: each opens the page it stands for
// (the same list as SHORT_VIEWS in hepgraph/atlas/pages.py; tests/test_atlas_pages.py).
export const SHORT_VIEWS = {
  agree: 'agree/w-mass', 'agree/w-mass/main': 'agree/w-mass', 'agree/higgs-mass/main': 'agree/higgs-mass',
  'agree/muon-g-2': 'agree/muon-g-2/value', 'agree/neutrino-mixing': 'agree/neutrino-mixing/dm2-32',
  combine: 'combine/w-mass', discovery: 'discovery/higgs', limits: 'limits/wimp-si', ride: 'ride/lhc',
};

// Canonical spellings for the two supported energy-frontier entries.
function canonicalEntity(entity) {
  const whole = entity?.type === 'view' && SHORT_VIEWS[String(entity.slug).replace(/\/$/, '')];
  if (whole) return { ...entity, slug: whole };
  return entity?.type === 'view' && ['energy-frontier/','energy-frontier/collision/'].includes(entity.slug)
    ? { ...entity, slug:entity.slug.slice(0,-1) } : entity;
}

function parseSearch(search) {
  const params = new URLSearchParams(search);
  const state = {
    year: null, range: null, topic: null, status: null, mode: null, arcs: false, collab: null,
    era: null, facilityKind: null, experimentKind: null, region: null,
    // ---- local map view (§4): `lv` visible levels, `bm` basemap, `sel`
    // the entity (or context feature) in the drawer. `levels: null` means
    // "all levels", which is not the same as "no levels" (`[]`).
    levels: null, basemap: true, sel: null,
    // ---- scale comparison on a local map (localmap-compare.js): `cmp` is a facility
    // slug, `cmpc` the map point the overlay is centred on. The reader's own location
    // is never in either: it is held in memory for the visit and nowhere else.
    cmp: null, cmpc: null,
    // `proton`: the 1-based step of "Follow the proton" (js/proton.js), or null (the
    // player is closed). Like `sel`, it only means something on a map route.
    proton: null,
    // ---- guided tours: the 1-based step, and presenter mode ----
    step: null, present: false,
    energy: readEnergy(params.get('e')),
    mixingDeg: params.has('th') ? normaliseMixing(params.get('th')) : null,
    keepRatio: params.get('le') === '1',
    undergroundPair: normaliseFluxPair(params.get('uf')),
    collisionEnergy: params.has('ce') ? normaliseCollisionEnergy(params.get('ce')) : null,
    wimpProbe: normaliseLimitProbe(params.get('wp')),
    results: parseResultsView(params),
    // ---- walk-in model: `ml` part, `mh` hidden parts, `mc=0` cut closed, `mi` walk (%) ----
    modelView: parseModelView(params),
    fire: parseFire(params),
    shaftDepth: shaftDepth(params.get('sd')),
    powersPt: powersPt(parseFloat(params.get('pt'))),
    rideStop: parseRideStop(params),
    designView: parseDesign(params),
    errorBudget: parseBudget(params),
    seesCase: seesCase(params.get('cs')),
    discovery: parseDiscovery(params),
    bend: parseBend(params),
    decay: parseDecay(params),
    supernova: parseSupernova(params),
    oneSecond: parseOneSecond(params),
    findView: parseFind(params),
    setLimit: parseSetLimit(params),
    agreeView: parseAgree(params),
    frontier: parseFrontier(params),
    kit: parseKit(params),
    baseline: parseBaseline(params),
    nearFar: parseNearFar(params),
    zPeak: parseZPeak(params),
    halfLifeMass: parseHalfLife(params),
    wiggle: parseWiggle(params),
    tritium: parseTritium(params),
    dbReach: parseReach(params),
    recoils: parseRecoils(params),
    countRate: parseCountRate(params),
    flavour: parseFlavour(params),
    g2: parseG2(params),
    cpCounts: parseCpCounts(params),
    sterile: parseSterile(params),
    edm: parseEdm(params),
    tof: parseTof(params),
    solar: parseSolar(params),
    combineView: parseCombine(params),
    cosmicCount: parseCosmicCount(params),
    // ---- classroom modes (js/classroom.js): `?embed=1` and `?theme=projector|standard`
    // ride along in every address the app writes, so reloading or sharing keeps them.
    embed: params.get('embed') === '1',
    theme: ['projector', 'standard'].includes(params.get('theme')) ? params.get('theme') : null,
  };
  if (params.has('y')) {
    const y = parseInt(params.get('y'), 10);
    if (!Number.isNaN(y)) state.year = y;
  }
  if (params.has('r')) {
    const m = /^(\d{3,4})-(\d{3,4})$/.exec(params.get('r'));
    if (m) state.range = [parseInt(m[1], 10), parseInt(m[2], 10)];
  }
  // Filter facets (docs/HEP_ATLAS_ARCHITECTURE.md "Filters and clustering"):
  // `t`/`s` predate the filter panel and are kept for URL compatibility;
  // both now carry comma-separated OR-lists rather than a single value.
  if (params.has('t')) state.topic = params.get('t');
  if (params.has('s')) state.status = params.get('s');
  if (params.has('er')) state.era = params.get('er');
  if (params.has('fk')) state.facilityKind = params.get('fk');
  if (params.has('ek')) state.experimentKind = params.get('ek');
  if (params.has('rg')) state.region = params.get('rg');
  if (params.has('m')) state.mode = params.get('m');
  if (params.has('c')) state.collab = params.get('c');
  state.arcs = params.get('arcs') === '1';
  // ---- local map view (§4) ----
  if (params.has('lv')) {
    const raw = params.get('lv');
    state.levels = raw === '' ? [] : raw.split(',').filter(Boolean);
  }
  if (params.get('bm') === '0') state.basemap = false;
  if (params.has('sel')) state.sel = params.get('sel');
  if (/^[a-z0-9][a-z0-9-]*$/.test(params.get('cmp') || '')) {
    state.cmp = params.get('cmp');
    const at = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(params.get('cmpc') || '');
    if (at && Math.abs(Number(at[1])) <= 90 && Math.abs(Number(at[2])) <= 180) state.cmpc = [Number(at[1]), Number(at[2])];
  }
  if (params.has('proton')) {
    const step = parseInt(params.get('proton'), 10);
    if (step >= 1) state.proton = step;
  }
  if (params.has('step')) {
    const step = parseInt(params.get('step'), 10);
    if (Number.isFinite(step) && step >= 1) state.step = step;
  }
  state.present = params.get('present') === '1';
  return state;
}

// A query written inside the hash of an old-style link (`#/tour/higgs-hunt?step=3`, the way
// a tour link was often typed or pasted) is read as if it stood before the `#`; a parameter
// in both places keeps the real query's value.
function locationParts(loc = window.location) {
  const { hash, search, pathname } = loc;
  const at = hash.startsWith('#/') ? hash.indexOf('?') : -1;
  if (at < 0) return { hash, search, pathname };
  const merged = new URLSearchParams(search);
  for (const [key, value] of new URLSearchParams(hash.slice(at + 1))) if (!merged.has(key)) merged.set(key, value);
  return { hash: hash.slice(0, at), search: `?${merged.toString()}`, pathname };
}

function readLocation(loc = window.location) {
  const { hash, search, pathname } = locationParts(loc);
  const entity = canonicalEntity(routeOf({ pathname, hash })), parsed = parseSearch(search);
  return {
    entity,
    ...parsed,
    wimpProbe: onLimits(entity) ? parsed.wimpProbe : null,
    dataMode: new URLSearchParams(search).get('data'),
  };
}

/** Start links describe an entire destination, like opening their native URL. */
export function destinationFromLink(href, { defaultYear = null } = {}) {
  const destination=readLocation(new URL(href,window.location.href));
  if(destination.year==null && !destination.range && Number.isInteger(defaultYear)) destination.year=defaultYear;
  return destination;
}

function onBeamLab(entity) {
  return entity && ((entity.type === 'view' && (entity.slug.startsWith('beam-section/')
      || entity.slug === 'tour/neutrino-beams-through-the-earth'))
    || (entity.type === 'tour' && entity.slug === 'neutrino-beams-through-the-earth'));
}

function onUnderground(entity) {
  return entity && ((entity.type==='view' && (entity.slug==='underground' || entity.slug==='tour/going-underground-dark-matter'))
    || (entity.type==='tour' && entity.slug==='going-underground-dark-matter'));
}

function onLimits(entity) { return entity?.type === 'view' && entity.slug === 'limits/wimp-si'; }

function onEnergyFrontier(entity) { return entity?.type === 'view' && ['energy-frontier','energy-frontier/collision'].includes(entity.slug); }

function buildURL(state) {
  const params = new URLSearchParams();
  if (state.dataMode) params.set('data', state.dataMode);
  if (state.embed) params.set('embed', '1');
  if (state.theme) params.set('theme', state.theme);
  if (state.year != null) params.set('y', String(state.year));
  if (state.range) params.set('r', `${state.range[0]}-${state.range[1]}`);
  if (state.topic) params.set('t', state.topic);
  if (state.status) params.set('s', state.status);
  if (state.era) params.set('er', state.era);
  if (state.facilityKind) params.set('fk', state.facilityKind);
  if (state.experimentKind) params.set('ek', state.experimentKind);
  if (state.region) params.set('rg', state.region);
  if (state.mode) params.set('m', state.mode);
  if (state.collab) params.set('c', state.collab);
  if (state.arcs) params.set('arcs', '1');
  if (onBeamLab(state.entity)) {
    if (state.energy != null) params.set('e', String(normaliseEnergy(state.energy)));
    if (state.mixingDeg != null) params.set('th', String(normaliseMixing(state.mixingDeg)));
    if (state.keepRatio) params.set('le', '1');
  }
  if(onUnderground(state.entity)) {
    const pair=normaliseFluxPair(state.undergroundPair);
    if(pair)params.set('uf',pair.join(','));
  }
  if (onEnergyFrontier(state.entity) && state.collisionEnergy != null) params.set('ce', String(normaliseCollisionEnergy(state.collisionEnergy)));
  if (onLimits(state.entity)) {
    const probe = normaliseLimitProbe(state.wimpProbe);
    if (probe) params.set('wp',probe);
  }
  // ---- local map view (§4) ----
  // These three only mean anything on a map route, so they are written only
  // there: leaving a map must not leave `lv`/`bm`/`sel` stranded in the URL
  // of a globe view that cannot honour them.
  if (state.entity && state.entity.type === 'map') {
    if (state.levels) params.set('lv', state.levels.join(','));
    if (state.basemap === false) params.set('bm', '0');
    if (state.sel) params.set('sel', state.sel);
    if (state.cmp) {
      params.set('cmp', state.cmp);
      if (state.cmpc) params.set('cmpc', `${state.cmpc[0]},${state.cmpc[1]}`);
    }
    if (state.proton) params.set('proton', String(state.proton));
  }
  // The tour's step and presenter flag only mean something on a tour route, so they
  // are written only there (the same rule as `sel` above).
  // (`#/view/tour/<slug>` is the same route by another name until app.js rewrites it.)
  const onTour = state.entity && (state.entity.type === 'tour'
    || (state.entity.type === 'view' && String(state.entity.slug).startsWith('tour/')));
  if (onTour) {
    if (state.step != null) params.set('step', String(state.step));
    if (state.present) params.set('present', '1');
  }
  if (state.mode === 'results' && state.results) {
    const defaults = defaultResultsView();
    for (const [key, param] of Object.entries(RESULTS_PARAMS)) {
      if (state.results[key] && state.results[key] !== defaults[key]) params.set(param, state.results[key]);
    }
  }
  if (onModel(state.entity) || onRoom(state.entity)) writeModelView(params, state.modelView);
  if (onFire(state.entity)) writeFire(params, state.fire);
  if (onShaft(state.entity) && shaftDepth(state.shaftDepth) != null) params.set('sd', String(state.shaftDepth));
  if (onPowers(state.entity) && powersPt(state.powersPt) != null) params.set('pt', String(powersPt(state.powersPt)));
  if (onRide(state.entity) && state.rideStop) params.set('rs', String(state.rideStop));
  if (onDesign(state.entity)) for (const [k, name] of DESIGN_PARAMS) if (state.designView?.[name] != null) params.set(k, state.designView[name]);
  if (onBudget(state.entity)) for (const [k, name] of BUDGET_PARAMS) if (state.errorBudget?.[name] != null) params.set(k, state.errorBudget[name]);
  if (onSees(state.entity) && seesCase(state.seesCase)) params.set('cs', state.seesCase);
  if (onKit(state.entity) && state.kit?.items) params.set('kt1', state.kit.items);
  if (onKit(state.entity) && state.kit?.title) params.set('kt2', state.kit.title);
  if (onDiscovery(state.entity)) writeDiscovery(params, state.discovery);
  if (onBend(state.entity)) writeBend(params, state.bend);
  if (onDecay(state.entity)) writeDecay(params, state.decay);
  if (onSupernova(state.entity)) for (const [k, name] of SUPERNOVA_PARAMS) if (state.supernova?.[name] != null) params.set(k, String(state.supernova[name]));
  if (onOneSecond(state.entity)) for (const [k, name] of ONE_SECOND_PARAMS) if (state.oneSecond?.[name] != null) params.set(k, state.oneSecond[name]);
  if (onFind(state.entity)) writeFind(params, state.findView);
  if (onSetLimit(state.entity)) for (const [k, name] of SET_LIMIT_PARAMS) if (state.setLimit?.[name] != null) params.set(k, state.setLimit[name]);
  if (onAgree(state.entity)) for (const k of AGREE_PARAMS) if (state.agreeView?.[k] != null) params.set(k, state.agreeView[k]);
  if (onFrontier(state.entity)) writeFrontier(params, state.frontier);
  if (onBaseline(state.entity)) writeBaseline(params, state.baseline);
  if (onNearFar(state.entity)) writeNearFar(params, state.nearFar);
  if (onZPeak(state.entity)) writeZPeak(params, state.zPeak);
  if (onHalfLife(state.entity)) writeHalfLife(params, state.halfLifeMass);
  if (onWiggle(state.entity)) writeWiggle(params, state.wiggle);
  if (onTritium(state.entity)) writeTritium(params, state.tritium);
  if (onReach(state.entity)) writeReach(params, state.dbReach);
  if (onRecoils(state.entity)) writeRecoils(params, state.recoils);
  if (onCountRate(state.entity)) writeCountRate(params, state.countRate);
  if (onFlavour(state.entity)) writeFlavour(params, state.flavour);
  if (onG2(state.entity)) writeG2(params, state.g2);
  if (onCpCounts(state.entity)) writeCpCounts(params, state.cpCounts);
  if (onSterile(state.entity)) writeSterile(params, state.sterile);
  if (onEdm(state.entity)) for (const k of EDM_PARAMS) if (state.edm?.[k] != null) params.set(k, state.edm[k]);
  if (onTof(state.entity)) writeTof(params, state.tof);
  if (onSolar(state.entity)) writeSolar(params, state.solar);
  if (onCombine(state.entity)) for (const k of COMBINE_PARAMS) if (state.combineView?.[k] != null) params.set(k, state.combineView[k]);
  if (onCosmicCount(state.entity)) writeCosmicCount(params, state.cosmicCount);
  const search = params.toString();
  return `${routePath(state.entity)}${search ? `?${search}` : ''}`;
}

function notify() {
  for (const fn of subscribers) fn(current);
}

/** Merge `patch` into the current state and push a new history entry. */
export function navigate(patch, { replace = false } = {}) {
  const previous = current;
  const previousMode = current ? current.mode : null;
  const previousEntity = current ? current.entity : null;
  current = { ...current, ...patch };
  current.entity = canonicalEntity(current.entity);
  if (!onBeamLab(current.entity)) { current.energy = null; current.mixingDeg = null; current.keepRatio = false; }
  current.undergroundPair=onUnderground(current.entity)?normaliseFluxPair(current.undergroundPair):null;
  current.collisionEnergy=onEnergyFrontier(current.entity) && current.collisionEnergy != null ? normaliseCollisionEnergy(current.collisionEnergy) : null;
  current.wimpProbe = onLimits(current.entity) ? normaliseLimitProbe(current.wimpProbe) : null;
  // An overlay belongs to the map it was laid on: opening any other route drops it
  // (a link that names `cmp` brings it back, because the patch then says so).
  if ('entity' in patch && !('cmp' in patch)) {
    const next = patch.entity;
    const same = previousEntity && next && previousEntity.type === next.type && previousEntity.slug === next.slug;
    if (!same) { current.cmp = null; current.cmpc = null; }
  }
  // The player's step belongs to one map: going to another route (a record from the
  // ladder, the globe, another map) leaves it behind, unless the patch says otherwise.
  // Back restores it, because it is in the address.
  if ('entity' in patch && !('proton' in patch)) {
    const before = previous && previous.entity;
    const after = patch.entity;
    if (!before || !after || before.type !== after.type || before.slug !== after.slug) current.proton = null;
  }
  // A tour's step and presenter flag belong to one tour: leaving it forgets both, and
  // opening another tour (from search, a topic, the Tours list) starts at its first step
  // unless the patch names one.
  if ('entity' in patch) {
    const into = patch.entity && patch.entity.type === 'tour';
    const same = into && previousEntity && previousEntity.type === 'tour' && previousEntity.slug === patch.entity.slug;
    if (!('step' in patch) && !same) current.step = null;
    if (!into && !('present' in patch)) current.present = false;
  }
  // The Results filters belong to one visit of the panel: opening it again from
  // the toolbar starts from the full list, as it always has. (Back/forward
  // restores them from the address instead, through readLocation().)
  if ('mode' in patch && (patch.mode || null) !== (previousMode || null) && !('results' in patch)) {
    current.results = defaultResultsView();
  }
  // A model's chosen part belongs to that model: another route starts clean.
  if ('entity' in patch && !('modelView' in patch) && previousEntity?.slug !== current.entity?.slug) current.modelView = null;
  if ('entity' in patch && !('fire' in patch) && previousEntity?.slug !== current.entity?.slug) current.fire = null;
  if ('entity' in patch && !('shaftDepth' in patch) && previousEntity?.slug !== current.entity?.slug) current.shaftDepth = null;
  if (!onPowers(current.entity)) current.powersPt = null;
  if ('entity' in patch && !('designView' in patch) && previousEntity?.slug !== current.entity?.slug) current.designView = null;
  if (!onDiscovery(current.entity)) current.discovery = null;
  if (!onBend(current.entity)) current.bend = null;
  if (!onDecay(current.entity)) current.decay = null;
  if (!onSupernova(current.entity)) current.supernova = null;
  if (!onOneSecond(current.entity)) current.oneSecond = null;
  if ('entity' in patch && !('errorBudget' in patch) && previousEntity?.slug !== current.entity?.slug) current.errorBudget = null;
  if (!onFind(current.entity)) current.findView = null;
  if (!onSetLimit(current.entity)) current.setLimit = null;
  if ('entity' in patch && !('agreeView' in patch) && previousEntity?.slug !== current.entity?.slug) current.agreeView = null;
  if (!onFrontier(current.entity)) current.frontier = null;
  if ('entity' in patch && !('discovery' in patch) && previousEntity?.slug !== current.entity?.slug) current.discovery = null;
  if (!onBaseline(current.entity)) current.baseline = null;
  if (!onNearFar(current.entity)) current.nearFar = null;
  if (!onZPeak(current.entity)) current.zPeak = null;
  if (!onHalfLife(current.entity)) current.halfLifeMass = null;
  if (!onWiggle(current.entity)) current.wiggle = null;
  if (!onTritium(current.entity)) current.tritium = null;
  if (!onReach(current.entity)) current.dbReach = null;
  if (!onRecoils(current.entity)) current.recoils = null;
  if (!onCountRate(current.entity)) current.countRate = null;
  if (!onFlavour(current.entity)) current.flavour = null;
  if (!onG2(current.entity)) current.g2 = null;
  if (!onCpCounts(current.entity)) current.cpCounts = null;
  if (!onSterile(current.entity)) current.sterile = null;
  if (!onEdm(current.entity)) current.edm = null;
  if (!onTof(current.entity)) current.tof = null;
  if (!onSolar(current.entity)) current.solar = null;
  if ('entity' in patch && !('combineView' in patch) && previousEntity?.slug !== current.entity?.slug) current.combineView = null;
  if (!onCosmicCount(current.entity)) current.cosmicCount = null;
  if ('entity' in patch && !('rideStop' in patch) && previousEntity?.slug !== current.entity?.slug) current.rideStop = null;
  if ('entity' in patch && !('seesCase' in patch) && previousEntity?.slug !== current.entity?.slug) current.seesCase = null;
  if ('entity' in patch && !('kit' in patch) && previousEntity?.slug !== current.entity?.slug) current.kit = null;
  const url = buildURL(current);
  if (replace) {
    window.history.replaceState(current, '', url);
  } else {
    window.history.pushState(current, '', url);
  }
  notify();
}

/** Merge `patch` into the current state and rewrite the address in place, without
 * telling any subscriber: for a view preference (the theme) that changes nothing the
 * panels or the globe draw, so it must not re-render them. */
export function patchQuietly(patch) {
  current = { ...current, ...patch };
  window.history.replaceState(current, '', buildURL(current));
}

export function get() {
  return current;
}

export function subscribe(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

/** Wire popstate and read the initial URL. Call once at startup. */
export function init() {
  function restoreLocation() {
    current = readLocation();
    // An old-style link (`#/experiment/dune`), or a trailing slash on a view that has two
    // spellings, is rewritten in place to the page's own address.
    if (routeOfHash(locationParts().hash) || /^\/atlas\/view\/energy-frontier(\/collision)?\/$/.test(window.location.pathname)) {
      window.history.replaceState(current, '', buildURL(current));
    }
  }
  restoreLocation();
  window.addEventListener('popstate', () => {
    restoreLocation();
    notify();
  });
  return current;
}

/** Every link inside the Atlas is a real address. Most have a handler of their own; this one
 * opens the rest (a link in a sentence, a chart's mark) without reloading the page. */
export function openLinksInPage(root = document) {
  root.addEventListener('click', (event) => {
    if (event.defaultPrevented || !isPlainClick(event)) return;
    const link = event.target.closest && event.target.closest('a[href]');
    if (!link || (link.getAttribute('target') || '_self') !== '_self' || link.hasAttribute('download')) return;
    const url = new URL(link.getAttribute('href'), window.location.href);
    if (url.origin !== window.location.origin || !routeOf(url)) return;
    event.preventDefault();
    navigate(patchFromLink(url.href));
  });
}

/**
 * The state patch a deep link names, e.g. "/atlas/experiment/dune" or "?fk=underground_laboratory":
 * only what the link says, so navigate(patch) opens that route or filter on top of the
 * current view. A link the Start-here card shows is a real href (middle-click, copy
 * link and a crawler all work); its click handler turns it into this patch.
 */
export function patchFromLink(href) {
  const url = new URL(href, window.location.href);
  const parsed = parseSearch(url.search);
  const params = new URLSearchParams(url.search);
  const patch = {};
  const entity = canonicalEntity(routeOf(url));
  if (entity) patch.entity = entity;
  const named = [['y', 'year'], ['t', 'topic'], ['s', 'status'], ['er', 'era'], ['fk', 'facilityKind'],
    ['ek', 'experimentKind'], ['rg', 'region'], ['m', 'mode'], ['step', 'step'], ['present', 'present'], ['e', 'energy'], ['th', 'mixingDeg'], ['le', 'keepRatio'], ['uf', 'undergroundPair'], ['ce', 'collisionEnergy'], ['wp', 'wimpProbe'], ['fp', 'fire'], ['fs', 'fire'], ['fa', 'fire'], ['fx', 'fire'], ['pt', 'powersPt'], ['rs', 'rideStop'], ['cs', 'seesCase'], ['dl', 'designView'], ['dp', 'designView'], ['dg', 'designView'],
    ['ds', 'discovery'], ['df', 'discovery'], ['dh', 'discovery'], ['dc', 'discovery'],
    ['bt1', 'bend'], ['bt2', 'bend'], ['bt3', 'bend'], ['bt4', 'bend'], ['bt5', 'bend'],
    ['dk1', 'decay'], ['dk2', 'decay'], ['dk3', 'decay'], ['dk4', 'decay'],
    ['sn1', 'supernova'], ['sn2', 'supernova'], ['sn3', 'supernova'], ['sn4', 'supernova'],
    ['os1', 'oneSecond'], ['os2', 'oneSecond'], ['os3', 'oneSecond'], ['os4', 'oneSecond'], ['os5', 'oneSecond'],
    ['eb1', 'errorBudget'], ['eb2', 'errorBudget'], ['eb3', 'errorBudget'], ['eb4', 'errorBudget'],
    ['od1', 'findView'], ['od2', 'findView'], ['od3', 'findView'], ['od4', 'findView'], ['od5', 'findView'], ['od6', 'findView'],
    ...SET_LIMIT_PARAMS.map(([param]) => [param, 'setLimit']),
    ['ag1', 'agreeView'], ['ag2', 'agreeView'], ['ag3', 'agreeView'], ['ag4', 'agreeView'],
    ['nx1', 'frontier'], ['nx2', 'frontier'], ['nx3', 'frontier'], ['kt1', 'kit'], ['kt2', 'kit'],
    ['le1', 'baseline'], ['le2', 'baseline'], ['le3', 'baseline'], ['le4', 'baseline'], ['le5', 'baseline'],
    ['nf1', 'nearFar'], ['nf2', 'nearFar'], ['nf3', 'nearFar'], ['nf4', 'nearFar'], ['nf5', 'nearFar'], ['nf6', 'nearFar'],
    ['zp1', 'zPeak'], ['zp2', 'zPeak'], ['zp3', 'zPeak'], ['zp4', 'zPeak'],
    ['hm1', 'halfLifeMass'], ['hm2', 'halfLifeMass'], ['hm3', 'halfLifeMass'], ['hm4', 'halfLifeMass'],
    ['mw1', 'wiggle'], ['mw2', 'wiggle'], ['mw3', 'wiggle'], ['mw4', 'wiggle'], ['mw5', 'wiggle'],
    ['te1', 'tritium'], ['te2', 'tritium'], ['te3', 'tritium'], ['te4', 'tritium'], ['te5', 'tritium'], ['te6', 'tritium'], ['te7', 'tritium'],
    ...REACH_PARAMS.map(([param]) => [param, 'dbReach']),
    ['wr1', 'recoils'], ['wr2', 'recoils'], ['wr3', 'recoils'], ['wr4', 'recoils'], ['wr5', 'recoils'], ['wr6', 'recoils'],
    ['cr1', 'countRate'], ['cr2', 'countRate'], ['cr3', 'countRate'], ['cr4', 'countRate'], ['cr5', 'countRate'],
    ['fl1', 'flavour'], ['fl2', 'flavour'], ['fl3', 'flavour'], ['fl4', 'flavour'],
    ['gt1', 'g2'], ['gt2', 'g2'], ['gt3', 'g2'],
    ['cp1', 'cpCounts'], ['cp2', 'cpCounts'], ['cp3', 'cpCounts'], ['cp4', 'cpCounts'], ['cp5', 'cpCounts'],
    ['st1', 'sterile'], ['st2', 'sterile'], ['st3', 'sterile'], ['st4', 'sterile'],
    ['ed1', 'edm'], ['ed2', 'edm'], ['ed3', 'edm'], ['ed4', 'edm'],
    ['tf1', 'tof'], ['tf2', 'tof'], ['tf3', 'tof'], ['tf4', 'tof'],
    ['so1', 'solar'], ['so2', 'solar'], ['so3', 'solar'],
    ['cw1', 'combineView'], ['cw2', 'combineView'], ['cw3', 'combineView'], ['cw4', 'combineView'],
    ['cc1', 'cosmicCount'], ['cc2', 'cosmicCount'], ['cc3', 'cosmicCount'], ['cc4', 'cosmicCount'],
  ];
  for (const [param, key] of named) if (params.has(param)) patch[key] = parsed[key];
  return patch;
}

export function idToRoute(id) {
  const [type, slug] = id.split(/:(.+)/);
  if (!ROUTE_TYPES.has(type) || slug === undefined) return null;
  return { type, slug };
}

export function routeToId(route) {
  return `${route.type}:${route.slug}`;
}
