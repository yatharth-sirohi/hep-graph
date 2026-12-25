// plot-topic.js — what the figure at the top of a topic page holds (A33): the panel's name, lede,
// the chart and its legend, one line for the chosen mark with its paper's words, the link to
// the full plot, and "How to read it", closed. Loaded by topic-figure.js.
import { h } from './chart.js';
import { drawPlot, ensureStyles } from './plot-draw.js';
import { conversionText, modelNote, tipLines } from './plot-model.js';
import { PLOTS, VIEW_NAME } from './plot-rows.js';
import { frontierHref } from './plot-links.js';
import * as loader from '../loader.js';
import { isPlainClick, routeHref } from '../address.js';
import { quoteView } from '../tex.js';

export async function fillTopicFigure(element, { plot, panel: panelId }, timelineState, navigate) {
  const [bundle] = await Promise.all([loader.getPlot(plot, panelId), ensureStyles()]);
  const panel = bundle.panels.find((p) => p.id === panelId);
  if (!panel) throw new Error(`The plot has no panel called “${panelId}”.`);
  const route = { type: 'view', slug: PLOTS[plot].page || [VIEW_NAME, plot, panelId === 'main' ? null : panelId].filter(Boolean).join('/') };

  const holder = h('div', { class: 'topic-figure-chart' });
  holder.style.minHeight = '264px';   // the chart's height, held until it is drawn
  const detail = h('div', { class: 'topic-figure-detail', 'aria-live': 'polite', hidden: true });
  const full = h('a', { class: 'topic-figure-full', href: routeHref(route) }, 'Open the full plot, with sources');
  full.addEventListener('click', (event) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    navigate({ entity: route });
  });
  element.replaceChildren(
    // Which quantity this is: the lede may lean on it, and a small chart's axis names it in short.
    h('p', { class: 'topic-figure-name' }, [h('strong', {}, panel.title), panel.y.compact ? h('span', {}, panel.y.label) : null].filter(Boolean)),
    h('p', { class: 'topic-figure-lede' }, panel.lede),
    holder, detail, full,
    ...(frontierHref(plot, panel.id) ? [h('a', { class: 'topic-figure-full', href: frontierHref(plot, panel.id) }, 'Today’s best against the next goals')] : []),
    h('details', { class: 'topic-figure-read' }, [h('summary', {}, 'How to read it'), h('p', {}, panel.read)]),
  );

  let chosen = null;
  let figure = null;
  const choose = (id) => {
    const entry = figure.model.items.find((i) => i.id === id);
    if (!entry) return;
    chosen = id;
    figure.select(id);
    const { point, paper } = entry;
    const ids = paper.paper || {};
    const source = (paper.sources || []).find((s) => (point.sources || []).includes(s.id) && /^https:/.test(s.url || ''));
    const link = ids.arxiv ? [`https://arxiv.org/abs/${ids.arxiv}`, `arXiv:${ids.arxiv}`]
      : ids.doi ? [`https://doi.org/${ids.doi}`, `doi:${ids.doi}`]
        : source ? [source.url, source.title || 'Source'] : null;
    const notes = [modelNote(point), point.conversion ? `Converted by HEP Atlas: ${conversionText(point, panel)}.` : null].filter(Boolean);
    detail.dataset.id = id;
    detail.replaceChildren(...[
      h('p', { class: 'topic-figure-value' }, `${tipLines(entry)[0]}: ${entry.valueText} (${entry.kindText}${entry.superseded ? ', replaced by a later result' : ''})`),
      ...notes.map((text) => h('p', { class: 'topic-figure-note' }, text)),
      h('p', { class: 'topic-figure-quote' }, [quoteView(point.quote), h('span', { class: 'topic-figure-locator' }, ` ${point.locator}`)]),
      link ? h('p', {}, ['Paper: ', h('a', { href: link[0], target: '_blank', rel: 'noopener noreferrer' }, link[1])]) : null,
    ].filter(Boolean));
    detail.hidden = false;
    // The tip would stay over the chart: its words, and more, are now shown below it.
    holder.querySelector('.ch-tip')?.setAttribute('hidden', '');
  };

  figure = await drawPlot(holder, bundle, panelId, { time: timelineState, onOpen: choose, showLabels: false, height: () => 264 });
  element.style.minHeight = '';

  // Escape closes the chosen mark's words before it closes the record.
  let closed = false;
  element.addEventListener('keydown', (event) => {
    closed = false;
    if (event.key !== 'Escape' || !chosen) return;
    const id = chosen;
    const inside = detail.contains(document.activeElement);
    chosen = null;
    figure.select(null);
    detail.hidden = true;
    detail.replaceChildren();
    if (inside) figure.focus(id);
    closed = true;
  }, true);
  element.addEventListener('keydown', (event) => { if (event.key === 'Escape' && closed) event.stopPropagation(); });

  return figure;
}
