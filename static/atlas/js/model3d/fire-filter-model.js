// fire-filter-model.js — which electrons get through KATRIN's spectrometer. Pure. The numbers
// are data (models/fire-katrin.json); the rule is the paper's, section 5.1, non-relativistic:
// the sideways energy E sin²θ shrinks with the field, and only forward energy gets over the
// voltage; the pinch magnet mirrors back angles with sin²θ > B_source / B_max.

const RAD = Math.PI / 180;

const value = (record, key) => record.numbers[key].value;

/** sin² of the largest starting angle the strongest magnet lets past. */
const mirrorLimit = (record) => value(record, 'source_field') / value(record, 'max_field');

export const largestAngle = (record) => Math.asin(Math.sqrt(mirrorLimit(record))) / RAD;

/** Energy (eV) still in the circling motion where the voltage is, for a starting angle. It is the
 * resolution at the largest angle the magnets pass, and nothing straight along the field. */
export function sidewaysEnergy(record, angle) {
  return (value(record, 'resolution') * Math.sin(angle * RAD) ** 2) / mirrorLimit(record);
}

/** 'detected', 'turned-back' (by the voltage) or 'mirrored' (by the pinch magnet). The voltage
 * comes first on the way. `surplus` is the electron's energy above the filter, in eV. */
export function outcomeOf(record, angle, surplus) {
  if (surplus <= sidewaysEnergy(record, angle)) return 'turned-back';
  return Math.sin(angle * RAD) ** 2 > mirrorLimit(record) ? 'mirrored' : 'detected';
}

/** The share of electrons that start towards the spectrometer, all directions alike, and reach
 * the detector: 1 - cos of the widest starting angle that does. */
export function shareThrough(record, surplus) {
  if (surplus <= 0) return 0;
  const sin2 = mirrorLimit(record) * Math.min(1, surplus / value(record, 'resolution'));
  return 1 - Math.sqrt(1 - sin2);
}

const nearest = (values, wanted) => (Number.isFinite(wanted)
  ? values.reduce((best, v) => (Math.abs(v - wanted) < Math.abs(best - wanted) ? v : best))
  : null);

export const signed = (eV) => `${eV > 0 ? '+' : eV < 0 ? '−' : ''}${Math.abs(eV)} eV`;

/** One fired electron; an angle or energy that is not offered becomes the nearest one that is. */
export function respond(record, spec) {
  const angle = nearest(record.angles.values, spec.angle) ?? record.angles.start;
  const surplus = nearest(record.surplus.values, spec.surplus) ?? record.surplus.start;
  const outcome = outcomeOf(record, angle, surplus);
  const sideways = sidewaysEnergy(record, angle);
  const rule = surplus <= 0
    ? 'Below the filter energy nothing gets over, at any angle.'
    : `In the middle ${sideways.toFixed(2)} eV is still sideways motion at this angle, and it has ${signed(surplus)} to spare: ${
      surplus > sideways ? 'enough to get over' : 'not enough'}.${
      outcome === 'mirrored' ? ` The pinch magnet passes only angles up to ${largestAngle(record).toFixed(0)}°.` : ''}`;
  const n = Math.round(100 * shareThrough(record, surplus));
  const share = `Of the electrons that start towards the spectrometer with this energy, in all directions alike, ${
    n ? `about ${n} in 100 reach` : 'none reaches'} the detector.`;
  return { angle, surplus, outcome, rule, share, ...record.outcomes[outcome] };
}
