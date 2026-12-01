const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const dp = require("../server/agents/day-plan");

const TODAY = "2026-12-01"; // a Tuesday
const NOW = new Date("2026-12-01T07:10:00Z"); // 08:10 in Copenhagen
const ME = "111";

// The user's own My Tasks sections, as Asana returned them on 2026-12-01 (tabs included).
const SECTIONS = [
  { gid: "s-today", name: "🔥 Today\t" },
  { gid: "s-next", name: "⏭️ Next (1–5 dage)\t" },
  { gid: "s-later", name: "⚙️ Lang tid\t" },
  { gid: "s-ideas", name: "🧠 Idéer / Brainstorm\t" },
  { gid: "s-park", name: "📦Parkering" },
  { gid: "s-julie", name: "To do: Julie" }
];

function task(gid, fields = {}) {
  return {
    gid, name: `Task ${gid}`, notes: "", dueOn: "", dueAt: "", startOn: "", startAt: "", createdAt: "2026-11-20T08:00:00Z",
    modifiedAt: "2026-11-30T08:00:00Z", url: `https://app.asana.com/${gid}`, assigneeGid: ME, sectionGid: "s-today",
    sectionName: "🔥 Today\t", projects: [], tags: [], parent: null, subtasks: 0, ...fields
  };
}

test("the buckets map onto the user's own sections; ideas and Julie's list are locked", () => {
  assert.deepEqual(dp.bucketSections(SECTIONS), { today: "s-today", next: "s-next", later: "s-later", parked: "s-park" });
  assert.equal(dp.isLocked(task("a", { sectionGid: "s-ideas" }), SECTIONS), true);
  assert.equal(dp.isLocked(task("b", { sectionGid: "s-julie" }), SECTIONS), true);
  assert.equal(dp.isLocked(task("c", { sectionGid: "s-later" }), SECTIONS), false);
  assert.equal(dp.sectionLabel("⏭️ Next (1–5 dage)\t"), "Next (1–5 dage)");
});

test("the plan keeps only real tasks, once each; today's deadline stays today; locked tasks are never planned", () => {
  const tasks = [task("a", { dueOn: TODAY }), task("b"), task("c", { sectionGid: "s-ideas" }), task("d")];
  const plan = dp.finalizePlan({
    headline: "Dagen", focusGid: "b", focusWhy: "Mest værdi",
    notes: ["n1"],
    tasks: [
      { gid: "a", bucket: "later", minutes: 20, why: "x", agent: "none", agentWhat: "ignored" },
      { gid: "b", bucket: "today", minutes: 999, why: "y", agent: "full", agentWhat: "Agenten versionerer" },
      { gid: "b", bucket: "later", minutes: 10, why: "dup", agent: "none", agentWhat: "" },
      { gid: "c", bucket: "today", minutes: 30, why: "idé", agent: "partial", agentWhat: "Research" },
      { gid: "zzz", bucket: "today", minutes: 30, why: "invented", agent: "none", agentWhat: "" }
    ]
  }, tasks, { today: TODAY, sections: SECTIONS });
  const by = Object.fromEntries(plan.tasks.map((item) => [item.gid, item]));
  assert.equal(by.a.bucket, "today", "a deadline today is not moved by the model");
  assert.equal(by.a.agentWhat, "", "no agent text without an agent");
  assert.equal(by.b.minutes, 240, "minutes are clamped");
  assert.equal(by.c.bucket, "locked");
  assert.equal(plan.tasks.length, 3);
  assert.equal(plan.dropped, 2);
  assert.deepEqual(plan.unplanned, ["d"]);
  assert.equal(plan.focus.gid, "b");
});

test("today is laid around lunch, meetings and blocks already set - never overlapping, never before now", () => {
  const tasks = [
    task("fixed", { startAt: "2026-12-01T09:00:00Z", dueAt: "2026-12-01T09:30:00Z" }), // 10:00-10:30 Copenhagen
    task("a"), task("b"), task("c"), task("big")
  ];
  const plan = { tasks: [
    { gid: "fixed", bucket: "today", minutes: 30 },
    { gid: "a", bucket: "today", minutes: 90 },
    { gid: "b", bucket: "today", minutes: 60 },
    { gid: "c", bucket: "today", minutes: 45 },
    { gid: "big", bucket: "today", minutes: 240 }
  ] };
  const calendar = [{ start: "2026-12-01T11:00", end: "2026-12-01T11:30", subject: "Møde", allDay: false }];
  const out = dp.scheduleDay({ plan, tasks, today: TODAY, now: NOW, calendar });
  const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  const busy = [...out.blocks.map((b) => [toMin(b.start), toMin(b.end)]), [toMin("12:00"), toMin("12:30")], [toMin("11:00"), toMin("11:30")]];
  for (let i = 0; i < out.blocks.length; i += 1) {
    const [s, e] = [toMin(out.blocks[i].start), toMin(out.blocks[i].end)];
    assert.ok(s >= toMin("08:15"), "nothing before now (08:10 rounded up)");
    for (let j = 0; j < busy.length; j += 1) {
      if (j === i) continue;
      assert.ok(e <= busy[j][0] || s >= busy[j][1], `${out.blocks[i].gid} overlaps`);
    }
  }
  assert.deepEqual(out.blocks.find((b) => b.gid === "fixed"), { gid: "fixed", start: "10:00", end: "10:30", fixed: true });
  assert.deepEqual(out.overflow, ["big"], "what does not fit stays today without a time");
});

test("dates: a deadline that has not passed is never moved; past ones move forward; blocks only where the deadline is today or gone", () => {
  const block = { start: "09:00", end: "10:00", fixed: false };
  assert.deepEqual(dp.dateWrite({ bucket: "today" }, task("a", { dueOn: TODAY }), { today: TODAY, block }), { due_at: "2026-12-01T10:00:00+01:00", start_at: "2026-12-01T09:00:00+01:00" });
  assert.deepEqual(dp.dateWrite({ bucket: "today" }, task("b", { dueOn: "2026-12-04" }), { today: TODAY, block }), { start_on: TODAY }, "a later deadline keeps its date; today gets a start date");
  assert.equal(dp.dateWrite({ bucket: "today" }, task("c", { dueAt: "2026-12-04T09:00:00Z" }), { today: TODAY, block }), null);
  assert.deepEqual(dp.dateWrite({ bucket: "today" }, task("d"), { today: TODAY }), { due_on: TODAY });
  assert.equal(dp.dateWrite({ bucket: "today" }, task("e", { dueOn: TODAY }), { today: TODAY }), null);
  assert.equal(dp.dateWrite({ bucket: "today" }, task("f"), { today: TODAY, block: { ...block, fixed: true } }), null);
  assert.deepEqual(dp.dateWrite({ bucket: "next" }, task("g", { dueOn: "2026-11-27" }), { today: TODAY }), { due_on: "2026-12-02" });
  assert.deepEqual(dp.dateWrite({ bucket: "later" }, task("h", { dueOn: "2026-11-27" }), { today: TODAY }), { due_on: "2026-12-08" });
  for (const bucket of ["next", "later", "parked"]) assert.equal(dp.dateWrite({ bucket }, task("i", { dueOn: "2026-12-10" }), { today: TODAY }), null);
  assert.equal(dp.dateWrite({ bucket: "parked" }, task("j", { dueOn: "2026-11-27" }), { today: TODAY }), null);
  assert.equal(dp.dateWrite({ bucket: "next" }, task("k"), { today: TODAY }), null, "no date is invented for an undated task outside today");
});

test("section moves: a task arriving always moves, one already in place costs nothing", () => {
  assert.deepEqual(dp.sectionMoves(["a", "b"], ["a", "b"]), []);
  assert.deepEqual(dp.sectionMoves(["a", "b"], ["x", "a", "b"]), [{ task: "x", insertBefore: "a", insertAfter: "" }]);
  assert.deepEqual(dp.sectionMoves([], ["x", "y"]), [{ task: "x", insertBefore: "", insertAfter: "" }, { task: "y", insertBefore: "", insertAfter: "x" }]);
  assert.deepEqual(dp.sectionMoves(["b", "a"], ["a", "b"]), [{ task: "a", insertBefore: "b", insertAfter: "" }]);
});

test("writes: own sections untouched, no sections made, the agent tag only on what is planned for now, no comments", () => {
  const tasks = [
    task("a", { sectionGid: "s-later", dueOn: "2026-11-20" }),
    task("b", { sectionGid: "s-today" }),
    task("c", { sectionGid: "s-ideas", dueOn: "2026-11-20" }),
    task("d", { sectionGid: "s-today", tags: [{ gid: "t1", name: "🤖 Agent: tjek" }] }),
    task("e", { sectionGid: "s-later", tags: [{ gid: "t2", name: "🤖 Agent" }] }),
    task("f", { sectionGid: "s-later", tags: [{ gid: "t2", name: "🤖 Agent" }] })
  ];
  const plan = { tasks: [
    { gid: "a", bucket: "today", minutes: 30, agent: "full", agentWhat: "Versionering" },
    { gid: "b", bucket: "next", minutes: 30, agent: "partial", agentWhat: "Data" },
    { gid: "c", bucket: "locked", minutes: 30, agent: "full", agentWhat: "Research" },
    { gid: "d", bucket: "later", minutes: 30, agent: "full", agentWhat: "Igen" },
    { gid: "e", bucket: "later", minutes: 30, agent: "none", agentWhat: "" },
    { gid: "f", bucket: "later", minutes: 30, agent: "partial", agentWhat: "Engang" }
  ] };
  const order = { "s-today": ["b", "d"], "s-later": ["a", "e"], "s-ideas": ["c"] };
  const writes = dp.planWrites({ plan, schedule: { blocks: [{ gid: "a", start: "09:00", end: "09:30", fixed: false }] }, tasks, sections: SECTIONS, order, today: TODAY, ledger: { b: { day: "2026-11-30" }, f: { day: "2026-12-01", tagged: true, commented: false } } });
  assert.ok(!writes.some((w) => w.kind === "section"), "the plan makes no sections");
  assert.ok(!writes.some((w) => w.task === "c"), "a locked task is neither moved, dated nor tagged");
  assert.ok(!writes.some((w) => w.kind === "comment"), "the plan writes no comments");
  assert.ok(writes.some((w) => w.kind === "place" && w.task === "a" && w.sectionGid === "s-today"));
  assert.ok(writes.some((w) => w.kind === "place" && w.task === "b" && w.sectionGid === "s-next"));
  assert.deepEqual(writes.find((w) => w.id === "dates:a").data, { due_at: "2026-12-01T09:30:00+01:00", start_at: "2026-12-01T09:00:00+01:00" });
  assert.ok(writes.some((w) => w.id === "tag:a"), "today, agent can do it: tagged");
  assert.ok(writes.some((w) => w.id === "tag:b"), "next, agent can do most: tagged");
  assert.ok(writes.some((w) => w.id === "uncomment:b"), "the first run's comment comes off again");
  assert.ok(!writes.some((w) => w.task === "d" && /tag/.test(w.kind)), "later, and back for checking: its tags are left alone");
  assert.ok(!writes.some((w) => w.id === "untag:e"), "a tag the plan did not set stays");
  assert.ok(writes.some((w) => w.id === "untag:f"), "a tag the plan set comes off when the task is no longer planned for now");
});

test("apply: never a task outside My Tasks, stops at its budget, and continues where it stopped", async () => {
  const calls = [];
  const deps = {
    place: async (args) => calls.push(["place", args.task.gid]),
    dates: async (args) => calls.push(["dates", args.task.gid]),
    ensureTag: async () => ({ gid: "tag-agent" }),
    tag: async (args) => calls.push(["tag", args.task.gid, args.tagGid]),
    uncomment: async (args) => calls.push(["uncomment", args.task.gid, args.prefix])
  };
  const tasks = [task("a"), task("x", { assigneeGid: "someone-else" })];
  const writes = [
    { id: "place:a", kind: "place", bucket: "today", sectionGid: "s-today", task: "a", insertBefore: "", insertAfter: "" },
    { id: "dates:x", kind: "dates", task: "x", data: { due_on: TODAY } },
    { id: "tag:a", kind: "tag", task: "a" },
    { id: "uncomment:a", kind: "uncomment", task: "a" }
  ];
  let clock = 0;
  const first = await dp.applyWrites({ deps, writes, tasks, meGid: ME, workspaceGid: "w", sections: SECTIONS, now: () => (clock += 60), budgetMs: 150 });
  assert.equal(first.done, false);
  assert.equal(first.applied["dates:x"].ok, false, "someone else's task is refused");
  const second = await dp.applyWrites({ deps, writes, applied: first.applied, tasks, meGid: ME, workspaceGid: "w", sections: SECTIONS });
  assert.equal(second.done, true);
  assert.deepEqual(calls, [["place", "a"], ["tag", "a", "tag-agent"], ["uncomment", "a", "🤖 En agent kan"]]);
});

test("the tick: cron waits for the brief (or 07:45) on weekdays, the page starts nothing, a manual run starts at once", async () => {
  const started = [];
  const deps = {
    readMyTasks: async () => ({ me: { gid: ME }, workspaceGid: "w", listGid: "l", sections: SECTIONS, order: { "s-today": ["a"] }, tasks: [task("a", { dueOn: TODAY })] }),
    startJob: async ({ input }) => { started.push(input); return { id: "job1", model: "m" }; },
    readJob: async () => ({ parsed: { headline: "h", focusGid: "a", focusWhy: "w", notes: [], tasks: [{ gid: "a", bucket: "today", minutes: 30, why: "", agent: "full", agentWhat: "Agent" }] }, model: "m" }),
    claim: async () => true,
    place: async () => ({}),
    dates: async () => ({}),
    ensureTag: async () => ({ gid: "tag-agent" }),
    tag: async () => ({}),
    uncomment: async () => ({})
  };
  const saturday = new Date("2026-12-05T08:00:00Z");
  assert.equal((await dp.runPlanTick({ deps, now: saturday, scope: "cron" })).changed, false);
  const early = new Date("2026-12-01T05:30:00Z"); // 06:30, brief not done
  const r1 = await dp.runPlanTick({ deps, now: early, scope: "cron", briefDoc: { day: TODAY, phase: "writing" } });
  assert.equal(r1.doc.phase, "idle");
  const r2 = await dp.runPlanTick({ deps, doc: r1.doc, now: early, scope: "cron", briefDoc: { day: TODAY, phase: "done", local: { calendar: [] } } });
  assert.equal(r2.doc.phase, "writing");
  assert.equal(started.length, 1);
  assert.match(started[0], /\[a\] \| Task a \| frist 2026-12-01 \(I DAG\)/);
  const r3 = await dp.runPlanTick({ deps, doc: r2.doc, now: new Date("2026-12-01T05:35:00Z"), scope: "page" });
  // A finished plan is written to Asana in the same request when there is time; otherwise the next tick continues.
  assert.equal(r3.doc.phase, "done");
  assert.ok(r3.doc.applied["tag:a"].ok);
  assert.equal(r3.doc.ledger.a.tagged, true, "the plan remembers the tags it set, so only those come off again");
  const page = await dp.runPlanTick({ deps, doc: { ...r1.doc }, now: early, scope: "page" });
  assert.equal(page.doc.phase, "idle", "the page never starts a plan");
});

test("the day plan never completes, deletes or renames a task, and Asana writes only touch the token owner's tasks", () => {
  const plan = fs.readFileSync(path.join(__dirname, "..", "server", "agents", "day-plan.js"), "utf8");
  const asana = fs.readFileSync(path.join(__dirname, "..", "server", "lib", "asana.js"), "utf8");
  const myTasksBlock = asana.slice(asana.indexOf("const MY_TASK_FIELDS"), asana.indexOf("// Workspace members whose name"));
  assert.doesNotMatch(plan, /completed:\s*true|"DELETE"|\bname:\s*item\.|notes:\s*item\./);
  assert.doesNotMatch(myTasksBlock, /completed:/);
  // The one delete: comments the token owner wrote that start with the plan's own prefix.
  assert.deepEqual(myTasksBlock.match(/"DELETE", `[^`]+`/g), ['"DELETE", `/stories/${story.gid}`']);
  assert.ok(myTasksBlock.includes('String(story?.created_by?.gid || "") === String(meGid) && String(story?.text || "").startsWith(start)'), "only the owner's own comments with the plan's prefix");
  for (const fn of ["placeMyTask", "setMyTaskDates", "tagMyTask", "commentOnMyTask", "removeMyTaskComments"]) {
    const body = myTasksBlock.slice(myTasksBlock.indexOf(`async function ${fn}`), myTasksBlock.indexOf("\n}\n", myTasksBlock.indexOf(`async function ${fn}`)));
    assert.match(body, /refuseNotMine\(task, meGid\)/, `${fn} checks the task is the owner's`);
  }
  assert.match(myTasksBlock, /for \(const key of \["due_on", "due_at", "start_on", "start_at"\]\)/, "only dates are ever set on a task");
});

test("Copenhagen's offset follows summer and winter time", () => {
  assert.equal(dp.offsetOn("2026-12-01"), "+01:00");
  assert.equal(dp.offsetOn("2026-07-01"), "+02:00");
  assert.equal(dp.workdayAfter("2026-12-04", 1), "2026-12-07");
});
