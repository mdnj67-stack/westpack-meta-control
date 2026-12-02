// Klaviyo email → Customer survey: two surveys, chosen at the top of the view.
// - Stopped customers: the answers to "why have we not seen you for a year", from the survey page on the stores
//   (templates/customer-feedback-survey/survey.html), and the personal link each lapsed customer is sent.
// - New customers: customers with a first order and no second one (templates/new-customer-survey/survey.html, the
//   API's survey=new-customer-2026) - their three written answers first, then the two optional taps (how long an
//   order lasts, how they find us) as bars, overall, by track and by market.
//
// Read-only apart from copying links and "Mark as test": the recipient lists are uploaded by the scripts that build
// them, and answers arrive from the store (api/survey.js). A test typed on a live page without #k=test is stored as a
// real answer; "Mark as test" moves it under "Show test answers" (in place, nothing deleted), in the survey on screen.
// Nothing here writes to Klaviyo, Magento or Navision.

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" });
const KR = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 0 });

const state = { data: null, error: "", loading: false, showTest: false, filter: "", tab: "answers", copied: "" };

// Which survey is on screen ("lapsed" or "new"), remembered in this browser only.
const NEW_SURVEY = "new-customer-2026";
const CHOICE_KEY = "wp-customer-survey-view";
const view = { survey: (() => { try { return window.localStorage.getItem(CHOICE_KEY) === "new" ? "new" : "lapsed"; } catch { return "lapsed"; } })() };
// The new-customer survey's own state, so switching back and forth keeps each one's filter and figures.
const fresh = { data: null, error: "", loading: false, showTest: false, filter: "", split: "all" };

function byId(id) {
  return document.getElementById(id);
}

function escapeHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function when(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? DATE.format(parsed) : "";
}

async function request(action, params = "") {
  const response = await fetch(`/api/survey?action=${encodeURIComponent(action)}${params}`, { credentials: "same-origin" });
  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent("westpack-auth-required"));
    throw new Error("Session expired. Log in again.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Request failed (${response.status}).`);
  // a 200 that is not JSON (a proxy page, a cut-off answer) is an error with a way to try again, never a stuck spinner
  if (!payload || typeof payload !== "object") throw new Error("The answer from the server could not be read. Press Try again.");
  return payload;
}

async function markTest(sid, at) {
  if (!window.confirm("Mark this answer as a test? It stops counting and moves under \"Show test answers\". Nothing is deleted.")) return;
  // marked in the survey on screen: each survey keeps its answers in its own files
  const onNew = view.survey === "new";
  try {
    const response = await fetch(`/api/survey?action=mark_test${onNew ? `&survey=${NEW_SURVEY}` : ""}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ answers: [sid ? { sid } : { at }] }) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.error || `Request failed (${response.status}).`);
  } catch (error) {
    window.alert(`The answer could not be marked: ${error.message}`);
  }
  if (onNew) loadNew();
  else load();
}

// "eur_eu_ger" -> "EU store (ger)"; an answer without a personal link only knows which store it came from.
function storeLabel(store = "") {
  const [, region, lang] = String(store).split("_");
  return region ? `${region.toUpperCase()} store${region === "eu" ? ` (${lang})` : ""}` : "";
}

// Under each reason, how often each one-tap follow-up was picked (only those picked at least once).
function detailLine(r) {
  const picked = (r.details || []).filter((d) => d.count > 0).sort((x, y) => y.count - x.count);
  return picked.length ? `<br><span class="survey-muted">${picked.map((d) => `${escapeHtml(d.label)} ${d.count}`).join(" · ")}</span>` : "";
}

function reasonLabel(id) {
  if (!id) return "Written answer";
  return state.data?.reasons?.find((r) => r.id === id)?.label || id;
}

function matches(text) {
  const f = state.filter.trim().toLowerCase();
  return !f || String(text).toLowerCase().includes(f);
}

// For Excel. No "sep=;" line: with it Excel ignores the BOM and shows "Smykkeæsker" as "SmykkeÃ¦sker" (checked in a
// Danish Excel 2/12 2026, which splits on ";" by itself). The answers come from a public page, so a cell that Excel
// would read as a formula (=, +, -, @, tab, CR first) gets an apostrophe in front: "- Flere størrelser" stays text,
// and "=HYPERLINK(...)" cannot become a live link.
function csv(rows) {
  const cell = (v) => {
    const s = String(v ?? "");
    return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function answerRows() {
  return (state.data?.answers || []).map((a) => ({
    a,
    who: a.recipient
      ? `${a.recipient.firma}${a.recipient.kontakt && a.recipient.kontakt.toLowerCase() !== String(a.recipient.firma).toLowerCase() ? ` (${a.recipient.kontakt})` : ""}`
      : a.token ? "Unknown link" : "Without a personal link",
    picked: (a.detailLabels || []).join(", "),
    words: [a.other, a.followup].filter(Boolean).join(" – "),
  }));
}

// The post saves after every question, so an answer can stop after the reason (1) or the follow-up (2).
function stepNote(a) {
  const step = a.step || 3;
  return step >= 3 ? "" : `<br><span class="survey-muted">${a.reason ? `Stopped after question ${step}` : "Did not answer the contact question"}</span>`;
}

// The customer's last webshop order (from the recipient list: date and number of orders), and how long ago it was -
// the user, 25/11: "fedt hvis man lige havde overblik over sidste ordre" next to what they wrote.
const ORDER_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Copenhagen" });
function monthsSince(iso, now = Date.now()) {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / (30.44 * 86400000))) : null;
}
function lastOrder(r) {
  const t = Date.parse(r?.sidsteOrdre || "");
  if (!Number.isFinite(t)) return "";
  const m = monthsSince(r.sidsteOrdre);
  const ago = m >= 24 ? `${Math.floor(m / 12)} yr${m % 12 ? ` ${m % 12} mo` : ""} ago` : `${m} mo ago`;
  return `${escapeHtml(ORDER_DATE.format(t))}<br><span class="survey-muted">${ago}${r.ordrer ? ` · ${r.ordrer} order${r.ordrer === 1 ? "" : "s"}` : ""}</span>`;
}

// The customer's number in Navision (debitornr.), so an answer can be looked up there. "By name" where the list script
// matched it on the company name and country rather than on one of the customer's orders - right in all but a few
// cases, and a company can have two numbers.
const BY_NAME = "Found in Navision by company name and country, not by an order number";
function debitorLine(r) {
  if (!r?.debitor) return "";
  return `<br><span class="survey-muted">Debtor no. ${escapeHtml(r.debitor)}${r.debitorKilde === "navn" ? ` <span title="${BY_NAME}">· by name</span>` : ""}</span>`;
}
const debitorMatchedBy = (r) => (!r?.debitor ? "" : r.debitorKilde === "navn" ? "Company name" : "Order");

function renderAnswers() {
  const rows = answerRows().filter((r) => matches(`${r.who} ${r.picked} ${r.words} ${reasonLabel(r.a.reason)} ${r.a.recipient?.land || ""} ${r.a.recipient?.debitor || ""}`));
  // The first versions of the survey had reasons to pick, one-tap follow-ups and a contact question; their columns show
  // only while an answer from those versions is in the list.
  const legacy = rows.some(({ a }) => a.reason || (a.detailLabels || []).length || a.contact);
  const cols = legacy ? 9 : 6;
  return `<div class="wp-table-wrap"><table class="wp-table survey-table">
    <thead><tr><th>Answered</th><th>Customer</th><th>Country</th><th class="is-numeric">Lifetime, DKK</th><th>Last order</th>${legacy ? "<th>Main reason</th><th>Picked</th>" : ""}<th>In their words</th>${legacy ? "<th>Contact</th>" : ""}</tr></thead>
    <tbody>${rows.map(({ a, who, picked, words }) => `<tr>
      <td>${escapeHtml(when(a.at))}${a.source === "mail" ? ' <span class="wp-badge" title="A reply to the survey mail, read from the Westpack inbox">Mail</span>' : ""}${a.test ? ' <span class="wp-badge">Test</span>' : `<br><button class="wp-button is-sm" type="button" data-survey-mark-test data-sid="${escapeHtml(a.sid || "")}" data-at="${escapeHtml(a.at || "")}">Mark as test</button>`}</td>
      <td>${escapeHtml(who)}${debitorLine(a.recipient)}${a.email ? `<br><span class="survey-muted">${escapeHtml(a.email)}</span>` : ""}</td>
      <td>${escapeHtml(a.recipient?.land || storeLabel(a.store))}</td>
      <td class="is-numeric">${a.recipient?.livstid != null ? KR.format(a.recipient.livstid) : ""}</td>
      <td class="survey-last-order">${lastOrder(a.recipient)}</td>
      ${legacy ? `<td>${escapeHtml(reasonLabel(a.reason))}${stepNote(a)}</td><td>${escapeHtml(picked)}</td>` : ""}
      <td class="survey-words">${escapeHtml(words)}</td>
      ${legacy ? `<td>${a.contact === "yes" ? '<span class="wp-status is-success">Yes</span>' : a.contact === "no" ? '<span class="wp-status">No</span>' : ""}</td>` : ""}
    </tr>`).join("") || `<tr><td colspan="${cols}">No answers yet.</td></tr>`}</tbody>
  </table></div>`;
}

// What came back from the survey mail (27/11, the user: "tælle hvor mange gange vi bliver afvist i indbakken ... om de
// er lukket eller der er skiftet rundt i ansvar"): bounces and automatic replies, one row per customer, sorted by the
// script that reads the Westpack inbox (mail-afvisninger.js). The groups answer that question; "Arrived" is not a
// rejection and is shown so the count is complete.
const pct = (n, d) => (d ? `${Math.round((n / d) * 1000) / 10}%` : "");

function renderDelivery() {
  const d = state.data?.delivery;
  if (!d) return state.data?.deliveryUnreadable ? '<p class="survey-muted">What came back from the mail could not be read just now. Press Read again.</p>' : "";
  const max = Math.max(1, ...d.groups.map((g) => g.count));
  const kindLine = (g) => {
    const used = g.kinds.filter((k) => k.count);
    return used.length ? `<br><span class="survey-muted">${used.map((k) => `${escapeHtml(k.label)} ${k.count}`).join(" · ")}</span>` : "";
  };
  return `<h3 class="survey-subhead">What came back from the mail</h3>
    <p class="survey-summary"><strong>${KR.format(d.mailed)}</strong> customers mailed · <strong>${d.notReached}</strong> reached no one (${pct(d.notReached, d.mailed)}) · ${d.items.length - d.notReached} arrived with an automatic reply${d.updatedAt ? ` <span class="survey-muted">· read from the Westpack inbox ${escapeHtml(when(d.updatedAt))}</span>` : ""}</p>
    <div class="survey-delivery">
      <div class="wp-table-wrap"><table class="wp-table survey-table survey-reasons">
        <thead><tr><th>What came back</th><th class="is-numeric">Customers</th><th class="is-numeric">Of mailed</th><th aria-hidden="true"></th></tr></thead>
        <tbody>${d.groups.map((g) => `<tr><td>${escapeHtml(g.label)}${kindLine(g)}</td><td class="is-numeric">${g.count}</td><td class="is-numeric">${pct(g.count, d.mailed)}</td><td class="survey-bar-cell"><span class="survey-bar${g.id === "arrived" ? " is-muted" : ""}" style="width:${Math.round((g.count / max) * 100)}%"></span></td></tr>`).join("")}</tbody>
      </table></div>
      ${d.bands.length ? `<div class="wp-table-wrap"><table class="wp-table survey-table">
        <thead><tr><th>Silent for, at the mail</th><th class="is-numeric">Mailed</th><th class="is-numeric">Reached no one</th><th class="is-numeric">Closed, or probably</th></tr></thead>
        <tbody>${d.bands.map((b) => `<tr><td>${escapeHtml(b.label)}</td><td class="is-numeric">${b.mailed}</td><td class="is-numeric">${b.notReached} <span class="survey-muted">${pct(b.notReached, b.mailed)}</span></td><td class="is-numeric">${b.closed} <span class="survey-muted">${pct(b.closed, b.mailed)}</span></td></tr>`).join("")}</tbody>
      </table></div>` : ""}
    </div>`;
}

function returnedRows() {
  return (state.data?.delivery?.items || []).filter((i) => matches(`${i.recipient?.firma || ""} ${i.recipient?.land || ""} ${i.label} ${i.recipient?.debitor || ""}`));
}

function renderReturned() {
  const groupLabel = new Map((state.data?.delivery?.groups || []).map((g) => [g.id, g.label]));
  const tone = { closed: "is-danger", moved: "is-warning", abandoned: "is-warning", data: "is-info", arrived: "is-success" };
  const rows = returnedRows();
  return `<div class="wp-table-wrap"><table class="wp-table survey-table">
    <thead><tr><th>Came back</th><th>Customer</th><th>Country</th><th class="is-numeric">Lifetime, DKK</th><th>Last order</th><th>What came back</th></tr></thead>
    <tbody>${rows.map((i) => `<tr>
      <td>${escapeHtml(when(i.at))}<br><span class="survey-muted">${i.source === "bounce" ? "Bounce" : "Automatic reply"}</span></td>
      <td>${escapeHtml(i.recipient?.firma || "")}${debitorLine(i.recipient)}</td>
      <td>${escapeHtml(i.recipient?.land || "")}</td>
      <td class="is-numeric">${i.recipient?.livstid != null ? KR.format(i.recipient.livstid) : ""}</td>
      <td class="survey-last-order">${lastOrder(i.recipient)}</td>
      <td><span class="wp-status ${tone[i.group] || ""}">${escapeHtml(groupLabel.get(i.group) || "")}</span><br><span class="survey-muted">${escapeHtml(i.label)}</span></td>
    </tr>`).join("") || '<tr><td colspan="6">Nothing has come back.</td></tr>'}</tbody>
  </table></div>`;
}

function renderRecipients() {
  const answered = new Set(state.data?.answered || []);
  const mailed = state.data?.delivery ? new Set(state.data.delivery.mailedTokens || []) : null;
  const returned = new Map((state.data?.delivery?.items || []).filter((i) => i.group !== "arrived").map((i) => [i.token, i]));
  const status = (r) => {
    if (answered.has(r.token)) return '<span class="wp-status is-success">Answered</span>';
    if (returned.has(r.token)) return `<span class="wp-status is-warning" title="${escapeHtml(returned.get(r.token).label)}">Not reached</span>`;
    if (mailed && !mailed.has(r.token)) return '<span class="wp-status">Not mailed yet</span>';
    return '<span class="wp-status">Not yet</span>';
  };
  const rows = (state.data?.recipients || []).filter((r) => matches(`${r.firma} ${r.kontakt} ${r.land} ${r.marked} ${r.debitor || ""}`));
  return `<div class="wp-table-wrap"><table class="wp-table survey-table">
    <thead><tr><th class="is-numeric">#</th><th>Company</th><th>Debtor no.</th><th>Contact</th><th>Country</th><th class="is-numeric">Lifetime, DKK</th><th>Last order</th><th>Answered</th><th>Personal link</th></tr></thead>
    <tbody>${rows.map((r) => `<tr>
      <td class="is-numeric">${escapeHtml(r.rank ?? "")}</td>
      <td>${escapeHtml(r.firma)}</td>
      <td>${r.debitor ? `${escapeHtml(r.debitor)}${r.debitorKilde === "navn" ? `<br><span class="survey-muted" title="${BY_NAME}">by name</span>` : ""}` : '<span class="survey-muted" title="No Navision customer found for this company">–</span>'}</td>
      <td>${escapeHtml(r.kontakt)}</td>
      <td>${escapeHtml(r.land)}</td>
      <td class="is-numeric">${r.livstid != null ? KR.format(r.livstid) : ""}</td>
      <td>${escapeHtml(r.sidsteOrdre)}</td>
      <td>${status(r)}</td>
      <td><button class="wp-button is-sm" type="button" data-survey-copy="${escapeHtml(r.link)}">${state.copied === r.link ? "Copied" : "Copy link"}</button></td>
    </tr>`).join("") || '<tr><td colspan="9">No recipients match.</td></tr>'}</tbody>
  </table></div>`;
}

// The page header says which survey is on screen; the lapsed survey's line is the one index.html carries.
const NEW_SUBTITLE = "New customers, in their own words - those who have not ordered a second time (Kom ikke igen) and those who have (Kom igen): their first question, what would make the next order easier, and what they use the packaging for.";
function syncHeader() {
  const sub = document.querySelector("#klaviyo-customer-survey-panel .topbar-sub");
  if (!sub) return;
  if (sub.dataset.lapsed === undefined) sub.dataset.lapsed = sub.textContent;
  sub.textContent = view.survey === "new" ? NEW_SUBTITLE : sub.dataset.lapsed;
}

function surveySwitch() {
  const items = [["lapsed", "Stopped customers"], ["new", "New customers"]];
  return `<div class="survey-switch"><div class="wp-segment" role="tablist" aria-label="Which survey">
    ${items.map(([id, label]) => `<button class="wp-segment-item${view.survey === id ? " active" : ""}" type="button" role="tab" aria-selected="${view.survey === id}" data-survey-switch="${id}">${label}</button>`).join("")}
  </div></div>`;
}

function render() {
  const node = byId("klaviyo-customer-survey");
  if (!node) return;
  syncHeader();
  node.innerHTML = surveySwitch() + (view.survey === "new" ? renderNewCustomers() : renderLapsed());
}

function renderLapsed() {
  if (state.error) {
    return `<div class="wp-state is-error"><p class="wp-state-title">The survey could not be loaded</p><p class="wp-state-body">${escapeHtml(state.error)}</p><button class="wp-button is-sm" type="button" data-survey-reload>Try again</button></div>`;
  }
  if (state.loading || !state.data) {
    return '<div class="wp-loading"><span class="wp-spinner"></span> Reading the answers</div>';
  }
  const t = state.data.totals;
  const rate = t.recipients ? Math.round((t.fromRecipients / t.recipients) * 1000) / 10 : 0;
  const returnedCount = state.data.delivery?.items?.length || 0;
  const tabs = [["answers", "Answers"], ["returned", `Mail that came back${returnedCount ? ` (${returnedCount})` : ""}`], ["recipients", "Customers and links"]];
  const exportLabel = { answers: "answers", returned: "what came back", recipients: "links" };
  const max = Math.max(1, ...state.data.reasons.map((r) => r.count));
  return `
    ${t.recipients ? "" : '<div class="wp-alert is-warning"><div><strong>No recipient list yet.</strong> Answers are still saved, but no personal links have been made.</div></div>'}
    ${state.data.unreadable ? `<div class="wp-alert is-warning"><div><strong>${state.data.unreadable} saved ${state.data.unreadable === 1 ? "answer" : "answers"} could not be read just now</strong> and ${state.data.unreadable === 1 ? "is" : "are"} not in the figures below. Nothing is lost - press Read again.</div></div>` : ""}
    <p class="survey-summary"><strong>${t.answers}</strong> ${t.answers === 1 ? "answer" : "answers"}${t.fromMail ? ` (${t.fromMail} by reply to the mail)` : ""} · ${state.data.delivery
      ? `<strong>${state.data.delivery.answered}</strong> of the ${KR.format(state.data.delivery.mailed)} customers mailed so far (${pct(state.data.delivery.answered, state.data.delivery.mailed)}) · ${KR.format(t.recipients)} on the list`
      : `<strong>${t.fromRecipients}</strong> of ${t.recipients} customers with a personal link (${rate}%)`} · ${t.anonymous} without a link${t.wantsContact ? ` · <strong>${t.wantsContact}</strong> want to be contacted` : ""}</p>
    ${renderDelivery()}
    ${state.data.reasons.some((r) => r.count) ? `<div class="wp-table-wrap"><table class="wp-table survey-table survey-reasons">
      <thead><tr><th>Main reason</th><th class="is-numeric">Answers</th><th class="is-numeric">Share</th><th aria-hidden="true"></th></tr></thead>
      <tbody>${state.data.reasons.map((r) => `<tr><td>${escapeHtml(r.label)}${detailLine(r)}</td><td class="is-numeric">${r.count}</td><td class="is-numeric">${t.answers - (t.written || 0) ? Math.round((r.count / (t.answers - (t.written || 0))) * 100) : 0}%</td><td class="survey-bar-cell"><span class="survey-bar" style="width:${Math.round((r.count / max) * 100)}%"></span></td></tr>`).join("")}</tbody>
    </table></div>` : ""}
    <div class="signup-toolbar survey-toolbar">
      <div class="wp-tabs" role="tablist">
        ${tabs.map(([id, label]) => `<button type="button" role="tab" class="wp-tab" aria-selected="${state.tab === id}" data-survey-tab="${id}">${escapeHtml(label)}</button>`).join("")}
      </div>
      <input class="wp-input signup-filter" type="search" placeholder="Filter by company, debtor no., country or words" aria-label="Filter" value="${escapeHtml(state.filter)}" data-survey-filter>
      <label class="wp-check"><input type="checkbox" data-survey-test ${state.showTest ? "checked" : ""}> Show test answers</label>
      <button class="wp-button is-sm" type="button" data-survey-export="${state.tab}">Download ${exportLabel[state.tab] || "answers"} (CSV)</button>
      <button class="wp-button is-sm" type="button" data-survey-reload>Read again</button>
    </div>
    ${state.tab === "answers" ? renderAnswers() : state.tab === "returned" ? renderReturned() : renderRecipients()}
    <p class="survey-muted">The page: <code>…/customer-survey-2026</code> in every store. A personal link adds <code>#k=</code> and a code after the address. Each customer counts once, on their latest answer.</p>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// New customers (survey=new-customer-2026): customers with a first webshop order and no second one. What they wrote
// comes first - whether they needed more packaging and where they bought it, what would make ordering again easier,
// and what they use the packaging for - then the two optional taps (how long an order lasts, how they find us) as
// bars, overall or side by side per track (what the first order was) and per market. The server does all the counting
// (server/survey/new-customer-survey.js).

const SPLITS = [["all", "Overall"], ["variant", "By variant"], ["track", "By track"], ["market", "By market"]];
const NEW_SENT_STEP = 6;
const share = (n, d) => (d ? Math.round((n / d) * 100) : 0);
const questionNo = (q) => String(q.key || "").replace(/^q/, "Q");

function ncTitle(q, withCount) {
  const notes = [];
  if (withCount) notes.push(`${q.answered} answered`);
  if (q.optional) notes.push("optional");
  return `${escapeHtml(questionNo(q))} · ${escapeHtml(q.label)}${notes.length ? `<br><span class="survey-muted">${escapeHtml(notes.join(" · "))}</span>` : ""}`;
}

function ncOverall(d) {
  return `<div class="survey-questions">${d.questions.map((q) => `<div class="wp-table-wrap"><table class="wp-table survey-table survey-reasons">
    <thead><tr><th>${ncTitle(q, true)}</th><th class="is-numeric">Answers</th><th class="is-numeric">Share</th><th aria-hidden="true"></th></tr></thead>
    <tbody>${q.options.map((o) => `<tr><td>${escapeHtml(o.label)}</td><td class="is-numeric">${o.count}</td><td class="is-numeric">${pct(o.count, q.answered)}</td><td class="survey-bar-cell"><span class="survey-bar" style="width:${share(o.count, q.answered)}%"></span></td></tr>`).join("")}</tbody>
  </table></div>`).join("")}</div>`;
}

// One table per tap, a column per track or market: the count, its share of that column's answers, and a bar.
function ncSplit(d, split) {
  const groups = split === "variant" ? d.byVariant || [] : split === "track" ? d.byTrack : d.byMarket;
  if (!groups.length) return '<p class="survey-muted">No answers yet.</p>';
  const head = groups.map((g) => `<th class="is-numeric">${escapeHtml(g.label)}<br><span class="survey-muted">${g.answers} ${g.answers === 1 ? "answer" : "answers"}${g.sent ? ` · ${g.answeredFromSent} of ${KR.format(g.sent)} sent` : ""}</span></th>`).join("");
  return d.questions.map((q) => `<div class="wp-table-wrap survey-split"><table class="wp-table survey-table survey-matrix">
    <thead><tr><th>${ncTitle(q, false)}</th>${head}</tr></thead>
    <tbody>${q.options.map((o) => `<tr><td>${escapeHtml(o.label)}</td>${groups.map((g) => {
      const gq = g.questions[q.id] || { answered: 0, counts: {} };
      const n = gq.counts[o.id] || 0;
      return `<td class="is-numeric">${n}${gq.answered ? ` <span class="survey-muted">${pct(n, gq.answered)}</span>` : ""}<span class="survey-bar" style="width:${share(n, gq.answered)}%"></span></td>`;
    }).join("")}</tr>`).join("")}</tbody>
  </table></div>`).join("");
}

function ncOptionLabel(qid, id) {
  if (!id) return "";
  return fresh.data?.questions?.find((q) => q.id === qid)?.options.find((o) => o.id === id)?.label || id;
}
// What a customer tapped, one line per tap: "Q4: 3-6 months".
function ncPicks(w) {
  return (fresh.data?.questions || []).filter((q) => w[q.id]).map((q) => `${questionNo(q)}: ${ncOptionLabel(q.id, w[q.id])}`);
}
// Which question 1 the customer was asked: "Kom ikke igen" (no second order) or "Kom igen" (a repeat buyer, #k=…&g=2).
function ncVariantLabel(id) {
  return fresh.data?.variants?.find((v) => v.id === id)?.label || (id === "repeat" ? "Kom igen" : "Kom ikke igen");
}
function ncWho(a) {
  return a.recipient ? a.recipient.firma || "(no company name)" : a.token ? "Unknown link" : "Without a personal link";
}
function ncFirstOrder(r) {
  const t = Date.parse(r?.foersteKoeb || "");
  if (!Number.isFinite(t)) return "";
  return `<br><span class="survey-muted">First order ${escapeHtml(ORDER_DATE.format(t))}${r.foersteKoebKr != null ? ` · ${KR.format(r.foersteKoebKr)} kr.` : ""}</span>`;
}
// The written answers (the server keeps no answer without words), newest first, through the filter.
function ncRows() {
  const f = fresh.filter.trim().toLowerCase();
  return (fresh.data?.written || []).filter((w) => {
    if (!f) return true;
    const r = w.recipient || {};
    return [ncWho(w), r.kontakt, r.debitor, w.spor, w.marked, ncVariantLabel(w.variant), w.since, w.easier, w.use, ...ncPicks(w)].filter(Boolean).join(" ").toLowerCase().includes(f);
  });
}
function ncWrittenLabel(id) {
  return fresh.data?.writtenQuestions?.find((w) => w.id === id)?.label || id;
}
// A customer who saw the other group's question 1: a repeat buyer whose link lost "&g=2" on the way (a mail program,
// a forward), or the other way round. The answer is kept; the row says so.
function ncMismatchNote(w) {
  return w.recipient?.gruppe === "genkoeb"
    ? "A repeat buyer, but the link reached the page without &g=2, so they were asked the non-returners' question 1."
    : "Not a repeat buyer, but the page was opened with &g=2, so they were asked the repeat buyers' question 1.";
}
// Question 1's header names both wordings: the answers of both variants share the column.
function ncQ1Header() {
  const q = fresh.data?.writtenQuestions?.find((w) => w.id === "since");
  const repeat = q?.labelRepeat && q.labelRepeat !== q.label ? q.labelRepeat : "";
  return `Q1 · ${escapeHtml(ncWrittenLabel("since"))}${repeat ? `<br><span class="survey-muted">${escapeHtml(ncVariantLabel("repeat"))}: ${escapeHtml(repeat)}</span>` : ""}`;
}

function ncAnswers() {
  const rows = ncRows();
  const empty = fresh.data?.written?.length ? "No answers match." : "No answers yet.";
  return `<div class="wp-table-wrap"><table class="wp-table survey-table survey-nc">
    <thead><tr><th>Answered</th><th>Customer</th><th>Variant</th><th>Track · market</th><th>${ncQ1Header()}</th><th>Q2 · ${escapeHtml(ncWrittenLabel("easier"))}</th><th>Q3 · ${escapeHtml(ncWrittenLabel("use"))}</th><th>Picked</th></tr></thead>
    <tbody>${rows.map((w) => `<tr>
      <td>${escapeHtml(when(w.at))}${(w.step || NEW_SENT_STEP) < NEW_SENT_STEP ? '<br><span class="survey-muted">Did not press Send</span>' : ""}${w.visits > 1 ? `<br><span class="survey-muted" title="The link was opened in ${w.visits} visits (a second click, or a colleague). This is the latest that pressed Send, else the latest.">${w.visits} visits on this link</span>` : ""}${w.test ? ' <span class="wp-badge">Test</span>' : `<br><button class="wp-button is-sm" type="button" data-survey-mark-test data-sid="${escapeHtml(w.sid || "")}" data-at="${escapeHtml(w.at || "")}">Mark as test</button>`}</td>
      <td class="survey-who">${escapeHtml(ncWho(w))}${debitorLine(w.recipient)}${ncFirstOrder(w.recipient)}</td>
      <td><span class="wp-status${w.variant === "repeat" ? " is-success" : ""}">${escapeHtml(ncVariantLabel(w.variant))}</span>${w.variantMismatch ? `<br><span class="wp-status is-warning" title="${escapeHtml(ncMismatchNote(w))}">${w.recipient?.gruppe === "genkoeb" ? "Repeat buyer" : "Not a repeat buyer"}</span>` : ""}</td>
      <td>${escapeHtml(w.spor)}${w.spor && w.marked ? "<br>" : ""}<span class="survey-muted">${escapeHtml(w.marked)}</span></td>
      <td class="survey-words">${escapeHtml(w.since)}</td>
      <td class="survey-words">${escapeHtml(w.easier)}</td>
      <td class="survey-words">${escapeHtml(w.use)}</td>
      <td>${ncPicks(w).map((p) => `<span class="survey-muted">${escapeHtml(p)}</span>`).join("<br>")}</td>
    </tr>`).join("") || `<tr><td colspan="8">${empty}</td></tr>`}</tbody>
  </table></div>`;
}

function renderNewCustomers() {
  if (fresh.error) {
    return `<div class="wp-state is-error"><p class="wp-state-title">The survey could not be loaded</p><p class="wp-state-body">${escapeHtml(fresh.error)}</p><button class="wp-button is-sm" type="button" data-nc-reload>Try again</button></div>`;
  }
  if (fresh.loading || !fresh.data) return '<div class="wp-loading"><span class="wp-spinner"></span> Reading the answers</div>';
  const d = fresh.data;
  const t = d.totals;
  return `
    ${t.recipients ? "" : '<div class="wp-alert is-warning"><div><strong>No recipient list yet.</strong> Answers are still saved, but no personal links have been made.</div></div>'}
    ${d.unreadable ? `<div class="wp-alert is-warning"><div><strong>${d.unreadable} saved ${d.unreadable === 1 ? "answer" : "answers"} could not be read just now</strong> and ${d.unreadable === 1 ? "is" : "are"} not in the figures below. Nothing is lost - press Read again.</div></div>` : ""}
    ${t.sendGroup ? `<p class="survey-summary"><span class="survey-muted">${escapeHtml(ncVariantLabel("new"))}:</span> <strong>${t.fromSendGroup}</strong> of the ${KR.format(t.sendGroup)} customers without a second order have answered (${pct(t.fromSendGroup, t.sendGroup)})</p>` : ""}
    ${t.genkoebGroup || t.fromGenkoebGroup ? `<p class="survey-summary"><span class="survey-muted">${escapeHtml(ncVariantLabel("repeat"))}:</span> <strong>${t.fromGenkoebGroup}</strong> of the ${KR.format(t.genkoebGroup)} repeat buyers have answered${t.genkoebGroup ? ` (${pct(t.fromGenkoebGroup, t.genkoebGroup)})` : ""}</p>` : ""}
    <p class="survey-summary"><strong>${t.answers}</strong> ${t.answers === 1 ? "answer" : "answers"} in all, ${t.finished} sent with the button · ${t.anonymous} without a personal link${t.fromControlGroup ? ` · <strong>${t.fromControlGroup}</strong> from the control group, which was not mailed` : ""}${t.unknownToken ? ` · ${t.unknownToken} with a link that is not on the list` : ""}${t.variantMismatch ? ` · <strong>${t.variantMismatch}</strong> asked the other group's question 1 (marked in the table)` : ""}</p>
    <h3 class="survey-subhead">In their own words <button class="wp-button is-sm is-ghost" type="button" data-nc-jump>Quick picks below</button></h3>
    <div class="signup-toolbar survey-toolbar">
      <input class="wp-input signup-filter" type="search" placeholder="Filter the answers" aria-label="Filter by company, track, market or words" value="${escapeHtml(fresh.filter)}" data-nc-filter>
      <label class="wp-check"><input type="checkbox" data-nc-test ${fresh.showTest ? "checked" : ""}> Show test answers</label>
      <button class="wp-button is-sm" type="button" data-nc-export>Download answers (CSV)</button>
      <button class="wp-button is-sm" type="button" data-nc-reload>Read again</button>
    </div>
    ${ncAnswers()}
    <h3 class="survey-subhead" id="nc-picks">Quick picks <span class="survey-muted">two optional questions with set answers</span></h3>
    <div class="signup-toolbar survey-toolbar">
      <div class="wp-segment" role="tablist" aria-label="Split the answers">
        ${SPLITS.map(([id, label]) => `<button class="wp-segment-item${fresh.split === id ? " active" : ""}" type="button" role="tab" aria-selected="${fresh.split === id}" data-nc-split="${id}">${label}</button>`).join("")}
      </div>
    </div>
    ${fresh.split === "all" ? ncOverall(d) : ncSplit(d, fresh.split)}
    <p class="survey-muted">The page: <code>…/new-customer-survey-2026</code> in the DK, UK, US and EU stores. A personal link adds <code>#k=</code> and a code after the address. The page saves after every answer, so an answer that stopped before Send still counts; each customer counts once, on their latest answer.</p>`;
}

function exportNewCsv() {
  if (!fresh.data) return;
  const qs = fresh.data.questions || [];
  // the time as "2026-12-03 08:58" (local), so the column sorts; the group in words; a test answer says so
  const stamp = (at) => { const t = new Date(at || ""); if (!Number.isFinite(t.getTime())) return ""; const p = (n) => String(n).padStart(2, "0"); return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`; };
  const groupLabel = (g) => (g === "send" ? "No second order" : g === "genkoeb" ? "Repeat buyer" : g === "kontrol" ? "Control group" : "");
  const rows = ncRows().map((w) => {
    const r = w.recipient || {};
    return [stamp(w.at), ncWho(w), r.debitor ?? "", debitorMatchedBy(w.recipient), r.kontakt ?? "", ncVariantLabel(w.variant), w.variantMismatch ? "Yes" : "", w.spor, w.marked, groupLabel(r.gruppe), r.foersteKoeb ?? "", r.foersteKoebKr ?? "", r.andetKoeb ?? "", w.since, w.easier, w.use, ...qs.map((q) => ncOptionLabel(q.id, w[q.id])), (w.step || NEW_SENT_STEP) >= NEW_SENT_STEP ? "Yes" : "No", w.visits || 1, w.test ? "Test" : "", w.store || "", w.lang || ""];
  });
  const q1 = fresh.data.writtenQuestions?.find((w) => w.id === "since");
  const head = ["Answered", "Customer", "Debtor no.", "Debtor matched by", "Contact", "Variant", "Asked the other group's Q1", "Track", "Market", "Group", "First order", "First order DKK", "Second order", `Q1 ${q1?.label || "since"}${q1?.labelRepeat && q1.labelRepeat !== q1.label ? ` / repeat buyers: ${q1.labelRepeat}` : ""}`, `Q2 ${ncWrittenLabel("easier")}`, `Q3 ${ncWrittenLabel("use")}`, ...qs.map((q) => `${questionNo(q)} ${q.label}`), "Sent with the button", "Visits on the link", "Test", "Store", "Language"];
  // a filtered list says so in the file name, so a part is never taken for the whole
  download(`new-customer-survey-answers${fresh.filter.trim() ? "-filtered" : ""}.csv`, csv([head, ...rows]));
}

async function loadNew() {
  fresh.loading = true;
  fresh.error = "";
  render();
  try {
    const data = await request("results", `&survey=${NEW_SURVEY}${fresh.showTest ? "&test=1" : ""}`);
    if (!data.totals || !Array.isArray(data.written) || !Array.isArray(data.questions)) throw new Error("The answer from the server is not the survey's results. Press Try again.");
    fresh.data = data;
  } catch (error) {
    fresh.error = error.message;
  }
  fresh.loading = false;
  render();
}

function chooseSurvey(id) {
  view.survey = id === "new" ? "new" : "lapsed";
  try { window.localStorage.setItem(CHOICE_KEY, view.survey); } catch { /* the choice is a convenience */ }
  const s = view.survey === "new" ? fresh : state;
  if (!s.data && !s.loading) {
    if (view.survey === "new") loadNew();
    else load();
    return;
  }
  render();
}

function exportCsv(kind) {
  if (!state.data) return;
  if (kind === "answers") {
    const rows = answerRows().map(({ a, who, picked }) => [when(a.at), a.source === "mail" ? "Mail reply" : "Survey page", who, a.recipient?.debitor || "", debitorMatchedBy(a.recipient), a.recipient?.land || "", a.recipient?.marked || "", a.recipient?.livstid ?? "", a.recipient?.sidsteOrdre || "", monthsSince(a.recipient?.sidsteOrdre) ?? "", a.recipient?.ordrer ?? "", reasonLabel(a.reason), picked, a.other, a.followup, a.contact, a.email || "", a.step || 3, a.store, a.lang]);
    download("customer-survey-answers.csv", csv([["Answered", "Via", "Customer", "Debtor no.", "Debtor no. found by", "Country", "Market", "Lifetime DKK", "Last order", "Months since", "Orders", "Main reason", "Picked", "Other reason", "In their words", "Contact", "Email given", "Questions answered", "Store", "Language"], ...rows]));
    return;
  }
  if (kind === "returned") {
    const groupLabel = new Map((state.data.delivery?.groups || []).map((g) => [g.id, g.label]));
    const rows = returnedRows().map((i) => [when(i.at), i.source === "bounce" ? "Bounce" : "Automatic reply", i.recipient?.firma || "", i.recipient?.debitor || "", debitorMatchedBy(i.recipient), i.recipient?.land || "", i.recipient?.marked || "", i.recipient?.livstid ?? "", i.recipient?.sidsteOrdre || "", monthsSince(i.recipient?.sidsteOrdre) ?? "", groupLabel.get(i.group) || "", i.label]);
    download("customer-survey-mail-came-back.csv", csv([["Came back", "As", "Customer", "Debtor no.", "Debtor no. found by", "Country", "Market", "Lifetime DKK", "Last order", "Months since", "Group", "What came back"], ...rows]));
    return;
  }
  const answered = new Set(state.data.answered || []);
  const rows = state.data.recipients.map((r) => [r.rank, r.firma, r.debitor || "", debitorMatchedBy(r), r.kontakt, r.land, r.marked, r.livstid, r.sidsteOrdre, answered.has(r.token) ? "Yes" : "No", r.link]);
  download("customer-survey-links.csv", csv([["#", "Company", "Debtor no.", "Debtor no. found by", "Contact", "Country", "Market", "Lifetime DKK", "Last order", "Answered", "Personal link"], ...rows]));
}

async function copy(link) {
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    const field = document.createElement("textarea");
    field.value = link;
    document.body.appendChild(field);
    field.select();
    document.execCommand("copy");
    field.remove();
  }
  state.copied = link;
  render();
}

async function load() {
  state.loading = true;
  state.error = "";
  render();
  try {
    const data = await request("results", state.showTest ? "&test=1" : "");
    if (!Array.isArray(data.recipients) || !data.totals) throw new Error("The answer from the server is not the survey's results. Press Read again.");
    state.data = data;
  } catch (error) {
    state.error = error.message;
  }
  state.loading = false;
  render();
}

export function initCustomerSurvey() {
  const node = byId("klaviyo-customer-survey");
  if (!node || node.dataset.wired === "true") return;
  node.dataset.wired = "true";
  node.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest("[data-survey-reload]")) load();
    const tab = target.closest("[data-survey-tab]");
    if (tab) { state.tab = tab.dataset.surveyTab; render(); }
    const exp = target.closest("[data-survey-export]");
    if (exp) exportCsv(exp.dataset.surveyExport);
    const link = target.closest("[data-survey-copy]");
    if (link) copy(link.dataset.surveyCopy);
    const mark = target.closest("[data-survey-mark-test]");
    if (mark) markTest(mark.dataset.sid, mark.dataset.at);
    const which = target.closest("[data-survey-switch]");
    if (which && which.dataset.surveySwitch !== view.survey) chooseSurvey(which.dataset.surveySwitch);
    if (target.closest("[data-nc-reload]")) loadNew();
    const split = target.closest("[data-nc-split]");
    if (split) { fresh.split = split.dataset.ncSplit; render(); }
    if (target.closest("[data-nc-export]")) exportNewCsv();
    // the picks sit under every written answer; a button, not an #anchor - the app reads the address's hash as a route
    if (target.closest("[data-nc-jump]")) node.querySelector("#nc-picks")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  node.addEventListener("change", (event) => {
    const el = event.target instanceof Element ? event.target : null;
    if (!el) return;
    const ncTest = el.closest("[data-nc-test]");
    if (ncTest) { fresh.showTest = ncTest.checked; loadNew(); return; }
    const box = el.closest("[data-survey-test]");
    if (!box) return;
    state.showTest = box.checked;
    load();
  });
  node.addEventListener("input", (event) => {
    const el = event.target instanceof Element ? event.target : null;
    const ncField = el ? el.closest("[data-nc-filter]") : null;
    const field = el ? el.closest("[data-survey-filter]") : null;
    if (!field && !ncField) return;
    if (ncField) fresh.filter = ncField.value;
    else state.filter = field.value;
    render();
    const again = node.querySelector(ncField ? "[data-nc-filter]" : "[data-survey-filter]");
    if (again) {
      again.focus();
      again.setSelectionRange(again.value.length, again.value.length);
    }
  });
}

export function loadCustomerSurvey() {
  initCustomerSurvey();
  const s = view.survey === "new" ? fresh : state;
  if (s.data || s.loading) { render(); return; }
  if (view.survey === "new") loadNew();
  else load();
}
