// Logo studio (logo-studio/): the rules, the catalogue built from the store's logo module, and the promises the page
// makes - what it offers is what the module offers, and an uploaded logo never leaves the visitor's device.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const rules = require(path.join(ROOT, "logo-studio", "rules.js"));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const catalogue = JSON.parse(read("logo-studio/data/catalogue.json"));

test("every series the studio offers has a construction the 3D scene can build", () => {
  const scene = read("logo-studio/scene.js");
  const builders = scene.match(/const BUILDERS = \{([^}]+)\}/)[1].split(",").map((x) => x.split(":")[0].trim());
  for (const [name, s] of Object.entries(rules.SERIES)) assert.ok(builders.includes(s.construction), `${name}: ${s.construction}`);
  for (const n of rules.NAMED) assert.ok(builders.includes(n.construction), n.family);
  for (const f of catalogue.families) assert.ok(builders.includes(f.construction), f.name);
});

test("the most ordered bag and gift boxes are recognised by name", () => {
  assert.equal(rules.constructionOf(null, "Luksus Bærepose, vævet hank, lille").construction, "bag");
  assert.equal(rules.constructionOf(null, "Luksus gaveæske med magnetlukning, Small").construction, "book");
  assert.equal(rules.constructionOf("Monaco ECO", "Monaco ECO gaveæske til smykker, lille").construction, "tent");
  assert.equal(rules.constructionOf(null, "Smykkepose i satin, lille"), null);
});

test("a product's description is read into its materials", () => {
  const cph = rules.materialOf("Blank rød plast/ Mat sort plast/ Sort skum");
  assert.equal(cph.outer.kind, "plastic");
  assert.equal(cph.outer.finish, "gloss");
  assert.equal(cph.base.kind, "plastic");
  assert.equal(cph.base.finish, "matt");
  assert.equal(cph.insert.kind, "foam");
  assert.equal(rules.materialOf("Sort plast med guldkant / Sort skum").rim, "gold");
  assert.equal(rules.materialOf("Sort plast med sølvkant / Sort skum").rim, "silver");
  assert.equal(rules.materialOf("Blank transparent plast/ Mat hvid plast/Hvidt skum").outer.transparent, true);
  assert.equal(rules.materialOf("Mat lysebeige karton / sort satinbånd").ribbon.colour, "#1c1c1d");
  assert.ok(rules.materialOf("Sort kraftpapir / sort vævet papirhank").handle);
  assert.equal(rules.materialOf("Støvet rosa velour / Rosa velour indsats").outer.kind, "velour");
  assert.equal(rules.materialOf("Blank sortlakeret træ / Sort velourindsats").outer.kind, "wood");
  assert.equal(rules.materialOf("Blank sortlakeret træ / Sort velourindsats").outer.finish, "gloss");
  assert.equal(rules.materialOf("Mørkebrun karton m. linnedlook/brun skum").outer.texture, "linen");
  assert.equal(rules.materialOf("Perlemor elfenbenskarton / creme skum").outer.pearl, true);
  // a colour word is read whole: dark brown is not brown
  assert.equal(rules.colourWord("Mørkebrun karton").word, "mørkebrun");
});

test("the logo module's foil codes are drawn as their finish", () => {
  const f = (code, group) => rules.foilOf(code, group, "#123456");
  assert.equal(f("GOLD METALLIC", "Metallisk").finish, "metallic");
  assert.equal(f("GOLD METALLIC", "Metallisk").colour, "gold");
  assert.equal(f("SILVER METAL-PLASTIC", "Metallisk").colour, "silver");
  assert.equal(f("BLACK GLOSSY", "Blank").finish, "gloss");
  assert.equal(f("MINT GREEN", "Blank").finish, "gloss");
  assert.equal(f("DEBOSSING WITHOUT FO", "Mat").finish, "deboss");
  assert.equal(f("TRANSPARANT FOIL", "Mat").finish, "clear");
  assert.equal(f("WHITE", "Mat").finish, "matt");
  assert.equal(f("WHITE", "Mat").hex, "#123456");
  // every code in the catalogue resolves
  for (const [code, x] of Object.entries(catalogue.foils)) assert.ok(rules.foilOf(code, x.group, x.hex).finish, code);
});

test("a logo is never larger than the module's largest logo, nor narrower than the smallest cliché", () => {
  const print = { face: [86, 86], max: [70, 70], rec: 38 };
  for (const aspect of [0.2, 0.5, 1, 2.5, 8]) {
    const f = rules.fitLogo(aspect, print, 5);
    assert.ok(f.width <= 70 + 1e-9 && f.width / aspect <= 70 + 1e-9, `aspect ${aspect}`);
    for (const w of [1, 5, 38, 69, 500]) {
      const c = rules.clampWidth(w, aspect, print, 5);
      assert.ok(c <= f.maxWidth + 1e-9 && c >= Math.min(5, f.maxWidth) - 1e-9);
      assert.ok(c / aspect <= 70 + 1e-9);
    }
  }
  assert.equal(rules.fitLogo(3, print, 5).width, 38, "starts at the recommended width");
  const o = rules.clampOffset([100, -100], [40, 10], print);
  assert.deepEqual(o, [15, -30]);
});

test("the preflight speaks of fine lines and gaps only below the guidance, and never refuses a logo", () => {
  const m = { widthPx: 600, thinnestLinePx: 6, smallestGapPx: 12, colours: 1, gradientShare: 0 };
  assert.deepEqual(rules.preflight(m, 38, "metallic"), []);
  const fine = rules.preflight({ ...m, thinnestLinePx: 2 }, 38, "metallic");
  assert.equal(fine[0].id, "line");
  assert.ok(fine[0].value < 0.3);
  assert.ok(rules.preflight({ ...m, colours: 3, gradientShare: 0.2 }, 38, "metallic").some((i) => i.id === "gradient"));
  assert.ok(rules.preflight(m, 38, "deboss").length >= 0);
  assert.ok(!/refus|block/i.test(read("logo-studio/rules.js").match(/function preflight[\s\S]*?\n  }\n/)[0]));
});

test("the catalogue holds the module's own limits for every product", () => {
  assert.ok(catalogue.families.length >= 30, "all jewellery box series, the bag and the gift boxes");
  assert.ok(catalogue.families.some((f) => f.construction === "bag"));
  assert.ok(catalogue.families.some((f) => f.name === "Monaco ECO"));
  for (const m of catalogue.models) {
    assert.ok(m.prints.length, `${m.name}: no placement`);
    for (const p of m.prints) {
      assert.ok(rules.PLACEMENTS[p.placement], `${m.name}: unknown placement ${p.placement}`);
      assert.ok(p.max[0] > 0 && p.max[1] > 0 && p.max[0] <= p.face[0] + 0.01 && p.max[1] <= p.face[1] + 0.01, `${m.name}: print area outside the face`);
    }
    for (const code of m.foils) assert.ok(catalogue.foils[code], `${m.name}: foil ${code}`);
    assert.ok(m.minCliche > 0);
    for (const v of m.variants) {
      assert.match(v.url, /^https:\/\/www\.westpack\.com\//);
      assert.match(v.colour || "", /^#[0-9a-f]{6}$/, `${v.sku}: no colour`);
    }
  }
  // the sales figures behind the order are not in the file
  assert.ok(!catalogue.models.some((m) => "orders" in m));
  // bulk-buy duplicates and advent calendars are not offered
  assert.ok(catalogue.models.every((m) => rules.offered(m.name)));
  assert.equal(rules.offered("Storkøb - Boston ECO smykkeæske til ring"), false);
  assert.equal(rules.offered("Boston ECO Adventskalender med julemotiv"), false);
  assert.equal(rules.offered("Boston ECO Smykkeæske til ring"), true);
});

test("an uploaded logo is read on the device and sent nowhere", () => {
  const print = read("logo-studio/print.js");
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|navigator\.send/.test(print));
  const app = read("logo-studio/app.js");
  // the page fetches its two data files and nothing else; photos come in as images
  const fetches = app.match(/fetch\([^)]*\)/g) || [];
  assert.equal(fetches.length, 2);
  for (const f of fetches) assert.match(f, /data\/(catalogue|photos)\.json/);
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(read("logo-studio/photo-engine.js")));
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(read("logo-studio/photo-stage.js")));
  // the shared link never carries an uploaded logo
  assert.match(app, /t: s\.mode === "text" \? s\.text : undefined/);
});

test("the store can load the studio from this app: CORS on the studio's files", () => {
  const v = JSON.parse(read("vercel.json"));
  const rule = v.headers.find((h) => h.source.startsWith("/logo-studio/"));
  assert.ok(rule, "a header rule for /logo-studio/");
  assert.ok(rule.headers.some((h) => h.key === "Access-Control-Allow-Origin" && h.value === "*"));
});

test("the studio's browser files parse", () => {
  for (const f of ["app.js", "photo-engine.js", "photo-stage.js", "scene.js", "print.js", "textures.js", "rules.js", "embed.js"]) {
    execFileSync(process.execPath, ["--check", path.join(ROOT, "logo-studio", f)], { stdio: "pipe" });
  }
});

test("the page keeps the theme's heading paint off and states what the proof promise rests on", () => {
  const css = read("logo-studio/studio.css");
  assert.match(css, /-webkit-text-fill-color: currentColor !important/);
  const app = read("logo-studio/app.js");
  // the site's own words: designers check every logo and a digital proof comes before production
  assert.match(app, /grafikere tjekker hvert logo/);
  assert.match(app, /digital korrektur før produktion/);
  // production time is production time, not delivery
  assert.match(app, /Produktionstid/);
  assert.ok(!/Leveringstid/.test(app));
});

const photos = JSON.parse(read("logo-studio/data/photos.json"));

test("every measured photo belongs to a product in the catalogue and uses that product's own print face", () => {
  const bySku = new Map();
  for (const m of catalogue.models) for (const v of m.variants) bySku.set(v.sku, m);
  assert.ok(Object.keys(photos).length >= 20);
  for (const [sku, list] of Object.entries(photos)) {
    const m = bySku.get(sku);
    assert.ok(m, `${sku} is not in the catalogue`);
    for (const e of list) {
      assert.match(e.p, /^[0-9a-z_]\/[0-9a-z_]\/[\w.-]+\.jpe?g$/i);
      assert.equal(e.quad.length, 4);
      for (const [x, y] of e.quad) assert.ok(x > -0.25 && x < 1.25 && y > -0.25 && y < 1.25, `${sku}: corner off the photo`);
      const p = m.prints.find((x) => x.placement === e.placement);
      assert.ok(p, `${sku}: no ${e.placement} in the module`);
      assert.deepEqual(e.face, p.face);
      assert.deepEqual(e.max, p.max);
    }
  }
});

test("the photo route serves product photos only, at fixed widths", () => {
  const { PATH, WIDTHS } = require(path.join(ROOT, "api", "logo-studio", "photo.js")).__internals;
  assert.ok(PATH.test("3/0/30280060102_1710522019_1_1.jpg"));
  for (const bad of ["../../etc/passwd", "https://evil/x.jpg", "3/0/x.html", "a/b/c/d.jpg", "", "3/0/x.jpg?u=1"]) assert.equal(PATH.test(bad), false, bad);
  assert.deepEqual(WIDTHS, [400, 700, 1000, 1400, 2000]);
  // the route refuses ".." even where the pattern would let it through
  assert.match(read("api/logo-studio/photo.js"), /p\.includes\("\.\."\)/);
});

test("a homography lays the unit square on the measured corners", async () => {
  const { homography, project, matrix3d, printQuad } = await import(require("url").pathToFileURL(path.join(ROOT, "logo-studio", "photo-engine.js")).href);
  const q = [[10, 20], [110, 15], [120, 90], [5, 100]];
  const H = homography(q);
  [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => project(H, u, v)).forEach((c, i) => {
    assert.ok(Math.abs(c[0] - q[i][0]) < 1e-6 && Math.abs(c[1] - q[i][1]) < 1e-6);
  });
  assert.match(matrix3d(q, 200, 100), /^matrix3d\(/);
  // the print area sits in the middle of the face
  const pq = printQuad({ quad: [[0, 0], [1, 0], [1, 1], [0, 1]], face: [100, 100] }, 1000, 1000, [40, 20], [0, 0]);
  assert.deepEqual(pq.map((p) => p.map(Math.round)), [[300, 400], [700, 400], [700, 600], [300, 600]]);
});

test("a typed name is never warned about; an uploaded logo is", () => {
  const thin = { widthPx: 600, thinnestLinePx: 1, smallestGapPx: 1, colours: 1, gradientShare: 0 };
  assert.deepEqual(rules.preflight(thin, 40, "metallic", { source: "text" }), []);
  assert.ok(rules.preflight(thin, 40, "metallic", { source: "upload" }).length >= 2);
});

// tools/logo-studio/photo-kit.js carries each family's reference face onto every variant's own photo; its family files
// are merged into photos.json, and the merge is where a wrong photo or a wrong print face is stopped.
const kit = require(path.join(ROOT, "tools", "logo-studio", "photo-kit-lib.js"));

test("the photo kit's merge takes only ok entries, each with its own module print and its own photo", () => {
  const m = catalogue.models.find((x) => x.id === "30280060-86x86x26");
  const pr = m.prints.find((p) => p.placement === "OUTSIDE_LID");
  const v = m.variants.find((x) => x.sku !== "30280060102");
  const quad = [[0.01, 0.3], [0.6, 0.17], [0.98, 0.46], [0.35, 0.64]];
  const good = { sku: v.sku, model: m.id, p: `3/0/${v.sku}_04.jpg`, placement: "OUTSIDE_LID", status: "ok", quad, face: pr.face, max: pr.max };
  const docs = [{ file: "boston-eco.json", doc: { family: "Boston ECO", entries: [
    good,
    { ...good, sku: "30280060802", p: "3/0/30280060802_04.jpg", face: [50, 50] },              // another size's print face
    { ...good, sku: "30280060342", p: "3/0/30280060802_04.jpg" },                              // another colour's photo
    { ...good, sku: "30280068302", p: "3/0/30280068302_04.jpg", status: "doubtful" },          // not yet looked at
    { ...good, sku: "30280060772", p: "3/0/30280060772_07.jpg", quad: [[0, 0], [1, 0], [1, 1]] },
    { ...good },                                                                               // the same sku twice
  ] } }];
  const r = kit.mergeFamilies(photos, docs);
  assert.deepEqual(r.photos[v.sku].find((e) => e.placement === "OUTSIDE_LID"), { p: good.p, quad, face: pr.face, max: pr.max, placement: "OUTSIDE_LID", ref: "Boston ECO" });
  assert.equal(r.refused.length, 4, r.refused.join("\n"));
  assert.deepEqual(r.photos["30280068302"], photos["30280068302"], "a doubtful entry is not merged");
  assert.ok(r.refused.some((x) => /differ from the module/.test(x)));
  assert.ok(r.refused.some((x) => /not named after the variant/.test(x)));
  // the references stay unless a family file replaces them
  for (const [sku, list] of Object.entries(photos)) if (sku !== v.sku) assert.deepEqual(r.photos[sku], list);
});

test("every family file the photo kit wrote holds only offered variants of its own family, with their own print", () => {
  for (const { file, doc } of kit.familyDocs()) {
    const fam = catalogue.families.find((f) => f.name === doc.family);
    assert.ok(fam, `${file}: unknown family ${doc.family}`);
    for (const e of doc.entries) {
      assert.ok(["ok", "doubtful", "failed"].includes(e.status), `${file}: ${e.sku} status ${e.status}`);
      if (!e.quad) continue;
      const why = kit.checkEntry(e);
      assert.equal(why, null, `${file}: ${why}`);
      assert.ok(fam.models.includes(kit.modelOfSku(e.sku).id), `${file}: ${e.sku} is not a ${doc.family}`);
    }
    for (const s of doc.skipped || []) assert.ok(s.sku && s.reason, `${file}: a skipped variant needs its reason`);
  }
});

test("the photo kit's judge fails a face whose demo print is missing, turned or off the middle", () => {
  const base = { quad: [[0.01, 0.3], [0.6, 0.17], [0.98, 0.46], [0.35, 0.64]], iou: 0.9, moved: 0.01, settle: 0.002, outline: [true, true, true, false], edges: [{}, {}, {}, {}].map(() => ({ kept: false })) };
  const good = { ...base, print: { corr: 0.85, corrFlip: 0.2, shift: [0.01, 0.01], scale: 1 } };
  assert.equal(kit.judge(good, null, { sameModel: true }).status, "ok");
  assert.equal(kit.judge({ ...base, print: { corr: 0.1, corrFlip: 0.05 } }).status, "failed");
  assert.equal(kit.judge({ ...base, print: { corr: 0.5, corrFlip: 0.7, shift: [0, 0] } }).status, "failed");
  assert.equal(kit.judge({ ...base, print: { corr: 0.85, corrFlip: 0.2, shift: [0.2, 0] } }).status, "failed");
  // one faint edge between an outline corner and a found edge is fine; two are not
  assert.equal(kit.judge({ ...good, edges: [{ kept: false }, { kept: false }, { kept: false }, { kept: true }] }).status, "ok");
  assert.equal(kit.judge({ ...good, edges: [{ kept: false }, { kept: false }, { kept: true }, { kept: true }] }).status, "doubtful");
  assert.equal(kit.judge({ ...good, print: { ...good.print, scale: 1.3 } }, null, { sameModel: true }).status, "doubtful");
});
