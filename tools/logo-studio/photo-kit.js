/**
 * Photo kit: carries a family's measured reference photo (logo-studio/data/photos.json) onto the matching store photo
 * of every other variant of the family (model x colour), so the customer sees the box they chose.
 *
 *   node tools/logo-studio/photo-kit.js gallery  --family="Boston ECO" [--models=<id,id>] [--refresh]
 *   node tools/logo-studio/photo-kit.js transfer --family="Boston ECO" [--models=<id,id>] [--out=<family file>] [--review=<dir>]
 *   node tools/logo-studio/photo-kit.js grid     --p=<photo path under media/catalog/product> --out=<png>
 *   node tools/logo-studio/photo-kit.js refine   --file=<family file> [--all] [--review=<dir>]
 *   node tools/logo-studio/photo-kit.js qa       --file=<family file> --out=<dir> [--name="Dit navn"] [--full] [--status=ok,doubtful]
 *   node tools/logo-studio/photo-kit.js merge    [--dry]
 *
 * Family file (tools/logo-studio/families/<family>[-part].json):
 *   { family, ref, entries: [ { sku, model, p, placement, status, corners?, quad, face, max, inset?, keepDark?, score?, note? } ],
 *     skipped: [ { sku, reason } ] }
 * status: ok (merged), doubtful (merged only after a person has looked and set ok), failed (never merged). corners are
 * rough corners in % of the photo, reading order (the first edge is the one the demo print's letters face); refine
 * turns them into quad (fractions of the photo's width and height). face and max are the logo module's print face and
 * largest logo in mm for the placement - merge refuses an entry where they differ from the variant's own module.
 *
 * Caches (gitignored): tmp/logo-studio/products.json (the store's product list, from its own search, 24 calls) and
 * tmp/logo-studio/photos/<width>/ (photos from westpack.b-cdn.net, three requests at a time). Sheets and reviews go to
 * tmp/logo-studio/<command>/<family>/ unless --review/--out says otherwise.
 */
const fs = require("fs");
const path = require("path");
const L = require("./photo-kit-lib.js");

const args = L.parseArgs(process.argv.slice(2));
const cmd = args._[0];
const outDir = (kind, family) => path.join(L.CACHE, kind, L.slug(family || "all"));

// ---- gallery ----
async function gallery() {
  const family = need("family");
  const models = L.familyModels(family, args.models);
  const prods = await L.products({ refresh: !!args.refresh });
  const dir = args.out || outDir("gallery", family);
  const { browser, page } = await L.browserPage();
  const summary = [];
  for (const m of models) for (const v of m.variants) {
    const g = L.galleryOf(v.sku, prods);
    if (!g.length) { summary.push(`${v.sku} ${m.id} ${v.label}: not in the store's list or no own photo`); continue; }
    await Promise.all(g.map((p) => L.photo(p, 600)));
    const png = await page.evaluate(([title, items]) => window.KIT.sheet(title, items), [`${v.sku}  ${m.name}  ${v.label} - ${v.desc || ""}`, g.map((p) => ({ src: L.photoUrl(p, 600), label: p.split("/").pop(), colour: v.colour }))]);
    const f = path.join(dir, `${m.id}__${v.sku}.png`);
    L.savePng(png, f);
    summary.push(`${v.sku} ${m.id} ${v.label}: ${g.length} photos  ${f}`);
  }
  await browser.close();
  console.log(summary.join("\n"));
}

// ---- transfer ----
const W_MEASURE = 900, W_SILH = 600;
async function setReference(page, family, doc) {
  const refs = L.references();
  let ref = refs[family];
  if (!ref) throw new Error(`no measured reference photo for ${family} in photos.json`);
  // a person's correction of the reference in the family file replaces the stored one as the face that is carried
  const manualRef = (doc && doc.entries || []).find((e) => e.sku === ref.sku && e.p === ref.p && e.manual && e.status === "ok" && e.quad);
  if (manualRef) ref = { ...ref, quad: manualRef.quad };
  await L.photo(ref.p, W_MEASURE);
  const info = await page.evaluate((r) => window.KIT.setReference(r), { src: L.photoUrl(ref.p, W_MEASURE), quad: ref.quad, face: ref.face, max: ref.max });
  const shape = await page.evaluate(() => window.KIT.ref.shape);
  if (args.debug && shape.dbg) L.savePng(shape.dbg, path.join(args.review || outDir("transfer", family), "debug", "_reference.png"));
  const refModel = (L.modelOfSku(ref.sku) || {}).id;
  const R = { ref, info, shape, refModel, manualRef, stored: ref.quad };
  // the reference carried onto its own photo: a check of its measurement. Where the carried and refined face differs
  // from the stored one by more than 1.5 % (a faint edge followed out when it was measured), the re-measured face is
  // what is carried to the other variants and what the print is compared in, and the reference variant's entry gets
  // it as doubtful, for a person to compare the two review images (<model>__<sku>.jpg and __self.jpg). --keepref
  // carries the stored face whatever the check says; a manual ok entry for the reference is always what is carried.
  const self = async () => {
    const m = L.modelOfSku(ref.sku), pr = L.printOf(m, ref.placement);
    const r = await page.evaluate(([src, o]) => window.KIT.transfer(src, o), [L.photoUrl(ref.p, W_MEASURE), { face: pr.face, max: pr.max }]);
    delete r.dbg;
    return { r, j: L.judge(r, null, { sameModel: true }), diff: Math.max(...r.quad.map((c, i) => Math.hypot(c[0] - ref.quad[i][0], c[1] - ref.quad[i][1]))) };
  };
  R.self = await self();
  if (!manualRef && !args.keepref && R.self.diff > 0.015 && R.self.j.status !== "failed") {
    const quad = R.self.r.quad.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
    ref.quad = quad;
    R.info = await page.evaluate((r) => window.KIT.setReference(r), { src: L.photoUrl(ref.p, W_MEASURE), quad, face: ref.face, max: ref.max });
    R.shape = await page.evaluate(() => window.KIT.ref.shape);
    const again = await self();
    R.remeasured = { quad, diff: R.self.diff, stable: again.diff, j: again.j };
    console.log(`the stored reference face differs from the re-measured one by ${(R.self.diff * 100).toFixed(1)} %: carrying the re-measured face (re-measured again it moves ${(again.diff * 100).toFixed(1)} %, ${again.j.status}${again.j.notes.length ? ": " + again.j.notes.join(", ") : ""})`);
  }
  return R;
}

async function transferVariant(page, R, m, v, prods, opts) {
  const pr = L.printOf(m, R.ref.placement);
  if (!pr) return { skip: `no ${R.ref.placement} print in the module` };
  const base = { sku: v.sku, model: m.id, placement: pr.placement, face: pr.face, max: pr.max };
  const extra = {};
  if (R.ref.inset !== undefined) extra.inset = R.ref.inset;
  if (R.ref.keepDark !== undefined) extra.keepDark = R.ref.keepDark;
  if (v.sku === R.ref.sku) {
    const say = `carried onto itself the face differs from the stored reference by ${(R.self.diff * 100).toFixed(1)} %`;
    if (R.manualRef) return { entry: { ...R.manualRef, note: `the family's reference, set by hand; ${say}` }, selfCheck: { quad: R.self.r.quad, diff: R.self.diff } };
    if (R.remeasured) return { entry: { ...base, p: R.ref.p, status: "doubtful", quad: R.remeasured.quad, ...extra, remeasured: true, note: `re-measured - ${say}; compare ${m.id}__${v.sku}__self.jpg (the stored face) with this one, then set ok (and manual: true) or remove this entry to keep the stored face` }, selfCheck: { quad: R.stored, diff: R.self.diff, stored: true } };
    return { entry: { ...base, p: R.ref.p, status: "ok", quad: R.ref.quad, ...extra, note: `the family's measured reference; ${say}` }, selfCheck: { quad: R.self.r.quad, diff: R.self.diff } };
  }
  const gallery = L.galleryOf(v.sku, prods).filter((p) => !/technical|drawing|fsc|logo/i.test(p.split("/").pop()));
  if (!gallery.length) return { skip: "no photo of its own in the store" };
  await Promise.all(gallery.map((p) => L.photo(p, W_MEASURE)));
  // every photo's outline against the reference shot; the closest few are carried and judged
  const matches = [];
  for (const p of gallery) {
    const mm = await page.evaluate((src) => window.KIT.match(src), L.photoUrl(p, W_MEASURE));
    matches.push({ p, ...mm });
  }
  matches.sort((a, b) => b.iou - a.iou);
  const tried = [];
  for (const c of matches.slice(0, opts.tries || 3)) {
    if (c.iou < 0.35) break;
    const r = await page.evaluate(([src, o]) => window.KIT.transfer(src, o), [L.photoUrl(c.p, W_MEASURE), { face: pr.face, max: pr.max, debug: !!args.debug }]);
    if (args.debug && r.dbg) L.savePng(r.dbg, path.join(opts.reviewDir, "debug", `${v.sku}__${c.p.split("/").pop()}.png`));
    delete r.dbg;
    const j = L.judge(r, v.colour, { sameModel: m.id === R.refModel, metallic: /guld|gold|sølv|silver|kobber|copper|metal|holo/i.test(`${v.desc} ${v.label}`) });
    tried.push({ p: c.p, r, j });
  }
  if (!tried.length) return { skip: `no photo like the reference shot (best outline IoU ${matches[0] ? matches[0].iou.toFixed(2) : "-"})`, matches };
  tried.sort((a, b) => L.RANK[a.j.status] - L.RANK[b.j.status] || b.j.score - a.j.score);
  const best = tried[0];
  const round = (q) => q.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
  const entry = {
    ...base, p: best.p, status: best.j.status, quad: round(best.r.quad), ...extra, score: best.j.score,
    note: [`${best.r.method}, IoU ${best.r.iou.toFixed(2)}, print ${best.r.print.corr != null ? best.r.print.corr.toFixed(2) : "-"} x${best.r.print.scale ? best.r.print.scale.toFixed(2) : "-"}`, ...best.j.notes].join("; "),
  };
  return { entry, tried, matches };
}

async function transfer() {
  const family = need("family");
  const models = L.familyModels(family, args.models);
  const prods = await L.products({ refresh: !!args.refresh });
  const file = args.out || L.familyFile(family);
  const reviewDir = args.review || outDir("transfer", family);
  fs.mkdirSync(reviewDir, { recursive: true });
  const { browser, page, errors } = await L.browserPage();
  const doc = fs.existsSync(file) ? L.readFamily(file) : { family, entries: [], skipped: [] };
  const R = await setReference(page, family, doc);
  console.log(`${family}: reference ${R.ref.p} (${R.ref.sku}); outline corners ${R.info.dirs.map((d) => (d ? `${d.th}deg${d.beyond > 0.006 ? `(measured ${(d.beyond * 100).toFixed(1)} % beyond the outline)` : ""}` : "-")).join(" ")}; print share ${R.shape.share && R.shape.share.toFixed(3)}`);
  doc.family = family; doc.ref = R.ref.p;
  const done = new Set();
  const reviews = {};
  for (const m of models) for (const v of m.variants) {
    const t0 = Date.now();
    done.add(v.sku);
    // an entry a person set (manual: true) is never overwritten
    if (doc.entries.some((e) => e.sku === v.sku && e.manual)) { console.log(`${v.sku} ${m.id} ${v.label}: kept (manual)`); continue; }
    const res = await transferVariant(page, R, m, v, prods, { tries: Number(args.tries) || 5, reviewDir });
    doc.entries = doc.entries.filter((e) => e.sku !== v.sku);
    doc.skipped = (doc.skipped || []).filter((e) => e.sku !== v.sku);
    if (res.skip) { doc.skipped.push({ sku: v.sku, model: m.id, reason: res.skip }); console.log(`${v.sku} ${m.id} ${v.label}: skipped - ${res.skip}`); continue; }
    const e = res.entry;
    if (e.status === "failed") {
      doc.skipped.push({ sku: v.sku, model: m.id, reason: `failed: ${e.note}`, p: e.p });
    }
    doc.entries.push(e);
    const title = `${v.sku} ${m.id} ${v.label}`;
    const jpg = await page.evaluate(([src, o]) => window.KIT.review(src, o.quad, o), [L.photoUrl(e.p, W_MEASURE), { quad: e.quad, face: e.face, max: e.max, status: e.status, title, note: e.note }]);
    if (res.selfCheck) L.savePng(await page.evaluate(([src, o]) => window.KIT.review(src, o.quad, o), [L.photoUrl(e.p, W_MEASURE), { quad: res.selfCheck.quad, face: e.face, max: e.max, status: "doubtful", title: res.selfCheck.stored ? `${title} the STORED reference face` : `${title} carried onto itself`, note: `the two differ by ${(res.selfCheck.diff * 100).toFixed(1)} %` }]), path.join(reviewDir, `${m.id}__${v.sku}__self.jpg`));
    const f = path.join(reviewDir, `${m.id}__${v.sku}.jpg`);
    L.savePng(jpg, f);
    (reviews[m.id] = reviews[m.id] || []).push({ src: jpg, label: `${v.sku} ${v.label} ${e.status}`, colour: e.status === "ok" ? "#0a8a2a" : e.status === "doubtful" ? "#c98a1b" : "#c0141b" });
    console.log(`${title}: ${e.status.padEnd(8)} ${e.p.split("/").pop()}  ${e.note}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  // failed entries stay out of the entries list; they are in skipped with the photo that was tried
  doc.entries = doc.entries.filter((e) => e.status !== "failed");
  doc.entries.sort((a, b) => a.model.localeCompare(b.model) || a.sku.localeCompare(b.sku));
  L.writeFamily(file, doc);
  for (const [id, items] of Object.entries(reviews)) {
    for (let i = 0; i < items.length; i += 12) {
      const png = await page.evaluate(([t, it]) => window.KIT.sheet(t, it, { tile: 420, cols: 4 }), [`${family} ${id} - review ${i / 12 + 1}`, items.slice(i, i + 12)]);
      L.savePng(png, path.join(reviewDir, `sheet__${id}__${i / 12 + 1}.png`));
    }
  }
  await browser.close();
  const n = (s) => doc.entries.filter((e) => done.has(e.sku) && e.status === s).length;
  console.log(`\n${file}\nok ${n("ok")}, doubtful ${n("doubtful")}, failed/skipped ${doc.skipped.filter((e) => done.has(e.sku)).length} of ${done.size}; review sheets in ${reviewDir}`);
  if (errors.length) console.log("page errors:", errors.slice(0, 5).join(" | "));
}

// ---- grid ----
async function grid() {
  const p = need("p"), out = need("out");
  await L.photo(p, 1000);
  const { browser, page } = await L.browserPage();
  L.savePng(await page.evaluate((src) => window.KIT.grid(src), L.photoUrl(p, 1000)), out);
  await browser.close();
  console.log(out);
}

// ---- refine: entries with rough corners (read off a grid) get their face measured ----
async function refine() {
  const file = need("file");
  const doc = L.readFamily(file);
  const todo = doc.entries.filter((e) => Array.isArray(e.corners) && (args.all || !e.quad));
  if (!todo.length) { console.log("nothing to refine (entries need \"corners\" and no \"quad\", or --all)"); return; }
  const reviewDir = args.review || outDir("refine", doc.family);
  const { browser, page } = await L.browserPage();
  let R = null;
  try { R = await setReference(page, doc.family, doc); } catch (e) { console.log(`(no reference to compare the print with: ${e.message})`); }
  for (const e of todo) {
    const m = L.modelOfSku(e.sku);
    const v = m && m.variants.find((x) => x.sku === e.sku);
    const pr = m && L.printOf(m, e.placement);
    if (!pr) { console.log(`${e.sku}: no ${e.placement} in the module - left as it is`); continue; }
    e.model = m.id; e.face = pr.face; e.max = pr.max;
    await L.photo(e.p, W_MEASURE);
    const r = await page.evaluate(([src, rough, o]) => window.KIT.measureFace(src, null, rough, o), [L.photoUrl(e.p, W_MEASURE), e.corners.map(([x, y]) => [x / 100, y / 100]), { face: pr.face, max: pr.max }]);
    delete r.dbg;
    // corners read by hand are rough by a few % at most: refining may move them, which is not a doubt in itself
    const j = R ? L.judge({ ...r, moved: Math.min(r.moved, 0.03) }, v && v.colour, { sameModel: m.id === R.refModel, metallic: /guld|gold|sølv|silver|kobber|copper|metal|holo/i.test(`${v && v.desc} ${v && v.label}`) }) : { status: "doubtful", notes: ["no reference to compare with"], score: 0 };
    e.quad = r.quad.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
    if (!e.manual) e.status = j.status;
    e.note = [`refined from corners, moved ${(r.moved * 100).toFixed(1)} %`, ...j.notes].join("; ");
    const title = `${e.sku} ${m.id} ${v ? v.label : ""}`;
    L.savePng(await page.evaluate(([src, o]) => window.KIT.review(src, o.quad, o), [L.photoUrl(e.p, W_MEASURE), { quad: e.quad, face: e.face, max: e.max, status: e.status, title, note: e.note }]), path.join(reviewDir, `${m.id}__${e.sku}.jpg`));
    console.log(`${title}: ${e.status}  ${e.note}`);
  }
  L.writeFamily(file, doc);
  await browser.close();
  console.log(`${file}\nreviews in ${reviewDir}`);
}

// ---- qa: the entries through the studio's own page code ----
const QA_SCRIPT = `
import "/logo-studio/rules.js";
import { createStage } from "/logo-studio/photo-stage.js";
import { textMask, loadFonts } from "/logo-studio/print.js";
import { cleanPhoto } from "/logo-studio/photo-engine.js";
const R = globalThis.WestpackLogoRules;
window.QA = {
  async grid(entries, opts) {
    await loadFonts("");
    const root = document.getElementById("qa");
    root.replaceChildren();
    const logo = textMask(opts.name, "classic");
    const maskUrl = logo.mask.toDataURL();
    const f = opts.foil;
    const jobs = entries.map(async (e) => {
      const cell = document.createElement("div"); cell.className = "cell";
      const host = document.createElement("div"); cell.append(host);
      const lab = document.createElement("span"); lab.textContent = e.label; lab.style.background = e.status === "ok" ? "#bfe8c8" : e.status === "doubtful" ? "#f3d9a4" : "#fff"; cell.append(lab);
      root.append(cell);
      const st = createStage(host, { base: "" });
      try {
        await st.setPhoto(e);
        const fit = R.fitLogo(logo.aspect, { face: e.face, max: e.max, rec: e.rec || e.max[0] * 0.6 }, 5);
        const width = Math.min(fit.maxWidth, Math.max(fit.width, e.max[0] * 0.8));
        st.setPrint({ maskUrl, size: [width, width / logo.aspect], offset: [0, 0], foil: { draw: R.foilOf(f.code, f.group, f.hex) } });
        st.setLight(-0.2, -0.2);
      } catch (err) { lab.textContent += " ERROR " + err.message; }
    });
    await Promise.all(jobs);
    await new Promise((r) => setTimeout(r, 600));
  },
  // the face before and after the demo print is painted out, at full resolution
  async full(e) {
    const c = await cleanPhoto("", e, 1400);
    const q = e.quad.map(([x, y]) => [x * c.W, y * c.H]);
    const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    const pad = c.W * 0.02;
    const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad), x1 = Math.min(c.W, Math.max(...xs) + pad), y1 = Math.min(c.H, Math.max(...ys) + pad);
    const img = new Image(); img.src = "/api/logo-studio/photo?p=" + encodeURIComponent(e.p) + "&w=1400"; await img.decode();
    const w = x1 - x0, h = y1 - y0, gap = 12;
    const k = document.createElement("canvas"); k.width = w * 2 + gap; k.height = h + 28;
    const g = k.getContext("2d"); g.fillStyle = "#777"; g.fillRect(0, 0, k.width, k.height);
    g.drawImage(img, x0, y0, w, h, 0, 28, w, h);
    g.drawImage(c.canvas, x0, y0, w, h, w + gap, 28, w, h);
    g.fillStyle = "#fff"; g.font = "bold 16px Arial"; g.fillText(e.label + "  -  original | cleaned", 6, 19);
    return k.toDataURL("image/png");
  },
};
window.__qaReady = true;
`;
async function qa() {
  const file = need("file"), out = need("out");
  const doc = L.readFamily(file);
  const want = String(args.status || "ok,doubtful").split(",");
  const entries = doc.entries.filter((e) => want.includes(e.status) && e.quad).map((e) => {
    const m = L.modelOfSku(e.sku);
    const v = m && m.variants.find((x) => x.sku === e.sku);
    const pr = m && L.printOf(m, e.placement);
    return { ...e, rec: pr && pr.rec, label: `${e.sku} ${v ? v.label : ""} ${e.model || ""} ${e.status}` };
  });
  if (!entries.length) { console.log("no entries with that status"); return; }
  await Promise.all(entries.map((e) => L.photo(e.p, 1400)));
  const cat = L.catalogue();
  const code = args.foil || "GOLD METALLIC";
  const foil = { code, ...(cat.foils[code] || cat.foils["GOLD METALLIC"]) };
  const { browser, page, errors } = await L.browserPage({ viewport: { width: 1640, height: 1000 } });
  await page.addStyleTag({ url: "/signup/assets/fonts/fonts.css" });
  await page.addStyleTag({ url: "/logo-studio/studio.css" });
  await page.addStyleTag({ content: "body{margin:0;background:#888;font:12px Arial} #qa{display:grid;grid-template-columns:repeat(4,400px);gap:4px;width:1612px} .cell{background:#fff;position:relative} .cell .ps{width:400px;height:400px} .cell span{position:absolute;left:4px;bottom:4px;padding:1px 3px;z-index:9;font:12px Arial}" });
  await page.evaluate(() => { const d = document.createElement("div"); d.id = "qa"; document.body.append(d); });
  await page.addScriptTag({ type: "module", content: QA_SCRIPT });
  await page.waitForFunction(() => window.__qaReady, null, { timeout: 30000 });
  fs.mkdirSync(out, { recursive: true });
  const name = typeof args.name === "string" ? args.name : "Dit navn";
  for (let i = 0; i < entries.length; i += 12) {
    await page.evaluate(([es, o]) => window.QA.grid(es, o), [entries.slice(i, i + 12), { name, foil }]);
    const f = path.join(out, `qa-${L.slug(doc.family)}-${i / 12 + 1}.png`);
    await page.locator("#qa").screenshot({ path: f });
    console.log(f);
  }
  if (args.full) {
    for (const e of entries) {
      const f = path.join(out, `full-${e.sku}-${e.p.split("/").pop().replace(/\.jpe?g$/i, "")}.png`);
      L.savePng(await page.evaluate((x) => window.QA.full(x), e), f);
      console.log(f);
    }
  }
  if (errors.length) console.log("page errors:", errors.slice(0, 5).join(" | "));
  await browser.close();
}

// ---- merge ----
async function merge() {
  const docs = L.familyDocs();
  const photos = L.readJson(L.PHOTOS_JSON);
  const r = L.mergeFamilies(photos, docs);
  for (const x of r.refused) console.log("refused:", x);
  // a stored stand-in - another family's product photo tagged with this family (London ECO's first photo was a Milano
  // box) - goes once the family has a photo of one of its own products
  const familiesOf = (sku) => L.catalogue().models.filter((m) => m.variants.some((v) => v.sku === sku)).map((m) => m.family);
  const hasOwn = new Set();
  for (const [sku, list] of Object.entries(r.photos)) for (const e of list) if (e.ref && familiesOf(sku).includes(e.ref)) hasOwn.add(e.ref);
  const dropped = [];
  for (const [sku, list] of Object.entries(r.photos)) {
    const keep = list.filter((e) => !(e.ref && !familiesOf(sku).includes(e.ref) && hasOwn.has(e.ref)));
    if (keep.length < list.length) { dropped.push(`${sku}: stand-in for ${list.filter((e) => !keep.includes(e)).map((e) => e.ref).join(", ")}`); r.photos[sku] = keep; }
    if (!keep.length) delete r.photos[sku];
  }
  for (const x of dropped) console.log("dropped:", x);
  console.log(`${docs.length} family files: ${r.added.length} added, ${r.replaced.length} replaced, ${r.refused.length} refused, ${dropped.length} stand-ins dropped; ${Object.keys(r.photos).length} skus with a photo`);
  if (args.dry) { console.log("(dry run - photos.json not written)"); return; }
  fs.writeFileSync(L.PHOTOS_JSON, JSON.stringify(r.photos));
  console.log(L.PHOTOS_JSON);
}

function need(k) { if (!args[k] || args[k] === true) { console.error(`--${k}=... is needed`); process.exit(2); } return args[k]; }

(async () => {
  const run = { gallery, transfer, grid, refine, qa, merge }[cmd];
  if (!run) { console.error("commands: gallery, transfer, grid, refine, qa, merge (see the header of photo-kit.js)"); process.exit(2); }
  await run();
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
