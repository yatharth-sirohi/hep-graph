/* visibleWords(page) -> { total, regions, words }: the words a person can see before any click.
   A visible word is a run of non-space characters holding at least one letter or digit, in a DOM
   text node or in the placeholder or value of a text input, whose element is displayed, not
   visibility:hidden, not under opacity 0.05, not inside a closed <details>, not clipped to one
   pixel (.visually-hidden), and of which at least half the word's own box is inside the viewport
   and whose centre belongs to the word's own control or element (nothing lies over it).
   `regions` sorts the words by where they are; tests print it on failure. */
module.exports.visibleWords = (page) => page.evaluate(() => {
  const vw = innerWidth; const vh = innerHeight; const words = [];
  // elementFromPoint skips pointer-events:none; a word under such a layer is still covered.
  const freeze = document.createElement('style'); freeze.textContent = '*{pointer-events:auto!important}'; document.head.append(freeze);
  const shown = (el) => {
    if (!el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })) return false;
    for (let e = el; e; e = e.parentElement) {
      const c = getComputedStyle(e);
      if (c.display === 'none' || Number(c.opacity) < 0.05) return false;
      const r = e.getBoundingClientRect();
      if (c.overflow !== 'visible' && (r.width <= 1 || r.height <= 1)) return false;
    }
    return true;
  };
  const inView = (r) => {
    const w = Math.min(r.right, vw) - Math.max(r.left, 0); const t = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    return w > 0 && t > 0 && w * t >= r.width * r.height / 2;
  };
  const onTop = (el, r) => {
    const x = (Math.max(r.left, 0) + Math.min(r.right, vw)) / 2; const y = (Math.max(r.top, 0) + Math.min(r.bottom, vh)) / 2;
    const top = document.elementFromPoint(x, y); const host = el.closest('[role=button],button,a,label') || el;
    return !!top && host.contains(top);
  };
  const REGIONS = [['#start-card', 'door'], ['.atlas-header', 'header'], ['#timeline-bar', 'timeline'], ['.atlas-footer', 'footer'],
    ['.atlas-marker.is-cluster', 'cluster counts'], ['.atlas-marker', 'globe labels'], ['.atlas-beam-label', 'beam labels']];
  const region = (el) => (REGIONS.find(([s]) => el.closest(s)) || [null, 'other'])[1];
  const isWord = (w) => /[\p{L}\p{N}]/u.test(w);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest('script,style,noscript,option') || !shown(el)) continue;
    for (const m of n.nodeValue.matchAll(/\S+/g)) {
      if (!isWord(m[0])) continue;
      const range = document.createRange(); range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const r = range.getBoundingClientRect();
      if (r.width && r.height && inView(r) && onTop(el, r)) words.push([region(el), m[0]]);
    }
  }
  for (const el of document.querySelectorAll('input:not([type=range],[type=checkbox],[type=radio]),textarea')) {
    const text = el.value || el.placeholder || ''; const r = el.getBoundingClientRect();
    if (shown(el) && r.width && inView(r) && onTop(el, r)) for (const w of text.split(/\s+/)) if (isWord(w)) words.push([region(el), w]);
  }
  freeze.remove();
  const regions = {};
  for (const [where, word] of words) (regions[where] = regions[where] || []).push(word);
  return { total: words.length, regions, words: words.map((w) => w[1]) };
});
