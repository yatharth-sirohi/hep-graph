// Calls the pure wording functions behind the record cards, for test_atlas_card_words.py.
//   node tests/card_words_check.mjs <static/atlas/js>
// stdin: [["module.js", "function", arg, ...], ...]; stdout: the list of results.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [js] = process.argv.slice(2);
const calls = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = [];
for (const [file, name, ...args] of calls) {
  const module = await import(pathToFileURL(path.join(path.resolve(js), file)));
  out.push(module[name](...args));
}
console.log(JSON.stringify(out));
