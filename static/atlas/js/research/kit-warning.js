// kit-warning.js — the line that must stay with a picture of something made up or schematic:
// painted into the image itself and written into its caption.

export const WARNINGS = {
  fire: 'Made-up particle paths: an illustration, not a simulation or data.',
  sees: 'Made-up event: not data.',
  discovery: 'Made-up events from a simple model, not data.',
  design: 'Made-up particles in a rule-of-thumb drawing: not a simulation.',
  ride: 'Illustration: a schematic ride, much slower than the real thing.',
  shaft: 'Illustration: the muons are drawn schematically.',
  powers: 'Illustration: published sizes, simplified shapes.',
};

export function warningFor(item) {
  if (item.parts[0] !== 'view') return '';
  // The limits plot is data; the point a reader adds to it (`wp`) is not.
  if (item.parts[1] === 'limits' && new URLSearchParams(item.query).has('wp')) {
    return 'The triangle is a hypothetical model point: an exercise, not data.';
  }
  // The top and oscillation pages show published numbers only: nothing on them is made up.
  if (item.parts[1] === 'discovery' && ['top', 'oscillation'].includes(item.parts[2])) return '';
  return WARNINGS[item.parts[1]] || '';
}

/** A copy of `canvas` with a strip under it that says `words`. */
export function stampWarning(canvas, words) {
  const size = Math.max(18, Math.round(canvas.width / 64));
  const out = document.createElement('canvas');
  const measure = out.getContext('2d');
  measure.font = `700 ${size}px sans-serif`;
  const lines = [];
  let line = '';
  for (const word of words.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure.measureText(next).width > canvas.width - 2 * size) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  const strip = Math.round(lines.length * size * 1.35 + size);
  out.width = canvas.width;
  out.height = canvas.height + strip;
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  ctx.fillStyle = '#ffdd57';
  ctx.fillRect(0, canvas.height, out.width, strip);
  ctx.fillStyle = '#111111';
  ctx.font = `700 ${size}px sans-serif`;
  ctx.textBaseline = 'top';
  lines.forEach((text, i) => ctx.fillText(text, size, canvas.height + size / 2 + i * size * 1.35));
  return out;
}
