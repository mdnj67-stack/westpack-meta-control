/**
 * Logo studio - the rules, one copy for the catalogue builder (Node), the page (browser) and the tests.
 *
 * Everything that decides what can be produced comes from the store itself: each product page carries the logo
 * module's own configuration (print placements, the print face and the largest logo in mm, the foils that product
 * can take, the smallest cliché), and tools/logo-studio/build-catalogue.js copies it into data/catalogue.json. This
 * file holds only what the store does not say in data:
 *   - how each series is built (lid and base, hinged, drawer, book flap, bag, Monaco's tent), for the 3D model;
 *   - what a product is made of, read from its own description ("Mat sort karton / Sort skumindsats");
 *   - how each of the module's foil codes is drawn;
 *   - the preflight: what a hot-foil cliché does to a logo (one colour, no gradients, fine detail).
 *
 * A plain script, like src/saturation-rules.js: module.exports in Node, globalThis.WestpackLogoRules in the browser.
 */
(function (root) {
  "use strict";

  // ---- how each series is built ----
  // construction: lidbase (a lid over a base), round (the same, round), hinged (one piece, the lid on a hinge at the
  // back), book (a magnetic flap that wraps the top and the front), drawer (a sleeve and a tray that slides out),
  // bag (carrier bag with handles), tent (Monaco: two slanted faces meeting in a ridge, tied with a ribbon).
  // style: the shape details of the series, in mm - radius of the edges, a bevel round the lid, the lid's share of
  // the height, a metal rim at the seam - read off the product photos (2026-12-11).
  const SERIES = {
    "Boston ECO": { construction: "lidbase", style: { radius: 0.8, lidShare: 0.42 } },
    "Frankfurt ECO": { construction: "lidbase", style: { radius: 0.8, lidShare: 0.5 } },
    "Santiago ECO": { construction: "lidbase", style: { radius: 0.8, lidShare: 0.45 } },
    "Santorini ECO": { construction: "lidbase", style: { radius: 0.8, lidShare: 0.35, shoulder: true } },
    "Tokyo ECO": { construction: "lidbase", style: { radius: 0.8, lidShare: 0.4 } },
    "New York ECO": { construction: "lidbase", style: { radius: 0.8, lidShare: 0.45 } },
    "Amsterdam ECO": { construction: "lidbase", style: { radius: 0.8, lidShare: 0.55 } },
    "Copenhagen Open ECO": { construction: "lidbase", style: { radius: 1.2, lidShare: 0.5 } },
    "Melbourne ECO": { construction: "round", style: { radius: 0.8, lidShare: 0.45 } },
    "Paris": { construction: "round", style: { radius: 1.2, lidShare: 0.5 } },
    "Stockholm ECO": { construction: "drawer", style: { radius: 0.8, tab: true } },
    "Seoul ECO": { construction: "drawer", style: { radius: 0.8, tab: true } },
    "Vienna": { construction: "drawer", style: { radius: 0.8, tab: true } },
    "Rome ECO": { construction: "drawer", style: { radius: 0.8, tab: false } },
    "London ECO": { construction: "book", style: { radius: 0.8 } },
    "Milano ECO": { construction: "book", style: { radius: 0.8 } },
    "Miami ECO": { construction: "book", style: { radius: 0.8 } },
    "Oslo": { construction: "hinged", style: { radius: 5, lidShare: 0.36 } },
    "Berlin ECO": { construction: "hinged", style: { radius: 1.5, lidShare: 0.42 } },
    "Montreal ECO": { construction: "hinged", style: { radius: 1.5, lidShare: 0.42 } },
    "Torino ECO": { construction: "hinged", style: { radius: 1.2, lidShare: 0.5 } },
    "Seville ECO": { construction: "hinged", style: { radius: 6, lidShare: 0.5 } },
    "Rio ECO": { construction: "hinged", style: { radius: 1.5, bevel: 5, lidShare: 0.5 } },
    "Verona ECO": { construction: "hinged", style: { radius: 1, bevel: 6, lidShare: 0.5 } },
    "Copenhagen ECO": { construction: "hinged", style: { radius: 1.2, lidShare: 0.5 } },
    "Sofia": { construction: "hinged", style: { radius: 9, lidShare: 0.45 } },
    "Baltimore": { construction: "hinged", style: { radius: 9, lidShare: 0.45 } },
    "Bombay": { construction: "hinged", style: { radius: 1.5, lidShare: 0.4 } },
    "Madrid": { construction: "hinged", style: { radius: 1.5, lidShare: 0.36 } },
    "Monaco ECO": { construction: "tent", style: {} },
  };
  // products outside a series, by the start of their Danish name
  const NAMED = [
    { re: /^Luksus Bærepose, vævet hank/i, family: "Luksus bærepose", construction: "bag", style: { handle: "woven" } },
    { re: /^Luksus gaveæske med magnetlukning/i, family: "Luksus gaveæske med magnetlukning", construction: "book", style: { radius: 0.8 } },
  ];
  // the most ordered bag and gift boxes (webshop orders, 12 months to 7/12/2026), which the studio carries beside the
  // jewellery boxes
  // Not offered: bulk-buy listings ("Storkøb - Boston ECO ...", the same boxes in pallet quantities, which would list
  // every size twice) and the advent calendars, which none of the 3D builders models.
  const NOT_OFFERED = /^Storkøb|Adventskalender/i;
  const offered = (name) => !NOT_OFFERED.test(String(name || ""));
  function constructionOf(series, name) {
    if (series && SERIES[series]) return { family: series, ...SERIES[series] };
    for (const n of NAMED) if (n.re.test(name || "")) return { family: n.family, construction: n.construction, style: n.style };
    return null;
  }

  // ---- what a product is made of, from its description ----
  // "Mat sort karton / Sort skumindsats", "Blank rød plast/ Mat sort plast/ Sort skum", "Sort plast med guldkant /
  // Sort skum", "Mørkebrun karton m. linnedlook/brun skum", "Mat lysebeige karton / sort satinbånd" ...
  const COLOUR_WORDS = [
    // longest first, so "mørkebrun" is not read as "brun"
    ["mørkegrøn", "#2f4a3a"], ["lysegrøn", "#a9c3a1"], ["støvet grøn", "#8a9c86"], ["grøn", "#3f6b4c"],
    ["mørkeblå", "#1f2b45"], ["lyseblå", "#a9c7e2"], ["blå", "#2f4f86"],
    ["mørkebrun", "#4a3426"], ["lysebrun", "#a88a6c"], ["lys brun", "#a88a6c"], ["naturbrun", "#b48b5c"], ["mahognibrun", "#5b2418"], ["brun", "#7a5a43"],
    ["mørkegrå", "#4a4a4c"], ["lysegrå", "#c9c9c7"], ["grå", "#8f8f8f"],
    ["pudderrosa", "#ecd2cf"], ["støvet rosa", "#c9a19b"], ["rosa", "#e7c2c4"],
    ["elfenben", "#efe7d6"], ["cremefarvet", "#efe5d0"], ["creme", "#efe5d0"], ["lysebeige", "#e8dcc6"], ["varm beige", "#d8c4a6"], ["beige", "#d9c7a8"],
    ["terracotta", "#b5603f"], ["bordeaux", "#5e1a24"], ["rød", "#a3161f"], ["gul", "#e8c547"], ["orange", "#d9772b"],
    ["guld", "#c9a443"], ["sølv", "#bfc0c2"], ["sort", "#1c1c1d"], ["hvid", "#f3f3f1"], ["transparent", "#ffffff"], ["natur", "#c8a77a"],
  ];
  function colourWord(text) {
    const t = String(text || "").toLowerCase();
    for (const [w, hex] of COLOUR_WORDS) if (t.includes(w)) return { word: w, hex };
    return null;
  }
  const isInsertPart = (p) => /skum|indsats|vat|pude|uden indsats|uden skum|mellemstykke/i.test(p);
  function surfaceOf(part) {
    const p = String(part || "").toLowerCase();
    const s = { kind: "board", finish: "matt", texture: null, pearl: false, metal: null, glitter: false, transparent: false };
    if (/kunstlæder|læder/.test(p)) s.kind = "leather";
    else if (/velour|flock/.test(p)) s.kind = "velour";
    else if (/træ/.test(p)) s.kind = "wood";
    else if (/plast/.test(p)) s.kind = "plastic";
    else if (/kraft/.test(p)) s.kind = "kraft";
    else if (/soft[- ]?touch/.test(p)) s.kind = "softtouch";
    if (/blank|lakeret|glossy|semi-blank/.test(p) && !/mat /.test(p.replace(/blank.*$/, ""))) s.finish = /semi-blank/.test(p) ? "satin" : "gloss";
    if (/^mat |\bmat\b/.test(p) && !/blank/.test(p)) s.finish = "matt";
    if (/linned/.test(p)) s.texture = "linen";
    else if (/strukt|tekstur/.test(p)) s.texture = "structured";
    if (/perlemor|pearl/.test(p)) s.pearl = true;
    if (/glitter/.test(p)) s.glitter = true;
    if (/transparent/.test(p)) s.transparent = true;
    if (/^guld |guld karton|^gold/.test(p)) s.metal = "gold";
    if (/^sølv |sølv karton|^silver/.test(p)) s.metal = "silver";
    const c = colourWord(p.replace(/med (guld|sølv)kant/, "").replace(/(guld|sølv)kant/, ""));
    s.colour = c ? c.hex : null;
    return s;
  }
  function materialOf(desc) {
    const raw = String(desc || "");
    const parts = raw.split("/").map((x) => x.trim()).filter(Boolean);
    const m = { outer: surfaceOf(parts[0] || raw), base: null, insert: null, ribbon: null, handle: null, rim: null };
    const rim = raw.match(/(guld|sølv)kant/i);
    if (rim) m.rim = rim[1].toLowerCase() === "guld" ? "gold" : "silver";
    for (const part of parts.slice(1)) {
      if (/satinbånd|bånd/i.test(part)) m.ribbon = { colour: (colourWord(part) || { hex: "#1c1c1d" }).hex };
      else if (/hank/i.test(part)) m.handle = { colour: (colourWord(part) || colourWord(parts[0]) || { hex: "#1c1c1d" }).hex };
      else if (isInsertPart(part)) m.insert = { ...surfaceOf(part), kind: /velour|flock/i.test(part) ? "velour" : /kunstlæder/i.test(part) ? "leather" : "foam" };
      else if (/plast|karton|træ|kunstlæder/i.test(part) && !m.base) m.base = surfaceOf(part);
      else if (/foldbart|design/i.test(part)) m.foldable = true;
    }
    return m;
  }

  // ---- the foils: the logo module's codes ----
  // The module (colorOptionsData) groups its foils as Metallisk, Blank and Mat, each with a code ("GOLD METALLIC",
  // "GOLD METAL-PLASTIC" on plastic boxes, "BLACK GLOSSY", "WHITE", "DEBOSSING WITHOUT FO" ...), a label in the
  // store's language and a hex_color. A metal's hex is far off the real foil (the module's own swatch photo is the
  // truth), so metals are drawn from the tones the Signup Lab measured on those swatch photos (p10, p50, p90) and
  // calibrated against Westpack's real gold prints; matt and gloss are drawn in the module's hex.
  const METAL_TONES = {
    gold: ["#936f18", "#c29d2a", "#e9d170"], silver: ["#8d8d8d", "#c0c0c0", "#eeeeee"], copper: ["#835536", "#b3744b", "#dd8f5c"],
    red: ["#7e0101", "#ac0101", "#d30102"], orange: ["#8e5502", "#c17403", "#ee8e03"], pink: ["#8d2a83", "#bf39b1", "#ec48dc"],
    purple: ["#74007d", "#9e01ac", "#c201d2"], blue: ["#01518d", "#016fc1", "#0288ed"], mint: ["#017d67", "#03aa8d", "#02d2ad"],
  };
  function foilOf(code, group, hex) {
    const c = String(code || "").toUpperCase();
    const g = String(group || "").toLowerCase();
    const first = c.split(/[\s-]+/)[0].toLowerCase();
    if (/DEBOSS/.test(c)) return { code, finish: "deboss", colour: null, hex: null };
    if (/TRANSPARANT|TRANSPARENT/.test(c)) return { code, finish: "clear", colour: "clear", hex: null };
    if (/METAL/.test(c) || /metal/.test(g)) {
      const key = METAL_TONES[first] ? first : "gold";
      return { code, finish: "metallic", colour: key, hex: METAL_TONES[key][1], tones: METAL_TONES[key] };
    }
    if (/GLOSS/.test(c) || /blank|gloss/.test(g) || c === "MINT GREEN") return { code, finish: "gloss", colour: first, hex: hex || "#161616" };
    return { code, finish: "matt", colour: first, hex: hex || "#141414" };
  }

  // ---- print size: the module's own limits ----
  // print = { face: [w, h], max: [w, h], rec } in mm, from the module's productDefaults for that cliché
  function fitLogo(aspect, print, minCliche) {
    // aspect = logo width / height. Start at the module's recommended width, never past the largest logo.
    const maxW = Math.min(print.max[0], print.max[1] * aspect);
    const minW = Number(minCliche) || 5;
    const rec = Number(print.rec) || maxW * 0.7;
    const width = Math.max(Math.min(rec, maxW), Math.min(minW, maxW));
    return { width, height: width / aspect, maxWidth: maxW, minWidth: Math.min(minW, maxW) };
  }
  function clampWidth(width, aspect, print, minCliche) {
    const f = fitLogo(aspect, print, minCliche);
    return Math.max(f.minWidth, Math.min(f.maxWidth, Number(width) || f.width));
  }
  // where the logo's centre may go: inside the print area, the logo kept whole
  function clampOffset(offset, size, print) {
    const hx = Math.max(0, (print.max[0] - size[0]) / 2), hy = Math.max(0, (print.max[1] - size[1]) / 2);
    return [Math.max(-hx, Math.min(hx, offset[0] || 0)), Math.max(-hy, Math.min(hy, offset[1] || 0))];
  }

  // ---- the preflight: what hot foil does to a logo ----
  // The site: hot-foil print, one colour only, no gradients, shadows or photos; Westpack's graphic designers check
  // every logo, redraw it free of charge if it would not print well, and send a digital proof before production
  // (knowledge/westpack-site/README.md). So the studio never refuses a logo: it shows the one-colour version that
  // will be printed and says where detail is at risk. The line and gap figures are common hot-foil guidance, not a
  // Westpack production rule, and the page says so.
  const GUIDE = { foil: { line: 0.3, gap: 0.4 }, deboss: { line: 0.5, gap: 0.5 } };
  // measure: { thinnestLinePx, smallestGapPx, widthPx, colours, gradientShare, hasPhoto } of the mask at print scale.
  // A name typed in the studio is set in its own typefaces at a size the module allows: no line or gap to warn about.
  function preflight(measure, widthMm, finish, opts = {}) {
    const out = [];
    if (opts.source === "text") return out;
    const mmPerPx = widthMm / Math.max(1, measure.widthPx || 1);
    const g = finish === "deboss" ? GUIDE.deboss : GUIDE.foil;
    if (measure.colours > 1) out.push({ id: "colours", level: "note", value: measure.colours });
    if (measure.gradientShare > 0.04) out.push({ id: "gradient", level: "warn", value: Math.round(measure.gradientShare * 100) });
    if (measure.thinnestLinePx != null) {
      const line = measure.thinnestLinePx * mmPerPx;
      if (line < g.line) out.push({ id: "line", level: "warn", value: Math.round(line * 100) / 100, guide: g.line });
    }
    if (measure.smallestGapPx != null) {
      const gap = measure.smallestGapPx * mmPerPx;
      if (gap < g.gap) out.push({ id: "gap", level: "warn", value: Math.round(gap * 100) / 100, guide: g.gap });
    }
    return out;
  }

  // ---- placements: where on the model a cliché goes ----
  const PLACEMENTS = {
    OUTSIDE_LID: { surface: "lidTop" },
    INSIDE_LID: { surface: "lidInside" },
    FRONTSIDE: { surface: "front" },
    BACKSIDE: { surface: "back" },
  };
  function surfaceFor(placement) {
    return (PLACEMENTS[placement] || PLACEMENTS.OUTSIDE_LID).surface;
  }

  const api = { SERIES, NAMED, offered, constructionOf, colourWord, surfaceOf, materialOf, METAL_TONES, foilOf, fitLogo, clampWidth, clampOffset, GUIDE, preflight, PLACEMENTS, surfaceFor };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WestpackLogoRules = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
