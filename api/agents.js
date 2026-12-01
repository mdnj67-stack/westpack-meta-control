// Agents. `?action=` dispatch:
//
//   GET  overview          - what needs a person now: the watchdog's open items, recent email checks
//   GET  watchdog          - the last watchdog run in full
//   GET  watchdog_run      - the hourly cron (CRON_SECRET only)
//   POST watchdog_run      - run every check now, from the page
//   POST watchdog_mute     - { checkId, itemKey, note } quiet one item until its state changes
//   POST watchdog_unmute   - { checkId, itemKey }
//   GET  email_checks      - recent email checks
//   GET  email_check       - { id } one check in full
//   POST email_check       - { country, templateId } or { country, html, name } -> instant checks, review started
//   POST email_check_poll  - { id } -> the review, once the model has finished
//   GET  brief             - today's morning brief, as the page shows it
//   GET  brief_tick        - the weekday-morning cron (CRON_SECRET only): collect, write, finish
//   POST brief_tick        - the page following a brief being written: finishes it, starts nothing
//   POST brief_run         - "Run again now": read every source afresh and write the brief at once
//   POST brief_local       - { calendar, mail, heldBack, readAt } from the user's computer, then a tick
//   POST brief_settings    - { createTasks } whether the to-dos go into Asana
//   GET  my_tasks          - the token owner's My Tasks as Asana has it (sections, order, open tasks)
//   GET  day_plan          - today's day plan, as the page shows it (the cron makes it after the brief)
//   POST day_plan_run      - "Planlæg dagen igen": read My Tasks afresh and plan at once
//   POST day_plan_tick     - the page following a plan being made or written to Asana: starts nothing new
//   POST day_plan_settings - { applyToAsana, workdayStart, workdayEnd, lunchStart, lunchEnd }
//   POST agent_task_done   - { taskGid, comment } an agent (a Claude session) has done a task tagged "🤖 Agent":
//                            the comment goes on the task and the tag becomes "🤖 Agent: tjek" for the user to check
//   GET  control           - the Kontrolrum: the PC runner's state, the runs, and the day plan
//   GET  run               - { id } one run in full
//   POST run_start         - { id, kind: task|prompt, taskGid, taskName, taskUrl, what, note, prompt, sig } queue a run
//   POST run_answer        - { id, answer, sig } answer a run's question; it is queued again to resume
//   POST run_cancel        - { id }   POST run_close - { id } (the user has looked at the result)
//   POST run_takeover      - { id } stop the agent if working, let go of the task; answers the chat link to open
//   POST runner_poll / runner_claim / runner_progress / runner_done - the PC runner (scripts/agent-runner.js)
//   POST runner_orphans / runner_recover - on start, the runner queues again the runs it was stopped in the middle of
//   POST runner_opened     - { id, missing } the runner opened a conversation the user asked for with "tag over" in Asana
//                            (runner_poll answers `open` with those; the inbox scan in runner_poll also reads "send" /
//                            "send ikke" for proposed comments - server/agents/agent-inbox.js)
//   POST comment_approve   - { id, text? } send a comment an agent proposed for a colleague's task (the user only:
//                            refused to a request from an agent run); POST comment_drop - { id } do not send it
//
// Read-only towards Meta, Klaviyo and the stores. Nothing here pauses, edits, creates or sends. The writes outside
// this app are all in the Asana token owner's own My Tasks: the morning brief's to-dos, and the day plan's order,
// dates and agent tag (server/agents/day-plan.js says what it never does). The one exception is comment_approve: a
// comment on a colleague's task, posted only when the user presses Send on it (server/agents/comment-approval.js).

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { getConfig } = require("../server/lib/config");
const { requireAuth } = require("../server/lib/auth");
const { fetchWithTimeout, readJsonBody, sendJson } = require("../server/lib/http");
const { ensureAccountId, graphRequest } = require("../server/lib/meta");
const { redisCommand } = require("../server/campaign/agent-store");
const {
  getHistoricalStoreProfile,
  readAgentEmailChecks,
  readAgentDayPlan,
  readAgentDoc,
  readAgentMorningBrief,
  readAgentWatchdog,
  readNightlySnapshotTimes,
  readSubjectLineHistory,
  writeAgentEmailChecks,
  writeAgentDayPlan,
  writeAgentDoc,
  writeAgentMorningBrief,
  writeAgentWatchdog
} = require("../server/meta/historical-store");
const { CHECKS, CHECK_DESCRIPTIONS, runWatchdog, withMute, withoutMute } = require("../server/agents/watchdog");
const { MARKET_LANGUAGE, REVIEW_SCHEMA, analyseEmailHtml, buildReviewInput, finalizeReview } = require("../server/agents/email-check");
const { copenhagen, describeBrief, rollOver, runBriefTick, sanitizeLocal } = require("../server/agents/morning-brief");
const {
  addAsanaTaskComment,
  asanaGet,
  collectAsanaPages,
  commentOnMyTask,
  createAsanaTask,
  ensureAgentTags,
  ensureAsanaTag,
  placeMyTask,
  readMyTasks,
  removeMyTaskComments,
  setMyTaskDates,
  tagMyTask
} = require("../server/lib/asana");
const dayPlan = require("../server/agents/day-plan");
const runs = require("../server/agents/agent-runs");
const inbox = require("../server/agents/agent-inbox");
const approval = require("../server/agents/comment-approval");
const historicalStore = require("../server/meta/historical-store");
const { resolveObjectiveGroup } = require("../server/meta/budget-allocation");
const { buildMarketEntries, familyKeyForCampaign } = require("../server/klaviyo/subject-line-history");
const surveyStore = require("../server/survey/survey-store");
const customerSurvey = require("../server/survey/customer-survey");
const { readStructured, startStructured } = require("../server/klaviyo/subject-line-generator");
const { MARKETS: STORES } = require("../signup/core/markets");

const TEMPLATE_API_REVISION = "2026-04-15";
const EMAIL_CHECKS_KEPT = 30;
const MAX_PASTED_HTML_BYTES = 600 * 1024;
const SITE_FACTS_PATH = path.join(__dirname, "..", "knowledge", "westpack-site", "README.md");

function isAuthorizedCronRequest(req, config) {
  if (!config.cronSecret) return false;
  return String(req?.headers?.authorization || "").trim() === `Bearer ${config.cronSecret}`;
}

function parseMarkets(raw) {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function klaviyoCountries(config) {
  return parseMarkets(config.klaviyoMarketsJson)
    .filter((market) => market?.privateKey)
    .map((market) => String(market.country || "").trim().toUpperCase())
    .filter(Boolean);
}

function siteFacts() {
  try {
    return fs.readFileSync(SITE_FACTS_PATH, "utf8");
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------------------------
// Watchdog

function watchdogDeps(config) {
  const metaReady = Boolean(config.metaAccessToken && config.metaAdAccountId);
  return {
    // Rate limits are never retried against this account: the dashboard's own quota is shared.
    graph: metaReady ? (graphPath, params) => graphRequest(graphPath, config.metaAccessToken, { params, maxRetries: 0 }) : null,
    accountId: metaReady ? ensureAccountId(config.metaAdAccountId) : "",
    fetchImpl: (url, options) => fetch(url, options),
    stores: Object.values(STORES || {})
      .filter((store) => store?.storeUrl && store.enabled !== false)
      .map((store) => ({ code: store.market, url: store.storeUrl })),
    redisPing: () => redisCommand(["PING"]),
    readSnapshotTimes: readNightlySnapshotTimes
  };
}

function describeWatchdog(snapshot) {
  if (!snapshot) {
    return {
      empty: true,
      checks: CHECKS.map((check) => ({ id: check.id, title: check.title, cadence: check.cadence, description: CHECK_DESCRIPTIONS[check.id], status: "pending", summary: "Not run yet.", items: [] }))
    };
  }
  return {
    ...snapshot,
    checks: CHECKS.map((check) => snapshot.checks?.[check.id] || { id: check.id, title: check.title, cadence: check.cadence, description: CHECK_DESCRIPTIONS[check.id], status: "pending", summary: "Not run yet.", items: [] })
  };
}

const OPEN_STATUSES = new Set(["alert", "warn", "error"]);

function openItems(snapshot) {
  const open = [];
  for (const check of Object.values(snapshot?.checks || {})) {
    if (!check.items?.length) {
      if (OPEN_STATUSES.has(check.status)) open.push({ checkId: check.id, check: check.title, status: check.status, title: check.summary, detail: check.detail || "", checkedAt: check.checkedAt });
      continue;
    }
    for (const item of check.items) {
      if (!item.muted && OPEN_STATUSES.has(item.status)) open.push({ checkId: check.id, check: check.title, itemKey: item.key, status: item.status, title: item.title, detail: item.detail, checkedAt: check.checkedAt });
    }
  }
  const rank = { alert: 0, warn: 1, error: 2 };
  return open.sort((left, right) => rank[left.status] - rank[right.status]);
}

async function handleWatchdogRun(res, config, scope) {
  const previous = await readAgentWatchdog().catch(() => null);
  const snapshot = await runWatchdog({ deps: watchdogDeps(config), previous, scope, now: new Date() });
  await writeAgentWatchdog(snapshot);
  sendJson(res, 200, { ok: true, watchdog: describeWatchdog(snapshot) });
}

// ---------------------------------------------------------------------------------------------
// Email check

async function fetchTemplateHtml(config, country, templateId) {
  const market = parseMarkets(config.klaviyoMarketsJson).find((item) => String(item?.country || "").trim().toUpperCase() === country);
  if (!market?.privateKey) throw Object.assign(new Error(`No Klaviyo account is configured for ${country}.`), { statusCode: 400 });
  const response = await fetchWithTimeout(
    `https://a.klaviyo.com/api/templates/${encodeURIComponent(templateId)}`,
    { headers: { Authorization: `Klaviyo-API-Key ${String(market.privateKey).trim()}`, Accept: "application/vnd.api+json", revision: TEMPLATE_API_REVISION } },
    20000
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload?.errors?.[0]?.detail || `Klaviyo template request failed (${response.status}).`), { statusCode: response.status === 404 ? 404 : 502 });
  const attributes = payload?.data?.attributes || {};
  if (!attributes.html) throw Object.assign(new Error("Klaviyo returned this template without HTML."), { statusCode: 422 });
  return { html: String(attributes.html), name: String(attributes.name || ""), updated: String(attributes.updated || "") };
}

function countSeverities(findings = []) {
  return findings.reduce((counts, item) => ({ ...counts, [item.severity]: (counts[item.severity] || 0) + 1 }), { must_fix: 0, should_fix: 0, consider: 0 });
}

function publicRecord(record) {
  if (!record) return null;
  const { text, ...rest } = record;
  const all = [...(record.findings || []), ...(record.review?.findings || [])];
  return { ...rest, counts: countSeverities(all) };
}

function summaryRecord(record) {
  const full = publicRecord(record);
  return {
    id: full.id,
    createdAt: full.createdAt,
    source: full.source,
    counts: full.counts,
    review: { status: full.review?.status, verdict: full.review?.verdict || "" }
  };
}

async function readChecks() {
  const doc = await readAgentEmailChecks().catch(() => null);
  return Array.isArray(doc?.checks) ? doc.checks : [];
}

// Read-modify-write on the newest copy, so a poll that lands while a colleague starts another
// check keeps both.
async function saveCheck(record) {
  const checks = (await readChecks()).filter((item) => item.id !== record.id);
  await writeAgentEmailChecks({ version: 1, checks: [record, ...checks].slice(0, EMAIL_CHECKS_KEPT) });
}

async function handleEmailCheck(res, config, body) {
  const country = String(body.country || "DK").trim().toUpperCase();
  if (!MARKET_LANGUAGE[country]) return sendJson(res, 400, { error: `Unknown market ${country}.` });

  let source;
  let html;
  if (body.templateId) {
    const templateId = String(body.templateId).trim();
    const template = await fetchTemplateHtml(config, country, templateId);
    html = template.html;
    source = { kind: "klaviyo", country, templateId, name: template.name, updated: template.updated };
  } else {
    html = String(body.html || "");
    if (!html.trim()) return sendJson(res, 400, { error: "Choose a Klaviyo template or paste the email's HTML." });
    if (Buffer.byteLength(html, "utf8") > MAX_PASTED_HTML_BYTES) return sendJson(res, 413, { error: "That HTML is larger than 600 KB. No email that size survives Gmail; check the paste." });
    source = { kind: "pasted", country, name: String(body.name || "Pasted email").slice(0, 160) };
  }

  const analysis = analyseEmailHtml({ html, country });
  const record = {
    id: `ec_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    createdAt: new Date().toISOString(),
    operator: String(body.operator || "").slice(0, 80),
    source,
    stats: analysis.stats,
    findings: analysis.findings,
    text: analysis.text,
    review: { status: "unavailable", error: "OPENAI_API_KEY is not configured, so only the instant checks ran." }
  };

  if (config.openAiApiKey) {
    try {
      const job = await startStructured(config, {
        input: buildReviewInput({ text: analysis.text, html, country, name: source.name, siteFacts: siteFacts() }),
        schemaName: "email_review",
        schema: REVIEW_SCHEMA,
        reasoningEffort: "high",
        writing: true
      });
      record.review = { status: "running", jobId: job.id, model: job.model, startedAt: new Date().toISOString() };
    } catch (error) {
      record.review = { status: "failed", error: `The review could not start: ${error.message}` };
    }
  }
  if (record.review.status !== "running") delete record.text;
  await saveCheck(record);
  sendJson(res, 200, { ok: true, check: publicRecord(record) });
}

async function handleEmailCheckPoll(res, config, body) {
  const id = String(body.id || "");
  const record = (await readChecks()).find((item) => item.id === id);
  if (!record) return sendJson(res, 404, { error: "That email check is no longer kept." });
  if (record.review?.status !== "running") return sendJson(res, 200, { ok: true, check: publicRecord(record) });

  const result = await readStructured(config, record.review.jobId);
  if (result.pending) return sendJson(res, 200, { ok: true, check: publicRecord(record) });
  if (result.failed) {
    record.review = { ...record.review, status: "failed", error: result.error, finishedAt: new Date().toISOString() };
  } else {
    record.review = { ...record.review, ...finalizeReview(result.parsed, record.text || ""), status: "done", model: result.model || record.review.model, finishedAt: new Date().toISOString() };
  }
  delete record.text;
  await saveCheck(record);
  sendJson(res, 200, { ok: true, check: publicRecord(record) });
}

// ---------------------------------------------------------------------------------------------
// Morning brief

const CAMPAIGN_API_REVISION = "2024-10-15";

async function readGraphPages(config, graphPath, params, maxPages = 5) {
  const rows = [];
  let after = "";
  for (let page = 0; page < maxPages; page += 1) {
    const payload = await graphRequest(graphPath, config.metaAccessToken, { params: { ...params, ...(after ? { after } : {}) }, maxRetries: 0 });
    rows.push(...(payload.data || []));
    after = payload.paging?.next ? payload.paging?.cursors?.after || "" : "";
    if (!after) break;
  }
  return rows;
}

// The DK account's email campaigns changed in the last three weeks: drafts, scheduled and sent.
async function readKlaviyoDkCampaigns(config) {
  const market = parseMarkets(config.klaviyoMarketsJson).find((item) => String(item?.country || "").trim().toUpperCase() === "DK");
  if (!market?.privateKey) throw new Error("No Klaviyo DK account is configured.");
  const since = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 19);
  let next = `https://a.klaviyo.com/api/campaigns/?filter=and(equals(messages.channel,'email'),greater-than(updated_at,${since}))&sort=-updated_at&fields[campaign]=name,status,archived,scheduled_at,send_time,updated_at`;
  const campaigns = [];
  for (let page = 0; next && page < 4; page += 1) {
    const response = await fetchWithTimeout(next, { headers: { Authorization: `Klaviyo-API-Key ${String(market.privateKey).trim()}`, Accept: "application/vnd.api+json", revision: CAMPAIGN_API_REVISION } }, 15000);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.errors?.[0]?.detail || `Klaviyo campaigns request failed (${response.status}).`);
    for (const item of payload.data || []) {
      const attributes = item.attributes || {};
      campaigns.push({
        id: String(item.id || ""),
        name: String(attributes.name || ""),
        status: String(attributes.status || ""),
        archived: Boolean(attributes.archived),
        scheduledAt: String(attributes.scheduled_at || ""),
        sendTime: String(attributes.send_time || "")
      });
    }
    next = payload?.links?.next || null;
  }
  return campaigns;
}

// DK's sends in the last three days with their open and click index, and in how many other markets each campaign's
// translation went out. Read from the subject line history, which the nightly sync writes at 04:50 UTC.
async function readSendHistory(now) {
  const snapshot = await readSubjectLineHistory();
  if (!snapshot?.markets?.DK) return null;
  const cutoff = new Date(now.getTime() - 72 * 3600000).toISOString();
  const entries = buildMarketEntries(snapshot.markets.DK).filter((entry) => entry.sentAt >= cutoff);
  const families = new Map();
  for (const [country, market] of Object.entries(snapshot.markets)) {
    if (country === "DK") continue;
    for (const row of market?.messages || []) {
      if (!row.sentAt || row.sentAt < cutoff) continue;
      const key = familyKeyForCampaign(row.campaignName);
      if (!families.has(key)) families.set(key, new Set());
      families.get(key).add(country);
    }
  }
  const otherMarkets = {};
  for (const entry of entries) otherMarkets[entry.campaignId] = families.get(familyKeyForCampaign(entry.campaignName))?.size || 0;
  return { entries, otherMarkets, syncedAt: String(snapshot.markets.DK.syncedAt || "") };
}

function briefDeps(config, now = new Date()) {
  const metaReady = Boolean(config.metaAccessToken && config.metaAdAccountId);
  const asanaReady = Boolean(config.asanaAccessToken);
  let workspace = "";
  const myWorkspace = async () => {
    if (!workspace) workspace = String((await asanaGet(config, "/users/me", { opt_fields: "workspaces.gid" }))?.workspaces?.[0]?.gid || "");
    return workspace;
  };
  return {
    asana: asanaReady ? { get: (resourcePath, query) => asanaGet(config, resourcePath, query), pages: (resourcePath, query, maxPages) => collectAsanaPages(config, resourcePath, query, maxPages) } : null,
    projects: {
      campaign: config.asanaCampaignProjectGid,
      production: config.asanaProductionProjectGid,
      creatives: config.asanaCreativesProjectGid,
      content: config.asanaContentProjectGid
    },
    klaviyo: klaviyoCountries(config).includes("DK") ? { campaigns: () => readKlaviyoDkCampaigns(config) } : null,
    history: () => readSendHistory(now),
    // Rate limits are never retried against this account: the dashboard's own quota is shared.
    graph: metaReady ? (graphPath, params) => graphRequest(graphPath, config.metaAccessToken, { params, maxRetries: 0 }) : null,
    pages: metaReady ? (graphPath, params) => readGraphPages(config, graphPath, params) : null,
    accountId: metaReady ? ensureAccountId(config.metaAdAccountId) : "",
    resolveObjectiveGroup,
    readWatchdog: () => readAgentWatchdog(),
    readSurvey: async () => {
      const [recipients, files] = await Promise.all([surveyStore.readRecipients(customerSurvey.SURVEY_ID), surveyStore.readResponseFiles(customerSurvey.SURVEY_ID)]);
      return customerSurvey.summarize({ responses: files.records, recipients: recipients.recipients });
    },
    startJob: ({ input, schemaName, schema }) => startStructured(config, { input, schemaName, schema, reasoningEffort: "high", writing: true }),
    readJob: (id) => readStructured(config, id),
    createTask: asanaReady ? (task) => createAsanaTask(config, task) : null,
    // A task that no longer exists counts as closed, so a deleted to-do is not reused forever.
    taskState: asanaReady ? async (gid) => {
      try {
        const task = await asanaGet(config, `/tasks/${gid}`, { opt_fields: "completed" });
        return task?.completed ? "completed" : "open";
      } catch (error) {
        if (Number(error?.statusCode) === 404) return "completed";
        throw error;
      }
    } : null,
    // The user's open tasks touched since midnight, read fresh just before creating: a to-do with the same name that
    // already exists is reused rather than made twice.
    recentOpenTasks: asanaReady ? async () => {
      const midnight = new Date(now.getTime() - (copenhagen(now).minutes + 1) * 60000).toISOString();
      const rows = await collectAsanaPages(config, "/tasks", { assignee: "me", workspace: await myWorkspace(), completed_since: "now", modified_since: midnight, opt_fields: "gid,name,permalink_url,completed" }, 2);
      return rows.filter((task) => task?.gid && !task.completed).map((task) => ({ gid: String(task.gid), name: String(task.name || ""), url: String(task.permalink_url || "") }));
    } : null,
    claim: async (doc) => {
      await writeAgentMorningBrief(doc);
      const stored = await readAgentMorningBrief();
      return stored?.writing?.claim?.id === doc.writing?.claim?.id;
    }
  };
}

// The calendar and mail, and the settings, can be written by another request while a tick runs; the newer copy of
// each wins, so a tick never puts back what the computer or the page has just replaced.
async function saveBrief(next) {
  const current = await readAgentMorningBrief().catch(() => null);
  if (current && current.day === next.day) {
    if ((current.local?.receivedAt || "") > (next.local?.receivedAt || "")) next.local = current.local;
    if ((current.settings?.updatedAt || "") > (next.settings?.updatedAt || "")) next.settings = current.settings;
  }
  await writeAgentMorningBrief(next);
  return next;
}

async function tickBrief(config, scope, prepare = null) {
  const now = new Date();
  let stored = await readAgentMorningBrief().catch(() => null);
  if (prepare) {
    stored = prepare(stored, now);
    await writeAgentMorningBrief(stored);
  }
  const { doc, changed } = await runBriefTick({ deps: briefDeps(config, now), doc: stored, now, scope });
  if (changed && doc) await saveBrief(doc);
  return describeBrief(changed ? doc : stored, now);
}

// ---------------------------------------------------------------------------------------------
// The day plan (server/agents/day-plan.js): after the brief, from the same cron and the same page.

function planDeps(config) {
  const asanaReady = Boolean(config.asanaAccessToken);
  return {
    readMyTasks: () => {
      if (!asanaReady) throw new Error("Asana er ikke sat op her.");
      return readMyTasks(config);
    },
    startJob: ({ input, schemaName, schema }) => startStructured(config, { input, schemaName, schema, reasoningEffort: "high", writing: true }),
    readJob: (id) => readStructured(config, id),
    claim: async (doc) => {
      await writeAgentDayPlan(doc);
      const stored = await readAgentDayPlan();
      return stored?.job?.claim?.id === doc.job?.claim?.id;
    },
    place: (args) => placeMyTask(config, args),
    dates: (args) => setMyTaskDates(config, args),
    ensureTag: async () => ({ gid: (await agentTagGids(config)).gids.can }),
    tag: (args) => tagMyTask(config, args),
    uncomment: (args) => removeMyTaskComments(config, args)
  };
}

async function tickPlan(config, scope) {
  const now = new Date();
  const [stored, briefDoc] = await Promise.all([readAgentDayPlan().catch(() => null), readAgentMorningBrief().catch(() => null)]);
  const { doc, changed } = await dayPlan.runPlanTick({ deps: planDeps(config), doc: stored, briefDoc, now, scope });
  if (changed && doc) await writeAgentDayPlan(doc);
  return dayPlan.describePlan(changed ? doc : stored, now);
}

// The comments waiting for approval on one of the user's tasks, as the text that goes on it; they are marked as told, so
// the end of the run does not tell them again (announceLeftovers).
async function announceProposals(homeTaskGid) {
  if (!homeTaskGid) return "";
  const doc = await approval.readProposals(historicalStore);
  const pending = approval.pendingForHome(doc, homeTaskGid);
  if (!pending.length) return "";
  await approval.writeProposals(historicalStore, approval.markAnnounced(doc, pending.map((item) => item.id)));
  return approval.announcement(pending);
}

// A run that ended without its hand-back saying so (no agent_task_done, or a proposal made after it) still puts its
// proposals on the task.
async function announceLeftovers(config, run) {
  if (!config.asanaAccessToken || !run?.taskGid || !["review", "failed", "cancelled", "done"].includes(run.status)) return;
  const doc = await approval.readProposals(historicalStore);
  if (!approval.pendingForHome(doc, run.taskGid).some((item) => !item.announcedAt)) return;
  const text = await announceProposals(run.taskGid);
  if (!text) return;
  const [me, raw] = await Promise.all([asanaGet(config, "/users/me", { opt_fields: "gid" }), asanaGet(config, `/tasks/${run.taskGid}`, { opt_fields: "gid,assignee.gid" })]);
  await commentOnMyTask(config, { task: { gid: run.taskGid, assigneeGid: String(raw?.assignee?.gid || "") }, meGid: String(me?.gid || ""), text: `🤖 ${text.replace(/^💬 /, "")}` });
}

// "send" / "send ikke" on the user's own task, read by the inbox: the comments are sent as they stand (or as the user's
// "send: <text>"), or dropped, and the task says what happened.
async function decideFromAsana(config, action, now) {
  const doc = await approval.readProposals(historicalStore);
  const [me, raw] = await Promise.all([asanaGet(config, "/users/me", { opt_fields: "gid" }), asanaGet(config, `/tasks/${action.taskGid}`, { opt_fields: "gid,assignee.gid" })]);
  const home = { gid: action.taskGid, assigneeGid: String(raw?.assignee?.gid || "") };
  const meGid = String(me?.gid || "");
  if (!action.ids.length) {
    const count = approval.pendingForHome(doc, action.taskGid).length;
    await commentOnMyTask(config, { task: home, meGid, text: `🤖 Der venter ${count} kommentarer her, så jeg ved ikke, hvilken du mener. Svar "send alle", "send 1" (eller fx "send 1 og 2") - eller "send ikke".` });
    return;
  }
  let current = doc;
  const lines = [];
  for (const id of action.ids) {
    const pending = approval.findPending(current, id);
    if (!pending) continue;
    const where = `${pending.assigneeName || "kollegaen"} på «${pending.taskName || "opgaven"}»`;
    if (action.status === "dropped") {
      current = approval.decideProposal(current, id, { status: "dropped" }, { now }).doc;
      lines.push(`Sendes ikke: kommentaren til ${where}.`);
      continue;
    }
    const text = action.text || pending.text;
    try {
      const comment = await addAsanaTaskComment(config, pending.taskGid, text, { approved: true });
      current = approval.decideProposal(current, id, { status: "sent", text, commentGid: comment.gid }, { now }).doc;
      lines.push(`Sendt til ${where}${action.text ? " med din tekst" : ""}.`);
    } catch (error) {
      lines.push(`Kunne ikke sendes til ${where}: ${String(error?.message || error).slice(0, 200)} Den venter stadig.`);
    }
  }
  await approval.writeProposals(historicalStore, current);
  if (lines.length) await commentOnMyTask(config, { task: home, meGid, text: `🤖 ${lines.join("\n")}` });
}

// "tag over" on the user's own task: the agent stops (if working) and lets go, and the runner on the PC that ran it opens
// the conversation in VS Code. Said on the task only when that cannot happen at once.
async function takeOverFromAsana(config, action, now) {
  const run = await readAgentDoc(runs.runPath(action.runId)).catch(() => null);
  if (!run) return;
  const [me, raw, heartbeat] = await Promise.all([
    asanaGet(config, "/users/me", { opt_fields: "gid" }),
    asanaGet(config, `/tasks/${action.taskGid}`, { opt_fields: "gid,assignee.gid" }),
    readAgentDoc(runs.RUNNER_PATH).catch(() => null)
  ]);
  const home = { gid: action.taskGid, assigneeGid: String(raw?.assignee?.gid || "") };
  const meGid = String(me?.gid || "");
  if (!run.turns) {
    await commentOnMyTask(config, { task: home, meGid, text: "🤖 Agenten nåede ikke at gå i gang her, så der er ingen samtale at tage over." });
    return;
  }
  if (run.status === "running") await writeAgentDoc(cancelPath(run.id), { at: now.toISOString(), takeover: true });
  await saveRun(runs.requestOpenChat(run, { now }), config);
  const runner = runs.runnerState(heartbeat, { now });
  if (!runner.online || (runner.host && run.host && runner.host !== run.host)) {
    await commentOnMyTask(config, { task: home, meGid, text: `🤖 Agenten har sluppet opgaven. PC-agenten kører ikke lige nu, så samtalen åbner i VS Code, når den starter igen. Du kan også køre claude --resume ${runs.conversationId(run)} i en terminal i westpack-meta-control.` });
  }
}

// A Claude session has done a task the plan tagged: its comment goes on the task, "🤖 Agent" comes off and
// "🤖 Agent: tjek" goes on, so the user sees it is back with them. Only a task assigned to the token owner.
async function markAgentTaskDone(config, { taskGid, comment }) {
  const gid = String(taskGid || "").trim();
  if (!/^\d+$/.test(gid)) {
    const error = new Error("Give the task's gid.");
    error.statusCode = 400;
    throw error;
  }
  const [me, raw] = await Promise.all([
    asanaGet(config, "/users/me", { opt_fields: "gid,workspaces.gid" }),
    asanaGet(config, `/tasks/${gid}`, { opt_fields: "gid,name,assignee.gid,tags.gid,tags.name,permalink_url" })
  ]);
  const meGid = String(me?.gid || "");
  const workspaceGid = String(me?.workspaces?.[0]?.gid || "");
  const task = { gid, assigneeGid: String(raw?.assignee?.gid || "") };
  const text = String(comment || "").trim();
  // The run working on this task right now is the one handing it back; its conversation can be taken over from here.
  const index = await readAgentDoc(runs.INDEX_PATH).catch(() => null);
  const working = (index?.runs || []).find((entry) => entry.taskGid === gid && entry.status === "running");
  // Comments proposed for colleagues' tasks go here in full, to be answered "send" / "send ikke" on this task.
  const proposed = await announceProposals(gid);
  if (text) await commentOnMyTask(config, { task, meGid, text: `🤖 Agenten er færdig: ${text}${proposed ? `\n\n${proposed}` : ""}${working ? `\n\n${runs.takeOverLine(working.id)}` : ""}` });
  await setAgentState(config, gid, "done");
  return { gid, name: String(raw?.name || ""), url: String(raw?.permalink_url || ""), tag: dayPlan.AGENT_DONE_TAG };
}

// ---------------------------------------------------------------------------------------------
// The control room (server/agents/agent-runs.js): Start puts a run in the queue; the runner on the user's PC
// (scripts/agent-runner.js) runs Claude Code on it and reports back. Biblen never runs an agent itself.

const cancelPath = (id) => `agents/runs/${id}-cancel.json`;

// The agent's state on its Asana task, as one of five tags (runs.AGENT_TAGS): can, queued, working, waiting, done. The
// tag gids are kept in agents/tags.json after the first look-up (which also renames the two tags that existed before).
const TAGS_PATH = "agents/tags.json";
async function agentTagGids(config) {
  const cached = await readAgentDoc(TAGS_PATH).catch(() => null);
  const states = Object.keys(runs.AGENT_TAGS);
  if (cached?.gids && states.every((state) => cached.gids[state]) && cached.meGid) return cached;
  const me = await asanaGet(config, "/users/me", { opt_fields: "gid,workspaces.gid" });
  const workspaceGid = String(me?.workspaces?.[0]?.gid || "");
  const gids = await ensureAgentTags(config, { workspaceGid, tags: runs.AGENT_TAGS });
  const doc = { gids, meGid: String(me?.gid || ""), workspaceGid, at: new Date().toISOString() };
  await writeAgentDoc(TAGS_PATH, doc);
  return doc;
}

// state null takes every agent tag off (the user took the task over in a chat).
async function setAgentState(config, taskGid, state) {
  if (!config.asanaAccessToken || !/^\d+$/.test(String(taskGid || "")) || (state !== null && !runs.AGENT_TAGS[state])) return;
  const { gids, meGid } = await agentTagGids(config);
  const raw = await asanaGet(config, `/tasks/${taskGid}`, { opt_fields: "gid,assignee.gid,tags.gid" });
  const task = { gid: String(taskGid), assigneeGid: String(raw?.assignee?.gid || "") };
  const has = new Set((raw?.tags || []).map((tag) => String(tag?.gid || "")));
  for (const [other, gid] of Object.entries(gids)) {
    if (other !== state && has.has(gid)) await tagMyTask(config, { task, meGid, tagGid: gid, remove: true });
  }
  if (state && !has.has(gids[state])) await tagMyTask(config, { task, meGid, tagGid: gids[state] });
}

// A failed tag write never fails the run's own step. A run the user took over lets go of the task.
const syncRunTag = (config, run) => (run?.taskGid ? setAgentState(config, run.taskGid, run.takenOverAt ? null : runs.tagStateFor(run.status)).catch(() => null) : null);

// With config, the run's Asana task gets the tag for its new state (queued, working, waiting, done, or back to can).
async function saveRun(run, config = null) {
  await writeAgentDoc(runs.runPath(run.id), run);
  const index = await readAgentDoc(runs.INDEX_PATH).catch(() => null);
  await writeAgentDoc(runs.INDEX_PATH, runs.upsertIndex(index, run));
  if (config) await syncRunTag(config, run);
  return run;
}

async function readRun(id) {
  if (!runs.validId(id)) {
    const error = new Error("Unknown run.");
    error.statusCode = 404;
    throw error;
  }
  const run = await readAgentDoc(runs.runPath(String(id).toLowerCase()));
  if (!run) {
    const error = new Error("Unknown run.");
    error.statusCode = 404;
    throw error;
  }
  return run;
}

// ---------------------------------------------------------------------------------------------
// Asana as the way in (server/agents/agent-inbox.js): the user's own "Agent: ..." comments, task names and description
// lines start runs, and their comments answer a run's question. Scanned from runner_poll, at most once a minute - the
// runs can only happen while the PC runner is there anyway.

const INBOX_PATH = "agents/inbox.json";
const INBOX_EVERY_MS = 60 * 1000;

async function scanInbox(config, now = new Date()) {
  if (!config.asanaAccessToken) return { skipped: "asana" };
  const state = (await readAgentDoc(INBOX_PATH).catch(() => null)) || {};
  if (state.lastScanAt && now.getTime() - (Date.parse(state.lastScanAt) || 0) < INBOX_EVERY_MS) return { skipped: "recent" };
  const window = inbox.scanWindow(state, now);
  if (window.first) {
    await writeAgentDoc(INBOX_PATH, { ...state, lastScanAt: now.toISOString(), seen: [], notes: {} });
    return { first: true };
  }
  const me = await asanaGet(config, "/users/me", { opt_fields: "gid,workspaces.gid" });
  const meGid = String(me?.gid || "");
  const workspace = String(me?.workspaces?.[0]?.gid || "");
  const changed = await collectAsanaPages(config, "/tasks", {
    assignee: "me", workspace, completed_since: "now", modified_since: window.since,
    opt_fields: "gid,name,notes,permalink_url,created_at,modified_at,assignee.gid,tags.name"
  }, 2);
  const tasks = [];
  for (const task of changed.slice(0, 30)) {
    const stories = await collectAsanaPages(config, `/tasks/${task.gid}/stories`, { opt_fields: "gid,resource_subtype,text,created_at,created_by.gid" }, 3).catch(() => []);
    tasks.push({
      gid: String(task.gid), name: String(task.name || ""), notes: String(task.notes || ""), url: String(task.permalink_url || ""),
      createdAt: String(task.created_at || ""), modifiedAt: String(task.modified_at || ""), assigneeGid: String(task.assignee?.gid || ""),
      tags: (task.tags || []).map((tag) => String(tag?.name || "")),
      stories: stories.map((story) => ({ gid: String(story.gid), subtype: String(story.resource_subtype || ""), text: String(story.text || ""), createdAt: String(story.created_at || ""), authorGid: String(story.created_by?.gid || "") }))
    });
  }
  const index = await readAgentDoc(runs.INDEX_PATH).catch(() => null);
  const activeRuns = {};
  for (const entry of (index?.runs || []).filter((item) => item.taskGid && runs.ACTIVE.has(item.status))) {
    if (activeRuns[entry.taskGid]) continue;
    const doc = entry.status === "waiting" ? await readAgentDoc(runs.runPath(entry.id)).catch(() => null) : null;
    activeRuns[entry.taskGid] = { id: entry.id, status: entry.status, questionAt: doc?.question?.at || "" };
  }
  // The latest run per task with a conversation, for "tag over" (the index is newest first).
  const lastRuns = {};
  for (const entry of (index?.runs || []).filter((item) => item.taskGid && item.turns > 0)) lastRuns[entry.taskGid] ||= entry.id;
  const pending = approval.pendingByHome(await approval.readProposals(historicalStore));
  const planned = inbox.planInbox({ tasks, activeRuns, pending, lastRuns, state, meGid, since: window.since });
  for (const action of planned.actions) {
    if (action.type === "decide") {
      await decideFromAsana(config, action, now).catch(() => null);
    } else if (action.type === "takeover") {
      await takeOverFromAsana(config, action, now).catch(() => null);
    } else if (action.type === "start") {
      await saveRun(runs.createAsanaRun({ id: crypto.randomUUID(), task: action.task, instruction: action.instruction, source: action.source }, { now }), config);
    } else if (action.type === "answer") {
      const run = await readAgentDoc(runs.runPath(action.runId)).catch(() => null);
      const out = runs.answerFromAsana(run, { text: action.text }, { now });
      if (out.run) await saveRun(out.run, config);
    }
  }
  await writeAgentDoc(INBOX_PATH, { ...planned.state, lastScanAt: now.toISOString() });
  return { tasks: tasks.length, actions: planned.actions.length };
}

// A task run that stops to ask, or fails, says so on its Asana task too, so the user can answer where they work.
async function tellAsana(config, run) {
  if (!config.asanaAccessToken || !run?.taskGid || !["waiting", "failed"].includes(run.status)) return;
  const [me, raw] = await Promise.all([
    asanaGet(config, "/users/me", { opt_fields: "gid" }),
    asanaGet(config, `/tasks/${run.taskGid}`, { opt_fields: "gid,assignee.gid" })
  ]);
  const task = { gid: run.taskGid, assigneeGid: String(raw?.assignee?.gid || "") };
  const proposed = run.status === "waiting" ? await announceProposals(run.taskGid) : "";
  const text = run.status === "waiting"
    ? `🤖 Agenten spørger: ${run.question?.text || ""}${(run.question?.options || []).length ? `\n\n${run.question.options.map((option, index) => `${index + 1}. ${option}`).join("\n")}` : ""}\n\nSvar med en kommentar her${(run.question?.options || []).length ? ` (fx "1")` : ""}, så fortsætter den.${proposed ? `\n\n${proposed}` : ""}\n\n${runs.takeOverLine(run.id)}`
    : `🤖 Agenten kunne ikke gøre den færdig: ${String(run.error || "").slice(0, 600)}\n\nSkriv en ny kommentar, der starter med "Agent:", for at prøve igen.${run.turns ? `\n\n${runs.takeOverLine(run.id)}` : ""}`;
  await commentOnMyTask(config, { task, meGid: String(me?.gid || ""), text });
}

async function describeControl(now = new Date()) {
  const [index, heartbeat, planDoc, proposals] = await Promise.all([
    readAgentDoc(runs.INDEX_PATH).catch(() => null),
    readAgentDoc(runs.RUNNER_PATH).catch(() => null),
    readAgentDayPlan().catch(() => null),
    approval.readProposals(historicalStore)
  ]);
  const entries = index?.runs || [];
  // Full documents for what is going on or waiting to be looked at; the rest from the index.
  const detailed = entries.filter((entry) => runs.ACTIVE.has(entry.status) || entry.status === "review").slice(0, 16);
  const docs = await Promise.all(detailed.map((entry) => readAgentDoc(runs.runPath(entry.id)).catch(() => null)));
  const byId = new Map();
  for (const doc of docs) {
    if (!doc) continue;
    const fresh = runs.expireStale(doc, { now });
    if (fresh !== doc) await saveRun(fresh).catch(() => {});
    byId.set(doc.id, runs.describeRun(fresh));
  }
  return {
    runner: runs.runnerState(heartbeat, { now }),
    runs: entries.slice(0, 40).map((entry) => byId.get(entry.id) || entry),
    plan: dayPlan.describePlan(planDoc, now),
    proposals: approval.describeProposals(proposals)
  };
}

// The user sends (as proposed, or as they edited it) or drops a comment an agent proposed for a colleague's task. Never
// from an agent run: an agent cannot approve its own proposal.
async function decideComment(action, body, config, agentRun, now = new Date()) {
  if (agentRun) return [403, { error: "Only the user approves a comment on a colleague's task, from biblen. An agent run cannot." }];
  const stored = await approval.readProposals(historicalStore);
  const pending = approval.findPending(stored, body.id);
  if (!pending) return [409, { error: "That comment is not waiting any more (sent, dropped or no longer kept).", proposals: approval.describeProposals(stored) }];
  if (action === "comment_drop") {
    const out = approval.decideProposal(stored, pending.id, { status: "dropped" }, { now });
    await approval.writeProposals(historicalStore, out.doc);
    return [200, { ok: true, proposal: out.proposal }];
  }
  if (!config.asanaAccessToken) return [503, { error: "Asana is not set up here." }];
  const text = String(body.text ?? pending.text).trim() || pending.text;
  const comment = await addAsanaTaskComment(config, pending.taskGid, text, { approved: true });
  const out = approval.decideProposal(stored, pending.id, { status: "sent", text, commentGid: comment.gid }, { now });
  await approval.writeProposals(historicalStore, out.doc);
  return [200, { ok: true, proposal: out.proposal, comment }];
}

async function handleControlPost(action, body, config, now = new Date()) {
  if (action === "run_start") {
    const out = runs.createRun(body, { now });
    if (out.error) return [400, { error: out.error }];
    if (await readAgentDoc(runs.runPath(out.run.id)).catch(() => null)) return [409, { error: "That run exists already." }];
    await saveRun(out.run, config);
    return [200, { ok: true, run: runs.describeRun(out.run) }];
  }
  if (action === "run_answer") {
    const out = runs.answerRun(await readRun(body.id), body, { now });
    if (out.error) return [400, { error: out.error }];
    await saveRun(out.run, config);
    return [200, { ok: true, run: runs.describeRun(out.run) }];
  }
  if (action === "run_cancel") {
    const run = await readRun(body.id);
    if (run.status === "running") await writeAgentDoc(cancelPath(run.id), { at: now.toISOString() });
    const next = runs.cancelRun(run, { now });
    await saveRun(next, config);
    return [200, { ok: true, run: runs.describeRun(next) }];
  }
  // The user continues the conversation in a chat of their own: a working agent is stopped first, and the agent lets go
  // of the task. The page opens the conversation (runs.chatLink) once the run no longer reads running.
  if (action === "run_takeover") {
    const run = await readRun(body.id);
    if (run.status === "running") await writeAgentDoc(cancelPath(run.id), { at: now.toISOString(), takeover: true });
    const next = runs.takeOverRun(run, { now });
    await saveRun(next, config);
    return [200, { ok: true, run: runs.describeRun(next), link: runs.chatLink(next) }];
  }
  if (action === "run_close") {
    const next = runs.closeRun(await readRun(body.id), { now });
    await saveRun(next, config);
    return [200, { ok: true, run: runs.describeRun(next) }];
  }
  // The runner's side. The runner logs in with the app password; what it runs it checks itself against the key the
  // user's browser signs with, which this server never sees.
  if (action === "runner_poll") {
    await writeAgentDoc(runs.RUNNER_PATH, { seenAt: now.toISOString(), host: String(body.host || "").slice(0, 80), busy: Boolean(body.busy), currentId: runs.validId(body.currentId) ? String(body.currentId) : "", version: String(body.version || "").slice(0, 40) });
    // New "Agent:" words in Asana become runs before the queue is read. A failed scan never fails the poll.
    await scanInbox(config, now).catch(() => null);
    const cancel = runs.validId(body.currentId) ? Boolean(await readAgentDoc(cancelPath(String(body.currentId))).catch(() => null)) : false;
    const index = await readAgentDoc(runs.INDEX_PATH).catch(() => null);
    // Conversations the user asked to take over ("tag over" in Asana), for the PC that ran them, once no longer running.
    const asked = (index?.runs || []).filter((entry) => entry.openChat === "requested" && entry.status !== "running").slice(0, 3);
    const docs = await Promise.all(asked.map((entry) => readAgentDoc(runs.runPath(entry.id)).catch(() => null)));
    const open = docs.filter((doc) => runs.wantsChatOpened(doc) && doc.status !== "running" && doc.host === String(body.host || "").slice(0, 80)).map((doc) => ({ id: doc.id, conversation: runs.conversationId(doc) }));
    if (body.busy) return [200, { ok: true, job: null, cancel, open }];
    const next = runs.nextQueued(index);
    const job = next ? await readAgentDoc(runs.runPath(next.id)).catch(() => null) : null;
    return [200, { ok: true, job: job && job.status === "queued" ? job : null, cancel, open }];
  }
  if (action === "runner_claim") {
    const claimed = runs.claimRun(await readRun(body.id), { now, host: body.host });
    if (!claimed) return [409, { error: "The run is not queued any more." }];
    await saveRun(claimed, config);
    return [200, { ok: true, run: claimed }];
  }
  if (action === "runner_progress") {
    const run = await readRun(body.id);
    const next = runs.addProgress(run, body.lines, { now, costUsd: body.costUsd, sessionId: body.sessionId });
    if (next !== run) await writeAgentDoc(runs.runPath(run.id), next);
    const cancel = Boolean(await readAgentDoc(cancelPath(run.id)).catch(() => null));
    return [200, { ok: true, cancel }];
  }
  // On start, the runner asks which runs it left "running" (it was stopped mid-run) and puts each back in the queue.
  if (action === "runner_orphans") {
    const host = String(body.host || "").slice(0, 80);
    const index = await readAgentDoc(runs.INDEX_PATH).catch(() => null);
    const running = (index?.runs || []).filter((entry) => entry.status === "running");
    const found = [];
    for (const entry of running) {
      const run = await readAgentDoc(runs.runPath(entry.id)).catch(() => null);
      if (run && run.status === "running" && host && run.host === host) found.push({ id: run.id, sessionId: run.sessionId || "", title: run.title });
    }
    return [200, { ok: true, runs: found }];
  }
  if (action === "runner_recover") {
    const next = runs.recoverRun(await readRun(body.id), body, { now });
    if (!next) return [409, { error: "The run is not running on this PC." }];
    await saveRun(next, config);
    return [200, { ok: true, run: runs.describeRun(next) }];
  }
  if (action === "runner_done") {
    const next = runs.finishTurn(await readRun(body.id), body, { now });
    await saveRun(next, config);
    await tellAsana(config, next).catch(() => null);
    await announceLeftovers(config, next).catch(() => null);
    return [200, { ok: true, run: runs.describeRun(next) }];
  }
  // The runner opened a conversation the user asked for with "tag over" (missing: its session file was not on this PC).
  if (action === "runner_opened") {
    const next = runs.chatOpened(await readRun(body.id), { now, missing: body.missing === true });
    await saveRun(next, config);
    return [200, { ok: true }];
  }
  return null;
}

function briefSummary(view) {
  if (!view || view.empty) return null;
  const todos = view.brief?.todos || [];
  return {
    day: view.day,
    stale: view.stale,
    phase: view.phase,
    headline: view.brief?.headline || "",
    todos: todos.length,
    created: todos.filter((todo) => todo.asana?.status === "created").length,
    writtenAt: view.brief?.writtenAt || "",
    withLocal: Boolean(view.brief?.withLocal)
  };
}

// ---------------------------------------------------------------------------------------------

module.exports = async (req, res) => {
  const config = getConfig();
  const action = String(req.query?.action || "").trim().toLowerCase();

  try {
    if (action === "watchdog_run" && req.method === "GET") {
      if (!isAuthorizedCronRequest(req, config)) return sendJson(res, 401, { error: "The scheduled run needs the cron secret." });
      return await handleWatchdogRun(res, config, "auto");
    }
    if (action === "brief_tick" && req.method === "GET") {
      if (!isAuthorizedCronRequest(req, config)) return sendJson(res, 401, { error: "The scheduled run needs the cron secret." });
      const view = await tickBrief(config, "cron");
      // The day plan follows the brief in the same request; a plan that fails never fails the brief's tick.
      const plan = await tickPlan(config, "cron").catch((error) => ({ error: String(error?.message || error) }));
      return sendJson(res, 200, { ok: true, brief: briefSummary(view), plan: plan ? { phase: plan.phase, error: plan.error || "", day: plan.day } : null });
    }
    if (!requireAuth(req, res, config)) return;

    if (req.method === "GET") {
      if (action === "brief") return sendJson(res, 200, { ok: true, brief: describeBrief(await readAgentMorningBrief().catch(() => null)), store: getHistoricalStoreProfile() });
      if (action === "overview") {
        const [watchdog, checks, brief] = await Promise.all([readAgentWatchdog().catch(() => null), readChecks(), readAgentMorningBrief().catch(() => null)]);
        return sendJson(res, 200, {
          ok: true,
          brief: briefSummary(describeBrief(brief)),
          watchdog: watchdog ? { ranAt: watchdog.ranAt, lastDailyAt: watchdog.lastDailyAt, counts: watchdog.counts, checks: describeWatchdog(watchdog).checks.map(({ items, ...check }) => check), open: openItems(watchdog) } : null,
          emailChecks: checks.slice(0, 6).map(summaryRecord),
          markets: klaviyoCountries(config),
          languages: MARKET_LANGUAGE,
          store: getHistoricalStoreProfile()
        });
      }
      if (action === "day_plan") return sendJson(res, 200, { ok: true, plan: dayPlan.describePlan(await readAgentDayPlan().catch(() => null)) });
      if (action === "control") return sendJson(res, 200, { ok: true, ...(await describeControl()) });
      if (action === "run") return sendJson(res, 200, { ok: true, run: runs.describeRun(await readRun(String(req.query?.id || ""))) });
      if (action === "my_tasks") {
        if (!config.asanaAccessToken) return sendJson(res, 503, { error: "Asana is not set up here." });
        const mine = await readMyTasks(config);
        return sendJson(res, 200, { ok: true, ...mine, tasks: mine.tasks.map(({ notes, ...task }) => ({ ...task, notes: notes.slice(0, 200) })) });
      }
      if (action === "watchdog") return sendJson(res, 200, { ok: true, watchdog: describeWatchdog(await readAgentWatchdog().catch(() => null)) });
      if (action === "email_checks") return sendJson(res, 200, { ok: true, checks: (await readChecks()).map(summaryRecord) });
      if (action === "email_check") {
        const record = (await readChecks()).find((item) => item.id === String(req.query?.id || ""));
        return record ? sendJson(res, 200, { ok: true, check: publicRecord(record) }) : sendJson(res, 404, { error: "That email check is no longer kept." });
      }
      return sendJson(res, 400, { error: "Unsupported Agents GET action." });
    }

    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return sendJson(res, 405, { error: "Method not allowed." });
    }
    const body = (await readJsonBody(req)) || {};
    if (action === "watchdog_run") return await handleWatchdogRun(res, config, "all");
    if (action === "watchdog_mute" || action === "watchdog_unmute") {
      const snapshot = await readAgentWatchdog();
      if (!snapshot) return sendJson(res, 404, { error: "The watchdog has not run yet." });
      const target = { checkId: String(body.checkId || ""), itemKey: String(body.itemKey || ""), note: body.note };
      const next = action === "watchdog_mute" ? withMute(snapshot, target) : withoutMute(snapshot, target);
      await writeAgentWatchdog(next);
      return sendJson(res, 200, { ok: true, watchdog: describeWatchdog(next) });
    }
    if (action === "email_check") return await handleEmailCheck(res, config, body);
    if (action === "email_check_poll") return await handleEmailCheckPoll(res, config, body);
    if (action === "brief_tick") return sendJson(res, 200, { ok: true, brief: await tickBrief(config, "page") });
    if (action === "brief_run") return sendJson(res, 200, { ok: true, brief: await tickBrief(config, "manual") });
    if (action === "brief_local") {
      if (!Array.isArray(body.calendar) || !Array.isArray(body.mail)) return sendJson(res, 400, { error: "Send { calendar: [...], mail: [...] }." });
      const brief = await tickBrief(config, "local", (stored, now) => {
        const doc = rollOver(stored, copenhagen(now).day);
        doc.local = sanitizeLocal(body, now);
        return doc;
      });
      return sendJson(res, 200, { ok: true, brief });
    }
    if (action === "day_plan_run") return sendJson(res, 200, { ok: true, plan: await tickPlan(config, "manual") });
    if (action === "day_plan_tick") return sendJson(res, 200, { ok: true, plan: await tickPlan(config, "page") });
    if (action === "day_plan_settings") {
      const now = new Date();
      const stored = dayPlan.rollOver(await readAgentDayPlan().catch(() => null), dayPlan.zoned(now).day);
      stored.settings = dayPlan.sanitizeSettings(body, stored.settings);
      await writeAgentDayPlan(stored);
      return sendJson(res, 200, { ok: true, plan: dayPlan.describePlan(stored, now) });
    }
    if (action === "agent_task_done") return sendJson(res, 200, { ok: true, task: await markAgentTaskDone(config, body) });
    if (action === "comment_approve" || action === "comment_drop") {
      const [status, payload] = await decideComment(action, body, config, approval.agentRunOf(req));
      return sendJson(res, status, payload);
    }
    const control = await handleControlPost(action, body, config);
    if (control) return sendJson(res, control[0], control[1]);
    if (action === "brief_settings") {
      const now = new Date();
      const stored = rollOver(await readAgentMorningBrief().catch(() => null), copenhagen(now).day);
      stored.settings = { ...(stored.settings || {}), createTasks: body.createTasks !== false, updatedAt: now.toISOString() };
      await writeAgentMorningBrief(stored);
      return sendJson(res, 200, { ok: true, brief: describeBrief(stored, now) });
    }
    return sendJson(res, 400, { error: "Unsupported Agents POST action." });
  } catch (error) {
    return sendJson(res, Number(error?.statusCode) || 500, { error: error?.message || "The agent request failed." });
  }
};
