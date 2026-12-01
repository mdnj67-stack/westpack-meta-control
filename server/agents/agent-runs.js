// The control room's agent runs (2026-12-01, the user: "kan vi lave en knap i biblen som starter agenter ... en generel
// fane ... som er den her asana overlord som styrer min asana, hvor jeg kan kontrollere og starte agenter", and on the
// engine: "jeg syntes bare at claude motoren er bedre fordi den har alt kontekst ... openai kender ikke alt som du gør og
// har ikke samme adgang").
//
// Biblen does not do the work. It is the queue and the screen: Start puts a run in the queue, and a runner on the user's
// own PC (scripts/agent-runner.js) picks it up and runs Claude Code in this repository - with CLAUDE.md, the memory, the
// skills, Navision, Outlook and the local kits, exactly as an interactive session has them. The runner reports progress,
// a question for the user ("Venter på dig") or the result back here, and a task run is handed back in Asana with
// "🤖 Agent: tjek" by the agent-opgaver skill.
//
// Biblen sits behind one shared password, so a run must be started from a browser the user has connected: the browser
// signs the run with a key only it and the PC runner hold (HMAC-SHA256 over signingText), and the runner refuses a run
// whose signature does not match. The server never sees the key.
//
// This module is pure (no I/O), and the runner requires it too, so the queue's rules and the signing text are one copy.

const crypto = require("crypto");

const RUN_STATUSES = ["queued", "running", "waiting", "review", "done", "failed", "cancelled"];
const ACTIVE = new Set(["queued", "running", "waiting"]);
const MAX_PROGRESS = 80;
const MAX_TEXT = 20000;
const MAX_INDEX = 60;
const RUNNER_ONLINE_MS = 90 * 1000;
const STALE_RUNNING_MS = 75 * 60 * 1000;
const QUESTION_OPEN = "[[spørgsmål]]";
const QUESTION_CLOSE = "[[/spørgsmål]]";

// What an agent is doing with a task, shown on the task itself in Asana as one tag at a time (the user, 1/12: "en forskel
// på om agenten lige er på den, men ikke arbejder på den kontra agenten arbejder specifikt på opgaven lige nu og agenten
// er færdig med den specifikke opgave"). `was` is the name the tag had before, so existing tags are renamed, not doubled.
const AGENT_TAGS = {
  can: { name: "🤖 Agent kan", color: "light-purple", was: "🤖 Agent" },
  queued: { name: "🤖 Agent i kø", color: "light-warm-gray" },
  working: { name: "🤖 Agent arbejder", color: "light-blue" },
  waiting: { name: "🤖 Agent venter på dig", color: "light-orange" },
  done: { name: "🤖 Agent færdig – tjek", color: "light-green", was: "🤖 Agent: tjek" }
};

function tagStateFor(status) {
  if (status === "queued") return "queued";
  if (status === "running") return "working";
  if (status === "waiting") return "waiting";
  if (status === "review" || status === "done") return "done";
  return "can"; // failed or stopped: back to "an agent can take it"
}

const runPath = (id) => `agents/runs/${id}.json`;
const INDEX_PATH = "agents/runs-index.json";
const RUNNER_PATH = "agents/runner.json";

function clip(text, max) {
  const value = String(text ?? "").trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function validId(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ""));
}

// What the browser signs and the runner checks. Kind "task" and "prompt" start a run; "answer" resumes one.
function signingText({ id, kind, taskGid = "", text = "" }) {
  return ["v1", String(id || ""), String(kind || ""), String(taskGid || ""), String(text || "")].join("\n");
}

function sign(key, fields) {
  return crypto.createHmac("sha256", Buffer.from(String(key || ""), "utf8")).update(signingText(fields), "utf8").digest("hex");
}

function verify(key, fields, signature) {
  if (!key || !/^[0-9a-f]{64}$/i.test(String(signature || ""))) return false;
  const expected = Buffer.from(sign(key, fields), "hex");
  const given = Buffer.from(String(signature), "hex");
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

function startText(run) {
  return run.kind === "task" || run.kind === "asana" ? String(run.note || "") : String(run.prompt || "");
}

// Whether the runner may run this turn without a browser signature: only a run the server made from Asana, resumed (if
// at all) with an answer the server read from Asana.
function serverMade(run) {
  if (run?.kind !== "asana") return false;
  return !run.resume || run.resume.source === "asana";
}

// A new run, from the page. input: { id, kind: "task" | "prompt", taskGid, taskName, taskUrl, what, note, prompt, sig }
function createRun(input = {}, { now = new Date() } = {}) {
  const kind = input.kind === "task" ? "task" : input.kind === "prompt" ? "prompt" : "";
  if (!validId(input.id)) return { error: "A run needs an id (a UUID made by the browser)." };
  if (!kind) return { error: "kind must be task or prompt." };
  if (kind === "task" && !/^\d+$/.test(String(input.taskGid || ""))) return { error: "A task run needs the Asana task's gid." };
  const prompt = clip(input.prompt, 4000);
  if (kind === "prompt" && prompt.length < 4) return { error: "Write what the agent should do." };
  if (!/^[0-9a-f]{64}$/i.test(String(input.sig || ""))) return { error: "This browser is not connected to the PC agent yet." };
  const at = now.toISOString();
  return {
    run: {
      id: String(input.id).toLowerCase(),
      kind,
      taskGid: kind === "task" ? String(input.taskGid) : "",
      taskName: clip(input.taskName, 200),
      taskUrl: /^https:\/\/app\.asana\.com\//.test(String(input.taskUrl || "")) ? String(input.taskUrl) : "",
      what: clip(input.what, 600),
      note: kind === "task" ? clip(input.note, 2000) : "",
      prompt: kind === "prompt" ? prompt : "",
      sig: String(input.sig).toLowerCase(),
      title: clip(kind === "task" ? input.taskName || `Asana-opgave ${input.taskGid}` : prompt.split("\n")[0], 120),
      status: "queued",
      resume: null,
      createdAt: at,
      updatedAt: at,
      claimedAt: "",
      progress: [],
      question: null,
      answers: [],
      result: null,
      error: "",
      costUsd: 0,
      turns: 0,
      cancelRequested: false
    }
  };
}

// A run started from Asana (server/agents/agent-inbox.js): a comment, a task name or a description line that starts with
// "Agent:", written by the token owner - which Asana itself vouches for. Made only by the server's scan, never by a
// client (createRun refuses this kind), so it carries no browser signature and the runner accepts it without one.
function createAsanaRun({ id, task = {}, instruction = "", source = "comment" } = {}, { now = new Date() } = {}) {
  const at = now.toISOString();
  const text = clip(instruction, 4000);
  return {
    id: String(id || crypto.randomUUID()).toLowerCase(),
    kind: "asana",
    source,
    taskGid: String(task.gid || ""),
    taskName: clip(task.name, 200),
    taskUrl: /^https:\/\/app\.asana\.com\//.test(String(task.url || "")) ? String(task.url) : "",
    what: "",
    note: text,
    prompt: "",
    sig: "",
    title: clip(task.name || text.split("\n")[0], 120),
    status: "queued",
    resume: null,
    createdAt: at,
    updatedAt: at,
    claimedAt: "",
    progress: [],
    question: null,
    answers: [],
    result: null,
    error: "",
    costUsd: 0,
    turns: 0,
    cancelRequested: false
  };
}

// The user's answer, written as a comment on the task. "2" means the second option.
function answerFromAsana(run, { text = "" } = {}, { now = new Date() } = {}) {
  if (!run || run.status !== "waiting") return { error: "This run is not waiting for an answer." };
  let answer = clip(text, 4000);
  const options = run.question?.options || [];
  const picked = /^\s*(\d{1,2})\s*[.)]?\s*$/.exec(answer);
  if (picked && options[Number(picked[1]) - 1]) answer = options[Number(picked[1]) - 1];
  if (!answer) return { error: "Empty answer." };
  const entry = { question: run.question?.text || "", answer, at: now.toISOString(), via: "asana" };
  return { run: touch({ ...run, status: "queued", resume: { answer, source: "asana" }, answers: [...(run.answers || []), entry], question: null }, now) };
}

function touch(run, now) {
  run.updatedAt = now.toISOString();
  return run;
}

// The runner takes a queued run. Returns null when it is not queued any more (another runner, a cancel).
function claimRun(run, { now = new Date(), host = "" } = {}) {
  if (!run || run.status !== "queued") return null;
  const next = touch({ ...run, status: "running", claimedAt: now.toISOString(), startedAt: run.startedAt || now.toISOString(), host: clip(host, 80), turns: (run.turns || 0) + 1 }, now);
  return next;
}

function addProgress(run, lines = [], { now = new Date(), costUsd, sessionId = "" } = {}) {
  if (!run || run.status !== "running") return run;
  const stamped = (Array.isArray(lines) ? lines : []).map((line) => clip(line, 400)).filter(Boolean).map((text) => ({ at: now.toISOString(), text }));
  const next = { ...run, progress: [...(run.progress || []), ...stamped].slice(-MAX_PROGRESS) };
  // The conversation the turn is writing to, known from Claude's first event: taking over mid-turn opens that one.
  if (validId(sessionId)) next.sessionId = String(sessionId).toLowerCase();
  // The turn's cost so far; costUsd holds the finished turns.
  if (Number.isFinite(Number(costUsd))) next.turnCostUsd = Number(costUsd);
  return touch(next, now);
}

// The end of one turn of Claude: a result to check, a question for the user, or a failure.
function finishTurn(run, { status, text = "", question = null, error = "", costUsd, sessionId = "" } = {}, { now = new Date() } = {}) {
  if (!run || run.status !== "running") return run;
  const next = { ...run, cancelRequested: false, resume: null, turnCostUsd: 0 };
  // Claude may give a resumed conversation a new session id; the next resume must use the latest one.
  if (validId(sessionId)) next.sessionId = String(sessionId).toLowerCase();
  if (Number.isFinite(Number(costUsd))) next.costUsd = (Number(run.costUsd) || 0) + Number(costUsd);
  if (status === "waiting" && question?.text) {
    next.status = "waiting";
    next.question = { text: clip(question.text, 2000), options: (question.options || []).map((option) => clip(option, 300)).filter(Boolean).slice(0, 8), before: clip(text, 4000), at: now.toISOString() };
  } else if (status === "review") {
    next.status = "review";
    next.result = { text: clip(text, MAX_TEXT), at: now.toISOString() };
    next.question = null;
  } else if (status === "cancelled") {
    next.status = "cancelled";
  } else {
    next.status = "failed";
    next.error = clip(error || text || "The agent stopped without a result.", 2000);
  }
  if (next.status !== "waiting") next.endedAt = now.toISOString();
  return touch(next, now);
}

// The user's answer to a question: the run goes back in the queue, to be resumed with it.
function answerRun(run, { answer = "", sig = "" } = {}, { now = new Date() } = {}) {
  if (!run || run.status !== "waiting") return { error: "This run is not waiting for an answer." };
  const text = clip(answer, 4000);
  if (!text) return { error: "Write an answer." };
  if (!/^[0-9a-f]{64}$/i.test(String(sig || ""))) return { error: "This browser is not connected to the PC agent yet." };
  const entry = { question: run.question?.text || "", answer: text, at: now.toISOString() };
  return { run: touch({ ...run, status: "queued", resume: { answer: text, sig: String(sig).toLowerCase() }, answers: [...(run.answers || []), entry], question: null }, now) };
}

// Cancel: a queued or waiting run stops at once; a running one is stopped by the runner on its next poll.
function cancelRun(run, { now = new Date() } = {}) {
  if (!run || !ACTIVE.has(run.status)) return run;
  if (run.status === "running") return touch({ ...run, cancelRequested: true }, now);
  return touch({ ...run, status: "cancelled", resume: null, question: null }, now);
}

// The user has looked at the result.
function closeRun(run, { now = new Date() } = {}) {
  if (!run || !["review", "failed", "cancelled"].includes(run.status)) return run;
  return touch({ ...run, status: run.status === "review" ? "done" : run.status, seenAt: now.toISOString() }, now);
}

// A run the runner claimed and never reported back on (the PC slept, the process died) is marked failed, so it does
// not hold the queue forever.
function expireStale(run, { now = new Date() } = {}) {
  if (!run || run.status !== "running") return run;
  if (now.getTime() - (Date.parse(run.updatedAt) || 0) < STALE_RUNNING_MS) return run;
  return touch({ ...run, status: "failed", error: "The PC agent stopped reporting (the PC may have slept or restarted). Start it again." }, now);
}

// Taking over (the user, 1/12: "hvis noget lige pludselig udvikler sig, kan man så tage den over i en chat ligesom vi har
// nu fra Asana opgaven?"). Every run is a Claude Code conversation on the PC, and the Claude Code extension in VS Code
// opens a conversation by its id (`vscode://anthropic.claude-code/open?session=<id>`, the extension's own URI handler).
// The agent's comments in Asana carry a link to biblen (#tag-over/<run id>); there one click stops the agent if it is
// still working and opens the conversation with everything it has done. The agent then lets go of the task: its state
// tag comes off, so a later comment on the task does not start it again behind the user's back.
const BIBLEN_URL = "https://project-4fcxa.vercel.app";

function conversationId(run) {
  return validId(run?.sessionId) ? String(run.sessionId).toLowerCase() : String(run?.id || "");
}

const chatLink = (run) => `vscode://anthropic.claude-code/open?session=${conversationId(run)}`;
const takeOverUrl = (id) => `${BIBLEN_URL}/#tag-over/${id}`;
// The line the agent's comments end with. Since 1/12 ("jeg gider ikke derind hver gang") it is answered in Asana: "tag
// over" makes the runner open the conversation in VS Code on the PC (requestOpenChat), no biblen needed. The id is kept
// as a parameter for the Kontrolrum, which still links #tag-over/<id>.
const takeOverLine = () => `Vil du selv tage over? Svar "tag over" her, så åbner samtalen i Claude Code i VS Code på din PC.`;

function takeOverRun(run, { now = new Date() } = {}) {
  if (!run) return run;
  const at = now.toISOString();
  const taken = { ...run, takenOverAt: run.takenOverAt || at };
  if (run.status === "running") return touch({ ...taken, cancelRequested: true }, now); // the runner stops Claude first
  if (run.status === "queued" || run.status === "waiting") return touch({ ...taken, status: "cancelled", resume: null, question: null, endedAt: at }, now);
  if (run.status === "review") return touch({ ...taken, status: "done", seenAt: at }, now);
  return touch(taken, now);
}

// "tag over" in Asana: the same take-over, and the runner on the PC that ran it opens the conversation in VS Code once
// the run is no longer running (runner_poll -> open, runner_opened).
function requestOpenChat(run, { now = new Date() } = {}) {
  if (!run) return run;
  const taken = takeOverRun(run, { now });
  return touch({ ...taken, openChat: { requestedAt: now.toISOString(), openedAt: "" } }, now);
}

function chatOpened(run, { now = new Date(), missing = false } = {}) {
  if (!run?.openChat?.requestedAt) return run;
  return touch({ ...run, openChat: { ...run.openChat, openedAt: now.toISOString(), missing: Boolean(missing) } }, now);
}

const wantsChatOpened = (run) => Boolean(run?.openChat?.requestedAt && !run.openChat.openedAt);

// The runner was stopped while Claude worked on a run (a restart, a log-off, a crash), so the run still reads "running"
// with nobody on it. On its next start the runner puts its own such runs back in the queue - resumed in the same
// conversation when Claude had saved one (`resumable`), else started again - rather than leaving them for expireStale.
// The resume text is fixed and signed by the runner with the PC's key like any answer. A run recovered twice already
// fails instead: something in it stops the runner, and a third try would only stop it again.
const RESTART_TEXT = "Agent-runneren blev genstartet, mens du arbejdede, så din sidste handling er måske ikke blevet færdig. Tjek hvad der allerede er gjort (fx kommentarer på opgaven), og fortsæt hvor du slap. Gentag ikke noget, der allerede er sket.";
const MAX_RECOVERIES = 2;

function recoverRun(run, { host = "", resumable = false, sig = "" } = {}, { now = new Date() } = {}) {
  if (!run || run.status !== "running" || !host || run.host !== clip(host, 80)) return null;
  if (run.cancelRequested) return touch({ ...run, status: "cancelled", cancelRequested: false, resume: null, endedAt: now.toISOString() }, now);
  if ((run.recovered || 0) >= MAX_RECOVERIES) {
    return touch({ ...run, status: "failed", error: "The PC agent was restarted in the middle of this run three times. Start it again when the PC is steady.", endedAt: now.toISOString() }, now);
  }
  const resume = resumable && /^[0-9a-f]{64}$/i.test(String(sig || "")) ? { answer: RESTART_TEXT, sig: String(sig).toLowerCase(), source: "restart" } : null;
  return touch({ ...run, status: "queued", resume, turnCostUsd: 0, recovered: (run.recovered || 0) + 1 }, now);
}

// The index is also the history the Kontrolrum shows per task (the user, 1/12: "se/overskue hvornår en agent har kørt
// på en specifik opgave"), so it carries when the run started and ended, not only its status.
function indexEntry(run) {
  const ended = ["review", "done", "failed", "cancelled"].includes(run.status) ? run.endedAt || run.updatedAt : "";
  return { id: run.id, kind: run.kind, title: run.title, taskGid: run.taskGid, taskUrl: run.taskUrl || "", status: run.status, createdAt: run.createdAt, startedAt: run.startedAt || "", endedAt: ended, updatedAt: run.updatedAt, turns: run.turns || 0, conversation: conversationId(run), takenOverAt: run.takenOverAt || "", openChat: wantsChatOpened(run) ? "requested" : "" };
}

function upsertIndex(index, run) {
  const runs = (index?.runs || []).filter((entry) => entry.id !== run.id);
  runs.unshift(indexEntry(run));
  // Active runs are never dropped from the index; the oldest finished ones go first.
  const active = runs.filter((entry) => ACTIVE.has(entry.status));
  const rest = runs.filter((entry) => !ACTIVE.has(entry.status)).slice(0, Math.max(0, MAX_INDEX - active.length));
  const ordered = [...active, ...rest].sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)));
  return { ...(index || {}), runs: ordered, updatedAt: run.updatedAt };
}

// The next run for the runner: the oldest queued one.
function nextQueued(index) {
  return (index?.runs || []).filter((entry) => entry.status === "queued").sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)))[0] || null;
}

function runnerState(heartbeat, { now = new Date() } = {}) {
  const seenAt = heartbeat?.seenAt || "";
  const online = Boolean(seenAt) && now.getTime() - (Date.parse(seenAt) || 0) < RUNNER_ONLINE_MS;
  return { online, seenAt, host: heartbeat?.host || "", busy: Boolean(heartbeat?.busy) && online, currentId: online ? heartbeat?.currentId || "" : "", version: heartbeat?.version || "" };
}

// What the page shows of a run. The signatures stay on the server.
function describeRun(run) {
  if (!run) return null;
  const { sig, resume, ...rest } = run;
  return { ...rest, resuming: Boolean(resume), conversation: conversationId(run), progress: (run.progress || []).slice(-30) };
}

// ---------------------------------------------------------------------------------------------
// The runner's side: the prompt, and reading what Claude printed

const RUNNER_RULES = [
  "You are running unattended as a background agent, started from the Kontrolrum (control room) in biblen. Nobody is watching this chat.",
  "Work exactly as in an interactive session in this repository: follow CLAUDE.md and your memory, read the relevant notes before you act, and use the tools and pipelines that already exist.",
  "To call biblen's API use node scripts/biblen.js GET|POST \"api/...\" [json] - it logs in for you. Never print or look for passwords, tokens or keys.",
  `If you need the user's decision, a choice that is theirs (which subject line, which image, send or not), or information you cannot find: stop and end your reply with ${QUESTION_OPEN}{"text": "the question, in Danish", "options": ["option 1", "option 2"]}${QUESTION_CLOSE}. You will be resumed with their answer. Do not ask in any other way, and do not guess on their behalf.`,
  "Never send or schedule an email or a campaign, never switch an ad on, and never change the webshop. Commit only with explicit paths (other sessions share this working tree); push only when the task is a code change the user has asked for.",
  "Never write on a colleague's Asana task or reach a colleague in any other way (comment, attachment, content request, a card or project for them, an @-mention) - the user approves that first, every time. If a colleague should be told something, call asana_comment as usual: from this run it is not posted but put on the user's own task in full with your hand-back, and the user answers \"send\" or \"send ikke\" there. Do not repeat the proposed text in your hand-back. Address your hand-back to the user, never to the colleague.",
  "Finish with a short Danish summary for the user: what you did, where it is (links, Klaviyo draft names, file paths), and what they must check or decide."
].join("\n");

function buildRunPrompt(run) {
  if (run.kind === "asana") {
    const where = run.source === "name" ? "som navnet på en ny opgave" : run.source === "notes" ? "i beskrivelsen af opgaven" : "som kommentar på opgaven";
    return [
      `Brugeren har skrevet til dig i Asana, ${where}: Asana-opgaven ${run.taskGid} «${run.taskName}»${run.taskUrl ? ` (${run.taskUrl})` : ""}.`,
      `Det, brugeren skrev: «${run.note}»`,
      "Læs opgaven først: beskrivelsen og alle kommentarerne (node scripts/biblen.js GET \"api/campaign/brain?action=asana_task&taskGid=" + run.taskGid + "&comments=true\"). Linjer, der starter med \"Agent:\", er brugerens instrukser til dig. Gør så det, brugeren beder om, efter skillen agent-opgaver.",
      "Dit svar til brugeren er kommentaren, du lægger på opgaven med agent_task_done, når du er færdig: skriv den, så den kan læses alene i Asana. Har du brug for brugerens valg, så spørg som RUNNER_RULES siger - spørgsmålet bliver sat på opgaven i Asana, og brugeren svarer der."
    ].join("\n");
  }
  if (run.kind === "task") {
    return [
      `Kør skillen agent-opgaver for netop én opgave: Asana-opgaven ${run.taskGid} «${run.taskName}»${run.taskUrl ? ` (${run.taskUrl})` : ""}.`,
      run.what ? `Dagsplanens vurdering af, hvad agenten kan gøre: ${run.what}` : "",
      `Brugerens instruks: ${run.note || "ingen ud over opgaven"}.`,
      "Du skal ikke spørge, hvilke opgaver du skal tage - det er kun denne. Når du er færdig, lægger du den tilbage i Asana med agent_task_done, som skillen beskriver."
    ].filter(Boolean).join("\n");
  }
  return run.prompt;
}

// The question block at the end of Claude's reply, if any: { text, options } and the reply before it.
function parseQuestion(resultText = "") {
  const text = String(resultText || "");
  const start = text.lastIndexOf(QUESTION_OPEN);
  if (start < 0) return null;
  const end = text.indexOf(QUESTION_CLOSE, start);
  const body = text.slice(start + QUESTION_OPEN.length, end < 0 ? undefined : end).trim();
  const before = text.slice(0, start).trim();
  try {
    const parsed = JSON.parse(body);
    if (parsed && typeof parsed.text === "string" && parsed.text.trim()) {
      return { text: parsed.text.trim(), options: Array.isArray(parsed.options) ? parsed.options.map(String).filter(Boolean) : [], before };
    }
  } catch {}
  return body ? { text: body, options: [], before } : null;
}

// One line of Claude's stream-json output to zero or more progress lines for the screen.
function progressLines(event) {
  if (!event || typeof event !== "object") return [];
  if (event.type === "assistant" && Array.isArray(event.message?.content)) {
    const lines = [];
    for (const part of event.message.content) {
      if (part.type === "text" && part.text?.trim()) {
        // The question block is shown as the question, not as raw text in the log.
        const question = parseQuestion(part.text);
        const text = question ? question.before : part.text;
        if (text.trim()) lines.push(clip(text.replace(/\s+/g, " "), 300));
        if (question) lines.push(`Spørger dig: ${clip(question.text, 200)}`);
      }
      if (part.type === "tool_use") {
        const input = part.input || {};
        const what = input.command || input.file_path || input.pattern || input.description || input.url || input.query || input.skill || "";
        lines.push(`${part.name}${what ? `: ${clip(String(what).replace(/\s+/g, " "), 220)}` : ""}`);
      }
    }
    return lines;
  }
  return [];
}

module.exports = {
  ACTIVE,
  AGENT_TAGS,
  tagStateFor,
  INDEX_PATH,
  QUESTION_CLOSE,
  QUESTION_OPEN,
  RUNNER_ONLINE_MS,
  RUNNER_PATH,
  RUNNER_RULES,
  RUN_STATUSES,
  addProgress,
  answerFromAsana,
  answerRun,
  createAsanaRun,
  serverMade,
  buildRunPrompt,
  cancelRun,
  claimRun,
  closeRun,
  createRun,
  describeRun,
  expireStale,
  finishTurn,
  nextQueued,
  parseQuestion,
  progressLines,
  recoverRun,
  RESTART_TEXT,
  chatLink,
  conversationId,
  takeOverLine,
  takeOverRun,
  requestOpenChat,
  chatOpened,
  wantsChatOpened,
  takeOverUrl,
  runPath,
  runnerState,
  sign,
  signingText,
  startText,
  upsertIndex,
  validId,
  verify
};
