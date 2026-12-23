// Draws the new marks with chart.js on the DOM stub and prints what was drawn, for tests/test_atlas_charts.py.
import { installDom } from './chart_dom_stub.mjs';

const chart = await import(`${process.argv[2]}/chart.js`);
const dom = installDom();
const opened = [];
const WIDTH = 1000;
const spec = {
  id: 't', title: 'T', description: 'D', roving: true, onOpen: (p) => opened.push(p.id),
  x: { kind: 'linear', domain: [2010, 2020], label: 'Year' },
  y: { kind: 'linear', domain: [1, 3], label: 'Value' },
  points: [
    { id: 'up', series: 'a', x: 2011, y: 1.5, arrow: 'up', yErr: [1.4, 1.6], label: 'up', tip: ['up'] },
    { id: 'down', series: 'b', x: 2012, y: 2.5, arrow: 'down', label: 'down', tip: ['down'] },
    { id: 'long', series: 'a', x: 2014, y: 2, yErr: [1.5, 9], label: 'long', tip: ['long'] },
    { id: 'both', series: 'b', x: 2016, y: 2, yErr: [1.8, 2.2], yErrInner: [1.9, 2.1], xErr: [2015, 2017], label: 'both', tip: ['both'] },
    { id: 'iv', series: 'a', x: 2018, yErr: [1.2, 1.6], shape: 'none', label: 'iv', tip: ['iv'] },
    { id: 'tri', series: 'b', x: 2019, y: 1.2, shape: 'triangle-down', label: 'tri' },
    { id: 'pen', series: 'b', x: 2019, y: 1.4, shape: 'pentagon', label: 'pen' },
    { id: 'star', series: 'b', x: 2019, y: 1.6, shape: 'star', hollow: true, href: '#s', label: 'star' },
  ],
  bands: [
    { id: 'pred', series: 'p', y: [2.6, 2.8], label: 'Prediction', tip: ['pred'] },
    { id: 'avg', series: 'q', y: [2.2, 3.4], line: 2.3, hatched: false, x: [2015, null], label: 'Average', tip: ['avg'] },
  ],
  curves: ['above', 'below', 'right', 'inside', null].map((excluded, i) => ({
    id: `c-${excluded}`, series: 'c', excluded, label: `curve ${excluded}`, dash: i ? `${i} 2` : undefined,
    segments: [[[2011, 1.1 + i / 10], [2013, 1.2 + i / 10]], [[2015, 1.1], [2016, 1.2]]],
  })),
  bounds: [
    { id: 'diamond', series: 'd', x: 2013, y: 2.4, excluded: 'above', label: 'diamond' },
    { id: 'flat', series: 'd', x: [null, 2012], y: 1.8, excluded: 'above', label: 'flat' },
    { id: 'tall', series: 'd', x: 2017, y: [1.5, 2], excluded: 'right', label: 'tall' },
  ],
};

const box = dom.container(WIDTH);
const made = chart.createChart(box, spec);
const svg = made.svg();
const marks = () => svg.all((n) => n.attrs['data-id']);
const mark = (id) => marks().find((n) => n.attrs['data-id'] === id);
const d = (node, cls) => node.byClass(cls).map((n) => n.attrs.d);
const tabbable = () => marks().filter((n) => n.attrs.tabindex === '0').map((n) => n.attrs['data-id']);
const focused = () => document.activeElement.attrs['data-id'];
const key = (k) => { const e = document.activeElement.dispatch('keydown', { key: k }); return { id: focused(), prevented: e.defaultPrevented }; };

const atStart = tabbable(); // before anything is focused
const out = {
  atStart,
  ids: made.pointIds().sort(),
  roles: Object.fromEntries(marks().map((n) => [n.attrs['data-id'], n.attrs.role])),
  arrows: { up: d(mark('up'), 'ch-arrow'), down: d(mark('down'), 'ch-arrow') },
  bars: svg.byClass('ch-bars')[0].childNodes.map((n) => [n.attrs.class, n.attrs.d]),
  marksOf: Object.fromEntries(['iv', 'tri', 'pen', 'star'].map((id) => [id, mark(id).byClass('ch-mark').map((n) => n.attrs.d || n.tagName)])),
  bands: Object.fromEntries(['pred', 'avg'].map((id) => [id, {
    hatch: d(mark(id), 'ch-hatch').length, line: mark(id).byClass('ch-band-line').length, gone: d(mark(id), 'ch-errbar'),
    area: mark(id).byClass('ch-band-area')[0].attrs,
  }])),
  fills: Object.fromEntries(['above', 'below', 'right', 'inside', 'null'].map((k) => [k, d(mark(`c-${k}`), 'ch-curve-fill')])),
  dash: mark('c-below').byClass('ch-curve-line')[0].attrs['stroke-dasharray'],
  bounds: { flat: d(mark('flat'), 'ch-bound-line')[0], tall: d(mark('tall'), 'ch-bound-line')[0], diamond: mark('diamond').byClass('ch-mark').length },
  labels: svg.byClass('ch-label').map((n) => n.textContent),
};

// the tip of a mark whose bar is cut short, and of one whose bar is not
const tip = box.byClass('ch-tip')[0];
mark('long').focus();
out.longTip = tip.childNodes.map((n) => n.textContent);
mark('both').focus();
out.bothTip = tip.childNodes.map((n) => n.textContent);

// the keyboard
mark('up').focus();
out.home = key('Home');
const walk = [out.home.id];
while (walk.length < 40) { const next = key('ArrowRight').id; if (next === walk[walk.length - 1]) break; walk.push(next); }
out.walk = walk;
out.end = key('End').id;
out.left = key('ArrowLeft').id;
mark('long').focus();
out.tabbable = tabbable();
out.down = key('ArrowDown').id;
out.upAgain = key('ArrowUp').id;
out.topmost = key('ArrowUp').id;
opened.length = 0;
mark('up').focus();
key(' '); key('Enter');
mark('star').focus();
key(' ');
out.opened = opened.slice();

// chosen and faded
made.setSelected('avg');
made.setFaded(['pred', 'up'], 'Later');
out.selected = marks().filter((n) => n.classList.contains('is-selected')).map((n) => [n.attrs['data-id'], n.attrs['aria-current']]);
out.faded = marks().filter((n) => n.classList.contains('is-faded')).map((n) => n.attrs['data-id']).sort();

// names when `aria` and `label` are left out; an interval reaching past the axis; labels against bars and boxes
const bare = chart.createChart(dom.container(WIDTH), {
  id: 'b', title: 'T', description: 'D', x: spec.x, y: spec.y,
  points: [
    { id: 'wide', x: 2012, yErr: [2, 30], shape: 'none', tip: ['Wide', 'interval'] },
    { id: 'fit', x: 2015, y: 2, xErr: [2011, 2019], label: 'best fit' },
  ],
  bounds: [{ id: 'nameless', x: 2018, y: [1.2, 1.6], excluded: 'right' }, { id: 'box', x: [2013, 2017], y: [2.4, 2.6], excluded: 'below' }],
});
const bareMark = (id) => bare.svg().all((n) => n.attrs['data-id'] === id)[0];
out.names = ['wide', 'nameless', 'box'].map((id) => bareMark(id).attrs['aria-label']);
out.wideAt = Number(bareMark('wide').all((n) => n.attrs.transform)[0].attrs.transform.split(' ')[1].replace(')', ''));
const fitLabel = bare.svg().byClass('ch-label').find((n) => n.textContent === 'best fit').attrs;
const fitAt = bareMark('fit').all((n) => n.attrs.transform)[0].attrs.transform.match(/[\d.]+/g).map(Number);
out.fitLabelDrop = Number(fitLabel.y) - fitAt[1]; // the label's baseline, below (+) or above (-) the bar through the mark

// without labels beside the marks, and with one stop a point
const plain = chart.createChart(dom.container(WIDTH), { ...spec, roving: false, showLabels: false });
out.bareLabels = plain.svg().byClass('ch-label').map((n) => n.textContent).sort();
out.bareStops = plain.svg().all((n) => n.attrs.tabindex === '0').length;

// one Tab stop, legend items
const legend = chart.buildLegend([{ items: [{ arrow: 'up', text: 'a' }, { band: 'hatched', text: 'h' }, { band: 'plain', text: 'p' }, { shaded: true, text: 's' }, { line: true, dash: '4 2', text: 'l' }] }]);
out.legend = legend.all((n) => n.tagName === 'svg').map((n) => n.all(() => true).map((c) => `${c.tagName}.${c.attrs.class || ''}${c.attrs['stroke-dasharray'] ? '~' : ''}`));
console.log(JSON.stringify(out));
