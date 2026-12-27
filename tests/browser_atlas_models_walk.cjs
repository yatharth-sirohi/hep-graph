/* What the walk-in view says of where the reader is, read off the page of every flagship model:
     HEP_URL=http://127.0.0.1:8790 node tests/browser_atlas_models_walk.cjs
   For each layered model, at 1440 x 900 and at 360 x 780, at 0, 25, 50, 75 and 100 per cent of
   the walk: the slider's label and text, its aria-valuetext, and the line "You are ...". Every
   row is printed (TABLE ...) and judged by browser_support/walk_words.cjs: the three texts must
   name one place. The same rows, without the part that only the picture gives, are worked out
   under Node in tests/test_atlas_model_stage.py; this suite adds the picture.
   A 3D suite (it draws each flagship twice in software): it runs with the other 3D suites.
   Uses the generated data tree. Waits on state, never on time. HEP_ONLY="cms" reads one model. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, firefox } = require('playwright');
const { LABELS, walkButtonDisagrees, walkWordsDisagree } = require('./browser_support/walk_words.cjs');

const base = process.env.HEP_URL || 'http://127.0.0.1:8790';
const engine = process.env.HEP_BROWSER || 'chromium';
const only = process.env.HEP_ONLY || '';
const read = (file) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
const index = read('static/atlas/generated/models/index.json').models;
const FLAGSHIPS = Object.keys(index).filter((slug) => index[slug].level === 'layered' && (!only || slug.includes(only)));
const BEAMS = new Set(['forward-spectrometer', 'long-spectrometer']);
const SIZES = [
  ['1440x900', { viewport: { width: 1440, height: 900 } }],
  ['360x780', { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: engine !== 'firefox' }],
];
const STEPS = [0, 25, 50, 75, 100];

(async () => {
  const browser = await { chromium, webkit, firefox }[engine].launch();
  const wrong = [];
  let rows = 0;
  for (const [size, options] of SIZES) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    page.setDefaultTimeout(180000);
    page.on('pageerror', (error) => wrong.push(`${size}: page error: ${error.message}`));
    for (const slug of FLAGSHIPS) {
      try {
        await page.goto(`${base}/atlas/view/model/${slug}`);
        await page.waitForFunction(() => window.__hepAtlasModel?.state.ready);
        // the button names the walk this model has: along the beam, or in from the centre
        const button = await page.locator('#m3-walk').textContent();
        await page.locator('#m3-walk').click();
        await page.waitForFunction(() => window.__hepAtlasModel.state.walk !== null);
        const start = walkButtonDisagrees({ button, label: await page.locator('label[for="m3-distance"]').textContent() });
        console.log(`BUTTON ${slug} | ${size} | ${button}`);
        if (start) wrong.push(`${slug} at ${size}: ${start}`);
        for (const at of STEPS) {
          await page.locator('#m3-distance').fill(String(at));
          await page.waitForFunction((walk) => window.__hepAtlasModel.state.walk === walk, at / 100);
          const said = {
            label: await page.locator('label[for="m3-distance"]').textContent(),
            text: await page.locator('.m3-distance-text').textContent(),
            aria: await page.locator('#m3-distance').getAttribute('aria-valuetext'),
            line: await page.locator('#m3-where').textContent(),
          };
          rows += 1;
          console.log(`TABLE ${slug} | ${size} | ${at}% | ${said.label} | ${said.text} | ${said.aria} | ${said.line}`);
          const fault = walkWordsDisagree(said)
            ?? (said.label === (BEAMS.has(index[slug].template) ? LABELS.beam : LABELS.centre) ? null
              : `a ${index[slug].template} model's slider is labelled "${said.label}"`)
            ?? (await page.locator('#m3-where').isVisible() ? null : 'the line is not shown');
          if (fault) wrong.push(`${slug} at ${size}, ${at} per cent: ${fault}`);
        }
      } catch (error) {
        wrong.push(`${slug} at ${size}: ${String((error && error.stack) || error).slice(0, 600)}`);
      }
    }
    await context.close();
  }
  await browser.close();
  const name = 'the slider, its spoken value and the line agree at every step of every flagship';
  try {
    assert.deepEqual(wrong, []);
    assert.equal(rows, SIZES.length * FLAGSHIPS.length * STEPS.length, 'every row was read');
    assert.ok(only || FLAGSHIPS.length === 24, `${FLAGSHIPS.length} layered models`);
    console.log(`PASS ${name} (${rows} rows)`);
    process.exit(0);
  } catch (error) {
    console.log(`FAIL ${name}\n  ${String((error && error.stack) || error).slice(0, 4000)}`);
    process.exit(1);
  }
})();
