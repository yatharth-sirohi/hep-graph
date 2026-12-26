// fire-signals-model.js — what "Fire a particle" shows in a detector that is not a collider one.
// Pure (no DOM). Everything about a detector comes from its models/fire-<slug>.json: which
// particles, what each does in each part, what is recorded, and the sourced numbers. The code
// knows only the few rules below.

const GEV_PER = { MeV: 0.001, GeV: 1, TeV: 1000 };

/** The hit in a two-phase chamber is placed this far down the target (a choice of the drawing). */
export const DRIFT_DEPTH = 0.5;

/** Drawings that look the same at every energy. */
const ENERGY_UNUSED = ['unseen', 'crossing'];

const tidy = (v) => Number(v.toPrecision(2)).toLocaleString('en-US');

/** `value` of `from` (MeV, GeV or TeV) in `to`. */
export const convert = (value, from, to) => (value * GEV_PER[from]) / GEV_PER[to];

export function particleOf(record, id) {
  return record.particles.find((p) => p.id === id) ?? record.particles[0];
}

/** The offered energy nearest to `value` (by ratio). */
export function nearestEnergy(record, value) {
  const { values, start } = record.energy;
  if (!(value > 0)) return start;
  return values.reduce((best, e) => (Math.abs(Math.log(e / value)) < Math.abs(Math.log(best / value)) ? e : best));
}

/** One fired particle: {id, name, energy, drawing, sentence, records, rule, length?, light?, gap?, delay?}.
 * `rule` says in words what the energy changed, or that it changed nothing that is computed. */
export function respond(record, { id, energy }) {
  const particle = particleOf(record, id);
  const unit = record.energy.unit;
  const at = nearestEnergy(record, energy);
  const out = {
    id: particle.id, name: particle.name, energy: at, unit, drawing: particle.drawing,
    sentence: particle.sentence, records: particle.records, layers: particle.layers,
  };
  const number = particle.rule ? record.numbers[particle.rule.number] : null;
  switch (particle.rule?.type) {
    case 'range': {
      out.length = convert(at, unit, 'GeV') * 1000 / number.value / 100;
      out.rule = `Track length = energy ÷ energy lost per centimetre (${number.display}) = ${tidy(out.length)} m.`;
      break;
    }
    case 'light': {
      const [what, per] = number.unit.split('/');
      out.light = number.value * convert(at, unit, per);
      out.rule = `Light = energy × ${number.display} = about ${tidy(out.light)} ${what}.`;
      break;
    }
    case 'threshold': {
      if (at < number.value) {
        out.drawing = 'unseen';
        out.sentence = `At ${at} ${unit} this particle is too slow to give Cherenkov light, so no ring appears.`;
        out.records = 'Nothing from the particle itself.';
        out.rule = `No light below ${number.display}; ${at} ${unit} is below it.`;
      } else {
        out.rule = `Light needs more than ${number.display}; ${at} ${unit} is above it.`;
      }
      break;
    }
    case 'gap': {
      out.gap = number.value / 100;
      out.rule = `Each photon is drawn converting after ${number.display}, whatever its energy.`;
      break;
    }
    case 'shower-size': {
      // E = A × S^B turned round: the signal S, in VEM, 1000 m from the shower's middle.
      const power = record.numbers[particle.rule.exponent];
      out.signal = (at * 1e18 / number.value) ** (1 / power.value);
      out.rule = `Signal in a tank 1,000 m from the middle of the shower = (energy ÷ ${number.display}) to the power 1 ÷ ${power.display} = about ${tidy(out.signal)} VEM, for a shower arriving ${record.numbers.angle.display} from straight down. 1 VEM is the signal of one muon going straight down through a tank.`;
      break;
    }
    case 'drift': {
      out.delay = number.value * DRIFT_DEPTH;
      out.rule = `The hit is half way down, so S2 comes ${tidy(out.delay)} µs after S1 (bottom to top takes ${number.display}). Higher energy draws taller pulses.`;
      break;
    }
    default:
      out.rule = ENERGY_UNUSED.includes(particle.drawing) ? 'The chosen energy changes nothing in this picture.' : 'Energy changes only how much is drawn, not to scale; no number is computed from it.';
  }
  return out;
}
