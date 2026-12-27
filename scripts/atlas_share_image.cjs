/* Draws static/atlas/share.jpg, the 1200 x 630 picture a link to the Atlas is previewed with:
   the real globe, with the name beside it. Re-run it when the globe's look changes.
     python -m hepgraph.server --port 8790
     node scripts/atlas_share_image.cjs http://127.0.0.1:8790 static/atlas/share.jpg        */
const { chromium } = require("playwright");

const [base = "http://127.0.0.1:8790", output = "static/atlas/share.jpg"] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  await page.goto(`${base}/atlas?welcome=0&y=2026`);
  await page.waitForFunction(() => document.querySelectorAll(".atlas-marker").length > 20);
  // The stage alone, wider than the picture so that the globe sits right of the words.
  await page.addStyleTag({ content: `
    .atlas-header, .atlas-footer, .timeline-bar, .start-card, #globe-stage > :not(#globe-container) { display: none !important; }
    #atlas-main, #globe-stage, #globe-container { position: fixed !important; inset: 0 auto auto 0; width: 1700px !important; height: 630px !important; }
    #share-words { position: fixed; z-index: 9999; left: 64px; top: 0; width: 520px; height: 630px; display: flex; flex-direction: column;
      justify-content: center; font-family: Inter, "Helvetica Neue", Arial, sans-serif; color: #f3f5f8; }
    #share-words b { font-size: 84px; line-height: 1; letter-spacing: -2px; }
    #share-words span { margin-top: 26px; font-size: 32px; line-height: 1.35; color: #c3cad6; }` });
  await page.evaluate(() => {
    const words = document.createElement("div");
    words.id = "share-words";
    words.innerHTML = "<b>HEP Atlas</b><span>Particle-physics laboratories, experiments and results on a globe, each fact with its source.</span>";
    document.body.append(words);
    window.dispatchEvent(new Event("resize"));
  });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: output, type: "jpeg", quality: 88 });
  await browser.close();
})().catch((error) => { console.error(error); process.exit(1); });
