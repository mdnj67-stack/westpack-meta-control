const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const inbox = require("../server/agents/agent-inbox");
const runs = require("../server/agents/agent-runs");

const ME = "111";
const SINCE = "2026-12-01T08:00:00.000Z";

function task(gid, fields = {}) {
  return { gid, name: `Task ${gid}`, notes: "", url: `https://app.asana.com/0/${gid}`, createdAt: "2026-11-20T08:00:00Z", modifiedAt: "2026-12-01T08:05:00Z", assigneeGid: ME, tags: [], stories: [], ...fields };
}
function comment(gid, text, fields = {}) {
  return { gid, subtype: "comment_added", text, createdAt: "2026-12-01T08:03:00Z", authorGid: ME, ...fields };
}

test("Agent: at the start of a comment is an order; other words, the agent's own comments and colleagues are not", () => {
  assert.equal(inbox.instructionOf("Agent: lav analysen med fokus på DE"), "lav analysen med fokus på DE");
  assert.equal(inbox.instructionOf("agent, tjek W49 i IT"), "tjek W49 i IT");
  assert.equal(inbox.instructionOf("@Agent - se beskrivelsen"), "se beskrivelsen");
  assert.equal(inbox.instructionOf("Vi skal tale med agenten senere"), "");
  const out = inbox.planInbox({
    tasks: [task("a", { stories: [
      comment("s1", "Husk at ringe til Kirsten"),
      comment("s2", "Agent: lav segmentet"),
      comment("s3", "🤖 Agenten er færdig: Agent: noget"),
      comment("s4", "Agent: gør det for kollegaen", { authorGid: "999" })
    ] })],
    meGid: ME,
    since: SINCE
  });
  assert.deepEqual(out.actions.map((a) => [a.type, a.instruction]), [["start", "lav segmentet"]]);
  assert.deepEqual(out.state.seen.sort(), ["s1", "s2"], "only the user's own words are read; the agent's and a colleague's are skipped");
});

test("on a task tagged for an agent any comment of the user's is the order", () => {
  const out = inbox.planInbox({ tasks: [task("a", { tags: ["🤖 Agent"], stories: [comment("s1", "se beskrivelsen")] })], meGid: ME, since: SINCE });
  assert.deepEqual(out.actions.map((a) => a.instruction), ["se beskrivelsen"]);
});

test("a comment while a run waits is the answer, '2' meaning the second option", () => {
  const out = inbox.planInbox({
    tasks: [task("a", { stories: [comment("s1", "2", { createdAt: "2026-12-01T08:10:00Z" })] })],
    activeRuns: { a: { id: "r1", status: "waiting", questionAt: "2026-12-01T08:09:00Z" } },
    meGid: ME,
    since: SINCE
  });
  assert.deepEqual(out.actions, [{ type: "answer", runId: "r1", taskGid: "a", text: "2", storyGid: "s1" }]);
  const waiting = { id: "0f8fad5b-d9cb-469f-a165-70867728950e", status: "waiting", question: { text: "Hvilken?", options: ["DE", "FR"] }, answers: [] };
  const answered = runs.answerFromAsana(waiting, { text: "2" });
  assert.equal(answered.run.resume.answer, "FR");
  assert.equal(answered.run.resume.source, "asana");
  assert.equal(answered.run.status, "queued");
});

test("a new task named Agent: is a job; a written or changed Agent: line in the description starts one once", () => {
  const named = inbox.planInbox({ tasks: [task("n", { name: "Agent: tjek hvordan W49 gik i IT", createdAt: "2026-12-01T08:04:00Z", notes: "Agent: kun klik" })], meGid: ME, since: SINCE });
  assert.equal(named.actions[0].source, "name");
  assert.equal(named.actions[0].instruction, "tjek hvordan W49 gik i IT\nkun klik");
  const first = inbox.planInbox({ tasks: [task("d", { notes: "Baggrund.\nAgent: saml findings som subtasks" })], meGid: ME, since: SINCE });
  assert.equal(first.actions[0].source, "notes");
  const again = inbox.planInbox({ tasks: [task("d", { notes: "Baggrund ændret.\nAgent: saml findings som subtasks" })], state: first.state, meGid: ME, since: SINCE });
  assert.equal(again.actions.length, 0, "the same Agent: line does not start a second run");
  const plain = inbox.planInbox({ tasks: [task("p", { notes: "Vi skal indsamle insights først" })], meGid: ME, since: SINCE });
  assert.equal(plain.actions.length, 0, "a description without Agent: starts nothing");
});

test("the first scan only marks where it starts, so old comments are never read as new orders", () => {
  assert.equal(inbox.scanWindow(null).first, true);
  const w = inbox.scanWindow({ lastScanAt: "2026-12-01T08:10:00.000Z" });
  assert.equal(w.first, false);
  assert.equal(w.since, "2026-12-01T08:08:00.000Z", "two minutes' overlap, with seen story ids against doubles");
});

test("only a server-made Asana run, resumed only by an answer read from Asana, runs without a browser signature", () => {
  const made = runs.createAsanaRun({ task: { gid: "1", name: "HERO", url: "https://app.asana.com/0/1" }, instruction: "se beskrivelsen", source: "comment" });
  assert.equal(runs.serverMade(made), true);
  assert.equal(runs.serverMade({ ...made, resume: { answer: "x", sig: "a".repeat(64) } }), false, "an answer typed in biblen still needs the browser's key");
  assert.equal(runs.serverMade({ ...made, kind: "prompt" }), false);
  assert.match(runs.createRun({ id: made.id, kind: "asana", taskGid: "1", sig: "a".repeat(64) }).error, /kind/, "no client can create an Asana run");
  assert.match(runs.buildRunPrompt(made), /Asana-opgaven 1 «HERO»/);
  const runner = fs.readFileSync(path.join(__dirname, "..", "scripts", "agent-runner.js"), "utf8");
  assert.match(runner, /if \(!runs\.serverMade\(job\) && !runs\.verify\(key, fields, signature\)\)/);
});
