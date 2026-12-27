// export-poster.js — the "Poster (A3)" size of Save image (export.js, fetched only when it is
// chosen): a sheet of A3's shape, 4000 px on its long side, with the title, the view's picture
// drawn large, its sizes, its legend and its sources. It works for whatever Save image works
// for: a view's figure, the model's 3D stage (which hands over its own large pixels), the globe
// and a local map (composed large by export.js). Colours are the theme's on screen.

import { cssToken } from './globeicons.js';

export const LONG_SIDE = 4000;
export const SHORT_SIDE = Math.round(LONG_SIDE / Math.SQRT2);
const MARGIN = 100;
const SOURCE_PX = 34;
const SOURCE_MIN_PX = 22;
const SOURCES_SHARE = 0.28; // of the sheet's height, at most
const ABOUT_ROWS = 14;
const SOURCE_LINE = /^(Sources?:|Geometry:|Figure:|Basemap )/;

/** Lines of at most `width` pixels; a word longer than that (an address) is cut. */
function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (let word of String(text).split(/\s+/)) {
    while (ctx.measureText(word).width > width && word.length > 8) {
      let cut = word.length - 1;
      while (cut > 8 && ctx.measureText(word.slice(0, cut)).width > width) cut -= 1;
      if (line) lines.push(line);
      lines.push(word.slice(0, cut));
      line = '';
      word = word.slice(cut);
    }
    const trial = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(trial).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = trial;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** The outside links the view on screen cites, for a view whose picture notes name none. */
function linksOnScreen() {
  const seen = new Map();
  for (const a of document.querySelectorAll('#view-host:not(.hidden) a[href^="http"], #detail-panel:not(.hidden) a[href^="http"]')) {
    if (a.hostname === window.location.hostname || seen.has(a.href)) continue;
    if (a.textContent.trim() === 'PDF') continue; // the second link of a paper already listed
    seen.set(a.href, `Source: ${a.textContent.trim().replace(/\s+/g, ' ')}. ${a.href}`);
  }
  return [...seen.values()];
}

/** The part of the globe's picture that has something in it: on the first screen the globe
 * stands to one side of the stage, and a sheet half empty helps nobody. */
function trimmed(canvas) {
  const small = document.createElement('canvas');
  small.width = 200;
  small.height = Math.max(1, Math.round((200 * canvas.height) / canvas.width));
  const ctx = small.getContext('2d');
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = ctx.getImageData(0, 0, small.width, small.height);
  const box = [small.width, small.height, 0, 0];
  for (let y = 2; y < small.height - 2; y += 1) {
    for (let x = 2; x < small.width - 2; x += 1) {
      const i = 4 * (y * small.width + x);
      const corner = 4 * (2 * small.width + 2);
      if (Math.abs(data[i] - data[corner]) + Math.abs(data[i + 1] - data[corner + 1])
        + Math.abs(data[i + 2] - data[corner + 2]) < 18) continue;
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x + 1);
      box[3] = Math.max(box[3], y + 1);
    }
  }
  if (box[2] <= box[0] || box[3] <= box[1]) return canvas;
  const k = canvas.width / small.width;
  const [x0, y0] = [Math.max(0, (box[0] - 3) * k), Math.max(0, (box[1] - 3) * k)];
  const out = document.createElement('canvas');
  out.width = Math.round(Math.min(canvas.width, (box[2] + 3) * k) - x0);
  out.height = Math.round(Math.min(canvas.height, (box[3] + 3) * k) - y0);
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** What is printed under the picture: the view's notes, then its sources. */
export function posterWords(kind, notes, footerLines, address, links = []) {
  const all = [...new Set([...(notes || []), ...(kind === 'map' ? (footerLines || []).slice(1) : [])])];
  const about = all.filter((line) => !SOURCE_LINE.test(line));
  let sources = all.filter((line) => SOURCE_LINE.test(line) && !line.startsWith('Figure:'));
  if (!sources.length) sources = links;
  if (!sources.length) {
    sources = [kind === 'figure'
      ? `The records this figure is drawn from list their sources; open them from ${address}`
      : 'Positions and names come from the records of the HEP Atlas; each record lists its sources.'];
  }
  return { about, sources };
}

/** Fit `lines` in `columns` of the sheet, no taller than `room`; the type shrinks, and if the
 * list still does not fit, its end says how many more there are and where. */
function setSources(ctx, family, lines, columns, width, room, address) {
  const set = (px, list) => {
    ctx.font = `400 ${px}px ${family}`;
    const rows = list.flatMap((line) => wrap(ctx, line, width));
    return { px, rows, per: Math.ceil(rows.length / columns), lead: Math.round(px * 1.35) };
  };
  for (let px = SOURCE_PX; px >= SOURCE_MIN_PX; px -= 2) {
    const made = set(px, lines);
    if (made.per * made.lead <= room) return made;
  }
  for (let keep = lines.length - 1; keep > 0; keep -= 1) {
    const made = set(SOURCE_MIN_PX, [...lines.slice(0, keep),
      `…and ${lines.length - keep} more, listed at ${address}`]);
    if (made.per * made.lead <= room) return made;
  }
  return set(SOURCE_MIN_PX, lines.slice(0, 1));
}

export async function composePoster(info, {
  compose, citation, address, fontFamily: family,
}) {
  // The picture is asked for large and then fitted into the room the words leave.
  const big = await compose({
    fit: { width: LONG_SIDE - 2 * MARGIN, height: SHORT_SIDE },
    poster: { width: LONG_SIDE - 2 * MARGIN, height: SHORT_SIDE },
  });
  const picture = info.kind === 'globe' ? trimmed(big.canvas) : big.canvas;
  const landscape = picture.width >= picture.height * 1.05;
  const W = landscape ? LONG_SIDE : SHORT_SIDE;
  const H = landscape ? SHORT_SIDE : LONG_SIDE;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const ink = cssToken('--white', '#f4f7f8');
  const muted = cssToken('--muted', '#a9b3b9');
  const inner = W - 2 * MARGIN;
  const texts = [];
  const write = (words, x, y, weight, px, colour) => {
    ctx.font = `${weight} ${px}px ${family}`;
    ctx.fillStyle = colour;
    ctx.fillText(words, x, y);
    texts.push(words);
  };
  ctx.fillStyle = cssToken('--navy', '#10283f');
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // Title, what it is, the size.
  let y = MARGIN + 100;
  let px = 120;
  // The timeline's year stands at the right, as on a slide: what is drawn depends on it.
  let beside = inner; // the room left of it
  if (info.timeline) { // (null for a view that does not follow the year)
    const { label: whenLabel, value: when } = info.timeline;
    ctx.font = `700 ${px}px ${family}`;
    const whenWidth = ctx.measureText(when).width;
    ctx.font = `500 36px ${family}`;
    const labelWidth = ctx.measureText(whenLabel).width;
    write(when, W - MARGIN - whenWidth, y, 700, px, ink);
    write(whenLabel, W - MARGIN - labelWidth, y + 60, 500, 36, muted);
    beside = inner - Math.max(whenWidth, labelWidth) - 80;
  }
  ctx.font = `700 ${px}px ${family}`;
  while (px > 64 && ctx.measureText(info.title).width > beside) { px -= 4; ctx.font = `700 ${px}px ${family}`; }
  for (const line of wrap(ctx, info.title, beside)) { write(line, MARGIN, y, 700, px, ink); y += px * 1.15; }
  ctx.font = `500 52px ${family}`;
  for (const line of wrap(ctx, info.subtitle, beside)) { write(line, MARGIN, y - 20, 500, 52, muted); y += 64; }
  if (big.poster?.size && !info.subtitle.includes(big.poster.size)) { // (not said twice)
    ctx.font = `700 62px ${family}`;
    for (const line of wrap(ctx, big.poster.size, inner)) { write(line, MARGIN, y + 4, 700, 62, ink); y += 78; }
  }
  ctx.fillStyle = cssToken('--teal', '#54c6ba');
  ctx.fillRect(MARGIN, y - 20, inner, 6);
  const top = y + 24;

  // The words below the picture are set first, so that the picture takes the rest.
  const { about, sources } = posterWords(info.kind, big.notes, big.footerLines, address,
    info.kind === 'figure' ? linksOnScreen() : []);
  const columns = Math.min(landscape ? 3 : 2, sources.length);
  const gap = 60;
  const columnWidth = (inner - gap * (columns - 1)) / columns;
  ctx.font = `500 36px ${family}`;
  let aboutRows = about.flatMap((line) => wrap(ctx, line, inner));
  if (aboutRows.length > ABOUT_ROWS) { // (cut between notes, and say so)
    let keep = about.length;
    do {
      keep -= 1;
      aboutRows = [...about.slice(0, keep), `…and ${about.length - keep} more, at ${address}`].flatMap((line) => wrap(ctx, line, inner));
    } while (keep > 0 && aboutRows.length > ABOUT_ROWS);
  }
  const set = setSources(ctx, family, sources, columns, columnWidth, H * SOURCES_SHARE - aboutRows.length * 46, address);
  const legend = big.poster?.legend || [];
  const perRow = landscape ? 6 : 3;
  const legendHeight = legend.length ? Math.ceil(legend.length / perRow) * 62 + 20 : 0;
  const under = legendHeight + aboutRows.length * 46 + 80 + set.per * set.lead + 100;

  // The picture, as large as the room allows, in the middle of it.
  const room = H - top - under - MARGIN / 2;
  const scale = Math.min(inner / picture.width, room / picture.height);
  const w = Math.round(picture.width * scale);
  const h = Math.round(picture.height * scale);
  const left = Math.round((W - w) / 2);
  const down = Math.round(top + (room - h) / 2);
  ctx.drawImage(picture, left, down, w, h);

  y = top + room + 40;
  legend.forEach(({ colour, label }, i) => {
    const x = MARGIN + (i % perRow) * (inner / perRow);
    const row = y + Math.floor(i / perRow) * 62;
    ctx.fillStyle = colour;
    ctx.fillRect(x, row, 36, 36);
    write(label, x + 52, row + 31, 500, 36, ink);
  });
  y += legendHeight + 30;
  for (const line of aboutRows) { write(line, MARGIN, y, 500, 36, ink); y += 46; }
  y += 24;
  write('Sources', MARGIN, y, 700, 44, ink);
  y += 52;
  set.rows.forEach((line, i) => {
    const column = Math.floor(i / set.per);
    write(line, MARGIN + column * (columnWidth + gap), y + (i % set.per) * set.lead, 400, set.px, muted);
  });
  write(citation, MARGIN, H - MARGIN / 2, 500, 34, ink);
  if (!citation.includes(`${address} `)) { // where to open this view
    const room = inner - ctx.measureText(citation).width - gap;
    let small = 34;
    while (small > 20 && ctx.measureText(address).width > room) { small -= 2; ctx.font = `500 ${small}px ${family}`; }
    write(address, W - MARGIN - ctx.measureText(address).width, H - MARGIN / 2, 500, small, ink);
  }

  return {
    canvas,
    tiles: big.tiles ?? null,
    scaleBar: big.scaleBar ?? null,
    footerLines: [citation, ...about, ...sources],
    boxes: { picture: [left, down, w, h] },
    texts,
  };
}
