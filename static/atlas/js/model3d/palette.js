// palette.js — the colour and the words of every part role (ontology A32), and the
// colours of the 3D stage, in both themes. Pure data: no DOM, no three.js.
// tests/test_atlas_model_shapes.py measures the contrast of every role on both stage
// backgrounds from these very values. Colour is never the only cue: each role is also
// written in words in the list of parts.

/** Role key -> {label, dark, projector}, in legend order. The keys are schema.MODEL_ROLES. */
export const ROLES = Object.freeze({
  beam_pipe: { label: 'Beam pipe', dark: '#d7dee3', projector: '#5b6770' },
  tracker: { label: 'Tracker', dark: '#5cc8f2', projector: '#0b6a94' },
  particle_id: { label: 'Particle identification', dark: '#c6d84f', projector: '#5f6b00' },
  em_calorimeter: { label: 'Electromagnetic calorimeter', dark: '#58d08a', projector: '#1c7a44' },
  hadron_calorimeter: { label: 'Hadron calorimeter', dark: '#f0a33c', projector: '#a85400' },
  magnet: { label: 'Magnet', dark: '#b9a2ff', projector: '#5b3fb8' },
  muon_system: { label: 'Muon system', dark: '#ff8f86', projector: '#b3322a' },
  target_volume: { label: 'Target volume', dark: '#7fa8ff', projector: '#2f5fc0' },
  photodetectors: { label: 'Light sensors', dark: '#ffe08a', projector: '#7d6000' },
  detector_units: { label: 'Detector units', dark: '#2ee6d6', projector: '#005f56' },
  veto: { label: 'Veto', dark: '#e58fd0', projector: '#a02a80' },
  shielding: { label: 'Shielding', dark: '#b0a08a', projector: '#6b5f4e' },
  cryostat: { label: 'Cryostat or vessel', dark: '#9fb3c2', projector: '#4f6473' },
  support: { label: 'Support structure', dark: '#8494a0', projector: '#5f6d77' },
  cavern: { label: 'Cavern', dark: '#6f7f8a', projector: '#7c868d' },
});

// background/backgroundAlt are --paper and --panel-2 of the theme (atlas.css, classroom.css).
const STAGE = {
  standard: {
    background: '#0b1620', backgroundAlt: '#17303f', text: '#f4f7f8', muted: '#a9b3b9',
    edge: '#0b1620', selected: '#ffffff', floor: '#6f8491', person: '#f2b441',
  },
  projector: {
    background: '#ffffff', backgroundAlt: '#e9eef2', text: '#0a141c', muted: '#2f424f',
    edge: '#0a141c', selected: '#0a141c', floor: '#44596a', person: '#6e3a00',
  },
};

const themeKey = (theme) => (theme === 'projector' ? 'projector' : 'standard');

/** The stage's own colours in a theme ('standard' or 'projector'). */
export function stageColours(theme) {
  return { ...STAGE[themeKey(theme)] };
}

/** A role's colour in a theme. An unknown role is drawn as support structure. */
export function roleColour(role, theme) {
  const entry = Object.hasOwn(ROLES, role) ? ROLES[role] : ROLES.support;
  return themeKey(theme) === 'projector' ? entry.projector : entry.dark;
}

/** A role's words on screen; an unknown key is shown as it is. */
export function roleLabel(role) {
  return Object.hasOwn(ROLES, role) ? ROLES[role].label : String(role);
}
