"""The globe draws only when something changes (js/globe.js: createDrawSchedule and
beamFlowInView, run in Node with a clock of the test's own), and app.js rests it under every
full-page view and local map. The browser's side is tests/browser_atlas_idle.cjs."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "static" / "atlas" / "js"
CHECK = ROOT / "tests" / "idle_schedule_check.mjs"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")

REST = 2000


def ask(request: dict) -> dict:
    run = subprocess.run([NODE, str(CHECK), str(JS)], input=json.dumps(request),
                         capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def states(*steps) -> list[dict]:
    return ask({"steps": [list(step) for step in steps]})["states"]


def test_the_rest_time_outlasts_the_librarys_own_transitions():
    # three-globe glides a marker for 1 s (htmlTransitionDuration) and spins the globe in for 1.2 s.
    assert ask({})["restAfterMs"] == REST
    globe = (JS / "globe.js").read_text(encoding="utf-8")
    assert "htmlTransitionDuration(reducedMotion() ? 0 : 1000)" in globe
    assert REST > 1200


def test_it_draws_at_first_and_rests_when_nothing_has_changed_for_the_rest_time():
    at = states(("advance", REST - 1), ("advance", 1), ("advance", 60000))
    assert [s["drawing"] for s in at] == [True, False, False]
    assert at[1]["pauses"] == 1 and at[1]["resumes"] == 0
    # At rest nothing is left running: no timer, no further question, no second pause.
    assert at[2]["timers"] == 0 and at[2]["pauses"] == 1 and at[2]["asked"] == at[1]["asked"]


def test_every_change_puts_the_rest_off_and_a_change_at_rest_starts_the_drawing_at_once():
    at = states(("advance", 1500), ("wake",), ("advance", REST - 1), ("advance", 1),
                ("advance", 5000), ("wake",), ("advance", REST - 1), ("advance", 1))
    assert [s["drawing"] for s in at] == [True, True, True, False, False, True, True, False]
    # The wake-up itself resumes the loop: the frame is asked for in the same task as the input.
    assert at[5]["resumes"] == 1 and at[4]["resumes"] == 0
    assert at[7]["pauses"] == 2


def test_many_changes_keep_one_timer_and_never_pause_or_resume_twice():
    steps = []
    for _ in range(200):
        steps += [("wake",), ("advance", 16)]
    at = states(*steps, ("advance", REST))
    assert all(s["drawing"] for s in at[:-1]) and not at[-1]["drawing"]
    assert max(s["timers"] for s in at) == 1
    assert at[-1]["pauses"] == 1 and at[-1]["resumes"] == 0


def test_it_draws_on_while_something_moves_by_itself_and_rests_when_that_ends():
    at = states(("moves", True), ("advance", 60000), ("moves", False), ("advance", REST), ("advance", 1))
    assert at[1]["drawing"] and at[1]["pauses"] == 0
    # Asked again every rest time, not every frame.
    assert 25 <= at[1]["asked"] <= 31
    assert not at[3]["drawing"] and at[3]["pauses"] == 1


def test_a_covered_stage_never_draws_whatever_changes():
    at = states(("cover", True), ("wake",), ("moves", True), ("advance", 60000), ("wake",),
                ("moves", False), ("cover", False), ("advance", REST - 1), ("advance", 1))
    assert at[0]["drawing"] is False and at[0]["pauses"] == 1 and at[0]["timers"] == 0
    assert all(not s["drawing"] and s["resumes"] == 0 and s["timers"] == 0 for s in at[1:6])
    # Uncovered, it draws at once, for the rest time.
    assert at[6]["drawing"] and at[6]["resumes"] == 1
    assert at[7]["drawing"] and not at[8]["drawing"]


def test_a_hidden_tab_never_draws_and_covered_and_hidden_are_kept_apart():
    at = states(("hide", True), ("wake",), ("advance", 5000), ("cover", True), ("hide", False),
                ("wake",), ("cover", False))
    assert [s["drawing"] for s in at] == [False, False, False, False, False, False, True]
    assert at[-1]["pauses"] == 1 and at[-1]["resumes"] == 1


def test_covering_twice_or_uncovering_twice_calls_the_library_once():
    at = states(("cover", True), ("cover", True), ("cover", False), ("cover", False), ("advance", REST))
    assert at[1]["pauses"] == 1 and at[3]["resumes"] == 1 and at[3]["timers"] == 1
    assert at[4]["pauses"] == 2


ARC = {"beamline": {"id": "beamline:numi"}, "flow": True, "startLat": 41.8, "startLng": -88.3,
       "endLat": 48.4, "endLng": -92.8, "mid": {"lat": 45.1, "lng": -90.5}, "apex": 0.02}
SIZE = {"width": 1000, "height": 800}


def flows(*cases) -> list[bool]:
    return ask({"flows": [{"size": SIZE, "pxPerDeg": 10, **case} for case in cases]})["flows"]


def test_a_flowing_beam_counts_only_on_the_near_side_and_on_the_stage():
    over_it = {"lat": 45, "lng": -90, "altitude": 2.4}
    quiet = {**ARC, "flow": False}
    institution_arc = {**ARC, "beamline": None}
    assert flows(
        {"arcs": [ARC], "pov": over_it},                                       # in the middle of the stage
        {"arcs": [ARC], "pov": {"lat": 20, "lng": 10, "altitude": 2.4}},       # the opening view: far side
        {"arcs": [ARC], "pov": {"lat": 45, "lng": 90, "altitude": 2.4}},       # the other side of the Earth
        {"arcs": [quiet], "pov": over_it},                                     # a beam that does not flow
        {"arcs": [institution_arc], "pov": over_it},                           # not a beam
        {"arcs": [], "pov": over_it},
        {"arcs": [quiet, ARC], "pov": over_it},
    ) == [True, False, False, False, False, False, True]


def test_a_beam_off_the_edge_of_a_close_view_does_not_count_and_one_crossing_it_does():
    # 100 px to a degree: the stage shows 10 by 8 degrees.
    close = {"pxPerDeg": 100}
    assert flows(
        {"arcs": [ARC], "pov": {"lat": 45, "lng": -90, "altitude": 0.2}, **close},    # on it
        {"arcs": [ARC], "pov": {"lat": 45, "lng": -75, "altitude": 0.2}, **close},    # 15 degrees east: off the stage
        {"arcs": [ARC], "pov": {"lat": 36, "lng": -90, "altitude": 0.2}, **close},    # south of it: off the stage
        # Both ends and the top are off the stage but the box round them crosses it.
        {"arcs": [{**ARC, "startLat": 45, "startLng": -100, "endLat": 45, "endLng": -80, "mid": {"lat": 45, "lng": -90}}],
         "pov": {"lat": 45, "lng": -88, "altitude": 0.2}, "pxPerDeg": 400},
        # No screen position to judge by: it counts (the globe draws rather than freeze a beam).
        {"arcs": [ARC], "pov": {"lat": 45, "lng": -90, "altitude": 0.2}, "pxPerDeg": None},
    ) == [True, False, False, True, True]


def test_a_beam_just_behind_the_edge_of_the_globe_still_counts():
    # From 2.4 radii up the horizon is 72.9 degrees away; a raised arc shows a little beyond it.
    def north_of(deg):
        return {"arcs": [{**ARC, "startLat": deg, "startLng": 0, "endLat": deg + 5, "endLng": 0, "mid": None}],
                "pov": {"lat": 0, "lng": 0, "altitude": 2.4}, "pxPerDeg": 1}
    assert flows(north_of(60), north_of(86), north_of(89)) == [True, True, False]


def test_the_globe_is_wired_to_the_schedule():
    globe = (JS / "globe.js").read_text(encoding="utf-8")
    # The library's loop is stopped and started in one place only.
    assert globe.count("globe.pauseAnimation()") == 1 and globe.count("globe.resumeAnimation()") == 1
    assert "pause: () => globe.pauseAnimation()," in globe and "resume: () => globe.resumeAnimation()," in globe
    for event in ("pointerdown", "pointermove", "wheel", "touchstart", "keydown", "focusin"):
        assert f"'{event}'" in re.search(r"for \(const type of \[(.*?)\]\) \{\n\s+container\.addEventListener\(type, drawSchedule\.wake", globe).group(1)
    assert "controls.addEventListener('change', drawSchedule.wake)" in globe
    assert "document.addEventListener('visibilitychange', onVisibility)" in globe
    assert "globe.renderer().domElement.addEventListener('webglcontextrestored', drawSchedule.wake)" in globe
    assert re.search(r"setPaused\(paused\) \{\s+drawSchedule\.cover\(paused\);", globe)


def test_the_app_rests_the_globe_under_every_view_and_map_from_the_first_moment():
    app = (JS / "app.js").read_text(encoding="utf-8")
    assert "return !!entity && (entity.type === 'view' || entity.type === 'map');" in app
    # Before the globe's first frame on a link opened straight onto a view, and on every route change.
    made = app.index("globeApi = globeModule.createGlobe(")
    assert 0 < app.index("globeApi.setPaused(coversGlobe(state.get().entity));", made) < app.index("globeApi.ready();", made)
    assert "globeApi?.setPaused(coversGlobe(current.entity));" in app
    assert app.count("setPaused(") == 2


def test_the_librarys_stray_tickers_are_never_started():
    # globe.gl starts four frame tickers as its file is read, for instances it throws away, and
    # never stops them. Frames asked for by that script while it is being read are not granted;
    # only that script, and only while it runs.
    app = (JS / "app.js").read_text(encoding="utf-8")
    assert "await loadVendorScript('/atlas/vendor/globe.gl.min.js', { dropFrames: true });" in app
    assert "(document.currentScript === script ? 0 : request.call(window, callback))" in app
    loader = app[app.index("function loadVendorScript("):app.index("function setNotice(")]
    assert loader.count("restore();") == 2, "the page's own requestAnimationFrame is put back on load and on error"
