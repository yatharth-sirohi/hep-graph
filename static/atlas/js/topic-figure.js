// The start-up half of a topic page's plot (A33). The figure: views/plot-topic.js.
import { isBundleListed } from './loader.js';
import { figureForTopic } from './views/plot-rows.js';

let live = null;   // the one figure: { id, el, made }

function drop() {
  const held = live;
  live = null;
  held?.made.then((chart) => chart?.destroy());
}

/** Puts the topic's figure under the record card. `id` null, or a topic without a plot: the
 * figure held is destroyed. The same topic drawn again (the timeline moved) keeps its own. */
export function placeTopicFigure(container, id, time, navigate) {
  const wanted = id && figureForTopic(id);
  if (live?.id !== id || !wanted) drop();
  const under = (name) => container.querySelector(`:scope > ${name}`);
  const after = wanted && (under('.record-card') || under('.plain-question'));
  if (!after) return;
  if (live) {
    after.after(live.el);
    live.made.then((chart) => chart?.setTime(time));
    return;
  }
  const el = document.createElement('section');
  el.className = 'topic-figure';
  after.after(el);
  const held = { id, el };
  live = held;
  held.made = (async () => {
    // No bundle for this plot (the fixtures, a draft): no section, no error.
    if (!(await isBundleListed(`plots/${wanted.plot}.json`))) { el.remove(); return null; }
    el.style.minHeight = '26rem';   // held while it loads
    el.textContent = 'Loading the plot…';
    const { fillTopicFigure } = await import('./views/plot-topic.js');
    return live === held ? fillTopicFigure(el, wanted, time, navigate) : null;
  })().catch((error) => {
    console.warn('topic figure', id, error);
    const retry = Object.assign(document.createElement('button'), { type: 'button', className: 'text-btn', textContent: 'Retry' });
    retry.onclick = () => { drop(); el.remove(); placeTopicFigure(container, id, time, navigate); };
    el.style.minHeight = '';
    el.replaceChildren('The plot could not be loaded. ', retry);
    return null;
  });
}

/** Links to the plots an experiment's or a result's points are on. */
export const plotLinksFor = (id) => import('./views/plot-links.js')
  .then((links) => links.plotLinksFor(id)).catch(() => []);
