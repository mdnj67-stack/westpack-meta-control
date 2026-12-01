// A comment on a colleague's Asana task waits for the user (2026-12-01, the user: "Vi må aldrig kommentere på andre folks
// opgaver uden jeg har godkendt"). server/agents/comment-approval.js and the routes that enforce it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const approval = require("../server/agents/comment-approval");
const runs = require("../server/agents/agent-runs");
const inbox = require("../server/agents/agent-inbox");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const RUN = "706921e8-27d3-465d-a3c1-2fc42782e9b1";
const task = { gid: "1220891795873157", name: "Smykkepose-video", url: "https://app.asana.com/0/0/1220891795873157", assigneeName: "Rikke Designer" };
const now = new Date("2026-12-01T10:00:00Z");

test("a request from an agent run is known by its header, and a malformed one still counts as an agent", () => {
  assert.equal(approval.agentRunOf({ headers: {} }), "");
  assert.equal(approval.agentRunOf({ headers: { "x-westpack-agent-run": RUN.toUpperCase() } }), RUN);
  assert.equal(approval.agentRunOf({ headers: { "x-westpack-agent-run": "anything" } }), "agent");
  assert.equal(approval.agentRunOf({ headers: { "x-westpack-agent-run": [RUN] } }), RUN);
});

test("a proposal is kept pending, and a revised text from the same run replaces it rather than queueing two", () => {
  const first = approval.addProposal({ proposals: [] }, { task, text: "Hej Rikke!", runId: RUN, runTitle: "Smykkepose-video" }, { now, id: "p1" });
  assert.equal(first.proposal.status, "pending");
  assert.equal(first.proposal.assigneeName, "Rikke Designer");
  const second = approval.addProposal(first.doc, { task, text: "Hej Rikke, to ting:", runId: RUN }, { now: new Date("2026-12-01T10:05:00Z"), id: "p2" });
  assert.equal(second.doc.proposals.length, 1);
  assert.equal(second.proposal.id, "p1");
  assert.equal(second.proposal.text, "Hej Rikke, to ting:");
  assert.ok(approval.addProposal({}, { task: { gid: "x" }, text: "a" }).error);
  assert.ok(approval.addProposal({}, { task, text: "  " }).error);
});

test("sending records the text that went out; a decided proposal cannot be decided again", () => {
  const { doc } = approval.addProposal({}, { task, text: "Forslag", runId: RUN }, { now, id: "p1" });
  const sent = approval.decideProposal(doc, "p1", { status: "sent", text: "Rettet af brugeren", commentGid: "77" }, { now });
  assert.equal(sent.proposal.status, "sent");
  assert.equal(sent.proposal.sentText, "Rettet af brugeren");
  assert.equal(sent.proposal.commentGid, "77");
  assert.match(approval.decideProposal(sent.doc, "p1", { status: "dropped" }).error, /sent already/);
  assert.equal(approval.findPending(sent.doc, "p1"), null);
  assert.deepEqual(approval.describeProposals(sent.doc).pending, []);
  assert.equal(approval.describeProposals(sent.doc).recent.length, 1);
});

test("every pending proposal is kept however many decided ones pile up", () => {
  let doc = { proposals: [] };
  doc = approval.addProposal(doc, { task, text: "Venter", runId: "old" }, { now: new Date("2026-11-01T00:00:00Z"), id: "keep" }).doc;
  for (let i = 0; i < 80; i += 1) {
    const added = approval.addProposal(doc, { task: { ...task, gid: String(1000 + i) }, text: `n${i}`, runId: RUN }, { now, id: `d${i}` });
    doc = approval.decideProposal(added.doc, `d${i}`, { status: "dropped" }, { now }).doc;
  }
  assert.ok(approval.findPending(doc, "keep"));
  assert.ok(doc.proposals.length <= 61);
});

test("the comment goes in full on the user's own task, with how to answer there - no biblen link", () => {
  const { doc } = approval.addProposal({}, { task, text: "Hej Rikke!\nTo ting.", runId: RUN, homeTaskGid: "99" }, { now, id: "p1" });
  const one = approval.announcement(approval.pendingForHome(doc, "99"));
  assert.match(one, /^💬 Agenten vil gerne skrive til Rikke Designer på «Smykkepose-video» \(https:\/\/app\.asana\.com/);
  assert.ok(one.includes("«Hej Rikke!\nTo ting.»"));
  assert.match(one, /Intet er sendt\. Svar "send" her/);
  assert.doesNotMatch(one, /vercel\.app/);
  const two = approval.addProposal(doc, { task: { ...task, gid: "2", assigneeName: "Nicklas" }, text: "Hej Nicklas", runId: RUN, homeTaskGid: "99" }, { now: new Date("2026-12-01T10:01:00Z"), id: "p2" }).doc;
  const both = approval.announcement(approval.pendingForHome(two, "99"));
  assert.match(both, /1\. Til Rikke Designer[\s\S]*2\. Til Nicklas/);
  assert.match(both, /Svar "send alle", "send 1"/);
  assert.deepEqual(approval.pendingByHome(two), { 99: ["p1", "p2"] });
  assert.equal(approval.announcement([]), "");
  const told = approval.markAnnounced(two, ["p1"], { now });
  assert.ok(told.proposals.find((item) => item.id === "p1").announcedAt);
  assert.ok(!told.proposals.find((item) => item.id === "p2").announcedAt);
});

test("a later run on the same task replaces the earlier proposal to the same colleague's task", () => {
  const first = approval.addProposal({}, { task, text: "Lang version", runId: "run-a", homeTaskGid: "99" }, { now, id: "p1" }).doc;
  const second = approval.addProposal(first, { task, text: "Kort version", runId: "run-b", homeTaskGid: "99" }, { now, id: "p2" });
  assert.equal(second.doc.proposals.length, 1);
  assert.equal(second.proposal.text, "Kort version");
  assert.equal(second.proposal.runId, "run-b");
});

test("the user decides in Asana: send, send ikke, a number, all, or their own text", () => {
  assert.deepEqual(inbox.decisionOf("Send!"), { status: "sent", which: "" });
  assert.deepEqual(inbox.decisionOf("send ikke"), { status: "dropped", which: "all" });
  assert.deepEqual(inbox.decisionOf("send 1 og 3"), { status: "sent", which: [1, 3] });
  assert.deepEqual(inbox.decisionOf("send alle"), { status: "sent", which: "all" });
  assert.deepEqual(inbox.decisionOf("send: Hej Rikke, kort"), { status: "sent", which: "one", text: "Hej Rikke, kort" });
  for (const words of ["sender du den?", "send mig tallene", "ja", "nej", "1"]) assert.equal(inbox.decisionOf(words), null, words);
  assert.deepEqual(inbox.pickProposals(["a"], ""), ["a"]);
  assert.deepEqual(inbox.pickProposals(["a", "b"], ""), [], "a bare send with two waiting is ambiguous");
  assert.deepEqual(inbox.pickProposals(["a", "b", "c"], [3, 1, 9]), ["c", "a"]);
  for (const words of ["tag over", "Tag over.", "jeg tager over", "åbn i vs code"]) assert.ok(inbox.isTakeOver(words), words);
  assert.ok(!inbox.isTakeOver("tag over budgettet i morgen"));
});

test("the inbox turns those replies into actions, before an answer or a new run", () => {
  const me = "5";
  const story = (gid, text) => ({ gid, subtype: "comment_added", text, createdAt: "2026-12-01T10:00:00Z", authorGid: me });
  const base = { gid: "99", name: "Smykkepose", assigneeGid: me, tags: ["🤖 Agent færdig – tjek"] };
  const plan = (text, extra = {}) => inbox.planInbox({ tasks: [{ ...base, stories: [story("s1", text)] }], state: { lastScanAt: "x" }, meGid: me, since: "2026-12-01T09:00:00Z", ...extra }).actions;
  assert.deepEqual(plan("send", { pending: { 99: ["p1"] } }), [{ type: "decide", taskGid: "99", status: "sent", ids: ["p1"], text: "", storyGid: "s1" }]);
  assert.equal(plan("send ikke", { pending: { 99: ["p1"] }, activeRuns: { 99: { id: RUN, status: "waiting", questionAt: "2026-12-01T09:30:00Z" } } })[0].type, "decide", "a decision is not taken as the answer to a question");
  assert.equal(plan("send").length && plan("send")[0].type, "start", "with nothing waiting, it is an instruction as before");
  assert.deepEqual(plan("tag over", { lastRuns: { 99: RUN } }), [{ type: "takeover", taskGid: "99", runId: RUN, storyGid: "s1" }]);
  // The agent's own comments start with 🤖 and are never read as the user's.
  assert.deepEqual(plan("🤖 send", { pending: { 99: ["p1"] } }), []);
});

test("tag over: the run is let go of and the runner on the PC that ran it opens the conversation", () => {
  const run = { id: RUN, status: "review", turns: 2, host: "LAPTOP", sessionId: "", taskGid: "99", createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-01T09:00:00Z" };
  const asked = runs.requestOpenChat(run, { now });
  assert.equal(asked.status, "done");
  assert.ok(asked.takenOverAt);
  assert.ok(runs.wantsChatOpened(asked));
  assert.equal(runs.upsertIndex(null, asked).runs[0].openChat, "requested");
  const done = runs.chatOpened(asked, { now });
  assert.ok(!runs.wantsChatOpened(done));
  assert.equal(runs.upsertIndex(null, done).runs[0].openChat, "");
  const route = read("api/agents.js");
  assert.match(route, /doc\.host === String\(body\.host \|\| ""\)\.slice\(0, 80\)/, "only the PC that holds the conversation opens it");
  assert.match(route, /entry\.openChat === "requested" && entry\.status !== "running"/, "never while the agent is still working");
  const runner = read("scripts/agent-runner.js");
  assert.match(runner, /if \(!\/\^\[0-9a-f-\]\{36\}\$\/i\.test\(conversation\)/, "only a UUID reaches the shell");
  assert.match(runner, /vscode:\/\/anthropic\.claude-code\/open\?session=\$\{conversation\}/);
  assert.match(runner, /await openConversations\(answer\.open\);/);
});

test("an agent's own comment on the user's task is marked 🤖, so it can never approve its own proposal", () => {
  const source = read("api/campaign/brain.js");
  assert.match(source, /const text = agentRun && raw && !raw\.startsWith\("🤖"\) \? `🤖 \$\{raw\}` : raw;/);
  assert.match(source, /homeTaskGid: run\?\.taskGid \|\| ""/);
});

test("asana_comment: only a person outside an agent run can say the user approved; an agent's comment becomes a proposal", () => {
  const source = read("api/campaign/brain.js");
  assert.match(source, /const approved = !agentRun && input\?\.approvedByUser === true;/);
  assert.match(source, /error\?\.code === "needs_approval" && agentRun/);
  assert.match(source, /sendJson\(res, 202, \{ ok: true, posted: false, pending: true/);
  // What reaches colleagues otherwise is refused to an agent run outright, before any of those routes run.
  const guard = source.indexOf('if (agentRun && ["asana_content_request", "asana_task_from_template", "asana_project_build"].includes(requestedAction))');
  assert.ok(guard > 0);
  assert.ok(guard < source.indexOf('requestedAction === "asana_content_request"'));
  assert.match(source, /mineOnly: Boolean\(agentRun\)/);
});

test("approving is the user's: refused to an agent run, and it posts the approved text", () => {
  const source = read("api/agents.js");
  const fn = source.slice(source.indexOf("async function decideComment"), source.indexOf("async function handleControlPost"));
  assert.match(fn, /if \(agentRun\) return \[403/);
  assert.match(fn, /addAsanaTaskComment\(config, pending\.taskGid, text, \{ approved: true \}\)/);
  assert.match(source, /decideComment\(action, body, config, approval\.agentRunOf\(req\)\)/);
  // The hand-back, the waiting question and the end of a run put the waiting comments on the user's task.
  assert.match(source, /const proposed = await announceProposals\(gid\);/);
  assert.match(source, /const proposed = run\.status === "waiting" \? await announceProposals\(run\.taskGid\) : "";/);
  assert.match(source, /await announceLeftovers\(config, next\)\.catch\(\(\) => null\);/);
  // "send" from Asana posts with the approval, and the inbox is where it is read.
  const decide = source.slice(source.indexOf("async function decideFromAsana"), source.indexOf("async function takeOverFromAsana"));
  assert.match(decide, /addAsanaTaskComment\(config, pending\.taskGid, text, \{ approved: true \}\)/);
  assert.match(source, /if \(action\.type === "decide"\) \{\s*await decideFromAsana\(config, action, now\)/);
});

test("the agent's calls carry its run id, and its instructions say the user approves anything for a colleague", () => {
  const biblen = read("scripts/biblen.js");
  assert.match(biblen, /process\.env\.WESTPACK_AGENT_RUN/);
  assert.match(biblen, /"x-westpack-agent-run": agentRun/);
  assert.match(read("scripts/agent-runner.js"), /WESTPACK_AGENT_RUN: job\.id/);
  assert.match(runs.RUNNER_RULES, /Never write on a colleague's Asana task/);
  assert.match(read(".claude/skills/agent-opgaver/SKILL.md"), /Never write on a colleague's task/);
});

test("the Kontrolrum shows waiting comments first, with Send and Send ikke", () => {
  const source = read("src/agents.js");
  assert.match(source, /\$\{renderProposals\(\)\}\s*\$\{renderTakeOver\(\)\}/);
  assert.match(source, /data-agents-comment-send=/);
  assert.match(source, /data-agents-comment-drop=/);
  assert.match(read("app.js"), /\^#godkend\$/);
});
