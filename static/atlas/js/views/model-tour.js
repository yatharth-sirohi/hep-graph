// model-tour.js — a guided tour on a walk-in model (views/model.js): when a tour step is
// what put the model on screen, the step chooses the part, the cut and the walk (the model
// page already applies those), and this takes the camera to what the step is about. It flies
// there; with reduced motion it cuts (scene.js goTo does both).

const PHONE = window.matchMedia('(max-width: 900px)');

/** On a phone the tour's sheet covers the lower half of the screen, so the picture goes to
 * the top of what is left. Only the box that scrolls is scrolled, never the whole page
 * (scrollIntoView would slide the header off too). */
function showAboveTheSheet(element) {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (box.scrollHeight > box.clientHeight + 1 && /(auto|scroll)/.test(window.getComputedStyle(box).overflowY)) {
      box.scrollTop += element.getBoundingClientRect().top - box.getBoundingClientRect().top - 4;
      return;
    }
  }
}

export function createTourCamera({ getStage, getFigures, picture }) {
  let shown = null; // the step the camera was last taken to
  return {
    /** `key` names the step ("tour:x#3"), `view` is what it asks of the model. Returns true
     * when this is a new step, so the caller applies `view`; a redraw of the same step
     * (a theme change, say) leaves what the reader has done since alone. */
    isNew(key) {
      return key !== shown;
    },
    /** After the model page has applied the step's view. */
    go(key, view) {
      const stage = getStage();
      if (!stage) return; // three.js is still on its way: the page calls again once it is up
      shown = key;
      if (PHONE.matches) showAboveTheSheet(picture);
      if (view?.walk != null) return; // the walk's own place is the framing
      if (view?.layer) stage.frame(view.layer);
      else stage.setFigures(getFigures()); // the whole, with the person, as the model opens
    },
  };
}
