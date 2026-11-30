/**
 * Downloads the Signup Lab typefaces once and self-hosts them in signup/assets/fonts/, with a fonts.css of
 * @font-face rules. Loading them from Google's servers at runtime would hand every visitor's IP address to
 * Google, which a German court found unlawful without consent (LG München I, 3 O 17493/20, 2022).
 *
 * Fraunces (display), Jost (the clean lettering in the logo studio) and Pinyon Script (its script lettering) are
 * all under the SIL Open Font License. Only the latin and latin-ext subsets are kept: every store language,
 * Polish, Czech, Slovak, Hungarian and Romanian included, is covered by them.
 *
 * Inter is the store's own typeface (the web shop is set in it), and the New Year sale card is set in it too (2026-11-30,
 * the user: "Vi skal sikre os at vi bruge samme skriftype"). It is not fetched from Google: the files are the store's
 * own (westpack.com's theme, read off its stylesheet), so the card is in exactly the shop's Inter wherever it runs. On
 * the store the card asks for "Inter" first and gets the store's copy; this "WPS Inter" is what the preview and any
 * page without the store's fonts fall back to. The store's Inter is a variable font, weights 400-700 only - never ask
 * it for 800. Latin and latin-ext, as for the others.
 *
 * Usage: node tools/signup/fetch-fonts.js            (everything)
 *        node tools/signup/fetch-fonts.js --inter    (only the store's Inter, replacing its block in fonts.css)
 */
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "..", "..", "signup", "assets", "fonts");
const FAMILIES = [
  "Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400",
  "Jost:wght@400..600",
  "Pinyon+Script",
];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const STORE = "https://www.westpack.com/dkk_dk_den/";
const INTER_START = "/* The store's own Inter */";

// The store's Inter: its stylesheet is found on its home page, its @font-face rules for Inter read from it, and the
// latin and latin-ext files downloaded from the store as they are.
async function storeInter() {
  const headers = { "user-agent": UA, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };
  const html = await (await fetch(STORE, { headers })).text();
  const sheets = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((m) => m[1]);
  let out = INTER_START + "\n";
  for (const href of sheets) {
    const css = await (await fetch(href, { headers })).text();
    const faces = [...css.matchAll(/@font-face\{[^}]*font-family:\s*"?Inter"?[^}]*\}/g)].map((m) => m[0]);
    if (!faces.length) continue;
    for (const face of faces) {
      const src = (face.match(/url\(["']?([^"')]+inter-(latin(?:-ext)?)\.woff2)["']?\)/) || []);
      if (!src[1]) continue;
      const subset = src[2];
      const name = `inter-store-${subset}.woff2`;
      const dest = path.join(OUT, name);
      fs.writeFileSync(dest, Buffer.from(await (await fetch(new URL(src[1], href).href, { headers })).arrayBuffer()));
      const weight = (face.match(/font-weight:\s*([\d ]+)/) || [, "400 700"])[1].trim();
      const range = (face.match(/unicode-range:\s*([^;}]+)/) || [])[1];
      out += `@font-face{font-family:"WPS Inter";font-style:normal;font-weight:${weight};font-display:swap;src:url("${name}") format("woff2");${range ? `unicode-range:${range.trim()};` : ""}}\n`;
      console.log(`${name} ${Math.round(fs.statSync(dest).size / 1024)}KB (${weight})`);
    }
    return out;
  }
  throw new Error("the store's Inter was not found in its stylesheets");
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  if (process.argv.includes("--inter")) {
    const file = path.join(OUT, "fonts.css");
    const old = fs.readFileSync(file, "utf8");
    const at = old.indexOf(INTER_START);
    fs.writeFileSync(file, (at < 0 ? old : old.slice(0, at)) + await storeInter());
    return;
  }
  const css = await (await fetch(`https://fonts.googleapis.com/css2?${FAMILIES.map((f) => `family=${f}`).join("&")}&display=swap`, { headers: { "user-agent": UA } })).text();
  const blocks = css.split("/*").slice(1).map((b) => ({ subset: b.slice(0, b.indexOf("*/")).trim(), body: b.slice(b.indexOf("*/") + 2) }));
  const keep = blocks.filter((b) => b.subset === "latin" || b.subset === "latin-ext");
  let out = "/* Self-hosted, SIL Open Font License. Built by tools/signup/fetch-fonts.js. */\n";
  for (const b of keep) {
    const family = b.body.match(/font-family: '([^']+)'/)[1];
    const style = b.body.match(/font-style: (\w+)/)[1];
    const weight = b.body.match(/font-weight: ([\d ]+)/)[1].trim();
    const src = b.body.match(/url\((https:[^)]+)\)/)[1];
    const range = b.body.match(/unicode-range: ([^;]+);/)[1];
    const name = `${family.toLowerCase().replace(/\s+/g, "-")}-${style}-${weight.replace(/\s+/g, "_")}-${b.subset}.woff2`;
    const dest = path.join(OUT, name);
    if (!fs.existsSync(dest)) fs.writeFileSync(dest, Buffer.from(await (await fetch(src)).arrayBuffer()));
    out += `@font-face{font-family:"WPS ${family}";font-style:${style};font-weight:${weight};font-display:swap;src:url("${name}") format("woff2");unicode-range:${range};}\n`;
    console.log(`${name} ${Math.round(fs.statSync(dest).size / 1024)}KB`);
  }
  out += await storeInter();
  fs.writeFileSync(path.join(OUT, "fonts.css"), out);
})().catch((e) => { console.error(e.message); process.exit(1); });
