/**
 * New-customer survey ("help us make it easier") - the pure domain, no I/O. The second survey beside the lapsed-customer
 * one (customer-survey.js), on the same route (api/survey.js with `survey=new-customer-2026`) and the same store
 * (survey-store.js, files under surveys/new-customer-2026/).
 *
 * It asks customers whose first webshop order has not been followed by a second one why: what they use the packaging
 * for, whether they have needed more since (and if they bought it elsewhere, why), how they find Westpack again, how
 * long an order lasts them, and - in their own words - what would make the next order easier. The page is a Magento
 * CMS page holding templates/new-customer-survey/survey.html, URL key `new-customer-survey-2026`, one page per store
 * in DK, UK, US and EU, reached through a personal link `…/new-customer-survey-2026#k=<token>`.
 *
 * Questions 1-4 are closed lists, so a value the page cannot have sent is refused rather than stored. The page saves
 * after each answer (`step` = the furthest question answered, SENT_STEP once the Send button went through), so one
 * visit is many saves and counts once. The page never tells a visitor that we know who they are; a token says which
 * customer answered and nothing else, and the recipient list that resolves it - with no e-mail addresses - lives only
 * in this app's own store.
 */
const { sanitizeMarkTest, isMarkedBy, greetingName } = require("./customer-survey");

const SURVEY_ID = "new-customer-2026";

// The order is the order on the page. Labels are for the app; the page carries its own wording per language. `key` is
// the question's number on the page (and the prefix of its strings in the block's STR).
const QUESTIONS = [
  { id: "use", key: "q1", label: "What they use the packaging for", options: [
    { id: "shop", label: "Own jewellery shop or goldsmith" },
    { id: "brand", label: "Own jewellery brand or design" },
    { id: "webshop", label: "Webshop" },
    { id: "other_trade", label: "Another shop or trade" },
    { id: "private", label: "Private use" }] },
  { id: "need", key: "q2", label: "Needed more packaging since the first order", options: [
    { id: "ordered_elsewhere", label: "Needed more, and ordered elsewhere" },
    { id: "not_yet", label: "Needed more, has not ordered yet" },
    { id: "still_stock", label: "Still has enough" },
    { id: "one_off", label: "It was for a single occasion" },
    { id: "closed", label: "Stopped the business" }] },
  // only asked of those who ordered elsewhere, and several may be picked
  { id: "why_elsewhere", key: "q2b", label: "Why they chose somewhere else", multi: true, when: { need: "ordered_elsewhere" }, options: [
    { id: "price", label: "Price" },
    { id: "google", label: "Found them first on Google" },
    { id: "speed", label: "Faster delivery" },
    { id: "range", label: "A different range" },
    { id: "other", label: "Other" }] },
  { id: "find", key: "q3", label: "How they find us to order again", options: [
    { id: "google", label: "Search on Google" },
    { id: "direct", label: "Go straight to the website" },
    { id: "mail_link", label: "Use a link in an e-mail" },
    { id: "contact", label: "Contact us" },
    { id: "dont_know", label: "Don't know" }] },
  { id: "lasts", key: "q4", label: "How long an order usually lasts", options: [
    { id: "lt1m", label: "Under 1 month" },
    { id: "1_3m", label: "1-3 months" },
    { id: "3_6m", label: "3-6 months" },
    { id: "6_12m", label: "6-12 months" },
    { id: "gt12m", label: "Over a year" }] },
];
// Question 5 is the written one.
const WRITTEN = { id: "easier", key: "q5", label: "What would make it easier to order again", max: 1500 };
const OPTION_IDS = new Map(QUESTIONS.map((q) => [q.id, new Set(q.options.map((o) => o.id))]));

// The page's own steps: 1-5 is the furthest question answered, SENT_STEP that the Send button went through.
const SENT_STEP = 6;

// The tracks the recipient list is built in: what the first order was. A track that is not one of these is left blank.
const TRACKS = [
  "Smykkeæsker med logo",
  "Smykkeæsker uden logo",
  "Poser/gaveæsker med logo",
  "Poser/gaveæsker uden logo",
  "Andet",
];
const TRACK_SET = new Set(TRACKS);
// "send" got the mail; "kontrol" is the control group, kept out of the mailing so its second orders can be compared.
const GROUPS = new Set(["send", "kontrol"]);

// The four stores the page is made in, and the market each one is - an answer without a personal link still knows its store.
const STORE_MARKET = { dkk_dk_den: "DK", gbp_uk_eng: "UK", usd_us_eng: "US", eur_eu_eng: "EU" };
const MARKET_ORDER = ["DK", "UK", "US", "EU"];

const TOKEN = /^[a-z0-9]{6,16}$/;
const SID = /^[a-z0-9]{8,24}$/;
const STORE = /^[a-z]{3}_[a-z]{2}_[a-z]{3}$/;
const LANG = /^[a-z]{2}(-[A-Za-z]{2})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DEBITOR = /^[A-Za-z0-9-]{1,20}$/;
const DEBITOR_SOURCES = new Set(["ordre", "navn"]);
// The only link form the mail may carry: the page in one of its four stores, the customer's own code after "#".
const LINK = /^https:\/\/www\.westpack\.com\/([a-z]{3}_[a-z]{2}_[a-z]{3})\/new-customer-survey-2026#k=([a-z0-9]{6,16})$/;
// No e-mail address ever enters the app: a list field that holds one is left blank rather than stored.
const LOOKS_LIKE_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
// The first answer is saved on the first tap, so this only has to catch a script, not a fast reader.
const MIN_FILL_MS = 1200;

// Kept as the customer wrote it, emoji included; control characters and half a surrogate pair go (as customer-survey.js).
function text(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+\n/g, "\n")
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
}
const letters = (s) => String(s || "").replace(/\s/g, "").length;

/**
 * Returns { record } for an answer worth storing, { drop: reason } for one to swallow silently (a bot: the client still
 * gets a success, so it learns nothing), or { error } for a malformed request. An id outside a question's list is an
 * error, never dropped quietly: only a broken or forged client can send one.
 *
 * Question 2b belongs to "ordered elsewhere": with any other answer to question 2 its picks are not kept (the page
 * clears them when the answer changes; a save sent before that is answered with what still holds).
 */
function sanitizeSubmission(input = {}, { now = Date.now() } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "Expected an object." };
  if (String(input.hp || "").trim()) return { drop: "honeypot" };
  const fillMs = Number(input.ms);
  if (Number.isFinite(fillMs) && fillMs >= 0 && fillMs < MIN_FILL_MS) return { drop: "too_fast" };

  const answers = {};
  for (const q of QUESTIONS) {
    const raw = input[q.id];
    if (q.multi) {
      if (raw == null || raw === "") { answers[q.id] = []; continue; }
      const list = Array.isArray(raw) ? raw : [raw];
      if (list.length > q.options.length * 2) return { error: `Too many answers to ${q.id}.` };
      for (const v of list) if (typeof v !== "string" || !OPTION_IDS.get(q.id).has(v)) return { error: `Unknown answer to ${q.id}.` };
      // each once, in the page's order
      answers[q.id] = q.options.map((o) => o.id).filter((id) => list.includes(id));
      continue;
    }
    if (raw == null || raw === "") { answers[q.id] = ""; continue; }
    if (typeof raw !== "string" || !OPTION_IDS.get(q.id).has(raw)) return { error: `Unknown answer to ${q.id}.` };
    answers[q.id] = raw;
  }
  for (const q of QUESTIONS) {
    if (!q.when) continue;
    const [dep, value] = Object.entries(q.when)[0];
    if (answers[dep] !== value) answers[q.id] = q.multi ? [] : "";
  }
  const easier = text(input[WRITTEN.id], WRITTEN.max);
  const answered = QUESTIONS.some((q) => (q.multi ? answers[q.id].length : answers[q.id])) || letters(easier) > 0;
  if (!answered) return { error: "Expected at least one answer." };

  const rawToken = String(input.k || "").toLowerCase().trim();
  const test = rawToken === "test";
  const token = test ? null : TOKEN.test(rawToken) ? rawToken : null;
  const sid = String(input.sid || "").toLowerCase();
  const step = Number(input.step);
  const seq = Number(input.seq);
  const record = {
    survey: SURVEY_ID,
    at: new Date(now).toISOString(),
    token,
    // one page visit; the saves made after each answer are the same answer, so it counts once
    sid: SID.test(sid) ? sid : null,
    // the page numbers its saves within a visit, so the last one it made wins even if an earlier one arrives after it
    seq: Number.isInteger(seq) && seq >= 0 && seq <= 1e6 ? seq : null,
    test,
    store: STORE.test(String(input.store || "")) ? String(input.store) : "",
    lang: LANG.test(String(input.lang || "")) ? String(input.lang) : "",
    ...answers,
    [WRITTEN.id]: easier,
    // how far the person got: SENT_STEP = pressed Send; 1-5 = the furthest question answered before leaving
    step: Number.isInteger(step) && step >= 1 && step <= SENT_STEP ? step : SENT_STEP,
  };
  return { record };
}

function recipientText(value, max) {
  const s = text(value, max);
  return LOOKS_LIKE_EMAIL.test(s) ? "" : s;
}

function sanitizeRecipient(r = {}) {
  if (!r || typeof r !== "object") return null;
  const token = String(r.token || "").toLowerCase();
  if (!TOKEN.test(token)) return null;
  const num = (v) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
  const debitor = String(r.debitor ?? "").trim();
  const hasDebitor = DEBITOR.test(debitor);
  const link = String(r.link || "");
  const m = LINK.exec(link);
  // the link must be the page in one of its stores and carry this customer's own code
  const linkOk = Boolean(m && STORE_MARKET[m[1]] && m[2] === token);
  const store = String(r.store || "");
  return {
    token,
    firma: recipientText(r.firma, 160),
    kontakt: recipientText(r.kontakt, 160),
    land: recipientText(r.land, 80),
    marked: recipientText(r.marked, 4),
    store: STORE_MARKET[store] ? store : "",
    lang: LANG.test(String(r.lang || "")) ? String(r.lang) : "",
    foersteKoeb: DAY.test(String(r.foersteKoeb || "")) ? String(r.foersteKoeb) : "",
    spor: TRACK_SET.has(r.spor) ? r.spor : "",
    foersteKoebKr: num(r.foersteKoebKr),
    gruppe: GROUPS.has(r.gruppe) ? r.gruppe : "",
    debitor: hasDebitor ? debitor : "",
    debitorKilde: hasDebitor && DEBITOR_SOURCES.has(r.debitorKilde) ? r.debitorKilde : "",
    link: linkOk ? link : "",
  };
}

// The list replaces the stored one whole. Keeps the fields above and nothing else: an e-mail or phone column in the
// upload never reaches the store.
function sanitizeRecipients(list) {
  if (!Array.isArray(list)) return { error: "Expected a list of recipients." };
  if (list.length > 5000) return { error: "At most 5,000 recipients." };
  const seen = new Set();
  const recipients = [];
  for (const raw of list) {
    const r = sanitizeRecipient(raw);
    if (!r || seen.has(r.token)) continue;
    seen.add(r.token);
    recipients.push(r);
  }
  return { recipients };
}

// A recipient's market: as the list names it, else the store its link goes to.
const marketOf = (r) => r.marked || STORE_MARKET[r.store] || "";

const stepOf = (r) => r.step || SENT_STEP;
// Which of two saves of one visit holds the visit's answer. The page numbers its saves (`seq`), and the last one it
// made carries everything; without numbers, the save that got furthest wins, and among equals the latest to arrive.
function laterSave(a, b) {
  if (Number.isInteger(a.seq) && Number.isInteger(b.seq) && a.seq !== b.seq) return a.seq > b.seq;
  if (stepOf(a) !== stepOf(b)) return stepOf(a) > stepOf(b);
  return String(a.at) > String(b.at);
}

function emptyCounts() {
  return Object.fromEntries(QUESTIONS.map((q) => [q.id, { answered: 0, counts: Object.fromEntries(q.options.map((o) => [o.id, 0])) }]));
}
function tally(target, r) {
  for (const q of QUESTIONS) {
    const picked = q.multi ? (Array.isArray(r[q.id]) ? r[q.id] : []) : r[q.id] ? [r[q.id]] : [];
    const known = picked.filter((id) => OPTION_IDS.get(q.id).has(id));
    if (!known.length) continue;
    target[q.id].answered++;
    for (const id of known) target[q.id].counts[id]++;
  }
}

/**
 * One answer per customer - the latest visit per token, else per visit - and the count per option for every question,
 * overall, by track (what the first order was) and by market, plus the written answers to question 5 with the
 * customer they came from. Test answers are left out unless asked for.
 *
 * Called as summarize({ responses, recipients, includeTest }) like customer-survey.js; summarize(records, recipients)
 * works too.
 */
function summarize(arg = {}, maybeRecipients, maybeOptions) {
  const { responses = [], recipients = [], includeTest = false } = Array.isArray(arg)
    ? Object.assign({ responses: arg, recipients: maybeRecipients || [] }, maybeOptions || {})
    : arg || {};
  const byToken = new Map(recipients.map((r) => [r.token, r]));
  const kept = responses.filter((r) => r && (includeTest || !r.test));
  const visits = new Map();
  const loose = [];
  for (const r of kept) {
    if (!r.sid) { loose.push({ r, at: String(r.at) }); continue; }
    const v = visits.get(r.sid);
    if (!v) { visits.set(r.sid, { r, at: String(r.at) }); continue; }
    if (String(r.at) > v.at) v.at = String(r.at);
    if (laterSave(r, v.r)) v.r = r;
  }
  // a customer counts once across visits and devices: the visit that saved last
  const sorted = [...visits.values(), ...loose].sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.r);
  const latest = [];
  const seen = new Set();
  for (const r of sorted) {
    const key = r.token ? `t:${r.token}` : r.sid ? `s:${r.sid}` : "";
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const recipient = r.token ? byToken.get(r.token) || null : null;
    latest.push(Object.assign({}, r, {
      why_elsewhere: Array.isArray(r.why_elsewhere) ? r.why_elsewhere : [],
      recipient,
      track: recipient?.spor || "",
      market: (recipient && marketOf(recipient)) || STORE_MARKET[r.store] || "",
    }));
  }

  const overall = emptyCounts();
  const tracks = new Map();
  const markets = new Map();
  const group = (map, id) => {
    if (!map.has(id)) map.set(id, { id, answers: 0, questions: emptyCounts() });
    return map.get(id);
  };
  for (const r of latest) {
    tally(overall, r);
    const t = group(tracks, r.track);
    t.answers++;
    tally(t.questions, r);
    const m = group(markets, r.market);
    m.answers++;
    tally(m.questions, r);
  }

  const sendGroup = recipients.filter((r) => r.gruppe === "send");
  const answeredTokens = new Set(latest.filter((r) => r.recipient).map((r) => r.token));
  const sentBy = (pick) => {
    const out = new Map();
    for (const r of sendGroup) out.set(pick(r), (out.get(pick(r)) || 0) + 1);
    return out;
  };
  const sentByTrack = sentBy((r) => r.spor || "");
  const sentByMarket = sentBy(marketOf);
  const answeredFromSend = (pick, id) => latest.filter((r) => r.recipient && r.recipient.gruppe === "send" && pick(r) === id).length;

  const trackIds = [...TRACKS, ""].filter((id) => tracks.has(id) || sentByTrack.has(id));
  const marketIds = [...new Set([...MARKET_ORDER, ...[...markets.keys(), ...sentByMarket.keys()].filter((m) => m).sort(), ""])]
    .filter((id) => markets.has(id) || sentByMarket.has(id));
  const groupRow = (map, sent, pick, id, label) => {
    const g = map.get(id) || { answers: 0, questions: emptyCounts() };
    return { id, label, sent: sent.get(id) || 0, answeredFromSent: answeredFromSend(pick, id), answers: g.answers, questions: g.questions };
  };

  return {
    survey: SURVEY_ID,
    questions: QUESTIONS.map((q) => ({
      id: q.id,
      key: q.key,
      label: q.label,
      multi: Boolean(q.multi),
      when: q.when || null,
      answered: overall[q.id].answered,
      options: q.options.map((o) => ({ id: o.id, label: o.label, count: overall[q.id].counts[o.id] })),
    })),
    byTrack: trackIds.map((id) => groupRow(tracks, sentByTrack, (r) => r.track, id, id || "No track (no personal link)")),
    byMarket: marketIds.map((id) => groupRow(markets, sentByMarket, (r) => r.market, id, id || "Unknown market")),
    written: latest
      .filter((r) => letters(r[WRITTEN.id]) > 0)
      .map((r) => ({
        at: r.at,
        sid: r.sid,
        token: r.token,
        test: Boolean(r.test),
        text: r[WRITTEN.id],
        firma: r.recipient?.firma || "",
        spor: r.track,
        marked: r.market,
        recipient: r.recipient,
      })),
    answers: latest,
    totals: {
      recipients: recipients.length,
      sendGroup: sendGroup.length,
      controlGroup: recipients.filter((r) => r.gruppe === "kontrol").length,
      answers: latest.length,
      fromRecipients: answeredTokens.size,
      fromSendGroup: latest.filter((r) => r.recipient && r.recipient.gruppe === "send").length,
      // the control group was never mailed: an answer from it means a link travelled, and is shown, never hidden
      fromControlGroup: latest.filter((r) => r.recipient && r.recipient.gruppe === "kontrol").length,
      anonymous: latest.filter((r) => !r.token).length,
      unknownToken: latest.filter((r) => r.token && !r.recipient).length,
      finished: latest.filter((r) => stepOf(r) >= SENT_STEP).length,
      written: latest.filter((r) => letters(r[WRITTEN.id]) > 0).length,
    },
    answered: [...answeredTokens],
  };
}

module.exports = {
  SURVEY_ID, QUESTIONS, WRITTEN, SENT_STEP, TRACKS, STORE_MARKET, MIN_FILL_MS,
  sanitizeSubmission, sanitizeRecipients, summarize,
  // the same rules as the lapsed survey: marking a test answer, and the name a token belongs to (`who`)
  sanitizeMarkTest, isMarkedBy, greetingName,
};
