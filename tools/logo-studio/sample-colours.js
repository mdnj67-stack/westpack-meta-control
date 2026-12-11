/**
 * Reads each product's real colour off its own packshot and writes it into logo-studio/data/catalogue.json.
 *
 *   node tools/logo-studio/sample-colours.js
 *
 * Why: the store has no true colour per product. The logo module's surface colour is chosen for its foil preview
 * (every Copenhagen ECO lid is "#ffffff", red ones included; brown Berlin is "#211f1f"), and the colour swatches are
 * generic per colour code (every "rosa" is the same saturated pink, dusty-rose velour too). The packshot is the one
 * honest source: the product photographed under studio light on white.
 *
 * How: each packshot at 200 px, the white background and the brightest highlights left out, the rest grouped into
 * five colours (k-means); the group chosen is the one that best balances size against closeness to the colour the
 * product's own description names ("Blank rød plast" -> red), so a black foam insert or a gold demo print is not
 * taken for the box. White and very light products, which vanish into the background, keep the description's colour.
 * Needs Playwright (tmp/playwright-runner, as the other browser checks do) only to decode the JPEGs.
 */
const fs = require("fs");
const path = require("path");
const rules = require("../../logo-studio/rules.js");

const ROOT = path.resolve(__dirname, "..", "..");
const FILE = path.join(ROOT, "logo-studio", "data", "catalogue.json");
const { chromium } = require(path.join(ROOT, "tmp", "playwright-runner", "node_modules", "playwright"));

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbToHex = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

async function main() {
  const cat = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent("<canvas id=c width=200 height=200></canvas>");
  // runs in the page: decode, drop background, k-means, return groups
  const groupsOf = (dataUrl) => page.evaluate(async (src) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
    const c = document.getElementById("c"), ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 200, 200);
    const k = Math.min(200 / img.width, 200 / img.height);
    ctx.drawImage(img, 0, 0, img.width * k, img.height * k);
    const d = ctx.getImageData(0, 0, Math.round(img.width * k), Math.round(img.height * k)).data;
    const px = [];
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mn > 232 && mx - mn < 14) continue; // the white background
      px.push([r, g, b]);
    }
    if (px.length < 200) return [];
    const K = 5;
    let cent = Array.from({ length: K }, (_, j) => px[Math.floor((j + 0.5) * px.length / K)].slice());
    let assign = new Array(px.length).fill(0);
    for (let it = 0; it < 12; it++) {
      for (let i = 0; i < px.length; i++) {
        let best = 0, bd = 1e9;
        for (let j = 0; j < K; j++) { const dd = (px[i][0] - cent[j][0]) ** 2 + (px[i][1] - cent[j][1]) ** 2 + (px[i][2] - cent[j][2]) ** 2; if (dd < bd) { bd = dd; best = j; } }
        assign[i] = best;
      }
      const sum = Array.from({ length: K }, () => [0, 0, 0, 0]);
      for (let i = 0; i < px.length; i++) { const s = sum[assign[i]]; s[0] += px[i][0]; s[1] += px[i][1]; s[2] += px[i][2]; s[3]++; }
      cent = sum.map((s, j) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cent[j]));
    }
    const counts = new Array(K).fill(0);
    for (const a of assign) counts[a]++;
    return cent.map((c, j) => ({ rgb: c, share: counts[j] / px.length, ofImage: counts[j] / (d.length / 4) }));
  }, dataUrl);

  const jobs = [];
  for (const m of cat.models) for (const v of m.variants) jobs.push({ m, v });
  let done = 0, fromPhoto = 0;
  const work = async ({ m, v }) => {
    const desc = String(v.desc || "");
    const outerPart = desc.split("/")[0];
    const word = rules.colourWord(outerPart.replace(/(guld|sølv)kant/i, ""));
    const prior = word ? hexToRgb(word.hex) : v.outside ? hexToRgb(v.outside) : null;
    let colour = null, source = "description";
    if (v.image && !(prior && lum(prior) > 0.86)) {
      try {
        const r = await fetch(`${v.image}?width=200&height=200`);
        const buf = Buffer.from(await r.arrayBuffer());
        const groups = await groupsOf(`data:image/jpeg;base64,${buf.toString("base64")}`);
        const usable = groups.filter((g) => g.share > 0.06);
        if (usable.length) {
          const score = (g) => {
            if (!prior) return g.share;
            const dist = Math.sqrt(g.rgb.reduce((s, x, i) => s + (x - prior[i]) ** 2, 0)) / 441;
            return g.share * Math.exp(-dist * 7);
          };
          const best = usable.sort((a, b) => score(b) - score(a))[0];
          const dist = prior ? Math.sqrt(best.rgb.reduce((s, x, i) => s + (x - prior[i]) ** 2, 0)) / 441 : 0;
          // a group far from what the description names is more likely an insert or a print than the box
          if (!prior || dist < 0.42) {
            // the photo's light makes a mid-tone of the surface; the render lights it again, so lift it a little
            colour = rgbToHex(best.rgb.map((x) => x * 1.06 + 4));
            source = "photo";
            fromPhoto++;
          }
        }
      } catch { /* keep the description's colour */ }
    }
    if (!colour) colour = word ? word.hex : v.outside || "#888888";
    v.colour = colour;
    v.colourSource = source;
    // a second part of the description names the base of a two-tone box, the insert or the ribbon
    done++;
    if (done % 50 === 0) console.log(`  ${done}/${jobs.length}`);
  };
  for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(work));
  await browser.close();
  fs.writeFileSync(FILE, JSON.stringify(cat));
  console.log(`colours: ${fromPhoto} of ${jobs.length} from the packshot, the rest from the description`);
}
main().catch((e) => { console.error(e); process.exit(1); });
