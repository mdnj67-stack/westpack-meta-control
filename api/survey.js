/**
 * Customer surveys. `?survey=` picks the domain module; every action below then works on that survey's own files:
 *   (none) or customer-feedback-2026   the lapsed-customer survey (server/survey/customer-survey.js)
 *   new-customer-2026                  new customers without a second order (server/survey/new-customer-survey.js);
 *                                      the mail imports (import_mail, import_delivery) are the lapsed survey's only
 *   anything else                      400, never a fallback to another survey's answers
 *
 * Public, called from the survey page on the stores:
 *   POST ?action=submit            one answer (text/plain JSON, so the browser sends no preflight)
 *   GET  ?action=who&k=<token>     the company a personal link belongs to, so the page can greet it by name, as a
 *                                  person would write it (survey.greetingName: "Guldsmed Hugo Mortensen", not "... ApS")
 *
 * Logged in (the app):
 *   GET  ?action=results[&test=1]  recipients, answers (one per customer) and the count per reason, plus `unreadable`:
 *                                  saved answers that could not be read this time (never dropped in silence)
 *   POST ?action=recipients        replaces the recipient list: { recipients: [...] }
 *   POST ?action=mark_test         { answers: [{ sid, at }] } - marks those answers as a test, in place; deletes nothing
 *   POST ?action=import_mail       { answers: [{ mailId, token, receivedAt, text }] } - replies to the survey mail, as
 *                                  answers marked "mail"; the same mail imported again rewrites its own answer
 *   POST ?action=delete_test       { confirm: "delete-test-answers", dryRun? } - deletes every answer marked as a test,
 *                                  for good; an answer that cannot be read is kept
 *   POST ?action=import_delivery   { sentTokens, items: [{ token, kind, source, at }] } - who was mailed, and what came
 *                                  back (bounces, automatic replies) sorted per customer; replaces the last import.
 *                                  `results` returns it as `delivery`
 *
 * Nothing here writes to Klaviyo, Magento or Navision. An answer is stored in this app's own Blob store only.
 */
const { getConfig } = require("../server/lib/config");
const { requireAuth } = require("../server/lib/auth");
const { sendJson } = require("../server/lib/http");
const lapsedSurvey = require("../server/survey/customer-survey");
const newCustomerSurvey = require("../server/survey/new-customer-survey");
const store = require("../server/survey/survey-store");

// A request without `survey=` is the lapsed-customer survey, as every call was before the second survey existed.
const SURVEYS = { [lapsedSurvey.SURVEY_ID]: lapsedSurvey, [newCustomerSurvey.SURVEY_ID]: newCustomerSurvey };
const DEFAULT_SURVEY = lapsedSurvey.SURVEY_ID;

const STORE_ORIGIN = /^https:\/\/www\.westpack\.com$|^https:\/\/westpack-staging\.wexohosting\.com$/;
const STAGING_ORIGIN = /^https:\/\/westpack-staging\.wexohosting\.com$/;
const APP_ORIGIN = /^https:\/\/project-4fcxa\.vercel\.app$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
// Where an answer came from: the live store, staging, the app, or anything else (a script, curl, another site). The
// new-customer survey counts only the store and the app as customers' answers (survey.summarize).
const originOf = (origin) => (STAGING_ORIGIN.test(origin) ? "staging" : STORE_ORIGIN.test(origin) ? "store" : APP_ORIGIN.test(origin) ? "app" : "other");
// Characters, not bytes: three full answers of 1,500 characters, dense with quotes or line breaks, are ~9,000 escaped.
const MAX_BYTES = 16384;
// The page each survey's links point at. A recipient list for one survey must not carry another survey's links.
const PAGE_OF = { [lapsedSurvey.SURVEY_ID]: "customer-survey-2026", [newCustomerSurvey.SURVEY_ID]: "new-customer-survey-2026" };
const linkPage = (link) => (String(link || "").match(/^https?:\/\/[^/]+\/[a-z]{3}_[a-z]{2}_[a-z]{3}\/([a-z0-9-]+)(?:[#?]|$)/) || [])[1] || "";
const MAX_RECIPIENT_BYTES = 2 * 1024 * 1024;

function cors(req, res) {
  const origin = req.headers.origin || "";
  if (STORE_ORIGIN.test(origin) || APP_ORIGIN.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type");
  }
}

function readText(req, limit) {
  if (typeof req.body === "string") return Promise.resolve(req.body);
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString("utf8"));
  if (req.body && typeof req.body === "object") return Promise.resolve(JSON.stringify(req.body));
  // the chunks are kept as bytes and decoded once: a chunk can end inside "æ", and decoding each on its own breaks it
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => { chunks.push(Buffer.from(c)); size += c.length; if (size > limit * 4) { reject(new Error("too large")); req.destroy(); } });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// An object, or an error: `null`, an array or a number as the body is a malformed request, never a crash.
async function readJson(req, limit) {
  const text = await readText(req, limit);
  if (text.length > limit) throw new Error("too large");
  const value = JSON.parse(text || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
  return value;
}

module.exports = async function handler(req, res) {
  cors(req, res);
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const q = new URL(req.url, "http://x").searchParams;
  const action = q.get("action") || "";
  res.setHeader("Cache-Control", "no-store");
  const surveyId = q.get("survey") || DEFAULT_SURVEY;
  const survey = Object.prototype.hasOwnProperty.call(SURVEYS, surveyId) ? SURVEYS[surveyId] : null;
  if (!survey) return sendJson(res, 400, { error: "Unknown survey." });

  if (action === "submit") {
    if (req.method !== "POST") return sendJson(res, 405, { error: "POST only." });
    let input;
    try { input = await readJson(req, MAX_BYTES); } catch { return sendJson(res, 400, { error: "Expected a small JSON body." }); }
    // a body built to break the sanitiser (an object whose toString is not a function) is a bad request, not a 500
    let out;
    try { out = survey.sanitizeSubmission(input); } catch { return sendJson(res, 400, { error: "Expected a small JSON body." }); }
    if (out.error) return sendJson(res, 400, { error: out.error });
    if (out.drop) return sendJson(res, 200, { ok: true });
    out.record.origin = originOf(req.headers.origin || "");
    try { await store.writeResponse(survey.SURVEY_ID, out.record); } catch { return sendJson(res, 503, { error: "The answer could not be saved. Try again in a moment." }); }
    return sendJson(res, 200, { ok: true });
  }

  if (action === "who") {
    if (req.method !== "GET") return sendJson(res, 405, { error: "GET only." });
    const k = String(q.get("k") || "").toLowerCase();
    if (!/^[a-z0-9]{6,16}$/.test(k)) return sendJson(res, 200, { known: false });
    try {
      const doc = await store.readRecipients(survey.SURVEY_ID);
      const hit = doc.recipients.find((r) => r.token === k);
      return sendJson(res, 200, hit ? { known: true, firma: survey.greetingName(hit.firma) } : { known: false });
    } catch { return sendJson(res, 200, { known: false }); }
  }

  const config = getConfig();
  if (!requireAuth(req, res, config)) return;

  if (action === "results") {
    if (req.method !== "GET") return sendJson(res, 405, { error: "GET only." });
    try {
      // what came back from the mail is a side panel: if it cannot be read, the answers still show, and the page says so.
      // Only the lapsed survey has one (the new-customer survey takes no mail import).
      const withDelivery = typeof survey.summarizeDelivery === "function";
      const [doc, files, deliveryDoc] = await Promise.all([
        store.readRecipients(survey.SURVEY_ID),
        store.readResponseFiles(survey.SURVEY_ID),
        withDelivery ? store.readDelivery(survey.SURVEY_ID).catch(() => ({ unreadable: true })) : null,
      ]);
      const summary = survey.summarize({ responses: files.records, recipients: doc.recipients, includeTest: q.get("test") === "1" });
      const delivery = !withDelivery || (deliveryDoc && deliveryDoc.unreadable) ? null : survey.summarizeDelivery(deliveryDoc, { recipients: doc.recipients, answered: summary.answered });
      return sendJson(res, 200, Object.assign(summary, { unreadable: files.unreadable, recipients: doc.recipients, recipientsUpdatedAt: doc.updatedAt, delivery, deliveryUnreadable: Boolean(deliveryDoc && deliveryDoc.unreadable), store: { mode: store.storeMode() } }));
    } catch (e) { return sendJson(res, 502, { error: e.message }); }
  }

  if (action === "recipients") {
    if (req.method !== "POST") return sendJson(res, 405, { error: "POST only." });
    let input;
    try { input = await readJson(req, MAX_RECIPIENT_BYTES); } catch { return sendJson(res, 400, { error: "Expected JSON under 2 MB." }); }
    // The upload REPLACES the survey's list, so it is refused rather than half-applied: a list whose links point at
    // another survey's page (sent without the right `survey=`), a list that keeps no rows, and - for the new-customer
    // survey - a list that loses any row or link on the way in.
    const raw = Array.isArray(input.recipients) ? input.recipients : [];
    const otherPages = new Set(Object.values(PAGE_OF).filter((p) => p !== PAGE_OF[survey.SURVEY_ID]));
    const foreign = raw.filter((r) => r && typeof r === "object" && otherPages.has(linkPage(r.link)));
    if (foreign.length) return sendJson(res, 400, { error: `${foreign.length} link(s) point at the page ${linkPage(foreign[0].link)}, not ${PAGE_OF[survey.SURVEY_ID]}. Upload them with the survey= they belong to; nothing was changed.` });
    const out = survey.sanitizeRecipients(input.recipients);
    if (out.error) return sendJson(res, 400, { error: out.error });
    if (!out.recipients.length) return sendJson(res, 400, { error: "No recipient in the upload could be read; the stored list was left as it is." });
    const dropped = raw.length - out.recipients.length;
    const lostLinks = out.recipients.filter((r) => !r.link).length;
    if (survey.SURVEY_ID === newCustomerSurvey.SURVEY_ID && (dropped || lostLinks)) {
      return sendJson(res, 400, { error: `${dropped} row(s) could not be read and ${lostLinks} link(s) were not valid; the stored list was left as it is.` });
    }
    try {
      const doc = await store.writeRecipients(survey.SURVEY_ID, out.recipients);
      return sendJson(res, 200, { ok: true, count: doc.recipients.length, dropped, updatedAt: doc.updatedAt, store: { mode: store.storeMode() } });
    } catch (e) { return sendJson(res, 502, { error: e.message }); }
  }

  if (action === "mark_test") {
    if (req.method !== "POST") return sendJson(res, 405, { error: "POST only." });
    let input;
    try { input = await readJson(req, MAX_BYTES); } catch { return sendJson(res, 400, { error: "Expected a small JSON body." }); }
    const sel = survey.sanitizeMarkTest(input);
    if (sel.error) return sendJson(res, 400, { error: sel.error });
    try {
      const out = await store.markResponsesTest(survey.SURVEY_ID, (r) => survey.isMarkedBy(r, sel));
      return sendJson(res, 200, Object.assign({ ok: true }, out));
    } catch (e) { return sendJson(res, 502, { error: e.message }); }
  }

  if (action === "import_mail") {
    if (req.method !== "POST") return sendJson(res, 405, { error: "POST only." });
    if (typeof survey.sanitizeMailAnswers !== "function") return sendJson(res, 400, { error: "This survey takes no mail import." });
    let input;
    try { input = await readJson(req, MAX_RECIPIENT_BYTES); } catch { return sendJson(res, 400, { error: "Expected JSON under 2 MB." }); }
    try {
      const doc = await store.readRecipients(survey.SURVEY_ID);
      const out = survey.sanitizeMailAnswers(input, { recipients: doc.recipients });
      if (out.error) return sendJson(res, 400, { error: out.error });
      for (const { name, record } of out.records) await store.writeNamedResponse(survey.SURVEY_ID, name, record);
      return sendJson(res, 200, { ok: true, written: out.records.length, skipped: out.skipped });
    } catch (e) { return sendJson(res, 502, { error: e.message }); }
  }

  if (action === "import_delivery") {
    if (req.method !== "POST") return sendJson(res, 405, { error: "POST only." });
    if (typeof survey.sanitizeDelivery !== "function") return sendJson(res, 400, { error: "This survey takes no mail import." });
    let input;
    try { input = await readJson(req, MAX_RECIPIENT_BYTES); } catch { return sendJson(res, 400, { error: "Expected JSON under 2 MB." }); }
    try {
      const doc = await store.readRecipients(survey.SURVEY_ID);
      const out = survey.sanitizeDelivery(input, { recipients: doc.recipients });
      if (out.error) return sendJson(res, 400, { error: out.error });
      await store.writeDelivery(survey.SURVEY_ID, out.doc);
      return sendJson(res, 200, { ok: true, mailed: out.doc.sentTokens.length, items: out.doc.items.length, skipped: out.skipped });
    } catch (e) { return sendJson(res, 502, { error: e.message }); }
  }

  if (action === "delete_test") {
    if (req.method !== "POST") return sendJson(res, 405, { error: "POST only." });
    let input;
    try { input = await readJson(req, MAX_BYTES); } catch { return sendJson(res, 400, { error: "Expected a small JSON body." }); }
    // named in the body, so no stray call can delete anything
    if (input.confirm !== "delete-test-answers") return sendJson(res, 400, { error: 'Send { confirm: "delete-test-answers" } to delete the test answers.' });
    try {
      const out = await store.deleteTestResponses(survey.SURVEY_ID, { dryRun: input.dryRun === true });
      return sendJson(res, 200, Object.assign({ ok: true }, out));
    } catch (e) { return sendJson(res, 502, { error: e.message }); }
  }

  return sendJson(res, 400, { error: "Unknown action." });
};
