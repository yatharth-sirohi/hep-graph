/* Puts the five NuMI records back into the state the Atlas held from October to mid December 2026:
   beam off, the planned run's date passed, no restart reported. Since the restart was reported the
   real data no longer shows the "Restart not confirmed" notice anywhere, so the browser checks of
   that notice read this patched copy of atlas.json. The rule itself is tested on made-up records
   in tests/test_atlas_restart_context.py. */
const RECORDS = {
  experiments: ['experiment:nova'], accelerators: ['accelerator:fermilab-main-injector'], beamlines: ['beamline:numi'],
  detectors: ['detector:nova-near-detector', 'detector:nova-far-detector'],
};
const dateOf = (value) => (value && typeof value === 'object' ? value.date : value);
const lifecycle = (row) => (row.kind || 'lifecycle') === 'lifecycle';

function patch(atlas) {
  for (const [type, ids] of Object.entries(RECORDS)) for (const id of ids) {
    const record = atlas[type][id];
    const rows = record.intervals;
    const outage = rows.findIndex((row) => lifecycle(row) && row.status === 'shutdown' && /^no (NuMI|Main Injector) beam$/i.test(row.label || ''));
    const resumed = rows.findIndex((row) => lifecycle(row) && row.status === 'active' && dateOf(row.start) === dateOf(rows[outage].end));
    if (outage < 0 || resumed < 0) throw new Error(`${id}: no ended beam outage to patch`);
    rows[outage] = { ...rows[outage], end: null };
    rows[resumed] = { ...rows[resumed], kind: 'run', status: 'planned', label: 'planned run', start: { date: '2026-10', planned: true }, end: { date: '2027-02', planned: true } };
    const last = record.state_segments.length - 1;
    if (record.state_segments[last][2] === 'active') record.state_segments[last] = [...record.state_segments[last].slice(0, 2), 'shutdown', 'certain'];
  }
  return atlas;
}

/** From now on, pages of `context` read atlas.json with the restart not yet reported. */
async function unconfirmedRestart(context) {
  await context.route('**/generated/atlas.json', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: patch(await response.json()) });
  });
}

module.exports = { unconfirmedRestart };
