/* The walk-in view says where the reader is twice: in the line under the stage ("You are
   facing the solenoid.") and in the slider's value (the text beside it, and aria-valuetext for
   a screen reader). walkWordsDisagree() is the one judge of whether the two agree, for the
   browser suites and for the Node test of describe.js (tests/test_atlas_model_stage.py).
   It knows the agreed words, not the code that writes them. */

const LABELS = { centre: 'Distance from the centre', beam: 'Place along the beam' };
// the button that starts the walk, as it reads before the walk begins
const BUTTONS = { centre: 'Walk in from the centre', beam: 'Walk along the beam' };

/** What is wrong between the line, the slider's text, its aria-valuetext and its label; or null. */
function walkWordsDisagree({ line, text, aria, label }) {
  if (aria !== text) return `the slider reads "${text}" and is announced as "${aria}"`;
  const place = /^You are (?:(outside the detector)|(between parts)|(inside|facing|among) (.+))\.$/.exec(line ?? '');
  if (!place) return `"${line}" does not say where the reader is`;
  const [, outside, between, how, part] = place;
  if (label === LABELS.beam) {
    // Down a beam the eye is beside the line and looks on: the distance is that of the point
    // looked at and stands alone, for the part faced may be metres nearer.
    if (!/^Looking at a point [\d.,]+ m from \S.*[^.]$/.test(text ?? '')) return `down a beam the slider reads "${text}"`;
    return how === 'facing' || between ? null : `down a beam the line reads "${line}"`;
  }
  if (label !== LABELS.centre) return `the slider is labelled "${label}"`;
  const said = /^[\d.,]+ m, (.+)$/.exec(text ?? '');
  if (!said) return `the slider reads "${text}"`;
  const want = outside ?? between ?? `${how === 'inside' ? 'in' : how} ${part}`;
  return said[1] === want ? null : `the slider says "${said[1]}" under the line "${line}"`;
}

/** What is wrong between the button that starts the walk and the slider's label; or null. A
 * walk along a beam does not start "from the centre" (backlog 1.8). */
function walkButtonDisagrees({ button, label }) {
  const kind = Object.keys(LABELS).find((key) => LABELS[key] === label);
  if (!kind) return `the slider is labelled "${label}"`;
  return button === BUTTONS[kind] ? null : `the button reads "${button}" above a slider labelled "${label}"`;
}

module.exports = { BUTTONS, LABELS, walkButtonDisagrees, walkWordsDisagree };
