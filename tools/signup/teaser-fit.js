/**
 * Does every market's teaser line fit its two lines on a small phone? (2026-12-10: on an iPhone SE, 375 x 667, the
 * English, Spanish, Portuguese and Finnish lines were cut off with "..." while every other phone showed them whole.)
 * Runs the Lab's preview frame with this checkout's files in the test browser, one market after another.
 *
 * Usage: node tools/signup/teaser-fit.js [concept] ["UK=candidate line|ES=another ..."]
 * Candidates are tried in that market's teaser by swapping its text. Exit 1 if any market's own line is cut off.
 */
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const { chromium, devices } = require(path.join(ROOT, "tmp", "playwright-runner", "node_modules", "playwright"));
const { MARKETS } = require(path.join(ROOT, "signup", "core", "markets.js"));
const CONCEPT = process.argv[2] && !process.argv[2].includes("=") ? process.argv[2] : "new-year-sale";
const CANDIDATES = (process.argv.slice(2).find((a) => a.includes("=")) || "").split("|").filter(Boolean);
let cut = 0;
(async () => {
  const browser = await chromium.launch();
  for (const [dev, opts] of [["iPhone SE 375", devices["iPhone SE"]], ["Galaxy S8 360", devices["Galaxy S8"]], ["iPhone 13 mini 375", devices["iPhone 13 Mini"] || devices["iPhone 12 Mini"]]]) {
    const ctx = await browser.newContext(opts);
    await ctx.route(/^https:\/\/project-4fcxa\.vercel\.app\/signup\/(westpack-signup\.(js|css)|core\/.+\.js|concepts\/.+\.(js|css)|preview\/frame\.html)(\?.*)?$/, (r) => {
      const file = path.join(ROOT, new URL(r.request().url()).pathname);
      const type = file.endsWith(".css") ? "text/css" : file.endsWith(".html") ? "text/html" : "application/javascript";
      return fs.existsSync(file) ? r.fulfill({ status: 200, body: fs.readFileSync(file), headers: { "content-type": type, "access-control-allow-origin": "*" } }) : r.continue();
    });
    await ctx.route("**/api/signup/track**", (r) => r.fulfill({ status: 204, body: "" }));
    const page = await ctx.newPage();
    const rows = [];
    for (const [code, m] of Object.entries(MARKETS)) {
      await page.goto(`https://project-4fcxa.vercel.app/signup/preview/frame.html?market=${code}&concept=${CONCEPT}&open=teaser&track=`, { waitUntil: "domcontentloaded" });
      const line = () => page.evaluate(() => { const l = document.getElementById("westpack-signup")?.shadowRoot?.querySelector(".wps-teaser-line"); return l ? { text: l.textContent, clipped: l.scrollHeight > l.clientHeight + 1 } : null; });
      let t = null; for (let i = 0; i < 30 && !(t = await line()); i++) await page.waitForTimeout(200);
      await page.waitForTimeout(400); t = await line();
      if (!t || t.clipped) cut++;
      rows.push(`${t && t.clipped ? "CLIPPED" : "fits   "} ${m.market.padEnd(3)} ${m.lang.padEnd(6)} ${t ? t.text : "(no teaser)"}`);
      for (const c of CANDIDATES.filter((x) => x.startsWith(m.market + "=")).map((x) => x.slice(m.market.length + 1))) {
        const r = await page.evaluate((txt) => { const l = document.getElementById("westpack-signup").shadowRoot.querySelector(".wps-teaser-line"); l.textContent = txt; return l.scrollHeight > l.clientHeight + 1; }, c);
        rows.push(`${r ? "CLIPPED" : "fits   "} ${m.market.padEnd(3)} try    ${c}`);
      }
    }
    console.log(`--- ${dev}\n` + rows.join("\n"));
    await ctx.close();
  }
  await browser.close();
  console.log(cut ? `${cut} teaser lines cut off or missing` : "every teaser line fits");
  process.exit(cut ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
