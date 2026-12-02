/**
 * The survey block fixed to English (sprog/en.html): survey.html with the line that picks the language from the store in
 * the address replaced by `var want = "en";`. For a page where the address does not name one of the four stores the
 * block knows, or wherever English should show whatever the store. survey.html stays the master: fix it there and run
 * this again; a test fails if sprog/en.html is not what this makes from the current survey.html.
 *
 *   node templates/new-customer-survey/sprog.js
 */
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "survey.html");
const OUT = path.join(__dirname, "sprog", "en.html");
const PICK = 'var want = store ? STORE_LANG[store] : (document.documentElement.lang || "en").slice(0, 2);';

function buildEnglish(html) {
  const parts = String(html).split(PICK);
  if (parts.length !== 2) throw new Error(`survey.html must hold the language line exactly once (found ${parts.length - 1}).`);
  return parts.join('var want = "en";');
}

if (require.main === module) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, buildEnglish(fs.readFileSync(SRC, "utf8")));
  console.log(`Wrote ${path.relative(process.cwd(), OUT)}`);
}

module.exports = { buildEnglish, PICK };
