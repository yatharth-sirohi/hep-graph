// Has a tab stopped growing? For "thirty models one after another in one tab"
// (browser_atlas_models.cjs): `after` is the browser's resident memory in MB after each model
// opened. The first three are compared with the last six, and not a later stretch with them:
// a browser loses the oldest of more than sixteen WebGL contexts by itself, so a page that let
// go of none would look level from the sixteenth model on.

function plateau(after, allowed = 250) {
  const first = Math.max(...after.slice(0, 3));
  const last = Math.max(...after.slice(-6));
  return { first, last, level: last <= first + allowed };
}

module.exports = { plateau };
