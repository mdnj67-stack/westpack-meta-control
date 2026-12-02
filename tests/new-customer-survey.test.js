// The new-customer survey: customers with a first webshop order and no second one (server/survey/new-customer-survey.js,
// templates/new-customer-survey/survey.html, api/survey.js with survey=new-customer-2026, the "New customers" switch in
// src/customer-survey.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const survey = require("../server/survey/new-customer-survey");
const lapsed = require("../server/survey/customer-survey");
const BLOCK = path.join(ROOT, "templates", "new-customer-survey", "survey.html");
const readBlock = () => fs.readFileSync(BLOCK, "utf8");
const strOf = (html) => Function(`return ${html.match(/var STR = (\{[\s\S]*?\n  \});/)[1]}`)();

const ok = (extra = {}) => Object.assign({
  k: "ab12cd34", sid: "visit0001aa", seq: 3, store: "dkk_dk_den", lang: "da",
  use: "shop", need: "ordered_elsewhere", why_elsewhere: ["google", "price"], find: "google", lasts: "1_3m",
  easier: "Hurtigere levering til Jylland", step: 6, ms: 9000,
}, extra);

test("a valid answer keeps only known fields, its picks in the page's order", () => {
  const { record } = survey.sanitizeSubmission(ok({ evil: "<script>", email: "a@b.dk", reason: "price" }), { now: Date.parse("2026-12-02T10:00:00Z") });
  assert.equal(record.survey, "new-customer-2026");
  assert.equal(record.at, "2026-12-02T10:00:00.000Z");
  assert.deepEqual(
    [record.token, record.sid, record.seq, record.store, record.lang, record.use, record.need, record.find, record.lasts, record.step],
    ["ab12cd34", "visit0001aa", 3, "dkk_dk_den", "da", "shop", "ordered_elsewhere", "google", "1_3m", 6],
  );
  assert.deepEqual(record.why_elsewhere, ["price", "google"], "each once, in the page's order");
  assert.equal(record.easier, "Hurtigere levering til Jylland");
  for (const key of ["evil", "email", "reason"]) assert.equal(record[key], undefined, key);
});

test("every question is a closed list: an id the page cannot send is refused", () => {
  for (const [field, value] of [["use", "shopping"], ["need", "maybe"], ["find", "bing"], ["lasts", "forever"], ["why_elsewhere", ["price", "cheaper"]], ["use", 3], ["need", ["not_yet"]]]) {
    assert.ok(survey.sanitizeSubmission(ok({ [field]: value })).error, `${field}=${JSON.stringify(value)}`);
  }
  // the lists are exactly the ones the brief named
  const ids = Object.fromEntries(survey.QUESTIONS.map((q) => [q.id, q.options.map((o) => o.id)]));
  assert.deepEqual(ids, {
    use: ["shop", "brand", "webshop", "other_trade", "private"],
    need: ["ordered_elsewhere", "not_yet", "still_stock", "one_off", "closed"],
    why_elsewhere: ["price", "google", "speed", "range", "other"],
    find: ["google", "direct", "mail_link", "contact", "dont_know"],
    lasts: ["lt1m", "1_3m", "3_6m", "6_12m", "gt12m"],
  });
  assert.equal(survey.QUESTIONS.filter((q) => q.multi).map((q) => q.id).join(), "why_elsewhere", "only 2b takes several");
});

test("question 2b is kept only with 'ordered elsewhere'", () => {
  assert.deepEqual(survey.sanitizeSubmission(ok({ need: "not_yet", why_elsewhere: ["price"] })).record.why_elsewhere, []);
  assert.deepEqual(survey.sanitizeSubmission(ok({ need: "", why_elsewhere: ["price"] })).record.why_elsewhere, []);
  assert.deepEqual(survey.sanitizeSubmission(ok({ why_elsewhere: ["other", "other", "speed"] })).record.why_elsewhere, ["speed", "other"]);
  assert.deepEqual(survey.sanitizeSubmission(ok({ why_elsewhere: "range" })).record.why_elsewhere, ["range"], "a single pick sent as a string");
  // an unknown id is refused whatever question 2 says - only a broken client sends one
  assert.ok(survey.sanitizeSubmission(ok({ need: "still_stock", why_elsewhere: ["bogus"] })).error);
});

test("an answer must answer something; partial progress is kept with its step", () => {
  const empty = { k: "ab12cd34", sid: "visit0001aa", ms: 9000 };
  assert.ok(survey.sanitizeSubmission(empty).error);
  assert.ok(survey.sanitizeSubmission(Object.assign({}, empty, { easier: "   \n " })).error);
  assert.ok(survey.sanitizeSubmission(Object.assign({}, empty, { use: "" })).error);
  const first = survey.sanitizeSubmission(Object.assign({}, empty, { use: "brand", step: 1 })).record;
  assert.deepEqual([first.use, first.need, first.why_elsewhere, first.find, first.easier, first.step], ["brand", "", [], "", "", 1]);
  assert.equal(survey.sanitizeSubmission(Object.assign({}, empty, { easier: "Gratis fragt", step: 5 })).record.step, 5, "question 5 alone is an answer");
  assert.equal(survey.sanitizeSubmission(ok({ step: 9 })).record.step, survey.SENT_STEP);
  assert.equal(survey.sanitizeSubmission(ok({ step: 2.5 })).record.step, survey.SENT_STEP);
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
  const r = survey.sanitizeSubmission(ok({ easier: "a\u0000b" + "x".repeat(3000) })).record;
  assert.equal(r.easier.includes("\u0000"), false);
  assert.equal(r.easier.length, 1500);
  assert.equal(survey.sanitizeSubmission(ok({ easier: "god \u{1F600} service, æøå" })).record.easier, "god \u{1F600} service, æøå");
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
  assert.deepEqual(Object.keys(a).sort(), ["debitor", "debitorKilde", "firma", "foersteKoeb", "foersteKoebKr", "gruppe", "kontakt", "land", "lang", "link", "marked", "spor", "store", "token"]);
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

test("summarize: one answer per customer, counted overall, by track and by market, with the written answers", () => {
  const responses = [
    // customer A: two saves in one visit - the later-numbered one wins, even though it reached the server first
    { token: "aaaa1111", sid: "visita0001", seq: 4, at: "2026-12-02T09:00:05Z", use: "shop", need: "ordered_elsewhere", why_elsewhere: ["price", "google"], find: "google", lasts: "1_3m", easier: "Lavere fragt", step: 6 },
    { token: "aaaa1111", sid: "visita0001", seq: 2, at: "2026-12-02T09:00:09Z", use: "shop", need: "not_yet", why_elsewhere: [], find: "", lasts: "", easier: "", step: 2 },
    // customer B: an earlier visit, then a later one that only got to question 1 - the later visit is the answer
    { token: "bbbb2222", sid: "visitb0001", seq: 9, at: "2026-12-01T08:00:00Z", use: "webshop", need: "still_stock", why_elsewhere: [], find: "direct", lasts: "6_12m", easier: "Ingenting", step: 6 },
    { token: "bbbb2222", sid: "visitb0002", seq: 1, at: "2026-12-02T10:00:00Z", use: "brand", need: "", why_elsewhere: [], find: "", lasts: "", easier: "", step: 1 },
    // without a personal link: its store gives the market
    { token: null, sid: "visitanon01", seq: 1, at: "2026-12-02T11:00:00Z", use: "private", need: "one_off", why_elsewhere: [], find: "dont_know", lasts: "gt12m", easier: "", step: 6, store: "gbp_uk_eng" },
    // the control group was never mailed: counted, and shown apart
    { token: "dddd4444", sid: "visitd0001", seq: 1, at: "2026-12-02T12:00:00Z", use: "other_trade", need: "closed", why_elsewhere: [], find: "", lasts: "", easier: "Vi er lukket", step: 6 },
    // a link with no recipient list row; a customer whose market comes from the store on the list
    { token: "zzzz9999", sid: "visitz0001", seq: 1, at: "2026-12-02T13:00:00Z", use: "shop", step: 1 },
    { token: "eeee5555", sid: "visite0001", seq: 1, at: "2026-12-02T14:00:00Z", use: "shop", need: "not_yet", step: 2, store: "usd_us_eng" },
    // a test is left out unless asked for
    { token: null, sid: "visittest1", test: true, at: "2026-12-02T15:00:00Z", use: "shop", easier: "test", step: 6 },
  ];
  const s = survey.summarize({ responses, recipients: RECIPIENTS });
  assert.equal(s.survey, "new-customer-2026");
  assert.equal(s.totals.answers, 6);
  assert.deepEqual(
    [s.totals.recipients, s.totals.sendGroup, s.totals.controlGroup, s.totals.fromRecipients, s.totals.fromSendGroup, s.totals.fromControlGroup, s.totals.anonymous, s.totals.unknownToken, s.totals.finished, s.totals.written],
    [5, 4, 1, 4, 3, 1, 1, 1, 3, 2],
  );
  const a = s.answers.find((x) => x.token === "aaaa1111");
  assert.equal(a.need, "ordered_elsewhere", "the visit's last save by number, not by arrival");
  assert.equal(s.answers.find((x) => x.token === "bbbb2222").use, "brand", "the customer's latest visit");

  const q = (id) => s.questions.find((x) => x.id === id);
  const count = (id, opt) => q(id).options.find((o) => o.id === opt).count;
  assert.deepEqual([q("use").answered, count("use", "shop"), count("use", "brand"), count("use", "private"), count("use", "other_trade"), count("use", "webshop")], [6, 3, 1, 1, 1, 0]);
  assert.deepEqual([q("need").answered, count("need", "ordered_elsewhere"), count("need", "not_yet"), count("need", "one_off"), count("need", "closed")], [4, 1, 1, 1, 1]);
  assert.deepEqual([q("why_elsewhere").answered, count("why_elsewhere", "price"), count("why_elsewhere", "google"), count("why_elsewhere", "speed")], [1, 1, 1, 0]);
  assert.equal(q("why_elsewhere").multi, true);
  assert.deepEqual(q("why_elsewhere").when, { need: "ordered_elsewhere" });
  assert.deepEqual([q("lasts").answered, count("lasts", "1_3m"), count("lasts", "gt12m")], [2, 1, 1]);

  // by track: the list's tracks in their order, those with no link last; sent counts only the send group
  assert.deepEqual(s.byTrack.map((g) => [g.id, g.sent, g.answeredFromSent, g.answers]), [
    ["Smykkeæsker med logo", 2, 1, 1],
    ["Smykkeæsker uden logo", 1, 1, 1],
    ["Poser/gaveæsker uden logo", 1, 1, 1],
    ["Andet", 0, 0, 1],
    ["", 0, 0, 2],
  ]);
  assert.equal(s.byTrack[0].questions.use.counts.shop, 1);
  assert.equal(s.byTrack[0].questions.why_elsewhere.counts.google, 1);
  // by market: DK, UK, US, EU first; an answer without a link counts in its store's market; a recipient without a
  // market counts in its link's store
  assert.deepEqual(s.byMarket.map((g) => [g.id, g.sent, g.answeredFromSent, g.answers]), [
    ["DK", 2, 1, 1],
    ["UK", 1, 1, 2],
    ["US", 1, 1, 1],
    ["EU", 0, 0, 1],
    ["", 0, 0, 1],
  ]);
  assert.deepEqual(s.byMarket.find((g) => g.id === "UK").questions.use.counts, { shop: 0, brand: 1, webshop: 0, other_trade: 0, private: 1 });

  // question 5 in their own words, with the customer it came from
  assert.deepEqual(s.written.map((w) => [w.text, w.firma, w.spor, w.marked]), [
    ["Vi er lukket", "Control D", "Andet", "EU"],
    ["Lavere fragt", "Smykke A", "Smykkeæsker med logo", "DK"],
  ]);
  assert.deepEqual(s.answered.sort(), ["aaaa1111", "bbbb2222", "dddd4444", "eeee5555"]);

  assert.equal(survey.summarize({ responses, recipients: RECIPIENTS, includeTest: true }).totals.answers, 7);
  // summarize(records, recipients) reads the same
  assert.deepEqual(survey.summarize(responses, RECIPIENTS).totals, s.totals);
  assert.equal(survey.summarize([]).totals.answers, 0);
});

test("without numbered saves, the save that got furthest wins, then the latest", () => {
  const responses = [
    { token: null, sid: "visitold001", at: "2026-12-02T09:00:05Z", use: "shop", need: "not_yet", easier: "Alt", step: 6 },
    { token: null, sid: "visitold001", at: "2026-12-02T09:00:07Z", use: "shop", step: 1 },
    { token: null, sid: "visitold002", at: "2026-12-02T10:00:00Z", use: "shop", step: 1 },
    { token: null, sid: "visitold002", at: "2026-12-02T10:01:00Z", use: "brand", step: 1 },
  ];
  const s = survey.summarize({ responses });
  assert.equal(s.answers.find((a) => a.sid === "visitold001").step, 6);
  assert.equal(s.answers.find((a) => a.sid === "visitold002").use, "brand");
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
  store.readResponseFiles = async (id) => { log.push(["responses", id]); return { records: id === survey.SURVEY_ID ? [{ token: "aaaa1111", sid: "visita0001", at: "2026-12-02T09:00:00Z", use: "shop", step: 6 }] : [], unreadable: 0 }; };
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
    assert.equal(record.need, "ordered_elsewhere");
    assert.equal(record.origin, "store");
    // the new module's rules, not the lapsed one's
    assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=submit&survey=new-customer-2026", body: JSON.stringify(ok({ use: "nope" })) })).status, 400);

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
    // a new-survey answer sent to the default route is the lapsed survey's to judge (it has no written answer there)
    assert.equal((await call(handler, { method: "POST", url: "/api/survey?action=submit", body: JSON.stringify(ok({ easier: "" })) })).status, 400);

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
    assert.equal(res.json.delivery, null);
    assert.equal(res.json.deliveryUnreadable, false);
    assert.ok(Array.isArray(res.json.questions) && res.json.byTrack && res.json.byMarket && res.json.written);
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
    const up = await call(handler, { method: "POST", url: "/api/survey?action=recipients&survey=new-customer-2026", cookie, body: JSON.stringify({ recipients: [{ token: "ab12cd34", email: "x@y.dk", gruppe: "send", spor: "Andet" }] }) });
    assert.equal(up.status, 200);
    assert.equal(log[0][1], "new-customer-2026");
    assert.deepEqual([log[0][2][0].gruppe, log[0][2][0].spor, log[0][2][0].email], ["send", "Andet", undefined]);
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
  // progress is saved after each answer, with the step, the visit and the save's number
  assert.match(html, /saveSoon\(\);/);
  assert.match(html, /\{ k: token, sid: sid, seq: seq, store: store, lang: L, use: S\.use, need: S\.need, why_elsewhere: S\.need === "ordered_elsewhere" \? S\.why_elsewhere : \[\], find: S\.find, lasts: S\.lasts, easier: S\.easier, step: step, hp: q\("input\[name=hp\]"\)\.value, ms: Date\.now\(\) - started \}/);
  assert.match(html, /name="hp"/, "the honeypot");
  // the token is read from the hash; run the block's own pattern
  const tokenRe = new Function(`return ${html.match(/var m = (\/\(\?:\^\|\[#&\]\)k=[^\n]*?\/i)\.exec\(location\.hash/)[1]};`)();
  const read = (hash) => { const m = tokenRe.exec(hash); return m ? m[1].toLowerCase() : ""; };
  assert.equal(read("#k=test"), "test");
  assert.equal(read("#k=AB12cd34"), "ab12cd34");
  assert.equal(read("#k=abc"), "");
  // the script parses
  new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
});

test("the block's questions are the server's lists, and question 2b only follows 'ordered elsewhere'", () => {
  const html = readBlock();
  const QS = Function(`return ${html.match(/var QS = (\[[\s\S]*?\n  \]);/)[1]}`)();
  assert.deepEqual(QS.map((q) => [q.id, q.key, q.opts]), survey.QUESTIONS.map((q) => [q.id, q.key, q.options.map((o) => o.id)]));
  assert.deepEqual(QS.filter((q) => q.multi).map((q) => q.id), ["why_elsewhere"]);
  assert.deepEqual(QS.find((q) => q.id === "why_elsewhere").when, ["need", "ordered_elsewhere"]);
  assert.match(html, /if \(Q\.id === "need" && S\.need !== "ordered_elsewhere"\) S\.why_elsewhere = \[\];/, "another answer to 2 clears 2b");
  assert.match(html, /input\.type = Q\.multi \? "checkbox" : "radio";/, "tap-to-choose cards: one for 1-4, several for 2b");
  assert.match(html, /<textarea name="easier" maxlength="1500"/);
  assert.equal(survey.WRITTEN.id, "easier");
  assert.equal(survey.WRITTEN.max, 1500);
});

test("both languages carry every string, word for word as approved, and every option has its text", () => {
  const STR = strOf(readBlock());
  assert.deepEqual(Object.keys(STR).sort(), ["da", "en"]);
  assert.deepEqual(Object.keys(STR.en).sort(), Object.keys(STR.da).sort());
  for (const [lang, table] of Object.entries(STR)) {
    for (const [key, value] of Object.entries(table)) assert.ok(typeof value === "string" && value.trim(), `${lang}.${key}`);
    for (const q of survey.QUESTIONS) {
      assert.ok(table[q.key], `${lang}.${q.key}`);
      for (const o of q.options) assert.ok(table[`${q.key}_${o.id}`], `${lang}.${q.key}_${o.id}`);
    }
    assert.ok(table.q5 && table.hint);
  }
  assert.equal(STR.da.h1, "Hjælp os med at gøre det lettere");
  assert.equal(STR.da.intro, "Tak, fordi du handlede hos Westpack. Vi vil gerne gøre det lettere at handle hos os næste gang. Det er 5 korte spørgsmål og tager under 2 minutter.");
  assert.equal(STR.da.q2b, "Hvorfor valgte I et andet sted? (vælg gerne flere)");
  assert.equal(STR.da.q4_gt12m, "Over et år");
  assert.equal(STR.da.thanks, "Tak for hjælpen! Dine svar går direkte til os, der arbejder med at gøre det lettere at handle hos Westpack.");
  assert.equal(STR.da.error, "Svaret kunne ikke gemmes. Prøv igen om lidt.");
  assert.equal(STR.da.sending, "Sender …");
  assert.equal(STR.en.h1, "Help us make it easier");
  assert.equal(STR.en.q2_one_off, "No, it was for a one-off occasion");
  assert.equal(STR.en.q2b, "Why did you choose somewhere else? (choose as many as apply)");
  assert.equal(STR.en.button, "Send answers");
  assert.equal(STR.en.error, "Your answer could not be saved. Please try again in a moment.");
  // the stores the page is made in, and their language
  const html = readBlock();
  const STORE_LANG = Function(`return ${html.match(/var STORE_LANG = (\{[^}]*\});/)[1]}`)();
  assert.deepEqual(STORE_LANG, { dkk_dk_den: "da", gbp_uk_eng: "en", usd_us_eng: "en", eur_eu_eng: "en" });
  assert.deepEqual(Object.keys(STORE_LANG).sort(), Object.keys(survey.STORE_MARKET).sort());
  // the markup shown before the script runs is the approved Danish
  for (const key of ["h1", "intro", "q5", "hint", "button", "thanks"]) assert.ok(html.includes(`data-t="${key}"`) && html.includes(`>${STR.da[key]}<`), key);
});

test("the page never tells the visitor we know who they are, and gives no example answers", () => {
  const html = readBlock();
  assert.equal(/action=who/.test(html), false, "the page does not look up whose link it is");
  assert.equal(/\{firma\}|\{name\}|data-hi|firma|greeting/i.test(html), false, "no greeting or thanks by company name");
  const STR = strOf(html);
  for (const [lang, t] of Object.entries(STR)) {
    assert.equal(/hvilken kunde|which customer|via et link|through a link|dit firma|your company/i.test(Object.values(t).join(" ")), false, `${lang}: nothing about who answered`);
  }
  // no example answers: examples get copied instead of the customer's own words
  assert.equal(/placeholder=/.test(html.replace(/<script>[\s\S]*<\/script>/, "")), false, "the field carries no placeholder");
  assert.equal(/placeholder/.test(html.match(/<script>([\s\S]*?)<\/script>/)[1]), false, "and the script sets none");
  for (const [lang, t] of Object.entries(STR)) {
    assert.equal(/\bfx\b|f\.eks|eksempel|e\.g\.|for example|for instance|such as/i.test(t.hint + t.q5), false, `${lang}: no example in the hint`);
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
  assert.match(html, /#wpnc \.wpnc-card\{background:#fff/);
  // the theme paints h1/h2 as a red gradient clipped to text: the heading sets its own, nothing else is a heading
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  assert.match(css, /#wpnc \.wpnc-h\{[^}]*background-clip:text[^}]*-webkit-text-fill-color:transparent/);
  assert.match(css, /#wpnc \.wpnc-legend\{[^}]*-webkit-text-fill-color:currentColor;background:none/);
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

test("biblen's survey view switches between the two surveys, and marks a test in the one on screen", () => {
  const view = fs.readFileSync(path.join(ROOT, "src", "customer-survey.js"), "utf8");
  assert.match(view, /\["lapsed", "Stopped customers"\], \["new", "New customers"\]/);
  assert.match(view, /const NEW_SURVEY = "new-customer-2026";/);
  assert.match(view, /request\("results", `&survey=\$\{NEW_SURVEY\}/);
  assert.match(view, /action=mark_test\$\{onNew \? `&survey=\$\{NEW_SURVEY\}` : ""\}/);
  assert.match(view, /\["all", "Overall"\], \["track", "By track"\], \["market", "By market"\]/);
  assert.match(view, /survey-bar/);
  assert.match(view, /In their words/);
  // nothing in the view writes but the test marking: the only POST is mark_test
  assert.deepEqual(view.match(/method: "POST"/g), ['method: "POST"']);
  assert.equal(/action=(recipients|delete_test|import_mail|import_delivery)/.test(view), false);
});
