// Asana as the way to talk to the agents (2026-12-01, the user: "kunne være fedt hvis jeg kunne skrive/promte/skriver
// noter i opgaven i asana som den forstod", after "det skal kræve ekstremt lidt af mig").
//
// On the user's own tasks (My Tasks):
//   - a comment that starts with "Agent:" starts an agent on that task, with the comment as its instruction; on a task
//     tagged "🤖 Agent" (or "🤖 Agent: tjek") any comment does;
//   - a new task whose name starts with "Agent:" is a job in itself;
//   - a line in the description that starts with "Agent:" starts one when it is written or changed, and is a standing
//     instruction whenever an agent works the task;
//   - while a run waits on the user, their next comment on the task is the answer;
//   - "send" / "send ikke" (or "send 2", "send alle", "send: <own text>") decides the comments an agent proposed for
//     colleagues' tasks and put on this task for approval (comment-approval.js);
//   - "tag over" opens the agent's conversation in Claude Code in VS Code on the user's PC (the runner opens it), and
//     the agent lets go of the task.
// So nothing needs biblen (the user, 1/12: "jeg vil gerne at vi nærmest udelader at skulle bruge biblen ... jeg gider
// ikke derind hver gang"); the Kontrolrum stays as an overview.
// The agent's own comments always start with "🤖", so it never reads itself as the user. Asana says who wrote a comment,
// so only the token owner's own words count - a colleague cannot start an agent on the user's PC this way.
//
// Pure: the scan in api/agents.js reads Asana and acts on what planInbox returns.

const crypto = require("crypto");

const TRIGGER = /^\s*@?agent\s*[:,–-]\s*([\s\S]+)$/i;
const BOT_PREFIX = "🤖";
const MAX_SEEN = 600;
const OVERLAP_MS = 2 * 60 * 1000;

function instructionOf(text) {
  const match = TRIGGER.exec(String(text || ""));
  return match ? match[1].trim().slice(0, 4000) : "";
}

// A short reply that decides proposed comments: { status: "sent" | "dropped", which, text }. which is "all", "one" (only
// when exactly one is waiting), [numbers] as the announcement numbered them, or "" (bare "send": fine for one, ambiguous
// for several). Anything longer is not a decision and goes to the agent as before.
function decisionOf(text) {
  const clean = String(text || "").trim().replace(/^["“«']+/, "").replace(/["”»'.!]+$/, "").trim();
  const own = /^send\s*:\s*([\s\S]+)$/i.exec(clean);
  if (own) return { status: "sent", which: "one", text: own[1].trim().slice(0, 4000) };
  const lower = clean.toLowerCase().replace(/\s+/g, " ");
  const which = (value) => {
    if (!value) return "";
    if (value === "den") return "one";
    if (value === "dem" || value === "alle") return "all";
    const numbers = [...value.matchAll(/\d+/g)].map((match) => Number(match[0])).filter((number) => number > 0);
    return numbers.length ? numbers : null;
  };
  const target = "(den|dem|alle|\\d+(?:\\s*(?:,|og)\\s*\\d+)*)";
  let match = new RegExp(`^(?:send ikke|drop|slet)(?: ${target})?$`).exec(lower);
  if (match) return which(match[1]) === null ? null : { status: "dropped", which: which(match[1]) || "all" };
  match = new RegExp(`^(?:send|godkend|ok send)(?: ${target})?$`).exec(lower);
  if (match) return which(match[1]) === null ? null : { status: "sent", which: which(match[1]) };
  return null;
}

// The proposals a decision picks, from the ids waiting on the task in the order the announcement numbered them. An
// ambiguous decision picks none, and the user is asked which.
function pickProposals(ids = [], which) {
  if (which === "all") return ids.slice();
  if (which === "one" || which === "") return ids.length === 1 ? ids.slice() : [];
  if (Array.isArray(which)) return [...new Set(which)].map((number) => ids[number - 1]).filter(Boolean);
  return [];
}

const TAKE_OVER = /^(?:jeg )?(?:tag(?:er)? (?:den |opgaven )?over|åbn (?:den |samtalen )?(?:i )?(?:en )?(?:chat|vs ?code|samtalen))$/i;
const isTakeOver = (text) => TAKE_OVER.test(String(text || "").trim().replace(/[.!]+$/, "").trim());

function notesInstructions(notes) {
  return String(notes || "").split(/\r?\n/).map((line) => instructionOf(line)).filter(Boolean);
}

function notesHash(notes) {
  const lines = notesInstructions(notes);
  return lines.length ? crypto.createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16) : "";
}

// state: { lastScanAt, seen: [storyGid], notes: { taskGid: hash } }. The first scan only records where it starts: old
// comments are never read as new orders.
function scanWindow(state, now = new Date()) {
  if (!state?.lastScanAt) return { first: true, since: now.toISOString() };
  return { first: false, since: new Date((Date.parse(state.lastScanAt) || now.getTime()) - OVERLAP_MS).toISOString() };
}

// tasks: [{ gid, name, notes, url, createdAt, assigneeGid, stories: [{ gid, subtype, text, createdAt, authorGid }] }]
// activeRuns: { taskGid: { id, status, questionAt } } for runs that are queued, running or waiting.
// pending: { taskGid: [proposal ids] } proposed comments put on that task for approval, oldest first.
// lastRuns: { taskGid: run id } the task's latest run that has a conversation to take over.
function planInbox({ tasks = [], activeRuns = {}, pending = {}, lastRuns = {}, state = {}, meGid, since }) {
  const seen = new Set(state.seen || []);
  const notes = { ...(state.notes || {}) };
  const actions = [];
  for (const task of tasks) {
    if (!task?.gid || String(task.assigneeGid || "") !== String(meGid)) continue;
    const run = activeRuns[task.gid] || null;
    const mine = (task.stories || [])
      .filter((story) => story.subtype === "comment_added" && String(story.authorGid) === String(meGid) && !seen.has(story.gid))
      .filter((story) => String(story.createdAt) >= String(since))
      .filter((story) => !String(story.text || "").trim().startsWith(BOT_PREFIX))
      .sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)));
    // On a task the day plan tagged for an agent (or one an agent has handed back), any comment of the user's is meant for
    // the agent - "Agent:" is only needed elsewhere.
    const tagged = (task.tags || []).some((name) => String(name).startsWith(BOT_PREFIX));
    let started = false;
    for (const story of mine) {
      seen.add(story.gid);
      const waitingIds = pending[task.gid] || [];
      const decision = waitingIds.length ? decisionOf(story.text) : null;
      if (decision) {
        actions.push({ type: "decide", taskGid: task.gid, status: decision.status, ids: pickProposals(waitingIds, decision.which), text: decision.text || "", storyGid: story.gid });
        continue;
      }
      if (lastRuns[task.gid] && isTakeOver(story.text)) {
        actions.push({ type: "takeover", taskGid: task.gid, runId: lastRuns[task.gid], storyGid: story.gid });
        continue;
      }
      if (run?.status === "waiting" && String(story.createdAt) >= String(run.questionAt || "")) {
        actions.push({ type: "answer", runId: run.id, taskGid: task.gid, text: instructionOf(story.text) || String(story.text).trim(), storyGid: story.gid });
        continue;
      }
      const instruction = instructionOf(story.text) || (tagged ? String(story.text || "").trim().slice(0, 4000) : "");
      if (instruction && !started) {
        actions.push({ type: "start", task, instruction, source: "comment", storyGid: story.gid });
        started = true;
      }
    }
    // A new task named "Agent: ..." is a job of its own.
    const fromName = instructionOf(task.name);
    if (fromName && !started && !run && String(task.createdAt || "") >= String(since) && !seen.has(`task:${task.gid}`)) {
      seen.add(`task:${task.gid}`);
      actions.push({ type: "start", task, instruction: [fromName, ...notesInstructions(task.notes)].join("\n"), source: "name" });
      started = true;
    }
    // A written or changed "Agent:" line in the description.
    const hash = notesHash(task.notes);
    if (hash && notes[task.gid] !== hash) {
      if (notes[task.gid] !== undefined || String(task.modifiedAt || "") >= String(since)) {
        if (!started && !run) actions.push({ type: "start", task, instruction: notesInstructions(task.notes).join("\n"), source: "notes" });
      }
      notes[task.gid] = hash;
    }
  }
  return { actions, state: { ...state, seen: [...seen].slice(-MAX_SEEN), notes } };
}

module.exports = { BOT_PREFIX, TRIGGER, decisionOf, instructionOf, isTakeOver, notesHash, notesInstructions, pickProposals, planInbox, scanWindow };
