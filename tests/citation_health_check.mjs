// What a source row says about a page that does not answer (js/provenance.js). Prints JSON.
globalThis.document = {
  createElement: (tag) => ({
    tag, attrs: {}, kids: [], textContent: '', set className(v) { this.attrs.class = v; },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {},
    append(...c) { this.kids.push(...c); }, appendChild(c) { this.kids.push(c); return c; },
  }),
  createTextNode: (text) => ({ text }),
};
const { sourceHealth, sourceHealthNodes, renderEvidenceItem } = await import('../static/atlas/js/provenance.js');
const { attachSources } = await import('../static/atlas/js/views/compare-rows.js');
const cases = JSON.parse(process.argv[2]);
const flat = (n) => [n, ...(n.kids || []).flatMap(flat)];
const out = cases.map((src) => {
  const row = flat(renderEvidenceItem({ label: 'x', sourceIds: [src.id] }, { byId: { [src.id]: src } }));
  const archive = row.find((n) => n.attrs?.class === 'source-archive');
  // The comparison's numbered list keeps what the same nodes are built from.
  const line = { claims: [], fallback: [], sourceIds: [src.id] };
  const [listed] = attachSources({ rows: [{ cells: [{ lines: [line] }] }] }, {}, { [src.id]: src });
  return {
    ...sourceHealth(src),
    compared: sourceHealthNodes(listed).length,
    nodes: sourceHealthNodes(src).length,
    href: archive ? archive.href || archive.attrs.href : null,
    warned: row.some((n) => n.attrs?.class === 'source-down'),
  };
});
console.log(JSON.stringify(out));
