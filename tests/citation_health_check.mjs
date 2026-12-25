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
const cases = JSON.parse(process.argv[2]);
const flat = (n) => [n, ...(n.kids || []).flatMap(flat)];
const out = cases.map((src) => {
  const row = flat(renderEvidenceItem({ label: 'x', sourceIds: [src.id] }, { byId: { [src.id]: src } }));
  const archive = row.find((n) => n.attrs?.class === 'source-archive');
  return {
    ...sourceHealth(src),
    nodes: sourceHealthNodes(src).length,
    href: archive ? archive.href || archive.attrs.href : null,
    warned: row.some((n) => n.attrs?.class === 'source-down'),
  };
});
console.log(JSON.stringify(out));
