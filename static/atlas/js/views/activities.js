// activities.js — /atlas/view/activities: the list of things to do, one card for each row of
// activity-rows.js. Words only.

import { h } from '../model3d/layer-list.js';
import { ACTIVITY_ROWS } from './activity-rows.js';
import { ensureStyles } from './model.js';

export async function mount(ctx) {
  const { host } = ctx;
  await ensureStyles();
  host.method.parentElement.hidden = true; // nothing on this page is computed
  host.body.append(h('ul', { class: 'm3-cards act-cards' }, ACTIVITY_ROWS.map((row) => h('li', {}, [
    h('a', { class: 'm3-card', href: row.href, 'data-activity': row.slug }, [
      h('span', { class: 'm3-card-name' }, row.title),
      h('span', { class: 'm3-card-size' }, row.lead),
    ]),
  ]))));
  return null;
}
