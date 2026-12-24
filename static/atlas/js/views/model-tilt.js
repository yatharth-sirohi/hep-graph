// model-tilt.js — "Tilt to look around": while walking inside a model on a phone, the way the
// phone is held turns the reader's head (views/model.js holds the button). Nothing is asked
// for and nothing is read until the button is pressed; a browser that wants permission is
// asked from that press. Without a sensor (no readings arrive) or without permission the
// button goes away and dragging works as before: nothing is said.

const WAIT_MS = 2500; // for the first reading
const DEG = 180 / Math.PI;

/** Where the back of the phone points, as {heading, elevation} in degrees, from the
 * DeviceOrientationEvent's angles (Z-X'-Y'' about east, north, up). The screen's own turning
 * (portrait or landscape) does not move it. */
export function viewDirection({ alpha, beta, gamma }) {
  const [a, b, g] = [alpha, beta, gamma].map((v) => v / DEG);
  const east = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
  const north = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
  const up = -Math.cos(b) * Math.cos(g);
  return { heading: Math.atan2(east, north) * DEG, elevation: Math.asin(Math.min(Math.max(up, -1), 1)) * DEG };
}

/** Is this a hand-held device whose browser knows about orientation at all? */
export const canTilt = () => 'DeviceOrientationEvent' in window && window.matchMedia('(pointer: coarse)').matches;

/**
 * `button` is pressed to start and again to stop. `turn({turn, tilt})` moves the gaze by
 * degrees (scene.js nudge). `sync(walking)` shows the button while the reader is inside.
 */
export function createTilt({ button, turn }) {
  let on = false;
  let absent = !canTilt(); // no sensor, or refused: the button stays away
  let asking = false;
  let walking = false;
  let last = null;
  let timer = 0;
  let serial = 0;

  const show = () => {
    button.hidden = absent || !walking;
    button.setAttribute('aria-pressed', String(on));
  };

  function onOrientation(event) {
    if (event.alpha == null || event.beta == null || event.gamma == null) return;
    window.clearTimeout(timer);
    const now = viewDirection(event);
    // Only the change since the last reading moves the view: the first reading is "straight
    // ahead", wherever the reader happens to face.
    if (last) {
      // Pointing nearly straight up or down, a heading means nothing.
      const steady = Math.abs(now.elevation) < 80 && Math.abs(last.elevation) < 80;
      const round = ((now.heading - last.heading + 540) % 360) - 180;
      turn({ turn: steady ? round : 0, tilt: now.elevation - last.elevation });
    }
    last = now;
  }

  function stop() {
    serial += 1;
    window.clearTimeout(timer);
    window.removeEventListener('deviceorientation', onOrientation);
    on = false;
    asking = false;
    last = null;
    show();
  }

  function giveUp() {
    absent = true;
    stop();
  }

  async function start() {
    const ticket = ++serial;
    asking = true;
    const ask = window.DeviceOrientationEvent.requestPermission;
    if (typeof ask === 'function') {
      let answer = 'denied';
      try {
        answer = await ask.call(window.DeviceOrientationEvent); // from the press itself (iOS)
      } catch (error) { /* refused, or not from a press: the same silence */ }
      if (ticket !== serial) return; // the reader stepped outside meanwhile
      if (answer !== 'granted') { giveUp(); return; }
    }
    asking = false;
    on = true;
    window.addEventListener('deviceorientation', onOrientation);
    timer = window.setTimeout(giveUp, WAIT_MS);
    show();
  }

  button.addEventListener('click', () => { if (on) stop(); else if (!asking) start(); });
  show();

  return {
    sync(isWalking) {
      walking = Boolean(isWalking);
      if (!walking && (on || asking)) stop(); else show();
    },
    stop,
  };
}
