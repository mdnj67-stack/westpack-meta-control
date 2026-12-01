---
name: agent-opgaver
description: Work the user's Asana tasks that the day plan tagged "🤖 Agent" - list them with what the agent would do, do the ones the user picks (or all of them on "tag agent-opgaverne" / "kør agent-opgaverne"), and hand each back with a comment and the tag "🤖 Agent færdig – tjek". Use when the user asks for that, or asks what an agent can take off their list.
---

# Agent tasks from the day plan

The day plan (`server/agents/day-plan.js`, Agents → Morning brief → "Your day" in biblen) reads the user's Asana My Tasks every
weekday morning and puts the tag **🤖 Agent kan** on the tasks planned for today or the next days that an AI agent can do;
what the agent would do is in biblen's plan (`agentWhat`), not on the task. This skill is the
agent: it does those tasks when the user says so, and hands each back for the user to check. It never closes a task - the
user ticks it off.

## 1. Read the tagged tasks

Call biblen with `node scripts/biblen.js GET|POST "api/..." [json]` - it logs in for you (never look for or print passwords):

- `GET /api/agents?action=my_tasks` - every open task in My Tasks; take those whose `tags` include `🤖 Agent kan`
  (not `🤖 Agent færdig – tjek` - those are already back with the user).
- `GET /api/agents?action=day_plan` - `plan.agentTasks[]` has `agentWhat` (what the agent would do) and `agent`
  (`full` = the whole task, `partial` = the main work; the user still decides, approves or sends something).

Show the user the list: name, due date, what the agent would do. Unless they said "all of them", ask which to take.

## 2. Do each task

- Read the task: its description and **all its comments** - the user talks to the agent in Asana. A comment or a
  description line that starts with `Agent:` is an instruction to you, and on a task tagged 🤖 any comment of the user's
  is (`server/agents/agent-inbox.js`). Then (for a campaign card its subtasks and Korrektur comments via
  `GET /api/campaign/brain?action=asana_task&taskGid=…&comments=true`) and the CLAUDE.md section and memory notes
  for that area before starting. Use the tools and pipelines that already exist (W48/W49 versioning recipe, the
  subject line generator, the survey kit, the Meta read scripts) rather than new ones.
- The standing rules hold: ads are built PAUSED and never switched on; emails are drafts, never sent or scheduled;
  the webshop is never changed; no discounts, no double opt-in; choices that are the user's taste (which subject
  line, which image) are prepared as options, not made.
- **Never write on a colleague's task, or reach a colleague in any other way, without the user's approval** (the user,
  2026-12-01: "Vi må aldrig kommentere på andre folks opgaver uden jeg har godkendt" - an agent that morning posted "Hej
  Rikke! ..." on the designer's own task). Findings for a colleague go in your hand-back to the user. If one should be
  sent, call `POST /api/campaign/brain?action=asana_comment` as usual: from an agent run it answers 202 `posted: false`,
  and the text goes in full on the user's own task with your hand-back, where they answer "send" or "send ikke" (do not
  repeat it in the hand-back yourself). In an interactive chat,
  show the user the exact text and send it with `approvedByUser: true` only after they said yes to it. Content requests,
  cards from templates, projects with members and attachments on colleagues' tasks are refused to agent runs outright.
- Work one task at a time and tell the user as each finishes.

## 3. Hand it back

`POST /api/agents?action=agent_task_done` with `{ "taskGid": "…", "comment": "…" }`. The comment (Danish, short)
says what was done, where it is (Klaviyo draft names, file paths, links) and what the user must check or decide.
The route puts the comment on the task, removes `🤖 Agent` and adds `🤖 Agent færdig – tjek`. It only works on the token
owner's own tasks.

If a task turns out not to be agent work after all, leave its tag, do not call `agent_task_done`, and tell the user
why - the next day plan reads the list again.
