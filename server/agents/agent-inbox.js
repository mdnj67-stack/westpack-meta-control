// Asana as the way to talk to the agents (2026-12-01, the user: "kunne være fedt hvis jeg kunne skrive/promte/skriver
// noter i opgaven i asana som den forstod", after "det skal kræve ekstremt lidt af mig").
//
// On the user's own tasks (My Tasks):
//   - a comment that starts with "Agent:" starts an agent on that task, with the comment as its instruction; on a task
//     tagged "🤖 Agent" (or "🤖 Agent: tjek") any comment does;
//   - a new task whose name starts with "Agent:" is a job in itself;
//   - a line in the description that starts with "Agent:" starts one when it is written or changed, and is a standing
//     instruction whenever an agent works the task;
//   - while a run waits on the user, their next comment on the task is the answer.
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
function planInbox({ tasks = [], activeRuns = {}, state = {}, meGid, since }) {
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

module.exports = { BOT_PREFIX, TRIGGER, instructionOf, notesHash, notesInstructions, planInbox, scanWindow };
