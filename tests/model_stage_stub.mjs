// A page and a graphics context made of counters: just enough for the 3D stage
// (static/atlas/js/model3d/scene.js) and three.js to build, draw and let go of a model under
// Node. Nothing is drawn. What is counted is what a stage must give back when it is destroyed:
// the context's buffers, vertex arrays, programs, shaders, textures, framebuffers and
// renderbuffers; listeners; observers; queued frames; elements left in the page.
//
// The counters hold numbers only, never the objects, so that a stage nobody refers to any
// more can be collected (the check asks for that too).

/** What is open now. `gl` counts live objects of each kind over all contexts. */
export const open = { listeners: 0, observers: 0, gl: {}, lost: 0, draws: 0, contexts: 0 };
/** {listeners, observers, lost, draws, contexts, gl: {...}}: a copy to compare with later. */
export const counted = () => ({ ...open, gl: { ...open.gl } });

const NAMES = new Map(); // a constant's name to a number of its own, the same in every context
const constant = (name) => {
  if (!NAMES.has(name)) NAMES.set(name, 0x10000 + NAMES.size);
  return NAMES.get(name);
};
const named = (value) => [...NAMES].find(([, n]) => n === value)?.[0] ?? '';

class Target {
  #heard = [];
  addEventListener(type, handler) {
    this.#heard.push([type, handler]);
    open.listeners += 1;
  }
  removeEventListener(type, handler) {
    const i = this.#heard.findIndex(([t, h]) => t === type && h === handler);
    if (i < 0) return;
    this.#heard.splice(i, 1);
    open.listeners -= 1;
  }
  /** Tell the listeners of one kind of event, as the browser would. */
  dispatch(type, extra = {}) {
    const event = { type, target: this, preventDefault() {}, stopPropagation() {}, ...extra };
    for (const [t, handler] of [...this.#heard]) if (t === type) (handler.handleEvent ?? handler).call(this, event);
    return event;
  }
}

class Element extends Target {
  constructor(tag) {
    super();
    Object.assign(this, { tagName: tag, style: {}, dataset: {}, children: [], parentNode: null, attributes: {},
      className: '', textContent: '', size: null, width: 300, height: 150, context: null });
  }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parentNode = this;
      this.children.push(node);
    }
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getRootNode() { return globalThis.document; }
  get ownerDocument() { return globalThis.document; }
  // (a canvas and a box of tags fill their container, as the stage's styles say)
  get clientWidth() { return this.size?.[0] ?? this.parentNode?.clientWidth ?? 0; }
  get clientHeight() { return this.size?.[1] ?? this.parentNode?.clientHeight ?? 0; }
  // No text is laid out here. A tag is taken to be about as wide as its words, and to wrap
  // (as the stage's style for tags says) rather than be wider than the picture less 4 px.
  get offsetWidth() { return Math.min(this.#natural(), this.#most()); }
  get offsetHeight() { return 4 + 16 * Math.max(1, Math.ceil(this.#natural() / this.#most())); }
  #natural() { return this.textContent ? Math.round(14 + 6.5 * this.textContent.length) : 0; }
  #most() { return Math.max((this.parentNode?.clientWidth ?? Infinity) - 4, 1); }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight };
  }
  setPointerCapture() {}
  releasePointerCapture() {}
  focus() {}
  getContext(type) {
    if (type !== 'webgl2') return null;
    this.context ??= context(this);
    return this.context;
  }
}

/** A WebGL2 context that keeps count of what is created and deleted, and does nothing else. */
function context(canvas) {
  open.contexts += 1;
  const own = { canvas, drawingBufferWidth: 300, drawingBufferHeight: 150, lost: false };
  const loser = { loseContext() { if (!own.lost) { own.lost = true; open.lost += 1; } } };
  const fixed = {
    getExtension: (name) => (name === 'WEBGL_lose_context' ? loser : null),
    getSupportedExtensions: () => ['WEBGL_lose_context'],
    getContextAttributes: () => ({ alpha: true, antialias: true, depth: true, stencil: false,
      premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default' }),
    getParameter: (value) => {
      const name = named(value);
      if (name === 'VERSION') return 'WebGL 2.0';
      if (name === 'SHADING_LANGUAGE_VERSION') return 'WebGL GLSL ES 3.00';
      if (name === 'SCISSOR_BOX' || name === 'VIEWPORT') return [0, 0, canvas.width, canvas.height];
      if (name === 'ALIASED_LINE_WIDTH_RANGE') return [1, 1];
      if (name === 'MAX_TEXTURE_SIZE' || name === 'MAX_CUBE_MAP_TEXTURE_SIZE') return 4096;
      return name.startsWith('MAX_') ? 16 : 0;
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    // (a program with no uniforms and no attributes: three.js then sets none)
    getProgramParameter: (program, value) => (/^ACTIVE_/.test(named(value)) ? 0 : true),
    getShaderParameter: () => true,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getError: () => 0,
    isContextLost: () => own.lost,
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
  };
  const made = new Map();
  return new Proxy(own, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key in target) return target[key];
      if (key in fixed) return fixed[key];
      if (/^[A-Z][A-Z0-9_]*$/.test(key)) return constant(key);
      if (!made.has(key)) {
        const kind = /^(create|delete)([A-Z]\w*)$/.exec(key);
        const draw = /^draw(Arrays|Elements|Range)/.test(key);
        made.set(key, !kind ? (draw ? () => { open.draws += 1; } : () => undefined)
          : kind[1] === 'create' ? () => {
            open.gl[kind[2]] = (open.gl[kind[2]] ?? 0) + 1;
            return { kind: kind[2], deleted: false };
          } : (object) => {
            if (!object || object.deleted) return;
            object.deleted = true;
            open.gl[kind[2]] -= 1;
          });
      }
      return made.get(key);
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}

/**
 * Put the page in place (document, window, frames, a resize observer) and return
 * {box(width, height), frames(), queued()}: a container for a stage; run the queued frames
 * until none is asked for (the count that ran); how many are queued now.
 */
export function installPage() {
  const page = new Target();
  Object.assign(page, {
    documentElement: new Element('html'), body: new Element('body'),
    createElement: (tag) => new Element(tag),
    createElementNS: (space, tag) => new Element(tag),
  });
  const queue = new Map();
  let last = 0;
  let clock = 0;
  const windowTarget = new Target();
  Object.assign(globalThis, {
    document: page,
    window: globalThis,
    self: globalThis, // (three.js stops its own frame loop through it)
    devicePixelRatio: 1,
    addEventListener: (...args) => windowTarget.addEventListener(...args),
    removeEventListener: (...args) => windowTarget.removeEventListener(...args),
    getComputedStyle: () => ({ position: 'static', getPropertyValue: () => '' }),
    requestAnimationFrame: (callback) => { queue.set(last += 1, callback); return last; },
    cancelAnimationFrame: (id) => { queue.delete(id); },
    ResizeObserver: class {
      #watching = 0;
      constructor(callback) { this.callback = callback; }
      observe() { this.#watching += 1; open.observers += 1; }
      disconnect() { open.observers -= this.#watching; this.#watching = 0; }
    },
  });
  return {
    box(width = 900, height = 560) {
      const element = new Element('div');
      element.size = [width, height];
      page.body.append(element);
      return element;
    },
    frames(limit = 5000) {
      let ran = 0;
      while (queue.size && ran < limit) {
        const [[id, callback]] = queue;
        queue.delete(id);
        clock += 16;
        callback(clock);
        ran += 1;
      }
      if (queue.size) throw new Error(`frames are still asked for after ${limit}`);
      return ran;
    },
    queued: () => queue.size,
  };
}
