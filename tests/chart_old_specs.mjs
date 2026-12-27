// Two charts written with only the fields chart.js had before the plot pages: one like "Going
// underground" (log y, error bars, hollow markers), one like "The energy frontier" (lines, a dashed
// ring, a legend with a line, crowded labels). Drawn at a laptop and a phone width.
import { installDom, serialize } from './chart_dom_stub.mjs';

export function drawOldSpecs(chart) {
  const dom = installDom();
  const specs = {
    underground: {
      id: 'u', title: 'Flux against depth', description: 'Three sites.',
      x: { kind: 'linear', domain: [1000, 7000], label: 'Depth (m.w.e.)' },
      y: { kind: 'log', domain: [1e-10, 1e-6], label: 'Muon flux' },
      points: [
        { id: 'a', x: 1500, y: 3e-7, yErr: [2e-7, 4e-7], label: 'Hall A', shape: 'circle', tone: 'measured', href: '#a', tip: ['Hall A', 'Depth 1500'] },
        { id: 'b', x: 4500, y: 3e-9, label: 'Hall B', shape: 'circle', tone: 'measured', hollow: true, aria: 'Hall B, approximate' },
        { id: 'c', x: 6000, y: 4e-10, label: 'Hall C' },
      ],
      legend: [{ title: 'Markers', items: [{ shape: 'circle', tone: 'measured', text: 'Measured' }, { shape: 'circle', tone: 'measured', hollow: true, text: 'Approximate' }] }],
    },
    frontier: {
      id: 'f', title: 'Energy against year', description: () => 'Two machines.',
      x: { kind: 'linear', domain: [1960, 2030], label: 'Year', tickLabel: (v) => String(v) },
      y: { kind: 'log', domain: [0.1, 1e5], label: 'Energy' },
      points: [
        { id: 'l#0', group: 'l', x: 2010, y: 7000, label: 'LHC', shape: 'circle', tone: 'hadron', priority: 3, labelSide: 'left' },
        { id: 'l#1', group: 'l', x: 2022, y: 13600, shape: 'circle', tone: 'hadron' },
        { id: 's', x: 1978, y: 0.5, label: 'Linac', shape: 'triangle', tone: 'ion', hollow: true, ring: true },
        { id: 'd', x: 1979, y: 0.52, label: 'Other', shape: 'diamond', tone: 'other' },
        { id: 'q', x: 1995, y: 91, label: 'Square', shape: 'square', tone: 'lepton' },
      ],
      lines: [{ tone: 'hadron', ids: ['l#0', 'l#1'] }],
      legend: [{ items: [{ shape: 'circle', tone: 'plain', hollow: true, ring: true, text: 'As recorded today' }, { tone: 'plain', line: true, text: 'One machine' }] }],
      omitCrowdedLabels: true, compactLeaderMinPriority: 3,
    },
  };
  let out = '';
  for (const [name, spec] of Object.entries(specs)) {
    for (const width of [1200, 360]) {
      const box = dom.container(width);
      const made = chart.createChart(box, spec);
      made.setFaded(['l#1', 'c'], 'Later than the chosen year');
      made.setXMarker(2000, '2000');
      made.setHighlights([{ id: 'a', label: 'A' }]);
      const legend = made.exportFigures().figures[1];
      out += `=== ${name} ${width}\n${serialize(box)}${legend ? serialize(legend) : ''}`;
      made.destroy();
    }
  }
  return out;
}
