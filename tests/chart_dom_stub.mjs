// A DOM just large enough to run static/atlas/js/views/chart.js under Node: elements with
// attributes, children and listeners. No layout: text is measured by chart.js's own estimate.
export function installDom() {
  class Node {
    constructor(tag) {
      this.tagName = tag; this.attrs = {}; this.childNodes = []; this.parentNode = null;
      this.listeners = {}; this.style = {}; this.text = null; this.hidden = false; this.clientWidth = 0;
    }
    get localName() { return this.tagName; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    set className(v) { this.attrs.class = v; }
    get className() { return this.attrs.class || ''; }
    get classList() {
      const names = () => new Set(this.className.split(/\s+/).filter(Boolean));
      return {
        contains: (n) => names().has(n),
        toggle: (n, on) => { const set = names(); const want = on === undefined ? !set.has(n) : !!on; if (want) set.add(n); else set.delete(n); this.className = [...set].join(' '); },
      };
    }
    set textContent(v) { this.childNodes = []; this.text = String(v); }
    get textContent() { return this.text !== null ? this.text : this.childNodes.map((c) => c.textContent).join(''); }
    appendChild(c) { c.remove(); c.parentNode = this; this.childNodes.push(c); return c; }
    append(...cs) { cs.forEach((c) => this.appendChild(c)); }
    insertBefore(c, ref) { c.remove(); c.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(ref), 0, c); return c; }
    replaceChildren(...cs) { this.childNodes = []; this.text = null; this.append(...cs); }
    remove() { if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this); this.parentNode = null; }
    contains(other) { for (let n = other; n; n = n.parentNode) if (n === this) return true; return false; }
    get isConnected() { return true; }
    all(test, out = []) { for (const c of this.childNodes) { if (test(c)) out.push(c); c.all(test, out); } return out; }
    byClass(name) { return this.all((n) => n.classList.contains(name)); }
    querySelector(sel) { return this.byClass(sel.slice(1))[0] || null; }
    closest(sel) { for (let n = this; n; n = n.parentNode) if (n.classList.contains(sel.slice(1))) return n; return null; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    getBoundingClientRect() { const w = Number(this.attrs.width) || this.clientWidth; return { left: 0, top: 0, width: w, height: Number(this.attrs.height) || 0 }; }
    get offsetWidth() { return 100; }
    get offsetHeight() { return 40; }
    focus() { globalThis.document.activeElement = this; this.dispatch('focus'); }
    getContext() { return { measureText: (t) => ({ width: t.length * 7 }) }; }
    /** Runs the listeners from this node up, as the browser bubbles an event; capture listeners are not told apart. */
    dispatch(type, extra = {}) {
      let stopped = false;
      const event = { type, target: this, button: 0, detail: 1, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; }, ...extra };
      for (let n = this; n && !stopped; n = n.parentNode) {
        for (const fn of n.listeners[type] || []) fn(event);
        if (type === 'focus' || type === 'blur' || type.startsWith('pointer')) break;
      }
      return event;
    }
  }
  class Text extends Node { constructor(t) { super('#text'); this.text = String(t); } }
  const body = new Node('body');
  globalThis.document = {
    body, activeElement: null,
    createElement: (t) => new Node(t),
    createElementNS: (ns, t) => new Node(t),
    createTextNode: (t) => new Text(t),
  };
  globalThis.window = { requestAnimationFrame: () => 0, cancelAnimationFrame() {}, getComputedStyle: () => ({ fontFamily: 'sans' }) };
  return {
    /** A container `width` px wide: chart.js reads the width off its own stage, so every new div has it. */
    container(width) {
      const create = (t) => { const n = new Node(t); n.clientWidth = width; return n; };
      globalThis.document.createElement = create;
      const box = create('div'); body.appendChild(box);
      return box;
    },
  };
}

/** The drawing as text, one node a line, attributes sorted: what two versions of chart.js are compared by. */
export function serialize(node, depth = 0) {
  const pad = ' '.repeat(depth);
  if (node.tagName === '#text') return `${pad}${JSON.stringify(node.text)}\n`;
  const attrs = Object.keys(node.attrs).sort().map((k) => ` ${k}=${JSON.stringify(node.attrs[k].replace(/\bch\d+-/g, 'ch-'))}`).join('');
  let out = `${pad}<${node.tagName}${attrs}>${node.text !== null ? JSON.stringify(node.text) : ''}\n`;
  for (const child of node.childNodes) out += serialize(child, depth + 1);
  return out;
}
