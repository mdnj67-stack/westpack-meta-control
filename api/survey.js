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
const APP_ORIGIN = /^https:\/\/project-4fcxa\.vercel\.app$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_BYTES = 8192;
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
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > limit) { reject(new Error("too large")); req.destroy(); } });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

async function readJson(req, limit) {
  const text = await readText(req, limit);
  if (text.length > limit) throw new Error("too large");
  return JSON.parse(text || "{}");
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
    const out = survey.sanitizeSubmission(input);
    if (out.error) return sendJson(res, 400, { error: out.error });
    if (out.drop) return sendJson(res, 200, { ok: true });
    out.record.origin = STORE_ORIGIN.test(req.headers.origin || "") ? "store" : APP_ORIGIN.test(req.headers.origin || "") ? "app" : "other";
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
    const out = survey.sanitizeRecipients(input.recipients);
    if (out.error) return sendJson(res, 400, { error: out.error });
    try {
      const doc = await store.writeRecipients(survey.SURVEY_ID, out.recipients);
      return sendJson(res, 200, { ok: true, count: doc.recipients.length, updatedAt: doc.updatedAt, store: { mode: store.storeMode() } });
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
