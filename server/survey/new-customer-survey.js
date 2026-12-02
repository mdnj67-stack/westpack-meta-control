/**
 * New-customer survey ("we'd love to hear from you") - the pure domain, no I/O. The second survey beside the
 * lapsed-customer one (customer-survey.js), on the same route (api/survey.js with `survey=new-customer-2026`) and the
 * same store (survey-store.js, files under surveys/new-customer-2026/).
 *
 * It asks customers whose first webshop order has not been followed by a second one three things in their own words -
 * whether they have needed more packaging since and where they bought it, what would make ordering again easier, and
 * what they use the packaging for - and, with two optional taps at the end, how long an order lasts them and how they
 * find Westpack when they order again. Written answers because the owner wants them ("det giver så ærlige og komplette
 * svar"); the content is the owner's final one of 2026-12-02, set before any real answer had come in (the first
 * version's tap-lists and the second's two questions are gone).
 *
 * It also goes to new customers who DID order a second time (the "genkoeb" group, about 200): their link carries
 * `&g=2` after the code, and the page asks them question 1 differently ("Hvad fik dig til at bestille hos os igen?") -
 * you cannot ask a repeat buyer whether they have needed more packaging. Everything else is the same, and their
 * question 1 is kept in the same `since` field, with the variant beside it, so all question 1 answers sit in one column.
 *
 * The page is a Magento CMS page holding templates/new-customer-survey/survey.html, URL key
 * `new-customer-survey-2026`, one page per store in DK, UK, US and EU, reached through a personal link
 * `…/new-customer-survey-2026#k=<token>` (or `#k=<token>&g=2` for a repeat buyer). It saves after each answer (`step` = the furthest question answered,
 * SENT_STEP once the Send button went through), so one visit is many saves and counts once. The page never tells a
 * visitor that we know who they are; a token says which customer answered and nothing else, and the recipient list
 * that resolves it - with no e-mail addresses - lives only in this app's own store.
 */
const { sanitizeMarkTest, isMarkedBy, greetingName } = require("./customer-survey");

const SURVEY_ID = "new-customer-2026";

// The three written questions, in page order. Labels are for the app; the page carries its own wording per language.
// Question 1 is asked differently of a repeat buyer (`labelRepeat`); the answer goes in the same field.
const WRITTEN = [
  { id: "since", key: "q1", label: "What has kept them from ordering again", labelRepeat: "What made them order again", max: 1500 },
  { id: "easier", key: "q2", label: "What would make it easier to order again", max: 1500 },
  { id: "use", key: "q3", label: "What they use the packaging for", max: 1500 },
];
// The two taps under "Og helt kort", both optional, one choice each.
const QUESTIONS = [
  { id: "lasts", key: "q4", label: "How long an order usually lasts", options: [
    { id: "lt3m", label: "Under 3 months" },
    { id: "3_6m", label: "3-6 months" },
    { id: "6_12m", label: "6-12 months" },
    { id: "gt12m", label: "Over a year" }] },
  { id: "find", key: "q5", label: "How they find us to order again", options: [
    { id: "google", label: "Search on Google" },
    { id: "direct", label: "Go straight to the website" },
    { id: "mail_link", label: "Through a link in an e-mail" },
    { id: "contact", label: "Contact us" },
    { id: "dont_know", label: "Don't know" }] },
];
const OPTION_IDS = new Map(QUESTIONS.map((q) => [q.id, new Set(q.options.map((o) => o.id))]));

// The page's own steps: 1-5 is the furthest question answered (three written, then the two taps), SENT_STEP that the
// Send button went through.
const SENT_STEP = 6;
// A written answer needs this many letters (spaces not counted), as the lapsed survey's server requires.
const MIN_LETTERS = 3;

// The tracks the recipient list is built in: what the first order was. A track that is not one of these is left blank.
const TRACKS = [
  "Smykkeæsker med logo",
  "Smykkeæsker uden logo",
  "Poser/gaveæsker med logo",
  "Poser/gaveæsker uden logo",
  "Andet",
];
const TRACK_SET = new Set(TRACKS);
// "send" got the mail (no second order yet); "genkoeb" got it too, as repeat buyers, with the repeat variant's link;
// "kontrol" would be a control group kept out of the mailing. The first wave (2/12 2026) has none - the owner chose to
// mail everyone - so results show a control-group line only when a list carries one.
const GROUPS = new Set(["send", "genkoeb", "kontrol"]);
const MAILED = new Set(["send", "genkoeb"]);
// The two variants of the page, the group each is sent to, and how the app names them.
const VARIANTS = [
  { id: "new", label: "Kom ikke igen", group: "send" },
  { id: "repeat", label: "Kom igen", group: "genkoeb" },
];
const VARIANT_IDS = new Set(VARIANTS.map((v) => v.id));
const variantOf = (r) => (r && r.variant === "repeat" ? "repeat" : "new");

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
// The only link forms the mail may carry: the page in one of its four stores, the customer's own code after "#", and
// `&g=2` after it for a repeat buyer.
const LINK = /^https:\/\/www\.westpack\.com\/([a-z]{3}_[a-z]{2}_[a-z]{3})\/new-customer-survey-2026#k=([a-z0-9]{6,16})(&g=2)?$/;
// No e-mail address ever enters the app: a list field that holds one is left blank rather than stored.
const LOOKS_LIKE_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
// The first answer is saved when the first field is left, so this only has to catch a script, not a fast writer.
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
const hasWords = (s) => letters(s) >= MIN_LETTERS;

/**
 * Returns { record } for an answer worth storing, { drop: reason } for one to swallow silently (a bot: the client still
 * gets a success, so it learns nothing), or { error } for a malformed request. An answer needs words in at least one
 * of the three written fields; the taps are optional, and an id outside a tap's list is an error, never dropped quietly.
 * `variant` is "new" (also when missing) or "repeat"; anything else is an error.
 */
function sanitizeSubmission(input = {}, { now = Date.now() } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "Expected an object." };
  if (String(input.hp || "").trim()) return { drop: "honeypot" };
  const fillMs = Number(input.ms);
  if (Number.isFinite(fillMs) && fillMs >= 0 && fillMs < MIN_FILL_MS) return { drop: "too_fast" };

  const picks = {};
  for (const q of QUESTIONS) {
    const raw = input[q.id];
    if (raw == null || raw === "") { picks[q.id] = ""; continue; }
    if (typeof raw !== "string" || !OPTION_IDS.get(q.id).has(raw)) return { error: `Unknown answer to ${q.id}.` };
    picks[q.id] = raw;
  }
  const variant = input.variant == null || input.variant === "" ? "new" : input.variant;
  if (!VARIANT_IDS.has(variant)) return { error: "Unknown variant." };
  const written = Object.fromEntries(WRITTEN.map((w) => [w.id, text(input[w.id], w.max)]));
  if (!WRITTEN.some((w) => hasWords(written[w.id]))) return { error: "Expected an answer in the visitor's own words." };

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
    // which question 1 the visitor was asked: "repeat" for a repeat buyer's link (#k=…&g=2), else "new"
    variant,
    ...written,
    ...picks,
    // how far the person got: SENT_STEP = pressed Send; 1-5 = the furthest question answered before leaving
    step: Number.isInteger(step) && step >= 1 && step <= SENT_STEP ? step : SENT_STEP,
  };
  return { record };
}

// The e-mail check reads the whole value before it is cut to length: cut first, "mette@guld.dk" at the end of a long
// company name would survive as "...mette@gul".
function recipientText(value, max) {
  const whole = text(value, 4000);
  return LOOKS_LIKE_EMAIL.test(whole) ? "" : text(whole, max);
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
  const gruppe = GROUPS.has(r.gruppe) ? r.gruppe : "";
  // the link must be the page in one of its stores and carry this customer's own code; a repeat buyer's link, and only
  // a repeat buyer's, carries &g=2 - without it they would be asked whether they have needed more packaging
  const linkOk = Boolean(m && STORE_MARKET[m[1]] && m[2] === token && Boolean(m[3]) === (gruppe === "genkoeb"));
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
    // a repeat buyer's second order, so their answer can be read against how soon they came back
    andetKoeb: DAY.test(String(r.andetKoeb || "")) ? String(r.andetKoeb) : "",
    spor: TRACK_SET.has(r.spor) ? r.spor : "",
    foersteKoebKr: num(r.foersteKoebKr),
    gruppe,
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
    if (!OPTION_IDS.get(q.id).has(r[q.id])) continue;
    target[q.id].answered++;
    target[q.id].counts[r[q.id]]++;
  }
}

/**
 * One answer per customer - per token the latest visit that pressed Send, else the latest visit; without a token, per
 * visit. Answers from staging or from outside the store (origin "staging"/"other") count as tests. Gives the written answers (all three fields,
 * with the customer they came from and the variant they were asked) and the count per option for both taps, overall,
 * by variant, by track (what the first order was) and by market, plus how many of each mailed group have answered -
 * "send" (no second order) and "genkoeb" (repeat buyers) each on their own line. Test answers are left out unless
 * asked for.
 *
 * Called as summarize({ responses, recipients, includeTest }) like customer-survey.js; summarize(records, recipients)
 * works too.
 */
function summarize(arg = {}, maybeRecipients, maybeOptions) {
  const { responses = [], recipients = [], includeTest = false } = Array.isArray(arg)
    ? Object.assign({ responses: arg, recipients: maybeRecipients || [] }, maybeOptions || {})
    : arg || {};
  const byToken = new Map(recipients.map((r) => [r.token, r]));
  // Only the store's page (and the app) is a customer. Staging, and anything posted from elsewhere (a script, curl,
  // another site - the endpoint is public), is kept but counted like a test answer: shown only with the tests.
  const isTest = (r) => Boolean(r.test) || r.origin === "staging" || r.origin === "other";
  const kept = responses.filter((r) => r && (includeTest || !isTest(r)));
  const visits = new Map();
  const loose = [];
  for (const r of kept) {
    if (!r.sid) { loose.push({ r, at: String(r.at) }); continue; }
    const v = visits.get(r.sid);
    if (!v) { visits.set(r.sid, { r, at: String(r.at) }); continue; }
    if (String(r.at) > v.at) v.at = String(r.at);
    if (laterSave(r, v.r)) v.r = r;
  }
  // A customer counts once across visits and devices: the latest visit that pressed Send, else the latest visit. The
  // page keeps its answers per browser tab, so a second click on the mail link opens an empty form; a few letters typed
  // there must not hide the answer the customer already sent. How many visits a code had is kept beside it.
  const sorted = [...visits.values(), ...loose].sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.r);
  const chosen = new Map();
  const visitCount = new Map();
  const unkeyed = [];
  for (const r of sorted) {
    const key = r.token ? `t:${r.token}` : r.sid ? `s:${r.sid}` : "";
    if (!key) { unkeyed.push(r); continue; }
    visitCount.set(key, (visitCount.get(key) || 0) + 1);
    const cur = chosen.get(key);
    if (!cur || (stepOf(cur) < SENT_STEP && stepOf(r) >= SENT_STEP)) chosen.set(key, r);
  }
  const keyOf = (r) => (r.token ? `t:${r.token}` : r.sid ? `s:${r.sid}` : "");
  const picked = [...chosen.values(), ...unkeyed].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const latest = [];
  for (const r of picked) {
    const recipient = r.token ? byToken.get(r.token) || null : null;
    // the question 1 the customer's group should have been asked, against the one the page asked: a repeat buyer whose
    // link lost "&g=2" on the way (a mail program, a forward) answered the non-returners' question
    const expected = recipient ? VARIANTS.find((v) => v.group === recipient.gruppe) : null;
    latest.push(Object.assign({}, r, {
      test: isTest(r),
      visits: visitCount.get(keyOf(r)) || 1,
      variantMismatch: Boolean(expected && expected.id !== variantOf(r)),
      since: String(r.since || ""),
      easier: String(r.easier || ""),
      use: String(r.use || ""),
      variant: variantOf(r),
      recipient,
      track: recipient?.spor || "",
      market: (recipient && marketOf(recipient)) || STORE_MARKET[r.store] || "",
    }));
  }

  const overall = emptyCounts();
  const tracks = new Map();
  const markets = new Map();
  const variants = new Map();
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
    const v = group(variants, r.variant);
    v.answers++;
    tally(v.questions, r);
  }

  const sendGroup = recipients.filter((r) => r.gruppe === "send");
  const mailed = recipients.filter((r) => MAILED.has(r.gruppe));
  const answeredTokens = new Set(latest.filter((r) => r.recipient).map((r) => r.token));
  const fromGroup = (g) => latest.filter((r) => r.recipient && r.recipient.gruppe === g).length;
  // per track and market, "sent" is everyone mailed (both variants); per variant, the group that variant goes to
  const sentBy = (pick) => {
    const out = new Map();
    for (const r of mailed) out.set(pick(r), (out.get(pick(r)) || 0) + 1);
    return out;
  };
  const sentByTrack = sentBy((r) => r.spor || "");
  const sentByMarket = sentBy(marketOf);
  const answeredFromSend = (pick, id) => latest.filter((r) => r.recipient && MAILED.has(r.recipient.gruppe) && pick(r) === id).length;

  const trackIds = [...TRACKS, ""].filter((id) => tracks.has(id) || sentByTrack.has(id));
  const marketIds = [...new Set([...MARKET_ORDER, ...[...markets.keys(), ...sentByMarket.keys()].filter((m) => m).sort(), ""])]
    .filter((id) => markets.has(id) || sentByMarket.has(id));
  const groupRow = (map, sent, pick, id, label) => {
    const g = map.get(id) || { answers: 0, questions: emptyCounts() };
    return { id, label, sent: sent.get(id) || 0, answeredFromSent: answeredFromSend(pick, id), answers: g.answers, questions: g.questions };
  };
  const wrote = (r) => WRITTEN.some((w) => hasWords(r[w.id]));

  return {
    survey: SURVEY_ID,
    variants: VARIANTS.map((v) => ({ id: v.id, label: v.label, group: v.group })),
    writtenQuestions: WRITTEN.map((w) => ({ id: w.id, key: w.key, label: w.label, labelRepeat: w.labelRepeat || w.label, answered: latest.filter((r) => hasWords(r[w.id])).length })),
    questions: QUESTIONS.map((q) => ({
      id: q.id,
      key: q.key,
      label: q.label,
      optional: true,
      answered: overall[q.id].answered,
      options: q.options.map((o) => ({ id: o.id, label: o.label, count: overall[q.id].counts[o.id] })),
    })),
    // the tap counts and the written answers split by the variant asked; sent/answered by the variant's own group
    byVariant: VARIANTS.map((v) => {
      const g = variants.get(v.id) || { answers: 0, questions: emptyCounts() };
      const sent = recipients.filter((r) => r.gruppe === v.group).length;
      return {
        id: v.id, label: v.label, group: v.group, sent, answeredFromSent: fromGroup(v.group), answers: g.answers, questions: g.questions,
        written: Object.fromEntries(WRITTEN.map((w) => [w.id, latest.filter((r) => r.variant === v.id && hasWords(r[w.id])).length])),
      };
    }),
    // answered against sent for each group on the list, each its own line
    groups: [
      { id: "send", label: "No second order (Kom ikke igen)" },
      { id: "genkoeb", label: "Repeat buyers (Kom igen)" },
      { id: "kontrol", label: "Control group (not mailed)" },
    ].map((g) => ({ ...g, recipients: recipients.filter((r) => r.gruppe === g.id).length, answered: fromGroup(g.id) }))
      // a control group only appears when the list has one (the first wave mailed everyone)
      .filter((g) => g.id !== "kontrol" || g.recipients || g.answered),
    byTrack: trackIds.map((id) => groupRow(tracks, sentByTrack, (r) => r.track, id, id || "No track (no personal link)")),
    byMarket: marketIds.map((id) => groupRow(markets, sentByMarket, (r) => r.market, id, id || "Unknown market")),
    // the customers' own words, newest first: all three fields and both taps, with the customer they came from
    written: latest.filter(wrote).map((r) => ({
      at: r.at,
      sid: r.sid,
      token: r.token,
      test: Boolean(r.test),
      since: r.since,
      easier: r.easier,
      use: r.use,
      variant: r.variant,
      lasts: r.lasts || "",
      find: r.find || "",
      step: stepOf(r),
      store: r.store || "",
      lang: r.lang || "",
      origin: r.origin || "",
      // other visits on the same code (a second click on the link, a colleague on a forwarded mail) - this row is the
      // latest that pressed Send, else the latest; the rest stay in the store
      visits: r.visits,
      variantMismatch: r.variantMismatch,
      firma: r.recipient?.firma || "",
      spor: r.track,
      marked: r.market,
      recipient: r.recipient,
    })),
    answers: latest,
    totals: {
      recipients: recipients.length,
      sendGroup: sendGroup.length,
      genkoebGroup: recipients.filter((r) => r.gruppe === "genkoeb").length,
      mailed: mailed.length,
      controlGroup: recipients.filter((r) => r.gruppe === "kontrol").length,
      answers: latest.length,
      fromRecipients: answeredTokens.size,
      fromSendGroup: fromGroup("send"),
      fromGenkoebGroup: fromGroup("genkoeb"),
      fromMailed: latest.filter((r) => r.recipient && MAILED.has(r.recipient.gruppe)).length,
      // the control group was never mailed: an answer from it means a link travelled, and is shown, never hidden
      fromControlGroup: fromGroup("kontrol"),
      anonymous: latest.filter((r) => !r.token).length,
      // answers from a customer whose group should have seen the other question 1 (a link that lost or gained "&g=2")
      variantMismatch: latest.filter((r) => r.variantMismatch).length,
      unknownToken: latest.filter((r) => r.token && !r.recipient).length,
      finished: latest.filter((r) => stepOf(r) >= SENT_STEP).length,
      written: latest.filter(wrote).length,
    },
    answered: [...answeredTokens],
  };
}

module.exports = {
  SURVEY_ID, WRITTEN, QUESTIONS, VARIANTS, SENT_STEP, MIN_LETTERS, TRACKS, STORE_MARKET, MIN_FILL_MS,
  sanitizeSubmission, sanitizeRecipients, summarize,
  // the same rules as the lapsed survey: marking a test answer, and the name a token belongs to (`who`)
  sanitizeMarkTest, isMarkedBy, greetingName,
};
