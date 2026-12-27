// fire-controls.js — the particle, energy, charge and detector controls of "Fire a particle",
// shared by the barrel page (fire.js) and the forward one (fire-forward.js).

import { h } from '../model3d/layer-list.js';
import { ENERGIES, PARTICLES, clampEnergy, particle, trackKindName } from '../model3d/particle-model.js';

export const SIMPLE_NAME = (t) => {
  const what = particle(t.kind);
  const charge = what.charged ? `, ${t.charge > 0 ? 'positive' : 'negative'} charge` : '';
  return `${trackKindName(t.kind, t.charge)}, ${t.energy} GeV${charge}`;
};

/** {form, clearButton, spec(), set(view), last(track)}. `eligible` is [[slug, index row]]. */
export function createControls({ ctx, slug, eligible, onFire, onClear, lastTrack }) {
  const radios = (name, rows, checked) => rows.map(([value, label]) => h('label', { class: 'fp-choice' }, [
    h('input', { type: 'radio', name, value, checked: value === checked }), h('span', {}, label),
  ]));
  const kindSet = h('fieldset', { class: 'fp-set', id: 'fp-kind' }, [
    h('legend', {}, 'Particle'), ...radios('fp-kind', PARTICLES.map((p) => [p.id, p.name]), 'muon'),
  ]);
  const chargeSet = h('fieldset', { class: 'fp-set', id: 'fp-charge' }, [
    h('legend', {}, 'Charge'), ...radios('fp-charge', [['-1', 'Negative'], ['1', 'Positive']], '-1'),
  ]);
  const energyLabel = h('label', { for: 'fp-momentum' });
  const slider = h('input', { type: 'range', id: 'fp-momentum', min: '0', max: String(ENERGIES.length - 1), step: '1' });
  let energy = 20;
  const showEnergy = () => {
    energyLabel.textContent = `Energy: ${energy} GeV`;
    slider.setAttribute('aria-valuetext', `${energy} GeV`);
  };
  const setEnergy = (value) => {
    energy = value;
    slider.value = String(ENERGIES.reduce((best, e, i) => (
      Math.abs(Math.log(e / value)) < Math.abs(Math.log(ENERGIES[best] / value)) ? i : best), 0));
    showEnergy();
  };
  slider.addEventListener('input', () => { energy = ENERGIES[Number(slider.value)]; showEnergy(); });
  const chosenKind = () => kindSet.querySelector('input:checked').value;
  const showCharge = () => { chargeSet.hidden = !particle(chosenKind()).charged; };
  kindSet.addEventListener('change', showCharge);

  const fireButton = h('button', { type: 'submit', class: 'text-btn m3-btn fp-fire', id: 'fp-fire' }, 'Fire');
  const clearButton = h('button', { type: 'button', class: 'text-btn m3-btn', id: 'fp-clear' }, 'Clear tracks');
  clearButton.addEventListener('click', onClear);
  const picker = h('select', { id: 'fp-detector' }, eligible.map(([s, row]) => h('option', { value: s, selected: s === slug }, row.name)));
  picker.addEventListener('change', () => {
    const last = lastTrack();
    ctx.navigate({
      entity: { type: 'view', slug: `fire/${picker.value}` },
      fire: last ? { kind: last.kind, energy: last.energy, charge: last.charge } : null,
    });
  });

  const form = h('form', { class: 'fp-controls' }, [
    kindSet,
    h('div', { class: 'fp-row' }, [
      h('div', { class: 'fp-energy' }, [energyLabel, slider]),
      chargeSet,
      h('div', { class: 'fp-detector' }, [h('label', { for: 'fp-detector' }, 'Detector'), picker]),
    ]),
    h('div', { class: 'fp-buttons' }, [fireButton, clearButton]),
  ]);
  const spec = () => ({ kind: chosenKind(), energy, charge: Number(chargeSet.querySelector('input:checked').value) });
  form.addEventListener('submit', (event) => { event.preventDefault(); onFire(spec()); });
  setEnergy(energy);
  showCharge();

  return {
    form,
    clearButton,
    spec,
    /** Put the controls into the state an address names. */
    set(view) {
      if (view) {
        for (const input of kindSet.querySelectorAll('input')) input.checked = input.value === view.kind;
        for (const input of chargeSet.querySelectorAll('input')) input.checked = input.value === String(view.charge);
        setEnergy(clampEnergy(view.energy));
      }
      showCharge();
    },
  };
}
