// The new-customer survey: customers with a first webshop order and no second one (server/survey/new-customer-survey.js,
// templates/new-customer-survey/survey.html, api/survey.js with survey=new-customer-2026, the "New customers" switch in
// src/customer-survey.js). The owner's final content of 2026-12-02: three questions in the customer's own words and two
// optional taps - "det giver så ærlige og komplette svar". The same page goes to ~200 repeat buyers ("genkoeb"), whose
// link carries &g=2 and who are asked question 1 differently.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const survey = require("../server/survey/new-customer-survey");
const lapsed = require("../server/survey/customer-survey");
const DIR = path.join(ROOT, "templates", "new-customer-survey");
const readBlock = () => fs.readFileSync(path.join(DIR, "survey.html"), "utf8");
const strOf = (html) => Function(`return ${html.match(/var STR = (\{[\s\S]*?\n  \});/)[1]}`)();
// The block's own reading of the link (the code and which question 1), run on a given hash and query string.
function readLink(html, hash, kept = {}, search = "") {
  const src = html.slice(html.indexOf("  var link = (function () {"), html.indexOf("  var sid = mem.get("));
  const mem = { get: (k) => kept[k] || "", set: (k, v) => { kept[k] = v; } };
  return new Function("location", "mem", `${src} return { token: token, variant: variant };`)({ hash, search }, mem);
}

const ok = (extra = {}) => Object.assign({
  k: "ab12cd34", sid: "visit0001aa", seq: 3, store: "dkk_dk_den", lang: "da",
  since: "Ja, hos en lokal leverandør", easier: "En genbestillingsknap", use: "Vi er guldsmed med egen butik", lasts: "3_6m", find: "google", step: 6, ms: 9000,
}, extra);

test("a valid answer keeps only known fields", () => {
  const { record } = survey.sanitizeSubmission(ok({ evil: "<script>", email: "a@b.dk", reason: "price", need: "not_yet", why_elsewhere: ["price"] }), { now: Date.parse("2026-12-02T10:00:00Z") });
  assert.equal(record.survey, "new-customer-2026");
  assert.equal(record.at, "2026-12-02T10:00:00.000Z");
  assert.deepEqual(
    [record.token, record.sid, record.seq, record.store, record.lang, record.since, record.easier, record.use, record.lasts, record.find, record.step],
    ["ab12cd34", "visit0001aa", 3, "dkk_dk_den", "da", "Ja, hos en lokal leverandør", "En genbestillingsknap", "Vi er guldsmed med egen butik", "3_6m", "google", 6],
  );
  assert.equal(record.variant, "new", "no variant sent is the first variant");
  // the earlier versions' lists are gone, and nothing else a client sends is kept
  for (const key of ["evil", "email", "reason", "need", "why_elsewhere"]) assert.equal(record[key], undefined, key);
});

test("three written questions and two optional taps, with the lists the owner gave", () => {
  assert.deepEqual(survey.WRITTEN.map((w) => [w.id, w.key, w.max]), [["since", "q1", 1500], ["easier", "q2", 1500], ["use", "q3", 1500]]);
  assert.deepEqual(survey.QUESTIONS.map((q) => [q.id, q.key, q.options.map((o) => o.id)]), [
    ["lasts", "q4", ["lt3m", "3_6m", "6_12m", "gt12m"]],
    ["find", "q5", ["google", "direct", "mail_link", "contact", "dont_know"]],
  ]);
  assert.equal(survey.SENT_STEP, 6);
});

test("an answer needs words in at least one written field; the taps are optional and closed lists", () => {
  const base = { k: "ab12cd34", sid: "visit0001aa", ms: 9000 };
  const sub = (extra) => survey.sanitizeSubmission(Object.assign({}, base, extra));
  assert.ok(sub({}).error);
  assert.ok(sub({ lasts: "3_6m", find: "google" }).error, "taps alone are not an answer");
  assert.ok(sub({ since: "ok", easier: " \n ", use: "ja" }).error, "two letters are not words");
  assert.equal(sub({ since: "Fint", step: 1 }).record.since, "Fint");
  assert.equal(sub({ easier: "Gratis fragt" }).record.easier, "Gratis fragt", "the second field alone is an answer");
  const third = sub({ use: "Webshop med ringe" }).record;
  assert.deepEqual([third.use, third.since, third.easier, third.lasts, third.find], ["Webshop med ringe", "", "", "", ""], "the third alone too, with both taps skipped");
  for (const [field, value] of [["find", "bing"], ["find", 3], ["find", ["google"]], ["find", "Google"], ["lasts", "lt1m"], ["lasts", "forever"], ["lasts", ["3_6m"]]]) {
    assert.ok(survey.sanitizeSubmission(ok({ [field]: value })).error, `${field}=${JSON.stringify(value)}`);
  }
  assert.equal(survey.sanitizeSubmission(ok({ find: "" })).record.find, "");
  assert.equal(survey.sanitizeSubmission(ok({ lasts: null })).record.lasts, "");
  // partial progress keeps its step; anything else reads as sent
  assert.equal(survey.sanitizeSubmission(ok({ step: 3 })).record.step, 3);
  assert.equal(survey.sanitizeSubmission(ok({ step: 9 })).record.step, survey.SENT_STEP);
  assert.equal(survey.sanitizeSubmission(ok({ step: 1.5 })).record.step, survey.SENT_STEP);
  assert.equal(survey.sanitizeSubmission(ok({ seq: -1 })).record.seq, null);
  assert.equal(survey.sanitizeSubmission(ok({ seq: "x" })).record.seq, null);
});

test("the test token, bad tokens, visits, stores and languages", () => {
  const t = survey.sanitizeSubmission(ok({ k: "test" })).record;
  assert.equal(t.test, true);
  assert.equal(t.token, null);
  assert.equal(survey.sanitizeSubmission(ok({ k: "TeSt" })).record.test, true);
  assert.equal(survey.sanitizeSubmission(ok({ k: "../../x" })).record.token, null);
  assert.equal(survey.sanitizeSubmission(ok({ k: "AB12CD34" })).record.token, "ab12cd34");
  assert.equal(survey.sanitizeSubmission(ok({ sid: "no!" })).record.sid, null);
  assert.equal(survey.sanitizeSubmission(ok({ store: "dkk_dk_den/../x" })).record.store, "");
  assert.equal(survey.sanitizeSubmission(ok({ lang: "<da>" })).record.lang, "");
});

test("bots are swallowed, not refused; texts are capped and cleaned", () => {
  assert.equal(survey.sanitizeSubmission(ok({ hp: "http://spam" })).drop, "honeypot");
  assert.equal(survey.sanitizeSubmission(ok({ ms: 300 })).drop, "too_fast");
  assert.equal(survey.MIN_FILL_MS, lapsed.MIN_FILL_MS, "the same guard as the lapsed survey");
  const r = survey.sanitizeSubmission(ok({ since: "a\u0000b" + "x".repeat(3000), easier: "y".repeat(2000), use: "z".repeat(1600) })).record;
  assert.equal(r.since.includes("\u0000"), false);
  assert.deepEqual([r.since.length, r.easier.length, r.use.length], [1500, 1500, 1500]);
  assert.equal(survey.sanitizeSubmission(ok({ use: "smykker \u{1F600}, æøå" })).record.use, "smykker \u{1F600}, æøå");
  assert.ok(survey.sanitizeSubmission("nope").error);
  assert.ok(survey.sanitizeSubmission([]).error);
});

test("the recipient list: known fields only, closed tracks and groups, the page's link form, no e-mail anywhere", () => {
  const { recipients } = survey.sanitizeRecipients([
    {
      token: "ab12cd34", firma: "Guld & Co", kontakt: "Mette", land: "Danmark", marked: "DK", store: "dkk_dk_den", lang: "da",
      foersteKoeb: "2026-03-14", spor: "Smykkeæsker med logo", foersteKoebKr: "4312.5", gruppe: "send", debitor: " 7141499 ", debitorKilde: "ordre",
      link: "https://www.westpack.com/dkk_dk_den/new-customer-survey-2026#k=ab12cd34", email: "mette@guld.dk", telefon: "+45 1234",
    },
    { token: "AB12CD34", firma: "dup" },
    { token: "bad token" },
    { token: "cd34ef56", kontakt: "info@shop.example", spor: "Smykker", gruppe: "maybe", foersteKoeb: "14/03/2026", foersteKoebKr: "", store: "eur_eu_ger",
      link: "https://www.westpack.com/eur_eu_ger/new-customer-survey-2026#k=cd34ef56" },
    // the lapsed survey's page, another customer's code, another host: none is this survey's link
    { token: "ef56ab12", gruppe: "kontrol", link: "https://www.westpack.com/gbp_uk_eng/customer-survey-2026#k=ef56ab12" },
    { token: "ab34cd56", link: "https://www.westpack.com/gbp_uk_eng/new-customer-survey-2026#k=zz99yy88" },
    { token: "cd56ef78", link: "https://evil.example/usd_us_eng/new-customer-survey-2026#k=cd56ef78" },
  ]);
  assert.equal(recipients.length, 5, "a duplicate token and a bad one are left out");
  const a = recipients[0];
  assert.deepEqual(Object.keys(a).sort(), ["andetKoeb", "debitor", "debitorKilde", "firma", "foersteKoeb", "foersteKoebKr", "gruppe", "kontakt", "land", "lang", "link", "marked", "spor", "store", "token"]);
  assert.deepEqual(
    [a.firma, a.kontakt, a.marked, a.store, a.foersteKoeb, a.spor, a.foersteKoebKr, a.gruppe, a.debitor, a.debitorKilde, a.link],
    ["Guld & Co", "Mette", "DK", "dkk_dk_den", "2026-03-14", "Smykkeæsker med logo", 4312.5, "send", "7141499", "ordre", "https://www.westpack.com/dkk_dk_den/new-customer-survey-2026#k=ab12cd34"],
  );
  const b = recipients[1];
  assert.deepEqual([b.kontakt, b.spor, b.gruppe, b.foersteKoeb, b.foersteKoebKr, b.store, b.link], ["", "", "", "", null, "", ""], "an address in a name field, and a store the page is not made in, are left blank");
  assert.deepEqual(recipients.slice(2).map((r) => r.link), ["", "", ""]);
  assert.equal(recipients[2].gruppe, "kontrol");
  assert.equal(JSON.stringify(recipients).includes("@"), false, "no e-mail address reaches the store");
  assert.deepEqual(survey.TRACKS, ["Smykkeæsker med logo", "Smykkeæsker uden logo", "Poser/gaveæsker med logo", "Poser/gaveæsker uden logo", "Andet"]);
  assert.ok(survey.sanitizeRecipients({}).error);
  assert.ok(survey.sanitizeRecipients(new Array(5001).fill({ token: "ab12cd34" })).error);
});

const RECIPIENTS = [
  { token: "aaaa1111", firma: "Smykke A", spor: "Smykkeæsker med logo", marked: "DK", gruppe: "send" },
  { token: "bbbb2222", firma: "Brand B", spor: "Poser/gaveæsker uden logo", marked: "UK", gruppe: "send" },
  { token: "cccc3333", firma: "Shop C", spor: "Smykkeæsker med logo", marked: "DK", gruppe: "send" },
  { token: "dddd4444", firma: "Control D", spor: "Andet", marked: "EU", gruppe: "kontrol" },
  { token: "eeee5555", firma: "US E", spor: "Smykkeæsker uden logo", marked: "", store: "usd_us_eng", gruppe: "send" },
];

test("summarize: one answer per customer, all three written answers with their customer, and both taps counted", () => {
  const responses = [
    // customer A: two saves in one visit - the later-numbered one wins, even though it reached the server first
    { token: "aaaa1111", sid: "visita0001", seq: 4, at: "2026-12-02T09:00:05Z", since: "Bestilt andetsteds", easier: "Lavere fragt", use: "Guldsmed", lasts: "3_6m", find: "google", step: 6 },
    { token: "aaaa1111", sid: "visita0001", seq: 2, at: "2026-12-02T09:00:09Z", since: "Bestilt", step: 1 },
    // customer B: an earlier visit, then a later one, both sent - the later visit is the answer
    { token: "bbbb2222", sid: "visitb0001", seq: 9, at: "2026-12-01T08:00:00Z", since: "Fine", easier: "Nothing", find: "direct", step: 6 },
    { token: "bbbb2222", sid: "visitb0002", seq: 1, at: "2026-12-02T10:00:00Z", since: "Still have plenty", lasts: "gt12m", step: 6 },
    // without a personal link: its store gives the market
    { token: null, sid: "visitanon01", seq: 1, at: "2026-12-02T11:00:00Z", easier: "Faster delivery", lasts: "lt3m", find: "dont_know", step: 6, store: "gbp_uk_eng" },
    // the control group was never mailed: counted, and shown apart
    { token: "dddd4444", sid: "visitd0001", seq: 1, at: "2026-12-02T12:00:00Z", since: "Vi er lukket", step: 6 },
    // a link with no recipient list row; a customer whose market comes from the store on the list
    { token: "zzzz9999", sid: "visitz0001", seq: 1, at: "2026-12-02T13:00:00Z", since: "Hmm hmm", find: "google", step: 5 },
    { token: "eeee5555", sid: "visite0001", seq: 1, at: "2026-12-02T14:00:00Z", use: "Webshop with rings", find: "mail_link", step: 5, store: "usd_us_eng" },
    // a test is left out unless asked for
    { token: null, sid: "visittest1", test: true, at: "2026-12-02T15:00:00Z", since: "test test", step: 6 },
  ];
  const s = survey.summarize({ responses, recipients: RECIPIENTS });
  assert.equal(s.survey, "new-customer-2026");
  assert.deepEqual(
    [s.totals.recipients, s.totals.sendGroup, s.totals.controlGroup, s.totals.answers, s.totals.fromRecipients, s.totals.fromSendGroup, s.totals.fromControlGroup, s.totals.anonymous, s.totals.unknownToken, s.totals.finished, s.totals.written],
    [5, 4, 1, 6, 4, 3, 1, 1, 1, 4, 6],
  );
  assert.equal(s.written.find((w) => w.token === "bbbb2222").visits, 2, "the other visit on the code is counted beside the answer");
  assert.equal(s.answers.find((x) => x.token === "aaaa1111").use, "Guldsmed", "the visit's last save by number, not by arrival");
  assert.equal(s.answers.find((x) => x.token === "bbbb2222").since, "Still have plenty", "the customer's latest visit");

  // the written answers, newest first: all three fields and both taps, with the customer they came from
  assert.deepEqual(s.written.map((w) => [w.since, w.easier, w.use, w.lasts, w.find, w.firma, w.spor, w.marked]), [
    ["", "", "Webshop with rings", "", "mail_link", "US E", "Smykkeæsker uden logo", "US"],
    ["Hmm hmm", "", "", "", "google", "", "", ""],
    ["Vi er lukket", "", "", "", "", "Control D", "Andet", "EU"],
    ["", "Faster delivery", "", "lt3m", "dont_know", "", "", "UK"],
    ["Still have plenty", "", "", "gt12m", "", "Brand B", "Poser/gaveæsker uden logo", "UK"],
    ["Bestilt andetsteds", "Lavere fragt", "Guldsmed", "3_6m", "google", "Smykke A", "Smykkeæsker med logo", "DK"],
  ]);
  assert.deepEqual(s.writtenQuestions.map((w) => [w.id, w.answered]), [["since", 4], ["easier", 2], ["use", 2]]);

  // both taps, overall
  const tap = (id) => s.questions.find((x) => x.id === id);
  assert.ok(s.questions.every((q) => q.optional));
  assert.deepEqual([tap("lasts").answered, ...tap("lasts").options.map((o) => o.count)], [3, 1, 1, 0, 1]);
  assert.deepEqual([tap("find").answered, ...tap("find").options.map((o) => o.count)], [4, 2, 0, 1, 0, 1]);
  // by track: the list's tracks in their order, those with no link last; sent counts only the send group
  assert.deepEqual(s.byTrack.map((g) => [g.id, g.sent, g.answeredFromSent, g.answers, g.questions.lasts.answered, g.questions.find.answered]), [
    ["Smykkeæsker med logo", 2, 1, 1, 1, 1],
    ["Smykkeæsker uden logo", 1, 1, 1, 0, 1],
    ["Poser/gaveæsker uden logo", 1, 1, 1, 1, 0],
    ["Andet", 0, 0, 1, 0, 0],
    ["", 0, 0, 2, 1, 2],
  ]);
  // by market: DK, UK, US, EU first; an answer without a link counts in its store's market; a recipient without a
  // market counts in its link's store
  assert.deepEqual(s.byMarket.map((g) => [g.id, g.sent, g.answeredFromSent, g.answers]), [
    ["DK", 2, 1, 1],
    ["UK", 1, 1, 2],
    ["US", 1, 1, 1],
    ["EU", 0, 0, 1],
    ["", 0, 0, 1],
  ]);
  const uk = s.byMarket.find((g) => g.id === "UK");
  assert.deepEqual(uk.questions.find.counts, { google: 0, direct: 0, mail_link: 0, contact: 0, dont_know: 1 });
  assert.deepEqual(uk.questions.lasts.counts, { lt3m: 1, "3_6m": 0, "6_12m": 0, gt12m: 1 });
  assert.deepEqual(s.answered.sort(), ["aaaa1111", "bbbb2222", "dddd4444", "eeee5555"]);

  assert.equal(survey.summarize({ responses, recipients: RECIPIENTS, includeTest: true }).totals.answers, 7);
  // summarize(records, recipients) reads the same
  assert.deepEqual(survey.summarize(responses, RECIPIENTS).totals, s.totals);
  assert.equal(survey.summarize([]).totals.answers, 0);
});

// From the hard test of 2/12 2026: the page keeps a visit's answers per browser tab, so a second click on the mail link
// opens an empty form - a few letters typed there must not hide the answer the customer already sent.
test("a later unsent visit never hides a sent answer; staging and outside posts are tests; a lost &g=2 is marked", () => {
  const recipients = [
    { token: "aaaa1111", firma: "A", gruppe: "send" },
    { token: "bbbb2222", firma: "B", gruppe: "genkoeb" },
    { token: "cccc3333", firma: "C", gruppe: "send" },
  ];
  const responses = [
    { token: "aaaa1111", sid: "visita0001", seq: 2, at: "2026-12-03T09:05:00Z", since: "Vi har nok", easier: "Genbestil", use: "Smykker", lasts: "3_6m", find: "google", step: 6, origin: "store" },
    { token: "aaaa1111", sid: "visita0002", seq: 1, at: "2026-12-05T10:00:00Z", since: "hej", step: 1, origin: "store" },
    // a repeat buyer whose link reached the page without &g=2
    { token: "bbbb2222", sid: "visitb0001", seq: 1, at: "2026-12-03T11:00:00Z", since: "Fin service", step: 6, variant: "new", origin: "store" },
    // the same customer's code typed on staging, and a post from outside the store: tests, not answers
    { token: "cccc3333", sid: "visitc0001", seq: 1, at: "2026-12-03T12:00:00Z", since: "Fra staging", step: 6, origin: "staging" },
    { token: null, sid: "visitx0001", seq: 1, at: "2026-12-03T13:00:00Z", since: "curl curl", step: 6, origin: "other" },
  ];
  const s = survey.summarize({ responses, recipients });
  const a = s.written.find((w) => w.token === "aaaa1111");
  assert.deepEqual([a.since, a.easier, a.step, a.visits], ["Vi har nok", "Genbestil", 6, 2]);
  assert.equal(s.totals.answers, 2, "staging and outside posts are not customers' answers");
  assert.equal(s.written.some((w) => /staging|curl/.test(w.since)), false);
  const b = s.written.find((w) => w.token === "bbbb2222");
  assert.equal(b.variantMismatch, true);
  assert.equal(a.variantMismatch, false);
  assert.equal(s.totals.variantMismatch, 1);
  // with the tests shown they are there, marked as tests
  const t = survey.summarize({ responses, recipients, includeTest: true });
  assert.deepEqual(t.written.filter((w) => w.test).map((w) => w.origin).sort(), ["other", "staging"]);
  // no control group on the list: no control-group line
  assert.deepEqual(s.groups.map((g) => g.id), ["send", "genkoeb"]);
  // an address in a list field is caught before the field is cut to length
  const { recipients: kept } = survey.sanitizeRecipients([{ token: "dddd4444", firma: `${"x".repeat(150)} mette@guldsmed.dk`, marked: "a@b.dk" }]);
  assert.deepEqual([kept[0].firma, kept[0].marked], ["", ""]);
});

test("the CSV opens in Excel: a BOM and no sep line, and a cell that would be a formula is kept as text", () => {
  const view = fs.readFileSync(path.join(ROOT, "src", "customer-survey.js"), "utf8");
  const body = view.slice(view.indexOf("function csv(rows)"), view.indexOf("function download("));
  const csv = Function(`${body}; return csv;`)();
  const out = csv([["A", "B"], ["=1+1", "- Flere størrelser"], ["+4512345678", "@SUM(1)"], ["Smykkeæsker", 'Sagt "ja"']]);
  assert.equal(out.charCodeAt(0), 0xfeff);
  assert.equal(/sep=/.test(out), false);
  assert.deepEqual(out.slice(1).split("\r\n"), ['"A";"B"', `"'=1+1";"'- Flere størrelser"`, `"'+4512345678";"'@SUM(1)"`, '"Smykkeæsker";"Sagt ""ja"""']);
});

test("without numbered saves, the save that got furthest wins, then the latest", () => {
  const responses = [
    { token: null, sid: "visitold001", at: "2026-12-02T09:00:05Z", since: "Alt vel", easier: "Intet", step: 6 },
    { token: null, sid: "visitold001", at: "2026-12-02T09:00:07Z", since: "Alt", step: 1 },
    { token: null, sid: "visitold002", at: "2026-12-02T10:00:00Z", since: "Første", step: 1 },
    { token: null, sid: "visitold002", at: "2026-12-02T10:01:00Z", since: "Andet udkast", step: 1 },
  ];
  const s = survey.summarize({ responses });
  assert.equal(s.answers.find((a) => a.sid === "visitold001").step, 6);
  assert.equal(s.answers.find((a) => a.sid === "visitold002").since, "Andet udkast");
});

test("marking a test and the name behind a token follow the lapsed survey's rules", () => {
  assert.equal(survey.sanitizeMarkTest, lapsed.sanitizeMarkTest);
  assert.equal(survey.isMarkedBy, lapsed.isMarkedBy);
  assert.equal(survey.greetingName, lapsed.greetingName);
  assert.equal(survey.sanitizeMailAnswers, undefined, "no mail import for this survey");
  assert.equal(survey.sanitizeDelivery, undefined);
  assert.notEqual(survey.SURVEY_ID, lapsed.SURVEY_ID, "each survey keeps its own files");
});

function call(handler, { method = "GET", url, body, origin = "https://www.westpack.com", cookie = "" }) {
  return new Promise((resolve) => {
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader: (k, v) => { headers[k.toLowerCase()] = v; },
      getHeader: (k) => headers[k.toLowerCase()],
      end: (text) => resolve({ status: res.statusCode, headers, json: text ? JSON.parse(text) : null }),
    };
    handler({ method, url, headers: { origin, cookie }, body }, res);
  });
}

test("the route: survey=new-customer-2026 goes to the new module; without it, everything is the lapsed survey as before", async () => {
  const saved = process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const store = require("../server/survey/survey-store");
  const handler = require("../api/survey");
  const { getConfig } = require("../server/lib/config");
  const { createSessionToken, isAuthEnabled } = require("../server/lib/auth");
  const config = getConfig();
  const cookie = isAuthEnabled(config) ? `westpack_session=${encodeURIComponent(createSessionToken(config))}` : "";
  const real = Object.assign({}, store);
  const log = [];
  store.writeResponse = async (id, r) => { log.push(["write", id, r]); return { mode: "test" }; };
  store.readRecipients = async (id) => { log.push(["recipients", id]); return { updatedAt: null, recipients: id === survey.SURVEY_ID ? RECIPIENTS : [] }; };
  store.readResponseFiles = async (id) => { log.push(["responses", id]); return { records: id === survey.SURVEY_ID ? [{ token: "aaaa1111", sid: "visita0001", at: "2026-12-02T09:00:00Z", since: "Fint", use: "Guldsmed", lasts: "lt3m", step: 6 }] : [], unreadable: 0 }; };
  store.readDelivery = async (id) => { log.push(["delivery", id]); return null; };
  store.markResponsesTest = async (id) => { log.push(["mark", id]); return { marked: 0, files: 0 }; };
  store.writeRecipients = async (id, recipients) => { log.push(["writeRecipients", id, recipients]); return { updatedAt: "x", recipients }; };
  try {
    // a store answer to the new survey: public, saved under its own id, with the new module's fields
    const r = await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=new-customer-2026", body: JSON.stringify(ok()) });
    assert.equal(r.status, 200);
    assert.equal(r.headers["access-control-allow-origin"], "https://www.westpack.com");
    const [, id, record] = log.find((l) => l[0] === "write");
    assert.equal(id, "new-customer-2026");
    assert.equal(record.survey, "new-customer-2026");
    assert.deepEqual([record.since, record.use, record.lasts], ["Ja, hos en lokal leverandør", "Vi er guldsmed med egen butik", "3_6m"]);
    assert.equal(record.origin, "store");
    // the new module's rules, not the lapsed one's
    assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=new-customer-2026", body: JSON.stringify(ok({ lasts: "nope" })) })).status, 400);
    assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=new-customer-2026", body: JSON.stringify(ok({ since: "", easier: "", use: "" })) })).status, 400);

    // no survey, or the lapsed survey named: exactly the lapsed survey, as every call was before
    log.length = 0;
    const lapsedAnswer = { k: "ab12cd34", sid: "visit0001aa", store: "eur_eu_ger", lang: "de", followup: "Wir haben noch Lager", step: 3, ms: 9000 };
    for (const url of ["/api/survey?action=submit", "/api/survey?action=submit&survey=customer-feedback-2026"]) {
      const out = await call(handler, { method: "POST", url, body: JSON.stringify(lapsedAnswer) });
      assert.equal(out.status, 200, url);
    }
    assert.deepEqual(log.map((l) => [l[0], l[1], l[2].survey, l[2].followup]), [
      ["write", "customer-feedback-2026", "customer-feedback-2026", "Wir haben noch Lager"],
      ["write", "customer-feedback-2026", "customer-feedback-2026", "Wir haben noch Lager"],
    ]);
    // a new-survey answer sent to the default route is the lapsed survey's to judge: it has no `followup` there
    assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=submit", body: JSON.stringify(ok()) })).status, 400);

    // an unknown survey is refused, never read as another survey
    const unknown = await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=other", body: JSON.stringify(ok()) });
    assert.equal(unknown.status, 400);
    assert.equal((await call(handler, { url: "/api/survey?action=who&k=ab12cd34&survey=__proto__" })).status, 400);

    // who: the same rules, on the survey's own list
    log.length = 0;
    const who = await call(handler, { url: "/api/survey?action=who&k=aaaa1111&survey=new-customer-2026" });
    assert.deepEqual(who.json, { known: true, firma: "Smykke A" });
    assert.deepEqual(log, [["recipients", "new-customer-2026"]]);

    // results are behind the login
    if (isAuthEnabled(config)) assert.equal((await call(handler, { url: "/api/survey?action=results&survey=new-customer-2026" })).status, 401);
    log.length = 0;
    const res = await call(handler, { url: "/api/survey?action=results&survey=new-customer-2026", cookie });
    assert.equal(res.status, 200);
    assert.equal(res.json.survey, "new-customer-2026");
    assert.equal(res.json.totals.fromSendGroup, 1);
    assert.deepEqual([res.json.written[0].since, res.json.written[0].use, res.json.written[0].lasts], ["Fint", "Guldsmed", "lt3m"]);
    assert.equal(res.json.delivery, null);
    assert.equal(res.json.deliveryUnreadable, false);
    assert.deepEqual(log.map((l) => l.join(":")).sort(), ["recipients:new-customer-2026", "responses:new-customer-2026"], "no delivery read for this survey");
    // ... and the lapsed survey's results still read its own files, delivery included
    log.length = 0;
    const old = await call(handler, { url: "/api/survey?action=results", cookie });
    assert.equal(old.status, 200);
    assert.equal(old.json.survey, "customer-feedback-2026");
    assert.ok(Array.isArray(old.json.reasons));
    assert.deepEqual(log.map((l) => l.join(":")).sort(), ["delivery:customer-feedback-2026", "recipients:customer-feedback-2026", "responses:customer-feedback-2026"]);

    // recipients, mark_test and delete_test act on the chosen survey
    log.length = 0;
    const NEW_LINK = "https://www.westpack.com/dkk_dk_den/new-customer-survey-2026#k=ab12cd34";
    const up = await call(handler, { method: "POST", url: "/api/survey?action=recipients&survey=new-customer-2026", cookie, body: JSON.stringify({ recipients: [{ token: "ab12cd34", email: "x@y.dk", gruppe: "send", spor: "Andet", link: NEW_LINK }] }) });
    assert.equal(up.status, 200);
    assert.equal(log[0][1], "new-customer-2026");
    assert.deepEqual([log[0][2][0].gruppe, log[0][2][0].spor, log[0][2][0].email], ["send", "Andet", undefined]);
    // An upload REPLACES the list, so these are refused and nothing is written (2/12 hard test): the new survey's links
    // sent without survey= (they would have replaced the lapsed survey's list), the lapsed page's links sent to the new
    // survey, a list that keeps no row, a new-survey row lost or link blanked on the way in, and a body that is null.
    log.length = 0;
    const refusedUploads = [
      ["/api/survey?action=recipients", { recipients: [{ token: "ab12cd34", link: NEW_LINK }] }, /point at the page new-customer-survey-2026/],
      ["/api/survey?action=recipients&survey=new-customer-2026", { recipients: [{ token: "ab12cd34", gruppe: "send", link: "https://www.westpack.com/dkk_dk_den/customer-survey-2026#k=ab12cd34" }] }, /point at the page customer-survey-2026/],
      ["/api/survey?action=recipients&survey=new-customer-2026", { recipients: [] }, /No recipient/],
      ["/api/survey?action=recipients&survey=new-customer-2026", { recipients: [{ Token: "ab12cd34" }] }, /No recipient/],
      ["/api/survey?action=recipients&survey=new-customer-2026", { recipients: [{ token: "ab12cd34", gruppe: "send", link: NEW_LINK }, { token: "bad" }] }, /1 row\(s\) could not be read/],
      ["/api/survey?action=recipients&survey=new-customer-2026", { recipients: [{ token: "ab12cd34", gruppe: "genkoeb", link: NEW_LINK }] }, /1 link\(s\) were not valid/],
    ];
    for (const [url, body, message] of refusedUploads) {
      const res = await call(handler, { method: "POST", url, cookie, body: JSON.stringify(body) });
      if (!cookie && isAuthEnabled(config)) continue;
      assert.equal(res.status, 400, url + " " + JSON.stringify(body).slice(0, 80));
      assert.match(res.json.error, message);
    }
    if (cookie || !isAuthEnabled(config)) {
      assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=recipients&survey=new-customer-2026", cookie, body: "null" })).status, 400);
      assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=delete_test&survey=new-customer-2026", cookie, body: "null" })).status, 400);
    }
    assert.equal(log.filter((l) => l[0] === "writeRecipients").length, 0, "a refused upload writes nothing");
    // a body built to crash the sanitiser is a 400, not a 500; where an answer came from is recorded
    log.length = 0;
    assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=new-customer-2026", body: JSON.stringify(ok({ hp: { toString: 1 } })) })).status, 400);
    await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=new-customer-2026", origin: "https://westpack-staging.wexohosting.com", body: JSON.stringify(ok()) });
    await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=new-customer-2026", origin: "", body: JSON.stringify(ok()) });
    await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=new-customer-2026", body: JSON.stringify(ok()) });
    assert.deepEqual(log.filter((l) => l[0] === "write").map((l) => l[2].origin), ["staging", "other", "store"]);
    log.length = 0;
    log.length = 0;
    assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=mark_test&survey=new-customer-2026", cookie, body: JSON.stringify({ answers: [{ sid: "visita0001" }] }) })).status, 200);
    assert.deepEqual(log, [["mark", "new-customer-2026"]]);

    // the mail imports are the lapsed survey's only
    for (const action of ["import_mail", "import_delivery"]) {
      const refused = await call(handler, { method: "POST", url: `/api/survey?action=${action}&survey=new-customer-2026`, cookie, body: JSON.stringify({ answers: [], sentTokens: [], items: [] }) });
      assert.equal(refused.status, 400, action);
      if (cookie || !isAuthEnabled(config)) assert.match(refused.json.error, /no mail import/, action);
    }
  } finally {
    Object.assign(store, real);
    if (saved !== undefined) process.env.BLOB_READ_WRITE_TOKEN = saved;
  }
  // the split between public and logged-in actions is unchanged
  const route = fs.readFileSync(path.join(ROOT, "api", "survey.js"), "utf8");
  const auth = route.indexOf("requireAuth(req, res, config)");
  assert.ok(route.indexOf('action === "submit"') < auth && route.indexOf('action === "who"') < auth);
  for (const action of ["results", "recipients", "mark_test", "import_mail", "import_delivery", "delete_test"]) assert.ok(route.indexOf(`action === "${action}"`) > auth, action);
});

test("the block posts to the survey route as the new-customer survey, as a simple request that survives leaving", () => {
  const html = readBlock();
  assert.match(html, /var SUBMIT = "https:\/\/project-4fcxa\.vercel\.app\/api\/survey\?action=submit&survey=new-customer-2026";/);
  assert.match(html, /fetch\(SUBMIT, \{ method: "POST", headers: \{ "content-type": "text\/plain;charset=UTF-8" \}/, "text/plain: no CORS preflight");
  assert.match(html, /keepalive: true/);
  // Send saves everything as finished, with a second try before the customer sees an error
  assert.match(html, /save\(SENT\)\.catch\(function \(\) \{ return new Promise\(function \(ok\) \{ setTimeout\(ok, 1500\); \}\)\.then\(function \(\) \{ return save\(SENT\); \}\); \}\)/);
  assert.match(html, /var SENT = 6;/);
  assert.equal(survey.SENT_STEP, 6);
  // progress is saved after each answer, with the step, the visit and the save's number - and only once there are words
  assert.match(html, /saveSoon\(\);/);
  assert.match(html, /\{ k: token, sid: sid, seq: seq, store: store, lang: L, variant: variant, since: S\.since, easier: S\.easier, use: S\.use, lasts: S\.lasts, find: S\.find, step: step, hp: q\("input\[name=hp\]"\)\.value, ms: Date\.now\(\) - started \}/);
  assert.match(html, /if \(!window\.fetch \|\| !wrote\(\)\) return Promise\.reject/);
  assert.match(html, /var MIN_LETTERS = 3;/);
  assert.equal(survey.MIN_LETTERS, 3);
  assert.match(html, /name="hp"/, "the honeypot");
  // the token is read from the link; run the block's own reading
  const read = (hash) => readLink(html, hash).token;
  assert.equal(read("#k=test"), "test");
  assert.equal(read("#k=AB12cd34"), "ab12cd34");
  assert.equal(read("#k=abc"), "");
  // Send guards: a second press while saving does nothing, the label is the one set once, a save gives up after 20 s,
  // Send without words says what is missing, and words restored from the tab are not taken for a bot's speed
  assert.match(html, /function send\(\) \{\n    if \(btn\.disabled\) return;/);
  assert.match(html, /var BTN_HTML = btn\.innerHTML;/);
  assert.match(html, /btn\.innerHTML = BTN_HTML;/);
  assert.match(html, /setTimeout\(function \(\) \{ ctl\.abort\(\); \}, 20000\)/);
  assert.match(html, /var e1 = q\("\[data-err1\]"\); e1\.textContent = T\.empty; e1\.hidden = false;\n      fields\.since\.setAttribute\("aria-invalid", "true"\);/);
  assert.match(html, /<p class="wpnc-err" role="alert" data-err1 hidden><\/p>\n<textarea id="wpnc-since"/, "the message sits right above question 1's field");
  assert.match(html, /\) started -= 60000;/);
  // the script parses
  new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
});

test("the block's fields and taps are the server's", () => {
  const html = readBlock();
  const WRITTEN = Function(`return ${html.match(/var WRITTEN = (\[[^\]]*\]);/)[1]}`)();
  assert.deepEqual(WRITTEN, survey.WRITTEN.map((w) => w.id));
  for (const w of survey.WRITTEN) assert.match(html, new RegExp(`<textarea id="wpnc-${w.id}" name="${w.id}" maxlength="${w.max}"`));
  const QS = Function(`return ${html.match(/var QS = (\[[\s\S]*?\n  \]);/)[1]}`)();
  assert.deepEqual(QS.map((q) => [q.id, q.key, q.opts]), survey.QUESTIONS.map((q) => [q.id, q.key, q.options.map((o) => o.id)]));
  for (const q of survey.QUESTIONS) assert.match(html, new RegExp(`<fieldset class="wpnc-q wpnc-tap" data-q="${q.id}">`));
  // both taps sit under the small "Og helt kort" overline, after the three written questions
  assert.ok(html.indexOf('data-t="quick"') > html.indexOf('name="use"') && html.indexOf('data-t="quick"') < html.indexOf('data-q="lasts"'));
  assert.match(html, /input\.type = "radio";/, "one choice each");
  assert.match(html, /tapping the chosen answer again takes it back/, "the taps are optional, so a choice can be undone");
  // the earlier versions' lists are gone
  assert.equal(/why_elsewhere|ordered_elsewhere|"lt1m"|q3_google/.test(html), false);
});

test("both languages carry every string, word for word as approved", () => {
  const STR = strOf(readBlock());
  assert.deepEqual(Object.keys(STR).sort(), ["da", "en"]);
  assert.deepEqual(Object.keys(STR.en).sort(), Object.keys(STR.da).sort());
  for (const [lang, table] of Object.entries(STR)) {
    for (const [key, value] of Object.entries(table)) assert.ok(typeof value === "string" && value.trim(), `${lang}.${key}`);
    for (const q of survey.QUESTIONS) for (const o of q.options) assert.ok(table[`${q.key}_${o.id}`], `${lang}.${q.key}_${o.id}`);
  }
  assert.deepEqual(STR.da, {
    h1: "Vi vil gerne høre fra dig",
    intro: "Tak, fordi du handlede hos Westpack. Vi vil gerne gøre det lettere at handle hos os næste gang, og de bedste svar kommer fra dig. Tre korte spørgsmål, med dine egne ord.",
    q1: "Hvad har holdt dig fra at bestille hos os igen?",
    hint1: "Har du købt et andet sted, har du stadig nok, eller var der noget, der ikke var godt nok? Sig det gerne lige ud.",
    q1_repeat: "Hvad fik dig til at bestille hos os igen?",
    hint1_repeat: "Med dine egne ord.",
    q2: "Hvad ville gøre det lettere for dig at bestille hos os igen?",
    hint2: "Med dine egne ord.",
    q3: "Hvad bruger I emballagen til?",
    hint3: "Fortæl kort om jeres forretning.",
    quick: "Og helt kort",
    q4: "Hvor længe holder en bestilling typisk?",
    q4_lt3m: "Under 3 mdr",
    q4_3_6m: "3-6 mdr",
    q4_6_12m: "6-12 mdr",
    q4_gt12m: "Over et år",
    q5: "Hvordan finder du os, når du skal bestille igen?",
    q5_google: "Søger på Google",
    q5_direct: "Går direkte til hjemmesiden",
    q5_mail_link: "Via et link i en mail",
    q5_contact: "Kontakter jer",
    q5_dont_know: "Ved ikke",
    button: "Send svar",
    sending: "Sender …",
    thanks: "Tak for hjælpen! Dine svar går direkte til os, der arbejder med at gøre det lettere at handle hos Westpack.",
    error: "Svaret kunne ikke gemmes. Prøv igen om lidt.",
    // 2/12 hard test: Send with only the taps used to do nothing and say nothing
    empty: "Skriv mindst ét af svarene med dine egne ord – så kan vi bruge det.",
  });
  assert.deepEqual(STR.en, {
    h1: "We'd love to hear from you",
    intro: "Thank you for ordering from Westpack. We want to make your next order easier, and the best answers come from you. Three short questions, in your own words.",
    q1: "What has kept you from ordering from us again?",
    hint1: "Have you bought somewhere else, do you still have enough, or was something not good enough? Feel free to be blunt.",
    q1_repeat: "What made you order from us again?",
    hint1_repeat: "In your own words.",
    q2: "What would make it easier for you to order from us again?",
    hint2: "In your own words.",
    q3: "What do you use the packaging for?",
    hint3: "Tell us briefly about your business.",
    quick: "And quickly",
    q4: "How long does an order usually last?",
    q4_lt3m: "Under 3 months",
    q4_3_6m: "3-6 months",
    q4_6_12m: "6-12 months",
    q4_gt12m: "Over a year",
    q5: "How do you find us when you need to order again?",
    q5_google: "Search on Google",
    q5_direct: "Go straight to the website",
    q5_mail_link: "Through a link in an e-mail",
    q5_contact: "Contact you",
    q5_dont_know: "Don't know",
    button: "Send answers",
    sending: "Sending …",
    thanks: "Thank you! Your answers go straight to the people working to make ordering from Westpack easier.",
    error: "Your answer could not be saved. Please try again in a moment.",
    empty: "Please write at least one of the answers in your own words, so we can use it.",
  });
  // the stores the page is made in, and their language
  const html = readBlock();
  const STORE_LANG = Function(`return ${html.match(/var STORE_LANG = (\{[^}]*\});/)[1]}`)();
  assert.deepEqual(STORE_LANG, { dkk_dk_den: "da", gbp_uk_eng: "en", usd_us_eng: "en", eur_eu_eng: "en" });
  assert.deepEqual(Object.keys(STORE_LANG).sort(), Object.keys(survey.STORE_MARKET).sort());
  // the markup shown before the script runs is the approved Danish
  for (const key of ["h1", "intro", "q1", "hint1", "q2", "hint2", "q3", "hint3", "quick", "q4", "q5", "button", "thanks"]) assert.ok(html.includes(`data-t="${key}"`) && html.includes(`>${STR.da[key]}<`), key);
});

test("sprog/en.html is survey.html fixed to English, made by sprog.js", () => {
  const { buildEnglish, PICK } = require(path.join(DIR, "sprog.js"));
  const html = readBlock();
  assert.equal(html.split(PICK).length, 2, "survey.html picks the language from the store in exactly one line");
  const en = fs.readFileSync(path.join(DIR, "sprog", "en.html"), "utf8");
  assert.equal(en, buildEnglish(html), "sprog/en.html is what sprog.js makes from today's survey.html - run it again");
  assert.match(en, /\n  var want = "en";\n/);
  assert.equal(en.includes(PICK), false);
  new Function(en.match(/<script>([\s\S]*?)<\/script>/)[1]);
  assert.throws(() => buildEnglish("no language line here"));
});

test("the page never tells the visitor we know who they are, and gives no example answers", () => {
  const html = readBlock();
  assert.equal(/action=who/.test(html), false, "the page does not look up whose link it is");
  assert.equal(/\{firma\}|\{name\}|data-hi|firma|greeting/i.test(html), false, "no greeting or thanks by company name");
  const STR = strOf(html);
  for (const [lang, t] of Object.entries(STR)) {
    assert.equal(/hvilken kunde|which customer|dit firma|your company/i.test(Object.values(t).join(" ")), false, `${lang}: nothing about who answered`);
  }
  // no example answers in the fields: examples get copied instead of the customer's own words. The hint stands above
  // each field as guidance.
  assert.equal(/placeholder/.test(html), false, "no field carries a placeholder, and the script sets none");
  for (const [n, id] of [[1, "since"], [2, "easier"], [3, "use"]]) {
    // (question 1 has its "write at least one answer" message between the hint and the field, empty until needed)
    assert.match(html, new RegExp(`<p class="wpnc-hint" id="wpnc-hint${n}" data-t="hint${n}">[^<]*</p>\\r?\\n${n === 1 ? '<p class="wpnc-err" role="alert" data-err1 hidden></p>\\r?\\n' : ""}<textarea id="wpnc-${id}"[^>]*aria-describedby="wpnc-hint${n}"`));
  }
});

test("the block can be pasted into a Magento page: store look, anchored CSS, title hidden, popup kept off", () => {
  const html = readBlock();
  assert.equal(/[\u{10000}-\u{10FFFF}]/u.test(html), false, "no 4-byte characters: the store database is utf8mb3");
  assert.ok(Buffer.byteLength(html) < 62 * 1024, "under ~62 KB");
  assert.match(html, /^<div id="wpnc">/);
  assert.match(html, /--red:#d10a11/);
  assert.match(html, /font-family:inherit/, "the store's own Inter");
  assert.equal(/@import|fonts\.googleapis/.test(html), false, "no fonts of its own");
  assert.match(html, /#wpnc \.wpnc-card\{[^}]*background:#fff/);
  // the theme paints h1/h2 as a red gradient clipped to text: the heading sets its own, nothing else is a heading
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  assert.match(css, /#wpnc \.wpnc-h\{[^}]*background-clip:text[^}]*-webkit-text-fill-color:transparent/);
  assert.match(css, /#wpnc \.wpnc-label,#wpnc \.wpnc-legend\{[^}]*-webkit-text-fill-color:currentColor;background:none/);
  assert.match(css, /#wpnc \.wpnc-quick-h\{[^}]*-webkit-text-fill-color:var\(--red\);background:none/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.equal(/<h[2-6]\b/.test(html), false);
  assert.match(html, /h1\.page-title\{display:none!important\}/);
  assert.doesNotMatch(html, /class="[^"]*page-title/);
  const OUTSIDE = ["h1.page-title"];
  for (const rule of css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@(container|media)[^{]*\{/g, "").split("}").map((s) => s.split("{")[0].trim()).filter(Boolean)) {
    for (const sel of rule.split(",")) if (!OUTSIDE.includes(sel.trim())) assert.match(sel.trim(), /^#wpnc\b/, `unanchored selector: ${sel}`);
  }
  // Klaviyo's full-screen popup is kept out of the layout and its scroll lock taken off, as on the lapsed survey
  assert.ok(html.includes('quiet.textContent = "div[data-kl-scroll-locking-modal]{display:none!important}";'));
  assert.ok(html.includes('document.body.classList.remove("klaviyo-prevent-body-scrolling")'));
  assert.ok(html.includes('new MutationObserver(unlock).observe(document.body, { attributes: true, attributeFilter: ["class"] })'));
  // photos only from the store's CDN, never an expiring link
  const photos = html.match(/https:\/\/[^\s",]+\.jpe?g[^\s",]*/g) || [];
  assert.ok(photos.length >= 1);
  for (const src of photos) assert.match(src, /^https:\/\/westpack\.b-cdn\.net\/media\//);
});

test("the Signup Lab stays off the new page too", () => {
  const R = require("../signup/core/rules");
  for (const store of Object.keys(survey.STORE_MARKET)) {
    assert.equal(R.isExcludedPath(`/${store}/new-customer-survey-2026`), true, store);
    assert.equal(R.isExcludedPath(`/${store}/customer-survey-2026`), true, store);
  }
  assert.equal(R.isExcludedPath("/dkk_dk_den/new-customer-gift-boxes.html"), false);
});

test("biblen's survey view: the written answers first, both taps' bars after, a test marked in the survey on screen", () => {
  const view = fs.readFileSync(path.join(ROOT, "src", "customer-survey.js"), "utf8");
  assert.match(view, /\["lapsed", "Stopped customers"\], \["new", "New customers"\]/);
  assert.match(view, /const NEW_SURVEY = "new-customer-2026";/);
  assert.match(view, /request\("results", `&survey=\$\{NEW_SURVEY\}/);
  assert.match(view, /action=mark_test\$\{onNew \? `&survey=\$\{NEW_SURVEY\}` : ""\}/);
  const body = view.slice(view.indexOf("function renderNewCustomers()"), view.indexOf("function exportNewCsv()"));
  assert.ok(body.indexOf("${ncAnswers()}") > 0 && body.indexOf("${ncAnswers()}") < body.indexOf("ncOverall(d)"), "the written answers come before the bars");
  for (const field of ["since", "easier", "use"]) assert.match(view, new RegExp(`<td class="survey-words">\\$\\{escapeHtml\\(w\\.${field}\\)\\}</td>`), field);
  assert.match(view, /<td>\$\{ncPicks\(w\)/, "both picks beside the words");
  assert.match(view, /const NEW_SENT_STEP = 6;/);
  assert.match(view, /`Q3 \$\{ncWrittenLabel\("use"\)\}`, \.\.\.qs\.map\(/, "the CSV carries all three written answers and both taps");
  assert.match(view, /\["all", "Overall"\], \["variant", "By variant"\], \["track", "By track"\], \["market", "By market"\]/);
  // the variant beside the words, in the bars' split and in the CSV; each mailed group's response rate on its own line
  assert.match(view, /<th>Answered<\/th><th>Customer<\/th><th>Variant<\/th>/);
  assert.match(view, /escapeHtml\(ncVariantLabel\(w\.variant\)\)/);
  assert.match(view, /split === "variant" \? d\.byVariant/);
  assert.match(view, /"Contact", "Variant", "Asked the other group's Q1", "Track"/);
  assert.match(view, /t\.fromGenkoebGroup\}<\/strong> of the \$\{KR\.format\(t\.genkoebGroup\)\} repeat buyers have answered/);
  // nothing in the view writes but the test marking: the only POST is mark_test
  assert.deepEqual(view.match(/method: "POST"/g), ['method: "POST"']);
  assert.equal(/action=(recipients|delete_test|import_mail|import_delivery)/.test(view), false);
});

test("the variant: a repeat buyer's link (#k=…&g=2) asks question 1 differently; anything else is the first variant", () => {
  const html = readBlock();
  // run the block's own reading of the link
  const read = (hash, kept = {}, search = "") => readLink(html, hash, kept, search).variant;
  assert.equal(read("#k=ab12cd34&g=2"), "repeat");
  // links as a mail program or a forward may deliver them (hard test 2/12): still the repeat buyers' question, own code
  for (const [hash, search] of [["#k=ab12cd34&amp;g=2"], ["#k=ab12cd34&amp;amp;g=2"], ["#k=ab12cd34%26g%3D2"], ["#k%3Dab12cd34%26g%3D2"], ["#k=ab12cd34;g=2"], ["#k=ab12cd34&g=2Alle"], ["", "?k=ab12cd34&g=2"], ["#K=AB12CD34&G=2"]]) {
    const r = readLink(html, hash, {}, search || "");
    assert.deepEqual([r.variant, r.token], ["repeat", "ab12cd34"], hash + (search || ""));
  }
  // a capitalised word glued on after the code is not part of it
  assert.equal(readLink(html, "#k=ab12cd34Alle").token, "ab12cd34");
  assert.equal(readLink(html, "#k=ab12cd34Alle").variant, "new");
  assert.equal(read("#k=test&g=2"), "repeat", "a test of the repeat variant");
  assert.equal(read("#g=2&k=test"), "repeat");
  for (const hash of ["#k=ab12cd34", "#k=ab12cd34&g=1", "#k=ab12cd34&g=20", "#k=ab12cd34&g=x", "#k=test", ""]) assert.equal(read(hash), "new", hash);
  // kept for the visit like the code: a reload without the hash asks the same question, a new link sets it again
  const kept = {};
  assert.equal(read("#k=ab12cd34&g=2", kept), "repeat");
  assert.equal(read("", kept), "repeat");
  assert.equal(read("#k=ab12cd34", kept), "new");
  // only question 1 and its hint have a repeat twin, and the twin is read for a repeat buyer
  const STR = strOf(html);
  for (const t of Object.values(STR)) assert.deepEqual(Object.keys(t).filter((k) => k.endsWith("_repeat")).sort(), ["hint1_repeat", "q1_repeat"]);
  assert.match(html, /var text = variant === "repeat" && typeof T\[key \+ "_repeat"\] === "string" \? T\[key \+ "_repeat"\] : T\[key\];/);
  // the markup before the script runs is the first variant
  assert.ok(html.includes(`<span data-t="q1">${STR.da.q1}</span>`));
  // and the variant goes with every save
  assert.match(html, /lang: L, variant: variant, since:/);
});

test("the sanitiser takes only the two variants, and keeps question 1 in the same field for both", () => {
  const repeat = survey.sanitizeSubmission(ok({ variant: "repeat", since: "Hurtig levering og god service" })).record;
  assert.deepEqual([repeat.variant, repeat.since], ["repeat", "Hurtig levering og god service"]);
  assert.equal(survey.sanitizeSubmission(ok({ variant: "new" })).record.variant, "new");
  assert.equal(survey.sanitizeSubmission(ok({ variant: "" })).record.variant, "new");
  assert.equal(survey.sanitizeSubmission(ok({ variant: null })).record.variant, "new");
  for (const variant of ["Repeat", "genkoeb", "2", 2, ["repeat"]]) assert.ok(survey.sanitizeSubmission(ok({ variant })).error, JSON.stringify(variant));
  assert.deepEqual(survey.VARIANTS.map((v) => [v.id, v.label, v.group]), [["new", "Kom ikke igen", "send"], ["repeat", "Kom igen", "genkoeb"]]);
});

test("the recipient list: a repeat buyer is in 'genkoeb', and &g=2 belongs on their link and only theirs", () => {
  const link = (token, g) => `https://www.westpack.com/gbp_uk_eng/new-customer-survey-2026#k=${token}${g ? "&g=2" : ""}`;
  const { recipients } = survey.sanitizeRecipients([
    { token: "aaaa1111", gruppe: "genkoeb", link: link("aaaa1111", true) },
    { token: "bbbb2222", gruppe: "genkoeb", link: link("bbbb2222", false) },
    { token: "cccc3333", gruppe: "send", link: link("cccc3333", true) },
    { token: "dddd4444", gruppe: "send", link: link("dddd4444", false) },
    { token: "eeee5555", gruppe: "kontrol", link: link("eeee5555", true) },
    { token: "ffff6666", gruppe: "genkoeb", link: `${link("ffff6666", false)}&g=3` },
    { token: "abab1212", gruppe: "genkoeb", link: link("abab1212", true).replace("&g=2", "&g=2&x=1") },
  ]);
  assert.deepEqual(recipients.map((r) => [r.gruppe, Boolean(r.link)]), [
    ["genkoeb", true],
    ["genkoeb", false],
    ["send", false],
    ["send", true],
    ["kontrol", false],
    ["genkoeb", false],
    ["genkoeb", false],
  ]);
  assert.equal(recipients[0].link, link("aaaa1111", true));
});

test("summarize splits by variant: written answers, tap counts, and answered against sent for each group", () => {
  const recipients = [
    { token: "aaaa1111", firma: "New A", gruppe: "send", marked: "DK", spor: "Andet" },
    { token: "bbbb2222", firma: "New B", gruppe: "send", marked: "DK", spor: "Andet" },
    { token: "cccc3333", firma: "Repeat C", gruppe: "genkoeb", marked: "UK", spor: "Andet" },
    { token: "dddd4444", firma: "Repeat D", gruppe: "genkoeb", marked: "UK", spor: "Andet" },
    { token: "eeee5555", firma: "Repeat E", gruppe: "genkoeb", marked: "UK", spor: "Andet" },
    { token: "ffff6666", firma: "Control F", gruppe: "kontrol", marked: "DK" },
  ];
  const responses = [
    { token: "aaaa1111", sid: "visita0001", seq: 1, at: "2026-12-02T09:00:00Z", variant: "new", since: "Ikke endnu", find: "google", step: 6 },
    { token: "cccc3333", sid: "visitc0001", seq: 1, at: "2026-12-02T10:00:00Z", variant: "repeat", since: "God service", lasts: "lt3m", find: "direct", step: 6 },
    { token: "dddd4444", sid: "visitd0001", seq: 1, at: "2026-12-02T11:00:00Z", variant: "repeat", easier: "Genbestil-knap", find: "direct", step: 6 },
    // saved before variants existed: the first variant
    { token: null, sid: "visitold001", at: "2026-12-02T08:00:00Z", since: "Fint nok", step: 6, store: "dkk_dk_den" },
  ];
  const s = survey.summarize({ responses, recipients });
  // the written answers carry their variant; question 1 sits in one field for both
  assert.deepEqual(s.written.map((w) => [w.firma, w.variant, w.since]), [
    ["Repeat D", "repeat", ""],
    ["Repeat C", "repeat", "God service"],
    ["New A", "new", "Ikke endnu"],
    ["", "new", "Fint nok"],
  ]);
  assert.deepEqual(s.variants.map((v) => v.label), ["Kom ikke igen", "Kom igen"]);
  const q1 = s.writtenQuestions.find((w) => w.id === "since");
  assert.notEqual(q1.labelRepeat, q1.label, "the app names both wordings of question 1");
  // tap counts and answered against sent, per variant
  const v = (id) => s.byVariant.find((x) => x.id === id);
  assert.deepEqual([v("new").sent, v("new").answeredFromSent, v("new").answers, v("new").questions.find.counts.google, v("new").written.since], [2, 1, 2, 1, 2]);
  assert.deepEqual([v("repeat").sent, v("repeat").answeredFromSent, v("repeat").answers, v("repeat").questions.find.counts.direct, v("repeat").questions.lasts.counts.lt3m, v("repeat").written.easier], [3, 2, 2, 2, 1, 1]);
  // each group's response rate on its own line; the control group is not mailed
  assert.deepEqual(s.groups.map((g) => [g.id, g.recipients, g.answered]), [["send", 2, 1], ["genkoeb", 3, 2], ["kontrol", 1, 0]]);
  assert.deepEqual(
    [s.totals.sendGroup, s.totals.fromSendGroup, s.totals.genkoebGroup, s.totals.fromGenkoebGroup, s.totals.mailed, s.totals.fromMailed],
    [2, 1, 3, 2, 5, 3],
  );
  // per track and market, "sent" counts everyone mailed, both variants
  assert.deepEqual(s.byMarket.map((g) => [g.id, g.sent, g.answeredFromSent]), [["DK", 2, 1], ["UK", 3, 2]]);
});
