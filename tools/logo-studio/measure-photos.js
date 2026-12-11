/**
 * Measures the print face on the Logo studio's product photos and writes logo-studio/data/photos.json.
 *
 *   node tools/logo-studio/measure-photos.js [--review=<dir>]
 *
 * tools/logo-studio/photo-corners.json holds, per family, the photo (its path on westpack.b-cdn.net), the placement and
 * the face's four corners read roughly off a 5 % grid, in reading order: the first edge is the one the demo print's
 * letters face. Each edge is then found to the pixel - at ~40 points along it, the strongest brightness step across
 * it, a line fitted through those with outliers dropped - and the corners are where the refined edges meet. An edge
 * too faint to find keeps its rough line. --review draws each photo with the face's grid and the logo module's
 * largest print area (yellow), which should sit over Westpack's demo print.
 * Options per photo: inset (the face's edge left alone when the demo print is painted out, default 0.07) and keepDark
 * (darker pixels are part of the product, not print: Monaco's ribbon). Needs Playwright (tmp/playwright-runner).
 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const { chromium } = require(path.join(ROOT, "tmp", "playwright-runner", "node_modules", "playwright"));
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));

(async () => {
  const corners = JSON.parse(fs.readFileSync(path.join(__dirname, "photo-corners.json"), "utf8"));
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, "logo-studio", "data", "catalogue.json"), "utf8"));
  if (args.review) fs.mkdirSync(args.review, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setContent("<html><body></body></html>");
  await p.addScriptTag({ content: fs.readFileSync(path.join(__dirname, "measure-photos-page.js"), "utf8") });
  const out = {};
  for (const [fam, c] of Object.entries(corners)) {
    const m = cat.models.find((x) => x.variants.some((v) => v.sku === c.sku));
    if (!m) { console.log(`${fam}: ${c.sku} not in the catalogue`); continue; }
    const pr = m.prints.find((x) => x.placement === c.placement) || m.prints[0];
    const buf = Buffer.from(await (await fetch(`https://westpack.b-cdn.net/media/catalog/product/${c.p}?width=900&height=900`)).arrayBuffer());
    const res = await p.evaluate(async ([src, rough, opts]) => window.refine(src, rough, opts), [`data:image/jpeg;base64,${buf.toString("base64")}`, c.corners, { face: pr.face, max: pr.max, search: 2.5 }]);
    if (args.review) fs.writeFileSync(path.join(args.review, `${fam.replace(/[^a-z0-9]+/gi, "_")}.jpg`), Buffer.from(res.overlay.split(",")[1], "base64"));
    const { sku, p: photo, placement, corners: _, ...options } = c;
    (out[sku] = out[sku] || []).push({ p: photo, quad: res.quad, face: pr.face, max: pr.max, placement: pr.placement, ref: fam, ...options });
    console.log(fam.padEnd(36), res.report.map((x) => (x.kept ? `rough(${x.strength})` : x.strength)).join(" "));
  }
  fs.writeFileSync(path.join(ROOT, "logo-studio", "data", "photos.json"), JSON.stringify(out));
  await b.close();
})();
