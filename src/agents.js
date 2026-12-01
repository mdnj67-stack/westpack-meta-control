// Agents: the morning brief, the watchdog and the email check, plus an overview of what needs a
// person now.
//
// Everything on these screens reads. The watchdog's only write is a mute, and that lives in this
// app's own store; nothing here changes Meta, Klaviyo or the stores. The morning brief puts its
// to-dos in the user's own Asana, and the page can switch that off.

const POLL_MS = 4000;
const BRIEF_POLL_MS = 6000;

const state = {
  view: "overview",
  overview: null,
  overviewError: "",
  brief: null,
  briefError: "",
  briefRunning: false,
  briefTimer: null,
  plan: null,
  planError: "",
  planRunning: false,
  planTimer: null,
  control: null,
  controlError: "",
  controlTimer: null,
  agentKey: "",
  keyDraft: "",
  promptDraft: "",
  taskNotes: {},
  answerDrafts: {},
  // Taking a run over in a chat: the run the Asana link (#tag-over/<id>) opened on, and runs being stopped for it.
  focusRunId: "",
  focusRun: null,
  focusError: "",
  takingOver: {},
  // Comments an agent proposed for a colleague's task: the user's edits before sending, and the one being sent.
  commentDrafts: {},
  commentBusy: "",
  watchdog: null,
  watchdogError: "",
  running: false,
  muting: "",
  muteDraft: "",
  email: {
    mode: "klaviyo",
    country: "DK",
    templates: {},
    templatesError: "",
    templatesLoading: false,
    filter: "",
    templateId: "",
    pastedName: "",
    pastedHtml: "",
    busy: false,
    error: "",
    current: null,
    recent: [],
    pollTimer: null,
    clockTimer: null
  },
  markets: ["DK"],
  languages: {}
};

const STATUS = {
  alert: { label: "Alert", tone: "is-danger" },
  warn: { label: "Warning", tone: "is-warning" },
  error: { label: "Couldn't check", tone: "" },
  note: { label: "Note", tone: "is-info" },
  ok: { label: "OK", tone: "is-success" },
  skipped: { label: "Not applicable", tone: "" },
  pending: { label: "Not run yet", tone: "" }
};

const SEVERITY = {
  must_fix: { label: "Must fix", tone: "is-danger" },
  should_fix: { label: "Should fix", tone: "is-warning" },
  consider: { label: "Consider", tone: "is-info" }
};

const CLAIM = {
  supported: { label: "On the site", tone: "is-success" },
  not_found: { label: "Not on the site", tone: "is-warning" },
  contradicted: { label: "Contradicts the site", tone: "is-danger" }
};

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

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

const TIME = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" });

function formatTime(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? TIME.format(new Date(parsed)) : "";
}

function formatAgo(value) {
  const parsed = Date.parse(value || "");
  if (!Number.isFinite(parsed)) return "";
  const minutes = Math.round((Date.now() - parsed) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours} h ago`;
  return formatTime(value);
}

function formatClock(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function badge(map, key) {
  const entry = map[key] || { label: key, tone: "" };
  return `<span class="wp-badge ${entry.tone}">${escapeHtml(entry.label)}</span>`;
}

async function callAgents(action, { method = "GET", body = null, query = {} } = {}) {
  const url = new URL("/api/agents", window.location.origin);
  url.searchParams.set("action", action);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const response = await fetch(url.toString(), {
    method,
    credentials: "same-origin",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})
  });
  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent("westpack-auth-required"));
    throw new Error("Session expired. Log in again.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || `Agents request failed (${response.status}).`);
  return payload;
}

// ---------------------------------------------------------------------------------------------
// The rail

// The morning brief's count is today's to-dos, once the brief is written; a brief from an earlier
// day shows no count.
function updateBriefBadge() {
  const node = byId("agents-brief-count");
  if (!node) return;
  const full = state.brief && !state.brief.empty ? state.brief : null;
  const summary = state.overview?.brief || null;
  const fresh = full ? !full.stale && full.phase === "done" : summary ? !summary.stale && summary.phase === "done" : false;
  const count = fresh ? (full ? full.brief?.todos?.length || 0 : summary.todos || 0) : 0;
  node.hidden = !count;
  node.textContent = count ? String(count) : "";
  node.title = count ? `${plural(count, "to-do", "to-dos")} in today's brief` : "";
}

function updateBadge() {
  updateBriefBadge();
  const node = byId("agents-watchdog-count");
  if (!node) return;
  const counts = state.watchdog?.counts || state.overview?.watchdog?.counts || null;
  const open = counts ? Number(counts.alert || 0) + Number(counts.warn || 0) : 0;
  node.hidden = !open;
  node.textContent = open ? String(open) : "";
  node.classList.toggle("is-danger", Number(counts?.alert || 0) > 0);
  node.title = open ? `${plural(open, "open finding", "open findings")} from the watchdog` : "";
}

function setActiveNav() {
  document.querySelectorAll("[data-agents-view]").forEach((button) => {
    button.classList.toggle("active", document.body.dataset.workspace === "agents" && button.dataset.agentsView === state.view);
  });
}

// ---------------------------------------------------------------------------------------------
// Overview

function renderOpenItems(open = []) {
  if (!open.length) {
    const ranAt = state.overview?.watchdog?.ranAt;
    return `<div class="wp-state"><p class="wp-state-title">Nothing needs you right now</p><p class="wp-state-body">${ranAt ? `The watchdog last looked ${escapeHtml(formatAgo(ranAt))} and found nothing open.` : "The watchdog has not run yet. It runs every hour; you can also run it now."}</p></div>`;
  }
  return `<ul class="agents-items">${open.map((item) => `
    <li class="agents-item">
      <div class="agents-item-head">${badge(STATUS, item.status)}<strong>${escapeHtml(item.title)}</strong></div>
      ${item.detail ? `<p class="agents-item-detail">${escapeHtml(item.detail)}</p>` : ""}
      <p class="agents-item-meta">${escapeHtml(item.check)} · ${escapeHtml(formatAgo(item.checkedAt))} <button class="wp-button is-ghost is-sm" type="button" data-agents-go="watchdog">Open in Watchdog</button></p>
    </li>`).join("")}</ul>`;
}

function renderRecentChecks(checks = [], { compact = false } = {}) {
  if (!checks.length) {
    return `<div class="wp-state"><p class="wp-state-title">No emails checked yet</p><p class="wp-state-body">Checks are kept for everyone on the team, so a colleague's check of the same email shows up here.</p></div>`;
  }
  return `<div class="wp-table-wrap"><table class="wp-table agents-table">
    <thead><tr><th>Email</th><th>Market</th><th>Checked</th><th class="is-numeric">Must fix</th><th class="is-numeric">Should fix</th>${compact ? "" : '<th class="is-numeric">Consider</th>'}<th>Review</th></tr></thead>
    <tbody>${checks.map((check) => `
      <tr class="agents-row" data-agents-open-check="${escapeHtml(check.id)}" tabindex="0">
        <td>${escapeHtml(check.source?.name || "Untitled")}</td>
        <td>${escapeHtml(check.source?.country || "")}</td>
        <td>${escapeHtml(formatTime(check.createdAt))}</td>
        <td class="is-numeric">${check.counts?.must_fix || 0}</td>
        <td class="is-numeric">${check.counts?.should_fix || 0}</td>
        ${compact ? "" : `<td class="is-numeric">${check.counts?.consider || 0}</td>`}
        <td>${reviewStatusLabel(check.review)}</td>
      </tr>`).join("")}</tbody>
  </table></div>`;
}

function reviewStatusLabel(review = {}) {
  if (review.status === "running") return '<span class="wp-status is-info">Reading</span>';
  if (review.status === "done") return review.verdict === "ready" ? '<span class="wp-status is-success">Ready to send</span>' : '<span class="wp-status is-warning">Fix first</span>';
  if (review.status === "failed") return '<span class="wp-status is-danger">Review failed</span>';
  return '<span class="wp-status">Instant checks only</span>';
}

function renderOverview() {
  const node = byId("agents-overview");
  if (!node) return;
  if (state.overviewError) {
    node.innerHTML = `<div class="wp-state is-error"><p class="wp-state-title">The agents could not be loaded</p><p class="wp-state-body">${escapeHtml(state.overviewError)}</p></div>`;
    return;
  }
  if (!state.overview) {
    node.innerHTML = '<div class="wp-loading"><span class="wp-spinner"></span> Loading</div>';
    return;
  }
  const watchdog = state.overview.watchdog;
  const counts = watchdog?.counts || {};
  const latestCheck = state.overview.emailChecks?.[0];
  const brief = state.overview.brief;
  const briefToday = brief && !brief.stale && brief.phase === "done";
  node.innerHTML = `
    ${briefToday ? `
    <section class="wp-section">
      <div class="wp-section-header">
        <div>
          <h3 class="wp-section-title">Today's brief</h3>
          <p class="wp-section-description">${escapeHtml(brief.headline)} ${escapeHtml(plural(brief.todos, "to-do", "to-dos"))}${brief.created ? `, ${brief.created} new in your Asana` : ""}.</p>
        </div>
        <button class="wp-button is-sm" type="button" data-agents-go="brief">Open the brief</button>
      </div>
    </section>` : ""}

    <section class="wp-section">
      <div class="wp-section-header"><div>
        <h3 class="wp-section-title">Needs attention</h3>
        <p class="wp-section-description">Open findings from the watchdog, most serious first. Anything muted stays out until its state changes.</p>
      </div></div>
      ${renderOpenItems(watchdog?.open || [])}
    </section>

    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Agents</h3></div></div>
      <div class="wp-table-wrap"><table class="wp-table agents-table">
        <thead><tr><th>Agent</th><th>What it does</th><th>Runs</th><th>Last run</th><th>Status</th></tr></thead>
        <tbody>
          <tr class="agents-row" data-agents-go="brief" tabindex="0">
            <td><strong>Morning brief</strong></td>
            <td>What needs you today, from Asana, Klaviyo, Meta, the watchdog, the survey, your calendar and mail - into your Asana</td>
            <td>Weekday mornings from 06:00</td>
            <td>${escapeHtml(brief?.writtenAt ? formatAgo(brief.writtenAt) : "Not yet")}</td>
            <td>${briefStatusLabel(brief)}</td>
          </tr>
          <tr class="agents-row" data-agents-go="watchdog" tabindex="0">
            <td><strong>Watchdog</strong></td>
            <td>Ad account, rejected ads, landing pages, webshops, nightly jobs, Redis</td>
            <td>Every hour; pages and shops each morning</td>
            <td>${escapeHtml(watchdog?.ranAt ? formatAgo(watchdog.ranAt) : "Not yet")}</td>
            <td>${watchdog ? (counts.alert ? `<span class="wp-status is-danger">${plural(counts.alert, "alert", "alerts")}</span>` : counts.warn ? `<span class="wp-status is-warning">${plural(counts.warn, "warning", "warnings")}</span>` : '<span class="wp-status is-success">All clear</span>') : '<span class="wp-status">Not run yet</span>'}</td>
          </tr>
          <tr class="agents-row" data-agents-go="email_check" tabindex="0">
            <td><strong>Email check</strong></td>
            <td>Links, images, translation traps, house rules, and every claim against the site</td>
            <td>When you ask</td>
            <td>${escapeHtml(latestCheck ? formatAgo(latestCheck.createdAt) : "Not yet")}</td>
            <td>${latestCheck ? reviewStatusLabel(latestCheck.review) : '<span class="wp-status">Ready</span>'}</td>
          </tr>
        </tbody>
      </table></div>
    </section>

    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Recent email checks</h3></div></div>
      ${renderRecentChecks(state.overview.emailChecks || [], { compact: true })}
    </section>`;
}

async function loadOverview() {
  try {
    const payload = await callAgents("overview");
    state.overview = payload;
    state.overviewError = "";
    state.markets = payload.markets?.length ? payload.markets : ["DK"];
    state.languages = payload.languages || {};
    state.email.recent = payload.emailChecks || [];
  } catch (error) {
    state.overviewError = error.message;
  }
  updateBadge();
  if (state.view === "overview") renderOverview();
}

// ---------------------------------------------------------------------------------------------
// Morning brief

const URGENCY = {
  today: { label: "Today", tone: "is-warning" },
  this_week: { label: "This week", tone: "is-info" }
};

const SOURCE_LABEL = {
  asana: "Asana",
  klaviyo: "Klaviyo",
  meta: "Meta",
  watchdog: "Watchdog",
  survey: "Survey",
  calendar: "Calendar",
  mail: "Mail",
  local: "Calendar and mail"
};

const SOURCE_STATUS = {
  ok: { label: "Read", tone: "is-success" },
  partial: { label: "Partly read", tone: "is-warning" },
  error: { label: "Couldn't read", tone: "is-danger" },
  skipped: { label: "Not set up", tone: "" },
  waiting: { label: "Waiting", tone: "is-info" }
};

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const SHORT_DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" });

function formatDay(day, format = DAY) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(day || "")) ? format.format(new Date(`${day}T12:00:00Z`)) : String(day || "");
}

function formatClockTime(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? CLOCK.format(new Date(parsed)) : "";
}

function briefStatusLabel(summary) {
  if (!summary) return '<span class="wp-status">Not run yet</span>';
  if (summary.stale) return '<span class="wp-status">Waiting for today</span>';
  if (summary.phase === "writing") return '<span class="wp-status is-info">Writing</span>';
  if (summary.phase === "failed") return '<span class="wp-status is-danger">Failed</span>';
  if (summary.phase === "done") return summary.todos ? `<span class="wp-status is-warning">${plural(summary.todos, "to-do", "to-dos")}</span>` : '<span class="wp-status is-success">Nothing needs you</span>';
  return '<span class="wp-status">Reading</span>';
}

function externalLink(url, text) {
  return url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>` : escapeHtml(text);
}

function asanaLine(todo) {
  const asana = todo.asana || {};
  if (asana.status === "created") return externalLink(asana.url, "Created in your Asana");
  if (asana.status === "reused") {
    if (asana.reason === "still_open") return externalLink(asana.url, `Still open in your Asana since ${formatDay(asana.since, SHORT_DAY)}`);
    return externalLink(asana.url, "In your Asana");
  }
  if (asana.status === "skipped") return asana.reason === "in_asana" ? "Already one of your Asana tasks" : "Not made again: you closed it earlier and nothing about it has changed";
  if (asana.status === "off") return "Not put in Asana (switched off below)";
  if (asana.status === "failed") return `Could not be put in Asana: ${escapeHtml(asana.note || "")}`;
  return "";
}

function renderTodo(todo) {
  return `
    <li class="agents-item">
      <div class="agents-item-head">${badge(URGENCY, todo.urgency)}<strong>${escapeHtml(todo.title)}</strong></div>
      ${todo.why ? `<p class="agents-item-detail">${escapeHtml(todo.why)}</p>` : ""}
      ${todo.steps?.length ? `<ol class="agents-todo-steps">${todo.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>` : ""}
      ${todo.asana ? `<p class="agents-item-meta">${asanaLine(todo)}</p>` : ""}
      ${todo.sources?.length ? `<ul class="agents-sources" aria-label="Read from">${todo.sources.map((source) => `<li>${escapeHtml(SOURCE_LABEL[source.source] || source.source)}: ${externalLink(source.link, source.title)}</li>`).join("")}</ul>` : ""}
    </li>`;
}

function renderBriefStatus(view) {
  if (view.stale) {
    return `<div class="wp-alert is-info"><div><strong>This is ${escapeHtml(formatDay(view.day))}'s brief</strong>Today's is read from 06:00 on weekdays and written when your computer sends the calendar and mail, or at 07:40 without them.</div></div>`;
  }
  if (view.phase === "idle") {
    return '<div class="wp-alert is-info"><div><strong>Not written yet today</strong>The sources are read from 06:00 on weekdays, and the brief is written when your computer sends the calendar and mail, or at 07:40 without them. Run it now to see it straight away.</div></div>';
  }
  if (view.phase === "collected") {
    return `<div class="wp-alert is-info"><div><strong>Sources read at ${escapeHtml(formatClockTime(view.collectedAt))}</strong>The brief is written when your computer sends the calendar and mail, or at 07:40 without them.</div></div>`;
  }
  if (view.phase === "writing") {
    return `<div class="wp-alert is-info agents-review-running"><div><strong><span class="wp-spinner"></span> Writing the brief</strong>Usually one to three minutes. ${view.writing?.withLocal ? "With your calendar and mail." : "Without your calendar and mail; it is written again when they arrive."}</div></div>`;
  }
  if (view.phase === "failed") {
    return `<div class="wp-alert is-danger"><div><strong>The brief could not be written</strong>${escapeHtml(view.error || "")} It is tried again on the next run.</div></div>`;
  }
  if (view.brief && !view.brief.withLocal) {
    return '<div class="wp-alert is-warning"><div><strong>Written without your calendar and mail</strong>Your computer has not sent them today. The brief is written again when it does.</div></div>';
  }
  return "";
}

function renderBriefSources(view) {
  const order = ["asana", "klaviyo", "meta", "watchdog", "survey", "local"];
  const rows = order.filter((id) => view.sources?.[id]).map((id) => {
    const source = view.sources[id];
    return `<tr><td>${escapeHtml(SOURCE_LABEL[id])}</td><td>${badge(SOURCE_STATUS, source.status)}</td><td>${escapeHtml(source.summary || "")}${source.error ? ` <span class="wp-error">${escapeHtml(source.error)}</span>` : ""}</td></tr>`;
  }).join("");
  return `
    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">What the agents read</h3><p class="wp-section-description">${view.collectedAt ? `Read at ${escapeHtml(formatClockTime(view.collectedAt))}` : "Not read yet today"}${view.signalCount ? `, ${plural(view.signalCount, "signal", "signals")}` : ""}. A to-do the model could not tie to one of them is left out${view.brief?.dropped ? ` (${view.brief.dropped} today)` : ""}.</p></div></div>
      ${rows ? `<div class="wp-table-wrap"><table class="wp-table agents-table"><thead><tr><th>Source</th><th>Status</th><th>What it read</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
      <div class="agents-brief-settings">
        <label class="wp-check"><input type="checkbox" data-agents-brief-setting="createTasks"${view.settings?.createTasks !== false ? " checked" : ""}> Put the to-dos in my Asana (My Tasks)</label>
        <span class="wp-help">Due today, or on the source's own deadline. A to-do you close is not made again unless what it came from changes.</span>
      </div>
      ${view.log?.length ? `<details class="agents-log"><summary>What happened this morning</summary><ul>${view.log.slice().reverse().map((entry) => `<li>${escapeHtml(formatClockTime(entry.at))} ${escapeHtml(entry.event)}</li>`).join("")}</ul></details>` : ""}
    </section>`;
}

function renderBrief() {
  const node = byId("agents-brief");
  const note = byId("agents-brief-run-note");
  const button = byId("agents-brief-run");
  const view = state.brief;
  if (button) {
    button.disabled = state.briefRunning || view?.phase === "writing";
    button.classList.toggle("is-loading", state.briefRunning);
    button.textContent = state.briefRunning ? "Reading every source - about a minute" : "Run again now";
  }
  if (note) note.textContent = view?.brief?.writtenAt && !view.stale ? `Written ${formatAgo(view.brief.writtenAt)}` : "";
  if (!node) return;
  if (state.briefError && !view) {
    node.innerHTML = `<div class="wp-state is-error"><p class="wp-state-title">The morning brief could not be loaded</p><p class="wp-state-body">${escapeHtml(state.briefError)}</p></div>`;
    return;
  }
  if (!view) {
    node.innerHTML = '<div class="wp-loading"><span class="wp-spinner"></span> Loading</div>';
    return;
  }
  if (view.empty) {
    node.innerHTML = `${state.briefError ? `<div class="wp-alert is-danger"><div><strong>The run did not finish</strong>${escapeHtml(state.briefError)}</div></div>` : ""}<div class="wp-state"><p class="wp-state-title">No brief yet</p><p class="wp-state-body">The first one is read from 06:00 on the next weekday, or now if you run it.</p></div>${renderPlan()}`;
    return;
  }
  const brief = view.brief;
  const todos = brief?.todos || [];
  const ownToday = (view.openMine || []).filter((task) => task.due && task.due <= view.day);
  node.innerHTML = `
    ${state.briefError ? `<div class="wp-alert is-danger"><div><strong>The run did not finish</strong>${escapeHtml(state.briefError)}</div></div>` : ""}
    ${brief ? `
    <div class="agents-brief-lead">
      <p class="wp-eyebrow">${escapeHtml(formatDay(view.day))}</p>
      <h3 class="agents-brief-headline">${escapeHtml(brief.headline)}</h3>
      ${brief.day ? `<p class="agents-brief-day">${escapeHtml(brief.day)}</p>` : ""}
    </div>` : ""}
    ${renderPlanPointer()}
    ${renderBriefStatus(view)}
    ${brief ? `
    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">To-dos</h3><p class="wp-section-description">Most urgent first. Each one says what it was read from and where it is in Asana.</p></div></div>
      ${todos.length ? `<ul class="agents-items">${todos.map(renderTodo).join("")}</ul>` : '<div class="wp-state"><p class="wp-state-title">Nothing needs you today</p><p class="wp-state-body">The agents read every source and found nothing that needs your hand. What they saw is below.</p></div>'}
    </section>` : ""}
    ${ownToday.length ? `
    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Already in your Asana, due today or late</h3></div></div>
      <ul class="agents-items">${ownToday.map((task) => `<li class="agents-item"><div class="agents-item-head"><strong>${externalLink(task.link, task.name)}</strong><span class="agents-when">${task.due < view.day ? `Due ${escapeHtml(formatDay(task.due, SHORT_DAY))}` : "Today"}</span></div></li>`).join("")}</ul>
    </section>` : ""}
    ${brief?.fyi?.length ? `
    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Worth knowing</h3></div></div>
      <ul class="agents-items">${brief.fyi.map((item) => `<li class="agents-item"><p class="agents-item-detail">${escapeHtml(item.text)}${item.links?.length ? ` ${item.links.map((link) => externalLink(link, "Open")).join(" · ")}` : ""}</p></li>`).join("")}</ul>
    </section>` : ""}
    ${view.calendar?.length ? `
    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Calendar</h3></div></div>
      <ul class="agents-items">${view.calendar.map((event) => `<li class="agents-item"><div class="agents-item-head"><strong>${escapeHtml(event.subject)}</strong><span class="agents-when">${escapeHtml(event.start.slice(0, 10) === view.day ? "" : formatDay(event.start.slice(0, 10), SHORT_DAY))} ${event.allDay ? "All day" : `${escapeHtml(event.start.slice(11, 16))}-${escapeHtml(event.end.slice(11, 16))}`}</span></div>${event.location ? `<p class="agents-item-meta">${escapeHtml(event.location)}</p>` : ""}</li>`).join("")}</ul>
    </section>` : ""}
    ${renderBriefSources(view)}`;
}

// ---------------------------------------------------------------------------------------------
// The day plan: My Tasks sorted, today's tasks in time, and what an agent can take (server/agents/day-plan.js)

const AGENT_FIT = {
  full: { label: "Agent can do it", tone: "is-success" },
  partial: { label: "Agent can do most", tone: "is-info" }
};
const PLAN_GROUPS = ["next", "later", "parked", "looks_done", "locked"];

function planTaskLink(task) {
  return externalLink(task.url, task.name || "(task no longer in My Tasks)");
}

function renderPlanStatus(view) {
  if (state.planError) return `<div class="wp-alert is-danger"><div><strong>The day plan did not finish</strong>${escapeHtml(state.planError)}</div></div>`;
  if (!view || view.empty || view.stale) return '<div class="wp-alert is-info"><div><strong>Not planned yet today</strong>The day is planned after the morning brief on weekdays, or now if you press Plan the day.</div></div>';
  if (view.phase === "idle") return '<div class="wp-alert is-info"><div><strong>Not planned yet today</strong>It is planned after the morning brief, or now if you press Plan the day.</div></div>';
  if (view.phase === "writing") return `<div class="wp-alert is-info agents-review-running"><div><strong><span class="wp-spinner"></span> Planning your day</strong>Reading ${plural(view.taskCount || 0, "open task", "open tasks")} in My Tasks. Usually two to four minutes.</div></div>`;
  if (view.phase === "applying") return `<div class="wp-alert is-info agents-review-running"><div><strong><span class="wp-spinner"></span> Writing the plan to Asana</strong>${view.asana.done} of ${view.asana.writes} changes so far.</div></div>`;
  if (view.phase === "failed") return `<div class="wp-alert is-danger"><div><strong>The day could not be planned</strong>${escapeHtml(view.error || "")} It is tried again on the next run.</div></div>`;
  if (view.asana?.failed) return `<div class="wp-alert is-warning"><div><strong>${plural(view.asana.failed, "change", "changes")} could not be written to Asana</strong>The rest of the plan is in place. Plan the day again to retry.</div></div>`;
  return "";
}

function renderPlanTimeline(plan) {
  const rows = [
    ...(plan.meetings || []).map((slot) => ({ start: slot.start, end: slot.end, html: `<td colspan="2" class="agents-plan-busy">${escapeHtml(slot.kind === "lunch" ? "Lunch" : slot.title || "Meeting")}</td>` })),
    ...(plan.blocks || []).map((block) => ({
      start: block.start,
      end: block.end,
      html: `<td>${planTaskLink(block)}${block.why ? `<p class="agents-item-meta">${escapeHtml(block.why)}</p>` : ""}</td><td>${block.agent && block.agent !== "none" ? badge(AGENT_FIT, block.agent) : ""}${block.fixed ? ' <span class="wp-status">Set before</span>' : ""}</td>`
    }))
  ].sort((left, right) => left.start.localeCompare(right.start) || left.end.localeCompare(right.end));
  if (!rows.length) return '<div class="wp-state"><p class="wp-state-title">Nothing in time today</p></div>';
  return `<div class="wp-table-wrap"><table class="wp-table agents-table agents-plan-timeline"><thead><tr><th>Time</th><th>Task</th><th></th></tr></thead><tbody>${rows.map((row) => `<tr><td class="agents-plan-time">${escapeHtml(row.start)}-${escapeHtml(row.end)}</td>${row.html}</tr>`).join("")}</tbody></table></div>`;
}

function renderPlanList(tasks = [], { agent = false } = {}) {
  return `<ul class="agents-items">${tasks.map((task) => `
    <li class="agents-item">
      <div class="agents-item-head">${agent ? badge(AGENT_FIT, task.agent) : ""}<strong>${planTaskLink(task)}</strong>${task.due ? `<span class="agents-when">Due ${escapeHtml(formatDay(task.due, SHORT_DAY))}</span>` : ""}</div>
      ${agent && task.agentWhat ? `<p class="agents-item-detail">${escapeHtml(task.agentWhat)}</p>` : task.why ? `<p class="agents-item-detail">${escapeHtml(task.why)}</p>` : ""}
      ${agent && ["today", "next"].includes(task.bucket) ? `<p class="agents-item-meta">${task.tagged ? "Tagged “🤖 Agent kan” in Asana" : "Tagged on the next write to Asana"}</p>` : ""}
    </li>`).join("")}</ul>`;
}

function renderPlanPointer() {
  const view = state.plan;
  const plan = view && !view.empty && !view.stale ? view.plan : null;
  return `<div class="wp-alert is-info agents-plan-pointer"><div><strong>${plan ? escapeHtml(plan.headline || "Din dag er planlagt") : "Din dag"}</strong>Dagsplanen, agent-opgaverne og knapperne, der starter dem, ligger i Kontrolrummet.</div><button class="wp-button is-secondary is-sm" type="button" data-agents-go="control">Åbn Kontrolrum</button></div>`;
}

// compact: in the Kontrolrum, whose own list above already holds the tasks an agent can take.
function renderPlan({ compact = false } = {}) {
  const view = state.plan;
  const plan = view && !view.empty && !view.stale ? view.plan : null;
  const running = state.planRunning || ["writing", "applying"].includes(view?.phase);
  const settings = view?.settings || {};
  const groups = plan ? PLAN_GROUPS.filter((bucket) => plan.buckets?.[bucket]?.length) : [];
  return `
    <section class="wp-section agents-plan">
      <div class="wp-section-header">
        <div>
          <h3 class="wp-section-title">Your day</h3>
          <p class="wp-section-description">${plan ? `Planned ${escapeHtml(formatAgo(plan.writtenAt))} from ${plural(view.taskCount || 0, "open task", "open tasks")} in My Tasks.` : "The agent goes through My Tasks, puts each task in your sections in order, lays today's into time around meetings and lunch, and tags what an agent can take."} It never closes, deletes or renames a task, never moves a deadline that has not passed, and leaves your own sections (ideas, Julie's) where they are.</p>
        </div>
        <button class="wp-button is-secondary is-sm" type="button" data-agents-action="plan-run"${running ? " disabled" : ""}>${state.planRunning ? "Starting" : "Plan the day"}</button>
      </div>
      ${renderPlanStatus(view)}
      ${plan ? `
        ${plan.headline ? `<p class="agents-plan-headline">${escapeHtml(plan.headline)}</p>` : ""}
        ${plan.focus ? `<div class="agents-plan-focus"><p class="wp-eyebrow">Most value today</p><p><strong>${planTaskLink(plan.focus)}</strong></p>${plan.focus.why ? `<p class="agents-item-detail">${escapeHtml(plan.focus.why)}</p>` : ""}</div>` : ""}
        ${renderPlanTimeline(plan)}
        ${plan.overflow?.length ? `<p class="agents-plan-subhead">Today, but no time left for them</p>${renderPlanList(plan.overflow)}` : ""}
        ${!compact && plan.agentTasks?.length ? `<p class="agents-plan-subhead">An agent can take ${plural(plan.agentTasks.length, "task", "tasks")} now</p><p class="wp-help">Tagged “🤖 Agent kan” in Asana: today's and the next days' tasks an agent can do. Write a comment on one in Asana, or press Start in the Kontrolrum, and the tag follows the agent: i kø, arbejder, venter på dig, færdig – tjek.</p>${renderPlanList(plan.agentTasks, { agent: true })}` : ""}
        ${!compact && plan.agentLater?.length ? `<details class="agents-plan-group"><summary>An agent could also take, later (${plan.agentLater.length})</summary><p class="wp-help">Not tagged: they are not planned for the next days. They are tagged when they move up.</p>${renderPlanList(plan.agentLater, { agent: true })}</details>` : ""}
        ${plan.notes?.length ? `<p class="agents-plan-subhead">Worth knowing</p><ul class="agents-items">${plan.notes.map((note) => `<li class="agents-item"><p class="agents-item-detail">${escapeHtml(note)}</p></li>`).join("")}</ul>` : ""}
        ${groups.map((bucket) => `<details class="agents-plan-group"><summary>${escapeHtml(plan.labels?.[bucket] || bucket)} (${plan.buckets[bucket].length})</summary>${renderPlanList(plan.buckets[bucket])}</details>`).join("")}
        ${plan.unplanned?.length ? `<details class="agents-plan-group"><summary>Not planned (${plan.unplanned.length})</summary><p class="wp-help">The model left these out; they stay where they are.</p>${renderPlanList(plan.unplanned)}</details>` : ""}` : ""}
      <div class="agents-brief-settings">
        <label class="wp-check"><input type="checkbox" data-agents-plan-setting="applyToAsana"${settings.applyToAsana !== false ? " checked" : ""}> Write the plan to my Asana (order, today's times, agent tag)</label>
        <span class="wp-help">Working day ${escapeHtml(settings.workdayStart || "08:00")}-${escapeHtml(settings.workdayEnd || "16:00")}, lunch ${escapeHtml(settings.lunchStart || "12:00")}-${escapeHtml(settings.lunchEnd || "12:30")}.${view?.asana?.writes ? ` ${view.asana.done} of ${view.asana.writes} changes written today.` : ""}</span>
      </div>
      ${view?.log?.length && !view.stale ? `<details class="agents-log"><summary>What the plan did</summary><ul>${view.log.slice().reverse().map((entry) => `<li>${escapeHtml(formatClockTime(entry.at))} ${escapeHtml(entry.event)}</li>`).join("")}</ul></details>` : ""}
    </section>`;
}

// The plan shows in the Kontrolrum and (as a pointer) in the morning brief; whichever is open is redrawn.
function renderPlanViews() {
  if (state.control) state.control.plan = state.plan;
  if (state.view === "brief") renderBrief();
  if (state.view === "control" && !controlEditing()) renderControl();
}

function followPlan() {
  clearTimeout(state.planTimer);
  state.planTimer = null;
  if (!["writing", "applying"].includes(state.plan?.phase)) return;
  state.planTimer = setTimeout(async () => {
    try {
      const payload = await callAgents("day_plan_tick", { method: "POST", body: {} });
      state.plan = payload.plan;
      state.planError = "";
    } catch (error) {
      state.planError = error.message;
    }
    renderPlanViews();
    followPlan();
  }, BRIEF_POLL_MS);
}

async function loadPlan() {
  try {
    const payload = await callAgents("day_plan");
    state.plan = payload.plan;
    state.planError = "";
  } catch (error) {
    state.planError = error.message;
  }
  renderPlanViews();
  followPlan();
}

async function runPlanNow() {
  if (state.planRunning) return;
  state.planRunning = true;
  state.planError = "";
  renderPlanViews();
  try {
    const payload = await callAgents("day_plan_run", { method: "POST", body: {} });
    state.plan = payload.plan;
  } catch (error) {
    state.planError = error.message;
  } finally {
    state.planRunning = false;
    renderPlanViews();
    followPlan();
  }
}

async function setPlanSetting(applyToAsana) {
  try {
    const payload = await callAgents("day_plan_settings", { method: "POST", body: { applyToAsana } });
    state.plan = payload.plan;
    state.planError = "";
  } catch (error) {
    state.planError = error.message;
  }
  renderPlanViews();
}

// ---------------------------------------------------------------------------------------------
// Kontrolrum: start agents on the user's PC and follow them (server/agents/agent-runs.js, scripts/agent-runner.js).
// Biblen is the queue and the screen; the runner on the PC runs Claude Code. A run is signed in this browser with the
// key the PC runner holds, so nobody else with the shared password can start an agent on the user's PC.

const AGENT_KEY_STORAGE = "westpack-agent-key";
const CONTROL_POLL_MS = 5000;
const RUN_STATUS = {
  queued: { label: "I kø", tone: "" },
  running: { label: "Arbejder", tone: "is-info" },
  waiting: { label: "Venter på dig", tone: "is-warning" },
  review: { label: "Færdig – tjek", tone: "is-success" },
  done: { label: "Set", tone: "" },
  failed: { label: "Fejlede", tone: "is-danger" },
  cancelled: { label: "Stoppet", tone: "" }
};

function readAgentKey() {
  try {
    return localStorage.getItem(AGENT_KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

function saveAgentKey(value) {
  try {
    if (value) localStorage.setItem(AGENT_KEY_STORAGE, value);
    else localStorage.removeItem(AGENT_KEY_STORAGE);
  } catch {}
  state.agentKey = value;
}

// The same text the runner checks (signingText in server/agents/agent-runs.js).
async function signRun(fields) {
  const key = state.agentKey;
  if (!key) throw new Error("Forbind denne browser med PC-agenten først.");
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const text = ["v1", fields.id, fields.kind, fields.taskGid || "", fields.text || ""].join("\n");
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(text));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function linkify(text) {
  return escapeHtml(text).replace(/https?:\/\/[^\s<>"')\]]+/g, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
}

function renderRunner(runner) {
  if (!runner) return "";
  if (runner.online && runner.busy) return `<span class="wp-status is-info">PC-agenten arbejder</span><span class="wp-help">${escapeHtml(runner.host || "")}</span>`;
  if (runner.online) return `<span class="wp-status is-success">PC-agenten er klar</span><span class="wp-help">${escapeHtml(runner.host || "")}, sidst set ${escapeHtml(formatAgo(runner.seenAt))}</span>`;
  return `<span class="wp-status is-warning">PC-agenten er ikke forbundet</span><span class="wp-help">${runner.seenAt ? `Sidst set ${escapeHtml(formatAgo(runner.seenAt))}. ` : ""}Det du starter, venter i køen, til PC'en er tændt.</span>`;
}

function renderKey() {
  if (state.agentKey) return `<p class="wp-help agents-control-key">Denne browser kan starte agenter på din PC. <button class="wp-button is-ghost is-sm" type="button" data-agents-action="forget-key">Glem nøglen</button></p>`;
  return `
    <div class="wp-alert is-info"><div>
      <strong>Forbind denne browser med PC-agenten</strong>
      Kør <code>powershell -ExecutionPolicy Bypass -File scripts\\register-agent-runner.ps1</code> på din PC én gang. Den starter agenten og kopierer nøglen til udklipsholderen. Sæt den ind her. Nøglen bliver i denne browser og på PC'en, aldrig på serveren, så kun du kan starte agenter.
      <div class="agents-control-keyform"><input class="wp-input" type="password" autocomplete="off" placeholder="Agent-nøgle" data-agents-field-control="keyDraft" value="${escapeHtml(state.keyDraft || "")}"><button class="wp-button is-sm" type="button" data-agents-action="save-key">Forbind</button></div>
    </div></div>`;
}

// Every run is a Claude Code conversation on the PC, which the Claude Code extension in VS Code opens by its id. A
// working agent is stopped first (Claude must not write to the conversation while the user does); otherwise the link
// opens at once, and the click also tells biblen, so the agent lets go of the task.
function chatLink(run) {
  return `vscode://anthropic.claude-code/open?session=${encodeURIComponent(run.conversation || run.id)}`;
}

function takeOverControl(run, { big = false } = {}) {
  if (!run.turns) return ""; // never ran: there is no conversation to open
  const size = big ? "" : " is-sm";
  if (run.status === "running" || state.takingOver[run.id] === "stopping") {
    return state.takingOver[run.id] === "stopping"
      ? `<span class="agents-item-meta">Stopper agenten …</span>`
      : `<button class="wp-button${big ? "" : " is-secondary"}${size}" type="button" data-agents-run-takeover="${escapeHtml(run.id)}">${big ? "Stop agenten og tag over" : "Tag over i chat"}</button>`;
  }
  return `<a class="wp-button${big ? "" : " is-secondary"}${size}" href="${escapeHtml(chatLink(run))}" data-agents-run-takeover-open="${escapeHtml(run.id)}">${big ? "Åbn samtalen i VS Code" : "Tag over i chat"}</a>`;
}

// An agent never writes on a colleague's task; what it would have said waits here for the user (comment-approval.js).
function renderProposals() {
  const pending = state.control?.proposals?.pending || [];
  if (!pending.length) return "";
  return `
    <section class="wp-section agents-proposals" id="agents-proposals">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Venter på din godkendelse</h3><p class="wp-section-description">En agent skriver aldrig selv på en kollegas opgave. Det, den ville skrive, står her og på din opgave i Asana, hvor du også kan svare "send" eller "send ikke". Intet er sendt, før du har sagt ja.</p></div></div>
      <ul class="agents-items">${pending.map((item) => {
        const busy = state.commentBusy === item.id;
        const draft = state.commentDrafts[item.id] ?? item.text;
        return `
        <li class="agents-item">
          <div class="agents-item-head"><strong>Til ${escapeHtml(item.assigneeName || "en kollega")} på ${item.taskUrl ? externalLink(item.taskUrl, item.taskName || "opgaven") : escapeHtml(item.taskName || "opgaven")}</strong><span class="agents-when">${escapeHtml(formatAgo(item.updatedAt))}</span></div>
          ${item.runTitle ? `<p class="agents-item-meta">Foreslået af agenten på «${escapeHtml(item.runTitle)}»</p>` : ""}
          <textarea class="wp-textarea" rows="${Math.min(12, Math.max(3, draft.split(/\n/).length + 1))}" data-agents-comment-draft="${escapeHtml(item.id)}"${busy ? " disabled" : ""}>${escapeHtml(draft)}</textarea>
          <div class="agents-run-actions">
            <button class="wp-button is-sm" type="button" data-agents-comment-send="${escapeHtml(item.id)}"${busy ? " disabled" : ""}>${busy ? "Sender …" : `Send til ${escapeHtml((item.assigneeName || "kollegaen").split(" ")[0])}`}</button>
            <button class="wp-button is-ghost is-sm" type="button" data-agents-comment-drop="${escapeHtml(item.id)}"${busy ? " disabled" : ""}>Send ikke</button>
          </div>
        </li>`;
      }).join("")}</ul>
    </section>`;
}

async function decideComment(action, id) {
  state.commentBusy = id;
  renderControl();
  try {
    await callAgents(action, { method: "POST", body: action === "comment_approve" ? { id, text: state.commentDrafts[id] } : { id } });
    delete state.commentDrafts[id];
    state.controlError = "";
  } catch (error) {
    state.controlError = error.message;
  }
  state.commentBusy = "";
  await loadControl();
}

function renderTakeOver() {
  if (!state.focusRunId) return "";
  const run = (state.control?.runs || []).find((item) => item.id === state.focusRunId && item.turns !== undefined && item.conversation) || state.focusRun;
  const close = `<button class="wp-button is-ghost is-sm" type="button" data-agents-action="takeover-close">Luk</button>`;
  if (!run) return `<section class="wp-section agents-takeover"><p class="agents-item-meta">${state.focusError ? `Kørslen kunne ikke hentes: ${escapeHtml(state.focusError)}` : "Henter kørslen …"}</p>${state.focusError ? close : ""}</section>`;
  const conversation = run.conversation || run.id;
  const note = !run.turns
    ? "Agenten nåede ikke at gå i gang, så der er ingen samtale at tage over."
    : run.status === "running"
      ? "Agenten arbejder på den lige nu. Ét klik stopper den, så åbner du samtalen med alt, den har lavet."
      : run.takenOverAt
        ? "Du har taget den over. Åbn samtalen igen, når du vil."
        : "Ét klik åbner samtalen i Claude Code i VS Code med alt, agenten har lavet og læst. Agenten slipper opgaven, så den ikke arbejder videre bag dig.";
  return `
    <section class="wp-section agents-takeover">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Tag over i en chat</h3><p class="wp-section-description"><strong>${escapeHtml(run.title || "")}</strong> · ${badge(RUN_STATUS, run.status)}</p></div>${close}</div>
      <p class="agents-item-detail">${note}</p>
      <div class="agents-run-actions">${takeOverControl(run, { big: true })}</div>
      ${run.turns ? `<p class="agents-item-meta">Åbner VS Code ikke? Kør <code>claude --resume ${escapeHtml(conversation)}</code> i en terminal i westpack-meta-control.</p>` : ""}
    </section>`;
}

async function takeOverRun(id) {
  state.takingOver[id] = "stopping";
  renderControl();
  try {
    await callAgents("run_takeover", { method: "POST", body: { id } });
    // The runner stops Claude on its next report (a few seconds); the conversation is opened only after that.
    for (let i = 0; i < 30; i += 1) {
      const { run } = await callAgents("run", { query: { id } });
      state.focusRun = run;
      if (run.status !== "running") break;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    state.controlError = "";
  } catch (error) {
    state.controlError = error.message;
  }
  delete state.takingOver[id];
  await loadControl();
}

async function loadFocusRun() {
  if (!state.focusRunId) return;
  // Opened from Asana before logging in, this first read is refused; the control view reads it again after login.
  try {
    const { run } = await callAgents("run", { query: { id: state.focusRunId } });
    state.focusRun = run;
    state.focusError = "";
  } catch (error) {
    state.focusRun = null;
    state.focusError = /401|log ?in|auth/i.test(String(error.message)) ? "" : error.message;
  }
  if (state.view === "control" && !controlEditing()) renderControl();
}

// Opened from the link in an agent's Asana comment (#tag-over/<run id>).
export function focusAgentRun(id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return;
  state.focusRunId = String(id).toLowerCase();
  state.focusRun = null;
  loadFocusRun();
}

function renderRunCard(run) {
  const status = badge(RUN_STATUS, run.status);
  const head = `<div class="agents-item-head">${status}<strong>${run.taskUrl ? externalLink(run.taskUrl, run.title) : escapeHtml(run.title)}</strong><span class="agents-when">${escapeHtml(formatAgo(run.updatedAt || run.createdAt))}</span></div>`;
  const stop = `${["queued", "running", "waiting"].includes(run.status) ? `<button class="wp-button is-ghost is-sm" type="button" data-agents-run-cancel="${escapeHtml(run.id)}">Stop</button>` : ""}${takeOverControl(run)}`;
  let body = "";
  if (run.status === "running" || run.status === "queued") {
    const lines = (run.progress || []).slice(-8);
    body = run.status === "queued"
      ? `<p class="agents-item-meta">${run.resuming ? "Fortsætter med dit svar, når PC-agenten tager den." : "Starter, når PC-agenten tager den."}</p>`
      : `<ul class="agents-run-progress">${lines.map((line) => `<li>${escapeHtml(line.text)}</li>`).join("") || "<li>Starter Claude …</li>"}</ul>`;
  } else if (run.status === "waiting" && run.question) {
    const draft = state.answerDrafts[run.id] || "";
    body = `
      ${run.question.before ? `<p class="agents-item-detail agents-run-text">${linkify(run.question.before)}</p>` : ""}
      <div class="agents-run-question"><p><strong>${linkify(run.question.text)}</strong></p>
        ${(run.question.options || []).length ? `<div class="agents-run-options">${run.question.options.map((option, index) => `<button class="wp-button is-secondary is-sm" type="button" data-agents-run-answer="${escapeHtml(run.id)}" data-agents-option="${index}">${escapeHtml(option)}</button>`).join("")}</div>` : ""}
        <textarea class="wp-textarea" rows="2" placeholder="Eller skriv dit svar" data-agents-answer-draft="${escapeHtml(run.id)}">${escapeHtml(draft)}</textarea>
        <button class="wp-button is-sm" type="button" data-agents-run-answer="${escapeHtml(run.id)}">Send svar</button>
      </div>`;
  } else if (run.status === "review" && run.result) {
    body = `<div class="agents-item-detail agents-run-text">${linkify(run.result.text)}</div><div class="agents-run-actions"><button class="wp-button is-secondary is-sm" type="button" data-agents-run-close="${escapeHtml(run.id)}">Set - fjern fra listen</button></div>`;
  } else if (run.status === "failed") {
    body = `<p class="agents-item-detail wp-error">${linkify(run.error || "")}</p><div class="agents-run-actions"><button class="wp-button is-secondary is-sm" type="button" data-agents-run-retry="${escapeHtml(run.id)}">Start igen</button><button class="wp-button is-ghost is-sm" type="button" data-agents-run-close="${escapeHtml(run.id)}">Fjern</button></div>`;
  }
  return `<li class="agents-item agents-run is-${escapeHtml(run.status)}">${head}${body}${stop ? `<div class="agents-run-actions">${stop}</div>` : ""}</li>`;
}

function renderControl() {
  const node = byId("agents-control");
  if (!node) return;
  const view = state.control;
  if (state.controlError && !view) {
    node.innerHTML = `<div class="wp-state is-error"><p class="wp-state-title">Kontrolrummet kunne ikke hentes</p><p class="wp-state-body">${escapeHtml(state.controlError)}</p></div>`;
    return;
  }
  if (!view) {
    node.innerHTML = '<div class="wp-loading"><span class="wp-spinner"></span> Henter</div>';
    return;
  }
  const allRuns = view.runs || [];
  const active = allRuns.filter((run) => ["queued", "running", "waiting"].includes(run.status));
  const review = allRuns.filter((run) => run.status === "review" || run.status === "failed");
  const finished = allRuns.filter((run) => ["done", "cancelled"].includes(run.status)).slice(0, 12);
  const plan = view.plan && !view.plan.empty && !view.plan.stale ? view.plan.plan : null;
  const busyTask = new Map(allRuns.filter((run) => run.kind === "task" && ["queued", "running", "waiting", "review"].includes(run.status)).map((run) => [run.taskGid, run]));
  const ready = (plan?.agentTasks || []).filter((task) => !busyTask.has(task.gid));
  const canStart = Boolean(state.agentKey);
  node.innerHTML = `
    ${state.controlError ? `<div class="wp-alert is-danger"><div><strong>Seneste handling fejlede</strong>${escapeHtml(state.controlError)}</div></div>` : ""}
    ${renderProposals()}
    ${renderTakeOver()}
    <div class="agents-control-runner">${renderRunner(view.runner)}</div>
    ${renderKey()}
    ${active.length || review.length ? `
    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Agenterne</h3><p class="wp-section-description">Det, der kører, venter på dig eller er klar til dit tjek. På opgaven i Asana følger tagget med: 🤖 Agent i kø, arbejder, venter på dig, færdig – tjek.</p></div></div>
      <ul class="agents-items">${[...active, ...review].map(renderRunCard).join("")}</ul>
    </section>` : ""}
    <section class="wp-section">
      <div class="wp-section-header">
        <div><h3 class="wp-section-title">Klar til en agent</h3><p class="wp-section-description">Dagsplanens opgaver i dag og de næste dage, som en agent kan lave. Start én, eller dem alle; de kører én ad gangen på din PC.</p></div>
        ${ready.length > 1 ? `<button class="wp-button is-sm" type="button" data-agents-action="start-all"${canStart ? "" : " disabled"}>Start alle (${ready.length})</button>` : ""}
      </div>
      ${ready.length ? `<ul class="agents-items">${ready.map((task) => `
        <li class="agents-item">
          <div class="agents-item-head">${badge(AGENT_FIT, task.agent)}<strong>${planTaskLink(task)}</strong>${task.due ? `<span class="agents-when">Frist ${escapeHtml(formatDay(task.due, SHORT_DAY))}</span>` : ""}</div>
          ${task.agentWhat ? `<p class="agents-item-detail">${escapeHtml(task.agentWhat)}</p>` : ""}
          <div class="agents-run-start">
            <input class="wp-input" type="text" placeholder="Instruks til agenten (valgfri)" data-agents-task-note="${escapeHtml(task.gid)}" value="${escapeHtml(state.taskNotes[task.gid] || "")}">
            <button class="wp-button is-sm" type="button" data-agents-task-start="${escapeHtml(task.gid)}"${canStart ? "" : " disabled"}>Start</button>
          </div>
        </li>`).join("")}</ul>` : `<div class="wp-state"><p class="wp-state-title">${plan ? "Ingen opgaver venter på en agent" : "Dagen er ikke planlagt endnu"}</p><p class="wp-state-body">${plan ? "Dagsplanen tagger opgaver, som en agent kan tage i dag eller de næste dage." : "Dagsplanen laves efter morgenbriefen, eller nu med Plan the day herunder."}</p></div>`}
    </section>
    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Giv agenten en opgave</h3><p class="wp-section-description">Alt, du ville bede Claude om: en analyse, en status, en mail til versionering. Den har den samme viden og adgang som en session på din PC.</p></div></div>
      <div class="agents-run-prompt">
        <textarea class="wp-textarea" rows="3" placeholder="Fx: Lav dagens status, eller: Hvordan har W49 Sidste chance klaret sig i IT og SE?" data-agents-field-control="promptDraft">${escapeHtml(state.promptDraft || "")}</textarea>
        <button class="wp-button" type="button" data-agents-action="start-prompt"${canStart ? "" : " disabled"}>Start agenten</button>
      </div>
    </section>
    ${renderPlan({ compact: true })}
    ${finished.length ? `<details class="agents-plan-group"><summary>Tidligere kørsler (${finished.length})</summary><ul class="agents-items">${finished.map((run) => `<li class="agents-item"><div class="agents-item-head">${badge(RUN_STATUS, run.status)}<strong>${escapeHtml(run.title)}</strong><span class="agents-when">${escapeHtml(formatAgo(run.updatedAt))}</span>${takeOverControl(run)}</div></li>`).join("")}</ul></details>` : ""}`;
}

async function loadControl() {
  try {
    const payload = await callAgents("control");
    state.control = payload;
    state.plan = payload.plan;
    state.controlError = "";
  } catch (error) {
    state.controlError = error.message;
  }
  if (state.view === "control" && !controlEditing()) renderControl();
  followControl();
}

// A redraw while the user types would throw away the cursor; the poll skips the redraw then.
function controlEditing() {
  const active = document.activeElement;
  return Boolean(active && byId("agents-control")?.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName));
}

function followControl() {
  clearTimeout(state.controlTimer);
  state.controlTimer = null;
  if (state.view !== "control") return;
  state.controlTimer = setTimeout(loadControl, CONTROL_POLL_MS);
}

async function controlPost(action, body) {
  try {
    await callAgents(action, { method: "POST", body });
    state.controlError = "";
  } catch (error) {
    state.controlError = error.message;
  }
  await loadControl();
}

async function startTaskRun(task, note = "") {
  const id = crypto.randomUUID();
  const sig = await signRun({ id, kind: "task", taskGid: task.gid, text: note });
  await callAgents("run_start", { method: "POST", body: { id, kind: "task", taskGid: task.gid, taskName: task.name, taskUrl: task.url, what: task.agentWhat, note, sig } });
}

async function startTask(gid) {
  const task = (state.control?.plan?.plan?.agentTasks || []).find((item) => item.gid === gid);
  if (!task) return;
  try {
    await startTaskRun(task, state.taskNotes[gid] || "");
    delete state.taskNotes[gid];
    state.controlError = "";
  } catch (error) {
    state.controlError = error.message;
  }
  await loadControl();
}

async function startAllTasks() {
  const runsNow = state.control?.runs || [];
  const busy = new Set(runsNow.filter((run) => run.kind === "task" && ["queued", "running", "waiting", "review"].includes(run.status)).map((run) => run.taskGid));
  try {
    for (const task of state.control?.plan?.plan?.agentTasks || []) {
      if (!busy.has(task.gid)) await startTaskRun(task, state.taskNotes[task.gid] || "");
    }
    state.controlError = "";
  } catch (error) {
    state.controlError = error.message;
  }
  await loadControl();
}

async function startPrompt(text) {
  const prompt = String(text || "").trim();
  if (prompt.length < 4) return;
  try {
    const id = crypto.randomUUID();
    const sig = await signRun({ id, kind: "prompt", taskGid: "", text: prompt });
    await callAgents("run_start", { method: "POST", body: { id, kind: "prompt", prompt, sig } });
    state.promptDraft = "";
    state.controlError = "";
  } catch (error) {
    state.controlError = error.message;
  }
  await loadControl();
}

async function retryRun(id) {
  const run = (state.control?.runs || []).find((item) => item.id === id);
  if (!run) return;
  if (run.kind === "task") {
    try {
      await startTaskRun({ gid: run.taskGid, name: run.taskName, url: run.taskUrl, agentWhat: run.what }, run.note || "");
      await callAgents("run_close", { method: "POST", body: { id } });
      state.controlError = "";
    } catch (error) {
      state.controlError = error.message;
    }
    await loadControl();
  } else {
    await startPrompt(run.prompt);
    await controlPost("run_close", { id });
  }
}

async function answerRun(id, answer) {
  const text = String(answer || "").trim();
  if (!text) return;
  try {
    const sig = await signRun({ id, kind: "answer", taskGid: "", text });
    await callAgents("run_answer", { method: "POST", body: { id, answer: text, sig } });
    delete state.answerDrafts[id];
    state.controlError = "";
  } catch (error) {
    state.controlError = error.message;
  }
  await loadControl();
}

function handleControlClick(target) {
  if (target.closest('[data-agents-action="save-key"]')) {
    const value = String(state.keyDraft || "").trim();
    if (value.length >= 16) {
      saveAgentKey(value);
      state.keyDraft = "";
    }
    renderControl();
    return true;
  }
  if (target.closest('[data-agents-action="forget-key"]')) {
    saveAgentKey("");
    renderControl();
    return true;
  }
  if (target.closest('[data-agents-action="start-all"]')) {
    startAllTasks();
    return true;
  }
  if (target.closest('[data-agents-action="start-prompt"]')) {
    startPrompt(state.promptDraft);
    return true;
  }
  const start = target.closest("[data-agents-task-start]");
  if (start) {
    start.disabled = true;
    startTask(start.dataset.agentsTaskStart);
    return true;
  }
  const answer = target.closest("[data-agents-run-answer]");
  if (answer) {
    const id = answer.dataset.agentsRunAnswer;
    const run = (state.control?.runs || []).find((item) => item.id === id);
    const option = answer.dataset.agentsOption;
    answerRun(id, option !== undefined ? run?.question?.options?.[Number(option)] : state.answerDrafts[id]);
    return true;
  }
  const sendComment = target.closest("[data-agents-comment-send]");
  if (sendComment) {
    decideComment("comment_approve", sendComment.dataset.agentsCommentSend);
    return true;
  }
  const dropComment = target.closest("[data-agents-comment-drop]");
  if (dropComment) {
    decideComment("comment_drop", dropComment.dataset.agentsCommentDrop);
    return true;
  }
  const takeOver = target.closest("[data-agents-run-takeover]");
  if (takeOver) {
    takeOverRun(takeOver.dataset.agentsRunTakeover);
    return true;
  }
  // The link itself opens VS Code (a real click, so the browser allows it); biblen is told alongside, so the agent lets
  // go of the task.
  const takeOverOpen = target.closest("[data-agents-run-takeover-open]");
  if (takeOverOpen) {
    controlPost("run_takeover", { id: takeOverOpen.dataset.agentsRunTakeoverOpen });
    return true;
  }
  if (target.closest('[data-agents-action="takeover-close"]')) {
    state.focusRunId = "";
    state.focusRun = null;
    if (/^#tag-over\//.test(window.location.hash)) history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    renderControl();
    return true;
  }
  const cancel = target.closest("[data-agents-run-cancel]");
  if (cancel) {
    controlPost("run_cancel", { id: cancel.dataset.agentsRunCancel });
    return true;
  }
  const close = target.closest("[data-agents-run-close]");
  if (close) {
    controlPost("run_close", { id: close.dataset.agentsRunClose });
    return true;
  }
  const retry = target.closest("[data-agents-run-retry]");
  if (retry) {
    retryRun(retry.dataset.agentsRunRetry);
    return true;
  }
  return false;
}

function handleControlInput(target) {
  const field = target.closest("[data-agents-field-control]");
  if (field) {
    state[field.dataset.agentsFieldControl] = field.value;
    return true;
  }
  const note = target.closest("[data-agents-task-note]");
  if (note) {
    state.taskNotes[note.dataset.agentsTaskNote] = note.value;
    return true;
  }
  const commentDraft = target.closest("[data-agents-comment-draft]");
  if (commentDraft) {
    state.commentDrafts[commentDraft.dataset.agentsCommentDraft] = commentDraft.value;
    return true;
  }
  const draft = target.closest("[data-agents-answer-draft]");
  if (draft) {
    state.answerDrafts[draft.dataset.agentsAnswerDraft] = draft.value;
    return true;
  }
  return false;
}

function followBrief() {
  clearTimeout(state.briefTimer);
  state.briefTimer = null;
  if (state.brief?.phase !== "writing") return;
  state.briefTimer = setTimeout(async () => {
    try {
      const payload = await callAgents("brief_tick", { method: "POST", body: {} });
      state.brief = payload.brief;
      state.briefError = "";
    } catch (error) {
      state.briefError = error.message;
    }
    updateBadge();
    if (state.view === "brief") renderBrief();
    if (state.brief?.phase === "writing") followBrief();
    else loadOverview();
  }, BRIEF_POLL_MS);
}

async function loadBrief() {
  try {
    const payload = await callAgents("brief");
    state.brief = payload.brief;
    state.briefError = "";
  } catch (error) {
    state.briefError = error.message;
  }
  updateBadge();
  if (state.view === "brief") renderBrief();
  followBrief();
}

async function runBriefNow() {
  if (state.briefRunning) return;
  state.briefRunning = true;
  state.briefError = "";
  renderBrief();
  try {
    const payload = await callAgents("brief_run", { method: "POST", body: {} });
    state.brief = payload.brief;
  } catch (error) {
    state.briefError = error.message;
  } finally {
    state.briefRunning = false;
    updateBadge();
    renderBrief();
    followBrief();
  }
}

async function setBriefSetting(createTasks) {
  try {
    const payload = await callAgents("brief_settings", { method: "POST", body: { createTasks } });
    state.brief = payload.brief;
    state.briefError = "";
  } catch (error) {
    state.briefError = error.message;
  }
  renderBrief();
}

// ---------------------------------------------------------------------------------------------
// Watchdog

function renderItem(check, item) {
  const muteKey = `${check.id}:${item.key}`;
  return `
    <li class="agents-item${item.muted ? " is-muted" : ""}">
      <div class="agents-item-head">${badge(STATUS, item.status)}<strong>${escapeHtml(item.title)}</strong></div>
      ${item.detail ? `<p class="agents-item-detail">${escapeHtml(item.detail)}</p>` : ""}
      ${item.list?.length ? `<ul class="agents-item-list">${item.list.map((entry) => `<li>${escapeHtml(entry)}</li>`).join("")}</ul>` : ""}
      ${["alert", "warn", "error"].includes(item.status) || item.muted ? `<p class="agents-item-meta">${item.muted
        ? `Muted ${escapeHtml(formatTime(item.muted.at))}${item.muted.note ? ` - ${escapeHtml(item.muted.note)}` : ""}. It alerts again if its state changes. <button class="wp-button is-ghost is-sm" type="button" data-agents-unmute="${escapeHtml(muteKey)}"${state.muting === muteKey ? " disabled" : ""}>Unmute</button>`
        : state.muteDraft === muteKey
          ? `<span class="agents-mute-form"><input class="wp-input" type="text" maxlength="300" data-agents-mute-note placeholder="Why it is fine for now (optional, shown to colleagues)"><button class="wp-button is-sm" type="button" data-agents-mute="${escapeHtml(muteKey)}"${state.muting === muteKey ? " disabled" : ""}>Mute</button><button class="wp-button is-ghost is-sm" type="button" data-agents-mute-cancel>Cancel</button></span>`
          : `<button class="wp-button is-ghost is-sm" type="button" data-agents-mute-draft="${escapeHtml(muteKey)}">Mute until it changes</button>`}</p>` : ""}
    </li>`;
}

function renderCheck(check) {
  const items = check.items || [];
  const open = ["alert", "warn", "error"].includes(check.status) || items.some((item) => ["alert", "warn"].includes(item.status));
  return `
    <details class="agents-check"${open ? " open" : ""}>
      <summary>
        <span class="agents-check-status">${badge(STATUS, check.status)}</span>
        <span class="agents-check-title"><strong>${escapeHtml(check.title)}</strong><span>${escapeHtml(check.summary || "")}</span></span>
        <span class="agents-check-meta">${escapeHtml(check.cadence === "daily" ? "Each morning" : "Hourly")}${check.checkedAt ? ` · ${escapeHtml(formatAgo(check.checkedAt))}` : ""}</span>
      </summary>
      <div class="agents-check-body">
        <p class="agents-check-description">${escapeHtml(check.description || "")}</p>
        ${check.detail ? `<p class="agents-item-detail">${escapeHtml(check.detail)}</p>` : ""}
        ${items.length ? `<ul class="agents-items">${items.map((item) => renderItem(check, item)).join("")}</ul>` : ""}
      </div>
    </details>`;
}

function renderWatchdog() {
  const node = byId("agents-watchdog");
  const note = byId("agents-watchdog-run-note");
  const button = byId("agents-watchdog-run");
  if (button) {
    button.disabled = state.running;
    button.classList.toggle("is-loading", state.running);
    button.textContent = state.running ? "Checking - about two minutes" : "Run every check now";
  }
  if (note) note.textContent = state.watchdog?.ranAt ? `Last run ${formatAgo(state.watchdog.ranAt)}` : "";
  if (!node) return;
  if (state.watchdogError && !state.watchdog) {
    node.innerHTML = `<div class="wp-state is-error"><p class="wp-state-title">The watchdog could not be loaded</p><p class="wp-state-body">${escapeHtml(state.watchdogError)}</p></div>`;
    return;
  }
  if (!state.watchdog) {
    node.innerHTML = '<div class="wp-loading"><span class="wp-spinner"></span> Loading</div>';
    return;
  }
  const counts = state.watchdog.counts || {};
  node.innerHTML = `
    ${state.watchdogError ? `<div class="wp-alert is-danger"><div><strong>The run did not finish</strong>${escapeHtml(state.watchdogError)}</div></div>` : ""}
    ${state.watchdog.empty ? '<div class="wp-alert is-info"><div><strong>Not run yet</strong>The first scheduled run happens at seven minutes past the hour. Run it now to see the checks straight away.</div></div>' : `
    <div class="wp-metrics agents-metrics">
      <div class="wp-metric"><span class="wp-metric-label">Alerts</span><span class="wp-metric-value">${counts.alert || 0}</span><span class="wp-metric-caption">broken or costing money now</span></div>
      <div class="wp-metric"><span class="wp-metric-label">Warnings</span><span class="wp-metric-value">${counts.warn || 0}</span><span class="wp-metric-caption">look at it today</span></div>
      <div class="wp-metric"><span class="wp-metric-label">Couldn't check</span><span class="wp-metric-value">${counts.error || 0}</span><span class="wp-metric-caption">no verdict either way</span></div>
      <div class="wp-metric"><span class="wp-metric-label">Muted</span><span class="wp-metric-value">${counts.muted || 0}</span><span class="wp-metric-caption">until their state changes</span></div>
    </div>`}
    <div class="agents-checks">${(state.watchdog.checks || []).map(renderCheck).join("")}</div>
    <p class="agents-footnote">Read-only. Meta is asked a handful of times an hour and a rate limit is never retried, so the dashboard's quota is untouched. Pages and shops are visited one at a time, the way a person clicks through.</p>`;
}

async function loadWatchdog() {
  try {
    const payload = await callAgents("watchdog");
    state.watchdog = payload.watchdog;
    state.watchdogError = "";
  } catch (error) {
    state.watchdogError = error.message;
  }
  updateBadge();
  if (state.view === "watchdog") renderWatchdog();
}

async function runWatchdogNow() {
  if (state.running) return;
  state.running = true;
  state.watchdogError = "";
  renderWatchdog();
  try {
    const payload = await callAgents("watchdog_run", { method: "POST", body: {} });
    state.watchdog = payload.watchdog;
  } catch (error) {
    state.watchdogError = error.message;
  } finally {
    state.running = false;
    updateBadge();
    renderWatchdog();
    loadOverview();
  }
}

async function setMute(key, mute, note = "") {
  const [checkId, ...rest] = key.split(":");
  const itemKey = rest.join(":");
  state.muting = key;
  renderWatchdog();
  try {
    const payload = await callAgents(mute ? "watchdog_mute" : "watchdog_unmute", { method: "POST", body: { checkId, itemKey, note } });
    state.watchdog = payload.watchdog;
  } catch (error) {
    state.watchdogError = error.message;
  } finally {
    state.muting = "";
    state.muteDraft = "";
    updateBadge();
    renderWatchdog();
    loadOverview();
  }
}

// ---------------------------------------------------------------------------------------------
// Email check

function templatesFor(country) {
  return state.email.templates[country] || null;
}

async function loadTemplates(country) {
  if (templatesFor(country) || state.email.templatesLoading) return;
  state.email.templatesLoading = true;
  state.email.templatesError = "";
  renderEmailCheck();
  try {
    const response = await fetch(`/api/klaviyo/templates?country=${encodeURIComponent(country)}`, { credentials: "same-origin" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.error || `Klaviyo templates could not be loaded (${response.status}).`);
    state.email.templates[country] = (payload.templates || [])
      .filter((template) => template.id)
      .sort((left, right) => Date.parse(right.updated || 0) - Date.parse(left.updated || 0));
  } catch (error) {
    state.email.templatesError = error.message;
  } finally {
    state.email.templatesLoading = false;
    renderEmailCheck();
  }
}

function renderSourceForm() {
  const email = state.email;
  const templates = templatesFor(email.country) || [];
  const filter = email.filter.trim().toLowerCase();
  const shown = (filter ? templates.filter((template) => template.name.toLowerCase().includes(filter)) : templates).slice(0, 200);
  const languages = state.languages || {};
  const countries = email.mode === "klaviyo" ? state.markets : Object.keys(languages).length ? Object.keys(languages) : state.markets;
  const canRun = !email.busy && (email.mode === "klaviyo" ? Boolean(email.templateId) : Boolean(email.pastedHtml.trim()));
  return `
    <section class="wp-section agents-form">
      <div class="wp-segment" role="group" aria-label="Source">
        <button class="wp-segment-item${email.mode === "klaviyo" ? " active" : ""}" type="button" data-agents-mode="klaviyo" aria-pressed="${email.mode === "klaviyo"}">Klaviyo template</button>
        <button class="wp-segment-item${email.mode === "pasted" ? " active" : ""}" type="button" data-agents-mode="pasted" aria-pressed="${email.mode === "pasted"}">Paste HTML</button>
      </div>
      <div class="wp-form-grid agents-form-grid">
        <label class="wp-field">
          <span class="wp-label">Market</span>
          <select class="wp-select" data-agents-field="country">
            ${countries.map((country) => `<option value="${escapeHtml(country)}"${country === email.country ? " selected" : ""}>${escapeHtml(country)}${languages[country] ? ` - ${escapeHtml(languages[country])}` : ""}</option>`).join("")}
          </select>
          <span class="wp-help">${email.country === "DK" ? "The Danish master also gets the checks for what Duplicate & translate cannot reach." : "A translated version is also checked for Danish left behind and its form of address."}</span>
        </label>
        ${email.mode === "klaviyo" ? `
          <label class="wp-field">
            <span class="wp-label">Find a template</span>
            <input class="wp-input" type="search" data-agents-field="filter" value="${escapeHtml(email.filter)}" placeholder="Name, e.g. W46">
          </label>
          <label class="wp-field agents-span-2">
            <span class="wp-label">Template</span>
            <select class="wp-select" data-agents-field="templateId"${email.templatesLoading ? " disabled" : ""}>
              <option value="">${email.templatesLoading ? "Reading Klaviyo..." : email.templatesError ? "Templates could not be loaded" : shown.length ? "Choose a template" : "No template matches"}</option>
              ${shown.map((template) => `<option value="${escapeHtml(template.id)}"${template.id === email.templateId ? " selected" : ""}>${escapeHtml(template.name)}${template.updated ? ` - ${escapeHtml(formatTime(template.updated))}` : ""}</option>`).join("")}
            </select>
            ${email.templatesError ? `<span class="wp-error">${escapeHtml(email.templatesError)}</span>` : `<span class="wp-help">Newest first. ${templates.length ? plural(templates.length, "template", "templates") : ""} in ${escapeHtml(email.country)}.</span>`}
          </label>` : `
          <label class="wp-field">
            <span class="wp-label">Name</span>
            <input class="wp-input" type="text" data-agents-field="pastedName" value="${escapeHtml(email.pastedName)}" placeholder="W47 Kevin">
          </label>
          <label class="wp-field agents-span-2">
            <span class="wp-label">HTML</span>
            <textarea class="wp-textarea agents-html" data-agents-field="pastedHtml" rows="8" spellcheck="false" placeholder="Paste the whole email, from &lt;!DOCTYPE html&gt; to &lt;/html&gt;">${escapeHtml(email.pastedHtml)}</textarea>
          </label>`}
      </div>
      <div class="wp-form-actions">
        <button class="wp-button is-primary${email.busy ? " is-loading" : ""}" type="button" data-agents-action="check-email"${canRun ? "" : " disabled"}>${email.busy ? "Checking" : "Check email"}</button>
        ${email.error ? `<span class="wp-error">${escapeHtml(email.error)}</span>` : '<span class="wp-help">The instant checks answer at once. The careful read takes two to four minutes; you can leave the page and come back.</span>'}
      </div>
    </section>`;
}

// The careful read gives a problem in a sentence or two, not a title; its area names the row,
// so the sentence is not printed twice.
const REVIEW_AREA = {
  claims: "Claim",
  rules: "House rule",
  tone: "Tone",
  clarity: "Clarity",
  cta: "Call to action",
  language: "Language",
  consistency: "Consistency"
};

function renderFinding(finding) {
  const fromReview = finding.source === "review";
  const title = fromReview ? REVIEW_AREA[finding.area] || "Careful read" : finding.title;
  return `
    <li class="agents-item">
      <div class="agents-item-head">${badge(SEVERITY, finding.severity)}<strong>${escapeHtml(title)}</strong><span class="agents-item-source">${fromReview ? "Careful read" : "Instant check"}</span></div>
      ${finding.excerpt ? `<blockquote class="agents-excerpt">${escapeHtml(finding.excerpt)}</blockquote>` : ""}
      ${finding.detail && (fromReview || finding.detail !== finding.title) ? `<p class="agents-item-detail">${escapeHtml(finding.detail)}</p>` : ""}
      ${finding.fix ? `<p class="agents-item-fix"><span>Fix</span>${escapeHtml(finding.fix)}</p>` : ""}
    </li>`;
}

function renderReviewStatus(check) {
  const review = check.review || {};
  if (review.status === "running") {
    const elapsed = Date.now() - (Date.parse(review.startedAt || check.createdAt) || Date.now());
    return `<div class="wp-alert is-info agents-review-running"><div><strong><span class="wp-spinner"></span> Reading the email against Westpack's site and the house rules</strong><span id="agents-review-clock">${formatClock(elapsed)}</span> - usually two to four minutes. The instant checks are below already.</div></div>`;
  }
  if (review.status === "failed") return `<div class="wp-alert is-danger"><div><strong>The careful read did not finish</strong>${escapeHtml(review.error || "")} The instant checks below still stand.</div></div>`;
  if (review.status === "unavailable") return `<div class="wp-alert is-warning"><div><strong>Instant checks only</strong>${escapeHtml(review.error || "")}</div></div>`;
  if (review.status === "done") {
    return `<div class="wp-alert ${review.verdict === "ready" ? "is-success" : "is-warning"}"><div><strong>${review.verdict === "ready" ? "Ready to send" : "Fix first"}</strong>${escapeHtml(review.summary || "")}${review.droppedUnverified ? ` ${plural(review.droppedUnverified, "finding was", "findings were")} left out because the quoted words are not in the email.` : ""}</div></div>`;
  }
  return "";
}

function renderResult() {
  const check = state.email.current;
  if (!check) return "";
  const all = [...(check.findings || []), ...(check.review?.findings || [])];
  const order = ["must_fix", "should_fix", "consider"];
  const groups = order.map((severity) => ({ severity, items: all.filter((item) => item.severity === severity) })).filter((group) => group.items.length);
  const claims = check.review?.claims || [];
  const counts = check.counts || {};
  return `
    <section class="wp-section agents-result" id="agents-email-result">
      <div class="wp-section-header">
        <div>
          <p class="wp-eyebrow">${escapeHtml(check.source?.country || "")} · ${check.source?.kind === "klaviyo" ? "Klaviyo template" : "Pasted HTML"} · ${escapeHtml(formatTime(check.createdAt))}</p>
          <h3 class="wp-section-title">${escapeHtml(check.source?.name || "Untitled email")}</h3>
        </div>
      </div>
      <div class="wp-metrics agents-metrics">
        <div class="wp-metric"><span class="wp-metric-label">Must fix</span><span class="wp-metric-value">${counts.must_fix || 0}</span></div>
        <div class="wp-metric"><span class="wp-metric-label">Should fix</span><span class="wp-metric-value">${counts.should_fix || 0}</span></div>
        <div class="wp-metric"><span class="wp-metric-label">Consider</span><span class="wp-metric-value">${counts.consider || 0}</span></div>
        <div class="wp-metric"><span class="wp-metric-label">Size</span><span class="wp-metric-value">${Math.round((check.stats?.bytes || 0) / 1024)} KB</span><span class="wp-metric-caption">${plural(check.stats?.links || 0, "link", "links")} · ${plural(check.stats?.images || 0, "image", "images")}</span></div>
      </div>
      ${renderReviewStatus(check)}
      ${groups.length ? groups.map((group) => `
        <h4 class="agents-group-title">${escapeHtml(SEVERITY[group.severity].label)} <span>${group.items.length}</span></h4>
        <ul class="agents-items">${group.items.map(renderFinding).join("")}</ul>`).join("") : check.review?.status === "running" ? "" : '<div class="wp-state"><p class="wp-state-title">Nothing to fix</p><p class="wp-state-body">No check and no part of the careful read found a problem.</p></div>'}
      ${claims.length ? `
        <h4 class="agents-group-title">Claims checked against the site <span>${claims.length}</span></h4>
        <div class="wp-table-wrap"><table class="wp-table agents-table">
          <thead><tr><th>Claim</th><th>Verdict</th><th>Where the site says so</th></tr></thead>
          <tbody>${claims.map((claim) => `<tr><td>${escapeHtml(claim.claim)}</td><td>${badge(CLAIM, claim.verdict)}</td><td>${escapeHtml(claim.evidence)}</td></tr>`).join("")}</tbody>
        </table></div>` : ""}
    </section>`;
}

function renderEmailCheck() {
  const node = byId("agents-email-check");
  if (!node) return;
  const focused = document.activeElement?.dataset?.agentsField || "";
  const caret = focused && "selectionStart" in document.activeElement ? document.activeElement.selectionStart : null;
  node.innerHTML = `
    ${renderSourceForm()}
    ${renderResult()}
    <section class="wp-section">
      <div class="wp-section-header"><div><h3 class="wp-section-title">Recent checks</h3><p class="wp-section-description">The last thirty, for the whole team. Open one to see it in full.</p></div></div>
      ${renderRecentChecks(state.email.recent)}
    </section>`;
  // Re-rendering on every keystroke must not take the cursor away from the field being typed in.
  if (focused) {
    const field = node.querySelector(`[data-agents-field="${focused}"]`);
    if (field) {
      field.focus();
      if (caret !== null && "setSelectionRange" in field) field.setSelectionRange(caret, caret);
    }
  }
}

function stopPolling() {
  clearTimeout(state.email.pollTimer);
  clearInterval(state.email.clockTimer);
  state.email.pollTimer = null;
  state.email.clockTimer = null;
}

function followReview() {
  stopPolling();
  const check = state.email.current;
  if (check?.review?.status !== "running") return;
  state.email.clockTimer = setInterval(() => {
    const clock = byId("agents-review-clock");
    const current = state.email.current;
    if (!clock || current?.review?.status !== "running") return;
    clock.textContent = formatClock(Date.now() - (Date.parse(current.review.startedAt || current.createdAt) || Date.now()));
  }, 1000);
  const poll = async () => {
    try {
      const payload = await callAgents("email_check_poll", { method: "POST", body: { id: check.id } });
      if (state.email.current?.id !== check.id) return;
      state.email.current = payload.check;
      if (payload.check.review?.status !== "running") {
        stopPolling();
        refreshRecent();
        if (state.view === "email_check") renderEmailCheck();
        return;
      }
    } catch (error) {
      state.email.error = error.message;
    }
    state.email.pollTimer = setTimeout(poll, POLL_MS);
  };
  state.email.pollTimer = setTimeout(poll, POLL_MS);
}

async function refreshRecent() {
  try {
    const payload = await callAgents("email_checks");
    state.email.recent = payload.checks || [];
  } catch {
    // The list is a convenience; the check itself is already on screen.
  }
  if (state.view === "email_check") renderEmailCheck();
  loadOverview();
}

async function runEmailCheck() {
  const email = state.email;
  if (email.busy) return;
  email.busy = true;
  email.error = "";
  renderEmailCheck();
  try {
    const body = email.mode === "klaviyo"
      ? { country: email.country, templateId: email.templateId }
      : { country: email.country, html: email.pastedHtml, name: email.pastedName || "Pasted email" };
    const payload = await callAgents("email_check", { method: "POST", body });
    email.current = payload.check;
    followReview();
    refreshRecent();
  } catch (error) {
    email.error = error.message;
  } finally {
    email.busy = false;
    renderEmailCheck();
    byId("agents-email-result")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

async function openCheck(id) {
  try {
    const payload = await callAgents("email_check", { query: { id } });
    state.email.current = payload.check;
    state.view = "email_check";
    showPanels();
    renderEmailCheck();
    followReview();
    byId("agents-email-result")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    state.email.error = error.message;
    renderEmailCheck();
  }
}

// ---------------------------------------------------------------------------------------------
// Wiring

function showPanels() {
  document.querySelectorAll("[data-agents-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.agentsPanel !== state.view;
  });
  setActiveNav();
}

function handleClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const go = target.closest("[data-agents-go]");
  if (go) {
    showAgentsView(go.dataset.agentsGo);
    return;
  }
  const openRow = target.closest("[data-agents-open-check]");
  if (openRow) {
    openCheck(openRow.dataset.agentsOpenCheck);
    return;
  }
  if (handleControlClick(target)) return;
  if (target.closest("#agents-watchdog-run")) {
    runWatchdogNow();
    return;
  }
  if (target.closest("#agents-brief-run")) {
    runBriefNow();
    return;
  }
  if (target.closest('[data-agents-action="plan-run"]')) {
    runPlanNow();
    return;
  }
  const draft = target.closest("[data-agents-mute-draft]");
  if (draft) {
    state.muteDraft = draft.dataset.agentsMuteDraft;
    renderWatchdog();
    byId("agents-watchdog")?.querySelector("[data-agents-mute-note]")?.focus();
    return;
  }
  if (target.closest("[data-agents-mute-cancel]")) {
    state.muteDraft = "";
    renderWatchdog();
    return;
  }
  const mute = target.closest("[data-agents-mute]");
  if (mute) {
    const note = mute.parentElement?.querySelector("[data-agents-mute-note]")?.value || "";
    setMute(mute.dataset.agentsMute, true, note);
    return;
  }
  const unmute = target.closest("[data-agents-unmute]");
  if (unmute) {
    setMute(unmute.dataset.agentsUnmute, false);
    return;
  }
  const mode = target.closest("[data-agents-mode]");
  if (mode) {
    state.email.mode = mode.dataset.agentsMode;
    state.email.error = "";
    renderEmailCheck();
    if (state.email.mode === "klaviyo") loadTemplates(state.email.country);
    return;
  }
  if (target.closest('[data-agents-action="check-email"]')) runEmailCheck();
}

function handleKeydown(event) {
  if (event.key !== "Enter") return;
  const row = event.target instanceof Element ? event.target.closest("[data-agents-open-check], tr[data-agents-go]") : null;
  if (!row) return;
  event.preventDefault();
  if (row.dataset.agentsOpenCheck) openCheck(row.dataset.agentsOpenCheck);
  else showAgentsView(row.dataset.agentsGo);
}

function handleInput(event) {
  // A checkbox fires both input and change; the setting is sent once, on change.
  const setting = event.target instanceof Element ? event.target.closest("[data-agents-brief-setting]") : null;
  if (setting) {
    if (event.type === "change") setBriefSetting(Boolean(setting.checked));
    return;
  }
  if (event.target instanceof Element && handleControlInput(event.target)) return;
  const planSetting = event.target instanceof Element ? event.target.closest("[data-agents-plan-setting]") : null;
  if (planSetting) {
    if (event.type === "change") setPlanSetting(Boolean(planSetting.checked));
    return;
  }
  const field = event.target instanceof Element ? event.target.closest("[data-agents-field]") : null;
  if (!field) return;
  const name = field.dataset.agentsField;
  const value = "value" in field ? field.value : "";
  if (name === "country") {
    state.email.country = value;
    state.email.templateId = "";
    renderEmailCheck();
    if (state.email.mode === "klaviyo") loadTemplates(value);
    return;
  }
  if (name === "templateId") {
    state.email.templateId = value;
    renderEmailCheck();
    return;
  }
  state.email[name] = value;
  // Typing only changes whether the button can be pressed; the form is re-drawn for the filter,
  // which changes the list underneath it.
  if (name === "filter") renderEmailCheck();
  else {
    const button = document.querySelector('[data-agents-action="check-email"]');
    if (button) button.disabled = state.email.busy || !(state.email.mode === "klaviyo" ? state.email.templateId : state.email.pastedHtml.trim());
  }
}

export function initAgents() {
  const panel = byId("agents-product-panel");
  if (!panel || panel.dataset.agentsWired === "true") return;
  panel.dataset.agentsWired = "true";
  panel.addEventListener("click", handleClick);
  panel.addEventListener("keydown", handleKeydown);
  panel.addEventListener("input", handleInput);
  panel.addEventListener("change", handleInput);
}

export function showAgentsView(view = "overview") {
  initAgents();
  state.view = ["overview", "control", "brief", "watchdog", "email_check"].includes(view) ? view : "overview";
  if (state.view !== "control") clearTimeout(state.controlTimer);
  showPanels();
  if (state.view === "overview") {
    renderOverview();
    loadOverview();
  } else if (state.view === "control") {
    state.agentKey = readAgentKey();
    renderControl();
    loadControl();
    if (state.focusRunId && !state.focusRun) loadFocusRun();
  } else if (state.view === "brief") {
    renderBrief();
    loadBrief();
    loadPlan();
  } else if (state.view === "watchdog") {
    renderWatchdog();
    loadWatchdog();
  } else {
    renderEmailCheck();
    if (state.email.mode === "klaviyo") loadTemplates(state.email.country);
    if (!state.overview) loadOverview().then(() => renderEmailCheck());
    followReview();
  }
}

// Called once after login, so the rail shows open findings before anyone opens the page.
export function refreshAgentsBadge() {
  return loadOverview();
}

export const __agentsInternals = { state, renderOverview, renderBrief, renderControl, renderWatchdog, renderEmailCheck };
