// figure-sizes.js — which figures for scale stand beside a model of a given size
// (DECISIONS 43), and what the button that shows or hides them says. Pure: no three.js,
// so the model page and "Two detectors in one room" can use it before the stage loads.

/** The person is always there; the bus from 5 m, the ten-storey building from 15 m. */
export const BUS_FROM_M = 5;
export const BUILDING_FROM_M = 15;

/** Shown from the start beside a model whose largest dimension is `size` metres. */
export const defaultFigures = (size) => ({ bus: size >= BUS_FROM_M, building: size >= BUILDING_FROM_M });

/** A model this small is a speck in a picture that holds all of a person. */
export const TINY_MODEL_M = 0.5;

/** How high up the person the opening view reaches beside a model of `size` metres, or null
 * for all of the person. The person is still there, at full height, from the feet up. */
export const personFramedTo = (size) => (size < TINY_MODEL_M ? Math.min(4 * size, 1.8) : null);

const all = (shown) => shown.bus && shown.building;

/** What one press of the figures button shows: everything, or back to what stood at first
 * (the person alone where everything stood at first). */
export function nextFigures(shown, size) {
  if (!all(shown)) return { bus: true, building: true };
  const rest = defaultFigures(size);
  return all(rest) ? { bus: false, building: false } : rest;
}

export function figureWords(shown, size) {
  if (!all(shown)) return shown.bus ? 'Show building' : 'Show bus and building';
  const rest = defaultFigures(size);
  return rest.bus && !rest.building ? 'Hide building' : 'Hide bus and building';
}
