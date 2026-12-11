# westpack-meta-control — Campaign Studio notes

Internal Westpack marketing ops app (Meta ads + Klaviyo). This file captures facts about the
Campaign Studio / Campaign Brain subsystem discovered while taking the project over from a prior
AI (Codex/Codex CLI) session, so future sessions don't have to re-derive them. The autonomous
Content Agent that used to sit on top of it was decommissioned on 2026-10-30 (see below).

## Repo mechanics

- No `package.json`, no npm, no `node_modules` at the repo root — this is deliberate, not an
  oversight. Do not add one. Tests run directly with Node's built-in runner:
  `node --test tests/<file>.test.js`.
- Start the local server with `serve-local.ps1`; restart it after backend/api changes.
  `node smoke-local.js` is the local smoke test.
- `app.js` (~680KB) is a single monolithic front-end file. Campaign Studio's UI (drag/drop module
  canvas, carousel card builder, asset library, crop editor) lives inline in it — there is no
  separate front-end module for Campaign Studio.
- Many existing tests, especially UI-adjacent ones (e.g. `tests/campaign-email-editor-usability.test.js`,
  `tests/campaign-studio-draft-store.test.js`), are characterization tests: they `readFileSync`
  `app.js`/`styles.css` and `assert.match` literal regex patterns against the raw source, rather
  than calling exported functions. They catch string/pattern drift, not behavior — keep that in
  mind when a "passing test" is used as evidence a change is correct. Working copies are a mix of
  LF and CRLF files, so a multi-line pattern needs `\r?\n`.
- `tests/e2e/campaign-brain-ui.spec.js` (Playwright) is committed but not runnable from a fresh
  clone as-is: no `playwright` package and no `node_modules` exist at the repo root. The ad-hoc
  `tmp/playwright-runner/` sub-project has its own `package.json` and an installed `playwright`
  (Chromium, WebKit, Firefox). It is gitignored, so it is one `git clean` away from being lost —
  check whether it is there before assuming e2e QA has to be rebuilt. Its `content-agent-ui` spec
  is obsolete since the agent was removed; `studio-decommission-check.js` there is the current
  Campaign Studio check (one page load, Meta/Klaviyo/OpenAI blocked, Asana mocked).
- **Other Claude sessions commit in this same working tree. Never stage anything until you
  commit, and commit with explicit paths.** Their commit takes whatever is in the index. On
  2026-10-30 a `git rm` staged mid-change went out inside another session's unrelated commit,
  without the edits that made it safe: `agent-store.js` still required a deleted file, and
  Klaviyo push, Meta publish-ad, Canva, subscriber history, the campaign overview and the
  Campaign Studio API all returned 500 for about three minutes. Delete with plain `rm`, and use
  `git commit -m ... -- <paths>`, which commits exactly those paths whatever the index holds.
- **The cheapest check that a deploy did not break module loading** is an unauthenticated request:
  a route that loads answers 401 (or its own 405), one whose `require` chain is broken answers 500.
  No login, no quota.

## Campaign Studio architecture

Pipeline: Asana ingestion → assembly → plan → artifact pack → a person edits it in Campaign
Studio → (separately) Klaviyo draft / paused Meta ad. Key files:

- `server/campaign/object.js` — assembles the campaign object from Asana input.
- `server/campaign/brain.js` — plan/artifact prompts+schemas, email compilation entry point.
  Distinct from `api/campaign/brain.js` (the HTTP router that imports and dispatches to it, plus
  `object.js` and `meta-from-master.js`) — easy to confuse, same basename.
- `server/campaign/email-design.js` — server-side compiler (`renderPremiumCampaignEmail`) that
  enforces the locked header/footer/legal/preheader (`email-universal-content.js`) and the
  `westpack-campaign-master-v2` module contract (`email-module-library.js`).
- `server/campaign/meta-from-master.js`, `master-design-dna.js`, `meta-carousel-contract.js`,
  `meta-quality-director.js` — the "Meta from Master" carousel path: Design DNA extraction, UK-English
  5-card structural contract, separate visual Creative Director rubric (90 overall / 80 per-dimension).
  The Creative Director's score is the only quality score Campaign Studio still shows.
- `server/campaign/agent-store.js` — **not** the agent's store any more, despite the name. It is
  the shared persistence plumbing (`redisCommand`, `canUseLocalFile`, `acquireLocalLock` /
  `releaseLocalLock`, `getAgentStoreProfile`) for the Studio drafts, asset library, audit log,
  campaign learning, Canva and Klaviyo subscriber history stores: Redis when configured, an atomic
  local file in development, volatile memory otherwise. The name was kept because eight modules
  import it. Every caller of the local lock passes its own lock file.
- `server/campaign/email-asset-hosting.js` — the single Klaviyo image uploader, used by the
  `host_email_asset` route.

### The Content Agent was decommissioned (2026-10-30)

An autonomous worker picked campaigns up from Asana every hour (QStash schedule
`westpack-content-agent-hourly`), produced email/Meta/blog drafts and ran them through an AI
Quality Director before a person saw them. Over 60 jobs it admitted **one** to review (44
`quality_blocked`, median score 79 against a pass mark of 87); the main mechanical cause was that
campaign photographs were never hosted, so the reviewer kept reporting missing imagery that the
copy-only revision loop could not fix. Meanwhile the team's emails were being made by hand, with
an assistant, and they worked. The user decided to remove it.

Removed: the QStash schedule (deleted), `content-agent-worker.js`, `content-agent.js`,
`quality-agent.js`, `creative-production.js`, the `agent_*` actions on `/api/campaign/brain`, the
`CRON_SECRET` bypass that let the scheduler call that route without a session, the console and
Learning Studio panel that sat on top of Campaign Studio, about 3,000 lines of CSS for them, and
the scripts that operated the agent. `tests/content-agent-decommissioned.test.js` pins all of it.

What stays, and why:

- **Campaign Studio's manual path** — Asana Combo "Create campaign", Meta from Master, HTML
  Master, Manual Brief — is untouched. The console held the *only* button that opened the Studio
  workspace, and `.is-guided-intake:not(.is-manual-workspace-open) .klaviyo-studio-shell` hid the
  workspace until it was pressed; that rule and the toggle are gone, so Studio opens straight on
  its workspace. Removing the console without that rule leaves an empty page — the decommission
  test fails if it comes back.
- **`CONTENT_AGENT_MODEL` / `config.contentAgentModel`** — the subject line writers and editor
  run on it. Do not remove it with the agent.
- **Campaign learning** (`campaign-learning*.js`, `campaign_learning_*` actions) still records
  events from Studio saves and the Klaviyo campaign overview, but nothing reads them any more —
  the worker was the only consumer and the moderation UI lived in the console. Whether to remove
  it is an open decision for the user.
- `audit-log.js` keeps `job_rejected_restarted` in its allowed types so older entries still read.
- Redis still holds the agent's job history under `westpack:content-agent:state:v1` (and
  `:operator-controls`). It was left in place, not deleted; it is a candidate for freeing space
  while the Upstash plan is full.

### Campaign images must be hosted, not merely refreshed

Asana serves attachments from signed URLs that expire within hours, so anything that keeps one —
a saved Studio draft, an asset library record, a draft a human opens days later — ends up pointing
at a dead link. Campaign Studio copies each image into Klaviyo's permanent image library
(`host_email_asset`, which hands Klaviyo the URL via `import_from_url`, so the bytes never pass
through this process) before using it. A URL already on Klaviyo's CDN must pass through untouched;
re-importing it duplicates the library entry.

### A module the producer authored must reach the compiled email

`normalizeEmailSections` (`email-module-library.js`) drops any section whose headline is blank,
and caps the list at four. Both used to happen silently. The producer's schema requires a
`headline` string but an **empty string satisfies it**, so a model with nothing left to say
emits a fourth section that compilation then discards — the locked plan promises four modules and
three are compiled.

- `describeEmailSectionNormalization` returns `{ sections, dropped, authoredCount }`.
  `normalizeEmailSections` is a thin wrapper over it, so existing callers are unaffected.
- `compileCampaignEmailDraft` records `moduleSystem.authoredCount` and
  `moduleSystem.droppedSections` beside the compiled module list.
- The prompt block tells the producer that a blank headline destroys the module and that it should
  deliver fewer, stronger modules instead. The schema was deliberately **not** given a
  `minLength` on headline — the rest of this schema sticks to the subset the structured-output API
  is known to accept here (`enum`, `minItems`/`maxItems`, `additionalProperties: false`), and a
  rejected schema would fail every generation rather than one section.

### The operator's draft lives on the server, not only in their browser

Everything a human did to a campaign in Studio — module edits, carousel card drafts, the chosen
creative route, Meta targeting — used to live only in that operator's `localStorage`. Two people
could not work on the same campaign, an edit did not survive a change of machine, and a cleared
cache lost the work outright.

`server/campaign/studio-draft-store.js` keeps the operator's draft on the shared backends from
`agent-store.js`, one key per campaign rather than one blob for everything.
Keys are `westpack:campaign-studio:draft:v1:<campaignKey>` with a 90-day TTL, and a
draft above 4MB is refused with a message rather than half-written (rendered carousel cards can be
data URIs). API actions: `studio_draft_load`, `studio_draft_save`, `studio_draft_clear`.

The browser copy stays. It is written synchronously so an edit survives a reload instantly; the
server copy follows on a 2.5s debounce. On opening a campaign the local copy paints first and
`reconcileCampaignStudioDraftWithServer` then adopts the server copy **only if it is newer**, so
a colleague's more recent work wins and this operator's does not get clobbered. Clearing a draft
clears both copies and cancels any pending sync — otherwise the discarded draft would be adopted
back on the next open and read as though it had returned by itself.

Where the server copy cannot be written the UI says "Browser only" in the warning colour. That is
deliberate: the operator needs to know the work is one cleared cache from being gone while they
can still do something about it.

### The asset library is shared, and holds no image bytes

The library was IndexedDB (`westpack-campaign-asset-library`) with the image inlined in each
record's `imageUrl` as a data URI. Every cropped variant, generated environment shot and approved
source photograph was therefore private to one machine, and clearing site data destroyed it.

The fix is not a blob store. Image bytes go to **Klaviyo's image library** — the client calls
`host_email_asset` before saving, so the record carries a permanent CDN URL — and
`server/campaign/asset-library-store.js` holds metadata only. That keeps the whole library small
enough to move in one round trip, and the images end up somewhere a campaign email can use
directly. `normalizeRecord` **refuses** a record whose `imageUrl` is still a `data:` URI; that is
the backstop against putting binaries back where they came from.

- A save **merges by id** rather than replacing the library. Two operators add assets to the same
  campaign, and a wholesale replacement would silently delete a colleague's uploads.
- Hydration merges the shared library into the local one and **the local record wins on id**: an
  operator's own IndexedDB copy may hold an unhosted image the server does not have, and losing
  it to a merge would be worse than showing it only locally.
- A failed host keeps the asset on its data URI rather than dropping it. It stays browser-only,
  and `syncCampaignAssetRecordToServer` refuses to push it, so an unhosted asset can never reach
  the shared library.
- A failed read of the shared library still renders the operator's own assets.
- API: `asset_library_load` (GET), `asset_library_save`, `asset_library_delete`. There is no
  delete path in the UI today — assets are archived by flipping `approved` — but tag and approval
  changes do sync, or a colleague would keep seeing the asset as first saved.

### There is a record of what a human committed

`server/campaign/audit-log.js` is an append-only trail of the decisions a person made: which
campaign was pushed to Klaviyo, which paused ad was created in Meta, when a Studio draft was
saved, which Canva designs were created. Nothing else recorded what a human did, so "who sent
this email, and when" had no answer.

Recorded server-side at the moment the thing actually happens — `api/klaviyo/push-template-rollout.js`,
all three ad-creation paths in `api/meta/publish-ad.js` (single image, carousel, video), the
Canva Localizer's generate step and the Studio draft save in `api/campaign/brain.js`. Read it with `GET /api/campaign/brain?action=audit_log`
(optionally `&campaignKey=`), newest first.

Three properties that are deliberate:

- **A failed audit write never fails the action.** By the time `recordAuditEvent` runs, the
  template exists in Klaviyo or the ad exists in Meta. Throwing would tell the operator their
  handoff failed when it did not, so failures come back in the return value instead.
- **Bounded at 500 entries.** The whole log is read and written as one value, so it has to fit in
  a single round trip.
- **It is an activity trail, not an authenticated one.** The app sits behind a single shared
  password, so there is no per-person identity to record. Entries carry a self-declared `operator`
  label when the client supplies one and are honest in the module header about what that means.
  Real attribution needs per-user accounts, which this app does not have.

The client sends `campaignKey`/`campaignTitle` on both handoffs. Without them an entry records
that a template or ad was created but not which campaign it belonged to, which is most of the
question.

### Campaign Studio is live in production — check it, don't infer it

`.env.production` is a stale partial `vercel env pull` from April and does **not** list most of
the production keys. Do not read its absence as evidence that anything is unconfigured. The real
deployment (`https://project-4fcxa.vercel.app`, Vercel project `project-4fcxa`) has Asana and
Redis wired. `vercel env pull` returns "Encrypted" variables with their values but "Sensitive"
ones empty; `vercel env ls production` says which is which.

`GET /api/system/health` reports OpenAI, Meta, Asana and Klaviyo configuration, but nothing about
Redis. For the stores, read the `store` profile that `studio_draft_load`, `asset_library_load` and
`audit_log` each return.

A deploy is confirmed by calling a **new API action**, not by fetching a new server file over
HTTP. Server sources are served statically, but a newly added one can 404 long after the
function itself is live, so the file probe reports failure when the deploy has actually landed.
Deploys observed here took between one and five minutes to answer on the API.

## Agents — a menu group of its own (2026-10-30)

Asked for after the Content Agent was removed: "en helt ny ting i menuen omkring agenter der kan
hjælpe mig". The design rule, from the critique that ended the Content Agent: **agents here watch
and check; they never produce or change anything.** Their value is attention saved - a watchdog
that says "nothing needs you" is worth more than one more draft to read. Nothing under Agents
writes to Meta, Klaviyo or the stores; the only writes are a mute, in this app's own store, the
morning brief's to-dos in the user's own Asana My Tasks, and the day plan's order, dates and agent tag there
(both asked for by the user, both switchable on the page).

Files: `api/agents.js` (`?action=` dispatch), `server/agents/watchdog.js`,
`server/agents/email-check.js`, `src/agents.js`, the `agents-product-panel` in `index.html`, the
Agents section at the end of `design-system.css`. Data is in Blob (`agents/watchdog.json`,
`agents/email-checks.json`, via `historical-store.js`), never Redis. Agents is a **third
workspace** (`body[data-workspace="agents"]`): `setWorkspace` used to treat "not Meta" as Klaviyo,
which is no longer true - read `isKlaviyo`, not `!isMeta`. Tests: `tests/agents-*.test.js`.

### Watchdog

Vercel cron `7 * * * *` -> `GET /api/agents?action=watchdog_run`, accepted only with
`Authorization: Bearer $CRON_SECRET` (Vercel sends it; the `x-vercel-cron` header other routes
trust can be sent by anyone). Hourly: Meta ad account (payment status, spend cap, token), rejected
ads, Redis `PING`, nightly snapshot ages (Blob `HEAD` -> `last-modified`). Each morning (first run
after 05:00 UTC) and on "Run every check now": every landing page in a switched-on ad, and the 18
webshops (200 + `GTM-5QRXWTJ`). About 3-4 Graph calls an hour, `maxRetries: 0`.

- **Only ads someone switched on, in a delivering ad set and campaign.** The account holds 50+
  paused test ads with issues; without the filter the page is red forever.
- **Ask the store the way a phone does.** With a bare `Accept: text/html` and UTM parameters the
  store's Magento throws ("An error has happened during application run") and answers 500; a
  browser's Accept header gets 200. That one header made the first runs report 47 of 53 landing
  pages as down. It took an afternoon to find because it looked like a rate limit - check the
  request before blaming the server.
- Pages and shops are visited one at a time with a pause, and a failure gets a second look 20 s
  later; one that recovers is a note, not an alert.
- Landing page findings worth knowing (2026-10-30): **the store's blog redirects any URL with a
  query string to itself without it** (no variant keeps it), so every click on a blog-linked ad
  arrives without fbclid and UTM - 11 pages, 11 ads, grouped as one finding. **Except fbclid on its own**
  (2026-11-26, four blog pages): the cache layer removes it before the blog sees it, so a blog-linked ad with no URL
  parameters keeps its click ID - the UTM tags are what trigger the redirect. The same layer is why the old IT paths'
  301 keeps UTM but drops fbclid. Decided then: blog-linked conversion ads lose their UTM, awareness ads keep it. The IT
  `jewellery-boxes.html` 301 drops fbclid. AD07 Adventskalender links `eur_eu_eng//blog/...` (a
  double slash). Advice is always about the ad, never "fix the store".
- Items have a `key` and a `fingerprint`; a mute holds only while the fingerprint is unchanged.
  The rail count (`#agents-watchdog-count`) is unmuted alerts + warnings, read once after login.

### Email check

A Klaviyo template (any market) or pasted HTML. Instant checks first: absolute store links (must
use `{{ organization.url }}`), Asana/signed/data-URI images, missing alt, `<link>` stylesheets
(Klaviyo strips them), Gmail's 102 KB clip, unsubscribe, copy sharing a fragment with a Klaviyo tag
(Duplicate & translate skips it), standalone series names without `translate="no"`, Danish left in
a translated version, DE/FR/PT form of address, and the subject line house rules over the body.
Then a careful read on `CONTENT_AGENT_MODEL` (high, background job, ~60-90 s) against
`knowledge/westpack-site/README.md` (bundled via `includeFiles`) and the team's rules.

- **The house's approved wording must pass.** The first runs flagged the locked footer's FSC
  licence text, the approved "De første anbefalede frister ... falder allerede 10. december – og de
  er forskellige fra land til land" and "Levering inden jul kan ikke garanteres". The instant
  checks skip them; the review is told so and `finalizeReview` drops footer findings regardless.
- **"Not in the site facts" is should-fix, never must-fix** - the README is a summary of the site.
  Must-fix is for what the site contradicts, a broken rule, or a broken link.
- Every review finding must quote the email verbatim; a quote not in the text is dropped
  (`droppedUnverified`). The text is extracted with inline tags removed, not spaced - quote marks in
  `translate="no"` spans otherwise read as "' ja, Kevin '" and the model reports the spacing.
- Kevin emails are told apart: a playful call to action is not a finding.
- **Restart the local server after changing `server/agents/*`** - the second "fixed" review ran on
  the cached old module and looked exactly like the first.
- **`.vercelignore`'s bare `README.md` matches a README at any depth.** Until 2026-10-30 that kept
  `knowledge/westpack-site/README.md` out of the upload, so `includeFiles` bundled nothing and every
  production review ran on "(not available)" site facts, flagging true claims as unverifiable. It now has
  a `!` exception; any other README a function needs gets one too.

### Morning brief (2026-11-25)

Asked for on 24/11 after one to-do had been made by hand ("en agent der ... scanner min kalender, min asana, min
mail alt hvad der nu findes, måske også ting som er lidt urgent i systemet ... klar når jeg møder kl 8") and built on
25/11 ("Du skal bygge den agent som scanner det hele og opsnapper"). `server/agents/morning-brief.js` (all rules,
pure where possible), `brief*` actions in `api/agents.js`, the "Morning brief" view in `src/agents.js`, Blob
`agents/morning-brief.json` (private: it holds mail snippets). Tests: `tests/agents-morning-brief.test.js`.

- **A day is a small state machine** (`runBriefTick`, phases idle → collected → writing → done/failed), advanced by
  the cron `3,13,...,53 4-9 * * 1-5` → `GET ?action=brief_tick` (CRON_SECRET only), by the computer's POST and by the
  page. From 06:00 Copenhagen the cloud sources are read once; the brief is written when the computer sends the
  calendar and mail, or at 07:40 without them; a brief written without them is written again when they arrive.
  Weekdays only for the cron; "Run again now" (`brief_run`) works any day.
- **Cloud sources** (`collectCloud`): Asana (the user's own tasks due/late, campaign cards due from 7 days ago to 2
  ahead with open subtasks, comments since the last brief that mention the user or sit on the user's task, content
  requests without an assignee, creatives newly in Review/Done), Klaviyo DK (each card matched to its campaign by week
  number + a shared word, today's scheduled sends, sends since last brief from the subject line history with open/
  click index - an A/B test is one send), Meta (four calls, `maxRetries: 0`: last account day's spend vs the seven
  before, and ad fatigue with **exactly the Monday report's rules** from `scripts/meta-ad-status.js`, on incremental
  attribution), the watchdog's open findings, new survey answers.
- **Calendar and mail come from the user's PC**: `scripts/morning-brief-local.ps1` (Outlook COM, read-only) →
  `scripts/morning-brief-local.js` (logs in like smoke-local, `POST brief_local`, follows the writing). Task
  Scheduler "Westpack Morgenbrief - kalender og mail" (`scripts/register-morning-brief-task.ps1`): weekdays from
  06:00 every 20 min + at log-on, does nothing once today's is sent (`tmp/morning-brief/sent-<day>.txt`). The laptop
  sleeps at night, so the cloud part cannot wait for it. **HR/candidate mail and meetings are never sent** (regex on
  subject, body start and attachment names; counted only), private appointments go as "Privat aftale", newsletters
  are dropped by List-Unsubscribe/Precedence headers, attachments are never read. The user keeps a near-empty inbox
  (48 of a day's 49 mails were already in Deleted Items on 25/11), so mail is "what still sits in the inbox,
  unread/flagged/addressed to you"; a quiet mail section is normal. **Outlook started headless by COM sits in
  `ExchangeConnectionMode` 400 (cached, disconnected)** for ~10 s and reads only its stale cache, so the script waits
  for >= 500 and 30 s more. It never calls Send/Receive: that would also send what waits in the Outbox (on 25/11 a
  mail from 24/11 13:22 sat there unsubmitted).
- UI check against production: `tmp/playwright-runner/brief-check.js <dir>` (one page load, Meta blocked, clicks
  nothing that runs or changes anything). First production brief 25/11: 31 signals, 6 to-dos, 0 dropped, ~50 s.
- **The model arranges, it does not invent.** `CONTENT_AGENT_MODEL` on high as a background job writes `todos`
  (title, why, steps, urgency, `sourceIds`) and `fyi`; `finalizeBrief` drops any to-do whose ids are not real signals
  and takes links from the signals only. The prompt carries the user's standing decisions (never switch ads on,
  budgets follow numbers, DE/FR/IT are investments, six ads per ad set (eight in the EU conversion set) each a different concept, no discounts/DOI ...).
- **Asana, once each.** `createAsanaTask` (assignee "me" only). The `ledger` maps each signal id to the task made
  from it with the signal's fingerprint: made today → reused; still open → reused; closed and the signal unchanged →
  not made again; signal changed → made anew. The user's own Asana tasks are never made again (`inAsana`). Just
  before creating, open tasks touched since midnight with the same name are reused. Finishing a job takes a claim in
  the document (`deps.claim`, write + read back) so the cron and the page cannot both create. Due today, or "this
  week" on the source's own deadline / two working days. Notes end "Fra Morgenbriefen i biblen ...".

### Day plan (2026-12-01)

Asked for after the user's day was planned by hand into Asana: "Vil du sortere min my task's ... et system som får ai
agent til at gennemgå min my tasks i asana og ligesom 'styrer' min dag ... scanne om der er noget i min asana en ai agent
kan lave og i så fald skal den sætte et tag på". `server/agents/day-plan.js` (rules, pure where possible), the My Tasks
read and writes in `server/lib/asana.js` (`readMyTasks`, `placeMyTask`, `setMyTaskDates`, `ensureAsanaTag`, `tagMyTask`,
`commentOnMyTask`), `day_plan*` + `my_tasks` + `agent_task_done` in `api/agents.js`, "Your day" at the top of the Morning
brief view (`renderPlan` in `src/agents.js`), Blob `agents/day-plan.json`. Tests: `tests/agents-day-plan.test.js`.
The Claude side is the skill `.claude/skills/agent-opgaver/` ("tag agent-opgaverne").

- **It runs after the brief, in the same cron request** (`brief_tick` then `tickPlan`): once the brief is done, or from
  07:45, until 10:30, weekdays; "Plan the day" runs it at once. The model (`CONTENT_AGENT_MODEL`, high, background job)
  gets every open task (name, deadline, section, project, notes start) and the brief's calendar and to-dos, and returns
  each task's bucket, order, minutes, why, and whether an agent can take it (`full` / `partial` / `none`, with what).
  `AGENT_CAN` / `AGENT_CANNOT` describe what agents here really do; keep them in step with this file.
- **It uses the user's own sections and makes none.** My Tasks (read 1/12, 125 open, 95 undated): "🔥 Today", "⏭️ Next
  (1–5 dage)", "⚙️ Lang tid", "📦Parkering" are the buckets today/next/later/parked (matched by name, emoji and tabs
  ignored). "🧠 Idéer / Brainstorm" and "To do: Julie" are **locked**: nothing in them is moved or dated, only tagged.
  "looks_done" is a suggestion in biblen; such a task is not moved.
- **Times are code, not model.** `scheduleDay` lays today's tasks in plan order into the free time from now, around the
  calendar, lunch and blocks already set (those stay exactly as they are). What does not fit stays today without a time.
- **Dates:** a deadline that has not passed is never moved. A time block (start_at/due_at) is set only on a task whose
  deadline is today, past or absent; a task pulled into today from a later deadline gets `start_on` = today and keeps it.
  Past deadlines move to the next workday (next) or a week on (later); parked and looks-done tasks keep theirs. No date is
  invented for an undated task outside today.
- **The tag means an agent can take it now.** "🤖 Agent" goes only on tasks planned for today or next that an agent can do
  (`full` or `partial`, where partial means most of the work); the rest of what an agent could do is listed in biblen
  untagged. The first run (1/12) tagged 73 of 125 and commented on each - in shared projects that notified colleagues - so
  the plan writes **no comments**: what the agent would do is shown in biblen, and the next run deleted the first run's
  comments (`removeMyTaskComments`: only the owner's own, starting "🤖 En agent kan"). The `ledger` remembers the tags the
  plan set; only those come off again, never one the user set. When a Claude session has done a task,
  `agent_task_done` comments, swaps to "🤖 Agent: tjek", and the user ticks it off. Nothing here completes, deletes, renames or edits a description;
  every write refuses a task whose assignee is not the token owner (a test reads the source for both).
- Writes have stable ids and continue on the next tick after the 200 s budget; a plan is written to Asana in the same
  request that finishes it when there is time. "Write the plan to my Asana" on the page switches all writes off.

### Kontrolrum - starting agents from biblen (2026-12-01)

Asked for the same day: "kan vi lave en knap i biblen som starter agenter ... en generel fane ... asana overlord", and on
the engine: "claude motoren er bedre fordi den har alt kontekst ... openai kender ikke alt som du gør og har ikke samme
adgang". So **biblen never runs an agent**: it is the queue and the screen. Agents -> **Kontrolrum** (first in the
group; view `control` in `src/agents.js`, panel `agents-control`) holds the PC agent's state, the runs, "Klar til en
agent" (the day plan's tagged tasks, Start / Start alle with an optional instruction), "Giv agenten en opgave" (free
text) and the day plan itself; the morning brief now only points there. `server/agents/agent-runs.js` (pure, shared with
the runner), `run_*` and `runner_*` actions in `api/agents.js`, Blob `agents/runs/<id>.json` + `agents/runs-index.json` +
`agents/runner.json` (heartbeat) + `agents/runs/<id>-cancel.json`. Tests: `tests/agents-control.test.js`.

- **The runner is on the user's PC**: `scripts/agent-runner.js`, started by Task Scheduler ("Westpack Kontrolrum -
  agent-runner", `scripts/register-agent-runner.ps1`: at log-on and every 15 min; a lock keeps one). It polls
  `runner_poll` every 15 s, claims the oldest queued run and runs `claude -p` in the repo - CLAUDE.md, memory, skills,
  Navision, Outlook, the local kits - with `--permission-mode auto` (never bypass), `--max-budget-usd` (25 by default)
  and `RUNNER_RULES` appended. A task run is the agent-opgaver skill on that one task. Progress (stream-json) goes to
  `runner_progress` every 5 s; logs in `tmp/agent-runner/`. One run at a time; 60 min cap; a run the runner stops
  reporting on is failed after 75 min. Asleep PC = runs wait in the queue. A runner stopped mid-run (restart, log-off,
  crash) queues its own runs again on its next start (`runner_orphans` / `runner_recover`), resuming the same
  conversation with a fixed text it signs with the PC key; a run recovered twice fails instead.
- **Taking a run over in a chat** (the user: "hvis noget lige pludselig udvikler sig, kan man så tage den over i en chat
  ... fra Asana opgaven?"). Every run is a Claude Code conversation on the PC; the VS Code extension's own URI handler
  opens one by id (`vscode://anthropic.claude-code/open?session=<id>`, read from the extension's `registerUriHandler`,
  path `/open`). The agent's Asana comments (question, failure, done) end with how to take over: **answer "tag over" on
  the task** (since 1/12, below). The inbox reads it, the run is let go of (`requestOpenChat`: stopped first if working,
  all 🤖 tags off, so a later comment does not restart it) and the runner on the PC that ran it opens the URI itself once
  the run is no longer running (`runner_poll` answers `open`, the runner reports `runner_opened`). The task is told only
  when that cannot happen now (runner offline: open on its next start, or `claude --resume <id>`). The Kontrolrum keeps
  its own button (`run_takeover`, `#tag-over/<run>`). The conversation id is `sessionId` (reported by the runner from
  Claude's first event) or the run id.
- **The user works in Asana, not in biblen** (the user, 1/12: "jeg vil gerne at vi nærmest udelader at skulle bruge
  biblen ... jeg gider ikke derind hver gang"). Everything a run needs from the user is answered on their own task:
  start (`Agent:`), answers, "send" / "send ikke" for proposed comments, "tag over". Biblen is the engine and the
  overview; a link to it in an agent's comment is a regression.
- **Questions:** Claude ends a turn with `[[spørgsmål]]{"text","options"}[[/spørgsmål]]`; the run shows "Venter på dig"
  with the options and a text box; the answer queues it again and the runner resumes the same conversation
  (`--session-id` = run id on the first turn, `--resume` with the latest session id after).
- **Only the user can start one.** Biblen has one shared password, so every start and answer is signed in the browser
  (WebCrypto HMAC-SHA256 over `signingText`) with a key only that browser (localStorage) and the PC
  (`~/.westpack-agent-runner/key`) hold; the runner verifies before Claude runs and fails the run otherwise. The server
  never sees the key. Setup copies it to the clipboard; the page has "Forbind denne browser".

- **Asana is the way in** (the user: "kunne være fedt hvis jeg kunne skrive/promte/skriver noter i opgaven i asana som
  den forstod"): `server/agents/agent-inbox.js`, scanned from `runner_poll` at most once a minute (`agents/inbox.json`).
  On the user's own tasks a comment starting `Agent:` (on a 🤖-tagged task any comment), a new task named `Agent: ...`, or
  a new/changed `Agent:` line in the description starts a run (kind `asana`, made only by the server; Asana vouches for
  the author, so no browser signature - `serverMade`). A run that waits posts its question as a comment ("🤖 Agenten
  spørger", numbered options) and the user's next comment answers it ("2" = option two); a failed one says so too. The
  agent's own comments always start with 🤖 and are never read as the user's. The first scan only sets the start point.
- **One state tag on the task at a time** (the user: "en forskel på om agenten lige er på den, men ikke arbejder på den
  kontra agenten arbejder specifikt på opgaven lige nu og agenten er færdig"): `runs.AGENT_TAGS` - 🤖 Agent kan (the
  plan's suggestion, purple), i kø (grey), arbejder (blue), venter på dig (orange), færdig – tjek (green). `saveRun(run,
  config)` sets the one for the run's status (`tagStateFor`; failed or stopped goes back to "kan") and takes the others
  off; gids cached in `agents/tags.json`. The first look-up renamed the old "🤖 Agent" and "🤖 Agent: tjek" so tagged
  tasks kept their tag. All five start with 🤖, so any comment on such a task reaches the agent.
- `scripts/biblen.js` is how agents call biblen (logs in itself). The first real run, before it existed, spent minutes
  reading environment variables for a password. In a run it also sends `x-westpack-agent-run: <run id>` (the runner
  sets `WESTPACK_AGENT_RUN`), which is how biblen tells an agent from the user.
- **Nothing reaches a colleague without the user's approval** (the user, 2026-12-01: "Vi må aldrig kommentere på andre
  folks opgaver uden jeg har godkendt"). That morning a run reviewing a video posted "Hej Rikke! ..." on the designer's
  own task although RUNNER_RULES already forbade it - so it is enforced in code, `server/agents/comment-approval.js`:
  `addAsanaTaskComment` refuses a task not assigned to the token owner (a colleague's, or a card assigned to no one)
  with code `needs_approval`. From an agent run the comment is kept as a proposal instead (202, `posted: false`, Blob
  `agents/comment-proposals.json`). Its "home" is the run's own task: the text goes there in full with the hand-back or
  question (`announceProposals`; a run that ends without either gets a comment of its own, `announceLeftovers`), and the
  user answers on that task - "send", "send ikke", "send 2", "send alle", or "send: <own text>" (`decisionOf` in
  agent-inbox.js; anything else still goes to the agent, and a new run's proposal to the same colleague's task replaces
  the old one). The task says what was sent. An agent's own `asana_comment` on the user's task is prefixed 🤖, so it can
  never write "send" as the user. The Kontrolrum shows the same proposals (Send / Send ikke, editable; refused to an
  agent run) - the only place for a run without a task. Content requests, cards from templates and project builds are
  refused to agent runs outright, and attachments only go on the user's own tasks. The inbox scan runs from the
  runner's poll, so "send" is read while the PC is on.
- **Tested end to end 1/12** against production with the runner in the foreground: unsigned start refused by the API;
  wrong key and tampered text refused by the runner before Claude starts; a start from the real page (WebCrypto signature)
  answered in 5 s; a question round answered by a click and resumed in the same conversation; Stop ended a run 6 s after
  the click; the real task "W49 Sidste chance: se tallene igen" ran 6 min, commented its findings on the task and swapped
  the tag to "🤖 Agent: tjek" without completing the task. Registering the Task Scheduler runner was refused by Claude's
  auto-mode classifier in that session; the user runs `scripts/register-agent-runner.ps1` themselves.

Candidates for the next agents, not built: Asana "Review" creative -> paused ad in Placeholder;
the Monday Meta status and ad-swap analysis (now local scripts mailed via Outlook) as in-app agents.

## Signup Lab - a menu group of its own (2026-10-30)

First asked for as "et separat ting ind i biblen omkring ... sign up forms, studio osv. særligt det der skal gøre
igennem et script så vi har noget styring på det" (6085382), then separated further the same day: "Det der er vigtigt
for mig er at jeg kan styre scriptet. At jeg kan se hvor mange subs der kommer ind. At jeg kan preview sign ups". So
the rail group is **Signup Lab** with exactly three views - **Control**, **Signups**, **Preview** - and an address of
its own: `#signup-lab`, `#signup-lab/signups`, `#signup-lab/preview` (read in `attachEvents` before `initializeApp`
opens the workspace; leaving the workspace takes the hash off). **Klaviyo's own forms are not the Lab's**: they are
Klaviyo email → **Signup forms** (`signup_forms` view, `src/klaviyo-signup-forms.js`, read-only), with the "Klaviyo's
script on the store" column. A **fourth workspace** (`body[data-workspace="signup"]`): `src/signup-lab.js`,
`api/signup/control.js` and `api/signup/track.js` (`?action=`), `server/signup/{control,store-check,klaviyo-forms,
klaviyo-reconcile,funnel-store}.js`, the `signup-product-panel` in `index.html`, the Signup Lab section at the end of
`design-system.css`. Tests: `tests/signup-control.test.js`.

- **The script on the stores reads what to run from here.** `GET /api/signup/control?action=config` is public, CORS
  `*`, edge-cached 30 s (`s-maxage=30, stale-while-revalidate=300`), and returns only on/off, the experience and the
  markets. The runtime gives it 2.5 s; no answer, a non-200 or anything but `v: 1` means `signup/core/markets.js`
  decides (`LIVE`, `CURRENT`), which keeps live **off**. A failed Blob read answers 503 for the same reason. The
  document is Blob `signup/control.json`, read from Blob alone (`readSignupControl`), never through the full Redis.
  **Measured 2026-10-30: a change reached what the stores are served in 15-34 s**, and the real script on a staging
  URL followed it (`tmp/playwright-runner/signup-control-e2e.js`: the production script on an intercepted store page,
  tracking and Klaviyo blocked). Control shows a "The stores are served ..." line under each switch, read the way a
  store reads it, and watches it after a change until it matches (`config.at` = the document's `updatedAt`).
- **Live and staging are set separately**, each with its own experience, so the next experience can be tested on
  staging while the current one runs live. Markets are switched per market for live.
- **`live.markets` is the wish, `live.reach` is where the stores run it.** The stores are told `reach` only
  (`publicConfig`). Live can only reach a store that carries the tag (`installedMarkets`, last store check), and every
  market in `reach` has had its Insert popup taken down. Without `reach`, a store that gained the tag while live was on
  would start the Lab beside its Insert popup - two popups. A store check that finds the tags moved shows
  `pendingReach` and "Bring live in line" (`{ type: "reach" }`). Only a change to live moves `reach`
  (`touchesLive`): a staging change never touches live or the popups. A live change re-reads the live stores first
  when the last check is over ten minutes old (`withFreshLiveCheck`).
- **The Insert popups.** Where the Lab runs, that market's live Insert popups are unpublished; where it stops, exactly
  the popups this page took down are published again (`insert.unpublished`). Popups someone else unpublished are never
  touched. A market whose popups cannot be read does not go live. **Popups that come back go up before the switch,
  popups that come down go down after it**: a minute with two popups loses nobody's signup, a minute with none would.
  Anything that reaches live visitors or Klaviyo is shown as a dry run (`dryRun: true`) and confirmed first.
- **A change carries the `updatedAt` the page saw (`expect`)**; one made on top of someone else's newer change is
  refused with 409 and the current state, never applied over it.
- **The store check** (`store_check`) fetches every store's own page, live and staging, with a browser's headers (see
  the watchdog's Magento lesson), for the tag (a `data-test` tag does not count) and for Klaviyo's `company_id` inline,
  plus the ids Tag Manager (GTM-5QRXWTJ) loads on every store. That makes the 26 Oct break visible per market: DK "Own
  account", EU "Own account, via Tag Manager", the other 16 "EU account only". Staging needs `SIGNUP_STAGING_AUTH`
  (`user:password`) in Vercel; without it the staging column says "Not checked". Set for production on 2026-10-30 at
  the user's word; a new env var only reaches the functions after a redeploy (`vercel redeploy <prod url>`).
- **Control also says how the script behaves** (`control.behaviour()`, read from `rules.js`: delays, phone card, never
  on/for, the close cool-downs) and holds the one install line with a Copy button.
- **Signups: live and test are never mixed.** Test signups land in the DK account too (TEST list `WUDjfX`), and the
  first version counted them as live DK submissions (7 submitted, 0 confirmed). The "Signup Lab Subscribed" event now
  names its list (`wp_signup_list`, `rules.buildCompletionEvent`); events without it are all test signups, because live
  had never run before it existed. Klaviyo is counted **per person, not per event** - one test signup wrote two
  events. Live reads each market's newsletter list, Staging & tests the TEST list; "On the list" is still subscribed
  with the Lab as source. The view opens on Staging & tests while live is off. Days are Danish days, and "Today" starts
  at midnight in Copenhagen (`since` is an instant, not a UTC date).
- **The funnel folds files as it reads** (`funnel-store.js`): a finished day into one daily file, and today's shards
  older than two minutes into a part file once there are 40 of them, so a busy live day is not thousands of Blob reads
  per page load. Records carry their shard name as `id`, so two reports folding the same shards cannot count one twice.
- **Preview** runs `signup/preview/frame.html` in a scaled device with native controls (experience, market, device,
  opens as, dry run or real to the TEST list) and a log of the visitor's steps from the frame's `postMessage`. It passes
  `track=` empty: a preview is never counted. The designers' own full-screen tool stays at `/signup/preview/`.
- History of changes lives in the document (100 entries). There is no per-person identity (shared password).
- Local checks: run a copy of `local-static-server.js` on another port if 4173 is someone else's, without
  `BLOB_READ_WRITE_TOKEN` (local file `data/signup-control.json`), and `tmp/playwright-runner/signup-lab-check.js`
  (all three views and Signup forms, desktop and phone, one page load each, staging changed and put back).

## Logo studio - the customer's logo pressed into the store's own product photos (2026-12-11)

Asked for as "et ægte logo studio som en seperat magento page ... vælge specifikke fx smykkeæsker fx boston ... se den i
en noget ala en 3d version ... skifte over til forskellige miljøbilleder. Det vigtige er jo at det et ting vi rent faktisk
kan producere", then "alle smykkeæske serierne ... De mest populære pose og det mest populære gaveæsker". The first
version was 3D (three.js, parametric boxes); the user: "De der 3[D] modeller skal være bedre, hvis ikke bare det skal lave
på produkt billeder" and "fyr den af ... wow". It is now the photo studio. `logo-studio/` (README in Danish), one line
on a Magento CMS page (`embed.js`; CORS header in `vercel.json`). Tests: `tests/logo-studio.test.js`. Not yet on a
store page. The 3D files (`scene.js`, `textures.js`, `vendor/`) are still in the folder and unused.

- **What can be produced comes from the store's own logo module.** Every product page carries
  `x-data="initLogoModule({...})"`: `printOptionsData` (placements OUTSIDE_LID / INSIDE_LID / FRONTSIDE / BACKSIDE, price
  per print), `productDefaults.clicheN` (print face `box_width`/`box_height`, `maxWidth`/`maxHeight`, `recWidth` in
  mm), `colorOptionsData` (the product's foils, per surface), `minClicheWidth`, `numFreePrints`, `tierPrices`.
  `tools/logo-studio/build-catalogue.js` copies it into `logo-studio/data/catalogue.json`. Velour boxes (Sofia,
  Baltimore) can only be printed inside the lid.
- **The photos: every packshot already carries a real foil demo print** ("I'm BOSTON", "Torino" ...) exactly where a
  customer's logo goes. `tools/logo-studio/measure-photos.js` refines rough face corners (read off a 5 % grid,
  `photo-corners.json`) to the pixel and writes `data/photos.json`. Fully automatic face detection was tried three ways
  (k-means faces, region growing from the print, silhouette corners) and failed on a third or more of the series -
  do not spend another afternoon on it; measure one reference per family by hand and refine.
- **In the browser** (`photo-engine.js`): the demo print is the face's off-colour pixels (median face colour,
  threshold from its spread, hysteresis), painted out by normalised convolution at three scales with the surface's own
  fine texture put back tile by tile; the demo print's brightness (p10/p50/p90) sets the customer's foil exposure.
  Chrome's `getImageData` returns colour already divided by alpha - a blurred holed image read that way IS the
  normalised convolution; dividing by alpha again left white ghost prints. `photo-stage.js` lays the print on with one
  CSS `matrix3d` as masked layers (foil gradient, the surface's light rectified under it, a glint), the stamp is a
  brass die + flash + sparks; "save image" warps a flat render through 16 x 16 affine triangles.
- **Photos come through `/api/logo-studio/photo`**: westpack.b-cdn.net sends no CORS header, so a page cannot read its
  pixels. Product photos only, fixed widths, public, edge-cached a year.
- **The store has no true product colour** (module surface colours are foil-preview values, swatches generic), so
  `tools/logo-studio/sample-colours.js` reads each colour off its packshot for the colour dots.
- **Every variant on its own photo, where one passes review** (2026-12-11): 331 of 691 variants in 29 of 32 families.
  `tools/logo-studio/photo-kit.js` (gallery / transfer / grid / refine / qa / merge) carries a reference's corners to the
  matching shot of each other variant, and `tools/logo-studio/families/<family>.json` holds each variant's status
  (ok / doubtful / skipped with a reason). **`merge` takes only ok entries.** It refuses a photo not named after its
  variant's sku, and a face or max that differs from the module print. Never use another colour's or size's photo.
  Measured and reviewed by agents (workflow `logo-studio-photos`). The reviewers threw out 200 entries, mostly for
  cleaning residue. `LOGO_STUDIO_ENGINE=<file>` makes `qa` render with another copy of the engine.
- **15 of the 23 original references were off by 2-18 %** (Rio 18.5 %, the bag 13.4 %, New York 12.1 %, Frankfurt
  9.8 %): the kit's self-check found them. Check a hand-measured face against a re-measure before trusting it.
- A variant without its own photo shows the same colour in another size, else the same size in another colour,
  labelled "Fotoet viser ...". Still without any photo: Copenhagen ECO, Paris, Baltimore.
- A sharper `cleanPhoto` (float normalised convolution instead of reading a blurred canvas back, enclosed islands filled,
  the foil's halo subtracted as a ring profile) was judged 49 better / 0 worse on a 72-photo regression set but is
  1.45x slower. It is not live yet (the regression set: the workflow's scratch `engine/regset.json`).
- The preflight never refuses a logo and never warns about a typed name (the studio's own typefaces). The site's
  words: one colour, no gradients, designers check every logo and send a digital proof before production.
- Bulk-buy listings and advent calendars are not offered (`rules.offered`). The Signup Lab excludes `/logo-studio`.
- Checked in Playwright with requests answered from disk (`logo-studio/`, the shared fonts) and the photo route
  answered from the CDN in the test: a local static server on the repo root was refused by the auto-mode classifier,
  and so was running a downloaded OpenCV.js.

## Test suite status

As of 2026-10-30, `node --test "tests/*.test.js"` (quoted so the shell does not expand the glob —
`node --test tests/` does not work) runs 873 tests: 866 pass and 7 fail, all seven in
`tests/meta-expansion-reach.test.js`. Those seven failed identically before the Content Agent was
removed and have not been investigated. The count drifts as tests are added — re-run the command
rather than trusting the number if it looks stale.

Git history before commit `d56f472` ("Sync full local project state to repo") was squashed on
import, so `git log` per-file is uninformative for chronology before then.

## Meta dashboard budget / objective split

Reworked 2026-09-04. The rule for this area: a campaign's objective group comes from
Meta's `objective` field and nothing else, and budget magnitudes are converted with a
deterministic per-currency exponent.

- `server/meta/budget-allocation.js` — the canonical module (CJS). Owns the
  objective→group table, `resolveObjectiveGroup`/`classifyCampaign`/`splitByCategory`,
  `resolveCurrencyMinorUnitDivisor`/`resolveBudgetNormalization`, `resolveDailyBudget`
  (including lifetime budgets) and `calculateBudgetAllocation`. `api/meta/account-snapshot.js`
  and the `server/meta/_snapshot-*.js` builders all import from here — there are no local
  copies of these functions any more.
- `src/meta-objectives.js` — ES-module mirror of the objective table for the browser.
  There is no bundler, so the table is duplicated by necessity;
  `tests/meta-objective-group-parity.test.js` parses both files and fails on any drift.
  Budget maths is deliberately absent from this file.
- Seven objective groups exist (`awareness`, `traffic`, `engagement`, `leads`,
  `conversion`, `app_promotion`, `unclassified`). Only three have a drill-down lens
  (`LENS_BY_OBJECTIVE_GROUP`); the rest appear in General and in the objective split only.
  The split renders only groups that have campaigns or budget, so the Westpack account
  (which uses solely `OUTCOME_AWARENESS`, `OUTCOME_SALES`, `OUTCOME_LEADS`) shows three rows.
- Two order constants, and they are not interchangeable. `OBJECTIVE_GROUP_ORDER` is the
  canonical set used for iteration, allocation totals and reconciliation (Meta funnel
  order). `OBJECTIVE_GROUP_DISPLAY_ORDER` is what gets rendered: awareness → conversion →
  leads → traffic → engagement → app_promotion → unclassified, because awareness and
  conversion are the pair the marketing team compares daily. The parity test asserts the
  two are permutations of each other, so a group can never render twice or vanish.

### Budget is always a 30-day month

The marketing department budgets monthly and treats a month as 30 days — "the budget is
200k" means 200,000 kr per 30 days. The dashboard follows that unit:

- Planned budget, both topline and per-objective, is **always** the 30-day figure
  (`totalMonthlyBudget` / `monthlyBudgetByGroup`), never rescaled to the selected range.
  An earlier version scaled it by `periodDays`, which produced numbers nobody could map
  onto how the team talks.
- Actual spend stays the real amount spent in the selected range — it is not rescaled,
  because it is a fact about money that left the account.
- The two therefore cover different windows, so comparison goes through a 30-day spend
  pace: `spend / periodDays * 30` versus the monthly budget (`pacePercentage`,
  `monthlySpendPace`). When the selected range is already 30 days the pace equals actual
  spend and `paceLabel` shortens accordingly.
- Because the windows differ, the UI must state both explicitly. That is the
  `meta-budget-window-strip` (Actual · selected range **vs** Planned · 30 days) plus the
  gold/green colour coding carried onto `.is-actual-card` / `.is-planned-card`. This is a
  correctness affordance, not decoration — do not collapse it into small print.
- `unclassified` is a sink, never a mapping target. Nothing may reclassify into it and it
  must never be folded into a real group — unmapped spend has to stay visible, and
  `buildQualityWarnings` reports its size.
- Budgets are **never** computed in the browser. The client renders
  `quality.budgetAllocation` from the server or shows a "Budget not synced" state. The old
  client-side estimator read raw `daily_budget` straight out of the static snapshot in
  `data/meta-live.js` (values are in øre there) and produced 100x figures.
- Lifetime budgets are spread across their flight, so campaigns need `start_time`/`stop_time`
  and ad sets need `start_time`/`end_time` (note the different field names) — both are in the
  fetch field lists in `_snapshot-fetchers.js`.
- `api/meta/account-snapshot.js` exposes `module.exports.__internals`
  (`buildGeneralSpendDistribution`, `buildLensStats`, `buildQualityWarnings`,
  `buildDashboardValidation`) purely so these can be unit tested without HTTP or Meta.
- Tests: `tests/meta-budget-allocation.test.js`, `tests/meta-objective-classification.test.js`,
  `tests/meta-objective-group-parity.test.js`, `tests/meta-spend-distribution.test.js`,
  `tests/meta-budget-stack-widths.test.js`, `tests/meta-objective-tone-coverage.test.js`.
  `src/ui.js` is ESM and the repo has no `package.json`, so Node cannot import it; the
  stack-width test lifts the real `buildStackSegments` source out of the file and evaluates
  it rather than copying the algorithm.
- Adding an objective group means: the table in both modules, a tone in `OBJECTIVE_TONES`
  (`src/ui.js`) and matching `.meta-budget-segment.tone-*` / `.meta-budget-row.tone-*` rules
  in `styles.css`. `tests/meta-objective-tone-coverage.test.js` enforces all four.
- Objective colours are `--tone-<group>-rgb` / `--tone-<group>-soft-rgb` tokens on `:root`,
  stored as space-separated channel triples so one value serves both the solid row fill
  and the semi-transparent mix-bar segment. Both rules must read the tokens and neither
  may hard-code a colour; the tone-coverage test enforces that too.

## EU budget pilot — when to turn the budget down (2026-11-18)

The user's rule: a budget goes down when the numbers say so, never because a date says so, and the judgement is
holistic, not one metric. `server/meta/budget-pilot.js` (pure rules) + `scripts/eu-budget-pilot.js` (four Graph calls,
read-only, `--backtest[=date]`, `--json`). It recommends; the user changes budgets in Ads Manager. Tests:
`tests/meta-budget-pilot.test.js`.

- **New customers decide, the leading signals decide how sure and how fast.** Requirement = the measured level below
  plus the step at break-even (2,670 kr, 50 % DB, 3.5 years), on incremental and 7-day click. Pressure = CPM (3 days vs
  the same weekdays a week earlier), click rate, buyers per click, frequency, 3-day pace (0-2 points each). Down when
  both measures are under; one under + 3 points; or under 10 % over + 5 points. Price alone never steps down.
- **Compare short windows with the same weekdays.** The first emergency brake read a B2B weekend as a collapse and
  fired on Sunday 15/11 in the backtest; it now needs -40 % against the same days a week earlier, confirmed by price
  or buyers.
- `EU_BUDGET_HISTORY` holds the levels; a live budget that differs is appended from the spend (closest level, not a
  band - a 25 % step sits inside any band). Add a real change to the history when it happens.

## Expansion reach — its own tab, its own rules

`server/meta/expansion-reach.js` + `renderExpansionView`/`renderOverviewExpansionReach`
(`src/ui.js`). The question is how many people the conversion campaigns reached for the
**first time**, which Meta has no field for. The only route is the cumulative curve: unique
reach from a fixed anchor to each month end, differenced. Every point costs a Graph call, so
this is a nightly snapshot (`?expansion=sync`, cron 03:10 UTC) and the browser only ever
reads it (`?expansion=status`, zero quota).

- **The Expansion sub-tab is not a lens.** `lens === "expansion"` hides the playbook, the
  hero panel and the range-driven "figures are not synced" state, because it reads whole
  calendar months from a stored snapshot and never touches the date picker. Two periods on
  one screen with nothing saying so is the defect this replaced.
- **A part month is never compared against a whole one.** The nightly job measures
  cumulative reach to the *same day of the previous month* (`buildLikeForLike`), so both
  sides cover the same elapsed days; cumulative spend comes back on the same call, so the
  cost per thousand is comparable too. Same rule as the new-customer month-to-date
  comparison. A baseline window with no delivery gets a label, never a percentage.
- **Markets come from `breakdowns=country`, not from campaign names.** One call returns
  every country for every month, so the split costs the same as the unbroken series.
  **Graph v25 rejects `country` in `fields` when it is also the breakdown** — the breakdown
  key comes back on its own. This failed the whole live sync once; `tests/meta-expansion-reach.test.js`
  pins the rule for every breakdown, not just this field. (Probes on v21 tolerated it, so
  probe against v25 — `GRAPH_BASE` in `server/lib/meta.js`.)
- **Country reach must never be summed.** Countries are deduplicated inside each country,
  not across them: measured 2026-09-16, the countries add to 960,654 against a deduplicated
  account figure of 940,699, so 2.1% of people were reached in more than one. The account
  figure stays authoritative and the gap is reported, never corrected for.
- **`Number(null)` is 0 and 0 is finite.** Every optional figure goes through
  `expansionMeasured`, because rendering a null as a measured zero says something the
  account never reported.
- **The campaign set is every campaign whose Meta `objective` resolves to the `conversion`
  group and that delivered in the rolling window** (`readConversionCampaigns`, via
  `resolveObjectiveGroup` in `budget-allocation.js`) — never names, never
  `attribution_setting`. It used to be "campaigns reporting `incrementality`"; on 2026-09-29
  Westpack moved Conv - 01/02/03 to standard attribution *inside the same campaigns*, Meta
  then reported them as `multiple`, and they silently dropped out of the set. An objective
  does not change when attribution does. `attribution_setting` is still carried per campaign
  as description only.
- **Results are read on Meta's incremental attribution for every campaign.** Every insights
  call that carries `actions`/`action_values` sends
  `action_attribution_windows=["incrementality"]`, and `actionEntryValue` reads each entry's
  `incrementality` key, falling back to `value` only when the key is absent (on-platform
  actions such as leads). `value` is the ad set's own setting and is wrong here. Reach,
  impressions and spend are unaffected. It is still Meta's model, not a lift test — the UI
  says "not a measured uplift".
- **The set still changes under the series** as campaigns enter and leave the window, which
  rewrites completed months. `collectRestatements` records both figures and the reason; the
  anchor also moves once the first delivering month rolls out of the window, which re-bases
  every figure. Snapshots carry `setDefinition: "conversion-objective"`; one without it (the
  old incrementality set) is never reused from cache, and the first sync after the switch
  logs a restatement whose reason names the definition change.
- Cold sync ≈ 24 Graph calls, warm ≈ 7. Rate limits are never retried here.
- **The snapshots live in Vercel Blob, not Redis, once `BLOB_READ_WRITE_TOKEN` is set**
  (`server/meta/historical-store.js`, private store, pathnames under `meta-snapshots/`).
  On 2026-10-21 the Upstash database hit its fixed plan limit and refused reads as well as
  writes, so the tab was blank for days while Meta had the figures. An empty Blob falls back
  to Redis once, and a failing Redis then reads as "no snapshot" rather than an error.

### Audience saturation leads the Expansion tab (2026-10-08)

The user wants Expansion to answer "how much of my audiences am I using up, and where does
the next krone still buy new people", across **every** campaign, as a hand on budget and
audience decisions. `server/meta/audience-saturation.js` builds one row per ad set,
grouped by the market in its targeting, and the tab renders it above the first-time-reach
series (which stays conversion-only and says so).

- **One insights call** at `level=adset` with `time_ranges` returns six ranges per ad set:
  for each of two 14-day periods ending yesterday, the period itself, lookback-start to
  period end, and lookback-start to the day before. New reach is the difference of the
  two cumulative figures (90-day lookback), so it is deduplicated by Meta, never summed.
  The whole sync is about nine Graph calls; it runs inside `?expansion=sync` (nightly, on
  its own try) and alone as `?saturation=sync`. `?expansion=status` returns it for free.
- **A broad ad set has no audience to use up.** Its delivery estimate is a country's
  population, not Westpack's market, so no share is computed and no estimate is fetched.
  Only ad sets with custom/lookalike audiences get `delivery_estimate` and a share.
- **Lookalike expansion and Advantage+ audience make the share approximate.** On
  2026-10-07 `LAL - FR/IT/DE` reached 2.3-3.3x their audience estimate in 14 days because
  `targeting_relaxation_types.lookalike = 1`. That is never read as "saturated"; the row
  says Meta is delivering beyond the audience. `LAL - EU` (expansion off) at 85% is.
- **A launch period is everyone-new by definition**, so the period after it always reads
  as a fall. On the first run that alone marked ten ad sets "saturating" after the
  2026-09-09 rebuild. A previous period counts as a launch when the ad set's reach before
  it was under half the period's own reach (`launchReachShare`) - zero alone failed once
  the windows moved a day past the rebuild. Against a launch only the level is judged.
- **"Reaches, does not convert"** needs 3x the account's own cost per new customer spent
  with none (about a 5% chance by Poisson if the ad set performed like the account), not a
  fixed amount. Awareness rows are judged on their 5-a-week frequency target instead.
- **Awareness is judged on repetition, not on new people.** The user's correction
  (2026-10-08): LAL - EU read "saturated" at 84% of its audience while each person saw
  the ads 1.6 times a week, against the 5-a-week target in
  `brand-awareness-needs-real-frequency`. Coverage plus a low new share is the plan for
  awareness. So an awareness ad set is `saturated` only when covered **and** at or past
  the frequency target; covered below it is `covered` ("Covered, room for frequency",
  with an estimate of the daily spend that would reach the target at today's cost per
  impression); and below the target a falling new share is never "saturating".
- **An objective review (2026-10-08) found the figures sound and the judgement weak**,
  and everything below was fixed in response. Keep it that way:
  - **The rules live in `src/saturation-rules.js`, one copy for server and browser.** It
    is a plain script (`module.exports` in Node, `globalThis.WestpackSaturationRules`
    from a classic `<script>` in index.html, loaded before app.js), so the browser can
    reclassify with exactly the server's rules when a viewer moves a threshold in "Adjust
    the rules". Overrides are per browser (localStorage) and never touch the snapshot.
  - **Frequency per week comes from real weeks** (two 7-day ranges per period in the
    same `time_ranges` call). The old "period frequency / 2" understated it whenever
    audiences rotate: on 2026-10-08 LAL - EU read 1.6 against a true 2.3, and Conv - 04
    3.1 against 4.9.
  - **The budget estimate is only shown where budget is the limit.** The ad set's
    `frequency_control_specs` cap is read (LAL ad sets: 5 per 7 days), and so is last
    week's spend against its own daily budget. LAL - EU spent 81% of its 400 kr., so
    more budget is not the lever there; the row says "Not budget" instead of a number.
  - **Cost rises are read net of the account's CPM change** between the same periods
    (one extra account-level call), so Q4 getting dearer is not read as saturation.
  - **Uncertainty is shown, not hidden**: Meta's audience size is a range and so is the
    share (reach / upper to reach / lower); a status that rests on a range straddling
    its line is tagged "uncertain"; new-customer counts carry a 95% Poisson interval and
    a cost per customer under five customers says "too few to price".
  - **The statuses are signals, not verdicts**, and the card says so. None of the
    thresholds has been validated against an outcome.
  - Meta's `delivery_estimate.daily_outcomes_curve` (spend -> reach) was probed as a
    marginal-return measure and came back as a single zero point on both ad sets tried.
    It is not used. Re-probe before building on it.
- **It is drawn as meters, not a table** (2026-10-08, at the user's request: "mere graf
  baseret ... hvad er det der gør at man fx er saturated"). Each rule that can set a status
  - new share, audience used, weekly frequency - is a meter with its threshold line drawn
  on it, and only the measure that tripped is coloured; the classifier returns that as
  `causes`. Status is never colour alone: each has a CSS shape (circle, triangle, square,
  diamond) and its label. The table stays behind "Show every figure as a table".
  `--wp-warning` is ΔE 1.4 from `--wp-danger` under deuteranopia, so chart fills use
  `--wp-chart-warning` (#c98a1b), validated with the dataviz palette script.
- Every status ships with its reasons, and the thresholds are printed under the table.
- **Only active ad sets are shown, and every active one is** (2026-10-13, the user's
  rule). The filter is `effective_status === "ACTIVE"` in the browser
  (`isActiveSaturationRow`), so a paused ad set or one in a paused campaign drops out;
  the snapshot still holds them. An active ad set under 1,000 people or 500 kr. is drawn
  in its market with the "Too little delivery" status rather than folded away. A
  market's spend is summed from the rows shown, never taken from the snapshot's
  `market.spend`, which includes paused ones; what was left out is counted in one line.
  An active ad set that delivered nothing in the period is not in the snapshot at all.
- `tests/browser-files-parse.test.js` runs `node --check` on app.js and src/*.js. The
  pattern-matching tests pass on a file that does not parse, and a parse error in the
  browser stops the app before even the login form shows.

What the live data showed on 2026-09-16, worth knowing before re-deriving it:

- IT, FR and DE delivered from January, ran **nothing from May to August**, and returned on
  9 September. Do not read two months of country data and conclude they are new markets.
- September 1–16: 780,874 first time at 125 kr/1,000, against 171,729 at 252 kr/1,000 over
  the same 16 days of August. The cheap new reach is real.
- But new customers per 1,000 newly reached is 0.04 in September against 0.23 in August, and
  IT contributed 0 new customers on 291k first-time reach. Reach and customers disagree —
  do not report the reach figure alone as a win.
- GB and DK have run all year and are saturating: DK is 761 kr/1,000 at 46% repeat and
  frequency 7.8.

## What the dashboard is allowed to claim

Reworked 2026-09-09. The standing rule for this dashboard, from the user: it must be
"100% korrekt", aimed at growth in the Meta setup, "super clean og ikke fyldt med alt
muligt fyld som ikke har interesse". Correctness outranks features, and removing a panel
is a legitimate deliverable. A missing number is acceptable where a wrong one is not.

Nine figures were wrong before this pass. Do not reintroduce any of them:

- **Reach can never be summed.** Meta deduplicates reach only inside the entity queried,
  so adding campaign reach counts anyone who saw two campaigns twice - on this account
  that inflated the awareness figure from roughly 6M to 12.2M. `fetchDeduplicatedReach`
  (`server/meta/_snapshot-fetchers.js`) asks at `level: "account"`, once for the whole
  account and once filtered to the awareness campaign ids, which is what Ads Manager shows
  for that selection. Frequency uses the same denominator. Where the deduplicated figure
  is missing the summed one is shown but explicitly labelled as a sum.
- **A rate over several campaigns is summed numerator over summed denominator.**
  `buildComparisonSeriesTotals` adds its accessor's output across campaigns, so feeding it
  a ratio plots the sum of the ratios. Use `buildDerivedSeriesTotals` for ROAS, CPM, CPL,
  CTR and frequency.
- **Percent change divides by the real baseline.** The zero and negative cases return
  before the division, so flooring the divisor at 1 guards nothing and silently flattens
  every metric whose baseline is below 1.
- **Change badges are computed once, on the server, from the two real windows.**
  `buildValueChange` (`api/meta/account-snapshot.js`) is the one rule for every badge;
  the browser renders them and computes none. `src/meta-dashboard-metrics.js` is imported
  by nothing.
- **Date ranges resolve in the ad account timezone** (`America/Los_Angeles`), via
  `resolveTodayInTimeZone`. The account is fetched before `buildDateScope` for this reason;
  do not move that call back.
- **Campaign status is Meta's `effective_status`**, mapped through
  `describeDeliveryStatus`. It was the literal string "Healthy" on every row.
- **Currency falls back to DKK everywhere**, matching the account and
  `budget-allocation.js`. A EUR fallback in the display path once meant kroner could print
  with a euro sign.
- **Every result is on one measurement basis** - see "One measurement basis" below. The
  incremental/standard lens split, the campaign-name tag and the "Meta returns the same
  figures for the incrementality window" warning are gone, and must not come back.
  Asking insights for `attribution_setting` still returns a row for every campaign that
  ever existed (configuration, not a result: 358 rows, 343 empty), so the handler drops
  rows with no spend, impressions, clicks or actions before anything reads them.
- **The data quality panel is visible on every lens**, including General. It used to sit
  inside the section the render hides there, so the first view people open was the one
  that never showed whether its own numbers could be trusted.

### One measurement basis: Meta's incremental attribution (2026-10-01)

Meta attributes a purchase under the attribution setting of the ad set that earned it.
This account has run incremental attribution, 7-day click + 1-day view, and 7-day click +
1-day view + 1-day engaged view side by side, and the mix changed on 2026-09-09 (rebuild
by market) and on 2026-09-29, when DE, FR and IT switched from incremental to standard
**inside the same campaigns** (each now has a paused incremental ad set and an active
standard one, Meta reports the campaign as `multiple`, and the "Inkremental" tag was
taken out of the names). Summing `value` across campaigns therefore added different
measurements together: new customers read +37% August to September where one method in
both months reads +9% (incrementality) or +20% (7-day click), on +72% spend.

- **Every insights query that reads results asks for
  `action_attribution_windows=["incrementality"]`**, and `server/meta/measurement-basis.js`
  normalises each row as it arrives: `value` becomes Meta's incremental figure and the ad
  set's own figure moves to `reported_value`. Every total, lens, comparison and the
  new-customer panel then read one method with no second code path. The team runs Meta on
  incremental attribution by choice, as the conservative reading.
- **Meta does return a separate incremental figure**:
  `{"value":"471","1d_view":"401","7d_click":"70","incrementality":"136"}` for
  Conv - 04 - EU - Standard in September. An earlier version ran two extra queries and read
  `value` from both, so it "verified" that the two were identical and printed that as a
  warning. That conclusion was wrong; do not re-derive it.
- **On-platform actions (`lead`, `onsite_conversion.lead_grouped`, link clicks) carry no
  incrementality key** - they happen on Meta - and keep their reported value. Purchases,
  revenue, add to cart and the New_customer/Existing_customer custom conversions all have
  it, daily and aggregated, back to at least October 2025.
- **One Conversion lens**: every campaign with a conversion objective. Its table shows each
  campaign's `attribution_setting` and "ROAS as reported" (`reported_roas_value`) so a
  figure in Ads Manager can be found here; reported figures are never added into a total.
- **The browser does not classify campaigns.** It used to re-classify by name and overwrite
  the server, so a lens's stat cards and its table could describe different campaigns.
- Expect Conv - 04 - EU's reported ROAS (~37) to sit far above its incremental ROAS (~9):
  85% of its reported purchases are 1-day view-through.

### The account was rebuilt on 2026-09-09

The Meta setup was restructured from product themes to markets. What the dashboard now
sees, and the two defects that surfaced with it:

- **Active conversion:** `Conv - 01 - DE`, `Conv - 02 - FR`, `Conv - 03 - IT` (named
  "... - Inkremental" until they switched to standard attribution on 2026-09-29) and
  `Conv - 04 - EU - Standard`. The old themed
  campaigns (Smykkekunde, Giftpackaging, Forsendelse) are paused but still carry spend in
  a 30-day window, so they stay in the lens.
- The incremental/standard classification that this section used to describe (name tags,
  their spelling, Meta's attribution setting deciding a lens) was removed on 2026-10-01 in
  favour of one measurement basis. See above.
- **`BA - LAL`** is the new active awareness campaign and carries its budget on four ad
  sets (`LAL - DE/FR/IT/EU`, 925 DKK each) rather than on the campaign. Ad-set budgets
  are picked up correctly; nothing needed changing there.
- **An ad-set breakdown may never replace a campaign total unless it reconciles.** Meta's
  campaign-level figure is authoritative and the breakdown is a convenience. BA - LAL
  spent 38,888 DKK while its four ad sets accounted for 22,753, so the old unconditional
  override understated awareness spend by 16,103 DKK, 16.3% of the lens, and pulled CPM
  down with it. The override now requires agreement within 1%; otherwise campaign totals
  stand and the panel says so. Campaigns carry `campaign_level_spend_value` from before
  any override so the reconciliation has a real other side - the previous check summed the
  already-overridden value and compared it against the ad-set total, the same number twice,
  and could never fire.
- **Whatever set of campaigns a lens shows, every figure in it must cover that same set.**
  The deduplicated reach query was keyed on active campaigns while the lens shows active
  or spent-in-period, so Reach described different campaigns from the Spend beside it.

Checked and correct after the rebuild: all objectives map with no unclassified spend, the
`New_customer` and `Existing_customer` conversions resolve to exactly one each, and the
dashboard's total spend now equals the account total to the krone.

### What each part of the Meta setup is for (2026-10-13)

The campaigns do different jobs, and each must be judged on its own job. Getting this wrong
produces a confident "biggest inefficiency on the account" verdict that the user has
explicitly rejected.

- **Conv - 04 - EU - Standard is the profit engine.** One broad English ad set across Europe,
  ~3,800 DKK/day from 13 Oct 2026, ~770 DKK per incremental new customer. This is where
  Westpack makes money, and it is judged on cost per new customer and marginal cost of each
  budget step (8-week windows; CPM-adjusted through Q4).
- **Conv - 01 DE, 02 FR, 03 IT are a deliberate market-entry investment**, in the local
  language, ~2,400 DKK/day each, ~4,000–7,000 DKK per incremental new customer. The user runs
  them knowing they are less efficient: "Det handler om at komme ind på markedet. En
  investering og forhåbentligt hopper de på." The EU campaign's profit funds them. Never
  recommend cutting or merging them on cost-per-customer grounds, and never compare them with
  the EU campaign as if they had the same job. Judge them as an investment instead: the trend
  in Magento first-time buyers per market (all channels, not only Meta-attributed), repeat
  purchases by customers acquired there, branded search per country, and the rolling 8-week
  trend in Meta cost per new customer — against a budget envelope and checkpoints agreed in
  advance. Repeat value by first-order market has never been measured; it is the number that
  decides whether the investment pays back.
- **BA - Reach (awareness, ~30% of spend) is a brand bet with no direct attribution.** It is
  judged on reach/frequency in the audience, branded search and blended cost per new customer,
  ideally via a pre-registered geo test — see `knowledge/meta-research/00-awareness-and-budget-split.md`.
  Ad set budget sharing is on, which moves up to 20% of DE/UK/EU awareness budget to FR/IT.

### One number per fact, and one place for it

The KPI strip and the stat cards beneath it described the same metrics and disagreed:
the incremental lens read 74 purchases in the strip and 78 in the card, at the same
time, because the strip summed the daily series while the cards summed the campaign
totals - and the series only carries days Meta returned a row for.

- **The strip exists only on General**, which has no stat row. On every other lens it
  was a strict subset of the cards below it, so it is gone. Two panels that never show
  the same figure cannot contradict each other, which is a stronger guarantee than
  getting the arithmetic to agree.
- **Headline figures come from campaign totals, never the daily series.** The series is
  for drawing shapes. `tests/meta-hero-stats-agreement.test.js` fails if either rule is
  broken.
- **Change badges compare completed days only, over equal windows.** On 2026-10-01 "This
  month" read spend as -84% "vs previous day": a few hours of today against all of
  yesterday. `resolveCompletedDayComparison` drops today from the current window and sizes
  the previous one to match; a range that is only today gets no badge.
- **Rolling presets end yesterday**, as Ads Manager's do (`buildPresetRange`). Only
  "Today" and "This month" include the day in progress, and pace on those uses finished
  days only - with none yet, there is no pace, rather than 0%.
- **One rule for badges** (`buildValueChange`): no badge for an undefined rate
  (`computeAggregateMetric` returns NaN, not 0, when the denominator is empty) or for
  zero against zero; "New" is neutral; spend is neutral. Reach and frequency carry no
  badge, because the only per-day reach is summed daily reach.
- **The previous window includes campaigns that have since been paused**
  (`buildPreviousOnlyCampaigns`). Without them a restructure read as growth. They feed
  comparisons only - never a table or a current total.
- **Today's new customers ride the strip's cache, not the finished days'.** Finished
  windows are cached for 3 hours because they barely change; today used to ride along in
  that cache, so the panel read 0 new customers under a strip reading 4. Both the window
  totals and the daily chart rows fetch anything that includes today separately, on the
  15-minute insights cache. `tests/meta-completed-day-comparison.test.js` and
  `tests/meta-acquisition-window-totals.test.js` pin it.

### Reaching Meta, and saying so when it fails

- `fetchWithTimeout` throws **"Request timed out after 30000ms"** - "timed out", with a
  space. The transient-error list tested for `timeout` and so never matched the one
  error this code raises itself, meaning a single slow call failed the whole snapshot
  with no retry at all. `isMetaTimeoutError` now covers both spellings.
- **The per-request limit is 30s**, not 15s. The ad-set daily query measured 15,009ms on
  this account and failed by nine milliseconds. The function has a 300s budget
  (`vercel.json`), so the per-request limit was the binding constraint, not the
  platform. A timeout gets two retries rather than four, because it has already spent
  its budget before it fails.
- **Any failure to reach Meta falls back to the last cached snapshot**, not just a rate
  limit, labelled with its age and with why the fresh read failed. Where nothing is
  cached the panels are **cleared before** the explanation is written - the failure
  state does not clear them by itself, so "Meta data could not be loaded" used to appear
  above a full set of undated figures.

### New customers is the first-class figure

New customers acquired is what the marketing department is measured on, so the dashboard
is arranged around it rather than treating it as one panel among many:

- The **new-customer panel comes first** in the General overview, above the budget split.
  Budget is the lever you pull once you know what acquisition is doing.
- **A period's new-customer figure is never a sum of days.** Meta's incremental figure is
  a model evaluated per query, so it does not add up: measured 2026-10-07, 1-6 October
  read 37 from the six daily account rows, 39 for the account asked as one period and 40
  from the campaigns asked as one period (September: 103 / 101 / 100). The panel and strip
  used to print the daily sum while the campaign tables printed the period figures, so
  the tables never added up to the headline. The rule now: **every period figure is the
  campaigns' own Meta figures for that period, summed** - the same basis as every table
  and every other total. `fetchCustomerAcquisitionWindowTotals` reads every window the
  panel, today and the strip's badges need in one `level=campaign` call with
  `time_ranges` (`listAcquisitionWindows` builds the list), split into a 3-hour cache for
  finished windows and the 15-minute cache for windows that include today.
  `indexWindowTotals` sums them per window. Without window rows the panel reports the
  figures as unavailable; there is no fallback to summing days.
  `tests/meta-acquisition-window-totals.test.js` pins this with the real October figures.
- The **KPI strip leads with new customers and cost per new customer** for the selected
  range: `customerAcquisition.newCustomers`, the campaign rows for the range, so the
  per-campaign tables add up to it exactly. Their badges compare the same finished days
  as Spend and ROAS beside them (`rangeComparison`, `buildAcquisitionRangeChange`), each
  side read as a window. Month to date against the same days last month lives in the
  panel, which names its window.
- The panel draws **new customers per day** with the previous period underneath, on a
  shared day-of-window scale. A count with a change badge cannot distinguish a month
  building steadily from one that died after the first week. The series comes from the
  account's daily rows (`fetchCustomerAcquisitionTrend`, `windowDailySeries`) and is
  **only** for drawing; the chart says under it that the days do not add up exactly to
  the period total.
- The Expansion tab's new customers cover **conversion campaigns only** and say so on the
  tile, because the Performance tab's figure counts every campaign and is always higher.
- Both **conversion tables carry New customers and Cost / new** per campaign, read from
  `new_customers_value` on the snapshot row rather than recomputed. Awareness and leads
  keep their own columns: those campaigns are not run against a customer count.
- A day Meta reported nothing for stays **absent from the series, never a zero** - the
  day-aligned overlay wants a gap, and a zero would claim Meta said there were no new
  customers that day.
- Where there is nothing honest to compare, there is **no badge**. On the first of the
  month, or on an account with no `New_customer` conversion, a "0.0% flat" would assert
  that nothing changed.

Panels deleted in this pass, with the user's agreement: Executive brief, Decision buckets,
Decision board and Signals (all four were computed every render and then hidden by the
render itself, and all four were generated advice prose over invented priority scores),
and the Recommended moves panel with its `api/openai/dashboard-agent.js` route. General
also lost its stat row, which restated the budget panel's totals and shares. On
2026-10-01 the Campaign pulse ("Scale", "Cut waste", "Stop bleed" over hand-weighted
scores) went the same way, and the Data quality panel was cut to trust state, data source,
spend reconciliation against the account total and warnings.

Verification here means checking against the live account, not against fixtures. Start the
server with `serve-local.ps1`, log in the way `smoke-local.js` does, and read
`/api/meta/account-snapshot?force=1&preset=last_30d`. **Restart the server after any
server-side change** - it holds the modules in Node's require cache. The account throttles
easily: a forced refresh makes about thirteen paginated Graph calls, and a handful of them
in one session will earn "There have been too many calls to this ad-account" for the rest
of it - which locks out the marketing team's own dashboard too, not just the test.

So budget those refreshes. Get one snapshot, save the JSON, and analyse the file rather
than refetching; poll `?health=1`, which costs a single call, rather than retrying the
snapshot; and never leave a retry loop running against the account unattended. A session
on 2026-09-09 spent the account's whole window this way and could not verify its own work
against live data as a result.

Rate limits are deliberately **not** retried inside a request (`isRetryableMetaError` in
`_snapshot-runtime.js`). They used to count as transient, so each throttled call was
retried four more times against a limit Meta measures in minutes to an hour: five calls'
worth of quota spent per failure, for nothing. Failing fast is also what lets the
stale-cache fallback serve the last good snapshot. Do not fold rate limits back into
`isTransientMetaError`'s retry path.

## The design system owns how this product looks

Reworked 2026-09-18, when the app stopped being one person's tool and started being rolled
out across the company. The standing rule for anything visual from here on: **there is one
source of truth, and it is `design-system.css`.**

### How the two stylesheets fit together

- `styles.css` (18k lines) is wrapped in `@layer wp-legacy { ... }`. `design-system.css` is
  **unlayered**, so every property it declares beats the legacy sheet regardless of how
  specific the legacy selector is. That is the whole mechanism: it is what let one palette
  and one set of primitives take over the app without rewriting the layout work.
  `index.html` must keep loading them in that order. `tests/design-system.test.js` fails if
  either half comes apart.
- Consequence to remember: an `!important` inside the layer still beats an unlayered
  `!important`, because layer order reverses for important declarations. There are about
  twenty of them and none currently conflicts, but that is where to look if an override
  mysteriously does not apply.
- The legacy `:root` block no longer holds colours. `--accent`, `--line`, `--surface`,
  `--muted` and the rest are **aliases** onto `--wp-*` tokens, so the hundreds of legacy
  rules that read them follow the system automatically.
- New styling goes in `design-system.css`. `styles.css` is edited only to delete something
  the system now owns, or to fix a layout rule with no home in the system.

### What the system is

Tokens (colour, type, space, radius, elevation, motion), then `.wp-*` components: button,
icon button, input/select/textarea, field, check, badge, status, delta, card, metric strip,
data table, pagination, toolbar, search, filter chip, tabs, segmented control, empty/error/
loading/partial states, alert, modal, drawer, menu, tooltip, chart container, and the app
shell. `design-system.html` renders all of it and loads **only** `design-system.css` — if
that page needs a rule from `styles.css`, the rule belongs in the system and has not moved
yet.

Decisions worth not re-litigating:

- **Brand is `#34453F`, used as an accent, not a theme.** It marks the primary action, the
  current page and the focus ring. The interface is otherwise neutral grey. The old cream
  and crimson identity is gone from both stylesheets and the test asserts it stays gone.
- **One typeface, IBM Plex Sans.** Space Grotesk was dropped; headings earn their place
  through size and weight. Numerals are tabular everywhere.
- **Radius collapses to 4/6/8/12px plus pills.** It was 26 distinct values.
- **Depth comes from borders and surface contrast**, not shadows. Shadows are only for
  things that genuinely float: menus, modals, drawers.
- **Metrics share one bordered strip divided by hairlines**, not a row of floating cards.
  `.stats-grid` / `.stat-card` are retargeted onto that.
- **Three dark panels, all deep green**: new customers, budget split, expansion reach. That
  is a hierarchy decision (new customers is the KPI the department is measured on), and
  `tests/meta-panel-contrast.test.js` enforces that a light-text panel keeps a dark
  background. Nothing else in the product is dark.
- **A previous "Premium dashboard pass"** — about 600 lines of id-scoped overrides under
  `#meta-product-panel` / `#dashboard-panel`, plus a 420px radial wash and a rainbow rule
  across the header — was deleted. Do not reintroduce a second design pass scoped to one
  screen; fix the component instead.

### Navigation: both platforms, always visible

The old header had a workspace toggle, so half the product (Klaviyo, or Meta) was invisible
unless you already knew it was there. The rail now lists **Meta ads** (Performance, Create &
manage ads) and **Klaviyo email** (Overview, Duplicate & translate, Template AI, Campaign
Studio) at the same time.

- Existing handlers are untouched. Each nav item carries `data-nav-workspace`, and a
  delegated listener registered **before** the per-button handlers sets the workspace first;
  otherwise `setWorkspace` re-applies the previously active Klaviyo view and undoes the click.
- Only the group matching `body[data-workspace]` may render as current, enforced in CSS so
  it cannot drift.
- **Template AI was orphaned**: `campaign_ai` was a valid view with no way to reach it. It is
  in the rail now.
- `syncKlaviyoNavigation` was missing `campaign_brain` from its supported list, so every
  render of the Klaviyo workspace reset the state to the overview while Campaign Studio was
  still on screen. Fixed in `src/klaviyo-dashboard-domain.js`.

### Page structure

Page header (title, one line of context, page actions) → toolbar (filters, one control
height) → content. `switchTab` writes both the title and the description from
`META_VIEW_COPY` in `src/ui.js`, and hides the dashboard toolbar on the ads screen, because a
date range that scopes nothing is worse than no filter. `.topbar-sub` was `display: none` in
the legacy sheet, so every screen had lost its one sentence of context; it is visible again.

The `#openai-status-pill` used to be the literal string "OpenAI ready", set in markup and
never updated — it claimed a working connection whatever the truth was. `renderSettings` now
writes the reported status into it.

### Verifying visual work

Log in for real. `startApp()` only runs once authenticated, so removing `auth-locked` from
the body gives you inert markup and every screenshot is a lie. Start the server with
`AUTH_PASSWORD` set in the environment (it takes precedence over the config file) and log in
through the form.

`tmp/playwright-runner/ds-review.js` screenshots every screen and viewport from **one** page
load — reloading per screenshot spends the marketing department's Meta quota, and this
session hit the rate limit doing exactly that. Re-read the rate-limit warning in "What the
dashboard is allowed to claim" before running anything against live.

## Canva Localizer — what Canva actually exposes

Added 2026-09-21. One campaign graphic becomes one Canva design per market, translated, named
`campaign_DE` and exported for email. Before changing anything here, read this section: most of
the design is forced by limits in Canva's API that are not obvious and are easy to "fix" by
building something that cannot work.

Verified against Canva's published OpenAPI spec (`https://www.canva.dev/sources/connect/api/latest/api.yml`,
api version `2024-06-18`). Re-download it rather than trusting this summary if the answer matters.

### The three limits that shape everything

- **There is no element or layer API in Canva Connect.** The only text the REST API can see is
  text a designer tagged as an *autofill data field*, using the **Data autofill** app inside the
  Canva editor. `GET /v1/designs/{id}/dataset` lists those fields. Untagged text is invisible and
  can never be overwritten — which is why brand names, logos and URLs are excluded by simply not
  tagging them, and why the "exclude from translation" requirement needed no enforcement
  mechanism. Tagging is a one-time job per master design.
- **The dataset returns field names and types only — never the current text.** `{"headline":
  {"type":"text"}}` is the whole answer. So the source text cannot be read from the design over
  the API. The operator types it once, and `server/canva/design-vision.js` can pre-fill it by
  running a vision model over a PNG export. That is OCR, it is labelled as OCR everywhere it
  surfaces, and `tests/canva-localizer-ui.test.js` fails if the label is removed.
- **Nothing exposes font size, text box geometry, line count or overflow.** "Reduce the headline
  from 42px to 38px" cannot be built on the Connect API at all. Fit is therefore controlled in
  the *translation* — every field carries a character budget derived from its source length, and
  the model is asked for a compact alternative it can fall back to — and then *observed* on the
  rendered result. The character flag is a prediction and says so; `inspect_fit` renders the
  generated design and reports what is actually on the page.

### Autofill is gated on Canva Enterprise

`POST /v1/autofills` — the only way to write text into a design over REST — requires the
connected user to be in a Canva Enterprise organisation. Paid plans get a limited development
trial only. Everything else works on Pro: OAuth, listing and reading designs, reading the
dataset, and exporting.

This is read from the account itself rather than assumed: `GET /v1/users/me/capabilities`
returns `autofill` when the plan allows it, it is stored with the tokens at connect time, and
`handleGenerate` refuses up front with that specific message. Do not replace that with a generic
error — the failure mode it prevents is an operator discovering the restriction as eighteen
identical 403s after tagging a design.

### Files

- `server/canva/connect-client.js` — the REST client. Rate limits (429) are deliberately **not**
  retried, same rule as the Meta snapshot path; 502/503/504 get two retries. Async jobs
  (autofill, export) poll with exponential backoff.
- `server/canva/token-store.js` — OAuth tokens on the usual three backends, reusing
  `agent-store.js`'s plumbing. Canva's refresh tokens are **single use and rotating**, so the
  refresh runs under a real lock and re-reads the store after acquiring it; a refresh Canva
  rejects clears the connection rather than leaving a dead pair that fails forever. It also
  holds the PKCE verifiers between the authorize redirect and the callback.
- `server/canva/localization.js` — the pure domain: markets, language grouping, character
  budgets, fit grading, job state. No I/O, and it carries most of the tests.
- `server/canva/localization-store.js` — jobs, one Redis key each rather than one blob, so two
  languages finishing at once cannot lose each other. Also the recurring-exclusion memory.
- `server/canva/translate-fields.js` — reuses the existing glossary and Westpack knowledge prompt
  blocks. One call per language covering all fields at once.
- `api/canva/oauth.js` — both halves of the OAuth flow on one URL, because Canva matches the
  registered redirect exactly. The callback does **not** require the dashboard session: the
  session cookie is `SameSite=Strict` and is not sent on the cross-site navigation back from
  canva.com, so the single-use server-side `state` is what protects it.
- `api/canva/localizer.js` — `?action=` dispatch. Every batch action persists after each target,
  catches per target, and stops at a 210s soft deadline reporting what is left; the client just
  calls again, so continuing and starting are the same request and there is no separate resume
  path to get wrong.
- `src/canva-localizer.js` + the `klaviyo-canva-localizer-panel` section in `index.html`.

### Rules that are load-bearing

- **`create_from_design`, never `update_design`.** The autofill API can edit a design in place;
  this feature must never do that, because the source is the operator's master. The route test
  asserts `update_design` appears nowhere in the API layer.
- **Markets that share a language are translated once.** UK, US and EU are all English: three
  designs, one translation. Three separate translations would also drift from each other.
- **A batch of eighteen is never one pass/fail.** `partial` is a real state, and a retry
  regenerates only the failures — regenerating the successes would leave orphaned duplicate
  designs in the shared Canva account.
- **A translation that returns no fields is a failure.** Marking it translated would send the
  Danish original into Canva under a German name and look like a success.
- Export links from Canva die after **24 hours**, and the UI says so.

### Setup this needs before it can do anything

`CANVA_CLIENT_ID` and `CANVA_CLIENT_SECRET` from a Canva developer app
(https://www.canva.com/developers/), with `https://project-4fcxa.vercel.app/api/canva/oauth`
registered as an authentication redirect URL and the four scopes granted (`design:meta:read`,
`design:content:read`, `design:content:write`, `profile:read`). `CANVA_REDIRECT_URI` is optional
and only needed if the app is reached on a host other than the registered one. Until those are
set the page says so plainly and every action is refused with the same message.

### The Apps SDK is the Phase 2, not the architecture

Canva's **Design Editing API** (Apps SDK) *does* expose full element read/write including font
size, position and colour — but only to code running inside the Canva editor as a Canva app. It
cannot be driven from this dashboard. It is the right way to add real font-fit correction later,
as a small Canva-side companion app that talks to this backend. Browser automation against the
Canva editor is not an option worth revisiting: the editor is a canvas application, so there is
no stable DOM, and it would fail by producing wrong artwork rather than an error.

## Subject line generator — Klaviyo email → Subject lines

Added 2026-10-27 at the user's request ("emnelinje generator i biblen" - "biblen" is this app, once
"Mads' bibel"). Choose a Danish template from the DK account (the same 20-template list Duplicate &
translate offers), read the brief the analysis makes of it, then write subject line + preheader pairs
from three layers. `api/klaviyo/subject-lines.js` (`?action=` status / analyse / generate / check /
history / bank / team / sync_history), `src/klaviyo-subject-lines.js`, `server/klaviyo/subject-line-*.js`.

### What Klaviyo exposes (verified against the live accounts 2026-10-27)

- Subject, preheader and sender label ("Ida/Jette/Louise fra Westpack") are on the **campaign
  message**: `GET /api/campaigns/?filter=...&include=campaign-messages`, `attributes.content.subject`
  / `preview_text` / `from_label` on revision 2024-10-15. 100 campaigns a page.
- ~7,050 sent subject lines across 18 accounts since September 2021 (DK 775, UK 747, NL/DE/EU ~520,
  most others ~420; CZ/HU/SK one each). **~500 A/B tests of a subject or preheader**, almost all in
  DK, UK, DE, NL and EU, and almost all from 2021–2023.
- `campaign-values-reports` cannot tell A/B arms apart (one row per campaign), allows at most **one
  year** per request ("Passed in timeframe is greater than 1 year") and throttles after two calls.
  Not used here.
- **Event aggregates can.** `metric-aggregates` grouped by `$message` (= campaign id, not message
  id) and `$variation` (= the A/B arm's message id; empty for a single send) gives Received/Opened/
  Clicked per arm. A third dimension `Bot Click` removes link scanners. Three calls per year per
  account. Klaviyo exposes **no** machine-open (Apple MPP) dimension - "Apple Privacy Open",
  "Machine Open" etc. are all refused.
- Listing every sent campaign with its messages is what a sync spends its time on, not the
  aggregates. The first production sync (2026-10-27) took two calls, 199 s and 181 s - and the second
  re-read every account although only the current year's figures were needed. So a sync now lists
  only campaigns `updated_at` since the last one (three days' overlap) and merges them over the
  stored rows; the full list is re-read once a week (`fullListAt`). Only the current year's
  aggregates are re-read (plus last year in January). The route starts no new market after 120 s.

### How the figures may be read

- Open rates are 55-70% because Apple Mail and Gmail's proxy open mail nobody read. Every send is
  scored as an **open index** against its own market's median in the ±45 days around it (1.00 =
  typical), never as a raw rate. Inside an A/B test the inflation hits both arms alike, so the
  difference is real: A/B tests are the strong evidence, judged by a two-proportion z-test (`klar`
  ≥ 1.96, `tendens` ≥ 1.28, else `uafgjort`). In DK 9 of 98 subject tests are clear; most lists of
  ~800 cannot separate two good lines.
- Klaviyo sends the winning arm on to the rest of the list, so a much larger arm mixes the test with
  a later send (`includesRemainder`). Shown on screen and in the prompt.
- Surface features (question, emoji, length, number) move DK's median open index by less than ±3%;
  a discount in the subject goes with a click index of 1.6. Correlation only, and labelled so.

### Three layers, and what each is allowed to claim

1. **History** - measured. Stored in Vercel Blob (`klaviyo-snapshots/subject-line-history.json`, via
   `server/meta/historical-store.js`), not Redis, which has been full since 2026-10-21.
2. **Pattern bank** - `knowledge/subject-lines/` (16 mechanisms, 11 campaign types). ~2,000 pairs
   **authored** for the bank (Danish-first), plus real lines other brands sent, **collected** from
   Really Good Emails within its robots.txt (category listings and sitemap email pages; `/api/` is
   disallowed and never touched), plus lines the team **imports** from its own inbox on the screen.
   None is measured, and every line says which kind it is. Retrieval gives real lines about half of
   each mechanism's slots. **Milled is not collected**: its robots.txt disallows ClaudeBot and AI
   agents by name, it 403s bots, and its archive is its product - the user asked to bypass it on
   2026-10-27 and was told no. Refresh: `tools/collect-rge.js`, `tools/tag-collected.js`, then
   `tools/build-bank.js` (see the README there).
3. **Rules** - `server/klaviyo/subject-line-rules.js`: the standing corrections (no eco claims, no
   free samples, production time not delivery, no single deadline date, no five stars, no watch boxes,
   never talk down) plus numbers/claims that must appear in the email itself. Written into the prompt
   *and* run over every candidate; a blocked candidate stays on screen, last, with the reason.
   Patterns use Unicode letter boundaries - `\b` treats æ/ø/å as non-letters.

### What wins for Westpack - the mechanism record (2026-10-27)

Westpack's own lines are tagged with the bank's mechanisms (`server/klaviyo/subject-line-mechanisms.js`,
tags in Blob `klaviyo-snapshots/subject-line-tags.json`, keyed by message id): every arm of every
subject/preheader A/B test in all markets (1,006 arms) and DK's sends. An A/B test whose two arms
used different mechanisms is a head-to-head - 258 in production. **The finding is that there is no
finding**, and three traps had to be closed to see it - do not reopen them:

- **A test translated into five markets is one experiment.** Per head-to-head "Konkret værdi" won
  54 of 87 (62%); per distinct test (`familyKey`) 20 of 34 - no pattern. Verdicts (`signal`) are a
  sign test on distinct tests only.
- **The model's tags are fuzzy.** One tagging said offer-led lines lose on opens (5 of 25 distinct
  tests, z = -3.0); a second tagging of the same lines said 8.5 of 24 (z = -1.4). Read from the
  words of the line (`buildOfferCheck`: %, rabat, spar, tilbud and their DE/NL/EN forms), an offer
  against no offer is **8.5 of 19 distinct tests on opens and 28 of 58 on clicks - no difference**.
  The tagger had called weak offer lines "tilbud" and strong ones "konkret værdi". This was briefly
  reported as a robust result on 2026-10-27 and then retracted.
- **DK sends outside tests** show flat open indexes (0.98-1.08) for every mechanism: Apple MPP.

So the writer is told about a mechanism only if its record is significant (none is), and otherwise
that the house's tests do not pick a mechanism; the offer check is told as is. Lists of a few
hundred simply cannot separate two decent lines - the value of the generator is range, quality and
the rules, and its own outcome record (below) is what will eventually say whether it helps.
Tagging runs at temperature 0. New lines are tagged by the nightly sync (200 a night);
`?action=tag_history` catches up in chunks of 600.

### The generator's own record

Copy, Save and "Use in Duplicate & translate" are recorded (`op: record_use`, team doc `used`).
`server/klaviyo/subject-line-outcomes.js` pairs each recorded line with a DK send from a day before
to sixty days after - same words (emoji ignored) or a near match (≥75% of the words, "edited before
sending") - so the screen and the writer's prompt can show how the generator's own lines did. The
first such pairs can only appear after a campaign written with it has been sent and synced.

### Simple out of the box (2026-10-27)

The user's standing direction for this screen: "pisse godt out of the box", simple, work on
functionality - not more analysis on screen. So:

- **One click.** Choosing a template reads the email and writes; there is no Analyse step. The
  brief lives in a closed "Brief and steering" panel below the lines (mechanisms, count, note,
  "Read the email again"). Restored work for a template shows at once instead of re-running.
- **The writer's three picks and an A/B pair come first** (`picks`/`abTest` in the schema,
  `resolvePicks` swaps a pick that breaks a rule for the next line that passes), then the rest as
  inbox rows. Default 12 lines; "Write new ones" adds more without repeats.
- **Quality over speed** (the user, 2026-10-27: "Jeg er ligeglad med hvor lang tid det tager hvis
  outputtet er derefter"). Writing used to reason on "low" for a 45 s click-to-lines; that is
  superseded by the pipeline below. Click to lines is now ~3 minutes, shown as stages with a clock.
- **Only real problems mark a line.** Length (42-60 characters) and a series name are notes on the
  line's detail (`NOTE`), not "check"; over 60 characters still warns.
- The statistics moved to the bank's last tab ("Statistics"); the bank opens on Westpack's sends.

### The writer knows the whole bank, not just what it is shown (2026-10-27)

The writer is shown 24 of the bank's 5,340 lines per run, so on its own a bigger bank changed
almost nothing. The user asked how the generator gets *all* of that knowledge. Two parts:

- **A playbook in every prompt.** `knowledge/subject-lines/playbook.json` (`tools/build-playbook.js`)
  is every line of each mechanism read by the strong model and distilled into 8 constructions: a
  formula with placeholders, why it is opened, when it fits, how it goes wrong, and 1-3 real lines
  that use it. `server/klaviyo/subject-line-playbook.js` puts the brief's three mechanisms in full
  and the other thirteen as one line of formulas (~20k characters). Measured on one brief, it adds
  a few seconds at most to writing; run-to-run variance is larger.
  - **No model-written example lines in it.** The first version had them; they copied library lines
    nearly word for word and invented facts ("kundeservice har åbent til 18"). A cited line must
    exist in the bank or it is dropped, and a pattern with none is dropped.
  - **The build refuses the fallback model.** At the app's 130 s timeout four mechanisms quietly fell
    back to gpt-4.1, which wrote "utbytte" and cited only lines written for the bank. The build
    allows 290 s and fails a mechanism answered by anything but `CONTENT_AGENT_MODEL`.
  - The strong model's lists sometimes run on in the last item (the rules pasted back in English,
    glued sentences, "*REMOVE*"). Items over 200 characters are dropped (`--tidy` reruns that alone).
- **The lines shown are the closest in meaning.** `server/klaviyo/subject-line-semantic.js`: every
  bank line has a text-embedding-3-small vector (256 dimensions, one signed byte each, 1.3 MB in
  `pattern-bank.vectors.bin`, ids in `.vectors.json`, built by `tools/build-embeddings.js` and
  bundled via `includeFiles` in `vercel.json`). Each run embeds the brief and the team's imported
  lines in one call (~0.3 s). Within each mechanism's slots lines rank by similarity plus a small
  bonus for the brief's campaign type, with a redundancy penalty against lines already chosen in
  any mechanism; "Write new ones" moves to the next lines in that order. Tag scoring is the fallback
  when the file is missing or stale, or the call fails; the response says which (`retrieval`).
  - **Series names stay out of the query.** "Monaco" and "Grand Prix" pulled in Formula 1 lines.
    Danish nouns are lower case, so a capitalised product is a name and is left out.
  - Rebuild order when the bank changes: `build-bank.js`, then `build-embeddings.js` (the vectors
    are checked against the bank's ids and ignored if they do not line up, and a test fails), then
    `build-playbook.js`.
- Tests: `tests/klaviyo-subject-line-knowledge.test.js`.

### Two writers, an editor, no ceiling (2026-10-28)

Chosen by a blind comparison on three live DK campaigns (W45 Lux, W46 Under luppen, W45 Grand
Prix), four pipelines with the same brief, email and evidence: A one writer on low (what shipped
before), B one writer on high, C two writers on medium (each shown different bank lines) and an
editor on high, D two writers on low and the editor. A judge on gpt-5.6 high ranked the four
under shuffled letters, twice per campaign, checking every claim against the email; a separate
blind human read agreed on the two campaigns it covered. Mean rank over eight judgements: **C 2.00**,
B 2.13, D 2.50, A 3.38. C won two campaigns outright and was never last on average; B won Lux (the
"117 gram / Oxford" angle) but came last on Grand Prix, where it and A left 3-5 lines breaking the
rules while both editor pipelines delivered twelve clean ones. The margin between C and B is small;
the margin over A is not. The scripts and results are not in the repo; rerun a comparison like it
before changing the pipeline again.

- **The writers and the editor run as OpenAI background jobs** (`background: true`,
  `startStructured`/`readStructured`), and the screen polls `?action=poll` every 4 s. The editor
  on high ran past 280 s in three of nine calls during the comparison, so inside one Vercel
  function (300 s) it failed a third of the time. A pending poll is two cheap reads from OpenAI;
  only a finished job reads the template and history to run the rules.
- Actions: `generate` starts the two writers and answers at once (`jobs`, `examples`); `poll` with
  `kind: "write"` returns the drafts, finalised and checked; `edit` starts the editor over them;
  `poll` with `kind: "edit"` returns the final set. Every request carries the brief, so no step
  depends on another having run on the same server instance.
- **No silent weaker model.** `requestStructured` takes `fallbackOnTimeout`; writing and editing pass
  false, so a slow strong model fails openly instead of handing over gpt-4.1 lines. Only an
  unavailable model moves on to the next one.
- The rules' verdict on each draft is recomputed on the server before the editor sees it; the
  editor is told a draft marked RULES must be fixed or dropped. If one writer fails the other's
  drafts still go to the editor. If the editor fails, the screen shows the drafts and says plainly
  that they are unedited.
- The judge does not know the sender label, so it flagged "Jette" as invented. DK's label really is
  "Jette fra Westpack" (`senderLabel`, the most common recent `from_label`). Give a future judge the
  sender.
- Tests: `tests/klaviyo-subject-line-quality.test.js`.

### Other decisions

- The analysis runs on the default model (`OPENAI_MODEL`, ~10 s); writing runs on
  `CONTENT_AGENT_MODEL` (gpt-5.6) - see above. The strong model ran past 130 s on the analysis
  alone, and the analysis was not part of the comparison.
- A full page load of the app also loads the Meta dashboard snapshot, so browser tests of this
  screen spend Meta quota too - test with one page load, or with fixtures injected into
  `__subjectLinesInternals.state` (see `tmp/playwright-runner/subject-lines-design.js`).
- "Read the email again" fetches the template fresh; writing reuses a 10-minute cache.
- "Preview in the other markets" (`?action=preview_markets`) translates just the pair into the 12
  other languages with the glossary, one call, ~5 s, and shows each against the iPhone cut. The
  rollout translates again with the whole email; this is a look before committing.
- The brief and suggestions for a template are kept in the browser (`localStorage`, last 10
  templates, try/catch) and restored when it is chosen again. Shared state stays on the server.
- Duplicate & translate shows the chosen subject line under its source picker, with a way back to
  the template name.
- Rationales and the analysis' evidence text get model-written ids (`[ab:…]`, `(pb-…)`, `rg-…`)
  replaced by what they point at, and a cited A/B test can be opened on the suggestion itself.
- A Klaviyo template has no subject line. Duplicate & translate used to translate the template's
  **name** as the subject. "Use in Duplicate & translate" sets `appState.klaviyoTemplateSubjectOverride`
  for that one template, so the rollout translates the chosen pair into every market.
- Read-only towards Klaviyo; the only POST is the metric-aggregates query.
- Tests: `tests/klaviyo-subject-line-{rules,history,bank,generator,knowledge,quality}.test.js`,
  `tests/klaviyo-subject-lines-ui.test.js`.

## Model JSON output can carry NUL characters

Added 2026-09-24, from an operator report that duplicating and translating a Klaviyo campaign
sometimes failed for some languages with **"null characters not allowed"**.

That message is Klaviyo's, passed through verbatim by `klaviyoRequest` (which surfaces
`errors[0].detail`). Klaviyo's API is Django/DRF, whose `ProhibitNullCharactersValidator`
rejects any string field containing U+0000, so one stray NUL fails the whole template create for
that market while the other languages go through.

The NUL comes from the model, not from Klaviyo and not from the source template. GPT-4.1 — the
default `OPENAI_MODEL` here — corrupts non-ASCII characters in structured JSON output on long
inputs: it emits `\u0000dc` where it meant `\u00dc`, so `JSON.parse` yields a NUL followed by
the two hex digits (openai/openai-go#664). Email templates are comfortably past the ~10KB where
this starts, and the languages that carry accented characters — DE, FR, ES, and Danish æ/ø/å —
are the ones exposed. English almost never trips it, which is why it looks intermittent.

- The repair runs on the **raw JSON text before parsing**, in `server/lib/model-json.js`
  (`repairModelJsonText` / `parseModelJson`). Stripping the NUL after parsing is not equivalent
  and is worse than the error: it leaves the hex digits as literal copy, so "Überraschung" ships
  as "dcberraschung" and nothing raises.
- It is wired into every place that parses model JSON: `api/openai/klaviyo-translate-template.js`
  (both the translate and the variant path), `api/openai/klaviyo-agent.js`,
  `api/openai/generate-ad-copy.js`, `server/campaign/brain.js` (which covers
  `api/campaign/brain.js`), and both Canva callers.
- `stripNullCharactersDeep` is the last guard inside `klaviyoRequest`
  (`api/klaviyo/push-template-rollout.js`), so a NUL from any other origin costs one character
  rather than the market's whole template.
- `tests/model-json-null-characters.test.js` pins the repair, the escaped-backslash edge case and
  the fact that every parse path and the Klaviyo write path are wired to it.

## What Duplicate & translate actually sends to the model

`extractHtmlSegments` (`server/lib/klaviyo-template-variant.js`) cuts the email into fragments:
the text between two tags, plus — since 2026-10-29 — the values of `alt`, `title` and
`aria-label`. Until then every alt text reached every market in Danish, and Outlook shows alt
text while images are blocked, which is its default for most senders. Writing an email for the
rollout means writing for these rules:

- **A fragment holding a Klaviyo tag (`{{`, `{%`) is skipped whole.** Fallback copy inside an
  `{% if %}` therefore needs its own element — `{% else %}<span>Dit navn</span>{% endif %}` — or
  it ships in Danish everywhere.
- **`translate="no"` (or `class="notranslate"`) protects an element and its attributes.** Use it
  on a series name that stands alone (a button, a column head): "Vienna" on its own has no
  context saying it is a product, and is Wien in German. The prompt also tells the model to keep
  city-named series names as written inside sentences.
- Attribute values go back escaped for their own quote character. `tests/klaviyo-translation-integrity.test.js`.
- **What ends a fragment after its last word is cut off before the model and put back unchanged** (2026-11-20): the
  hidden preheader's filler (`&#8199;&#847;` x 40 in our builders, stored by Klaviyo as raw U+2007 U+034F) and
  `&nbsp;&rarr;` after a link text. Sent with the preheader's words, a German dry run returned the filler as control
  characters and visible "9"s - in the inbox preview.
- **The model localises sentences about Danish.** "På dansk hedder insektet en guldsmed – samme ord som for en, der
  laver smykker" came back as "In het Nederlands heet het insect een libel – hetzelfde woord ..." (false). A
  `translate="no"` on the word made German print it twice (the model filled the word in before the protected span).
  What worked in eight languages is the Duplicate & translate brief: say the sentence must still say *in Danish*,
  translated (give "Auf Dänisch", "In het Deens"), keep the word there, and translate it normally everywhere else. A
  brief that only says "keep the word" put it in the headline too; one that says "keep 'In Danish'" left it in English.
- Danish "folie" stays "folie" in French (= madness) unless the brief says "marquage à chaud" - the FR store's own term.

## Campaign drafts from the app (2026-11-17)

`POST /api/klaviyo/push-template-rollout` with `mode: "campaign_draft"` (`server/klaviyo/campaign-draft.js`) makes one
email campaign **as a draft** in one account: audiences, sender, smart sending and tracking (UTM) copied from a
campaign the team already set up there (`sourceCampaignId`, e.g. the day's campaign), the subject given, and a
template assigned. It never sends or schedules - the user does that in Klaviyo ("hverken med send eller scheduling, det
gør jeg selv"), and `tests/klaviyo-campaign-draft.test.js` fails if the module gains a send job or a send time. A retry
reuses a draft of the same name. An empty reply-to (Klaviyo's UI default) is refused by the API, so the sender is
written in. `GET /api/klaviyo/templates?country=XX&campaigns=1` lists drafts and scheduled campaigns; `messageId` then
returns the template a message will send.

`mode: "render_template"` renders a template through Klaviyo's `template-render`, but that **leaves
`{{ organization.url }}` empty** (it renders only the context it is given), so it cannot test store links. Test a
market by comparing the message's own template copy with what was pushed and requesting each link on the account's
`?organization=1` URL.

## The reader's own name in foil, rendered at open (2026-11-20)

`GET /api/email/name-print` draws a name on one of the Logo studio's measured lids and answers a JPEG, so a campaign
email can show every reader their own company name foil-printed on a real Westpack box (first used in W49 "Sådan ser
dit navn ud i guld"). `server/email/name-print.js` is the Logo studio's SVG filter written out step by step in plain
Node (same plates, homographies, foils, exposures, light model); `server/email/jpeg-encode.js` is a baseline JPEG
encoder; the assets in `server/email/name-print/` (plates as raw RGB, LIDS, a Fraunces 600 caps glyph atlas) are built by
`tools/email/build-name-print-assets.js` with sharp and Playwright - rebuild them when Logo studio's plates or LIDS
change. No npm package at runtime. Tests: `tests/email-name-print.test.js`.

- Klaviyo fills the query with `base64_encode` (the encoding filter it documents; there is no urlencode):
  `o={{ person.organization|base64_encode }}&f={{ person.first_name|base64_encode }}&s={{ organization.url|base64_encode }}`
  plus `box`, `foil`, `crop=x,y,w,h` (% of the plate, never upscaled), `light=x,y,z`, `w`, `v`. The query is parsed by
  hand: base64 carries `+`, which URLSearchParams turns into a space.
- Organization (legal form stripped), else the first word of the first name, else "Dit navn"/"Your name"/... by store.
- Public on purpose (an email image carries no session) and edge-cached a year by URL: bump `v` when the renderer
  changes. It never answers a broken image. `?action=coverage&country=XX` (logged in) counts printable names, never lists them.
- The carrier bag scenes have no free logo print; the six boxes do. Bags also have their **own foil list** in the logo
  module (codes "... - BAGS": no wine red, but red, silver, mint ...), so a bag tile takes a bag foil (`matt-red` exists
  for that).
- Scenes beyond the Logo studio's lids are the email's own: `tools/email/name-print-extra.json` (source photo, cleaning
  polygon, rough edges, and the measured `lid`), plate in `tools/email/name-print-plates/`, made by
  `tools/email/build-extra-plates.js clean|measure` with Logo studio's own clean-plate.html and lid-geometry.js page code,
  then packed by `build-name-print-assets.js --no-atlas`. First one: `bag-white` (white XXL gift bag); its perspective
  measured 1.301 against the bag's 1.2857. A test fails if a measurement is written but not packed.

## What Westpack's own website says — `knowledge/westpack-site/`

Added 2026-09-30. A crawl of the whole UK English store (2,491 products, 322 content and category
pages) lives in `knowledge/westpack-site/`, with a distilled `README.md` on top: company facts,
the offer (clichés, MOQs, samples, delivery, reviews), the carrier-bag range with sizes and logo
areas, and which claims are safe to put in an ad. Read that README before writing ad or email
copy about Westpack, rather than inventing USPs. Two claims that sound right and are not:
samples are **not** free (freight, plus a small charge per logo sample), and logo print is
included only on jewellery boxes. Refresh with the two scripts in `tools/`.

## Kevin ROIberg, the high-season email character — `knowledge/kevin/`

Added 2026-10-29. Kevin is the recurring character in Westpack's Christmas emails (seven DK sends
2025–2026, each rolled out to 12 markets; four more planned W46–W49 2026). `knowledge/kevin/README.md`
is the canon, voice, "how crazy" scale, the user's direction on Kevin drafts, formats, what the click
data says and a recipe; `knowledge/kevin/emails/` holds the full text of every Kevin email and his
blog whitepaper. Read it before writing a Kevin email. The one-line version: Kevin wraps a real reason
to click (offer, report behind the click, tool, deadlines) — the 2025 emails that did won, the 2026
ones that told the whole story in the email lost.

`GET /api/klaviyo/templates?country=XX&messageId=<id>` returns the HTML a **sent** campaign used (the
template list never shows those); the message id is `id` on a subject-line history row.

## Asana projects the app can read

`GET /api/campaign/brain?action=asana_tasks&kind=` lists one of three projects, resolved by
`resolveAsanaProjectGid` (`server/lib/asana.js`): `campaign`, `content` (the Content Library) and
`creatives` — **"Meta Creatives"** (1218826645554863, added 2026-10-20), where designed ads per
language move Drafts → To Do → In progress → Review. The user's rule: creatives in **Review** may
be used in ads, and so may those in **Done** (the user, 2026-11-02). An unknown kind is a 400, never a fallback. `action=asana_task&taskGid=…&comments=true`
also returns the task's comments, which is where reviewers leave feedback on a creative.

Eight Asana writes, all dispatched before the OpenAI check and all acting as the production token's owner (Mads,
workspace westpack.com):
- `POST /api/campaign/brain?action=asana_comment` with `{ taskGid, text }` posts a comment on a task in one of those
  three projects and refuses any other task (403). Used to tell the designer why a creative was not taken into an ad.
  **On a task that is not the token owner's own it also needs `approvedByUser: true`** (since 2026-12-01), which a chat
  sends only after the user said yes to that exact text; without it the answer is 403 `needs_approval`. From an agent
  run the flag does not count and the comment waits for the user in the Kontrolrum (see "Kontrolrum").
- `POST /api/campaign/brain?action=asana_task_create` with `{ name, notes?, dueOn?: "YYYY-MM-DD", projectKind? }`
  (added 2026-11-09, the user: "Du har min fulde tilladelse") creates a to-do **always assigned to the token's owner**
  - in My Tasks, or in one of the three projects when `projectKind` is given. The caller cannot choose the assignee,
  workspace or another project, so it can never fill a colleague's list. `tests/asana-task-create.test.js`.
  With `parentGid` (2026-12-01, the user wanted research findings kept "som subtasks så vi bruger denne opgave som
  database claude senere kan læse") it makes a **subtask of one of the owner's own to-dos**, unassigned so it stays off
  My Tasks and out of the day plan, optionally `completed: true`. `asana_task_update` accepts such an unassigned
  subtask too (its parent's owner owns it). First use: the retention findings on "HERO: Andet køb før jul"
  (1221043393384333).
- `POST /api/campaign/brain?action=asana_task_update` with `{ taskGid, name?, notes?, dueOn?, startAt?, dueAt? }` (added
  2026-11-26, to move a to-do and "reserve the whole day" for it) changes one of the token owner's **own** to-dos; a task
  assigned to anyone else or to no one (a project card) is 403. `startAt`/`dueAt` must carry an offset
  (`2026-12-14T08:00:00+01:00` - Vercel runs in UTC) and make a time block in Asana's calendar; a `dueOn` alone clears
  one. `tests/asana-task-update.test.js`.
- `POST /api/campaign/brain?action=asana_task_from_template` with `{ templateGid, name, dueOn?, projectKind? }` (added
  2026-11-10) makes a card from one of the project's own Asana **task templates** - every email campaign card starts
  from the campaign project's template "W??", which gives it the subtasks (Opsæt i Klaviyo, Billeder, Korrektur,
  Upload på Sharepoint, Versionering, Emnelinjer, Afsendelse). The template must belong to that project (403
  otherwise); who its subtasks go to is the template's design. `GET ...?action=asana_task_templates&kind=campaign`
  lists the templates (the task list never shows them). Cards are named "Wxx: name" with the send date as due date.
  `tests/asana-task-template.test.js`.
- `POST /api/campaign/brain?action=asana_section_sort` with `{ section: "<column name or gid>", projectKind? }` (added
  2026-11-10, the user: "Kan du sortere efter dato") puts the open cards of one board column in due-date order,
  undated last. Only places change, and a card already in place is not written, so a sorted column costs no writes.
  Asana's own "Sort" in the board is a view setting the API cannot reach. Re-run it after making new cards, which
  land at the top. `tests/asana-section-sort.test.js`.
- `POST /api/campaign/brain?action=asana_content_request` with `{ name, notes, dueOn?, section?, assignee, followers? }`
  (added 2026-11-12, the user: "Giv dem til Rikke og tag Nicklas ... på content production") is the one write meant for
  a colleague's list, so it is confined: always in **Content Production** (1213419820411447, project kind `production`,
  `ASANA_PRODUCTION_PROJECT_GID`), in a named column (default "Content requests"), assignee and up to 5 followers given
  as user GIDs and each checked to be a member of the workspace; followers are @-mentioned at the end of the
  description. `notes` is plain text with `**bold**`. `GET ...?action=asana_users&query=` finds people (typeahead).
- `POST /api/campaign/brain?action=asana_task_attach&taskGid=&name=` with the file as the raw body (mp4, mov, jpeg,
  png, pdf; at most 4 MB, under Vercel's request limit) attaches it to a task in one of the app's projects - send a
  compressed preview for video. `tests/asana-content-request.test.js`.
- `POST /api/campaign/brain?action=asana_project_build` with `{ name, notes?, team, members?, view?, color?, sections:
  [{ name, tasks: [{ name, notes? }] }] }` (added 2026-11-27, the user: "opret en asana project ... martin skal være en
  del af projektet") makes a **new project** in one of the token owner's own teams (name or GID; "Marketing"), with
  board columns, cards (unassigned) and members as editors (workspace members only, up to 10). Notes take `**bold**`
  and `@{userGid}` mentions of the owner or a member. It writes only inside a project the token owner owns: a
  same-named project owned by anyone else is 409; one the owner has is filled in by name, never duplicated, so a build
  that stopped (Asana error, 200 s budget, `done: false`) is the same request sent again. Asana's deprecated `team` on
  project create is still what an organization requires (checked against the OpenAPI spec 27/11); members go through
  `POST /memberships`. A card needs `workspace` beside `memberships` - without it the first live build made the
  project and columns and failed at the cards; the repeat call finished it and removed the empty "Untitled section"
  Asana puts in a new project. First use: "E-mail automation: Klaviyo, HubSpot og permissions" (1220950619656786,
  Marketing, Martin mpe@ as member). `tests/asana-project-build.test.js`.
  `privacy: "private"` makes a new project visible only to the owner and its members. `POST ?action=asana_task_move`
  with `{ taskGid, projectGid, section, name?, completed? }` (1/12) moves one of the owner's own tasks, or an unassigned
  subtask of one, into a column of a project the owner owns, keeping its history (detached from its parent first);
  `GET ?action=asana_project_read&projectGid=` reads such a project back column by column with every card's notes.
  First use: the retention research database. `tests/asana-project-move.test.js`.
  **To add cards to an existing board, send `projectGid`** (the owner's own project; name and team are then not
  needed). Matching by name breaks once someone renames or moves the board: on 1/12 a card sent under the board's old
  name built a second, empty project in Marketing beside the renamed one.
Asana's signed attachment URLs expire within the hour, so re-read a task right before downloading its files.

The local `ASANA_ACCESS_TOKEN` in `.vercel.live.env` is expired, and `vercel env pull` returns
sensitive variables empty, so Asana is read through production (log in as `smoke-local.js` does).

## Meta advertising research — `knowledge/meta-research/`

Added 2026-10-13. Seven dated research reports (~30,000 words) on Meta advertising for Westpack's
situation: awareness share and frequency, delivery/structure/bidding, creative, measurement, B2B and
multi-market Europe, scaling decisions, and a 2025–2026 platform changelog. Every claim is labelled by
source type and each section ends "For Westpack". Read `README.md` there first — it holds the
cross-cutting conclusions, the open disagreements and a list of account and code checks the research
turned up (including deprecated fields still sent by `api/meta/publish-ad.js`). Before advising on a
Meta setting, budget split or test design, start from these reports rather than general knowledge,
and refresh any part older than about six months.

`07-measurement-ladder.md` (2026-11-04) is the one built on Westpack's own numbers: Navision cohort
value per new customer, Meta's cost per new customer by campaign, and the measured finding that **no
market-level test on Navision new customers can see an effect of Meta's claimed size (3–10 %)** — even
DE+FR+IT against all other markets for a year detects only ~20 %. Use Meta Conversion Lift instead.
The scripts are `tools/navision-cohorts/` (README there); the conference notes it came from are
`knowledge/social-ads-conference-2026/`.

## Social Ads Conference 2026 — `knowledge/social-ads-conference-2026/`

The user attended on 3 November 2026 and wants the work here to build on it. `speaker-notes.md` is the organiser's
full text of all 20 talks (shared 2026-11-06); `README.md` distils it into standing lessons for Westpack (creative
and content, copy, measurement, B2B, agents), a one-line index of the talks and the user's own notebook notes matched
to them. **Read the README before writing or judging ad creative or copy, briefing the content team, choosing
formats, or designing a measurement or budget test**, and name the talk when you use one of its ideas. They are
speakers' claims and anecdotes: Westpack's measured evidence (`knowledge/meta-research/`, the ad-level limits, the
Navision cohorts) wins where they disagree. The speaker of the measurement ladder is **Jacob Holst Mouritzen**
(with z).

## New customers in Navision — first order, not Power BI

"New customer" in the cohort work is a customer number's **first-ever** sales order in Navision that was
invoiced; Power BI's "no purchase in a year" also counts returning customers, and the two disagree
(the Power BI "Spain +222" is not in first-order data). Navision is read only through ast's workbook
button on a copy (`tools/navision-cohorts/run-nav-report.ps1`): a Windows-integrated SQL login is
refused, and the workbook's stored SQL login must never be read out of Windows. Order history starts
April 2019; count markets by customer country, because department codes changed in 2020–21.

## The Trustpilot carousel is a template — `templates/meta-trustpilot-carousel/`

Added 2026-10-27 at the user's request: "a carousel we can always use on Meta with Trustpilot, across
languages, images swapped, but the graphics and overlay always the same". The design is the French
carousel the user approved that day (PH - AD26). A new version is a spec file (`specs/`): language,
TrustScore, 1–8 verbatim reviews and photos. Do not redesign it per market; change data, not CSS. Its
README (Danish, for the marketing team) holds the workflow and rules.

- `carousel-spec.js` turns a spec into every text on the cards **and** in the Meta creative, so the two
  cannot drift. It is a plain script like `src/saturation-rules.js` (Node and browser).
- `render.js --reviews=<Trustpilot Business export>` checks every quote word for word, same author,
  rating and date, and refuses to render on a mismatch or on text that does not fit. The export holds
  reviewers' e-mail addresses: it is never committed. trustpilot.com refuses automated reads, so the
  export is the only source of reviews.
- `publish.js` creates the ad **PAUSED** only, never retries a write, refuses a spec changed since the
  render, and opts out of every Advantage+ creative feature. Those features rewrite text, and one added
  a "See offer" button to the first build. Test a change with `--creative-only` (builds the creative, no
  ad) and delete that test creative afterwards.
- `locales.js`: `fr` is approved; `de`, `it`, `en`, `en-uk`, `en-us` are drafts whose offer claims were
  read off each store on 2026-10-27. Logo print is free on jewellery boxes only, so the packs are for
  jewellery-box carousels.
- `tests/meta-trustpilot-carousel.test.js` pins the French text to what AD26 carries.

## Signup Lab - the store's newsletter signup, built outside Klaviyo's form builder

Added 2026-10-29 from the user's brief "Reinvent email signup for Westpack". `signup/` (README.md in Danish
for the team; CONCEPTS.md has the ten concepts and why three were built): Logo studio (the visitor's brand
name foil-printed on a real lid), Swipe match (six real boxes, a packaging profile) and Pack & ship (the email
field prints onto a shipping label). One runtime, `signup/westpack-signup.js`, loaded by one script tag.

- **Why not Klaviyo forms:** the forms API and the custom HTML block run no JavaScript, strip `<input>`,
  `<svg>`, `<style>` and inline styles, and a button can only go to the *next* step (verified against the
  OpenAPI spec and Klaviyo's help pages 2026-10-28). Swipe, live text on a photo and per-step tracking need code.
- **Signups use Klaviyo's client subscription API** with each market's public key and newsletter list
  (`signup/core/markets.js`), `custom_source` "Westpack Signup Lab · <concept>", and the store's own consent
  sentence stored on the profile. The runtime does not need klaviyo.js, which the stores lost on 2026-10-26.
- **Klaviyo's bot protection suppresses repeated automated signups** after accepting them with 202
  ("Manually Suppressed from Email Marketing", `method: BOT_PROTECTION`), seen on the 4th+ test signup within
  minutes from one machine. The browser cannot see it, so `/api/signup/track?action=confirmed` reconciles
  submitted vs confirmed vs bot-blocked per market. Space out e2e runs, and delete test profiles afterwards
  (`tools/signup/klaviyo-e2e.js` does) - a SUBSCRIBED test profile can land in a consent segment.
- Tests and the preview subscribe only to `WUDjfX` "TEST - Signup Lab (preview only)" in the DK account.
- **Live in Czechia since 2026-11-19 14:28 UTC**, Logo studio, at the user's word ("sætte den live på tjekkiet,
  samtidig slukke den eksisterende"). The user put the line in Magento on CZ (without `async`) and Greece only.
  Control: live on, every other market switched off for live, so a tag appearing elsewhere does not bring a store in;
  CZ's Insert popup (W2HqGi) unpublished by Control and recorded for republish; CZ's four embedded forms stay. Checked
  on the real store with tracking blocked: dialog on desktop, peek card on the phone, nothing in the cart, no Klaviyo
  popup. **Greece carries the tag but is not in `MARKETS`** (nor BG, EE, HR, LV, LT - the site has 24 stores now), and
  `resolveMarket` stops on an unknown store code before anything else, `?wps=preview` included. Check a store's tag
  with a cache-busting query string: a cached page hid CZ's tag on the first look.
- **Logo studio on a phone is the essentials, in a sheet over the store** (2026-11-20). The morning's redesign (the
  user: "mobil ligner skrald") was a full-height studio with four tabs; on an iPhone it filled the screen and the user
  did not like it ("Kan vi generelt bare sørge for den fylder mindre på mobil enheder"). An objective look agreed the
  deeper problem was too many choices before the email, and the user said "så fix det" to cutting them on phones.
  Now, held upright (`mobile` and `tablet`): **no tabs** - the question, the name with a square upload button beside
  it ("use the name" takes the field's place once a logo is in), the seven pieces in one row and the button, all in
  view. **No foil or lettering choice on a phone**: each piece shows its own natural foil (`LIDS[id].foil`) in the
  classic face; the desktop keeps every choice. The sheet stops at **70% of the view** (`--ls-sheet` on `mobile`,
  never below the stage's 0.56 x width window + `--ls-panel` 262px, so an iPhone SE keeps ~86%); the tablet card at
  55%. qa.js section A fails if the sheet leaves less than a fifth of the store in sight, or if the panel scrolls in
  any of the 18 languages (the check on `--ls-panel`). The print **never shrinks**: the stage is a window onto the
  full-width scene, at least 0.56 x the width, which holds a name on every piece (section F). **The result grows**:
  the photo keeps that window and the card ends at the whole consent (strip of pieces, kicker, promise list and
  customer prints dropped there), so the sheet glides up at the result (taller than the edit sheet in most
  languages, `min-height` = `--ls-hold`) and back; the thank-you returns within the edit sheet. These rules are held
  to portrait by `@media (min-height: 501px), (max-aspect-ratio: 3/2)`; a phone on its side keeps its own layout.
  **The light stands still on a phone or tablet** (`still`, `STILL_LIGHT`; the user: "vi skal jo ikke have noget hvor
  mobil cpu er et issue"): every move of the light re-runs the foil's lighting filter, so the drifting light, the
  sweep, the press flash and the light under the finger are desktop-only. Galaxy S8 at 1/4 CPU: 0% main thread at
  rest (was 4%), a piece tap paints in 21-32ms; the still print measures as bright as the moving one averaged.
  The thank-you keeps the result's height (`--ls-ty`, set in `showSuccess`). `animateFrame` locks the studio at its
  new height while the pinned photo moves - without it, the photo at its old height plus the card at its new one
  swelled the sheet 64px for a frame on a tall Android. **With the keyboard up (`is-kb`) every height cap is off**
  (`.is-kb .ls[class]`): a real keyboard leaves `100dvh` as it was, so a cap or a held height would overrun the visual
  viewport - and Playwright cannot show it, because it simulates the keyboard by shrinking the viewport, which shrinks
  `dvh` too.
  The tab machinery (`setTool`, `tabBar`) is still in logo-studio.js and does nothing without a tab bar. Desktop is unchanged:
  `tools/signup/desktop-diff.js record|compare` pins its rects and pixels - run it after any Logo studio change.
  `qa.js` section F checks nothing on the stage covers the print (pixel mask, motion on, 4 phones x 18 stores) and
  section G samples the sheet's top every frame (fails above 24px a frame); its phones include a Pixel 7 at 360x800
  and 412x915, because the jumps only showed on tall Androids. The shell now raises the open sheet above the store
  (except while a consent banner shows), lifts the peek card clear of `#Coi-Renew`, and sets `is-kb` from
  `visualViewport` while a field has focus - **never cleared on blur**, or a tap on the button would move it from
  under the finger. Not yet checked on a real iPhone or Android (keyboard path, Safari's 3D). `tools/signup/mobile-walk.js`
  shoots the whole phone flow on the real store (`--local`, `--viewport=412x915`, `--keyboard=390x290`, `--engine=webkit`).
  **A phone can report a tablet's width**: the user's Samsung (Samsung Internet) gets the 480px `tablet` card
  (`deviceClass`: 640+ wide with a coarse pointer). Narrower than the view and standing on its foot, it read as cut off by
  the browser's toolbar, so a card narrower than the view now floats (16px air under it, every corner round; landscape
  4px), checked in qa.js section D. The same phone ran Samsung Internet's forced dark mode, which turned the gold button
  khaki and would recolour the foil: `.wps` carries `color-scheme: only light` (reproduced in Chromium with
  `--enable-features=WebContentsForceDark` and `--blink-settings=forceDarkModeEnabled=true`; the opt-out held there).
- **Before CZ: not live, and ready to go** (2026-10-29; `signup/IMPLEMENTERING.md`). `LIVE` in `signup/core/markets.js` is
  the master switch: off, the store tag does nothing except answer `?wps=preview` / `?wps=<concept>`, which opens
  the experience at once in test mode (test list only) - so the tag can go in before launch and be checked on the
  real store. **The tag goes into Magento, not Tag Manager** (the user, 2026-10-30: "er træt af det er tag
  manager"): one line in Content → Design → Configuration → Global → HTML Head → Scripts and Style Sheets, then
  flush the cache. It was tested placed at the top of `<head>` in the real stores' HTML, before `<body>` exists
  (the runtime waits for DOMContentLoaded); the stores' CSP is report-only. **`<body>` works as well** (2026-12-08,
  asked as "kan den kører i magento body i stedet for head"): with `<body>` already there it boots at once, and the
  real DK page with the tag moved to the end and to the start of `<body>` opened Logo studio on desktop and iPhone as
  before, with no errors (`tmp/playwright-runner/signup-body-tag-check.js`). Control's store check and
  `tools/signup/store-check.js --installed` look for the tag anywhere in the page, so body counts as installed. A
  second copy of the tag stops itself (`window.WestpackSignup.version`), so head and body both, while moving, is
  harmless. The question came from a lower Lighthouse score with the tag in head; the cause was that every store's
  line had been pasted **without `async`** (render-blocking, a new origin, and the runtime revalidates on every load),
  not head itself. DK got the `async` line back in head the same day; the other 17 still carried the line without it.
  Check for `async` on the stores' own HTML after any change to the line. GTM-5QRXWTJ, which all 18 stores also
  load, is the fallback - never both. Launch is
  `LIVE = true` + deploy and `node tools/signup/go-live.js unpublish --apply` in the same minutes (it touches only
  forms named "… - Popup - The Insert …" and records them for `republish --apply`); the embeds and the "Always on
  sale" flyout (sale/outlet pages only, which the Signup Lab avoids) stay. Launch needs the user's go and the line
  in Magento.
- **One experience at a time** (2026-10-30, the user: "Jeg er mere tilbøjelig til at bare køre 1. Når vi vurderer
  den er død kører vi den næste"). Not an A/B test: `CURRENT` in `signup/core/markets.js` (Logo studio) runs alone in
  every market; then Swipe match, then Pack & ship, each getting its design pass only when its turn comes - all three
  at Logo studio's level would have been needed for a fair A/B. "Worn out" = confirmed signups per exposure 30%+ under
  its own first four weeks, two weeks running (README). A visitor on a retired experience gets CURRENT next page.
- **The New Year sale runs live in all 18 markets since 2026-12-10 08:30 UTC** (the user: "vi skal i sign up lab have
  skiftet ud. VI skal have new year sale totalt klar"): Control `{ type: "current", env: "live", concept:
  "new-year-sale" }`, reach and Insert popups unchanged, the stores saw it in 3 s. It needs no switch back: after
  3 January (`rules.inSeason`, the visitor's own date) the runtime gives way to the file's `CURRENT`, Logo studio, by
  itself - the sale starts 4 January. The fireworks over the store after a signup (`finale()`) were removed the same
  morning at the user's word; the seal striking twelve is all a signup does. Checked before the switch, the card forced
  in the test browser only: `consent-check.js new-year-sale` 54/54, `permission-live-check.js` 0 problems, one real
  TEST-list signup (`E2E_ONLY=new-year-sale klaviyo-e2e.js`, profile deleted), and `live-flow-check.js
  --concept=new-year-sale` on the real stores, 18 markets: signup on desktop/iPhone/Android, close -> teaser on the
  next page, excluded pages, Klaviyo failing, Firefox, tablet. After the switch the same check without forcing.
  `live-flow-check.js` now drives whichever experience Control runs; measure the card only after it has slid in and
  lifted clear of the cookie button (~1.2 s), or it reads up to 28 px below the view. **A close of Logo studio holds the
  card back** for its cool-down (14/45/120 days, `eligibility` counts closes across experiences): ~55,000 Logo studio
  closes 27/11-9/12. The user's own browser never shows it (Klaviyo knows them, and they arrive from our emails, 180
  days): look in a private window, or `?wps=new-year-sale`.
- **The New Year card stands until it is answered** (2026-12-10, the user: "hvis man trykker rundt på siden, må den
  godt blive stående, så man skal tage et aktivt valg omkring den. Enten at lukke eller at sign up"). It used to be once
  a visit: a visitor who walked on with it open lost it and got no teaser either (89 of the first 80 minutes' showings).
  Now `open()` marks the session `standing` (non-modal cards only, never a `?wps=` look, whose next page is live),
  `close()` takes the mark off, and `rules.eligibility` lets a standing card past shown-this-session (reason
  `standing`) while every other rule holds: not on the cart/checkout, then back on the page after. It opens at once
  (`open("carried")`): no slide (`.wps.is-carried`), no second stamp or confetti (`.ny.is-carried`), not a new view.
  The page left says outcome `carried`; the next page's record is trigger `carried` and is **not a new exposure** in
  the funnel (`carried: { pages, subscribed, closed }`), so one visitor on six pages is one showing. A page brought back
  by the back/forward cache with a card answered elsewhere takes it down quietly (`takeDown()`). Measured on the real
  stores: back 0.1-0.4 s after the next page is ready on desktop. `live-flow-check.js --only=standing` checks it, and
  `--local` runs this checkout's runtime on the real stores before a deploy (production's failed it, as it should).
  Same day the English headline "Hear when the New Year sale starts" became "Get notified when ..." (and "We'll write"
  "We'll email you"). **A teaser line must fit its two lines on an iPhone SE** (375 x 667, the only phone that cut
  them): en, es, pt and fi were cut off with "..." from launch; `tools/signup/teaser-fit.js` checks every market.
  **On a phone or tablet the card stands in the middle of the view** (the user, same day: at the foot it sat "lige over
  værktøjslinjen. Kan den rykkes op midt på"), like Logo studio's centred popup; the teaser stays at the foot. It is
  centred by its margins (`top`/`bottom` + `margin: auto` + `height: max-content`), not a transform, because reduced
  motion strips the dialog's transforms; the cookie-button lift counts twice at the foot so the card's foot moves by the
  whole lift. Typing still pins its foot on the keyboard (`is-kb`). `live-flow-check.js` fails a phone card more than 6 %
  of the view off centre.
- **The hard test of 2026-12-10** (the user: "lav en hardcore test kørslen på hele setuppet"): live-flow 131/131,
  consent 54/54, permission 18/18, teaser fit, Control (reach 18, every Insert popup down), plus scenarios the tools do
  not cover in `tmp/playwright-runner/nys-hardcore.js` (gitignored; `LOCAL=1` runs this checkout's runtime): the season's
  end by the visitor's clock, Control down or answering nonsense, blocked storage, cookies declined, screen reader and
  keyboard, 200/400 % zoom, Klaviyo 8 s slow, CPU, page types, desktop Safari, back/forward, a visitor Klaviyo knows.
  Four defects came out of it and were fixed: **Klaviyo is asked again right before anything shows** (`knownNow`) -
  klaviyo.js reaches 17 stores through Tag Manager ~1.8 s in, after the boot asked at ~0.5 s, so identified visitors
  were shown the card; **a browser that refuses storage is left alone** (`storageWorks`) - it could not keep a close, so
  the card came back on every page; **search results are excluded** - `/\/search/` never matched Magento's
  `/catalogsearch/result/`; **the desktop card's height leaves room for the cookie lift** - at 720 x 450 its band was
  cut off. Not defects: CPU on a phone is the store's own (no animation runs there once the card is up; the first
  measurement was the page still loading under 4x throttling), and the desktop card adds ~4 points of main thread.
  **Intercept Klaviyo with `/a\.klaviyo\.com\/client\//`**: the runtime calls `client/subscriptions?company_id=` with no
  slash before the query, so a pattern ending `subscriptions\/` let three test addresses through to the DK list (deleted
  the same hour with a data-privacy deletion job). **9 December was robot traffic**: 22,400 extra desktop exposures spread
  evenly over all 18 markets, closed with Escape (16,419 against ~180 a normal day), no signups - leave the day out when
  judging Logo studio (0.64 % signups per exposure without it, 0.44 % with it). **17 of 18 stores still carried the tag
  without `async`** on 10/12 (only DK had it back).
- **Staging first** (2026-10-30, the user: "Jeg vil teste det hele på staging først", live dropped for now). Wexo
  put the line on `westpack-staging.wexohosting.com` (basic auth; ask the user). A host in `STAGING_HOSTS`
  (`signup/core/markets.js`) runs as live whatever `LIVE` says, but forces test mode: TEST list, `env=test` tracking,
  store links rewritten to that host. Never put a live store host there - a test pins it. `?wps=reset` (any host)
  clears the visitor's stored answers. `tmp/playwright-runner/staging-local-check.js` checks it on the real staging
  store with Klaviyo and the funnel intercepted (Playwright's `httpCredentials` does not cover the browser's own
  navigations, so it adds the Authorization header by route, on the staging origin only).
- `tools/signup/store-check.js` opens the 18 real storefronts, answers the cookie banner, adds the tag and checks:
  silent with the switch off (or showing with it on), preview opens in the store's language with its consent
  sentence, never on the cart. `--local` serves this checkout, `--simulate-live` forces the switch on in the test
  browser only, `--installed` adds nothing and fails every store whose own page lacks the tag - the check to run
  once it is in Magento, and at launch.
- The 15 transcreated languages had an independent read (`tools/signup/proofread.js`, gpt-5.6 high, findings in
  `tmp/signup-proofread/`): 56 fixes applied after review, mostly the right local term for hot-foil stamping;
  suggestions that would replace a store's own newsletter wording were rejected. Still not a native read.
- Deboss ("Blindpræg") was removed at the user's request (2026-10-29); the foils are gold, silver, rose gold, old
  rose, white and black.
- Funnel records go to Vercel Blob under `signup-funnel/` (one file per exposure, compacted per day), never
  Redis. `rules.sanitizeTracking` drops any value containing "@", in the browser and on the server.
- The logo studio shows six real lids (`LOGO_BOXES` in `tools/signup/build-assets.js`); Frankfurt is the white
  linen-look lid from Shipping_Smykkeæsker_Reshoot-10, because the black close-up had no edges to measure. Their demo print is
  removed by `tools/signup/clean-plate.html`: thin print morphologically (gold on black needs `print: "light"` -
  closing first swells thick strokes into blocks), thick print (Frankfurt, Seoul, Madrid) by a harmonic fill with
  the lid's own fine grain mirror-tiled back (`detailRadius: 1`; a wider band carries the patch's light and shows
  the tiling). Kategori_Reshoot-36 and -46 contain a "MADE FROM RECYCLED PLASTIC" insert; their crops leave it out.
- **The print is laid on each lid by a homography, measured, not guessed** (2026-10-29, the user: "lige på
  æskerne ... grundighed fremfor fart"). `tools/signup/lid-geometry.js refine` fits each lid's four edges on its
  plate (rough lines in `lid-geometry.json`, then the strongest brightness step at 48 points per edge, a line
  fit and outlier rejection; `polarity` picks the right one of two close lines, e.g. the inside of Torino's gold
  frame), intersects them into a quad, reads the light across the print area, and writes the `LIDS` block between
  the `lids:begin`/`lids:end` markers in `logo-studio.js`. The browser lays the print with `matrix3d` inside a
  1000×1000 "plate" scaled to the frame. `review <dir>` draws the fit for a human; the unit tests check every
  corner of every print area stays inside the photo.
- The perspective alone gives the lid's proportions (Torino's square frame measures 0.97, the white Frankfurt lid
  1.02), but it is ill-conditioned with these long lenses (Seville measured 0.82), so square products are set to
  1 from the site's dimensions. The print area is the site's *maximum* logo size, which is what Westpack's own
  demo prints use; Seville, London and Torino are trimmed so a square logo is never cut by the photo or caption.
- **Foil brightness is calibrated against Westpack's real demo prints in the original photos** (per-lid
  `exposure` in `lid-geometry.json`): measure the print's pixels in the original the same way as in a render and
  match on the stroke cores (p10/p90), not the median, because the demo lettering is heavier than a typed name.
  Madrid's demo print is old rose pigment, so that is its default. All grain is multiplicative around grey 0.5: a
  soft-light blend with noise turned white foil grey and drained gold of colour. The board's texture is drawn
  (`GRAINS`), not read from the plates - at that scale the WebP plates hold compression blocks, not board.
- **Chrome stops drawing a perspective layer after its parent's scale animates** (seen when the phone's frame
  shrank for the keyboard): the scene is flat at rest (`--tilt: none`, no `will-change`; the desktop tilt brings
  its own `perspective()`), the frame's width no longer transitions, and after a resize settles the print layer
  is nudged one pixel for one frame. Check the phone's typing and result states whenever this area changes.
- **Checked in three engines** (`tmp/playwright-runner` now has WebKit and Firefox too): Chromium and Firefox draw
  the print within 0.06% of the measured quad. Playwright's WebKit for Windows paints matrix3d without its
  perspective (no compositing), so the page measures one corner on load and falls back to the centre-matched
  affine transform when it is off (worst corner 2.6% instead of 13%); real Safari composites 3D transforms and was
  not available to test. Two filter rules came out of WebKit and hold everywhere: every foil step runs on opaque
  images and the glyph shape is cut out once at the end (an arithmetic sum adds alpha, and WebKit gives the
  specular highlight alpha 1, which thickened and greyed every letter), and the metal gradient is
  `userSpaceOnUse` sized from the fitted text box (WebKit painted an objectBoundingBox gradient on text in its
  first, darkest stop). Fixing the edges brightened thin strokes in Chrome too, so the exposures were re-matched.
- The light follows the pointer to the point on the lid under it (inverse homography); the loupe and the phone's
  floating preview are clones of the scene that reuse the same filter ids, so one light drives all three. An
  uploaded logo becomes a one-colour mask in the browser and is never sent anywhere.
- **The redesign (2026-10-30, the user: "Jeg bad om at du gik all in på designet")** made the box the whole scene
  (desktop: a square stage up to 780px with an overlay bar for lid name, zoom and thumbnails), an opening camera push,
  a "press" on every change, foil coins, type cards set in the visitor's own name and a six-lid collection as the
  result. Four things it broke once, each now pinned in `tools/signup/qa.js` (69 checks) or fixed at the root:
  - **The engine probe must run on the scene at rest.** It measures where the print's far corner lands; run during
    the camera push it read every browser as broken and forced the flat fallback everywhere (2.6% instead of 0.01%).
    `checkEngine` runs when `is-intro` ends, or at once under reduced motion.
  - **SVG text letter-spacing is in print units, so it must scale with the font size**, or a long name stays wider
    than the lid however small it gets. The text also carries `text-rendering="geometricPrecision"`: at a thumbnail's
    few pixels Chrome's hinted advances made a name fitted at one size overflow at another. A print that is hidden
    when its name is set (phone thumbnails while typing, the collection before the result) cannot be measured, so
    `refit()` sizes it once shown.
  - **Zoomed in, the zoom button is the only way out**: the bar may fade, the button may not lose pointer events.
  - **The pointer owns the light**: a sweep never starts while the visitor is moving it, and moving it cancels one.
- **Every asset URL carries `?v=ASSET_VERSION`** (`signup/westpack-signup.js`), because `vercel.json` caches the
  WebP images for 30 days under unchanged names and the user saw an old image after a rebuild. `build-assets.js`
  stamps a new version whenever it writes images; the runtime JS and CSS revalidate on every load, so the new
  version reaches every browser at once.
- **A carrier bag and the logo module's 25 foils** (2026-10-30, the user: "en bærepose med ... farverne på trykkene
  med dem som rent faktisk lagde i logomodulet ... skal vi jo ikke kunne skrive guld"). The seventh piece, `bag`, is a
  black XXL luxury bag held by its handles (Content Library "XXL Luxposer", XXL_Gaveposer_New-07); the customer's gold
  print was removed with the harmonic fill - the morphological clean left a brown ghost on the matte black paper. Its
  front is measured like a lid: aspect 1.2857 from 450 x 350 mm (the perspective says 1.267), `principal` set in
  lid-geometry.json because the original is portrait, print area the XXL bag's maximum 150 x 150 mm. Exposure from
  that removed print: metal 1.3 (cores p90 247 real, 243 rendered), pigment 0.95. `FOIL_TABLE` in logo-studio.js holds
  metallic 9 / gloss 5 / matt 12 (incl. wine red, added 2026-11-20); ids are `<finish>-<colour>`, which is what
  `wp_logo_finish` now records. **The colours come from the logo module itself** (2026-11-20, the user: "de tryk farver
  vi viser skal jo være det korrekte som findes i logomodulet"): every product page carries `colorOptionsData`
  (HTML-entity encoded in a data attribute; the same 27 options in all 18 stores, labels in each store's language),
  each option a `hex_color` and a swatch image (`src`). The module's picker shows the swatch image for foil (the hex
  only for digital print and its own product preview). Matt swatches are the hex; a metal's swatch is a photo of the
  real foil and its hex is far off it (metallic mint is cyan in hex, teal in the photo). So matt and gloss are drawn
  in the hex, a metal from its swatch photo's p10/p50/p90 tones lifted to the measured gold's light levels, which keeps
  the lid exposures valid. The colour names in the 17 languages are ours (they agree in gender); wine red uses the
  module's own word. Re-read `colorOptionsData` if the module changes. Metallic keeps the calibrated metal; gloss is banded mirror stops with a hard glint;
  matt is flat pigment with a soft sheen that never glints; the transparent foil is a glaze (edges, a faint darkening,
  the glint) with no colour. The picker shows one finish at a time and keeps the colour across finishes where it can.
  Headline and teaser say foil, not gold (a test checks every language); copy that said box or lid now says
  packaging or print. Those strings were written by hand in `tools/signup/copy-foils-2026-10-30.js` - transcreate.js
  regenerates whole files and would lose the proofread fixes - and each transcreated file says so in
  `meta.logoStudioUpdate`; they have not been proofread. The collection puts the chosen piece first and largest
  (desktop: the left half, three rows tall; phone: a full-width 16:9 band), and `fitTiles` shows the band of the
  square scene round its print. In Playwright's WebKit for Windows a black edge appears while the mouse tilts the
  scene: the flat 3D path, there before the bag, gone at rest.
- Copy: `da`/`en` are masters; 15 languages are transcreated (`tools/signup/transcreate.js`) and marked
  `needsNativeReview`. No visible text may live in concept code (tested).
- Checks: `node --test tests/signup-lab.test.js`, `node tools/signup/qa.js <dir>` (83 browser checks, every language),
  `node tools/signup/screens.js <dir> [concept] [market] --steps`.

## Customer survey - why lapsed customers stopped (2026-11-13)

Asked for as "et blogpost til amasty blog pro ... et spørgeskema med max 2-3 spørgsmål ... hvorfor de churner. OG så
skal vi have et sted at gemme dataen", for the top 500 customers by lifetime webshop value with no webshop order in
12 months. **Since 2026-11-23 it is a Magento CMS page, not a blog post** (the user: the blog's categories, tags and
recent posts around it "ligner lort", and the page must be "død lækker"): one HTML Code block
(`templates/customer-feedback-survey/survey.html`, README in Danish), URL key **`customer-survey-2026`** in every
store - since 25/11 **one page per store** (the user moved the first page to EU only "for at kun oprette en på hvert
site"), the same block in each; layout 1 column; answers go to `api/survey.js` and are read under Klaviyo email →
**Customer survey** (`src/customer-survey.js`). Tests: `tests/customer-survey.test.js`. An empty "Westpack Survey" page
at `…/customer-survey` also appeared on 25/11; the links went there for an hour and came back when the user said which
page is the survey. **Ask which page before moving links** - a page answering 404 in 17 stores was the user building
per-store pages, not a move. The send script refuses a page without the block.

- **A personal link carries a token after `#`** (`…/customer-survey-2026#k=<token>`; the blog, where it started,
  redirects any URL with a query string to itself without it). No mail had gone out with the blog form or the planned
  `customer-feedback-2026` page address when the links moved; all 3,393 in production were rewritten twice, and
  `sanitizeRecipient` still accepts the old forms. The mail goes out from the shared mailbox `wpsales@westpack.com`
  (Send As, verified 23/11) via the gitignored Outlook kit. `#k=test` stores
  a test answer, hidden in the view by default.
- **The page owns everything between header and footer.** This theme's CMS pages show no title and no crumbs, so the
  block carries the page's h1 ("Vi vil gerne høre fra dig", a red overline beside a framed photo of a Westpack
  employee with an armful of boxes - the About page's `Jewellery-boxes_woman.jpg`, `?width=` on `westpack.b-cdn.net`). **The theme paints every h1/h2 as a red gradient clipped to the
  text** (`background-image` + `-webkit-text-fill-color: transparent`): any heading the block wants in another colour
  must reset the fill, and the question sets the red gradient itself. `tmp/playwright-runner/survey-page-preview.js`
  puts the block on a real CMS page of the store (who/submit answered locally, popups kept off) for six viewports.
- **The page never tells the visitor we know who they are** (the user, 2026-11-23: "Vi skal ikke fortælle kunden at
  vi ved hvem de er"): no greeting or thanks by company name, no `?action=who` call from the page, and the data line
  no longer says a link shows which customer answered. There is no contact question any more (below); answers from
  before it went still carry their yes/no and e-mail, which `sanitizeSubmission` keeps with a token too. `?action=who` (with `greetingName`, name-print's
  `cleanName` without the lid's limit) stays for the send script's guard. A test pins all of it.
- **The store's newsletter popup is kept off the page by the block** (0fbaf3a). Klaviyo's full-screen Insert popup opened
  ~5 s in on desktop and phone, took the keyboard from the answer being written (38-62 letters lost in DK, DE, PL) and
  locked scrolling (`body.klaviyo-prevent-body-scrolling { overflow: hidden !important }`). Only `display:none` holds:
  Klaviyo's reset CSS sets everything inside visible, its focus guards take the keyboard from a merely hidden popup, an
  inert close button ignores clicks, and a close brings a teaser that takes focus too. So the block adds
  `div[data-kl-scroll-locking-modal]{display:none!important}` to the page's head and takes the class off `<body>`.
  `tmp/playwright-runner/survey-focus-probe.js [--local] [--engine=webkit]` types for 28 s and logs every focus change;
  `survey-live-e2e.js --local` runs the checkout's block on the live page. The Signup Lab excludes `/customer-survey` and `/customer-survey-2026`.
  Magento's Content Heading, when filled in, renders as `h1.page-title` above the block (seen on 25/11 as "Westpack
  Survey"); the block hides it (the one CSS rule not anchored on `#wpfb`, whitelisted in the test).
- **One question, one send, then the thanks** (23/11, the user's own wording for both). No step counter ("Der er vel
  kun et trin?") and no contact question: the thanks ends "... Så hører vi meget gerne fra dig på sales@westpack.com"
  (a mailto link; the Sales mailbox, checked in Outlook's address book). One send saves the answer as `step: 3` with a
  second try before an error; the page collects no e-mail. The team's tries on the live page without `#k=test` were
  marked as test on 23/11 - check the real count before the mail goes out.
- **`tmp/playwright-runner/survey-deep-check.js [--local]`** walks every step on the live page with real wave-2 links
  (code swapped to test in flight) and asks biblen for each answer: too-short refusal, typing through Klaviyo's popup
  moment, "Sender …", thanks + sales@ + store link, edit and resend, reload, failed saves, anonymous + Ctrl+Enter,
  WebKit, CZ without the Signup Lab (55 checks, 24/11). It found the error message under the Send button below a
  phone's screen edge; it now sits under the field (41ec954). WebKit reports the store's own third-party frames
  (cookie banner, Dixa chat, tracking) reading each other on every store page - not the survey's errors.
  `survey-biblen-view.js` screenshots the view in biblen with Meta/Klaviyo calls blocked.
- **What came back from the mail is counted per customer** (27/11, the user: "tælle hvor mange gange vi bliver afvist
  i indbakken ... om de er lukket eller der er skiftet rundt i ansvar"). In the gitignored send kit:
  `.\mail-svar-hent.ps1` (reads the wpsales inbox, read-only) → `node mail-svar-importer.js --apply` (written replies
  become answers; a reply must carry our subject line, or a company's own newsletter from a domain we wrote to reads as
  one) → `node mail-afvisninger.js --biblen` (every bounce and automatic reply sorted per customer: closed / domain gone
  / contact left / address gone / no mail server / full / our data / passing error / away / receipt, the dead domains
  checked in DNS once more, posted to `?action=import_delivery`, which replaces the last import). Biblen shows it as
  "What came back from the mail" with a band by how long the customer had been silent, a "Mail that came back" tab, and
  Not reached / Not mailed yet on the links tab. No address reaches biblen; `mail-afvisninger.csv` keeps the address
  and the new contact an auto-reply names, for cleaning the lists. Read a bounce without the original message's
  headers appended to it: they carry "X-MS-Exchange-AntiSpam", which first read every connection failure as spam.
  "The DNS query failed" is not "the domain does not exist" - the DNS check decides. 27/11: 60 of 1,021 reached no one
  (5.9 %): 2.2 % of those silent 12-18 months, 7.2 % at 18-30, 15.8 % at 2½-4 years. wpsales also has an Exchange
  mail-flow rule that writes a postmaster "Notification:" ("not monitored") for every mail it receives; the copies are
  addressed to wpsales itself and are skipped.
- **The token resolves only in this app's store.** `surveys/customer-feedback-2026/recipients.json` (Blob) holds
  company, contact name, market, lifetime value and the link - never e-mail or phone; those stay in the local Excel
  list. `?action=who` (public) returns the company name for a token so the post can greet it.
- **Each customer carries its Navision debtor number where one is known** (30/11, the user: "tilføje debitor nr på den
  enkelte kunde"): `debitor` + `debitorKilde` on the recipient - `ordre` when one of the customer's webshop order numbers
  is a Navision customer's first order (the link build.js made), `navn` when exactly one Navision customer in the same
  country has the company's name, legal form ignored (EU-store rows have no country: unique in all of Navision). On the
  2,015 customers with both, they agreed 2,010 times; the five were companies with two numbers. 3,021 of 3,391 have
  one (2,334 / 687); Navision's customer data starts May 2019, so older customers cannot be found. Shown under the
  company in Answers and Mail that came back ("· by name" when matched by name), as a column under Customers and links,
  in every CSV, and the filter finds it. Set by the gitignored `add-debitor.js` in the send kit, which re-reads the
  production list, adds the two fields and posts it back whole (`?action=recipients` replaces), refusing if the token
  set would change. A list posted without the fields drops them - run it again after any re-upload.
- **A written answer, nothing to pick** (the user, 2026-11-13: "Kan man få dem til at skrive et svar? Så man ikke kan
  vælge? ... skrevne og specifikke svar så har det mere værdi"). Question 1 is one large field ("in your own words; the
  more specific the better; one sentence is enough"), sendable from 12 letters. **No example answers** - examples get copied instead of the
  customer's own reason (a test checks the placeholder). The written answer is saved the moment it is sent (`step:
  1`, `reason: ""`, the words in `followup`); the server requires words when there is no reason. The first two
  versions (eight reason tiles, then one-tap follow-ups in `REASONS[].details`) were replaced the same day; their
  answers still read, and the view shows the reason table only when such answers exist.
- Every save carries the whole answer and a visit id (`sid`); the view keys on token, else visit, and keeps the latest
  save, so two saves are one answer. Saves use `keepalive`.
- **It looks like the store, not a campaign** (the user: "passer lidt bedre ind på siden"): the theme's own Inter
  (`font-family: inherit`, no font import), `--color-primary` red `#d10a11` / `#c30910`, the theme's red headings,
  a white card on the page's `#f9f9f9`, inputs bordered `#e0e0e0`, 6px buttons. Measured off the live store with
  Playwright; re-measure rather than guess if the theme changes.
- **One Blob file per save** under `surveys/customer-feedback-2026/responses/`, so concurrent answers never overwrite
  each other. Local development writes `tmp/surveys/`.
- Submit is public, posted as `text/plain` (no CORS preflight) from `www.westpack.com` or staging. A honeypot or a
  save within 1.2 s of page load is answered 200 and dropped. An e-mail is kept only for an answer without a token
  that asked to be contacted.
- As a blog post the title showed to the customer (red, above the block, and in the breadcrumb); the team first
  published it as "Churn survey". On the CMS page the Magento title shows only in the browser tab.
- **Key accounts are not the survey's to contact.** The list removes customers with an own Magento customer group
  (agreed prices) or a Navision fiscal year over 150,000 kr.; Navision's DETAIL data cannot see KAS departments
  (3200/3210/3300), so a person still reviews the list before anyone is contacted (the user, 2026-11-13).
- **Every store's language since 25/11** (the Danish was approved that morning, then "versioneret"): 16 languages in
  `STR` for 18 stores, each in the market's form of address (`server/lib/form-of-address.js`; CS/SK formal and HU
  informal as the Signup Lab's copy). One independent review pass, no native read. Tests require every language to
  carry every string, every store in `STORE_LANG` to have its language, and no translation to equal the Danish or the
  English (Norwegian "Send svar"/"Sender …" are listed exceptions). The mails are `mail-<lang>.txt` beside the
  gitignored send script, which takes the language from the store in the link, so mail and page always match.
  `tmp/playwright-runner/survey-languages-check.js` walks all 18 stores (phone + laptop) with the checkout's block.
  Change the Danish and every language changes with it.

### The new-customer survey (2026-12-02)

Asked for after the retention research found that nobody had asked NEW customers anything ("Kundens egen stemme" -
the user: "vi skal bare ud over stepperne og have sat det op"). New customers 60-180 days after a first purchase, no
second purchase yet: what they use the packaging for, whether they needed more and ordered elsewhere (and why), how they
find us again (tests retention Hypotese 9: newcomers re-find commodity products via Google), how long an order lasts,
and in their own words what would make reordering easier. Same machinery as the lapsed survey:
`server/survey/new-customer-survey.js` (SURVEY_ID `new-customer-2026`, closed answer lists), `api/survey.js` with
`?survey=new-customer-2026` (no `survey=` is still the lapsed survey, unchanged; an unknown id is 400; the mail imports
are lapsed-only), `templates/new-customer-survey/survey.html` (DA for DK, EN for UK/US/EU; URL key
`new-customer-survey-2026`, one page per store; README there), the "New customers" switch in the Customer survey view,
`tests/new-customer-survey.test.js`. The page never names the company. The Signup Lab excludes the page
(`signup/core/rules.js`). The send kit (gitignored, holds e-mails) is `tmp/klaviyo-inaktive-kunder/nye-kunder-2026-12/`:
918 new customers who have not bought again (DK, UK, US and EU stores only - the page is Danish and English) plus 190
repeat buyers. It was drawn 70/30 send/control, but the same day the owner chose to mail the control group too ("Jeg vil
have kontrolgruppen med, altså at vi sender til dem"): the purpose is the answers, so this round measures no effect on
repurchase. `merge-kontrol.js` gave the 274 links and one random order (`send-alle.csv`); `send.csv`/`kontrol.csv`/
`assignment.json` keep the original draw. A real holdout belongs in automation 2.0. Greetings the name rules get wrong
(surname first, a company in the name fields) are fixed by hand in `navne-rettelser.json`. The mail is HTML with Martin's
signature and logo like the lapsed survey's (the user, 2/12: "der mangler mail signaturen"); in plain text Microsoft Safe
Links showed the whole rewritten address.

## Agent workflow for this subsystem

`.claude/workflows/campaign-studio-pipeline.js` is a saved Workflow implementing a scope → build →
test loop for Campaign Studio changes (three roles: Scope breaks a goal into small tasks with
acceptance criteria; Build implements one task at a time — sequential, not parallel, because
`app.js` is a single shared file and parallel builders would race on it; Test independently verifies
against acceptance criteria and real test runs, looping feedback back to Build for up to 3 rounds).
Invoke with `Workflow({name: 'campaign-studio-pipeline', args: {goal: '...'}})`.
