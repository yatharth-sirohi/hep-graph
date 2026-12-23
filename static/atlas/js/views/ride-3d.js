// ride-3d.js — the view from the proton's place (views/ride.js): a schematic tube swept along
// one machine's path, with a camera on the path. It draws only when told where the camera is:
// nothing runs at rest. Imported lazily, and only here and in model3d/scene.js is three.js.

import {
  BackSide, BufferGeometry, Color, Curve, DirectionalLight, Fog, HemisphereLight, InstancedMesh, Line,
  LineBasicMaterial, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, Quaternion, Scene,
  TorusGeometry, TubeGeometry, Vector3, WebGLRenderer,
} from '../../vendor/three/three.module.min.js';
import { FRAME_EVERY_M, TUNNEL_RADIUS_M, pathLength, pointAt } from './ride-model.js';

const SEEN_M = 450; // frames and tube are drawn this far ahead
const AHEAD_M = 14; // where the camera looks
const PALETTES = {
  standard: { wall: '#16303f', frame: '#54c6ba', beam: '#f2b441', back: '#050b10' },
  projector: { wall: '#dfe7ec', frame: '#0b6c63', beam: '#8a5500', back: '#ffffff' },
};

/** The path as a curve for three.js: metres east and north become x and -z. */
class PathCurve extends Curve {
  constructor(path, from, to, closed) {
    super();
    Object.assign(this, { path, from, to, closed });
  }

  getPoint(t, target = new Vector3()) {
    const p = pointAt(this.path, this.from + (this.to - this.from) * t, this.closed);
    return target.set(p.x, 0, -p.y);
  }

  getPointAt(u, target) { return this.getPoint(u, target); }

  getTangent(t, target = new Vector3()) {
    const p = pointAt(this.path, this.from + (this.to - this.from) * t, this.closed);
    return target.set(p.dx, 0, -p.dy);
  }

  getTangentAt(u, target) { return this.getTangent(u, target); }
}

/** Throws where there is no WebGL2. */
export function createTunnel(container, { theme = 'standard' } = {}) {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  canvas.className = 'ride-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.append(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 1, 0.1, SEEN_M);
  scene.add(new HemisphereLight(0xffffff, 0x555555, 2.6));
  const lamp = new DirectionalLight(0xffffff, 0.8);
  lamp.position.set(0.3, 1, 0.2);
  scene.add(lamp);

  const wallMaterial = new MeshBasicMaterial({ side: BackSide });
  const frameMaterial = new MeshLambertMaterial();
  const beamMaterial = new LineBasicMaterial();
  const railMaterial = new LineBasicMaterial();
  const frameShape = new TorusGeometry(TUNNEL_RADIUS_M * 0.93, 0.12, 6, 20);
  const frameCount = Math.ceil((SEEN_M + 60) / FRAME_EVERY_M);
  const frames = new InstancedMesh(frameShape, frameMaterial, frameCount);
  frames.frustumCulled = false;
  scene.add(frames);
  let wall = null;
  let beam = null;
  let rails = [];
  let segment = null;
  let builtFrom = null;
  let at = 0;
  const debug = { segment: null, pathLength: 0, distance: 0, camera: [0, 0, 0], renders: 0, width: 0, height: 0 };

  function colours(name) {
    const set = PALETTES[name] || PALETTES.standard;
    wallMaterial.color = new Color(set.wall);
    frameMaterial.color = new Color(set.frame);
    beamMaterial.color = new Color(set.beam);
    railMaterial.color = new Color(set.frame);
    scene.background = new Color(set.back);
    scene.fog = new Fog(set.back, SEEN_M * 0.25, SEEN_M * 0.95);
  }

  // The tube is built a stretch at a time: a 27 km ring is never all in view.
  function build(from) {
    for (const part of [wall, beam, ...rails].filter(Boolean)) { scene.remove(part); part.geometry.dispose(); }
    const closed = segment.kind === 'ring';
    const length = SEEN_M + 260;
    const curve = new PathCurve(segment.path, from - 40, from - 40 + length, closed);
    wall = new Mesh(new TubeGeometry(curve, Math.ceil(length / 4), TUNNEL_RADIUS_M, 14, false), wallMaterial);
    // A line beside the path, `side` metres to the left and `up` metres above the camera.
    const line = (side, up, material) => new Line(new BufferGeometry().setFromPoints(
      Array.from({ length: Math.ceil(length / 4) + 1 }, (_, i) => {
        const t = i / Math.ceil(length / 4);
        const p = curve.getPoint(t);
        const d = curve.getTangent(t);
        p.x += d.z * side;
        p.z -= d.x * side;
        p.y = up;
        return p;
      })), material);
    beam = line(0, -0.7, beamMaterial);
    rails = [-1, 1].map((sign) => line(sign * TUNNEL_RADIUS_M * 0.8, -TUNNEL_RADIUS_M * 0.5, railMaterial));
    scene.add(wall, beam, ...rails);
    builtFrom = from;
  }

  const matrix = new Matrix4();
  const turn = new Quaternion();
  const one = new Vector3(1, 1, 1);
  const forward = new Vector3(0, 0, 1);
  function placeFrames() {
    const closed = segment.kind === 'ring';
    const first = Math.floor((at - 20) / FRAME_EVERY_M);
    for (let i = 0; i < frameCount; i += 1) {
      const p = pointAt(segment.path, (first + i) * FRAME_EVERY_M, closed);
      turn.setFromUnitVectors(forward, new Vector3(p.dx, 0, -p.dy));
      matrix.compose(new Vector3(p.x, 0, -p.y), turn, one);
      frames.setMatrixAt(i, matrix);
    }
    frames.instanceMatrix.needsUpdate = true;
  }

  function draw() {
    if (!segment) return;
    if (builtFrom === null || at - builtFrom > 220 || at < builtFrom) build(at);
    placeFrames();
    const closed = segment.kind === 'ring';
    const here = pointAt(segment.path, at, closed);
    const ahead = pointAt(segment.path, at + AHEAD_M, closed);
    camera.position.set(here.x, 0, -here.y);
    camera.lookAt(ahead.x, 0, -ahead.y);
    renderer.render(scene, camera);
    Object.assign(debug, { distance: at, camera: [here.x, 0, -here.y], renders: debug.renders + 1 });
  }

  function resize() {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    Object.assign(debug, { width, height });
    draw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  colours(theme);
  resize();
  window.__hepAtlasRide = () => ({ ...debug });

  return {
    /** Move to `metres` along `next`'s path (`{id, kind, path}`) and draw once. */
    show(next, metres) {
      if (next !== segment) {
        segment = next;
        builtFrom = null;
        Object.assign(debug, { segment: next.id, pathLength: pathLength(next.path) });
      }
      at = metres;
      draw();
    },
    setTheme(name) { colours(name); draw(); },
    /** The picture now, as a PNG address. */
    snapshot() {
      draw();
      return canvas.toDataURL('image/png');
    },
    destroy() {
      observer.disconnect();
      delete window.__hepAtlasRide;
      for (const item of [wall?.geometry, beam?.geometry, frameShape, ...rails.map((l) => l.geometry), wallMaterial, frameMaterial, beamMaterial, railMaterial]) item?.dispose();
      frames.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
