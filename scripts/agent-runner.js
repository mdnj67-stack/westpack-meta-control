// The PC side of biblen's Kontrolrum (Agents -> Kontrolrum): picks up the runs the user starts there and runs Claude
// Code on them in this repository, with CLAUDE.md, the memory, the skills and this machine's access (Navision, Outlook,
// the local kits) - the "Claude motor" the user chose on 2026-12-01 over an OpenAI agent inside biblen.
//
// Every 15 seconds it tells biblen it is here (runner_poll) and gets the oldest queued run. A run is only run when the
// browser that started it signed it with the key in ~/.westpack-agent-runner/key (biblen is behind one shared password;
// the key is what makes a Start the user's own). Claude runs headless (-p) in auto permission mode - the same
// classifier-guarded mode as an interactive session, never --dangerously-skip-permissions - with a budget cap. Its
// progress streams to biblen; a question ends the turn and the run waits for the user's answer, then resumes the same
// conversation. One run at a time.
//
// It also opens a conversation the user asked to take over by answering "tag over" on the task in Asana (runner_poll's
// `open`): the VS Code extension's own URI, started on this PC, so the user never has to go through biblen for it.
//
//   node scripts/agent-runner.js            the loop (Task Scheduler starts it: scripts/register-agent-runner.ps1)
//   node scripts/agent-runner.js --key      prints this PC's key, made the first time, to paste into biblen once
//   node scripts/agent-runner.js --once     one poll, for a test
//
// Logs: tmp/agent-runner/runner.log and tmp/agent-runner/runs/<id>.jsonl (Claude's raw stream). Both are gitignored.

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
process.chdir(ROOT);
const { getConfig } = require("../server/lib/config");
const runs = require("../server/agents/agent-runs");

const VERSION = "3";
const BASE = (process.env.AGENT_RUNNER_BASE || "https://project-4fcxa.vercel.app").replace(/\/+$/, "");
const HOME_DIR = path.join(os.homedir(), ".westpack-agent-runner");
const KEY_FILE = path.join(HOME_DIR, "key");
const LOG_DIR = path.join(ROOT, "tmp", "agent-runner");
const LOCK_FILE = path.join(LOG_DIR, "runner.lock");
const CLAUDE = process.env.CLAUDE_BIN || path.join(os.homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
const BUDGET_USD = String(process.env.AGENT_RUNNER_BUDGET_USD || "25");
const POLL_MS = 15000;
const PROGRESS_MS = 5000;
const MAX_RUN_MS = 60 * 60 * 1000;

fs.mkdirSync(path.join(LOG_DIR, "runs"), { recursive: true });

function log(line) {
  const text = `${new Date().toISOString()} ${line}`;
  fs.appendFileSync(path.join(LOG_DIR, "runner.log"), `${text}\n`);
  if (process.stdout.isTTY) console.log(text);
}

function readKey() {
  if (!fs.existsSync(KEY_FILE)) {
    fs.mkdirSync(HOME_DIR, { recursive: true });
    fs.writeFileSync(KEY_FILE, crypto.randomBytes(24).toString("base64url"), { mode: 0o600 });
  }
  return fs.readFileSync(KEY_FILE, "utf8").trim();
}

// One runner per PC: a second start (Task Scheduler repeats it) leaves while the first one lives.
function takeLock() {
  try {
    const pid = Number(fs.readFileSync(LOCK_FILE, "utf8"));
    if (pid && pid !== process.pid) {
      try {
        process.kill(pid, 0);
        return false;
      } catch {}
    }
  } catch {}
  fs.writeFileSync(LOCK_FILE, String(process.pid));
  return true;
}

let cookie = "";
async function request(action, body) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!cookie) await login();
    const response = await fetch(`${BASE}/api/agents?action=${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body || {})
    });
    if (response.status === 401) {
      cookie = "";
      continue;
    }
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`${action} ${response.status}: ${json.error || ""}`);
    return json;
  }
  throw new Error(`${action}: not logged in`);
}

async function login() {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: process.env.AUTH_PASSWORD || getConfig().authPassword })
  });
  if (response.status !== 200) throw new Error(`login ${response.status}`);
  const set = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  cookie = set.map((value) => value.split(";")[0]).join("; ");
}

function killTree(child) {
  if (!child?.pid) return;
  if (process.platform === "win32") execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], () => {});
  else child.kill("SIGTERM");
}

let current = null; // { id, child, cancelled }

// Claude starts as a session of its own. Started from a terminal inside Claude Code, the runner would otherwise pass on
// that session's variables (its id, its messaging socket, "child session"), and the agent would act as part of it.
function cleanEnv(extra = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^CLAUDE/i.test(key) && key !== "CLAUDE_BIN") continue;
    env[key] = value;
  }
  return { ...env, ...extra };
}

// One turn of Claude on a run: a fresh start, or a resume with the user's answer.
function runClaude(job) {
  return new Promise((resolve) => {
    const resume = Boolean(job.resume);
    const common = ["--output-format", "stream-json", "--verbose", "--permission-mode", "auto", "--max-budget-usd", BUDGET_USD, "--append-system-prompt", runs.RUNNER_RULES];
    const words = job.resume?.source === "restart" ? job.resume.answer : `Brugerens svar: ${job.resume?.answer}`;
    const args = resume
      ? ["-p", words, "--resume", job.sessionId || job.id, ...common]
      : ["-p", runs.buildRunPrompt(job), "--session-id", job.id, ...common];
    const child = spawn(CLAUDE, args, { cwd: ROOT, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: cleanEnv({ WESTPACK_AGENT_RUN: job.id }) });
    current = { id: job.id, child, cancelled: false };
    const raw = fs.createWriteStream(path.join(LOG_DIR, "runs", `${job.id}.jsonl`), { flags: "a" });
    let buffer = "";
    let pending = [];
    let result = null;
    let cost;
    let sessionNow = "";
    let stderr = "";
    const flush = async () => {
      if (!pending.length && cost === undefined) return;
      const lines = pending;
      pending = [];
      try {
        const answer = await request("runner_progress", { id: job.id, lines, costUsd: cost, sessionId: sessionNow });
        if (answer.cancel && current && !current.cancelled) {
          current.cancelled = true;
          log(`run ${job.id}: cancelled from biblen`);
          killTree(child);
        }
      } catch (error) {
        log(`progress ${job.id}: ${error.message}`);
      }
    };
    const timer = setInterval(flush, PROGRESS_MS);
    const limit = setTimeout(() => {
      log(`run ${job.id}: over ${MAX_RUN_MS / 60000} minutes, stopped`);
      killTree(child);
    }, MAX_RUN_MS);
    child.stdout.on("data", (chunk) => {
      raw.write(chunk);
      buffer += chunk.toString("utf8");
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        // The conversation this turn writes to, so the user can take it over while it works.
        if (!sessionNow && event.session_id) sessionNow = String(event.session_id);
        pending.push(...runs.progressLines(event));
        if (event.type === "result") {
          result = event;
          if (Number.isFinite(Number(event.total_cost_usd))) cost = Number(event.total_cost_usd);
        }
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-4000);
    });
    child.on("close", async (code) => {
      clearInterval(timer);
      clearTimeout(limit);
      raw.end();
      await flush();
      const cancelled = current?.cancelled;
      current = null;
      resolve({ code, result, stderr, cancelled, cost });
    });
    child.on("error", (error) => {
      stderr += `\n${error.message}`;
    });
  });
}

async function handle(job, key) {
  const resume = Boolean(job.resume);
  const fields = resume
    ? { id: job.id, kind: "answer", taskGid: "", text: job.resume.answer }
    : { id: job.id, kind: job.kind, taskGid: job.taskGid, text: runs.startText(job) };
  const signature = resume ? job.resume.sig : job.sig;
  const claimed = await request("runner_claim", { id: job.id, host: os.hostname() }).catch((error) => ({ error }));
  if (claimed.error) {
    log(`claim ${job.id}: ${claimed.error.message}`);
    return;
  }
  // A run the server made from the user's own words in Asana needs no browser signature (Asana says who wrote them);
  // every other run, and every answer typed in biblen, must carry one made with this PC's key.
  if (!runs.serverMade(job) && !runs.verify(key, fields, signature)) {
    log(`run ${job.id}: signature does not match this PC's key - refused`);
    await request("runner_done", { id: job.id, status: "failed", error: "Kørslen er ikke startet fra en browser, der er forbundet med denne PC's agent-nøgle, så den blev ikke kørt. Forbind browseren i Kontrolrummet og start den igen." });
    return;
  }
  log(`run ${job.id}: ${resume ? "resuming" : "starting"} - ${job.title}`);
  const outcome = await runClaude(job);
  const text = String(outcome.result?.result || "");
  const sessionId = outcome.result?.session_id || "";
  let done;
  if (outcome.cancelled) done = { status: "cancelled" };
  else if (outcome.result && !outcome.result.is_error && text) {
    const question = runs.parseQuestion(text);
    done = question ? { status: "waiting", question: { text: question.text, options: question.options }, text: question.before } : { status: "review", text };
  } else {
    done = { status: "failed", error: text || outcome.stderr || `Claude stopped (exit ${outcome.code}).` };
  }
  await request("runner_done", { id: job.id, sessionId, costUsd: outcome.cost, ...done });
  log(`run ${job.id}: ${done.status}${outcome.cost !== undefined ? ` ($${Number(outcome.cost).toFixed(2)})` : ""}`);
}

// Where Claude Code keeps a conversation started in this repository (its folder is the path with every other character
// than a letter, digit or dash turned into a dash).
function sessionFile(id) {
  return path.join(os.homedir(), ".claude", "projects", ROOT.replace(/[^A-Za-z0-9-]/g, "-"), `${id}.jsonl`);
}

// A runner stopped in the middle of a run (restart, log-off, crash) left it "running" with nobody on it. Before the first
// poll, each such run of this PC goes back in the queue: resumed in the same conversation when Claude saved one, with a
// fixed text signed by this PC's key, else started again from its own signed start.
async function recoverOrphans(key) {
  const answer = await request("runner_orphans", { host: os.hostname() });
  for (const orphan of answer.runs || []) {
    const conversation = orphan.sessionId || orphan.id;
    const resumable = fs.existsSync(sessionFile(conversation));
    const sig = runs.sign(key, { id: orphan.id, kind: "answer", taskGid: "", text: runs.RESTART_TEXT });
    const out = await request("runner_recover", { id: orphan.id, host: os.hostname(), resumable, sig }).catch((error) => ({ error }));
    log(`run ${orphan.id}: ${out.error ? `not recovered - ${out.error.message}` : `left by a stopped runner, queued again (${resumable ? "resumes its conversation" : "starts again"}) - ${out.run?.status}`}`);
  }
}

// "tag over" in Asana: open the conversation in Claude Code in VS Code (the extension's URI handler, path /open). The id is
// checked as a UUID before it goes near a shell.
const opened = new Set();
async function openConversations(list = []) {
  for (const item of list) {
    const conversation = String(item?.conversation || "");
    if (!/^[0-9a-f-]{36}$/i.test(conversation) || opened.has(item.id)) continue;
    opened.add(item.id);
    const missing = !fs.existsSync(sessionFile(conversation));
    const uri = `vscode://anthropic.claude-code/open?session=${conversation}`;
    try {
      const child = process.platform === "win32"
        ? spawn("cmd.exe", ["/d", "/s", "/c", `start "" "${uri}"`], { windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: "ignore" })
        : spawn(process.platform === "darwin" ? "open" : "xdg-open", [uri], { detached: true, stdio: "ignore" });
      child.unref();
      log(`run ${item.id}: opened in VS Code (tag over)${missing ? " - but its conversation file is not on this PC" : ""}`);
    } catch (error) {
      log(`run ${item.id}: could not open VS Code - ${error.message}`);
    }
    await request("runner_opened", { id: item.id, missing }).catch((error) => log(`run ${item.id}: runner_opened - ${error.message}`));
  }
}

// The poll keeps running while a run works, so biblen sees the runner as here and busy, and a cancel arrives.
let working = false;
async function poll(key, { wait = false } = {}) {
  const answer = await request("runner_poll", { host: os.hostname(), busy: working, currentId: current?.id || "", version: VERSION });
  if (current && answer.cancel && !current.cancelled) {
    current.cancelled = true;
    killTree(current.child);
  }
  await openConversations(answer.open);
  if (!working && answer.job) {
    working = true;
    const done = handle(answer.job, key).catch((error) => log(`run ${answer.job.id}: ${error.message}`)).finally(() => {
      working = false;
    });
    if (wait) await done;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const key = readKey();
  if (args.includes("--key")) {
    console.log(key);
    return;
  }
  if (!fs.existsSync(CLAUDE)) throw new Error(`Claude Code was not found at ${CLAUDE} (set CLAUDE_BIN).`);
  if (args.includes("--once")) {
    await poll(key, { wait: true });
    return;
  }
  if (!takeLock()) return;
  log(`runner ${VERSION} started (pid ${process.pid}, ${BASE})`);
  await recoverOrphans(key).catch((error) => log(`recover: ${error.message}`));
  for (;;) {
    try {
      await poll(key);
    } catch (error) {
      log(`poll: ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

main().catch((error) => {
  log(`fatal: ${error.message}`);
  process.exit(1);
});
