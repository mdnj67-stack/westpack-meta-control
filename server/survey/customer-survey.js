/**
 * Customer feedback survey ("why have we not seen you for a year") - the pure domain, no I/O.
 *
 * The survey is a page on the stores (a Magento CMS page holding templates/customer-feedback-survey/survey.html),
 * reached through a personal link `…/customer-survey-2026#k=<token>` (the URL key the team gave the page; since
 * 2026-11-25 one page per store, all with that key). It was a blog post until 2026-11-23, when the user had it moved:
 * the blog's categories, tags and recent posts around it looked wrong. Links of the older forms
 * (`…/blog/customer-feedback-2026#k=`, `…/customer-feedback-2026#k=`) are still accepted; no mail went out with either. The token sits after "#" because the store's blog redirects
 * every URL with a query string to itself without it, and a hash works the same on a page. A token says which
 * customer answered; it carries nothing else, and the recipient list that resolves it lives only in this app's own
 * store.
 *
 * Every value a client sends goes through sanitizeSubmission: reasons are a closed list, texts are trimmed and
 * capped, and an e-mail address is kept only from someone who asked to be contacted. The page never tells a visitor
 * that we know who they are (the user, 2026-11-23: "Vi skal ikke fortælle kunden at vi ved hvem de er"), so it asks
 * everyone who says yes for an address, personal link or not, and the one they give is kept.
 */

const SURVEY_ID = "customer-feedback-2026";

// The order is the order on the page. Labels here are for the app; the post carries its own wording per language.
// `details` are the one-tap answers to question 2 for that reason; `single` means only one of them can be picked.
const REASONS = [
  { id: "stock", label: "Still have packaging in stock", single: true, details: [
    { id: "within_3m", label: "Need more within 3 months" }, { id: "3_6m", label: "In 3-6 months" },
    { id: "later", label: "Later than that" }, { id: "unknown", label: "Don't know yet" }] },
  { id: "other_channel", label: "Still order from Westpack, another way", details: [
    { id: "phone", label: "By phone" }, { id: "email", label: "By email" },
    { id: "colleague", label: "On a colleague's account" }, { id: "dealer", label: "Through a reseller" }] },
  { id: "competitor", label: "Moved to another supplier", details: [
    { id: "price", label: "Lower price" }, { id: "speed", label: "Faster delivery" }, { id: "moq", label: "Lower minimum order" },
    { id: "quality", label: "Better quality" }, { id: "range", label: "A range we needed" }, { id: "local", label: "A local supplier" }] },
  { id: "price", label: "Price", details: [
    { id: "products", label: "The products" }, { id: "logo", label: "The logo print" },
    { id: "freight", label: "The freight" }, { id: "moq", label: "The minimum order" }] },
  { id: "delivery", label: "Delivery or delivery time", details: [
    { id: "slow", label: "Delivery time too long" }, { id: "late", label: "Arrived too late" },
    { id: "wrong", label: "Something wrong in the order" }, { id: "freight", label: "Expensive freight" }] },
  { id: "quality", label: "Quality or logo print", details: [
    { id: "product", label: "The product" }, { id: "print", label: "The logo print" },
    { id: "damaged", label: "Damaged on arrival" }, { id: "photo", label: "Looked different from the photo" }] },
  { id: "business_changed", label: "Our business has changed", details: [
    { id: "closed", label: "Closed" }, { id: "sold", label: "Sold" },
    { id: "concept", label: "New concept or range" }, { id: "smaller", label: "Smaller business" }] },
  { id: "other", label: "Other", details: [] },
];
const REASON_IDS = new Set(REASONS.map((r) => r.id));
const REASON_BY_ID = new Map(REASONS.map((r) => [r.id, r]));

const TOKEN = /^[a-z0-9]{6,16}$/;
const SID = /^[a-z0-9]{8,24}$/;
const STORE = /^[a-z]{3}_[a-z]{2}_[a-z]{3}$/;
const LANG = /^[a-z]{2}(-[A-Za-z]{2})?$/;

// The customer's number in Navision (debitornr.; the user, 30/11: "tilføje debitor nr på den enkelte kunde"), so an
// answer can be looked up in Navision. The list script finds it one of two ways, and the app says which:
// "ordre" - one of the customer's webshop order numbers is a Navision customer's first order; "navn" - no order matched,
// but exactly one Navision customer in the same country carries the company's name (legal form ignored). On the
// customers that have both, the two agreed 2,010 times out of 2,015; the five were companies with two numbers.
const DEBITOR = /^[A-Za-z0-9-]{1,20}$/;
const DEBITOR_SOURCES = new Set(["ordre", "navn"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// The first answer is saved on the first tap, so this only has to catch a script, not a fast reader.
const MIN_FILL_MS = 1200;

// An answer is kept as the customer wrote it, emoji included (they live in Blob, not in the store's utf8mb3 database).
// Only half a surrogate pair goes - one the cap cut in two, or a broken client - since that is not text.
function text(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+\n/g, "\n")
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
}

/**
 * Returns { record } for an answer worth storing, { drop: reason } for one to swallow silently (a bot: the
 * client still gets a success, so it learns nothing), or { error } for a malformed request.
 */
function sanitizeSubmission(input = {}, { now = Date.now() } = {}) {
  if (!input || typeof input !== "object") return { error: "Expected an object." };
  if (String(input.hp || "").trim()) return { drop: "honeypot" };
  const fillMs = Number(input.ms);
  if (Number.isFinite(fillMs) && fillMs >= 0 && fillMs < MIN_FILL_MS) return { drop: "too_fast" };
  // Since 2026-11-13 the post asks for a written answer only (the user: "skrevne og specifikke svar ... har mere
  // værdi"), so an answer carries no reason; then its own words are required. A reason, when sent, must be known.
  const reason = String(input.reason || "");
  const written = text(input.followup, 1500);
  if (reason && !REASON_IDS.has(reason)) return { error: "Unknown reason." };
  if (!reason && written.replace(/\s/g, "").length < 3) return { error: "Expected an answer in the visitor's own words." };
  const rawToken = String(input.k || "").toLowerCase().trim();
  const test = rawToken === "test";
  const token = test ? null : TOKEN.test(rawToken) ? rawToken : null;
  const contact = input.contact === "yes" ? "yes" : input.contact === "no" ? "no" : "";
  const email = text(input.email, 200);
  // the one-tap answers to the old question 2: only the ones that exist for this reason, each once
  const def = REASON_BY_ID.get(reason) || { details: [] };
  const allowed = new Set(def.details.map((d) => d.id));
  let details = [...new Set((Array.isArray(input.details) ? input.details : []).map(String).filter((d) => allowed.has(d)))];
  if (def.single) details = details.slice(0, 1);
  const sid = String(input.sid || "").toLowerCase();
  const step = Number(input.step);
  const record = {
    survey: SURVEY_ID,
    at: new Date(now).toISOString(),
    token,
    // one page visit; an answer saved after each question is the same answer, so it counts once
    sid: SID.test(sid) ? sid : null,
    test,
    store: STORE.test(String(input.store || "")) ? String(input.store) : "",
    lang: LANG.test(String(input.lang || "")) ? String(input.lang) : "",
    reason,
    details,
    other: reason === "other" ? text(input.other, 200) : "",
    followup: written,
    contact,
    // how far the person got: 3 = finished; anything less stopped before the last question
    step: [1, 2, 3].includes(step) ? step : 3,
  };
  if (contact === "yes" && EMAIL.test(email)) record.email = email;
  return { record };
}

/**
 * Answers that came back as replies to the survey mail (26/11, the user: "kan du tage de svar der er kommet på mail med
 * i biblen"). The app's import script reads the shared mailbox in Outlook, keeps written replies from people the mail
 * went to (no bounces, no automatic replies), cuts the quoted mail off and sends { answers: [{ mailId, token,
 * receivedAt, text }] }. Each becomes an answer with `source: "mail"`, stored under a name made from the mail's own id,
 * so importing the same mail again rewrites the same file instead of adding a second answer. The token must be one the
 * survey knows; store and language come from that recipient. Returns { records, skipped }.
 */
const MAIL_ID = /^[a-f0-9]{16,40}$/;
function sanitizeMailAnswers(input = {}, { recipients = [] } = {}) {
  const list = Array.isArray(input && input.answers) ? input.answers : null;
  if (!list) return { error: "Expected { answers: [{ mailId, token, receivedAt, text }] }." };
  if (list.length > 200) return { error: "At most 200 mail answers at a time." };
  const byToken = new Map(recipients.map((r) => [r.token, r]));
  const records = [];
  const skipped = [];
  for (const a of list) {
    const mailId = String((a && a.mailId) || "").toLowerCase();
    const token = String((a && a.token) || "").toLowerCase();
    const at = String((a && a.receivedAt) || "");
    const words = text(a && a.text, 4000);
    if (!MAIL_ID.test(mailId)) { skipped.push({ mailId, why: "mail id" }); continue; }
    if (!byToken.has(token)) { skipped.push({ mailId, why: "unknown link" }); continue; }
    if (!AT.test(at)) { skipped.push({ mailId, why: "time" }); continue; }
    if (words.replace(/\s/g, "").length < 3) { skipped.push({ mailId, why: "no words" }); continue; }
    const r = byToken.get(token);
    records.push({
      name: `mail-${mailId}`,
      record: {
        survey: SURVEY_ID, at, token, sid: `m${mailId.slice(0, 23)}`, test: false, source: "mail", mailId,
        store: r.store || "", lang: r.lang || "", reason: "", details: [], other: "", followup: words, contact: "", step: 3,
      },
    });
  }
  return { records, skipped };
}

/**
 * The company name the page greets and thanks, as a person would write it: "Guldsmed Hugo Mortensen" for
 * "Guldsmed Hugo Mortensen ApS" (name-print's cleanName, without the lid's length limit). cleanName also turns away a
 * web address and a few words that would be ugly on a public image; these are our own customers' registered names,
 * so a name it turns away is greeted as registered ("Fatima.dk"), and only a dash or an e-mail address greets no one.
 */
function greetingName(raw) {
  const { cleanName } = require("../email/name-print");
  const clean = cleanName(raw, 120);
  if (clean) return clean;
  const s = String(raw || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return /@/.test(s) || (s.match(/\p{L}/gu) || []).length < 2 ? "" : s;
}

function sanitizeRecipient(r = {}) {
  const token = String(r.token || "").toLowerCase();
  if (!TOKEN.test(token)) return null;
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  const debitor = String(r.debitor ?? "").trim();
  const hasDebitor = DEBITOR.test(debitor);
  return {
    token,
    debitor: hasDebitor ? debitor : "",
    debitorKilde: hasDebitor && DEBITOR_SOURCES.has(r.debitorKilde) ? r.debitorKilde : "",
    rank: num(r.rank),
    firma: text(r.firma, 160),
    kontakt: text(r.kontakt, 160),
    land: text(r.land, 80),
    marked: text(r.marked, 4),
    store: STORE.test(String(r.store || "")) ? String(r.store) : "",
    lang: LANG.test(String(r.lang || "")) ? String(r.lang) : "",
    livstid: num(r.livstid),
    ordrer: num(r.ordrer),
    sidsteOrdre: /^\d{4}-\d{2}-\d{2}$/.test(String(r.sidsteOrdre || "")) ? String(r.sidsteOrdre) : "",
    link: /^https:\/\/www\.westpack\.com\/[a-z_]+\/(?:blog\/)?[a-z0-9-]+#k=[a-z0-9]+$/.test(String(r.link || "")) ? String(r.link) : "",
  };
}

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

function detailLabel(reason, id) {
  return REASON_BY_ID.get(reason)?.details.find((d) => d.id === id)?.label || id;
}

/**
 * One row per answer. The post saves after every question, so a visit is one answer however many saves it made
 * (keyed on the visit), and a customer with a personal link counts once across visits and devices (keyed on the
 * token). Test answers are left out unless asked for.
 *
 * Within a visit the save that got furthest wins, and among equals the latest: the last save carries the whole answer,
 * and the first one can reach the server after it (a cold start on the first request while the customer taps "No"),
 * which on time alone would turn a finished answer into one that stopped before the contact question. Between a
 * customer's visits the later visit wins, timed by its last save.
 *
 * Only the store's page (and the app) is a customer. Staging, and anything posted from elsewhere (origin "staging" /
 * "other": a script, curl, another site - the submit endpoint is public), is kept but counted like a test answer, as
 * in new-customer-survey.js. On 8/12/2026 52 answers arrived in 23 minutes from outside the store, all "price" with no
 * words, no visit id, no store and no language, and showed as 98 % of the reasons. Replies imported from the mail
 * carry no origin and still count.
 */
function summarize({ responses = [], recipients = [], includeTest = false } = {}) {
  const byToken = new Map(recipients.map((r) => [r.token, r]));
  const isTest = (r) => Boolean(r.test) || r.origin === "staging" || r.origin === "other";
  const kept = responses.filter((r) => r && (includeTest || !isTest(r)));
  const stepOf = (r) => r.step || 3;
  const visits = new Map();
  const loose = [];
  for (const r of kept) {
    if (!r.sid) { loose.push({ r, at: String(r.at) }); continue; }
    const v = visits.get(r.sid);
    if (!v) { visits.set(r.sid, { r, at: String(r.at) }); continue; }
    if (String(r.at) > v.at) v.at = String(r.at);
    if (stepOf(r) > stepOf(v.r) || (stepOf(r) === stepOf(v.r) && String(r.at) > String(v.r.at))) v.r = r;
  }
  const sorted = [...visits.values(), ...loose].sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.r);
  const latest = [];
  const seen = new Set();
  for (const r of sorted) {
    // a reply to the mail is an answer of its own, beside what the same customer wrote on the page
    const key = r.source === "mail" ? `m:${r.sid}` : r.token ? `t:${r.token}` : r.sid ? `s:${r.sid}` : "";
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const details = Array.isArray(r.details) ? r.details : [];
    latest.push(Object.assign({}, r, {
      details,
      detailLabels: details.map((d) => detailLabel(r.reason, d)),
      recipient: r.token ? byToken.get(r.token) || null : null,
    }));
  }
  const counts = Object.fromEntries(REASONS.map((r) => [r.id, 0]));
  const detailCounts = {};
  for (const r of latest) {
    if (r.reason) counts[r.reason] = (counts[r.reason] || 0) + 1;
    for (const d of r.details) detailCounts[`${r.reason}:${d}`] = (detailCounts[`${r.reason}:${d}`] || 0) + 1;
  }
  const answeredTokens = new Set(latest.filter((r) => r.recipient).map((r) => r.token));
  return {
    survey: SURVEY_ID,
    reasons: REASONS.map((r) => ({
      id: r.id,
      label: r.label,
      count: counts[r.id] || 0,
      details: r.details.map((d) => ({ id: d.id, label: d.label, count: detailCounts[`${r.id}:${d.id}`] || 0 })),
    })),
    answers: latest,
    totals: {
      recipients: recipients.length,
      withDebitor: recipients.filter((r) => r.debitor).length,
      answers: latest.length,
      fromRecipients: answeredTokens.size,
      anonymous: latest.filter((r) => !r.token).length,
      unknownToken: latest.filter((r) => r.token && !r.recipient).length,
      wantsContact: latest.filter((r) => r.contact === "yes").length,
      written: latest.filter((r) => !r.reason).length,
      fromMail: latest.filter((r) => r.source === "mail").length,
      finished: latest.filter((r) => (r.step || 3) >= 3).length,
    },
    answered: [...answeredTokens],
  };
}

/**
 * Which answers to mark as a test, from what the app sends: { answers: [{ sid, at }] }. A visit is marked by its id,
 * so every save of it moves at once; an answer saved before visits had ids is marked by its exact time. Up to 100.
 */
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
function sanitizeMarkTest(input = {}) {
  const list = Array.isArray(input && input.answers) ? input.answers : null;
  if (!list || !list.length) return { error: "Expected { answers: [{ sid, at }] }." };
  if (list.length > 100) return { error: "At most 100 answers at a time." };
  const sids = new Set();
  const ats = new Set();
  for (const a of list) {
    const sid = String((a && a.sid) || "").toLowerCase();
    const at = String((a && a.at) || "");
    if (SID.test(sid)) sids.add(sid);
    else if (AT.test(at)) ats.add(at);
    else return { error: "Each answer needs its visit id or its time." };
  }
  return { sids, ats };
}
function isMarkedBy(record, { sids, ats }) {
  if (!record || record.test) return false;
  return record.sid ? sids.has(record.sid) : ats.has(record.at);
}

/**
 * What came back from the survey mail, per customer (27/11, the user: "tælle hvor mange gange vi bliver afvist i
 * indbakken ... om de er lukket eller der er skiftet rundt i ansvar"). The app's script (mail-afvisninger.js) reads the
 * shared mailbox, matches every bounce and automatic reply to the customer it was sent to, sorts it into one kind and
 * sends the whole picture each time: { sentTokens, items: [{ token, kind, source, at }] }. The document is replaced,
 * never merged, so a customer the script has re-sorted cannot keep an old row. No address is sent or kept here - which
 * mailbox bounced, and the new contact an automatic reply names, stay in the local list.
 *
 * A bounce is read from the receiving server's own words, so "the domain does not exist" is a fact about DNS, not a
 * guess; the script checks it in DNS once more. Grouped for the question that was asked: closed, or a new person.
 */
const DELIVERY_GROUPS = [
  { id: "closed", label: "Closed, or probably closed" },
  { id: "moved", label: "The contact has changed" },
  { id: "abandoned", label: "The mail is abandoned" },
  { id: "data", label: "Our data, or a passing error" },
  { id: "arrived", label: "Arrived: away, or a helpdesk's receipt" },
];
const DELIVERY_KINDS = [
  { id: "closed", group: "closed", label: "Automatic reply: the shop has closed" },
  { id: "domain_gone", group: "closed", label: "The company's domain no longer exists" },
  { id: "contact_left", group: "moved", label: "Automatic reply: the person has left (often naming a new contact)" },
  { id: "mailbox_gone", group: "moved", label: "The address no longer exists, but the company's domain works" },
  { id: "no_mail_server", group: "abandoned", label: "The domain has no mail server any more" },
  { id: "mailbox_full", group: "abandoned", label: "The mailbox is full and not emptied" },
  { id: "private_gone", group: "data", label: "A private address (gmail, orange …) that no longer exists" },
  { id: "typo", group: "data", label: "The address in our data is broken" },
  { id: "blocked", group: "data", label: "Refused by the recipient's server on policy grounds" },
  { id: "temporary", group: "data", label: "A passing error - the mail can be sent again" },
  { id: "away", group: "arrived", label: "Out of office or on leave" },
  { id: "receipt", group: "arrived", label: "A helpdesk's \"we have received your email\"" },
];
const KIND_RANK = new Map(DELIVERY_KINDS.map((k, i) => [k.id, i]));
const KIND_BY_ID = new Map(DELIVERY_KINDS.map((k) => [k.id, k]));

function sanitizeDelivery(input = {}, { recipients = [], now = Date.now() } = {}) {
  const sent = Array.isArray(input && input.sentTokens) ? input.sentTokens : null;
  const items = Array.isArray(input && input.items) ? input.items : null;
  if (!sent || !items) return { error: "Expected { sentTokens: [...], items: [{ token, kind, source, at }] }." };
  if (sent.length > 5000 || items.length > 5000) return { error: "At most 5,000 customers." };
  const known = new Set(recipients.map((r) => r.token));
  const sentTokens = [...new Set(sent.map((t) => String(t || "").toLowerCase()).filter((t) => known.has(t)))];
  const mailed = new Set(sentTokens);
  const byToken = new Map();
  const skipped = [];
  for (const it of items) {
    const token = String((it && it.token) || "").toLowerCase();
    const kind = String((it && it.kind) || "");
    const at = String((it && it.at) || "");
    const source = it && (it.source === "bounce" || it.source === "autoreply") ? it.source : "";
    if (!mailed.has(token)) { skipped.push({ token, why: "not mailed" }); continue; }
    if (!KIND_BY_ID.has(kind)) { skipped.push({ token, why: "kind" }); continue; }
    if (!source) { skipped.push({ token, why: "source" }); continue; }
    if (!AT.test(at)) { skipped.push({ token, why: "time" }); continue; }
    // one row per customer: the strongest sign wins (a bounce from one address, a receipt from another)
    const prev = byToken.get(token);
    if (!prev || KIND_RANK.get(kind) < KIND_RANK.get(prev.kind)) byToken.set(token, { token, kind, source, at });
  }
  return { doc: { survey: SURVEY_ID, updatedAt: new Date(now).toISOString(), sentTokens, items: [...byToken.values()] }, skipped };
}

// How long the customer had been silent when mailed, from the last webshop order on the recipient list.
const SILENCE_BANDS = [
  { id: "m12_18", label: "12-18 months", below: 18 },
  { id: "m18_30", label: "18-30 months", below: 30 },
  { id: "m30_48", label: "2½-4 years", below: 48 },
  { id: "m48", label: "4 years or more", below: Infinity },
];

function summarizeDelivery(doc, { recipients = [], answered = [], now = Date.now() } = {}) {
  if (!doc || !Array.isArray(doc.sentTokens)) return null;
  const byToken = new Map(recipients.map((r) => [r.token, r]));
  const mailed = new Set(doc.sentTokens);
  const items = (Array.isArray(doc.items) ? doc.items : [])
    .filter((i) => i && KIND_BY_ID.has(i.kind) && mailed.has(i.token))
    .map((i) => Object.assign({}, i, { label: KIND_BY_ID.get(i.kind).label, group: KIND_BY_ID.get(i.kind).group, recipient: byToken.get(i.token) || null }))
    .sort((a, b) => KIND_RANK.get(a.kind) - KIND_RANK.get(b.kind) || String(a.recipient?.firma || "").localeCompare(String(b.recipient?.firma || "")));
  const notReached = new Set(items.filter((i) => i.group !== "arrived").map((i) => i.token));
  const closed = new Set(items.filter((i) => i.group === "closed").map((i) => i.token));
  const bands = SILENCE_BANDS.map((b) => ({ id: b.id, label: b.label, mailed: 0, notReached: 0, closed: 0 }));
  for (const token of mailed) {
    const t = Date.parse(byToken.get(token)?.sidsteOrdre || "");
    if (!Number.isFinite(t)) continue;
    const months = (now - t) / (30.44 * 86400000);
    const band = bands[SILENCE_BANDS.findIndex((b) => months < b.below)];
    band.mailed++;
    if (notReached.has(token)) band.notReached++;
    if (closed.has(token)) band.closed++;
  }
  return {
    updatedAt: doc.updatedAt || null,
    mailed: mailed.size,
    mailedTokens: [...mailed],
    answered: answered.filter((t) => mailed.has(t)).length,
    notReached: notReached.size,
    groups: DELIVERY_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      count: items.filter((i) => i.group === g.id).length,
      kinds: DELIVERY_KINDS.filter((k) => k.group === g.id).map((k) => ({ id: k.id, label: k.label, count: items.filter((i) => i.kind === k.id).length })),
    })),
    bands: bands.filter((b) => b.mailed),
    items,
  };
}

module.exports = { SURVEY_ID, REASONS, MIN_FILL_MS, sanitizeSubmission, sanitizeRecipients, summarize, sanitizeMarkTest, isMarkedBy, greetingName, sanitizeMailAnswers, DELIVERY_GROUPS, DELIVERY_KINDS, sanitizeDelivery, summarizeDelivery };
