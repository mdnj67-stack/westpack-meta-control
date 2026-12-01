const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { moveAsanaTaskToProject, readAsanaProject, buildAsanaProject } = require("../server/lib/asana");

const config = { asanaAccessToken: "token" };
const OWNER = "42";

// GET /users/me -> owner 42. Tasks: 701 = unassigned subtask of 700 (owner's), 702 = a colleague's task, 703 = owner's task.
// Projects: 800 owned by 42 with columns "Fund" (s1) and "Spørgsmål" (s2); 801 owned by someone else.
function stub() {
  const calls = [];
  const original = global.fetch;
  const ok = (data) => new Response(JSON.stringify({ data }), { status: 200 });
  global.fetch = async (input, options = {}) => {
    const url = new URL(String(input)); const route = url.pathname.replace("/api/1.0", ""); const method = options.method || "GET";
    calls.push({ method, route, body: options.body ? JSON.parse(options.body).data : undefined });
    if (route === "/users/me") return ok({ gid: OWNER, name: "Mads", workspaces: [{ gid: "900", name: "westpack.com" }] });
    if (method === "GET" && route === "/tasks/700") return ok({ gid: "700", assignee: { gid: OWNER } });
    if (method === "GET" && route === "/tasks/701") return ok({ gid: "701", name: "Fund 01", assignee: null, parent: { gid: "700" } });
    if (method === "GET" && route === "/tasks/702") return ok({ gid: "702", name: "Theirs", assignee: { gid: "77" } });
    if (method === "GET" && route === "/tasks/703") return ok({ gid: "703", name: "Mine", assignee: { gid: OWNER } });
    if (method === "GET" && route === "/tasks/704") return ok({ gid: "704", name: "Card", assignee: null, projects: [{ gid: "800" }] });
    if (method === "GET" && route === "/tasks/705") return ok({ gid: "705", name: "Their card", assignee: null, projects: [{ gid: "801" }] });
    if (method === "GET" && route === "/projects/800") return ok({ gid: "800", name: "Retention", owner: { gid: OWNER }, permalink_url: "u", privacy_setting: "private" });
    if (method === "GET" && route === "/projects/801") return ok({ gid: "801", name: "Theirs", owner: { gid: "77" } });
    if (method === "GET" && route === "/projects/800/sections") return ok([{ gid: "s1", name: "Fund" }, { gid: "s2", name: "Spørgsmål" }]);
    if (method === "GET" && route === "/sections/s1/tasks") return ok([{ gid: "701", name: "Fund 01", notes: "Konklusion", completed: false }]);
    if (method === "GET" && route === "/sections/s2/tasks") return ok([]);
    if (method !== "GET") return ok({});
    throw new Error(`Unexpected ${method} ${route}`);
  };
  return { calls, restore: () => { global.fetch = original; } };
}

test("a subtask of the owner's task is detached, moved into the named column, renamed and reopened", async () => {
  const s = stub();
  try {
    const r = await moveAsanaTaskToProject(config, { taskGid: "701", projectGid: "800", section: "fund", name: "Fund 01 · Værdien er skæv", completed: false });
    assert.equal(r.section, "Fund"); assert.equal(r.detached, true);
    const writes = s.calls.filter((c) => c.method !== "GET");
    assert.deepEqual(writes.map((c) => c.route), ["/tasks/701/setParent", "/tasks/701/addProject", "/tasks/701"]);
    assert.deepEqual(writes[0].body, { parent: null });
    assert.deepEqual(writes[1].body, { project: "800", section: "s1" });
    assert.deepEqual(writes[2].body, { name: "Fund 01 · Værdien er skæv", completed: false });
  } finally { s.restore(); }
});

test("a colleague's task, a project someone else owns, or a missing column is refused with nothing written", async () => {
  const s = stub();
  try {
    await assert.rejects(moveAsanaTaskToProject(config, { taskGid: "702", projectGid: "800", section: "Fund" }), (e) => e.statusCode === 403);
    await assert.rejects(moveAsanaTaskToProject(config, { taskGid: "703", projectGid: "801", section: "Fund" }), (e) => e.statusCode === 403);
    await assert.rejects(moveAsanaTaskToProject(config, { taskGid: "703", projectGid: "800", section: "Nope" }), (e) => e.statusCode === 404);
    await assert.rejects(moveAsanaTaskToProject(config, { taskGid: "703", projectGid: "800", section: "" }), (e) => e.statusCode === 400);
    assert.equal(s.calls.filter((c) => c.method !== "GET").length, 0);
  } finally { s.restore(); }
});

test("a whole project the owner owns reads back column by column with notes; another owner's is refused", async () => {
  const s = stub();
  try {
    const r = await readAsanaProject(config, "800");
    assert.equal(r.project.privacy, "private");
    assert.deepEqual(r.sections.map((x) => x.name), ["Fund", "Spørgsmål"]);
    assert.equal(r.sections[0].tasks[0].notes, "Konklusion");
    await assert.rejects(readAsanaProject(config, "801"), (e) => e.statusCode === 403);
  } finally { s.restore(); }
});

test("privacy must be private or left out", async () => {
  await assert.rejects(buildAsanaProject(config, { name: "X", team: "Marketing", privacy: "public", sections: [{ name: "A" }] }), (e) => e.statusCode === 400);
});

test("the routes exist: asana_project_read (GET) and asana_task_move (POST)", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "api", "campaign", "brain.js"), "utf8");
  assert.match(source, /action === "asana_project_read"/);
  assert.match(source, /new Set\(\[[^\]]*"asana_project_read"[^\]]*\]\)\.has\(action\)/, "the GET allow-list lets asana_project_read through");
  assert.match(source, /requestedAction === "asana_task_move"/);
});

test("an unassigned card in the owner's own project can be moved; one in someone else's project cannot", async () => {
  const s = stub();
  try {
    const r = await moveAsanaTaskToProject(config, { taskGid: "704", projectGid: "800", section: "Fund" });
    assert.equal(r.detached, false);
    await assert.rejects(moveAsanaTaskToProject(config, { taskGid: "705", projectGid: "800", section: "Fund" }), (e) => e.statusCode === 403);
  } finally { s.restore(); }
});
