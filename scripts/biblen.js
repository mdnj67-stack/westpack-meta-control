// Calls biblen's production API as the logged-in app, for agents and scripts on this PC. Logs in the way smoke-local.js
// does, with the password this machine's config holds, and prints the JSON answer. The password is never printed.
//
//   node scripts/biblen.js GET  "/api/agents?action=my_tasks"
//   node scripts/biblen.js GET  "/api/agents?action=day_plan"
//   node scripts/biblen.js POST "/api/agents?action=agent_task_done" '{"taskGid":"123","comment":"..."}'
//   node scripts/biblen.js POST "/api/campaign/brain?action=asana_comment" @body.json
//
// Agents started from the Kontrolrum use this rather than looking for credentials (2026-12-01: the first real run spent
// its first minutes reading environment variables to find a way to log in).

const fs = require("fs");
const path = require("path");

process.chdir(path.join(__dirname, ".."));
const { getConfig } = require("../server/lib/config");

const BASE = (process.env.BIBLEN_BASE || "https://project-4fcxa.vercel.app").replace(/\/+$/, "");

async function main() {
  const [methodArg, routeArg, bodyArg] = process.argv.slice(2);
  const method = String(methodArg || "").toUpperCase();
  // Git Bash on Windows turns "/api/x" into "C:/Program Files/Git/api/x"; "api/x" without the slash works too.
  const raw = String(routeArg || "");
  const route = raw.includes("/api/") ? raw.slice(raw.indexOf("/api/")) : raw.startsWith("api/") ? `/${raw}` : raw;
  if (!["GET", "POST"].includes(method) || !String(route || "").startsWith("/api/")) {
    console.error('Usage: node scripts/biblen.js GET|POST "/api/..." [json | @file.json]');
    process.exit(2);
  }
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: process.env.AUTH_PASSWORD || getConfig().authPassword })
  });
  if (login.status !== 200) throw new Error(`Login to biblen failed (${login.status}).`);
  const cookie = (typeof login.headers.getSetCookie === "function" ? login.headers.getSetCookie() : []).map((value) => value.split(";")[0]).join("; ");
  let body;
  if (method === "POST") body = bodyArg && bodyArg.startsWith("@") ? fs.readFileSync(bodyArg.slice(1), "utf8") : bodyArg || "{}";
  // A run started by the Kontrolrum runner says so (WESTPACK_AGENT_RUN): biblen then keeps what would reach a colleague -
  // a comment on their task, a request for them - for the user's approval instead of doing it (comment-approval.js).
  const agentRun = String(process.env.WESTPACK_AGENT_RUN || "").trim();
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: { Cookie: cookie, ...(agentRun ? { "x-westpack-agent-run": agentRun } : {}), ...(method === "POST" ? { "Content-Type": "application/json" } : {}) },
    ...(method === "POST" ? { body } : {})
  });
  const text = await response.text();
  let output = text;
  try {
    output = JSON.stringify(JSON.parse(text), null, 1);
  } catch {}
  console.log(output);
  if (!response.ok || response.status === 202) process.exitCode = response.ok ? 0 : 1;
  if (response.status === 202) console.error("NOT POSTED - waiting for the user's approval in biblen (see message).");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
