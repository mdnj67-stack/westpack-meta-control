// A comment on a colleague's Asana task waits for the user (2026-12-01, the user: "Vi må aldrig kommentere på andre
// folks opgaver uden jeg har godkendt"). That morning an agent run reviewing a video posted "Hej Rikke! ..." on the
// designer's own task, although its instructions already said never to write on a colleague's task: a rule in a prompt
// is not enough, so the route enforces it.
//
// - A task assigned to anyone but the Asana token's owner, or to no one (a shared project card), is someone else's.
//   addAsanaTaskComment refuses it unless the call says the user approved this exact text.
// - A request from an agent run carries the x-westpack-agent-run header (scripts/biblen.js adds it when the runner set
//   WESTPACK_AGENT_RUN). Its own word that the user approved does not count: the comment is kept here as a proposal.
// - The proposal goes on the user's own task the run works on (its "home"), in full, with the hand-back or question, or
//   in a comment of its own when the run ends - and the user answers there: "send", "send ikke", "send 2", "send alle",
//   "send: <their own text>" (agent-inbox.js reads it). No need to open biblen (the user, 1/12: "jeg gider ikke derind
//   hver gang"); the Kontrolrum shows the same proposals, for runs without a task too.
// - Approving is refused to a request from an agent run, so an agent cannot approve its own proposal.
//
// Pure functions plus two small store helpers; Blob document agents/comment-proposals.json.

const crypto = require("crypto");

const PROPOSALS_PATH = "agents/comment-proposals.json";
const AGENT_RUN_HEADER = "x-westpack-agent-run";
const MAX_DECIDED = 60;
const MAX_TEXT = 4000;
const BIBLEN_URL = "https://project-4fcxa.vercel.app";
const APPROVAL_URL = `${BIBLEN_URL}/#godkend`;

const clip = (value, max) => String(value ?? "").trim().slice(0, max);

// The run id an agent's request carries, or "" for a person in the browser or a chat. A header that is present but not
// a run id still marks an agent ("agent"), so a malformed value can never pass as the user.
function agentRunOf(req) {
  const raw = req?.headers?.[AGENT_RUN_HEADER];
  const value = String(Array.isArray(raw) ? raw[0] : raw || "").trim();
  if (!value) return "";
  return /^[0-9a-f-]{36}$/i.test(value) ? value.toLowerCase() : "agent";
}

function listOf(doc) {
  return Array.isArray(doc?.proposals) ? doc.proposals.filter((item) => item && item.id) : [];
}

// Every pending proposal is kept; decided ones only up to MAX_DECIDED, newest first.
function trim(list) {
  const pending = list.filter((item) => item.status === "pending");
  const decided = list.filter((item) => item.status !== "pending").slice(0, MAX_DECIDED);
  return [...pending, ...decided].sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

// One pending proposal per run and task: a revised text replaces the one before rather than queueing two.
// The key is the home task and the colleague's task when there is a home (a run started again after "skriv den kortere"
// replaces its predecessor's proposal), else the run and the colleague's task.
function addProposal(doc, { task = {}, text = "", runId = "", runTitle = "", homeTaskGid = "" } = {}, { now = new Date(), id = crypto.randomUUID() } = {}) {
  const body = clip(text, MAX_TEXT);
  const taskGid = clip(task.gid, 30);
  if (!/^\d+$/.test(taskGid) || !body) return { error: "A proposal needs a task and a text." };
  const list = listOf(doc);
  const at = now.toISOString();
  const home = /^\d+$/.test(String(homeTaskGid || "")) ? String(homeTaskGid) : "";
  const existing = list.find((item) => item.status === "pending" && item.taskGid === taskGid && (home ? item.homeTaskGid === home : item.runId === runId));
  const proposal = {
    id: existing?.id || id,
    status: "pending",
    taskGid,
    taskName: clip(task.name, 200),
    taskUrl: clip(task.url, 300),
    assigneeName: clip(task.assigneeName, 120),
    text: body,
    runId: clip(runId, 40),
    runTitle: clip(runTitle, 200),
    homeTaskGid: home,
    createdAt: existing?.createdAt || at,
    updatedAt: at
  };
  return { proposal, doc: { proposals: trim([proposal, ...list.filter((item) => item !== existing)]), updatedAt: at } };
}

function findPending(doc, id) {
  return listOf(doc).find((item) => item.id === String(id || "") && item.status === "pending") || null;
}

// "sent" (with the comment's gid and the text that went out, which the user may have edited) or "dropped".
function decideProposal(doc, id, { status, text = "", commentGid = "" } = {}, { now = new Date() } = {}) {
  if (!["sent", "dropped"].includes(status)) return { error: "Unknown decision." };
  const list = listOf(doc);
  const current = list.find((item) => item.id === String(id || ""));
  if (!current) return { error: "That proposal is no longer kept." };
  if (current.status !== "pending") return { error: current.status === "sent" ? "That comment has been sent already." : "That proposal was dropped." };
  const at = now.toISOString();
  const proposal = { ...current, status, updatedAt: at, decidedAt: at, ...(status === "sent" ? { sentText: clip(text, MAX_TEXT) || current.text, commentGid: clip(commentGid, 30) } : {}) };
  return { proposal, doc: { proposals: trim(list.map((item) => (item === current ? proposal : item))), updatedAt: at } };
}

// What the Kontrolrum shows: everything pending, and the last few decided.
function describeProposals(doc) {
  const list = listOf(doc);
  return {
    pending: list.filter((item) => item.status === "pending"),
    recent: list.filter((item) => item.status !== "pending").slice(0, 5)
  };
}

function pendingForRun(doc, runId) {
  return runId ? listOf(doc).filter((item) => item.status === "pending" && item.runId === runId) : [];
}

// Waiting on one of the user's tasks, oldest first - the order the announcement numbers them, and "send 2" reads.
function pendingForHome(doc, homeTaskGid) {
  if (!homeTaskGid) return [];
  return listOf(doc)
    .filter((item) => item.status === "pending" && item.homeTaskGid === String(homeTaskGid))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

function pendingByHome(doc) {
  const map = {};
  for (const item of listOf(doc).filter((entry) => entry.status === "pending" && entry.homeTaskGid)) (map[item.homeTaskGid] ||= []).push(item);
  for (const key of Object.keys(map)) map[key] = map[key].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((item) => item.id);
  return map;
}

function markAnnounced(doc, ids = [], { now = new Date() } = {}) {
  const wanted = new Set(ids);
  return { ...doc, proposals: listOf(doc).map((item) => (wanted.has(item.id) && !item.announcedAt ? { ...item, announcedAt: now.toISOString() } : item)) };
}

// What goes on the user's own task: every comment waiting there in full, and how to answer in Asana.
function announcement(pending = []) {
  if (!pending.length) return "";
  const where = (item) => `${item.assigneeName || "en kollega"} på «${item.taskName || "opgaven"}»${item.taskUrl ? ` (${item.taskUrl})` : ""}`;
  if (pending.length === 1) {
    return [
      `💬 Agenten vil gerne skrive til ${where(pending[0])}:`,
      `«${pending[0].text}»`,
      `Intet er sendt. Svar "send" her, så sendes den, som den står - eller "send ikke". Vil du rette den, så svar "send: " med din egen tekst.`
    ].join("\n\n");
  }
  return [
    `💬 Agenten vil gerne skrive ${pending.length} kommentarer. Intet er sendt:`,
    ...pending.map((item, index) => `${index + 1}. Til ${where(item)}:\n«${item.text}»`),
    `Svar "send alle", "send 1" (eller fx "send 1 og 2") - eller "send ikke".`
  ].join("\n\n");
}

// What the agent is told instead of a posted comment.
function proposedMessage(proposal) {
  return `Not posted: «${proposal.taskName}» is ${proposal.assigneeName ? `${proposal.assigneeName}'s` : "not the user's"} task, and the user approves every comment on someone else's task first. ${proposal.homeTaskGid ? "It goes on the user's own task with your hand-back, in full, and they answer \"send\" or \"send ikke\" there." : `It waits for their approval in biblen's Kontrolrum (${APPROVAL_URL}).`} Do not repeat it in your hand-back, do not post it any other way, and do not contact the colleague in any other channel.`;
}

async function readProposals(store) {
  return (await store.readAgentDoc(PROPOSALS_PATH).catch(() => null)) || { proposals: [] };
}

async function writeProposals(store, doc) {
  await store.writeAgentDoc(PROPOSALS_PATH, doc);
}

module.exports = {
  AGENT_RUN_HEADER,
  APPROVAL_URL,
  PROPOSALS_PATH,
  addProposal,
  agentRunOf,
  decideProposal,
  describeProposals,
  announcement,
  findPending,
  markAnnounced,
  pendingByHome,
  pendingForHome,
  pendingForRun,
  proposedMessage,
  readProposals,
  writeProposals
};
