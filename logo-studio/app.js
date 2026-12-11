// Logo studio - the page. Choose a jewellery box, gift box or carrier bag, its size and colour; type a name or bring a
// logo; choose where it goes and in which foil, and see it in 3D on a table. Every choice offered is one the store's
// own logo module offers for that product (logo-studio/data/catalogue.json, built from it), so what is shown can be
// produced. Ordering happens on the product page, in that module.
import "./rules.js";
import { createScene } from "./scene.js";
import { FONTS, loadFonts, textMask, readFile, imageMask } from "./print.js";

const R = globalThis.WestpackLogoRules;
const HERE = new URL(".", import.meta.url).href.replace(/\/$/, "");
const SITE = new URL("..", import.meta.url).href.replace(/\/$/, "");

const T = {
  title: "Se jeres logo på emballagen",
  intro: "Vælg æske, pose eller gaveæske, skriv jeres navn eller læg jeres logo ind, og se det i folie fra alle sider. Studiet bruger de samme mål, placeringer og folier som bestillingen, så det, du ser her, kan produceres.",
  step1: "Vælg emballage", step2: "Jeres logo", step3: "Trykket", step4: "Bestil",
  all: "Alle", boxes: "Smykkeæsker", gifts: "Gaveæsker", bags: "Bæreposer",
  size: "Størrelse", colour: "Farve",
  typeName: "Skriv navn", uploadLogo: "Upload logo", namePh: "Jeres firmanavn", font: "Skrifttype",
  drop: "Træk jeres logo hertil", dropOr: "eller klik og vælg en fil · PNG, JPG eller SVG", private: "Logoet bliver på din enhed og sendes ingen steder.",
  invert: "Byt om på logo og baggrund", another: "Vælg en anden fil", unreadable: "Filen kunne ikke læses. Prøv en PNG, JPG eller SVG.",
  placement: "Placering", foil: "Folie", logoSize: "Logostørrelse",
  limits: (max) => `maks. ${max}`,
  mapHint: "Træk logoet for at flytte det inden for trykfeltet (stiplet).", centre: "Centrér",
  groups: { Metallisk: "Metallisk", Blank: "Blank", Mat: "Mat" },
  notes: {
    colours: (n, foil) => `Logoet har ${n} farver. Foliepræg er én farve, så det hele trykkes i ${foil.toLowerCase()}.`,
    gradient: () => "Dele af logoet er bløde: farveovergange, skygger eller foto. Folie trykker kun skarpe flader, så her ser du den skarpe udgave.",
    line: (v, g) => `Den tyndeste streg er ca. ${fmt(v, 2)} mm i denne størrelse. Foliepræg kræver typisk mindst ${fmt(g, 1)} mm, så gør logoet større, eller lad vores grafikere se på det.`,
    gap: (v, g) => `Det mindste mellemrum er ca. ${fmt(v, 2)} mm. Under ${fmt(g, 1)} mm kan folien lukke det til.`,
    proof: "Vores grafikere tjekker hvert logo og retter det gratis, hvis det ikke kan trykkes pænt. I får en digital korrektur før produktion.",
    guide: "Stregtykkelserne er almindelige retningslinjer for foliepræg.",
  },
  product: "Vare", printed: "Tryk", logoPrint: "Logotryk", free: "Gratis", perPiece: (p) => `${fmt(p, 2)} kr. pr. stk. pr. tryk`,
  production: "Produktionstid", minQty: "Mindste antal", withLogo: (n) => `${n} stk. med logo`,
  priceAt: (n) => `pr. stk. ved ${n} stk.`, priceDown: (p, n) => `ned til ${fmt(p, 2)} kr. ved ${fmt(n, 0)} stk.`,
  cta: "Gå til varen og bestil", ctaNote: "På varesiden lægger I logoet i logomodulet og vælger den samme folie og placering.",
  save: "Gem billede", share: "Kopiér link", copied: "Link kopieret",
  sets: "Kulisse", open: "Åbn æsken", close: "Luk æsken", viewAngle: "Skråt", viewFront: "Forfra", viewTop: "Ovenfra",
  hint: "Træk for at dreje · rul for at zoome", loading: "Henter emballagen …",
  noWebgl: "Din browser kan ikke vise 3D. Prøv en nyere browser, eller se varerne på webshoppen.",
  construction: { lidbase: "Låg og bund", round: "Rund", hinged: "Med hængsel", book: "Magnetlåg", drawer: "Skuffe", bag: "Bærepose", tent: "Med satinbånd" },
  defaultName: "Dit navn",
};
const fmt = (v, d) => Number(v).toLocaleString("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d });

const ICON = {
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13h18v7H3z"/><path d="M4 13 7 4h13l-3 9"/></svg>',
  angle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3 21 8v8l-9 5-9-5V8z"/><path d="M12 13v8M12 13l9-5M12 13 3 8"/></svg>',
  front: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="6" width="16" height="12" rx="1"/></svg>',
  top: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="4" width="16" height="16" rx="1"/><circle cx="12" cy="12" r="2.5"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 21 19H3z"/><path d="M12 10v4M12 16.5v.5"/></svg>',
};
const SET_DOTS = { studio: "#ecebe8", marble: "linear-gradient(135deg,#f2f0ec,#c9c6c0)", linen: "#d9cfc0", oak: "#b08b62", slate: "#2d2e31" };

function el(tag, attrs = {}, kids = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(n.style, v);
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of [].concat(kids)) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
const pressed = (b) => (b ? "true" : "false");
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const imgUrl = (u, s = 240) => (u ? `${u}${u.includes("?") ? "&" : "?"}width=${s}&height=${s}` : "");

function categoryOf(fam) {
  if (fam.construction === "bag") return "bags";
  if (fam.name === "Monaco ECO" || /gaveæske/i.test(fam.name)) return "gifts";
  return "boxes";
}
function shortName(model) {
  const fam = model.family;
  let n = model.name;
  if (n.toLowerCase().startsWith(fam.toLowerCase())) n = n.slice(fam.length);
  n = n.replace(/^[\s,]+/, "");
  return n.charAt(0).toUpperCase() + n.slice(1);
}
function lightness(hex) {
  const h = String(hex || "#888888").replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// ---- state in the address, so a design can be shared (an uploaded logo is never put there) ----
function readHash() {
  try {
    const m = location.hash.match(/ls=([^&]+)/);
    return m ? JSON.parse(decodeURIComponent(escape(atob(m[1])))) : {};
  } catch { return {}; }
}
function writeHash(s) {
  const data = { f: s.family, m: s.modelId, s: s.sku, p: s.printKey, c: s.foil, t: s.mode === "text" ? s.text : undefined, n: s.font, w: Math.round(s.width * 10) / 10, o: s.offset.map((v) => Math.round(v * 10) / 10), k: s.set };
  const enc = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
  history.replaceState(null, "", `${location.pathname}${location.search}#ls=${enc}`);
}

async function main() {
  const host = document.getElementById("westpack-logo-studio") || document.querySelector("[data-westpack-logo-studio]");
  if (!host || host.dataset.ready) return;
  host.dataset.ready = "1";
  host.classList.add("wpls");
  host.innerHTML = "";

  // ---- skeleton ----
  const canvas = el("canvas", { "aria-label": "3D-visning af emballagen med jeres logo", role: "img" });
  const loading = el("div", { class: "ls-loading" }, T.loading);
  const badge = el("div", { class: "ls-badge" });
  const hint = el("div", { class: "ls-hint" }, T.hint);
  const sets = el("div", { class: "ls-sets", role: "group", "aria-label": T.sets });
  const tools = el("div", { class: "ls-tools" });
  const stage = el("div", { class: "ls-stage" }, [canvas, badge, tools, sets, hint, loading]);
  const panel = el("div", { class: "ls-panel" });
  host.append(el("div", { class: "ls-layout" }, [stage, panel]));

  let catalogue;
  try {
    catalogue = await (await fetch(`${HERE}/data/catalogue.json`, { mode: "cors" })).json();
  } catch {
    loading.textContent = "Emballagen kunne ikke hentes. Prøv igen om lidt.";
    return;
  }
  catalogue.models = catalogue.models.filter((m) => R.offered(m.name));
  const models = new Map(catalogue.models.map((m) => [m.id, m]));
  for (const f of catalogue.families) f.models = f.models.filter((id) => models.has(id));
  catalogue.families = catalogue.families.filter((f) => f.models.length);
  const foils = catalogue.foils;
  loadFonts(SITE);

  let scene;
  try {
    scene = createScene(canvas);
  } catch (e) {
    stage.replaceChildren(el("div", { class: "ls-nowebgl" }, T.noWebgl));
    scene = null;
  }

  // ---- state ----
  const h = readHash();
  const firstFamily = catalogue.families[0];
  const s = {
    category: "all",
    family: h.f && catalogue.families.find((f) => f.name === h.f) ? h.f : firstFamily.name,
    modelId: null, sku: null, printKey: null, foil: null,
    mode: "text", text: typeof h.t === "string" ? h.t : T.defaultName, font: FONTS[h.n] ? h.n : "classic",
    upload: null, invert: false,
    width: Number(h.w) || null, offset: Array.isArray(h.o) ? h.o : [0, 0], set: h.k || "studio",
    logo: null,
  };
  const fam = () => catalogue.families.find((f) => f.name === s.family);
  const model = () => models.get(s.modelId);
  const variant = () => model().variants.find((v) => v.sku === s.sku) || model().variants[0];
  const print = () => model().prints.find((p) => p.key === s.printKey) || model().prints[0];
  function pickModel(id, keep = {}) {
    const m = models.get(id) || models.get(fam().models[0]);
    s.modelId = m.id;
    const v = m.variants.find((x) => x.sku === keep.sku) || m.variants.find((x) => x.label === keep.label) || m.variants[0];
    s.sku = v.sku;
    const p = m.prints.find((x) => x.key === keep.printKey) || m.prints.find((x) => x.placement === keep.placement) || m.prints.find((x) => x.placement === "OUTSIDE_LID") || m.prints[0];
    s.printKey = p.key;
    if (!m.foils.includes(s.foil)) s.foil = m.foils.find((c) => /^GOLD/.test(c)) || m.foils[0];
  }
  {
    const f = fam();
    const id = h.m && f.models.includes(h.m) ? h.m : f.models[0];
    s.foil = h.c || null;
    pickModel(id, { sku: h.s, printKey: h.p });
  }

  // ---- the print ----
  async function makeLogo() {
    await loadFonts(SITE);
    if (s.mode === "upload" && s.upload) s.logo = imageMask(s.upload, { invert: s.invert });
    else s.logo = textMask(s.text || T.defaultName, s.font);
    fitWidth();
  }
  function fitWidth() {
    if (!s.logo) return;
    const p = print();
    const f = R.fitLogo(s.logo.aspect, p, model().minCliche);
    s.width = s.width ? R.clampWidth(s.width, s.logo.aspect, p, model().minCliche) : f.width;
    s.offset = R.clampOffset(s.offset, [s.width, s.width / s.logo.aspect], p);
  }
  function foilInfo(code) {
    const f = foils[code] || {};
    return { code, label: f.label || code, group: f.group || "", swatch: f.swatch, draw: R.foilOf(code, f.group, f.hex) };
  }
  function applyPrint(sweep) {
    if (!scene || !s.logo) return;
    const p = print();
    if (!s.width) fitWidth();
    scene.applyPrint({ mask: s.logo.mask, normal: s.logo.normal, size: [s.width, s.width / s.logo.aspect], offset: s.offset, placement: p.placement, foil: foilInfo(s.foil), surfaceHex: variant().colour || variant().outside });
    if (sweep) scene.sweep();
  }
  function applyProduct() {
    if (!scene) return;
    const m = model(), v = variant();
    if (!s.width) fitWidth();
    scene.setProduct(m, { ...v, outside: v.colour || v.outside, material: R.materialOf(v.desc) });
    applyPrint(false);
    const p = print();
    if (p.placement === "INSIDE_LID") { scene.setOpen(true); scene.frameCamera("open"); }
    else if (p.placement === "FRONTSIDE") scene.frameCamera("front");
    else if (p.placement === "BACKSIDE") scene.frameCamera("back");
    renderTools();
  }

  // ---- stage chrome ----
  function renderBadge() {
    const m = model(), v = variant();
    badge.replaceChildren(el("b", {}, m.family), el("span", {}, `${shortName(m)} · ${v.desc.split("/")[0].trim()}`));
    stage.classList.toggle("is-dark", s.set === "slate");
  }
  function renderSets() {
    sets.replaceChildren(...Object.entries(scene ? scene.sets : {}).map(([k, label]) => el("button", {
      type: "button", "aria-pressed": pressed(s.set === k),
      onclick: () => { s.set = k; scene.setSet(k); renderSets(); renderBadge(); writeHash(s); },
    }, [el("i", { style: { background: SET_DOTS[k] } }), label])));
  }
  function renderTools() {
    if (!scene) return;
    const openBtn = el("button", { class: "ls-tool", type: "button", title: scene.isOpen ? T.close : T.open, "aria-label": scene.isOpen ? T.close : T.open, "aria-pressed": pressed(scene.isOpen), html: ICON.open, hidden: !scene.openable,
      onclick: () => { scene.setOpen(!scene.isOpen); if (scene.isOpen) scene.frameCamera("open"); renderTools(); } });
    const view = (name, icon, label) => el("button", { class: "ls-tool", type: "button", title: label, "aria-label": label, html: icon, onclick: () => scene.frameCamera(name) });
    const save = el("button", { class: "ls-tool", type: "button", title: T.save, "aria-label": T.save, html: ICON.save, onclick: saveImage });
    tools.replaceChildren(openBtn, view("angle", ICON.angle, T.viewAngle), view("front", ICON.front, T.viewFront), view("top", ICON.top, T.viewTop), save);
  }
  function saveImage() {
    if (!scene) return;
    const a = el("a", { href: scene.snapshot(), download: `westpack-${model().family.toLowerCase().replace(/\s+/g, "-")}-logo.jpg` });
    document.body.append(a);
    a.click();
    a.remove();
  }

  // ---- panel ----
  const secProduct = el("section", { class: "ls-card", "aria-labelledby": "ls-s1" });
  const secLogo = el("section", { class: "ls-card", "aria-labelledby": "ls-s2" });
  const secPrint = el("section", { class: "ls-card", "aria-labelledby": "ls-s3" });
  const secOrder = el("section", { class: "ls-card", "aria-labelledby": "ls-s4" });
  panel.append(
    el("div", { class: "ls-intro" }, [el("div", { class: "ls-h", role: "heading", "aria-level": "1" }, T.title), el("p", {}, T.intro)]),
    secProduct, secLogo, secPrint, secOrder,
  );
  const stepHead = (n, id, title, aside) => el("div", { class: "ls-step" }, [el("span", { class: "ls-n" }, String(n)), el("div", { class: "ls-h", role: "heading", "aria-level": "2", id }, title), aside ? el("small", {}, aside) : null]);

  function renderProduct() {
    const m = model(), v = variant();
    const filter = el("div", { class: "ls-filter", role: "group" }, ["all", "boxes", "gifts", "bags"].map((k) => el("button", {
      type: "button", "aria-pressed": pressed(s.category === k), onclick: () => { s.category = k; renderProduct(); },
    }, T[k])));
    const list = catalogue.families.filter((f) => s.category === "all" || categoryOf(f) === s.category);
    const strip = el("div", { class: "ls-families" }, list.map((f) => {
      const fm = models.get(f.models[0]);
      const fv = fm.variants[0];
      return el("button", { class: "ls-family", type: "button", "aria-pressed": pressed(f.name === s.family), title: f.name,
        onclick: () => { if (f.name === s.family) return; s.family = f.name; s.allSizes = false; pickModel(f.models[0], { label: variant().label, placement: print().placement }); s.width = null; s.offset = [0, 0]; fitWidth(); applyProduct(); renderAll(); },
      }, [el("img", { src: imgUrl(fv.image), alt: "", loading: "lazy", width: 100, height: 100 }), el("b", {}, f.name), el("small", {}, T.construction[f.construction] || "")]);
    }));
    const all = fam().models;
    const shown = s.allSizes || all.length <= 9 ? all : all.slice(0, 8).concat(all.indexOf(s.modelId) >= 8 ? [s.modelId] : []);
    const sizes = el("div", { class: "ls-chips" }, shown.map((id) => {
      const mm = models.get(id);
      return el("button", { class: "ls-chip", type: "button", "aria-pressed": pressed(id === s.modelId),
        onclick: () => { pickModel(id, { label: variant().label, placement: print().placement }); fitWidth(); applyProduct(); renderAll(); },
      }, [shortName(mm), el("small", {}, `${mm.dims.join(" × ")} mm`)]);
    }));
    const swatches = el("div", { class: "ls-swatches" }, m.variants.map((x) => el("button", {
      class: "ls-swatch", type: "button", title: x.desc, "aria-label": x.desc, "aria-pressed": pressed(x.sku === s.sku),
      onclick: () => { s.sku = x.sku; applyProduct(); renderAll(); },
    }, el("span", { style: { backgroundColor: x.colour || x.outside || "#999" } }))));
    secProduct.replaceChildren(
      stepHead(1, "ls-s1", T.step1),
      filter, strip,
      el("div", { class: "ls-label" }, [T.size, el("span", {}, `${m.dims.join(" × ")} mm`)]), sizes,
      shown.length < all.length ? el("button", { class: "ls-link ls-more", type: "button", onclick: () => { s.allSizes = true; renderProduct(); } }, `Vis alle ${all.length} størrelser`) : null,
      el("div", { class: "ls-label" }, [T.colour, el("span", {}, v.desc)]), swatches,
    );
    const sel = strip.querySelector('[aria-pressed="true"]');
    if (sel) requestAnimationFrame(() => { strip.scrollLeft = Math.max(0, sel.offsetLeft - 8 - strip.offsetLeft); });
  }

  const refreshLogo = debounce(async () => { await makeLogo(); applyPrint(false); renderPrint(); renderOrder(); writeHash(s); }, 140);
  function renderLogo() {
    const seg = el("div", { class: "ls-seg", role: "group" }, [
      el("button", { type: "button", "aria-pressed": pressed(s.mode === "text"), onclick: async () => { s.mode = "text"; await makeLogo(); applyPrint(true); renderAll(); } }, T.typeName),
      el("button", { type: "button", "aria-pressed": pressed(s.mode === "upload"), onclick: async () => { s.mode = "upload"; if (s.upload) { await makeLogo(); applyPrint(true); } renderAll(); } }, T.uploadLogo),
    ]);
    const body = [];
    if (s.mode === "text") {
      const input = el("input", { class: "ls-input", type: "text", value: s.text, maxlength: 40, placeholder: T.namePh, "aria-label": T.namePh, autocomplete: "organization", style: { marginTop: "10px" } });
      input.addEventListener("input", () => { s.text = input.value; refreshLogo(); });
      body.push(input);
      body.push(el("div", { class: "ls-label" }, T.font));
      body.push(el("div", { class: "ls-fonts", role: "group" }, Object.entries(FONTS).map(([k, f]) => el("button", {
        class: "ls-font", type: "button", "aria-pressed": pressed(s.font === k), onclick: async () => { s.font = k; await makeLogo(); applyPrint(true); renderLogo(); renderPrint(); renderOrder(); writeHash(s); },
      }, [el("b", { style: { fontFamily: `"${f.family}", serif`, fontWeight: f.weight } }, f.upper ? "Aa" : "Aa"), el("small", {}, f.label)]))));
    } else {
      const file = el("input", { type: "file", accept: "image/png,image/jpeg,image/svg+xml,image/webp", hidden: true });
      const err = el("div", { class: "ls-note is-warn", hidden: true }, [el("span", { html: ICON.warn }), el("span", {}, T.unreadable)]);
      const take = async (f) => {
        if (!f) return;
        try { s.upload = await readFile(f); s.invert = false; s.width = null; s.offset = [0, 0]; await makeLogo(); applyPrint(true); renderAll(); }
        catch { err.hidden = false; }
      };
      file.addEventListener("change", () => take(file.files[0]));
      if (!s.upload) {
        const drop = el("button", { class: "ls-drop", type: "button", onclick: () => file.click() }, [el("b", {}, T.drop), el("small", {}, T.dropOr), el("small", {}, T.private)]);
        drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
        drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
        drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); take(e.dataTransfer.files[0]); });
        body.push(el("div", { style: { marginTop: "10px" } }, drop));
      } else {
        const prev = el("div", { class: "ls-mask" });
        if (s.logo) { const c = document.createElement("canvas"); c.width = s.logo.mask.width; c.height = s.logo.mask.height; c.getContext("2d").drawImage(s.logo.mask, 0, 0); prev.append(c); }
        body.push(el("div", { class: "ls-upload-row" }, [prev, el("div", {}, [
          el("button", { class: "ls-link", type: "button", onclick: async () => { s.invert = !s.invert; s.width = null; await makeLogo(); applyPrint(true); renderAll(); } }, T.invert),
          el("br"),
          el("button", { class: "ls-link", type: "button", onclick: () => file.click() }, T.another),
          el("p", { class: "ls-fine", style: { marginTop: "6px" } }, T.private),
        ])]));
      }
      body.push(file, err);
    }
    secLogo.replaceChildren(stepHead(2, "ls-s2", T.step2), seg, ...body);
  }

  function renderPrint() {
    const m = model(), p = print();
    const prints = m.prints.length ? el("div", {}, [el("div", { class: "ls-label" }, T.placement), el("div", { class: "ls-chips" }, m.prints.map((x) => el("button", {
      class: "ls-chip", type: "button", "aria-pressed": pressed(x.key === s.printKey),
      onclick: () => {
        s.printKey = x.key; s.width = null; s.offset = [0, 0]; fitWidth(); applyPrint(true);
        if (scene) {
          if (x.placement === "INSIDE_LID") { scene.setOpen(true); scene.frameCamera("open"); }
          else { scene.setOpen(false); scene.frameCamera(x.placement === "FRONTSIDE" ? "front" : x.placement === "BACKSIDE" ? "back" : "angle"); }
          renderTools();
        }
        renderPrint(); renderOrder(); writeHash(s);
      },
    }, [x.label, el("small", {}, `maks. ${x.max[0]} × ${x.max[1]} mm`)])))]) : null;

    // foils, grouped as the module groups them
    const chosen = foilInfo(s.foil);
    const groups = {};
    for (const code of m.foils) { const g = (foils[code] || {}).group || ""; (groups[g] = groups[g] || []).push(code); }
    const foilEl = el("div", { class: "ls-foils" }, Object.entries(groups).map(([g, codes]) => el("div", {}, [
      el("div", { class: "ls-foilgroup" }, T.groups[g] || g),
      el("div", { class: "ls-foilrow" }, codes.map((code) => {
        const f = foils[code] || {};
        return el("button", { class: "ls-coin", type: "button", title: `${f.label} · ${g}`, "aria-label": `${f.label}, ${g}`, "aria-pressed": pressed(code === s.foil),
          onclick: () => { s.foil = code; applyPrint(true); renderPrint(); renderOrder(); writeHash(s); },
        }, el("span", { style: { backgroundColor: f.hex || "#bbb", backgroundImage: f.swatch ? `url("${f.swatch}")` : "none" } }));
      })),
    ])));

    // size and position
    const logo = s.logo;
    const fit = logo ? R.fitLogo(logo.aspect, p, m.minCliche) : null;
    const hMm = logo ? s.width / logo.aspect : 0;
    const readout = el("div", { class: "ls-mm" }, logo ? `${fmt(s.width, 0)} × ${fmt(hMm, 0)} mm` : "");
    const range = el("input", { class: "ls-range", type: "range", min: fit ? Math.floor(fit.minWidth) : 5, max: fit ? Math.floor(fit.maxWidth) : 70, step: 1, value: Math.round(s.width || 0), "aria-label": T.logoSize });
    range.addEventListener("input", () => {
      s.width = R.clampWidth(Number(range.value), logo.aspect, p, m.minCliche);
      s.offset = R.clampOffset(s.offset, [s.width, s.width / logo.aspect], p);
      readout.textContent = `${fmt(s.width, 0)} × ${fmt(s.width / logo.aspect, 0)} mm`;
      applyPrint(false); drawMap(); renderNotes(); renderOrder();
    });
    range.addEventListener("change", () => writeHash(s));

    // the print face as a small map: the face, the print area (dashed) and the logo, which can be dragged
    const map = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    map.setAttribute("viewBox", `0 0 ${p.face[0]} ${p.face[1]}`);
    map.setAttribute("role", "img");
    map.setAttribute("aria-label", T.mapHint);
    function drawMap() {
      const [fw, fh] = p.face, [mw, mh] = p.max;
      const surface = variant().colour || variant().outside || p.surface || "#333333";
      const ink = lightness(surface) > 0.55 ? "#1b1b1a" : "#ffffff";
      let image = "";
      if (logo) {
        const c = document.createElement("canvas");
        c.width = Math.min(600, logo.mask.width); c.height = Math.round(c.width / logo.aspect);
        const ctx = c.getContext("2d");
        ctx.drawImage(logo.mask, 0, 0, c.width, c.height);
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = chosen.draw.finish === "deboss" || chosen.draw.finish === "clear" ? ink : chosen.draw.hex || "#c29d2a";
        ctx.fillRect(0, 0, c.width, c.height);
        const w = s.width, hh = s.width / logo.aspect;
        image = `<image href="${c.toDataURL()}" x="${fw / 2 + s.offset[0] - w / 2}" y="${fh / 2 + s.offset[1] - hh / 2}" width="${w}" height="${hh}" preserveAspectRatio="none"/>`;
      }
      map.innerHTML = `<rect width="${fw}" height="${fh}" rx="${Math.min(fw, fh) * 0.04}" fill="${surface}"/><rect x="${(fw - mw) / 2}" y="${(fh - mh) / 2}" width="${mw}" height="${mh}" fill="none" stroke="${ink}" stroke-opacity="0.55" stroke-width="${Math.max(0.4, fw / 180)}" stroke-dasharray="${fw / 60} ${fw / 80}"/>${image}`;
    }
    drawMap();
    if (!m.lock) {
      let drag = null;
      map.addEventListener("pointerdown", (e) => {
        if (!logo) return;
        map.setPointerCapture(e.pointerId);
        const r = map.getBoundingClientRect();
        drag = { x: e.clientX, y: e.clientY, k: p.face[0] / r.width, o: s.offset.slice() };
      });
      map.addEventListener("pointermove", (e) => {
        if (!drag) return;
        s.offset = R.clampOffset([drag.o[0] + (e.clientX - drag.x) * drag.k, drag.o[1] + (e.clientY - drag.y) * drag.k], [s.width, s.width / logo.aspect], p);
        drawMap(); applyPrint(false);
      });
      map.addEventListener("pointerup", () => { drag = null; writeHash(s); });
    }
    const notes = el("div", { class: "ls-notes", "aria-live": "polite" });
    function renderNotes() {
      if (!logo) { notes.replaceChildren(); return; }
      const issues = R.preflight(logo.measure, s.width, chosen.draw.finish);
      const list = issues.map((i) => el("div", { class: `ls-note${i.level === "warn" ? " is-warn" : ""}` }, [el("span", { html: i.level === "warn" ? ICON.warn : ICON.info }),
        el("span", {}, i.id === "colours" ? T.notes.colours(i.value, chosen.label) : i.id === "gradient" ? T.notes.gradient() : i.id === "line" ? `${T.notes.line(i.value, i.guide)}` : T.notes.gap(i.value, i.guide))]));
      list.push(el("div", { class: "ls-note" }, [el("span", { html: ICON.info }), el("span", {}, issues.some((i) => i.id === "line" || i.id === "gap") ? `${T.notes.proof} ${T.notes.guide}` : T.notes.proof)]));
      notes.replaceChildren(...list);
    }
    renderNotes();

    secPrint.replaceChildren(
      stepHead(3, "ls-s3", T.step3),
      prints,
      el("div", { class: "ls-label" }, [T.foil, el("span", {}, `${chosen.label} · ${T.groups[chosen.group] || chosen.group}`)]), foilEl,
      el("div", { class: "ls-label" }, [T.logoSize, el("span", {}, T.limits(`${p.max[0]} × ${p.max[1]} mm`, m.minCliche))]),
      el("div", { class: "ls-size" }, [range, readout]),
      el("div", { class: "ls-map" }, [map, el("div", {}, [el("p", {}, T.mapHint), m.lock ? null : el("button", { class: "ls-link", type: "button", onclick: () => { s.offset = [0, 0]; drawMap(); applyPrint(false); writeHash(s); } }, T.centre)])]),
      notes,
    );
  }

  function renderOrder() {
    const m = model(), v = variant(), p = print(), f = foilInfo(s.foil);
    const tiers = m.tiers || [];
    const first = tiers[0], last = tiers[tiers.length - 1];
    const freePrint = (m.freePrints || 0) >= 1;
    const rows = [
      [T.product, `${m.family} · ${shortName(m)}`],
      [T.colour, v.desc],
      [T.printed, `${f.label} (${(T.groups[f.group] || f.group).toLowerCase()}), ${p.label.toLowerCase()}`],
      [T.logoSize, s.logo ? `${fmt(s.width, 0)} × ${fmt(s.width / s.logo.aspect, 0)} mm` : "–"],
      [T.logoPrint, freePrint ? T.free : p.price != null ? T.perPiece(p.price) : "–"],
      m.delivery && m.delivery.newLogo ? [T.production, `${m.delivery.newLogo.replace(" - ", "–")} med nyt logo`] : null,
      m.startQty ? [T.minQty, T.withLogo(m.startQty)] : null,
    ].filter(Boolean);
    const price = first ? el("div", { class: "ls-price" }, [el("b", {}, `${fmt(first[1], 2)} kr.`), el("span", {}, T.priceAt(first[0])), last && last !== first ? el("small", {}, T.priceDown(last[1], last[0]).replace(/^./, (c) => c.toUpperCase())) : null]) : null;
    const share = el("button", { type: "button", onclick: async () => { writeHash(s); try { await navigator.clipboard.writeText(location.href); share.textContent = T.copied; setTimeout(() => { share.textContent = T.share; }, 1800); } catch { /* the address bar holds it */ } } }, T.share);
    secOrder.replaceChildren(
      stepHead(4, "ls-s4", T.step4),
      el("dl", { class: "ls-sum" }, rows.flatMap(([k, val]) => [el("dt", {}, k), el("dd", {}, val)])),
      price,
      el("a", { class: "ls-cta", href: v.url, target: location.hostname.endsWith("westpack.com") ? null : "_blank", rel: "noopener" }, T.cta),
      el("p", { class: "ls-fine" }, T.ctaNote),
      el("div", { class: "ls-secondary" }, [el("button", { type: "button", onclick: saveImage }, T.save), share]),
    );
  }

  function renderAll() { renderBadge(); renderProduct(); renderLogo(); renderPrint(); renderOrder(); writeHash(s); }

  // ---- start ----
  await makeLogo();
  if (scene) {
    scene.setSet(s.set);
    applyProduct();
    renderSets();
    renderTools();
    setTimeout(() => scene.sweep(), 600);
    canvas.addEventListener("pointerdown", () => hint.classList.add("is-gone"), { once: true });
    setTimeout(() => hint.classList.add("is-gone"), 5000);
  }
  renderAll();
  loading.classList.add("is-gone");
  // for checks: the scene and state, never used by the page itself
  window.__wpls = { scene, state: s, catalogue, rerender: renderAll, applyProduct, makeLogo, applyPrint, pickModel, models };
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", main);
else main();
