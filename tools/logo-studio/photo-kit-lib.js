/**
 * Shared Node code for tools/logo-studio/photo-kit.js (and measure-photos.js): the catalogue, the store's product list
 * with every variant's gallery, the photo cache, one Playwright page that answers the studio's own requests from disk,
 * and the family files.
 *
 * Nothing here runs a server: the page's requests are answered by page.route from disk (/logo-studio/,
 * /signup/assets/fonts/, /tools/logo-studio/) and photos from the cache under tmp/logo-studio/ (gitignored), which is
 * filled from westpack.b-cdn.net a few requests at a time.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const CACHE = path.join(ROOT, "tmp", "logo-studio");
const FAMILIES = path.join(__dirname, "families");
const PHOTOS_JSON = path.join(ROOT, "logo-studio", "data", "photos.json");
const CATALOGUE_JSON = path.join(ROOT, "logo-studio", "data", "catalogue.json");
const CDN = "https://westpack.b-cdn.net/media/catalog/product/";
const SEARCH = "https://www.westpack.com/dkk_dk_den/meilisearch/search/proxy/";
const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const rules = require(path.join(ROOT, "logo-studio", "rules.js"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function parseArgs(argv) {
  const out = { _: [] };
  for (const a of argv) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (m) out[m[1]] = m[2] === undefined ? true : m[2];
    else out._.push(a);
  }
  return out;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
let catalogueCache = null;
function catalogue() { return (catalogueCache = catalogueCache || readJson(CATALOGUE_JSON)); }

// the offered models of a family, optionally only some of them
function familyModels(family, only) {
  const cat = catalogue();
  const f = cat.families.find((x) => x.name === family);
  if (!f) throw new Error(`no family "${family}" in the catalogue (${cat.families.map((x) => x.name).join(", ")})`);
  const want = only ? String(only).split(",").map((s) => s.trim()).filter(Boolean) : null;
  const models = f.models.map((id) => cat.models.find((m) => m.id === id)).filter((m) => m && rules.offered(m.name));
  if (want) {
    for (const id of want) if (!models.some((m) => m.id === id)) throw new Error(`model ${id} is not an offered model of ${family}`);
    return models.filter((m) => want.includes(m.id));
  }
  return models;
}
function modelOfSku(sku) { return catalogue().models.find((m) => m.variants.some((v) => v.sku === sku)) || null; }
function printOf(model, placement) { return model.prints.find((p) => p.placement === placement) || null; }

// ---- the store's product list (one search, 24 pages, cached) ----
async function products({ refresh = false } = {}) {
  const f = path.join(CACHE, "products.json");
  if (!refresh && fs.existsSync(f)) return readJson(f);
  const out = {};
  for (let page = 1; page <= 40; page++) {
    let j = null;
    for (let i = 0; i < 3 && !j; i++) {
      try {
        const r = await fetch(SEARCH, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": PHONE_UA }, body: JSON.stringify({ q: "", hitsPerPage: 100, page }) });
        if (r.ok) j = await r.json();
      } catch { /* again */ }
      if (!j) await sleep(1500 * (i + 1));
    }
    if (!j) throw new Error(`the store's search failed on page ${page}`);
    for (const h of j.hits || []) out[h.sku] = { sku: h.sku, name: h.name, desc: h.nav_description2, dims: h.nav_description3, images: h.images || [], url: h.url };
    process.stdout.write(`\rproducts: page ${page}/${j.totalPages}, ${Object.keys(out).length} products`);
    if (page >= (j.totalPages || 0)) break;
    await sleep(300);
  }
  process.stdout.write("\n");
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(out));
  return out;
}

// a variant's own gallery: the photos named after its own sku. A gallery also carries other variants' photos (another
// colour, the FSC logo, a technical drawing); those are never this variant's.
function galleryOf(sku, prods) {
  const h = prods[sku];
  if (!h) return [];
  const seen = new Set();
  const out = [];
  for (const u of h.images) {
    if (!u.startsWith(CDN)) continue;
    const p = u.slice(CDN.length);
    const file = p.split("/").pop();
    if (!file.startsWith(sku) || !/\.jpe?g$/i.test(file) || seen.has(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

// ---- photos, cached on disk ----
const photoFile = (p, w) => path.join(CACHE, "photos", String(w), p.replace(/\//g, "__"));
let inflight = 0;
async function photo(p, w) {
  const f = photoFile(p, w);
  if (fs.existsSync(f)) return fs.readFileSync(f);
  while (inflight >= 3) await sleep(50);
  inflight++;
  try {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(`${CDN}${p}?width=${w}&height=${w}`);
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          fs.mkdirSync(path.dirname(f), { recursive: true });
          fs.writeFileSync(f, buf);
          return buf;
        }
        if (r.status === 404) return null;
      } catch { /* again */ }
      await sleep(1000 * (i + 1));
    }
    return null;
  } finally { inflight--; }
}

// ---- one Playwright page that answers the studio's requests from disk ----
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".woff": "font/woff" };
const ORIGIN = "http://studio.test";
async function browserPage({ viewport = { width: 1400, height: 1000 } } = {}) {
  const { chromium } = require(path.join(ROOT, "tmp", "playwright-runner", "node_modules", "playwright"));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); else if (process.env.KIT_DEBUG) console.log("[page]", m.text()); });
  await page.route(`${ORIGIN}/**`, async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/logo-studio/photo") {
      const buf = await photo(u.searchParams.get("p"), Number(u.searchParams.get("w")) || 900);
      if (!buf) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({ status: 200, body: buf, headers: { "Content-Type": "image/jpeg", "Access-Control-Allow-Origin": "*" } });
    }
    if (u.pathname === "/kit.html") return route.fulfill({ status: 200, body: "<!doctype html><html><head><meta charset=utf-8></head><body></body></html>", headers: { "Content-Type": "text/html" } });
    if (!["/logo-studio/", "/signup/assets/fonts/", "/tools/logo-studio/"].some((a) => u.pathname.startsWith(a))) return route.fulfill({ status: 404, body: "" });
    // LOGO_STUDIO_ENGINE=<file> renders with another copy of the cleaning engine, so two versions can be compared on
    // the same photos (qa --full with and without it).
    if (u.pathname === "/logo-studio/photo-engine.js" && process.env.LOGO_STUDIO_ENGINE) {
      return route.fulfill({ status: 200, body: fs.readFileSync(path.resolve(process.env.LOGO_STUDIO_ENGINE)), headers: { "Content-Type": TYPES[".js"], "Access-Control-Allow-Origin": "*" } });
    }
    const f = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
    route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Access-Control-Allow-Origin": "*" } });
  });
  await page.goto(`${ORIGIN}/kit.html`);
  await page.addScriptTag({ url: "/tools/logo-studio/measure-photos-page.js" });
  await page.addScriptTag({ url: "/tools/logo-studio/photo-kit-page.js" });
  return { browser, page, errors };
}
const photoUrl = (p, w) => `/api/logo-studio/photo?p=${encodeURIComponent(p)}&w=${w}`;
function savePng(dataUrl, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));
}

// ---- references: the measured photo of each family ----
function references() {
  const photos = readJson(PHOTOS_JSON);
  const corners = readJson(path.join(__dirname, "photo-corners.json"));
  const out = {};
  for (const [sku, list] of Object.entries(photos)) for (const e of list) {
    if (!e.ref || out[e.ref]) continue;
    out[e.ref] = { sku, ...e, corners: corners[e.ref] && corners[e.ref].p === e.p ? corners[e.ref].corners : null };
  }
  return out;
}

// ---- family files ----
function familyFile(family, part) { return path.join(FAMILIES, `${slug(family)}${part ? `-${slug(part)}` : ""}.json`); }
function readFamily(file) { return readJson(file); }
function writeFamily(file, doc) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const order = ["sku", "model", "p", "placement", "status", "corners", "quad", "face", "max", "inset", "keepDark", "score", "note"];
  const entries = doc.entries.map((e) => Object.fromEntries(order.filter((k) => e[k] !== undefined).map((k) => [k, e[k]]).concat(Object.entries(e).filter(([k]) => !order.includes(k)))));
  // one entry per line: readable in a diff, and easy to edit by hand
  const lines = [
    "{",
    `  "family": ${JSON.stringify(doc.family)},`,
    ...(doc.ref ? [`  "ref": ${JSON.stringify(doc.ref)},`] : []),
    `  "entries": [`,
    entries.map((e) => `    ${JSON.stringify(e)}`).join(",\n"),
    "  ],",
    `  "skipped": [`,
    (doc.skipped || []).map((e) => `    ${JSON.stringify(e)}`).join(",\n"),
    "  ]",
    "}",
  ].filter((l) => l !== "");
  fs.writeFileSync(file, lines.join("\n") + "\n");
}

// the entries merge into photos.json: they must carry the variant's own module print for their placement
function checkEntry(e) {
  const m = modelOfSku(e.sku);
  if (!m) return `${e.sku}: not in the catalogue`;
  if (!rules.offered(m.name)) return `${e.sku}: ${m.name} is not offered`;
  if (e.model && e.model !== m.id) return `${e.sku}: belongs to ${m.id}, not ${e.model}`;
  const pr = printOf(m, e.placement);
  if (!pr) return `${e.sku}: no ${e.placement} in the module`;
  if (JSON.stringify(e.face) !== JSON.stringify(pr.face) || JSON.stringify(e.max) !== JSON.stringify(pr.max)) return `${e.sku}: face/max ${JSON.stringify([e.face, e.max])} differ from the module's ${JSON.stringify([pr.face, pr.max])}`;
  if (!Array.isArray(e.quad) || e.quad.length !== 4 || e.quad.some((c) => c.length !== 2 || c.some((v) => !Number.isFinite(v) || v < -0.25 || v > 1.25))) return `${e.sku}: quad missing or off the photo`;
  if (!/^[0-9a-z_]\/[0-9a-z_]\/[\w.-]+\.jpe?g$/i.test(e.p)) return `${e.sku}: photo path ${e.p}`;
  if (!e.p.split("/").pop().startsWith(e.sku)) return `${e.sku}: the photo ${e.p} is not named after the variant`;
  return null;
}

// ---- the verdict on one transferred face ----
// r: what the page measured on the candidate (K.transfer); ref: the reference's print (K.setReference().shape);
// colour: the variant's own colour (catalogue, read off its packshot). Returns { status, score, notes }.
const TH = {
  corrOk: 0.6, corrMin: 0.35, flipMargin: 0.12, // the demo print's map on the face against the reference's
  shiftOk: 0.05, shiftMax: 0.09,             // where the print sits on the face against the reference, in face units
  shiftOkOther: 0.09, shiftMaxOther: 0.12,   // the same on another size (the search reaches 0.12)
  selfFlipMax: 0.6,                          // a print that matches itself turned better than this cannot tell a turn
  scaleOk: 0.1,                              // the same model's print takes the same share of the face
  movedMax: 0.05, settleMax: 0.012,          // how far refining moved the carried corners, and whether it settled
  colourMax: 75,                             // the face's colour against the variant's own colour (RGB distance)
  iouMin: 0.55,
  touchMore: 0.12,                           // a close-up runs off more of the photo's edge than the reference shot
  solidityDrop: 0.05,                        // a closed box's outline fills its hull as the reference's does
};
// r: what the page measured on the candidate (K.transfer); colour: the variant's own colour (catalogue, read off its
// packshot); sameModel: the candidate is the reference's own size. Returns { status, score, notes }.
function judge(r, colour, { sameModel = false, metallic = false } = {}) {
  const bad = [], doubt = [], notes0 = [];
  if (r.quad.some(([x, y]) => x < -0.12 || x > 1.12 || y < -0.12 || y > 1.12)) bad.push("a corner far off the photo");
  const pr = r.print || {};
  const c = pr.corr == null ? -1 : pr.corr, f = pr.corrFlip == null ? -1 : pr.corrFlip;
  if (c < TH.corrMin) bad.push(`no demo print like the reference's on the face (${c.toFixed(2)})`);
  else {
    // a print nearly alike turned half a turn (selfFlip: the reference against itself turned) cannot tell
    const telling = pr.selfFlip == null || pr.selfFlip < TH.selfFlipMax;
    if (telling && f > c + 0.03) bad.push(`the face reads upside down (${c.toFixed(2)} vs ${f.toFixed(2)} turned)`);
    else if (telling && f > c - TH.flipMargin) doubt.push(`could be turned (${c.toFixed(2)} vs ${f.toFixed(2)})`);
    if (c < TH.corrOk) doubt.push(`print ${c.toFixed(2)} like the reference's`);
    // another size of the series may carry its demo print a little higher or lower on its face
    const sh = pr.shift ? Math.max(Math.abs(pr.shift[0]), Math.abs(pr.shift[1])) : 0;
    const [shOk, shMax] = sameModel ? [TH.shiftOk, TH.shiftMax] : [TH.shiftOkOther, TH.shiftMaxOther];
    if (sh > shMax) bad.push(`print ${sh.toFixed(2)} off where it sits on the reference`);
    else if (sh > shOk) doubt.push(`print ${sh.toFixed(2)} off`);
    if (sameModel && pr.scale && Math.abs(pr.scale - 1) > TH.scaleOk) doubt.push(`print scale ${pr.scale.toFixed(2)} on the same size`);
  }
  // an edge too faint to find keeps the line it was carried on; that is good enough when one of its ends is a corner
  // of the product's outline (found exactly) and the refined edges moved the rest only a little
  const keptIdx = r.edges.map((e, i) => (e.kept ? i : -1)).filter((i) => i >= 0);
  const kept = keptIdx.length;
  const anchored = (i) => r.outline && (r.outline[i] || r.outline[(i + 1) % 4]);
  if (kept > 1 || (kept === 1 && (!anchored(keptIdx[0]) || r.moved > 0.03))) doubt.push(`${kept} edge(s) too faint to refine`);
  else if (kept === 1) notes0.push(`edge ${keptIdx[0]} kept as carried (faint)`);
  if (r.moved > TH.movedMax) doubt.push(`refining moved a corner ${(r.moved * 100).toFixed(1)} %`);
  if (r.settle > TH.settleMax) doubt.push(`edges did not settle (${(r.settle * 100).toFixed(1)} %)`);
  // the reference shot is a closed box; a lid lifted off an open one shows the same face, but not the same shot
  const otherShot = r.solidity != null && r.refSolidity != null && r.solidity < r.refSolidity - TH.solidityDrop;
  // a close-up cuts the product at the photo's edges where the reference shot shows all of it
  const closeUp = r.touches != null && r.refTouches != null && r.touches > r.refTouches + TH.touchMore;
  if (closeUp) doubt.push(`not the reference's shot (the product runs off ${(r.touches * 100).toFixed(0)} % of the photo's edge against ${(r.refTouches * 100).toFixed(0)} %: a close-up?)`);
  if (otherShot) doubt.push(`not the reference's shot (outline fills ${(r.solidity * 100).toFixed(0)} % of its hull against ${(r.refSolidity * 100).toFixed(0)} %: lid lifted or box open?)`);
  if (r.iou < TH.iouMin) doubt.push(`outline unlike the reference shot (IoU ${r.iou.toFixed(2)})`);
  const fc = r.printFace || r.face;
  // a metal board's median is its reflections, not its colour
  if (colour && fc && !metallic) {
    const rgb = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
    const dist = Math.hypot(rgb[0] - fc[0], rgb[1] - fc[1], rgb[2] - fc[2]);
    if (dist > TH.colourMax) doubt.push(`face colour ${dist.toFixed(0)} from the variant's own`);
  }
  const status = bad.length ? "failed" : doubt.length ? "doubtful" : "ok";
  const sh = pr.shift ? Math.hypot(pr.shift[0], pr.shift[1]) : 0.2;
  const score = +(c - 2 * sh + 0.3 * r.iou - (otherShot || closeUp ? 0.5 : 0) - 4 * Math.max(0, r.moved - 0.02) - kept * 0.05).toFixed(3);
  return { status, score, notes: [...bad, ...doubt, ...notes0] };
}
const RANK = { ok: 0, doubtful: 1, failed: 2 };

// ---- merge: the family files' ok entries into photos.json ----
// photos: the current photos.json; docs: [{ file, doc }]. A variant gets the family file's entry for a placement in
// place of what photos.json held for that placement; the references in photos.json stay unless a family file has an
// ok entry for the same sku and placement. An entry that fails checkEntry is refused, and so is a second ok entry for
// the same sku and placement. Returns { photos, added, replaced, refused }.
const PHOTO_KEYS = ["p", "quad", "face", "max", "placement", "ref", "inset", "keepDark"];
function mergeFamilies(photos, docs) {
  const out = JSON.parse(JSON.stringify(photos));
  const added = [], replaced = [], refused = [], seen = new Map();
  for (const { file, doc } of docs) {
    for (const e of doc.entries || []) {
      if (e.status !== "ok") continue;
      const why = checkEntry(e);
      if (why) { refused.push(`${path.basename(file)}: ${why}`); continue; }
      const key = `${e.sku}|${e.placement}`;
      if (seen.has(key)) { refused.push(`${path.basename(file)}: ${e.sku} ${e.placement} already comes from ${seen.get(key)}`); continue; }
      seen.set(key, path.basename(file));
      const rec = { ...e, ref: doc.family };
      const clean = Object.fromEntries(PHOTO_KEYS.filter((k) => rec[k] !== undefined).map((k) => [k, rec[k]]));
      const list = (out[e.sku] = out[e.sku] || []);
      const at = list.findIndex((x) => x.placement === e.placement);
      if (at >= 0) { replaced.push(`${e.sku} ${e.placement}`); list[at] = clean; } else { added.push(`${e.sku} ${e.placement}`); list.push(clean); }
    }
  }
  return { photos: out, added, replaced, refused };
}
function familyDocs() {
  if (!fs.existsSync(FAMILIES)) return [];
  return fs.readdirSync(FAMILIES).filter((f) => f.endsWith(".json")).sort().map((f) => ({ file: path.join(FAMILIES, f), doc: readJson(path.join(FAMILIES, f)) }));
}

module.exports = {
  TH, judge, RANK, mergeFamilies, familyDocs, PHOTO_KEYS,
  ROOT, CACHE, FAMILIES, PHOTOS_JSON, CDN, rules, sleep, slug, parseArgs, readJson, catalogue, familyModels, modelOfSku, printOf,
  products, galleryOf, photo, browserPage, photoUrl, savePng, references, familyFile, readFamily, writeFamily, checkEntry,
};
