// A comment on a colleague's Asana task waits for the user (2026-12-01, the user: "Vi må aldrig kommentere på andre folks
// opgaver uden jeg har godkendt"). server/agents/comment-approval.js and the routes that enforce it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const approval = require("../server/agents/comment-approval");
const runs = require("../server/agents/agent-runs");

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

test("the hand-back names who the waiting comments are for and links to the approval", () => {
  const { doc } = approval.addProposal({}, { task, text: "Forslag", runId: RUN }, { now, id: "p1" });
  const line = approval.handBackLine(approval.pendingForRun(doc, RUN));
  assert.match(line, /1 kommentar til Rikke Designer venter på din godkendelse/);
  assert.ok(line.endsWith(approval.APPROVAL_URL));
  assert.equal(approval.handBackLine(approval.pendingForRun(doc, "other-run")), "");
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
  // The hand-back and the waiting question say a comment is waiting.
  assert.match(source, /approval\.handBackLine\(approval\.pendingForRun\(await approval\.readProposals\(historicalStore\), working\.id\)\)/);
  assert.match(source, /approval\.handBackLine\(approval\.pendingForRun\(await approval\.readProposals\(historicalStore\), run\.id\)\)/);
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
