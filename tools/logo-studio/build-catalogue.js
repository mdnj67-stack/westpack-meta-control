/**
 * Builds logo-studio/data/catalogue.json: every product the Logo studio offers, with the logo module's own rules.
 *
 *   node tools/logo-studio/build-catalogue.js [--store=dkk_dk_den] [--popularity=<file.json>] [--limit=<groups>]
 *
 * Read-only towards the store, and polite: the product list comes from the store's own search (24 calls), then one
 * product page per model and size (~200, two at a time) for the logo module's configuration - placements, print face
 * and largest logo in mm, foils, smallest cliché - and the store's variant call per colour (~750, three at a time) for
 * the surface colours the module paints its preview on and the production times. About ten minutes.
 *
 * --popularity: a JSON object { "<Danish product name>": <orders in the last 12 months> } made from the order data
 * (not committed: it is sales data); the catalogue keeps only the order it gives, as `rank`.
 */
const fs = require("fs");
const path = require("path");
const rules = require("../../logo-studio/rules.js");

const ROOT = path.resolve(__dirname, "..", "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? true]));
const STORE = args.store || "dkk_dk_den";
const BASE = `https://www.westpack.com/${STORE}/`;
const OUT = path.join(ROOT, "logo-studio", "data", STORE === "dkk_dk_den" ? "catalogue.json" : `catalogue-${STORE}.json`);
const HTML_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "da-DK,da;q=0.9,en;q=0.8",
};
const JSON_HEADERS = { ...HTML_HEADERS, Accept: "application/json, text/javascript, */*; q=0.01", "X-Requested-With": "XMLHttpRequest" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, headers, tries = 2) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers });
      if (r.ok) return await r.text();
      if (r.status === 404) return null;
    } catch (e) { /* try again */ }
    await sleep(1500 * (i + 1));
  }
  return null;
}
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
      await sleep(150);
    }
  }));
  return out;
}

async function allProducts() {
  const seen = new Map();
  for (let page = 1; page <= 60; page++) {
    const r = await fetch(`${BASE}meilisearch/search/proxy/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", Accept: "application/json" },
      body: JSON.stringify({ q: "", hitsPerPage: 100, page }),
    });
    const j = await r.json();
    for (const h of j.hits || []) seen.set(String(h.sku), h);
    if (!j.hits || j.hits.length < 100) break;
  }
  return [...seen.values()];
}

// the logo module's configuration, as the product page hands it to Alpine: x-data="initLogoModule({...})"
const decode = (t) => t.replace(/&#x([0-9a-f]+);/gi, (m, x) => String.fromCharCode(parseInt(x, 16))).replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d))).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
function logoConfig(html) {
  const s = html.indexOf('x-data="initLogoModule(');
  if (s < 0) return null;
  const e = html.indexOf('"', s + 8);
  try { return JSON.parse(decode(html.slice(s + 8, e)).replace(/^initLogoModule\(/, "").replace(/\)\s*$/, "")); } catch { return null; }
}
const num = (v) => (v == null || v === "" ? null : Number(String(v).replace(",", ".")));
const text = (html) => decode(String(html || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
function attr(attrs, label) {
  const m = attrs.match(new RegExp(label + "\\s*:?\\s*([0-9.,]+)\\s*[×x]\\s*([0-9.,]+)(?:\\s*[×x]\\s*([0-9.,]+))?\\s*mm", "i"));
  return m ? [num(m[1]), num(m[2]), m[3] != null ? num(m[3]) : null].filter((v) => v != null) : null;
}
const hexOf = (v) => (v && /^#?[0-9a-f]{6}$/i.test(String(v)) ? `#${String(v).replace("#", "").toLowerCase()}` : null);

async function main() {
  const products = await allProducts();
  console.log(`products ${products.length}`);
  const picked = products.filter((p) => !p.nav_expired && p.min_order_qty_logo && rules.offered(p.name) && rules.constructionOf(p.nav_tag_series, p.name));
  const groups = new Map();
  for (const p of picked) {
    const c = rules.constructionOf(p.nav_tag_series, p.name);
    const key = `${c.family}|${p.name}|${p.dim_w_mm}x${p.dim_l_mm}x${p.dim_h_mm}`;
    if (!groups.has(key)) groups.set(key, { key, c, items: [] });
    groups.get(key).items.push(p);
  }
  let list = [...groups.values()];
  if (args.limit) list = list.slice(0, Number(args.limit));
  console.log(`in scope ${picked.length} products, ${list.length} models`);

  const popularity = args.popularity ? JSON.parse(fs.readFileSync(args.popularity, "utf8")) : {};
  const foils = {};
  const models = [];
  let n = 0;
  await pool(list, 2, async (g) => {
    const first = g.items[0];
    const html = await get(first.url, HTML_HEADERS);
    const cfg = html && logoConfig(html);
    n++;
    if (!cfg || !cfg.allowPrint || !cfg.printOptionsData) { console.log(`  ${n}/${list.length} no logo module: ${first.name}`); return; }
    const foilCodes = [];
    for (const [group, arr] of Object.entries(cfg.colorOptionsData || {})) {
      for (const f of arr || []) {
        if (!f || !f.code) continue;
        foilCodes.push(f.code);
        if (!foils[f.code]) foils[f.code] = { label: f.label, group, hex: hexOf(f.hex_color), swatch: f.src || null };
      }
    }
    const prints = Object.entries(cfg.printOptionsData).map(([key, po]) => {
      const d = (cfg.productDefaults || {})[key] || {};
      const type = (po.types || [])[0] || {};
      return {
        key, placement: po.placement, label: po.label,
        face: [num(d.box_width), num(d.box_height)], max: [num(d.maxWidth), num(d.maxHeight)], rec: num(d.recWidth),
        surface: hexOf(d.surface_color), price: type.priceRaw ?? null, printSku: type.sku || null,
      };
    }).filter((p) => p.face[0] && p.max[0]);
    // one model, every colour of it on this size: the page's own variant list, matched to the search hits
    const bySku = new Map(g.items.map((p) => [String(p.sku), p]));
    const variants = await pool(g.items, 3, async (p) => {
      const raw = await get(`${BASE}meilisearch/product/ajaxvariant/?sku=${encodeURIComponent(p.sku)}`, JSON_HEADERS);
      let v = null;
      try { v = raw ? JSON.parse(raw).product : null; } catch { v = null; }
      const pv = (cfg.productVariants || []).find((x) => String(x.sku) === String(p.sku));
      return {
        sku: String(p.sku), label: (pv && pv.colorLabel) || [].concat(p.nav_tag_col || [])[0] || "", desc: p.nav_description2 || "",

        outside: hexOf(v && v.color_outside), inside: hexOf(v && v.color_inside),
        url: p.url, image: (p.images || [])[0] || null, swatch: (pv && pv.image) || null,

        delivery: v ? { newLogo: v.delivery_with_new_logo || null, existingLogo: v.delivery_with_existing_logo || null } : null,
        attrs: v ? text(v.attributes_html) : "",
      };
    });
    const any = variants.find((v) => v.attrs) || {};
    const orders = popularity[first.name] || 0;
    models.push({
      id: String(first.sku).slice(0, 8) + "-" + String(first.dim_w_mm) + "x" + String(first.dim_l_mm) + "x" + String(first.dim_h_mm),
      family: g.c.family, construction: g.c.construction, style: g.c.style,
      name: first.name, series: first.nav_tag_series || null,
      dims: [first.dim_w_mm, first.dim_l_mm, first.dim_h_mm].map(Number),
      inner: attr(any.attrs || "", "Indvendig mål"), standardLogo: attr(any.attrs || "", "Standard logostørrelse"),
      use: [].concat(first.nav_tag_use || []),
      orders, prints, foils: foilCodes,
      minCliche: num(cfg.minClicheWidth) || 5, freePrints: cfg.numFreePrints ?? null, logoFee: cfg.logoFeeData || null,
      startQty: cfg.startQty || first.min_order_qty_logo, colli: cfg.colli || null,
      tiers: (cfg.tierPrices || []).map((t) => [t.qty, t.valueRaw]), currency: (cfg.currencySymbol || "").trim(),
      printShape: cfg.printShape || "rectangle", shapePath: cfg.printShapePath || "", margins: (cfg.productDefaults || {}).logoMargins || null,
      lock: !!(cfg.productDefaults || {}).logoLockPosition,
      delivery: (variants.find((v) => v.delivery) || {}).delivery || null,
      variants: variants.map(({ attrs, delivery, ...v }) => v),
    });
    if (n % 10 === 0) console.log(`  ${n}/${list.length}`);
  });

  // families in order of how much they are ordered, and the models inside each the same way; the sales figures
  // themselves stay out of the file
  const famOrders = {};
  for (const m of models) famOrders[m.family] = (famOrders[m.family] || 0) + m.orders;
  models.sort((a, b) => (famOrders[b.family] - famOrders[a.family]) || a.family.localeCompare(b.family) || (b.orders - a.orders) || a.dims[0] * a.dims[1] - b.dims[0] * b.dims[1]);
  const families = [];
  for (const m of models) if (!families.find((f) => f.name === m.family)) families.push({ name: m.family, construction: m.construction });
  families.forEach((f, i) => { f.rank = i + 1; f.models = models.filter((m) => m.family === f.name).map((m) => m.id); });
  models.forEach((m, i) => { m.rank = i + 1; delete m.orders; });

  const doc = { v: 1, store: STORE, builtAt: new Date().toISOString(), families, models, foils };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(doc));
  const placements = {};
  for (const m of models) for (const p of m.prints) placements[p.placement] = (placements[p.placement] || 0) + 1;
  console.log(`wrote ${path.relative(ROOT, OUT)}: ${families.length} families, ${models.length} models, ${models.reduce((s, m) => s + m.variants.length, 0)} colours, ${Object.keys(foils).length} foils`);
  console.log("placements", JSON.stringify(placements));
  const noColour = models.flatMap((m) => m.variants.filter((v) => !v.outside).map((v) => v.sku));
  if (noColour.length) console.log(`no surface colour from the store for ${noColour.length}: ${noColour.slice(0, 12).join(", ")}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
