// Drives the globe's drawing schedule (js/globe.js: createDrawSchedule, beamFlowInView) with a
// clock of its own, for test_atlas_idle.py.
//   node tests/idle_schedule_check.mjs <static/atlas/js>      (a JSON request on stdin)
// Request { steps: [[name, argument], ...], restAfterMs } runs the steps in order and prints,
// after each, { t, drawing, pauses, resumes, asked }:
//   ["wake"]  ["cover", bool]  ["hide", bool]     the schedule's own calls
//   ["moves", bool]                               what movesByItself() answers from now on
//   ["advance", ms]                               time passes; timers that fall due run in order
// Request { flows: [{ arcs, pov, size, pxPerDeg }] } prints beamFlowInView for each, with a flat
// projection centred on the camera (pxPerDeg pixels to a degree; null: no screen position).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [js] = process.argv.slice(2);
const globe = await import(pathToFileURL(path.join(path.resolve(js), 'globe.js')));
const request = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = { restAfterMs: globe.REST_AFTER_MS };

if (request.steps) {
  let t = 0;
  let nextId = 1;
  const timers = new Map(); // id -> { at, fn }
  const clock = {
    now: () => t,
    later: (fn, ms) => { timers.set(nextId, { at: t + ms, fn }); nextId += 1; return nextId - 1; },
    cancel: (id) => { timers.delete(id); },
  };
  const count = { pauses: 0, resumes: 0, asked: 0 };
  let moves = false;
  const schedule = globe.createDrawSchedule({
    pause: () => { count.pauses += 1; },
    resume: () => { count.resumes += 1; },
    movesByItself: () => { count.asked += 1; return moves; },
    clock,
    ...(request.restAfterMs ? { restAfterMs: request.restAfterMs } : {}),
  });
  const advance = (ms) => {
    const end = t + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      timers.delete(due[0]);
      t = Math.max(t, due[1].at);
      due[1].fn();
    }
    t = end;
  };
  out.states = request.steps.map(([name, argument]) => {
    if (name === 'advance') advance(argument);
    else if (name === 'moves') moves = !!argument;
    else schedule[name](argument);
    return { t, drawing: schedule.drawing(), timers: timers.size, ...count };
  });
}

if (request.flows) {
  out.flows = request.flows.map(({ arcs, pov, size, pxPerDeg }) => globe.beamFlowInView(arcs, pov, size, (lat, lng) => (
    pxPerDeg === null ? null : { x: size.width / 2 + (lng - pov.lng) * pxPerDeg, y: size.height / 2 - (lat - pov.lat) * pxPerDeg }
  )));
}

console.log(JSON.stringify(out));
