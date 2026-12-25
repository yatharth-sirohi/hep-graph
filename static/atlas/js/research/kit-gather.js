// kit-gather.js — what each item of the seminar kit holds: its title and caption, its numbers
// with the words of their sources, its references, and how its picture is made. It reads the
// same records and writes the same files as the page the item came from.

import { citationFor } from './bibtex.js';
import { parseItem, hrefOfItem } from './kit-store.js';
import { getPicture } from './kit-pictures.js';
import { stampWarning, warningFor } from './kit-warning.js';
import { buildCsv } from './files.js';

const KIND_WORDS = {
  plot: 'Plot', compare: 'Comparison table', result: 'Result', document: 'Document', model: 'Detector picture',
  map: 'Map', globe: 'Globe', page: 'Page', record: 'Record',
};

/** The year the item was added at, where its address names one. */
const yearOf = (item) => {
  const year = Number(new URLSearchParams(item.query).get('y'));
  return year ? { year } : null;
};

const words = (slug) => String(slug || '').split(',')[0].replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

const pointerValue = (record, pointer) => String(pointer).split('/').slice(1)
  .reduce((node, part) => (node == null ? node : node[part.replace(/~1/g, '/').replace(/~0/g, '~')]), record);

// A quantity or a date is written as the page shows it, not as its JSON.
const shown = (value) => (value == null ? '' : (typeof value === 'object' ? value.display || JSON.stringify(value) : String(value)));

const sourceRef = (source) => source?.reference?.arxiv && `arXiv:${source.reference.arxiv}`
  || (source?.reference?.doi && `doi:${source.reference.doi}`) || '';

/** BibTeX entries for the source records that carry a DOI or an arXiv identifier. */
function sourceRefs(ids, sources) {
  return [...new Set(ids)].map((id) => {
    const source = sources[id];
    if (!source?.reference) return null;
    return entryOf({
      type: 'document', id: `source:${id.replace(/^src:/, '')}`, name: source.title, date: source.date,
      reference: { url: source.url, ...source.reference },
    });
  }).filter(Boolean);
}

function entryOf(record, options) {
  const made = citationFor(record, options);
  if (!made.ok) return null;
  const from = record.type === 'document' ? record.reference : record.publication;
  return { key: made.key, text: made.text, fields: made.fields, arxiv: from?.arxiv, doi: from?.doi };
}

const sourceRow = (row, id, sources) => ({
  ...row, sourceId: id || '', reference: row.reference || sourceRef(sources[id]), url: row.url || sources[id]?.url || '',
  sourceTitle: sources[id]?.title || '',
});

const rowsCsv = (title, link, meta, rows) => buildCsv({
  preamble: [`HEP Atlas: ${title}`, `Link: ${link}`, `Data version: ${meta.version}`, `Accessed: ${meta.accessed}`],
  header: ['quantity', 'value', 'unit', 'quote', 'locator', 'source_id', 'reference', 'source_url'],
  rows: rows.map((r) => [r.quantity, r.value, r.unit, r.quote, r.locator, r.sourceId, r.reference, r.url]),
});

// -------------------------------------------------------------------- one gatherer per kind

async function plot(item, ctx, out) {
  const [, , slug, asked] = item.parts;
  const bundle = await ctx.loader.getPlot(slug, asked || null);
  const panelId = asked || bundle.default_panel;
  const panel = bundle.panels.find((p) => p.id === panelId);
  if (!panel) throw new Error(`this plot has no panel called “${panelId}”`);
  const made = await import('../views/plot-model.js');
  const model = made.buildModel(bundle, panelId);
  const sources = (await ctx.loader.getSources()).byId;
  out.title = model.panelName;
  out.caption = `${model.panelName}. ${panel.lede}${panel.warning ? ` ${panel.warning}` : ''}`;
  out.rows = model.items.map((entry) => {
    const source = (entry.paper.sources || []).find((s) => (entry.point.sources || []).includes(s.id));
    return sourceRow({
      quantity: [entry.fullName, made.quantityName(panel)].filter(Boolean).join(': '), value: entry.valueText,
      unit: entry.point.unit, quote: entry.point.quote, locator: entry.point.locator,
      reference: made.paperId(entry.paper.paper) || '', url: source?.url,
    }, source?.id || entry.point.sources?.[0], sources);
  });
  out.refs = made.papersOf(model).map(([id, entry]) => entryOf({
    type: 'result', id: `measurement:${id}`, title: entry.paper.paper?.title, date: entry.paper.date,
    date_kind: entry.paper.date_kind, publication: entry.paper.paper,
  })).filter(Boolean);
  if (model.items.length) out.csv = made.csvText(model, { link: out.link, accessed: ctx.accessed });
  if (panel.points.length) {
    out.draw = async (holder) => {
      const drawing = await import('../views/plot-draw.js');
      await drawing.ensureStyles();
      const figure = await drawing.drawPlot(holder, bundle, panelId); // every point, none faded by a year
      return {
        exported: () => ({ ...figure.exportFigures(), notes: [panel.lede, `Every value is cited at ${out.link}`] }),
        destroy: () => figure.destroy(),
      };
    };
  }
}

async function compare(item, ctx, out) {
  const [{ resolveArg }, rowsModule] = await Promise.all([import('../views/compare-route.js'), import('../views/compare-rows.js')]);
  const { experiments } = resolveArg(ctx.atlas, item.parts[2]);
  if (experiments.length < 2) throw new Error('a comparison needs two experiments the Atlas holds');
  const [{ byId: results }, provenance, { byId: sources }] = await Promise.all(
    [ctx.loader.getResults(), ctx.loader.getProvenance(), ctx.loader.getSources()]);
  const model = rowsModule.buildComparison({ atlas: ctx.atlas, results, timelineState: yearOf(item) || { year: ctx.presentYear } }, experiments);
  rowsModule.attachSources(model, provenance, sources);
  const names = experiments.map((e) => rowsModule.shortExperimentName(e));
  out.title = `Comparison of ${names.join(' and ')}`;
  out.caption = `${out.title}: status, size, mass, depth, energy, technology and key results, each as its source words it.`;
  out.csv = rowsModule.comparisonCsv(model, { dataVersion: ctx.version, accessed: ctx.accessed, link: out.link });
  out.rows = model.rows.flatMap((row) => row.cells.flatMap((cell, i) => cell.lines.map((line) => {
    const claim = [...line.claims, ...line.fallback].map((c) => provenance[c.id]?.[c.pointer]).find(Boolean);
    return sourceRow({
      quantity: `${names[i]}: ${row.label}`, value: rowsModule.lineText(line), quote: claim?.quote, locator: claim?.locator,
    }, line.sources[0], sources);
  })));
  out.refs = sourceRefs(model.sourceList.map((s) => s.id), sources);
}

async function recordRows(ctx, record, sources) {
  const claims = (await ctx.loader.getProvenance())[record.id] || {};
  return Object.entries(claims).flatMap(([pointer, claim]) => (claim.sources?.length || claim.quote ? [sourceRow({
    // `/sources` is not a value of the record: it names where the record as a whole comes from.
    ...(pointer === '/sources' ? { quantity: 'source of this record', value: record.name }
      : { quantity: pointer.slice(1), value: shown(pointerValue(record, pointer)) }),
    quote: claim.quote, locator: claim.locator,
  }, claim.sources?.[0], sources)] : []));
}

async function published(item, ctx, out) {
  const table = item.kind === 'result' ? await ctx.loader.getResults() : await ctx.loader.getDocuments();
  const record = table.byId.get(`${item.kind}:${item.parts[1]}`);
  if (!record) throw new Error(`the Atlas has no ${item.kind} called “${item.parts[1]}”`);
  const sources = (await ctx.loader.getSources()).byId;
  out.title = record.name;
  const date = typeof record.date === 'string' ? record.date : record.date?.date;
  out.caption = [`${record.name}${date ? ` (${date})` : ''}.`,
    record.key_value_text ? `${record.key_value_text.replace(/\.$/, '')}.` : null].filter(Boolean).join(' ');
  out.rows = await recordRows(ctx, record, sources);
  // The record's headline number, when no claim of its own holds it.
  if (record.key_value_text && !out.rows.some((r) => r.quantity.startsWith('key_value'))) {
    out.rows.unshift({ quantity: 'key_value', value: record.key_value_text, url: record.official_url || record.publication?.url });
  }
  const own = entryOf(record, { collaborations: ctx.atlas.collaborations || {} });
  out.refs = own ? [own] : sourceRefs(out.rows.map((r) => r.sourceId).filter(Boolean), sources);
  out.csv = rowsCsv(out.title, out.link, ctx, out.rows);
}

async function other(item, ctx, out) {
  const record = ctx.index.get(`${item.parts[0]}:${item.parts[1]}`);
  if (!record) throw new Error(`the Atlas has no ${item.parts[0]} called “${item.parts[1]}”`);
  const sources = (await ctx.loader.getSources()).byId;
  out.title = record.name;
  out.caption = `${record.name} (${item.parts[0].replace(/_/g, ' ')}).`;
  out.rows = await recordRows(ctx, record, sources);
  out.refs = sourceRefs(out.rows.map((r) => r.sourceId).filter(Boolean), sources);
  if (out.rows.length) out.csv = rowsCsv(out.title, out.link, ctx, out.rows);
}

async function model(item, ctx, out) {
  const bundle = await ctx.loader.getModel(item.parts[2]);
  const sources = (await ctx.loader.getSources()).byId;
  const facts = [
    ...(bundle.envelope?.facts || []).map((f) => ({ name: bundle.name, ...f })),
    ...bundle.layers.flatMap((layer) => (layer.facts || []).map((f) => ({ name: layer.name, ...f }))),
    ...(bundle.field || []).map((f) => ({ name: f.id.replace(/-/g, ' '), label: 'Field', quantity: f.quantity })),
  ];
  out.title = `${bundle.name}, drawn to scale`;
  const faint = bundle.layers.some((l) => l.ghost);
  out.caption = [`${bundle.name}, drawn to scale: ${bundle.size_text}.`, bundle.configuration?.text,
    bundle.size_note, faint ? 'Faint parts have no published size and are drawn for orientation only.' : null].filter(Boolean).join(' ');
  out.rows = facts.filter((f) => f.quantity).map((f) => sourceRow({
    quantity: `${f.name}: ${f.label}`, value: f.quantity.value ?? f.quantity.display, unit: f.quantity.unit,
    quote: f.quantity.quote, locator: f.quantity.locator,
  }, f.quantity.sources?.[0], sources));
  out.refs = sourceRefs(out.rows.map((r) => r.sourceId).filter(Boolean), sources);
  if (out.rows.length) out.csv = rowsCsv(out.title, out.link, ctx, out.rows);
  // Without a kept picture: the flat side view, which needs no 3D.
  out.draw = async (holder) => {
    const flat = await import('../model3d/flat.js');
    holder.innerHTML = flat.flatSvg(bundle, {
      theme: document.documentElement.dataset.theme === 'projector' ? 'projector' : 'standard', width: 900, height: 520,
    }).svg;
    return {
      exported: () => ({
        figures: [holder.querySelector('svg')], layout: 'column', release() {},
        notes: ['Side view, drawn from published dimensions.', ...(faint ? ['Faint parts have no published size.'] : [])],
      }),
      destroy() {},
    };
  };
}

const GATHER = { plot, compare, result: published, document: published, model, record: other };

/**
 * Everything about one item. Never throws: an item that cannot be read carries `problem` and is
 * left out of the download, which says so.
 * ctx: { atlas, index, loader, presentYear, version, accessed }
 */
export async function gather(key, ctx) {
  const item = parseItem(key);
  const kept = await getPicture(key);
  const out = {
    key, kind: item.kind, kindWords: KIND_WORDS[item.kind], href: hrefOfItem(key),
    link: window.location.origin + hrefOfItem(key),
    title: kept?.title || words(item.parts[item.parts.length - 1]) || 'Page',
    caption: '', warning: kept?.warning || warningFor(item), rows: [], refs: [], csv: null, kept: kept?.png || null, draw: null,
  };
  // A page's subtitle may end in a full stop of its own.
  out.caption = `${[out.title, kept?.subtitle].filter(Boolean).join(': ').replace(/\.+$/, '')}.`;
  try {
    if (GATHER[item.kind]) await GATHER[item.kind](item, ctx, out);
  } catch (error) {
    out.problem = error.message;
  }
  return out;
}

const blobOf = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

/** Why there is no picture, for the captions file and the page. */
export function noPicture(entry) {
  if (entry.kind === 'compare') return 'a table: its numbers are in the CSV';
  if (entry.kind === 'result' || entry.kind === 'document' || entry.kind === 'record') return 'words and numbers';
  return 'open the page and press “Add to my talk” there';
}

/** The item's PNG as a Blob: the one kept when it was added, else drawn now; null when it has none. */
export async function pictureOf(entry) {
  if (entry.kept) return entry.kept;
  if (!entry.draw || entry.problem) return null;
  const holder = document.createElement('div');
  holder.className = 'kit-offscreen view-host';
  holder.setAttribute('aria-hidden', 'true');
  holder.inert = true;
  document.body.append(holder);
  let drawn = null;
  try {
    // The export's own code first: a chart drawn before it arrived may have been drawn again since.
    const lazy = await import('../export-lazy.js');
    const module = await lazy.exportModule();
    drawn = await entry.draw(holder);
    const made = await module.composeFigureOf(drawn.exported, { title: entry.title, path: entry.key.split('?')[0] });
    return await blobOf(entry.warning ? stampWarning(made.canvas, entry.warning) : made.canvas);
  } catch (error) {
    window.console.error(error);
    return null;
  } finally {
    drawn?.destroy();
    holder.remove();
  }
}
