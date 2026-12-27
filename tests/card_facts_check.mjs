// Runs js/card-facts.js over every record of the built bundles, for test_atlas_card_facts.py.
//   node tests/card_facts_check.mjs <static/atlas/js> <bundle directory>
// Prints JSON: for each of the twelve record types, each record's facts; for people, the
// facts of every author of the people bundles. With a JSON list of calls on stdin it prints
// figureOf / cardFacts of those instead (for the rules the real data cannot pin down).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [js, data] = process.argv.slice(2);
const { cardFacts, figureOf, DETECTOR_KEYS } = await import(pathToFileURL(path.join(path.resolve(js), 'card-facts.js')));

if (!data) {
  const calls = JSON.parse(fs.readFileSync(0, 'utf8'));
  console.log(JSON.stringify({
    keys: DETECTOR_KEYS.map(([k]) => k),
    results: calls.map(([name, ...args]) => ({ figureOf, cardFacts })[name](...args)),
  }));
  process.exit(0);
}

const read = (file) => JSON.parse(fs.readFileSync(path.join(data, file), 'utf8'));
const records = (file) => Object.values(read(file).institutions || read(file)).filter((r) => r && r.id);
const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r]));

const { mergeDetails } = await import(pathToFileURL(path.join(path.resolve(js), 'loader.js')));
const atlas = mergeDetails(read('atlas.json'), read('details.json'));
const results = records('results.json');
const documents = records('documents.json');
const institutions = byId(records('institutions.json'));
const rosters = {};
const manifest = fs.existsSync(path.join(data, 'memberships')) ? fs.readdirSync(path.join(data, 'memberships')) : [];
for (const file of manifest) rosters[`collaboration:${file.replace(/\.json$/, '')}`] = read(`memberships/${file}`);

const TYPES = {
  facility: atlas.facilities, site: atlas.sites, accelerator: atlas.accelerators, beamline: atlas.beamlines,
  experiment: atlas.experiments, detector: atlas.detectors, collaboration: atlas.collaborations, topic: atlas.topics,
  map: atlas.maps, institution: institutions, result: byId(results), document: byId(documents),
};
const out = { types: {}, years: {}, people: {} };
const context = (type, id, year) => ({
  atlas, results, documents, institutions, timelineState: { year }, membership: type === 'collaboration' ? rosters[id] : null,
});
for (const [type, map] of Object.entries(TYPES)) {
  out.types[type] = Object.fromEntries(Object.entries(map).map(([id, r]) => [id, cardFacts(type, r, context(type, id, 2026))]));
}
out.years.cern1990 = cardFacts('facility', atlas.facilities['facility:cern'], context('facility', 'facility:cern', 1990));

// People, as views/person.js builds their rows from the people bundles.
const people = new Map();
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (
  e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])) : []);
for (const file of walk(path.join(data, 'people'))) {
  const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const person of bundle.people || []) {
    const row = {
      ...person,
      collaboration_id: person.collaboration_id || bundle.collaboration_id || null,
      institution_id: 'institution_id' in person ? person.institution_id : (bundle.institution_id || null),
    };
    const experiments = ((atlas.collaborations[row.collaboration_id] || {}).experiment_ids || [])
      .map((id) => atlas.experiments[id]).filter(Boolean);
    if (!people.has(row.id)) people.set(row.id, []);
    people.get(row.id).push({ row, experiments });
  }
}
for (const [id, rows] of people) out.people[id] = cardFacts('person', rows);
console.log(JSON.stringify(out));
