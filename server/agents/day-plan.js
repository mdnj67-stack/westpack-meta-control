// The day plan: an agent that goes through the user's own Asana My Tasks every weekday morning, after the morning
// brief, and arranges the day (2026-12-01, the user: "et system som får ai agent til at gennemgå min my tasks i asana
// og ligesom 'styrer' min dag noget strukturelt og organisatorisk. Derudover skal den også scanne om der er noget i min
// asana en ai agent kan lave og i så fald skal den sætte et tag på så jeg ved at der er en agent på opgaven").
//
// What it does, in this order:
//   1. reads every open task in My Tasks (and the calendar the computer sent the brief);
//   2. asks the strong model to put each task in a bucket (today / this week / later / waiting on others / looks done),
//      in order of importance, with an estimate of minutes, and to say whether an AI agent can do it;
//   3. lays today's tasks into the free time around meetings, lunch and the blocks already set (pure code, not the
//      model, so blocks never overlap);
//   4. writes it to Asana: each task into the section of its bucket, in the plan's order; time blocks for today; past
//      deadlines moved forward; the tag "🤖 Agent" on the tasks planned for today or the next days that an agent can
//      take (what it would do is shown in biblen, not written on the task).
//
// What it never does: complete, delete or rename a task, edit its description, move a deadline that has not passed,
// touch a task assigned to anyone else, or do the work itself. The tag means an agent can take the task when the user
// says so (Claude Code: "tag agent-opgaverne"); when an agent has done it, the task gets "🤖 Agent: tjek" and a comment
// with what was done, and the user ticks it off. This keeps the rule the Agents page was built on - agents watch and
// check, a person decides - while the user's own list is arranged for them, as asked.

const crypto = require("crypto");

const DAY_PLAN_VERSION = 1;
const TIME_ZONE = "Europe/Copenhagen";
const { AGENT_TAGS } = require("./agent-runs");

const AGENT_TAG = AGENT_TAGS.can.name;
const AGENT_DONE_TAG = AGENT_TAGS.done.name;
const AGENT_TAG_COLOR = AGENT_TAGS.can.color;
const AGENT_DONE_TAG_COLOR = AGENT_TAGS.done.color;
// A task an agent is queued on, working on, waiting with or done with is not the plan's to tag or untag.
const AGENT_STATE_TAGS = new Set(["queued", "working", "waiting", "done"].map((state) => AGENT_TAGS[state].name).concat(AGENT_TAGS.done.was));
// The buckets follow the sections the user already keeps in My Tasks (read 2026-12-01): "🔥 Today", "⏭️ Next (1–5
// dage)", "⚙️ Lang tid" and "📦Parkering". The plan never makes sections of its own. Any other section ("🧠 Idéer /
// Brainstorm", "To do: Julie") is the user's own and is locked: nothing in it is moved or dated; it is only looked at
// for work an agent could take. looks_done is a suggestion shown in biblen; such a task is not moved.
const BUCKETS = ["today", "next", "later", "parked", "looks_done"];
const MOVABLE = ["today", "next", "later", "parked"];
const BUCKET_LABELS = { today: "I dag", next: "Næste 1–5 dage", later: "Lang tid", parked: "Parkeret / venter", looks_done: "Ser færdig ud", locked: "Dine egne sektioner" };
const SECTION_MATCH = {
  today: /\b(today|i dag)\b/i,
  next: /\b(next|næste)\b|1\s*[–-]\s*5 dage|denne uge/i,
  later: /lang tid|\blater\b|senere/i,
  parked: /parkering|parkeret|venter|waiting|parked/i
};
// "🔥 Today\t" -> "Today": emoji, tabs and spacing do not decide which bucket a section is.
const sectionLabel = (name) => String(name || "").replace(/[^\p{L}\p{N}()–\-:/ ]/gu, " ").replace(/\s+/g, " ").trim();
const DEFAULT_SETTINGS = { applyToAsana: true, workdayStart: "08:00", workdayEnd: "16:00", lunchStart: "12:00", lunchEnd: "12:30" };
const START_FROM_MINUTES = 7 * 60 + 45; // the cron starts the plan once the brief is done, and at 07:45 at the latest
const LATEST_START_MINUTES = 10 * 60 + 30;
const STUCK_WRITING_MS = 25 * 60 * 1000;
const CLAIM_MS = 4 * 60 * 1000;
const APPLY_BUDGET_MS = 200 * 1000;
const MAX_ATTEMPTS = 2;
const LOG_LIMIT = 40;
const MIN_MINUTES = 5;
const MAX_MINUTES = 240;
const SLOT_STEP = 15;

// ---------------------------------------------------------------------------------------------
// Time

function zoned(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23"
  }).formatToParts(date).map((part) => [part.type, part.value]));
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday) + 1;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute), weekday };
}

function addDays(day, count) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function weekdayOf(day) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

function workdayAfter(day, count = 1) {
  let current = day;
  let left = count;
  while (left > 0) {
    current = addDays(current, 1);
    if (weekdayOf(current) <= 5) left -= 1;
  }
  return current;
}

function toMinutes(hhmm) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function toClock(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// Copenhagen's offset on a day ("+01:00" in winter, "+02:00" in summer), for time blocks Asana stores as instants.
function offsetOn(day) {
  const noonUtc = new Date(`${day}T12:00:00Z`);
  const hours = Math.round((zoned(noonUtc).minutes - 12 * 60) / 60);
  return `${hours >= 0 ? "+" : "-"}${String(Math.abs(hours)).padStart(2, "0")}:00`;
}

function instant(day, minutes) {
  return `${day}T${toClock(minutes)}:00${offsetOn(day)}`;
}

function clip(text, max) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function deadlineOf(task) {
  return task.dueOn || (task.dueAt ? zoned(new Date(task.dueAt)).day : "");
}

// A block already set on today (by the user, or an earlier plan): start and end in Copenhagen minutes.
function fixedBlockOf(task, today) {
  if (!task.startAt || !task.dueAt) return null;
  const start = zoned(new Date(task.startAt));
  const end = zoned(new Date(task.dueAt));
  if (start.day !== today || end.day !== today || end.minutes <= start.minutes) return null;
  return { start: start.minutes, end: end.minutes };
}

// ---------------------------------------------------------------------------------------------
// What the model is shown and asked

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "focusGid", "focusWhy", "tasks", "notes"],
  properties: {
    headline: { type: "string" },
    focusGid: { type: "string" },
    focusWhy: { type: "string" },
    tasks: {
      type: "array",
      maxItems: 400,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["gid", "bucket", "minutes", "why", "agent", "agentWhat"],
        properties: {
          gid: { type: "string" },
          bucket: { type: "string", enum: BUCKETS },
          minutes: { type: "integer" },
          why: { type: "string" },
          agent: { type: "string", enum: ["full", "partial", "none"] },
          agentWhat: { type: "string" }
        }
      }
    },
    notes: { type: "array", maxItems: 8, items: { type: "string" } }
  }
};

// What an agent here can do end to end, given the user's go, and what stays with the user. Written from what this
// app and the Claude sessions working in it actually do (CLAUDE.md); keep it in step when that changes.
const AGENT_CAN = [
  "Klaviyo email: write or rework an email from a brief or a proofreader's corrections; version a Danish email into the 14 other markets as Klaviyo drafts with QA, link checks and screenshots for SharePoint; write subject lines with the generator; run the email check. It never sends or schedules.",
  "Meta: read and analyse anything (status, ad fatigue and swap analysis, the EU budget pilot, landing pages, reach); write ad copy in every language; build ads PAUSED in Placeholder or straight into live ad sets, with the ads they replace paused in the same run. It never switches an ad on.",
  "Data and analysis: Navision new-customer counts and cohorts, Klaviyo, Meta, Search Console and survey analyses, reports, decks and memos.",
  "Customer survey: import mail replies and bounces into biblen, make the sales extract, prepare and send the next batch from wpsales.",
  "Asana and colleagues: draft a content request, a comment or a mail to a colleague or partner (MCB, Wexo, the content team) for the user to send; build an Asana project.",
  "Research: Meta, email and market questions, written up with sources."
];
const AGENT_CANNOT = [
  "switch ads on, send or schedule an email, approve anything, or choose between options where the user's taste decides (which subject line, which image)",
  "meetings, calls, conversations and anything physical",
  "work that is another person's to do (design, video, the webshop, Magento, tracking set-up) - only the message to them",
  "decide budgets or strategy - only prepare the numbers"
];

const HOUSE_RULES = [
  "Ads are built paused and the user switches them on. A budget goes down only when the results say so, never because of a date. DE, FR and IT are a deliberate market-entry investment.",
  "No discounts except the New Year clearance of discontinued items. Never double opt-in. Emails: avoid Friday sends; production time, not delivery time.",
  "Do not create work for colleagues; a task is the user's own action."
];

const DANISH_WEEKDAYS = ["", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"];

function taskLine(task, today, sections = []) {
  const due = deadlineOf(task);
  const bits = [`[${task.gid}]`, task.name];
  if (isLocked(task, sections)) bits.push("LÅST (brugerens egen sektion: vurder kun agent)");
  if (due) bits.push(`frist ${due}${due < today ? " (OVERSKREDET)" : due === today ? " (I DAG)" : ""}`);
  const block = fixedBlockOf(task, today);
  if (block) bits.push(`TIDSBLOK I DAG ${toClock(block.start)}-${toClock(block.end)}`);
  if (task.sectionName) bits.push(`sektion: ${sectionLabel(task.sectionName)}`);
  if (task.projects.length) bits.push(`projekt: ${task.projects.map((item) => item.name).join(", ")}`);
  if (task.parent) bits.push(`underopgave til: ${task.parent.name}`);
  if (task.tags.length) bits.push(`tags: ${task.tags.map((tag) => tag.name).join(", ")}`);
  bits.push(`oprettet ${task.createdAt.slice(0, 10)}, ændret ${task.modifiedAt.slice(0, 10)}`);
  const notes = clip(task.notes, 280);
  return `${bits.join(" | ")}${notes ? `\n    ${notes}` : ""}`;
}

function buildPlanInput({ tasks = [], today, now, calendar = [], brief = null, settings = DEFAULT_SETTINGS, sections = [] }) {
  const ck = zoned(now);
  const meetings = calendar.filter((event) => !event.allDay && String(event.start || "").slice(0, 10) === today);
  const mapped = bucketSections(sections);
  const nameOf = (bucket) => sectionLabel(sections.find((section) => section.gid === mapped[bucket])?.name || BUCKET_LABELS[bucket]);
  const lines = [
    `Today is ${DANISH_WEEKDAYS[ck.weekday]} ${today}, ${toClock(ck.minutes)} in Copenhagen. The working day runs ${settings.workdayStart}-${settings.workdayEnd} with lunch ${settings.lunchStart}-${settings.lunchEnd}.`,
    "",
    "You plan the working day of a marketing specialist at Westpack, a Danish B2B packaging company (jewellery boxes, carrier bags, shipping boxes) selling through 18 webshops. They run Meta ads and Klaviyo email in 13 languages and work from Asana. Below is every open task in their Asana My Tasks; each line starts with the task id in brackets.",
    "",
    `Their My Tasks has these sections, and your buckets map onto them: today = "${nameOf("today")}", next = "${nameOf("next")}" (the next 1-5 working days), later = "${nameOf("later")}" (longer term), parked = "${nameOf("parked")}" (parked: waiting on someone else, or deliberately not now). Tasks marked LÅST sit in the user's own sections (ideas, a colleague's list): give them bucket later; they are not moved - only judge whether an agent can take them.`,
    "",
    "Return every task, in order of priority: what matters most first. For each:",
    "- bucket: today, next, later, parked, or looks_done (the description, the dates or a newer task suggest it is already done or no longer relevant - the user decides; never without a reason you can name).",
    "- Tasks with a deadline today or a TIDSBLOK I DAG belong in today. Overdue tasks: today if they still matter now, otherwise the bucket they really belong in. Be realistic: today holds what fits in the free hours, and the most valuable work goes first. Old tasks without a deadline usually belong in later or parked, not today.",
    "- minutes: an honest estimate of the user's own time for it today (5-240). If an agent can do the work, count only the user's part (deciding, checking, sending).",
    "- why: one short Danish sentence on why it sits where it sits (deadline, value, dependency). No invented facts.",
    "- agent: full when an AI agent can do the whole task and hand it back for a check; partial only when the agent's part is most of the work (two thirds of the time or more) and the user must still decide, approve or send something; none otherwise. Drafting a reply, giving advice or 'helping' with a task that is really the user's or a colleague's work is none. A vague backlog note with no clear deliverable is none.",
    "- agentWhat: for full or partial, one Danish sentence saying concretely what the agent would do (and, for partial, what is left for the user). Empty for none.",
    "- focusGid + focusWhy: the one task today that creates the most value (Danish, one sentence). It must be in today.",
    "- headline: one Danish sentence on how the day looks.",
    "- notes: up to five short Danish observations worth the user's attention (duplicates, tasks that block each other, too much for one day). Empty if none.",
    "Plain Danish, no exclamation marks, no emojis.",
    "",
    "What an AI agent here can do (with the user's go):",
    ...AGENT_CAN.map((line) => `- ${line}`),
    "What it cannot do:",
    ...AGENT_CANNOT.map((line) => `- ${line}`),
    "",
    "The user's standing decisions:",
    ...HOUSE_RULES.map((rule) => `- ${rule}`),
    "",
    "# Today's calendar",
    meetings.length ? meetings.map((event) => `- ${String(event.start).slice(11, 16)}-${String(event.end).slice(11, 16)} ${event.subject}`).join("\n") : "No meetings today (or the calendar was not sent).",
    ""
  ];
  if (brief?.todos?.length) {
    lines.push("# This morning's brief said", ...brief.todos.map((todo) => `- ${todo.title} (${todo.urgency === "today" ? "i dag" : "denne uge"})`), "");
  }
  lines.push(`# My Tasks (${tasks.length} open)`, "", ...tasks.map((task) => taskLine(task, today, sections)));
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// From the model's answer to a plan the code stands behind

function finalizePlan(parsed = {}, tasks = [], { today, sections = [] }) {
  const byGid = new Map(tasks.map((task) => [task.gid, task]));
  const seen = new Set();
  const planned = [];
  let dropped = 0;
  for (const raw of Array.isArray(parsed.tasks) ? parsed.tasks : []) {
    const gid = String(raw?.gid || "").trim();
    const task = byGid.get(gid);
    if (!task || seen.has(gid)) {
      dropped += 1;
      continue;
    }
    seen.add(gid);
    let bucket = BUCKETS.includes(raw.bucket) ? raw.bucket : "later";
    const due = deadlineOf(task);
    // A deadline today, or a block already on today, keeps the task in today whatever the model said, unless it reads
    // as done or parked: today's deadline is the user's, and the plan does not move it. A task in one of the user's own
    // sections is never planned, only assessed for an agent.
    if ((due === today || fixedBlockOf(task, today)) && !["looks_done", "parked"].includes(bucket)) bucket = "today";
    if (isLocked(task, sections)) bucket = "locked";
    const minutes = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(Number(raw.minutes) || 30)));
    const agent = ["full", "partial"].includes(raw.agent) ? raw.agent : "none";
    planned.push({
      gid,
      bucket,
      minutes,
      why: clip(raw.why, 220),
      agent,
      agentWhat: agent === "none" ? "" : clip(raw.agentWhat, 320)
    });
  }
  const unplanned = tasks.filter((task) => !seen.has(task.gid)).map((task) => task.gid);
  const focus = planned.find((item) => item.gid === String(parsed.focusGid || "") && item.bucket === "today") || null;
  return {
    headline: clip(parsed.headline, 220),
    focus: focus ? { gid: focus.gid, why: clip(parsed.focusWhy, 300) } : null,
    notes: (Array.isArray(parsed.notes) ? parsed.notes : []).map((note) => clip(note, 260)).filter(Boolean).slice(0, 5),
    tasks: planned,
    unplanned,
    dropped
  };
}

// Today's tasks laid into the free time: meetings, lunch and blocks already set are fixed; the rest go in plan order
// into the first free stretch long enough, never before now. What does not fit stays today without a time.
function scheduleDay({ plan, tasks = [], today, now, calendar = [], settings = DEFAULT_SETTINGS }) {
  const byGid = new Map(tasks.map((task) => [task.gid, task]));
  const dayStart = toMinutes(settings.workdayStart) ?? 8 * 60;
  const dayEnd = toMinutes(settings.workdayEnd) ?? 16 * 60;
  const ck = zoned(now);
  const nowMinutes = ck.day === today ? Math.ceil(ck.minutes / SLOT_STEP) * SLOT_STEP : dayStart;
  const busy = [];
  const lunchStart = toMinutes(settings.lunchStart);
  const lunchEnd = toMinutes(settings.lunchEnd);
  if (lunchStart !== null && lunchEnd !== null && lunchEnd > lunchStart) busy.push({ start: lunchStart, end: lunchEnd, kind: "lunch" });
  for (const event of calendar) {
    if (event.allDay || String(event.start || "").slice(0, 10) !== today) continue;
    const start = toMinutes(String(event.start).slice(11, 16));
    const end = toMinutes(String(event.end).slice(11, 16));
    if (start !== null && end !== null && end > start) busy.push({ start, end, kind: "meeting", title: clip(event.subject, 120) });
  }
  const blocks = [];
  const todays = plan.tasks.filter((item) => item.bucket === "today");
  for (const item of todays) {
    const fixed = fixedBlockOf(byGid.get(item.gid) || {}, today);
    if (fixed) {
      busy.push({ ...fixed, kind: "task" });
      blocks.push({ gid: item.gid, start: toClock(fixed.start), end: toClock(fixed.end), fixed: true });
    }
  }
  const overflow = [];
  const free = (start, length) => !busy.some((slot) => start < slot.end && start + length > slot.start);
  for (const item of todays) {
    if (blocks.some((block) => block.gid === item.gid)) continue;
    let placed = null;
    for (let start = Math.max(dayStart, nowMinutes); start + item.minutes <= dayEnd; start += SLOT_STEP) {
      if (free(start, item.minutes)) {
        placed = start;
        break;
      }
    }
    if (placed === null) {
      overflow.push(item.gid);
      continue;
    }
    busy.push({ start: placed, end: placed + item.minutes, kind: "task" });
    blocks.push({ gid: item.gid, start: toClock(placed), end: toClock(placed + item.minutes), fixed: false });
  }
  blocks.sort((left, right) => left.start.localeCompare(right.start));
  const meetings = busy.filter((slot) => slot.kind !== "task").map((slot) => ({ ...slot, start: toClock(slot.start), end: toClock(slot.end) }));
  return { blocks, overflow, meetings };
}

// ---------------------------------------------------------------------------------------------
// From the plan to Asana writes (pure; applyWrites performs them)

function bucketSections(sections = []) {
  const map = {};
  for (const bucket of MOVABLE) {
    const match = sections.find((section) => SECTION_MATCH[bucket].test(sectionLabel(section.name)) && !Object.values(map).includes(section.gid));
    if (match) map[bucket] = match.gid;
  }
  return map;
}

// A task in a section that is not one of the four buckets sits where the user put it on purpose.
function isLocked(task, sections = []) {
  const buckets = new Set(Object.values(bucketSections(sections)));
  return Boolean(task.sectionGid) && !buckets.has(task.sectionGid);
}

// Moves that make a section hold `target` in that order, given what it holds now. A task that comes from another
// section always moves (it is not in this one yet); one already in place costs nothing.
function sectionMoves(current = [], target = []) {
  const sim = [...current];
  const moves = [];
  target.forEach((gid, index) => {
    const at = sim.indexOf(gid);
    const previous = index ? target[index - 1] : "";
    const inPlace = at >= 0 && (index === 0 ? at === 0 : sim.indexOf(previous) + 1 === at);
    if (inPlace) return;
    if (at >= 0) sim.splice(at, 1);
    if (index === 0) {
      moves.push({ task: gid, insertBefore: sim[0] || "", insertAfter: "" });
      sim.unshift(gid);
    } else {
      moves.push({ task: gid, insertBefore: "", insertAfter: previous });
      sim.splice(sim.indexOf(previous) + 1, 0, gid);
    }
  });
  return moves;
}

function dateWrite(item, task, { today, block }) {
  const due = deadlineOf(task);
  const overdue = Boolean(due) && due < today;
  if (item.bucket === "today") {
    if (block?.fixed) return null;
    if (block) {
      // A block changes the deadline's time of day, so it is set only where the deadline is today, past or absent.
      if (!due || due <= today) return { due_at: instant(today, toMinutes(block.end)), start_at: instant(today, toMinutes(block.start)) };
      if (task.dueOn) return { start_on: today };
      return null;
    }
    if (!due || overdue) return { due_on: today };
    return null;
  }
  if (!overdue) return null; // a deadline that has not passed is never moved
  if (item.bucket === "next") return { due_on: workdayAfter(today, 1) };
  if (item.bucket === "later") return { due_on: workdayAfter(today, 5) };
  return null;
}

// writes: [{ id, kind: "place" | "dates" | "tag" | "untag" | "uncomment", ... }] with stable ids, so an apply
// that stopped part-way continues where it left off.
function planWrites({ plan, schedule, tasks = [], sections = [], order = {}, today, tagGids = {}, ledger = {} }) {
  const byGid = new Map(tasks.map((task) => [task.gid, task]));
  const existing = bucketSections(sections);
  const writes = [];
  // 1. each bucket's tasks into the user's section for it, in plan order (today in time order: blocks first, then what
  // did not fit). A bucket with no section of the user's is left as it is; the plan makes no sections.
  const used = MOVABLE.filter((bucket) => existing[bucket] && plan.tasks.some((item) => item.bucket === bucket));
  const blockOf = new Map((schedule?.blocks || []).map((block) => [block.gid, block]));
  const destinationOf = new Map(plan.tasks.filter((item) => existing[item.bucket]).map((item) => [item.gid, existing[item.bucket]]));
  for (const bucket of used) {
    let items = plan.tasks.filter((item) => item.bucket === bucket);
    if (bucket === "today") {
      items = [...items].sort((left, right) => {
        const a = blockOf.get(left.gid);
        const b = blockOf.get(right.gid);
        if (a && b) return a.start.localeCompare(b.start);
        return a ? -1 : b ? 1 : 0;
      });
    }
    const sectionGid = existing[bucket];
    const plannedHere = new Set(items.map((item) => item.gid));
    // Tasks leaving for another bucket's section are left out of this one's order; tasks the model did not plan (and
    // ones it thinks are done) stay where they are, after the planned ones.
    const staying = (order[sectionGid] || []).filter((gid) => !destinationOf.has(gid) || destinationOf.get(gid) === sectionGid);
    const target = [...items.map((item) => item.gid), ...staying.filter((gid) => !plannedHere.has(gid))];
    for (const move of sectionMoves(staying, target)) {
      writes.push({ id: `place:${move.task}`, kind: "place", bucket, sectionGid, task: move.task, insertBefore: move.insertBefore, insertAfter: move.insertAfter });
    }
  }
  // 2. dates (never on a task in one of the user's own sections, nor one that looks done)
  for (const item of plan.tasks) {
    const task = byGid.get(item.gid);
    if (!task || !MOVABLE.includes(item.bucket)) continue;
    const data = dateWrite(item, task, { today, block: blockOf.get(item.gid) });
    if (data) writes.push({ id: `dates:${item.gid}`, kind: "dates", task: item.gid, data });
  }
  // 3. the agent tag: only on tasks an agent can take that are planned for today or the next days, so the tag means
  // "an agent can be on this now", not "an agent could do this some day" (the first run, 1/12, tagged 73 of 125). What
  // the agent would do is shown in biblen, not written on the task: comments on tasks in shared projects notify
  // colleagues. A tag this plan set comes off when the task no longer qualifies; one the user set stays.
  for (const item of plan.tasks) {
    const task = byGid.get(item.gid);
    if (!task) continue;
    const entry = ledgerEntry(ledger[item.gid]);
    const hasTag = task.tags.some((tag) => tag.name === AGENT_TAG || tag.name === AGENT_TAGS.can.was || (tagGids.agent && tag.gid === tagGids.agent));
    const hasDone = task.tags.some((tag) => AGENT_STATE_TAGS.has(tag.name) || (tagGids.done && tag.gid === tagGids.done));
    if (taggable(item)) {
      if (!hasTag && !hasDone) writes.push({ id: `tag:${item.gid}`, kind: "tag", task: item.gid });
    } else if (hasTag && entry.tagged) {
      writes.push({ id: `untag:${item.gid}`, kind: "untag", task: item.gid });
    }
    // The comments the first run wrote come off again.
    if (entry.commented) writes.push({ id: `uncomment:${item.gid}`, kind: "uncomment", task: item.gid });
  }
  return writes;
}

const TAG_BUCKETS = ["today", "next"];
const AGENT_COMMENT_PREFIX = "🤖 En agent kan";

function taggable(item) {
  return item.agent !== "none" && TAG_BUCKETS.includes(item.bucket);
}

// What the plan has done to a task before. Entries from the first run ({ day } only) were a tag and a comment.
function ledgerEntry(entry) {
  if (!entry) return { tagged: false, commented: false };
  if (!("tagged" in entry) && !("commented" in entry)) return { tagged: true, commented: true };
  return { tagged: Boolean(entry.tagged), commented: Boolean(entry.commented) };
}

// Performs the writes not yet done, in order, until the time budget is spent. deps: { place, dates, ensureTag, tag,
// uncomment }. A write that failed is not tried again in the same plan. Returns { applied, done }.
async function applyWrites({ deps, writes = [], applied = {}, tasks = [], meGid, workspaceGid, sections = [], now = Date.now, budgetMs = APPLY_BUDGET_MS }) {
  const started = now();
  const byGid = new Map(tasks.map((task) => [task.gid, task]));
  const sectionFor = bucketSections(sections);
  const tags = {};
  const result = { ...applied };
  for (const write of writes) {
    if (result[write.id]) continue;
    if (now() - started > budgetMs) return { applied: result, done: false };
    try {
      const task = byGid.get(write.task);
      if (!task || task.assigneeGid !== meGid) {
        result[write.id] = { ok: false, error: "not in your My Tasks" };
        continue;
      }
      if (write.kind === "place") {
        const sectionGid = write.sectionGid || sectionFor[write.bucket];
        if (!sectionGid) throw new Error("no section for the bucket");
        await deps.place({ task, meGid, sectionGid, insertBefore: write.insertBefore, insertAfter: write.insertAfter });
      } else if (write.kind === "dates") {
        await deps.dates({ task, meGid, data: write.data });
      } else if (write.kind === "tag" || write.kind === "untag") {
        if (!tags.agent) tags.agent = (await deps.ensureTag({ workspaceGid, name: AGENT_TAG, color: AGENT_TAG_COLOR })).gid;
        await deps.tag({ task, meGid, tagGid: tags.agent, remove: write.kind === "untag" });
      } else if (write.kind === "uncomment") {
        await deps.uncomment({ task, meGid, prefix: AGENT_COMMENT_PREFIX });
      }
      result[write.id] = { ok: true };
    } catch (error) {
      result[write.id] = { ok: false, error: clip(error?.message || error, 200) };
    }
  }
  return { applied: result, done: true };
}

// ---------------------------------------------------------------------------------------------
// The day's document and the tick

function emptyDoc(previous = null) {
  return {
    version: DAY_PLAN_VERSION,
    day: "",
    phase: "idle",
    job: null,
    attempts: 0,
    readAt: "",
    tasks: [],
    sections: [],
    order: {},
    listGid: "",
    workspaceGid: "",
    meGid: "",
    plan: null,
    schedule: null,
    writes: [],
    applied: {},
    error: "",
    settings: { ...DEFAULT_SETTINGS, ...(previous?.settings || {}) },
    ledger: previous?.ledger || {},
    log: previous?.log || []
  };
}

function rollOver(doc, today) {
  if (doc && doc.day === today) return doc;
  const next = emptyDoc(doc);
  next.day = today;
  return next;
}

function addLog(doc, now, event) {
  doc.log = [...(doc.log || []), { at: now.toISOString(), event: clip(event, 300) }].slice(-LOG_LIMIT);
}

async function startPlan({ deps, doc, now, briefDoc }) {
  const mine = await deps.readMyTasks();
  const calendar = briefDoc?.day === doc.day ? (briefDoc.local?.calendar || []) : [];
  const brief = briefDoc?.day === doc.day ? briefDoc.brief : null;
  const input = buildPlanInput({ tasks: mine.tasks, today: doc.day, now, calendar, brief, settings: doc.settings, sections: mine.sections });
  const job = await deps.startJob({ input, schemaName: "day_plan", schema: PLAN_SCHEMA });
  Object.assign(doc, {
    phase: "writing",
    job: { id: job.id, model: job.model, startedAt: now.toISOString(), claim: null },
    attempts: (doc.attempts || 0) + 1,
    readAt: now.toISOString(),
    calendar,
    tasks: mine.tasks,
    sections: mine.sections,
    order: mine.order,
    listGid: mine.listGid,
    workspaceGid: mine.workspaceGid,
    meGid: mine.me.gid,
    plan: null,
    schedule: null,
    writes: [],
    applied: {},
    error: ""
  });
  addLog(doc, now, `Læser ${mine.tasks.length} åbne opgaver i My Tasks og lægger dagen (${calendar.length} aftaler i kalenderen).`);
}

async function safeStart(args) {
  try {
    await startPlan(args);
  } catch (error) {
    args.doc.phase = "failed";
    args.doc.attempts = (args.doc.attempts || 0) + 1;
    args.doc.error = `Planen kunne ikke starte: ${clip(error?.message || error, 200)}`;
    addLog(args.doc, args.now, args.doc.error);
  }
}

// "pending", "failed", "busy", "lost" or "planned".
async function finishPlan({ deps, doc, now }) {
  const claim = doc.job?.claim;
  if (claim && now.getTime() - (Date.parse(claim.at) || 0) < CLAIM_MS) return "busy";
  const result = await deps.readJob(doc.job.id);
  if (result.pending) {
    if (now.getTime() - (Date.parse(doc.job.startedAt) || now.getTime()) > STUCK_WRITING_MS) {
      doc.phase = "failed";
      doc.error = "Modellen blev ikke færdig inden for 25 minutter.";
      addLog(doc, now, doc.error);
      return "failed";
    }
    return "pending";
  }
  if (result.failed) {
    doc.phase = "failed";
    doc.error = result.error || "Modellen fejlede.";
    addLog(doc, now, `Planlægningen fejlede: ${doc.error}`);
    return "failed";
  }
  if (deps.claim) {
    doc.job = { ...doc.job, claim: { id: crypto.randomBytes(6).toString("hex"), at: now.toISOString() } };
    if (!(await deps.claim(doc))) return "lost";
  }
  // The list may have changed while the model worked: read it again and plan only what is still open.
  const fresh = await deps.readMyTasks().catch(() => null);
  if (fresh) Object.assign(doc, { tasks: fresh.tasks, sections: fresh.sections, order: fresh.order });
  const plan = finalizePlan(result.parsed, doc.tasks, { today: doc.day, sections: doc.sections });
  const schedule = scheduleDay({ plan, tasks: doc.tasks, today: doc.day, now, calendar: doc.calendar || [], settings: doc.settings });
  plan.model = result.model || doc.job.model;
  plan.writtenAt = now.toISOString();
  doc.plan = plan;
  doc.schedule = schedule;
  doc.writes = doc.settings.applyToAsana ? planWrites({ plan, schedule, tasks: doc.tasks, sections: doc.sections, order: doc.order, today: doc.day, ledger: doc.ledger }) : [];
  doc.applied = {};
  doc.phase = doc.writes.length ? "applying" : "done";
  addLog(doc, now, `Dagen er lagt: ${plan.tasks.filter((item) => item.bucket === "today").length} i dag, ${schedule.blocks.length} med tid, ${plan.tasks.filter((item) => item.agent !== "none").length} en agent kan tage${doc.settings.applyToAsana ? `; ${doc.writes.length} ændringer til Asana` : "; Asana røres ikke (slået fra)"}.`);
  return "planned";
}

async function continueApplying({ deps, doc, now }) {
  const { applied, done } = await applyWrites({
    deps,
    writes: doc.writes,
    applied: doc.applied,
    tasks: doc.tasks,
    meGid: doc.meGid,
    workspaceGid: doc.workspaceGid,
    sections: doc.sections
  });
  doc.applied = applied;
  const failed = Object.values(applied).filter((entry) => entry && !entry.ok).length;
  const ledger = { ...(doc.ledger || {}) };
  for (const write of doc.writes) {
    if (!applied[write.id]?.ok || !["tag", "untag", "uncomment"].includes(write.kind)) continue;
    const entry = ledgerEntry(ledger[write.task]);
    if (write.kind === "tag") entry.tagged = true;
    if (write.kind === "untag") entry.tagged = false;
    if (write.kind === "uncomment") entry.commented = false;
    ledger[write.task] = { ...entry, day: doc.day };
  }
  doc.ledger = ledger;
  if (done) {
    doc.phase = "done";
    addLog(doc, now, `Asana er opdateret: ${Object.values(applied).filter((entry) => entry?.ok).length} ændringer${failed ? `, ${failed} fejlede` : ""}.`);
  }
}

// One step. scope: cron (weekdays, once the brief is done or from 07:45), manual ("Planlæg dagen igen"), page
// (following a plan being made or applied: starts nothing new). Returns { doc, changed }.
async function runPlanTick({ deps, doc: stored = null, briefDoc = null, now = new Date(), scope = "cron" }) {
  const ck = zoned(now);
  if (scope === "cron" && ck.weekday > 5) return { doc: stored, changed: false };
  const doc = rollOver(stored ? JSON.parse(JSON.stringify(stored)) : null, ck.day);
  let changed = !stored || stored.day !== doc.day;

  if (scope === "manual") {
    doc.phase = "idle";
    doc.attempts = 0;
  }
  if (doc.phase === "idle" && scope !== "page") {
    const briefDone = briefDoc?.day === doc.day && ["done", "failed"].includes(briefDoc.phase);
    const due = scope === "manual" || (ck.minutes <= LATEST_START_MINUTES && (briefDone || ck.minutes >= START_FROM_MINUTES) && ck.minutes >= 6 * 60);
    if (due) {
      await safeStart({ deps, doc, now, briefDoc });
      return { doc, changed: true };
    }
    return { doc, changed };
  }
  if (doc.phase === "writing" && doc.job?.id) {
    const outcome = await finishPlan({ deps, doc, now });
    if (outcome === "busy" || outcome === "lost") return { doc: stored, changed: false };
    if (outcome === "pending") return { doc, changed };
    changed = true;
  }
  if (doc.phase === "applying") {
    await continueApplying({ deps, doc, now });
    return { doc, changed: true };
  }
  if (doc.phase === "failed" && scope !== "page" && (doc.attempts || 0) < MAX_ATTEMPTS) {
    await safeStart({ deps, doc, now, briefDoc });
    return { doc, changed: true };
  }
  return { doc, changed };
}

// What the page is shown.
function describePlan(doc, now = new Date()) {
  const today = zoned(now).day;
  if (!doc || !doc.day) return { empty: true, today, phase: "idle", settings: { ...DEFAULT_SETTINGS } };
  const byGid = new Map((doc.tasks || []).map((task) => [task.gid, task]));
  const view = (item) => {
    const task = byGid.get(item.gid) || {};
    return { gid: item.gid, name: task.name || "", url: task.url || "", due: deadlineOf(task), bucket: item.bucket, minutes: item.minutes, why: item.why, agent: item.agent, agentWhat: item.agentWhat, tagged: (task.tags || []).some((tag) => tag.name === AGENT_TAG) };
  };
  const plan = doc.plan;
  const applied = Object.values(doc.applied || {});
  return {
    empty: false,
    today,
    day: doc.day,
    stale: doc.day !== today,
    phase: doc.phase,
    error: doc.error || "",
    readAt: doc.readAt || "",
    taskCount: (doc.tasks || []).length,
    job: doc.job ? { startedAt: doc.job.startedAt, model: doc.job.model } : null,
    plan: plan ? {
      headline: plan.headline,
      focus: plan.focus ? { ...view(plan.tasks.find((item) => item.gid === plan.focus.gid) || { gid: plan.focus.gid }), why: plan.focus.why } : null,
      notes: plan.notes,
      writtenAt: plan.writtenAt,
      model: plan.model,
      blocks: (doc.schedule?.blocks || []).map((block) => ({ ...block, ...view(plan.tasks.find((item) => item.gid === block.gid) || { gid: block.gid }) })),
      meetings: doc.schedule?.meetings || [],
      overflow: (doc.schedule?.overflow || []).map((gid) => view(plan.tasks.find((item) => item.gid === gid) || { gid })),
      buckets: Object.fromEntries([...BUCKETS, "locked"].map((bucket) => [bucket, plan.tasks.filter((item) => item.bucket === bucket).map(view)])),
      labels: { ...BUCKET_LABELS, ...Object.fromEntries(Object.entries(bucketSections(doc.sections || [])).map(([bucket, gid]) => [bucket, sectionLabel((doc.sections || []).find((section) => section.gid === gid)?.name)])) },
      agentTasks: plan.tasks.filter(taggable).map(view),
      agentLater: plan.tasks.filter((item) => item.agent !== "none" && !taggable(item) && item.bucket !== "looks_done").map(view),
      unplanned: (plan.unplanned || []).map((gid) => ({ gid, name: byGid.get(gid)?.name || "", url: byGid.get(gid)?.url || "" }))
    } : null,
    asana: {
      writes: (doc.writes || []).length,
      done: applied.filter((entry) => entry?.ok).length,
      failed: applied.filter((entry) => entry && !entry.ok).length
    },
    settings: doc.settings || { ...DEFAULT_SETTINGS },
    log: (doc.log || []).slice(-12)
  };
}

function sanitizeSettings(input = {}, current = DEFAULT_SETTINGS) {
  const next = { ...DEFAULT_SETTINGS, ...current };
  if ("applyToAsana" in input) next.applyToAsana = input.applyToAsana !== false;
  for (const key of ["workdayStart", "workdayEnd", "lunchStart", "lunchEnd"]) {
    if (key in input && toMinutes(input[key]) !== null) next[key] = toClock(toMinutes(input[key]));
  }
  if (toMinutes(next.workdayEnd) <= toMinutes(next.workdayStart)) next.workdayEnd = DEFAULT_SETTINGS.workdayEnd;
  return next;
}

module.exports = {
  AGENT_CAN,
  AGENT_DONE_TAG,
  AGENT_DONE_TAG_COLOR,
  AGENT_TAG,
  AGENT_TAG_COLOR,
  BUCKETS,
  BUCKET_LABELS,
  DEFAULT_SETTINGS,
  MOVABLE,
  PLAN_SCHEMA,
  applyWrites,
  bucketSections,
  isLocked,
  sectionLabel,
  buildPlanInput,
  dateWrite,
  describePlan,
  finalizePlan,
  instant,
  offsetOn,
  planWrites,
  rollOver,
  runPlanTick,
  sanitizeSettings,
  scheduleDay,
  sectionMoves,
  workdayAfter,
  zoned
};
