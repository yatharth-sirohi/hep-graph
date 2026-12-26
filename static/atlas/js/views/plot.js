// plot.js — the page that draws any physics plot from its bundle (A33):
// /atlas/view/plot/<plot>[/<panel>], and the list of plots at /atlas/view/plot.
//
// Every mark carries its paper's own words: on hover and focus (what it is), once chosen
// (the quote, the place in the paper, the sources) and in the table, which holds everything
// the chart does.  What each mark is and says is plot-model.js; the drawing is plot-draw.js.

import { h, dataTable, rich } from './chart.js';
import { drawPlot, ensureStyles, thumbnail } from './plot-draw.js';
import { annotatePage } from '../glossary.js';
import { bibtexText, buildModel, citationText, conversionText, csvText, fadedByTime, methodLines, modelNote, paperId, printedNumber, quantityName, recentFrom } from './plot-model.js';
import { PLOTS, VIEW_NAME, plotFor, plotHref } from './plot-rows.js';
import { combinable } from './agree-model.js';
import { frontierHref } from './plot-links.js';
import { isPlainClick, routeHref, routePath } from '../address.js';
import { renderEvidenceItem } from '../provenance.js';
import { quoteView, readableView } from '../tex.js';
import { accessDate, downloadFile, fileName } from '../research/files.js';
import { talkAction } from '../research/kit-add.js';

const MOUSE_HINT = 'Point at a mark to read it. Click it to see what the paper says.';
const TOUCH_HINT = 'Tap a mark to see what the paper says.';
const KEY_HINT = 'Arrow keys move between results; Enter shows the source.';

/** A link inside the app: a plain click stays in the page. */
function appLink(ctx, route, children, attrs = {}) {
  const link = h('a', { href: routeHref(route), ...attrs }, children);
  link.addEventListener('click', (event) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    ctx.navigate({ entity: route });
  });
  return link;
}

const plotLink = (ctx, slug, panel, text, attrs) => appLink(ctx, { type: 'view', slug: [VIEW_NAME, slug, panel].filter(Boolean).join('/') }, text, attrs);

const external = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);

/** A journal reference: what arXiv lists there may be a run of report numbers instead. */
const journalText = (journal) => (/\(\d{4}\)|,\s?(19|20)\d\d\b/.test(journal || '') ? journal : null);

function paperLinks(paper) {
  const p = paper.paper || {};
  const out = [];
  if (p.arxiv) out.push(external(`https://arxiv.org/abs/${p.arxiv}`, `arXiv:${p.arxiv}`));
  if (p.doi) out.push(external(`https://doi.org/${p.doi}`, `doi:${p.doi}`));
  return out.flatMap((link, i) => (i ? [' · ', link] : [link]));
}

const section = (title, children, className = '') => h('section', { class: `pp-block ${className}`.trim() }, [h('h3', {}, title), ...[].concat(children)]);

// ------------------------------------------------------------------------ the list

async function mountList(ctx) {
  const { host, loader } = ctx;
  host.setTitle('Physics plots');
  host.setExportReason('This page is a list of plots, not a figure.');
  let index;
  try {
    index = await loader.getPlotIndex();
  } catch (error) {
    host.fail(`The list of plots could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    return null;
  }
  const listed = new Set(index.plots.map((plot) => plot.slug));
  const rows = [...index.plots, ...Object.values(PLOTS).filter((plot) => !listed.has(plot.slug))];
  const root = h('div', { class: 'pp pp-list' }, [
    h('p', { class: 'pp-lede' }, 'Each plot is drawn from published papers. Every mark opens the words it comes from.'),
    h('ul', { class: 'pp-plots' }, rows.map((plot) => h('li', { class: 'pp-plot', 'data-plot': plot.slug }, [
      h('h3', {}, plotLink(ctx, plot.slug, null, plot.title)),
      plot.description ? h('p', { 'data-gloss': '' }, plot.description) : null,
      plot.panels.length > 1 ? h('ul', { class: 'pp-panel-links' },
        plot.panels.map((panel) => h('li', {}, plotLink(ctx, plot.slug, panel.id, panel.title)))) : null,
    ]))),
  ]);
  host.body.append(root);
  annotatePage(root);
  let destroyed = false;
  // The pictures come after the words, one plot at a time: each is drawn from its default panel.
  (async () => {
    for (const card of root.querySelectorAll('.pp-plot')) {
      try {
        const bundle = await loader.getPlot(card.dataset.plot, null);
        if (destroyed) return;
        card.prepend(thumbnail(bundle));
      } catch (error) { /* a plot with no file keeps its words alone */ }
    }
  })();
  return { destroy() { destroyed = true; } };
}

// ------------------------------------------------------------------------ one plot

function unknown(ctx, message, links) {
  ctx.host.fail(message);
  ctx.host.body.append(h('ul', { class: 'pp-choices' }, links.map((link) => h('li', {}, link))));
}

export async function mount(ctx) {
  const { host, loader } = ctx;
  const { slug, panel: asked } = plotFor(ctx.arg);
  await ensureStyles();
  if (!slug) return mountList(ctx);

  let bundle;
  try {
    bundle = await loader.getPlot(slug, asked);
  } catch (error) {
    if (error.unknown) {
      const index = await loader.getPlotIndex().catch(() => ({ plots: [] }));
      const rows = [...index.plots, ...Object.values(PLOTS).filter((p) => !index.plots.some((i) => i.slug === p.slug))];
      unknown(ctx, error.message, rows.map((plot) => plotLink(ctx, plot.slug, null, plot.title)));
    } else {
      host.fail(`The plot could not be loaded: ${error.message}.`, { retry: () => window.location.reload() });
    }
    return null;
  }
  host.setTitle(bundle.title);
  const panelId = asked || bundle.default_panel;
  const panel = bundle.panels.find((p) => p.id === panelId);
  if (!panel) {
    unknown(ctx, `This plot has no panel called “${panelId}”.`,
      bundle.panels.map((p) => plotLink(ctx, slug, p.id, p.title)));
    return null;
  }
  host.setSubtitle(panel.id === 'main' ? '' : panel.title);

  const root = h('div', { class: 'pp' });
  root.append(h('p', { class: 'pp-lede', 'data-gloss': '' }, panel.lede));
  if (frontierHref(slug, panel.id)) root.append(h('p', { class: 'pp-next' }, h('a', { href: frontierHref(slug, panel.id) }, 'Today’s best against what the next experiments aim for')));
  if (bundle.panels.length > 1) {
    root.append(h('nav', { class: 'pp-panels', 'aria-label': 'Quantities on this plot' },
      h('ul', {}, bundle.panels.map((p) => h('li', {}, plotLink(ctx, slug, p.id,
        [h('span', { class: 'pp-tab-long' }, p.title), h('span', { class: 'pp-tab-short' }, rich(p.short || p.title))],
        p.id === panel.id ? { 'aria-current': 'page' } : {}))))));
  }
  if (bundle.full_page) {
    root.append(h('p', { class: 'pp-own' }, [
      appLink(ctx, { type: 'view', slug: bundle.full_page }, 'This plot has a page of its own, with an exercise.'),
    ]));
  }
  // What each plus-or-minus is made of, on a page of its own (views/error-budget.js).
  const budget = { 'higgs-mass/main': 'higgs-mass', 'w-mass/main': 'w-mass', 'w-mass/first': 'w-mass', 'neutrino-mixing/theta13': 'theta13', 'muon-g-2/value': 'muon-g-2', 'muon-g-2/precision': 'muon-g-2' }[`${slug}/${panel.id}`];
  if (budget) {
    root.append(h('p', { class: 'pp-own' }, [
      appLink(ctx, { type: 'view', slug: `error-budget/${budget}` }, 'Error bars apart: statistical and systematic parts, and what more data would do.'),
    ]));
  }
  if (slug === 'proton-decay' && ['e-pi0', 'mu-pi0'].includes(panel.id)) {
    root.append(h('p', { class: 'pp-own' }, [
      appLink(ctx, { type: 'view', slug: 'set-limit' }, 'Set a limit like these yourself: exposure, efficiency, background and events seen.'),
    ]));
  }
  if (slug === 'muon-g-2') { // the tool on this plot's numbers (views/g-2-inputs.js)
    root.append(h('p', { class: 'pp-own' }, [
      appLink(ctx, { type: 'view', slug: 'g-2-inputs' }, 'Choose the theory input yourself and watch the difference change.'),
    ]));
  }
  host.body.append(root);

  const tail = () => {
    // Below the figure, so that one Tab still goes from the panel links into the chart.
    if (combinable(slug, panel.id)) {
      root.append(h('p', { class: 'pp-own pp-combine' }, [
        appLink(ctx, { type: 'view', slug: `agree/${slug}${panel.id === 'main' ? '' : `/${panel.id}`}` }, 'Do these measurements agree? Combine them.'),
      ]));
    }
    root.append(section('How to read it', h('p', { 'data-gloss': '' }, panel.read), 'pp-read'));
    // Where each experiment stands for these splittings (views/baseline.js). Below the chart, so that
    // one Tab from the panel links still reaches the marks.
    if (slug === 'neutrino-mixing') {
      root.append(h('p', { class: 'pp-own' }, [appLink(ctx, { type: 'view', slug: 'baseline' }, 'Why each neutrino experiment sits where it does.')]));
    }
  };
  const leftOut = () => {
    if (panel.left_out.length) {
      root.append(section('What this picture leaves out', h('ul', {}, panel.left_out.map((line) => h('li', { 'data-gloss': '' }, line))), 'pp-left'));
    }
  };

  if (!panel.points.length && !panel.not_drawn.length) {
    root.append(h('p', { class: 'pp-empty' }, 'No results are entered for this panel yet.'));
    host.setExportReason('This panel has no figure yet.');
    tail();
    leftOut();
    annotatePage(root);
    return { destroy() {} };
  }

  const holder = h('div', { class: 'pp-chart' });
  const hint = h('p', { class: 'pp-hint' }, window.matchMedia('(pointer: coarse)').matches ? TOUCH_HINT : MOUSE_HINT);
  const keys = h('p', { class: 'pp-keys' }, KEY_HINT);
  const detail = h('section', { class: 'pp-detail', 'aria-live': 'polite', 'aria-label': 'Selected result', hidden: true });
  const figureBox = h('figure', { class: 'pp-figure' }, [holder, keys, hint]);
  // What the picture would mislead about without it stands right under it.
  if (panel.warning) figureBox.append(h('p', { class: 'pp-warning' }, panel.warning));
  if (panel.points.length) root.append(figureBox, detail);

  let chosen = null;
  let figure = null;
  let destroyed = false;
  if (panel.points.length) {
    figure = await drawPlot(holder, bundle, panel.id, { time: ctx.timelineState, onOpen: (id) => choose(id) });
    if (destroyed) figure.destroy();
  }
  const model = figure ? figure.model : buildModel(bundle, panel.id);

  // On a narrow screen many results of a few years sit on one another: a year window.
  const from = figure ? recentFrom(model) : null;
  if (from !== null) {
    const recent = h('button', { type: 'button', class: 'text-btn pp-recent', 'aria-pressed': 'false' }, `Recent years only (from ${from})`);
    recent.addEventListener('click', () => {
      const on = recent.getAttribute('aria-pressed') !== 'true';
      recent.setAttribute('aria-pressed', String(on));
      figure.setSince(on ? from : null);
    });
    holder.after(recent);
  }
  if (figure && panel.closer) {
    const closer = h('button', { type: 'button', class: 'text-btn pp-closer', 'aria-pressed': 'false' }, panel.closer.label);
    closer.addEventListener('click', () => {
      const on = closer.getAttribute('aria-pressed') !== 'true';
      closer.setAttribute('aria-pressed', String(on));
      figure.setWindow(on ? panel.closer : null);
    });
    holder.before(closer);
  }

  // ---- the chosen result
  const byTime = () => model.items.slice().sort((a, b) => (a.point.year || 0) - (b.point.year || 0));

  function detailOf(entry) {
    const { point, paper } = entry;
    const experiment = paper.experiment_id;
    const pageLink = (id, text) => appLink(ctx, { type: 'experiment', slug: id.split(':')[1] }, text);
    // a name with no record of its own is told on the pages of the experiments it belongs to
    const told = (paper.experiment_pages || []).flatMap((page, i) => [i ? ', ' : '', pageLink(page.id, `${page.name} in the Atlas`)]);
    const who = experiment ? pageLink(experiment, `${paper.experiment_text} in the Atlas`)
      : told.length ? [`${paper.experiment_text}. See `, ...told] : paper.experiment_text;
    const sources = { byId: Object.fromEntries((paper.sources || []).map((s) => [s.id, s])) };
    const later = point.superseded_by ? (bundle.papers[point.superseded_by]?.label || 'a later result') : null;
    const conversion = point.conversion ? `Converted by HEP Atlas: ${conversionText(point, panel)}.` : null;
    const facts = [
      ['Paper', [readableView(paper.paper?.title || ''), journalText(paper.paper?.journal) ? `, ${journalText(paper.paper.journal)}` : '', '. ', ...paperLinks(paper)]],
      ['Experiment', who],
      ['Result', paper.result_id ? appLink(ctx, { type: 'result', slug: paper.result_id.split(':')[1] }, 'This result in the Atlas') : null],
      ['Which quantity', point.definition],
      ['Note', point.note],
      ['Conversion', conversion],
      ['Replaced by', later],
    ].filter(([, value]) => value);
    const ordered = byTime();
    const at = ordered.indexOf(entry);
    const named = quantityName(panel);
    const step = (to, text) => {
      const button = h('button', { type: 'button', class: 'text-btn pp-step', disabled: to ? null : true }, text);
      if (to) button.addEventListener('click', () => choose(to.id));
      return button;
    };
    const close = h('button', { type: 'button', class: 'text-btn pp-close' }, 'Close');
    close.addEventListener('click', () => { dismiss(); figure.focus(entry.id); });
    return [
      h('div', { class: 'pp-head' }, [
        h('h3', {}, entry.fullName),
        h('div', { class: 'pp-steps' }, [step(ordered[at - 1], 'Previous result'), step(ordered[at + 1], 'Next result'), close]),
      ]),
      h('p', { class: 'pp-value' }, rich(`${point.quantity || named ? `${point.quantity || named}: ` : ''}${entry.valueText} (${entry.kindText})`)),
      modelNote(point) ? h('p', { class: 'pp-modelled' }, modelNote(point)) : null,
      h('p', { class: 'pp-says' }, 'What the paper says:'),
      h('ul', { class: 'pp-evidence' }, renderEvidenceItem({
        quote: point.quote, locator: point.locator,
        confidence: point.confidence === 'verified' || (point.confidence === 'derived' && point.conversion) ? '' : point.confidence,
        sourceIds: point.sources,
      }, sources)),
      point.confidence === 'derived' && point.conversion
        ? h('p', { class: 'pp-worked' }, 'Worked out by HEP Atlas from the printed number (see Conversion).') : null,
      h('dl', { class: 'pp-facts' }, facts.map(([name, value]) => h('div', {}, [h('dt', {}, name), h('dd', {}, value)]))),
    ].filter(Boolean);
  }

  function choose(id) {
    const entry = model.items.find((i) => i.id === id);
    if (!entry) return;
    const focusedStep = detail.contains(document.activeElement) ? document.activeElement.textContent : null;
    chosen = id;
    figure.select(id);
    detail.dataset.id = id;
    detail.replaceChildren(...detailOf(entry));
    detail.hidden = false;
    // On a touch screen the tip would stay over the chart: the source is now shown below it.
    if (window.matchMedia('(pointer: coarse)').matches) holder.querySelector('.ch-tip')?.setAttribute('hidden', '');
    if (focusedStep) {
      const again = [...detail.querySelectorAll('button')].find((b) => b.textContent === focusedStep && !b.disabled);
      (again || detail.querySelector('button:not([disabled])'))?.focus({ preventScroll: true });
    }
    reveal(!!focusedStep);
    host.announce(`${entry.name}: ${entry.valueText}. Source shown below the plot.`);
  }

  /** Scroll just far enough to show the record's name and value, so that the chosen mark stays in
   * view where both fit; after a step through the results, bring the record's top into view. At once,
   * with no animation. */
  function reveal(stepped) {
    const scroller = detail.closest('.view-host');
    const value = detail.querySelector('.pp-value');
    if (!scroller || !value) return;
    const view = scroller.getBoundingClientRect();
    const bottom = Math.min(view.bottom, window.innerHeight);
    const top = detail.getBoundingClientRect().top;
    const need = value.getBoundingClientRect().bottom + 12 - bottom;
    let by = 0;
    if (stepped && (top < view.top || need > 0)) by = top - view.top - 8;
    else if (need > 0) by = need; // the least that shows it; on a phone the mark may have to go
    if (by) scroller.scrollBy({ top: by, behavior: 'instant' });
  }

  function dismiss() {
    chosen = null;
    figure?.select(null);
    detail.hidden = true;
    detail.replaceChildren();
    delete detail.dataset.id;
  }

  // Escape closes the chosen result before it leaves the page.
  let closed = false;
  root.addEventListener('keydown', (event) => {
    closed = false;
    if (event.key === 'Escape' && chosen) {
      const id = chosen;
      const inside = detail.contains(document.activeElement);
      dismiss();
      if (inside) figure.focus(id);
      closed = true;
    }
  }, true);
  root.addEventListener('keydown', (event) => { if (event.key === 'Escape' && closed) event.stopPropagation(); });

  // ---- taking it away
  const where = () => ({
    link: window.location.origin + routePath({ type: 'view', slug: [VIEW_NAME, slug, panel.id === 'main' ? null : panel.id].filter(Boolean).join('/') }),
    accessed: accessDate(),
  });
  if (model.items.length) {
    const copyBox = h('div', { class: 'pp-copy' });
    const action = (text, run) => {
      const button = h('button', { type: 'button', class: 'text-btn' }, text);
      button.addEventListener('click', run);
      return button;
    };
    const name = (extension) => fileName([slug, panel.id === 'main' ? '' : panel.id], extension);
    root.append(h('div', { class: 'pp-actions' }, [
      action('Download the numbers (CSV)', () => downloadFile(name('csv'), csvText(model, where()), 'text/csv')),
      action('Copy citation', async () => {
        const text = citationText(model, where());
        copyBox.replaceChildren();
        try {
          await navigator.clipboard.writeText(text);
          host.announce('Citation copied.');
          copyBox.append(h('p', { class: 'pp-note' }, 'Citation copied.'));
        } catch (error) {
          const area = h('textarea', { class: 'pp-citation', readonly: true, rows: 5, 'aria-label': 'Citation' }, text);
          copyBox.append(h('p', { class: 'pp-note' }, 'Copying was not allowed here. The citation is selected below.'), area);
          area.focus();
          area.select();
        }
      }),
      action('Download BibTeX', () => downloadFile(name('bib'), bibtexText(model), 'application/x-bibtex')),
      ...talkAction(),
    ]), copyBox);
  }
  tail();

  // ---- the table: everything the chart shows, in words
  const quoteCell = (entry) => [
    quoteView(entry.point.quote),
    h('span', { class: 'pp-locator' }, entry.point.locator),
  ];
  const resultCell = (entry) => [
    h('span', { class: 'pp-name' }, entry.fullName),
    h('span', { class: 'pp-sub' }, [entry.date, entry.series.label === entry.paper.experiment_text ? null : entry.series.label].filter(Boolean).join(' · ')),
  ];
  const curveNumbers = (entry) => h('details', { class: 'pp-curve' }, [
    h('summary', {}, `${entry.point.segments.reduce((n, s) => n + s.length, 0)} points`),
    h('ol', {}, entry.point.segments.flat().map(([x, y]) => h('li', {}, `${x}, ${y}`))),
  ]);
  if (model.items.length) {
    root.append(section('The numbers, and what each paper says', dataTable({
      className: 'pp-table',
      caption: `${model.panelName}: one row for each mark`,
      columns: [
        { label: 'Result', header: true, cell: resultCell },
        {
          label: 'Value',
          cell: (e) => [
            h('span', { class: 'pp-number' }, rich(e.valueText)),
            modelNote(e.point) ? h('span', { class: 'pp-sub' }, modelNote(e.point)) : null,
            e.point.definition ? h('span', { class: 'pp-sub' }, e.point.definition) : null,
            e.point.note ? h('span', { class: 'pp-sub' }, e.point.note) : null,
            e.point.kind === 'curve' ? curveNumbers(e) : null,
          ],
        },
        { label: 'Kind', cell: (e) => `${e.kindText}${e.superseded ? ', replaced later' : ''}` },
        { label: 'What the paper says', cell: quoteCell },
        { label: 'Paper', cell: (e) => paperLinks(e.paper) },
      ],
      rows: model.items,
      rowId: (e) => e.id,
    })));
  }
  if (model.notDrawn.length) {
    root.append(section('Not on the plot, and why', dataTable({
      className: 'pp-table pp-notdrawn',
      caption: 'Results that are not drawn, with their values as the papers print them',
      columns: [
        { label: 'Result', header: true, cell: resultCell },
        {
          label: 'As the paper prints it',
          cell: (e) => [
            e.point.as_written ? h('span', { class: 'pp-number' }, [].concat(e.point.as_written).map(printedNumber).join(' to ')) : null,
            ...quoteCell(e),
          ],
        },
        { label: 'Why it is not drawn', cell: (e) => e.point.why_not },
        { label: 'Source', cell: (e) => [...paperLinks(e.paper), paperId(e.paper.paper) ? '' : (e.paper.sources[0]?.title || '')] },
      ],
      rows: model.notDrawn,
      rowId: (e) => e.id,
    })));
  }
  leftOut();
  if (slug === 'neutrino-mass' && panel.id === 'direct') {
    root.append(h('p', {}, appLink(ctx, { type: 'view', slug: 'tritium-endpoint' }, 'Weigh the neutrino at the tritium endpoint: how KATRIN\u2019s newest limit comes out of its fit')));
  }
  annotatePage(root);

  host.method.append(h('ul', { class: 'pp-method' }, methodLines(model).map((line) => h('li', {}, line))));

  const fadeRows = (time) => {
    const faded = new Set(fadedByTime(model, time).ids);
    for (const row of root.querySelectorAll('.pp-table tr[data-id]')) row.classList.toggle('is-faded', faded.has(row.dataset.id));
  };
  fadeRows(ctx.timelineState);
  if (figure) {
    host.setExporter(() => {
      const made = figure.exportFigures();
      return made && { ...made, notes: [panel.lede, `Every value is cited at ${where().link}`] };
    });
  } else host.setExportReason('This panel has no mark to draw.');

  return {
    update(next) {
      figure?.setTime(next.timelineState);
      fadeRows(next.timelineState);
    },
    destroy() {
      destroyed = true;
      figure?.destroy();
    },
  };
}
