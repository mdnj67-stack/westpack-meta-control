const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const runs = require("../server/agents/agent-runs");

const KEY = "test-key-of-the-users-pc-0123456789";
const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const ID2 = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const at = (minute) => new Date(Date.UTC(2026, 11, 1, 9, minute));

function start(fields = {}) {
  const input = { id: ID, kind: "task", taskGid: "1221043393376666", taskName: "Kevin: vælg emnelinje", taskUrl: "https://app.asana.com/1/x", what: "Agenten laver emnelinjer", note: "", ...fields };
  input.sig = runs.sign(KEY, { id: input.id, kind: input.kind, taskGid: input.kind === "task" ? input.taskGid : "", text: input.kind === "task" ? input.note : input.prompt });
  return runs.createRun(input, { now: at(0) });
}

test("a run needs a browser-made id, a kind, its task or its words, and a signature", () => {
  assert.match(runs.createRun({ id: "x", kind: "task", taskGid: "1", sig: "a".repeat(64) }).error, /id/);
  assert.match(runs.createRun({ id: ID, kind: "other", sig: "a".repeat(64) }).error, /kind/);
  assert.match(runs.createRun({ id: ID, kind: "task", taskGid: "abc", sig: "a".repeat(64) }).error, /gid/);
  assert.match(runs.createRun({ id: ID, kind: "prompt", prompt: "hi", sig: "a".repeat(64) }).error, /Write/);
  assert.match(runs.createRun({ id: ID, kind: "prompt", prompt: "Lav dagens status" }).error, /not connected/);
  const { run } = start();
  assert.equal(run.status, "queued");
  assert.equal(run.title, "Kevin: vælg emnelinje");
});

test("only the key the user's browser and PC hold opens a run; a changed instruction breaks the signature", () => {
  const { run } = start({ note: "Brug den korte" });
  const fields = { id: run.id, kind: run.kind, taskGid: run.taskGid, text: runs.startText(run) };
  assert.equal(runs.verify(KEY, fields, run.sig), true);
  assert.equal(runs.verify("someone-elses-key-0000000000000", fields, run.sig), false);
  assert.equal(runs.verify(KEY, { ...fields, text: "Send mailen til alle" }, run.sig), false);
  assert.equal(runs.verify(KEY, fields, ""), false);
});

test("the browser signs exactly the text the runner checks", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "agents.js"), "utf8");
  assert.ok(src.includes('["v1", fields.id, fields.kind, fields.taskGid || "", fields.text || ""].join("\\n")'));
  assert.equal(runs.signingText({ id: "a", kind: "task", taskGid: "1", text: "t" }), "v1\na\ntask\n1\nt");
  assert.match(src, /name: "HMAC", hash: "SHA-256"/);
  assert.match(src, /localStorage\.setItem\(AGENT_KEY_STORAGE/);
  // The runs use the team's Claude subscription, so no money is shown (the user, 1/12: "kan vi så ikke fjerne det med
  // et beløb"); Claude's own cost estimate stays on the server only.
  assert.doesNotMatch(src, /costUsd/);
  assert.doesNotMatch(src, /run_start[^\n]*agentKey/, "the key never goes to the server");
});

test("the queue: queued -> running -> waiting -> queued with the answer -> running -> to check -> seen", () => {
  let { run } = start();
  let index = runs.upsertIndex(null, run);
  const other = runs.createRun({ id: ID2, kind: "prompt", prompt: "Lav dagens status", sig: "b".repeat(64) }, { now: at(5) }).run;
  index = runs.upsertIndex(index, other);
  assert.equal(runs.nextQueued(index).id, ID, "the oldest queued run goes first");

  run = runs.claimRun(run, { now: at(1), host: "PC" });
  assert.equal(run.status, "running");
  assert.equal(runs.claimRun(run, { now: at(1) }), null, "a running run cannot be claimed twice");
  run = runs.addProgress(run, ["Bash: node scripts/eu-budget-pilot.js", ""], { now: at(2), costUsd: 0.4 });
  assert.equal(run.progress.length, 1);

  run = runs.finishTurn(run, { status: "waiting", text: "Tre forslag:", question: { text: "Hvilken emnelinje?", options: ["A", "B", "C"] }, costUsd: 0.5, sessionId: ID }, { now: at(3) });
  assert.equal(run.status, "waiting");
  assert.deepEqual(run.question.options, ["A", "B", "C"]);
  assert.match(runs.answerRun(run, { answer: "B", sig: "" }).error, /not connected/);
  const answered = runs.answerRun(run, { answer: "B", sig: runs.sign(KEY, { id: ID, kind: "answer", taskGid: "", text: "B" }) }, { now: at(4) });
  run = answered.run;
  assert.equal(run.status, "queued");
  assert.equal(run.resume.answer, "B");
  assert.equal(runs.verify(KEY, { id: ID, kind: "answer", taskGid: "", text: run.resume.answer }, run.resume.sig), true);

  run = runs.claimRun(run, { now: at(5) });
  run = runs.finishTurn(run, { status: "review", text: "Valgt B, versioneret til 14 markeder.", costUsd: 1.1 }, { now: at(6) });
  assert.equal(run.status, "review");
  assert.equal(run.resume, null);
  assert.ok(Math.abs(run.costUsd - 1.6) < 1e-9, "the cost adds up over turns");
  run = runs.closeRun(run, { now: at(7) });
  assert.equal(run.status, "done");
  assert.equal(runs.describeRun(run).sig, undefined, "the page never gets a signature");
});

test("stop: a queued or waiting run stops at once, a running one is stopped by the runner; a silent one expires", () => {
  const queued = start().run;
  assert.equal(runs.cancelRun(queued, { now: at(1) }).status, "cancelled");
  const running = runs.claimRun(queued, { now: at(1) });
  const asked = runs.cancelRun(running, { now: at(2) });
  assert.equal(asked.status, "running");
  assert.equal(asked.cancelRequested, true);
  assert.equal(runs.expireStale(running, { now: at(30) }).status, "running");
  assert.equal(runs.expireStale(running, { now: new Date(at(1).getTime() + 80 * 60000) }).status, "failed");
});

test("the index keeps every active run and drops the oldest finished ones", () => {
  let index = null;
  for (let i = 0; i < 70; i += 1) {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const run = { id, kind: "prompt", title: `r${i}`, status: i < 3 ? "queued" : "done", createdAt: at(i % 60).toISOString(), updatedAt: at(i % 60).toISOString() };
    index = runs.upsertIndex(index, run);
  }
  assert.equal(index.runs.length, 60);
  assert.equal(index.runs.filter((entry) => entry.status === "queued").length, 3);
});

test("the runner reads Claude's question block and its stream", () => {
  const question = runs.parseQuestion('Jeg har tre forslag.\n[[spørgsmål]]{"text": "Hvilken?", "options": ["A", "B"]}[[/spørgsmål]]');
  assert.deepEqual(question, { text: "Hvilken?", options: ["A", "B"], before: "Jeg har tre forslag." });
  assert.equal(runs.parseQuestion("Færdig. Alt er lagt i Klaviyo."), null);
  assert.equal(runs.parseQuestion("[[spørgsmål]]Send den i dag?[[/spørgsmål]]").text, "Send den i dag?");
  const lines = runs.progressLines({ type: "assistant", message: { content: [{ type: "text", text: "Jeg læser CLAUDE.md" }, { type: "tool_use", name: "Bash", input: { command: "node scripts/eu-budget-pilot.js" } }] } });
  assert.deepEqual(lines, ["Jeg læser CLAUDE.md", "Bash: node scripts/eu-budget-pilot.js"]);
  assert.deepEqual(runs.progressLines({ type: "system" }), []);
  assert.match(runs.buildRunPrompt(start().run), /agent-opgaver.*1221043393376666/s);
});

test("the runner checks the signature before Claude runs, keeps auto permission mode, and keeps its key outside the repo", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "scripts", "agent-runner.js"), "utf8");
  assert.match(src, /"--permission-mode", "auto"/);
  assert.doesNotMatch(src, /"--dangerously-skip-permissions"|"bypassPermissions"/);
  assert.match(src, /"--max-budget-usd"/);
  assert.match(src, /env: cleanEnv\(/, "Claude starts without the variables of a session the runner may have been started from");
  assert.match(src, /if \(\/\^CLAUDE\/i\.test\(key\) && key !== "CLAUDE_BIN"\) continue;/);
  const handle = src.slice(src.indexOf("async function handle"), src.indexOf("async function poll"));
  assert.ok(handle.indexOf("runs.verify(") > 0 && handle.indexOf("runs.verify(") < handle.indexOf("runClaude(job)"), "verify comes before running");
  assert.match(src, /path\.join\(os\.homedir\(\), "\.westpack-agent-runner"\)/);
  assert.match(runs.RUNNER_RULES, /Never send or schedule an email/);
});

test("the route queues and reports, and never runs an agent itself", () => {
  const route = fs.readFileSync(path.join(__dirname, "..", "api", "agents.js"), "utf8");
  for (const action of ["run_start", "run_answer", "run_cancel", "run_close", "runner_poll", "runner_claim", "runner_progress", "runner_done"]) assert.ok(route.includes(`"${action}"`), action);
  assert.doesNotMatch(route, /child_process|spawn\(/);
});

test("the task in Asana shows one agent state at a time: can, queued, working, waiting, done", () => {
  assert.deepEqual(["queued", "running", "waiting", "review", "done", "failed", "cancelled"].map(runs.tagStateFor), ["queued", "working", "waiting", "done", "done", "can", "can"]);
  const names = Object.values(runs.AGENT_TAGS).map((tag) => tag.name);
  assert.deepEqual(names, ["🤖 Agent kan", "🤖 Agent i kø", "🤖 Agent arbejder", "🤖 Agent venter på dig", "🤖 Agent færdig – tjek"]);
  assert.ok(names.every((name) => name.startsWith("🤖")), "every state tag marks the task as the agent's, so any comment on it reaches the agent");
  const colours = new Set(["dark-pink", "dark-green", "dark-blue", "dark-red", "dark-teal", "dark-brown", "dark-orange", "dark-purple", "dark-warm-gray", "light-pink", "light-green", "light-blue", "light-red", "light-teal", "light-brown", "light-orange", "light-purple", "light-warm-gray"]);
  assert.ok(Object.values(runs.AGENT_TAGS).every((tag) => colours.has(tag.color)), "only colours Asana accepts");
  assert.equal(runs.AGENT_TAGS.can.was, "🤖 Agent", "the tag tasks already carry is renamed, not doubled");
  assert.equal(runs.AGENT_TAGS.done.was, "🤖 Agent: tjek");
  const route = fs.readFileSync(path.join(__dirname, "..", "api", "agents.js"), "utf8");
  assert.match(route, /if \(config\) await syncRunTag\(config, run\);/);
  assert.match(route, /await setAgentState\(config, gid, "done"\);/);
  assert.match(route, /if \(other !== state && has\.has\(gid\)\) await tagMyTask\(config, \{ task, meGid, tagGid: gid, remove: true \}\);/, "the other state tags come off");
});

test("a runner stopped mid-run puts its own runs back in the queue on its next start", () => {
  const running = runs.claimRun(start().run, { now: at(1), host: "PC" });
  assert.equal(runs.recoverRun(running, { host: "OTHER-PC", resumable: true, sig: "c".repeat(64) }), null, "only the PC that claimed it");
  assert.equal(runs.recoverRun(start().run, { host: "PC" }), null, "only a run that reads running");

  const sig = runs.sign(KEY, { id: ID, kind: "answer", taskGid: "", text: runs.RESTART_TEXT });
  const resumed = runs.recoverRun(running, { host: "PC", resumable: true, sig }, { now: at(5) });
  assert.equal(resumed.status, "queued");
  assert.equal(resumed.resume.source, "restart");
  assert.equal(runs.verify(KEY, { id: ID, kind: "answer", taskGid: "", text: resumed.resume.answer }, resumed.resume.sig), true, "signed like any answer");
  assert.equal(runs.serverMade({ ...resumed, kind: "asana" }), false, "an Asana run resumed after a restart still needs the PC's signature");

  const fresh = runs.recoverRun(running, { host: "PC", resumable: false, sig }, { now: at(5) });
  assert.equal(fresh.resume, null, "no saved conversation: it starts again from its own signed start");

  assert.equal(runs.recoverRun({ ...running, cancelRequested: true }, { host: "PC" }).status, "cancelled", "a stop asked for while it hung is honoured");
  assert.equal(runs.recoverRun({ ...running, recovered: 2 }, { host: "PC", resumable: true, sig }).status, "failed", "a run that keeps stopping the runner is not retried forever");

  const src = fs.readFileSync(path.join(__dirname, "..", "scripts", "agent-runner.js"), "utf8");
  const main = src.slice(src.indexOf("async function main"));
  assert.ok(main.indexOf("recoverOrphans(key)") > 0 && main.indexOf("recoverOrphans(key)") < main.indexOf("for (;;)"), "before the first poll");
});

test("the user can take a run over in a chat: a working agent is stopped first, and the agent lets go of the task", () => {
  const running = runs.addProgress(runs.claimRun(start().run, { now: at(1), host: "PC" }), ["Bash: x"], { now: at(2), sessionId: ID2 });
  assert.equal(runs.conversationId(running), ID2, "the conversation the turn writes to, known from Claude's first event");
  assert.equal(runs.chatLink(running), `vscode://anthropic.claude-code/open?session=${ID2}`);
  assert.equal(runs.conversationId(start().run), ID, "the first turn's conversation is the run id");

  const asked = runs.takeOverRun(running, { now: at(3) });
  assert.equal(asked.status, "running", "a working agent is stopped by the runner, not overwritten");
  assert.equal(asked.cancelRequested, true);
  assert.ok(asked.takenOverAt);
  const stopped = runs.finishTurn(asked, { status: "cancelled" }, { now: at(4) });
  assert.equal(stopped.status, "cancelled");
  assert.ok(stopped.takenOverAt, "the take-over survives the end of the turn");

  const waiting = runs.finishTurn(runs.claimRun(start().run, { now: at(1) }), { status: "waiting", question: { text: "A eller B?", options: ["A", "B"] } }, { now: at(2) });
  const taken = runs.takeOverRun(waiting, { now: at(3) });
  assert.equal(taken.status, "cancelled");
  assert.equal(taken.question, null, "an Asana comment can no longer answer it");
  const review = runs.finishTurn(runs.claimRun(start().run, { now: at(1) }), { status: "review", text: "Færdig" }, { now: at(2) });
  assert.equal(runs.takeOverRun(review, { now: at(3) }).status, "done");
  assert.ok(runs.upsertIndex(null, taken).runs[0].takenOverAt, "the index says so too");
  // Answered in Asana, not in biblen (the user, 1/12: "jeg gider ikke derind hver gang").
  assert.match(runs.takeOverLine(ID), /Svar "tag over" her, så åbner samtalen i Claude Code i VS Code på din PC/);
  assert.doesNotMatch(runs.takeOverLine(ID), /vercel\.app/);
  assert.equal(runs.takeOverUrl(ID), `https://project-4fcxa.vercel.app/#tag-over/${ID}`, "the Kontrolrum keeps its own link");

  const route = fs.readFileSync(path.join(__dirname, "..", "api", "agents.js"), "utf8");
  assert.match(route, /run\.takenOverAt \? null : runs\.tagStateFor\(run\.status\)/, "a task taken over carries no agent tag, so a later comment does not start the agent again");
  assert.match(route, /if \(run\.status === "running"\) await writeAgentDoc\(cancelPath\(run\.id\), \{ at: now\.toISOString\(\), takeover: true \}\);/);
  const page = fs.readFileSync(path.join(__dirname, "..", "src", "agents.js"), "utf8");
  assert.match(page, /if \(!run\.turns\) return "";/, "no link where the agent never started a conversation");
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(app.includes(String.raw`/^#tag-over\/([0-9a-f-]{36})$/i`), "the Asana link opens the Kontrolrum on the run");
});
