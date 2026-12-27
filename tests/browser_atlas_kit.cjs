/* The seminar kit, /atlas/view/kit: collect one item of each kind, open the archive and check every
   file, caption and link.
     HEP_URL=http://127.0.0.1:9020 node tests/browser_atlas_kit.cjs
   Uses the generated data tree. HEP_ONLY="words" runs only the checks whose name holds them.
   HEP_SHOTS=<dir> also writes screenshots and the downloaded archive there. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium, webkit, firefox } = require('playwright');
const { clickMenu } = require('./browser_support/atlas_shell.cjs');

const base = process.env.HEP_URL || 'http://127.0.0.1:8905';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const shots = process.env.HEP_SHOTS || '';
const axePath = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((dir) => path.join(dir, 'axe-core', 'axe.min.js')).find((file) => file && fs.existsSync(file));

const DESKTOP = { viewport: { width: 1440, height: 900 }, acceptDownloads: true };
const PHONE = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox', acceptDownloads: true };

/** The files of a ZIP with stored entries, by name, read from its central directory. */
function unzip(buffer) {
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50, 'the archive ends with its directory record');
  const files = {};
  let at = buffer.readUInt32LE(end + 16);
  for (let n = 0; n < buffer.readUInt16LE(end + 10); n += 1) {
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(start, start + size);
    if (zlib.crc32) assert.equal(zlib.crc32(data) >>> 0, buffer.readUInt32LE(at + 16), `${name}: checksum`);
    files[name] = data;
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return files;
}

const download = async (page, selector) => {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()]);
  return { name: file.suggestedFilename(), data: fs.readFileSync(await file.path()) };
};

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const results = [];
  async function record(name, fn) {
    if (only && !name.includes(only)) return;
    const contexts = [];
    const errors = [];
    const open = async (route = '/atlas/view/kit', options = DESKTOP) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(90000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(base + route);
      return page;
    };
    try {
      await fn(open);
      assert.deepEqual(errors, []);
      console.log(`PASS ${name}`);
      results.push(true);
    } catch (error) {
      console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 2500)}`);
      results.push(false);
    } finally {
      for (const context of contexts) await context.close();
    }
  }

  const go = async (page, route) => { await page.goto(base + route); };
  const added = (page, selector) => page.locator(selector).filter({ hasText: /talk kit \(\d+\)/ }).waitFor();
  const kitReady = (page, n) => page.waitForFunction((count) => document.querySelectorAll('.kit-item').length === count, n);

  await record('one item of each kind: the archive, its captions, references and warnings', async (open) => {
    const page = await open('/atlas/view/plot/neutrino-mass/direct');
    await page.locator('.pp-actions .kit-add').click();
    await added(page, '.kit-add-status');
    assert.match(await page.locator('.kit-add-status').textContent(), /with its picture/);
    await go(page, '/atlas/view/compare/dune,juno');
    await page.locator('.cmp-editor .kit-add').click();
    await added(page, '.cmp-editor .kit-add-status');
    await go(page, '/atlas/result/katrin-neutrino-mass-upper-limit-2025');
    await page.locator('.cite summary, summary:has-text("Cite")').first().click();
    await page.locator('.cite .kit-add').click();
    await added(page, '.cite-status');
    await go(page, '/atlas/document/katrin-design-construction-paper-2021');
    await page.locator('#detail-panel .cite').waitFor({ state: 'attached' });
    await clickMenu(page, '#kit-add-btn');
    await added(page, '#kit-status');
    // A detector picture: the model page as the reader left it.
    await go(page, '/atlas/view/model/katrin');
    await page.locator('.m3-stage canvas, .m3-flat svg').first().waitFor();
    await clickMenu(page, '#kit-add-btn');
    await added(page, '#kit-status');
    // A page with made-up events.
    await go(page, '/atlas/view/discovery/higgs');
    await page.locator('#dc-stages-caption').waitFor({ state: 'attached' });
    await clickMenu(page, '#kit-add-btn');
    await added(page, '#kit-status');

    await go(page, '/atlas/view/kit');
    await kitReady(page, 6);
    assert.match(page.url(), /kt1=view%2Fplot%2Fneutrino-mass%2Fdirect%3B/);
    if (shots) await page.screenshot({ path: `${shots}/kit-desktop.png` });
    // Thirty papers are counted on screen and named in the file.
    assert.match(await page.locator('.kit-caption').first().innerText(), /References: \d+, named in the table below/);
    const zip = await download(page, '#kit-zip');
    if (shots) fs.writeFileSync(`${shots}/kit.zip`, zip.data);
    assert.equal(zip.name, 'hep-atlas-kit-my-talk.zip');
    const files = unzip(zip.data);
    const names = Object.keys(files);
    for (const name of ['README.txt', 'captions.txt', 'references.bib', 'sources.txt']) assert.ok(files[name], name);
    const captions = files['captions.txt'].toString('utf8');
    const bib = files['references.bib'].toString('utf8');
    // Every file a caption names is in the archive, and every file in it is named.
    const named = [...captions.matchAll(/^(?:Picture|Numbers): ((?:pictures|numbers)\/\S+)/gm)].map((m) => m[1]).sort();
    assert.deepEqual(named, names.filter((n) => n.includes('/')).sort());
    const pictures = names.filter((n) => n.startsWith('pictures/'));
    assert.deepEqual(pictures.map((n) => n.slice(9, 11)), ['01', '05', '06'], captions);
    for (const name of pictures) {
      assert.equal(files[name].readUInt32BE(0), 0x89504e47, `${name} is a PNG`);
      assert.ok(files[name].readUInt32BE(16) >= 800, `${name} is wide enough for a slide`);
    }
    assert.equal(names.filter((n) => n.startsWith('numbers/')).length, 5, names.join());
    // The captions: each names its page, and every key it cites is in the BibTeX file, once.
    const keys = [...bib.matchAll(/^@\w+\{([^,]+),/gm)].map((m) => m[1]);
    assert.equal(new Set(keys).size, keys.length, 'no key twice');
    const eprints = [...bib.matchAll(/eprint = \{([^}]+)\}/g)].map((m) => m[1]);
    assert.equal(new Set(eprints).size, eprints.length, 'no paper twice');
    for (const m of captions.matchAll(/\[([^\]\s]+)\]/g)) assert.ok(keys.includes(m[1]), `${m[1]} is cited and not in the file`);
    assert.equal((bib.match(/\{/g) || []).length, (bib.match(/\}/g) || []).length, 'braces balance');
    for (const route of ['view/plot/neutrino-mass/direct', 'view/compare/dune,juno', 'result/katrin-neutrino-mass-upper-limit-2025',
      'document/katrin-design-construction-paper-2021', 'view/model/katrin', 'view/discovery/higgs']) {
      assert.ok(captions.includes(`HEP Atlas, ${base}/atlas/${route}`), route);
      const answer = await page.request.get(`${base}/atlas/${route}`);
      assert.equal(answer.status(), 200, route);
    }
    assert.doesNotMatch(captions, /\.\./, 'no caption ends in two full stops');
    // The made-up page's warning is in its caption (and painted into its picture, seen by eye).
    assert.match(captions.split(/^6\. /m)[1], /Made-up events from a simple model, not data\./);
    const plotCsv = files[names.find((n) => n.startsWith('numbers/01'))].toString('utf8');
    assert.match(plotCsv, /HEP Atlas plot: /);
    assert.match(plotCsv, /2406\.13516/);
    // A record's numbers read as the page shows them; its whole-record source is not an empty row.
    const resultCsv = files[names.find((n) => n.startsWith('numbers/03'))].toString('utf8');
    assert.match(resultCsv, /^key_value,[^{\r\n]*0\.45 eV/m);
    const documentCsv = files[names.find((n) => n.startsWith('numbers/04'))].toString('utf8');
    assert.match(documentCsv, /^source of this record,"?The Design[^\r\n]*arxiv\.org\/abs\/2103\.04755/m);
    assert.doesNotMatch(documentCsv, /^sources,,/m);

    const numbers = await download(page, '#kit-csv');
    const text = numbers.data.toString('utf8');
    assert.match(text, /item,item_title,quantity,value,unit,quote,locator,source_id,reference,bibtex_keys,source_url,link/);
    for (let item = 1; item <= 6; item += 1) assert.ok(text.includes(`\r\n${item},`), `item ${item} has a row`);
    assert.doesNotMatch(text, /\{"/, 'no value is raw JSON');
    // A row cites its own paper, not all those of its item.
    assert.match(text, /arXiv:2406\.13516,katrin-[^, ]*,/);
    const alone = await download(page, '#kit-bib');
    assert.equal(alone.data.toString('utf8'), bib);
  });

  await record('the tray by keyboard, after a reload, and in a shared link', async (open) => {
    const two = encodeURIComponent('view/plot/w-mass;result/atlas-higgs-observation-2012');
    const page = await open(`/atlas/view/kit?kt1=${two}&kt2=Masses`);
    await kitReady(page, 2);
    await page.locator('#kit-shared').waitFor(); // not this browser's list yet
    await page.locator('#kit-adopt').press('Enter');
    await page.locator('#kit-shared').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: /^Move .* down$/ }).first().press('Enter');
    await page.waitForFunction(() => document.querySelector('.kit-item').dataset.key.startsWith('result/'));
    assert.match(page.url(), /kt1=result%2F/);
    await page.locator('#kit-title').fill('A talk about masses');
    await page.locator('#kit-title').press('Tab');
    await page.waitForFunction(() => window.location.search.includes('kt2=A+talk+about+masses'));
    // The bare address: what the browser kept.
    await go(page, '/atlas/view/kit');
    await kitReady(page, 2);
    assert.equal(await page.locator('.kit-item').first().getAttribute('data-key'), 'result/atlas-higgs-observation-2012');
    assert.equal(await page.locator('#kit-title').inputValue(), 'A talk about masses');
    await page.getByRole('button', { name: /^Remove / }).first().press('Enter');
    await kitReady(page, 1);
    await page.reload();
    await kitReady(page, 1);
    // A plot with no kept picture is drawn at download.
    const files = unzip((await download(page, '#kit-zip')).data);
    const png = Object.keys(files).find((n) => n.startsWith('pictures/01'));
    assert.ok(png && files[png].readUInt32BE(16) === 1920, Object.keys(files).join());
    if (shots) fs.writeFileSync(`${shots}/redrawn-plot.png`, files[png]);
    await page.locator('#kit-empty').press('Enter');
    await page.locator('#kit-none').waitFor();
  });

  await record('a shared link names its pages and records where nothing was kept', async (open) => {
    const list = 'view/powers;map/cern;tour/neutrino-oscillation-story;experiment/dune;view/shaft/no-such';
    const page = await open(`/atlas/view/kit?kt1=${encodeURIComponent(list)}`);
    await kitReady(page, 5);
    const titles = await page.locator('.kit-item h3').allTextContents();
    assert.equal(titles[0], 'Powers of ten');
    assert.match(titles[1], /^Map of CERN/);
    assert.equal(titles[2], 'The neutrino oscillation story');
    assert.match(titles[3], /^Deep Underground Neutrino Experiment/);
    assert.equal(await page.locator('.kit-item [role="alert"]').count(), 1, 'only the dead address');
    assert.match(await page.locator('.kit-item').nth(1).innerText(), /© OpenStreetMap contributors/);
    const text = (await download(page, '#kit-csv')).data.toString('utf8');
    assert.doesNotMatch(text, /\{"/, 'no value is raw JSON');
    assert.match(text, /label: DUNE collaboration formed from LBNE and LBNO; start: 2015-04/);
    // Every row of a record names its source.
    for (const line of text.split('\r\n').filter((l) => l.startsWith('4,'))) assert.match(line, /src:/, line);
  });

  await record('every ready-made kit reads in full', async (open) => {
    const page = await open('/atlas/view/kit/neutrino-mass');
    await kitReady(page, 5);
    const ids = await page.evaluate(async () => (await (await fetch('/atlas/generated/models/seminar-kits.json')).json()).kits.map((k) => [k.id, k.items.length]));
    assert.ok(ids.length >= 5);
    for (const [id, count] of ids) {
      await go(page, `/atlas/view/kit/${id}`);
      await kitReady(page, count);
      assert.deepEqual(await page.locator('.kit-item [role="alert"]').allTextContents(), [], id);
    }
    await go(page, '/atlas/view/kit/neutrino-mass');
    await kitReady(page, 5);
    const files = unzip((await download(page, '#kit-zip')).data);
    const pictures = Object.keys(files).filter((n) => n.startsWith('pictures/'));
    assert.equal(pictures.length, 3, `two plots and the KATRIN side view: ${pictures}`);
    if (shots) for (const n of pictures) fs.writeFileSync(`${shots}/ready-${path.basename(n)}`, files[n]);
    await page.locator('#kit-take').click();
    await kitReady(page, 5);
    assert.match(page.url(), /\/view\/kit\?(y=\d+&)?kt1=/);
  });

  await record('a phone: the Menu row adds, the page fits, and axe finds nothing', async (open) => {
    const page = await open('/atlas/view/plot/higgs-mass', { ...PHONE, bypassCSP: true }); // for axe
    await page.locator('.pp-chart svg').first().waitFor();
    await clickMenu(page, '#kit-add-btn');
    await added(page, '#kit-status');
    await go(page, '/atlas/view/kit');
    await kitReady(page, 1);
    assert.equal(await page.evaluate(() => {
      const host = document.querySelector('.view-host') || document.documentElement;
      return host.scrollWidth <= host.clientWidth + 1 && document.documentElement.scrollWidth <= 360;
    }), true, 'nothing scrolls sideways');
    if (shots) await page.screenshot({ path: `${shots}/kit-phone.png` });
    assert.ok(axePath, 'axe-core is on NODE_PATH');
    await page.addScriptTag({ path: axePath });
    const found = await page.evaluate(async () => (await window.axe.run()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`));
    assert.deepEqual(found, []);
  });

  await browser.close();
  process.exitCode = results.every(Boolean) && results.length ? 0 : 1;
})();
