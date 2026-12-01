const fs = require("fs");
const path = require("path");

// Nine documents share this module's storage plumbing: the historical creative
// intelligence Campaign Brain reads, the expansion reach series and the
// audience saturation table the Meta dashboard renders, the subject line
// generator's Klaviyo send history, its mechanism tags and team data, and the
// Agents page's watchdog results, email checks and morning brief, and the Signup page's control of the Signup Lab. They are kept under separate keys rather than in one blob,
// because each is written by its own job and a shared value would make
// one job's write clobber the other's.
const HISTORICAL_STORE_KEY = "westpack:meta-historical-intelligence:v1";
const EXPANSION_STORE_KEY = "westpack:meta-expansion-reach:v1";
const SATURATION_STORE_KEY = "westpack:meta-audience-saturation:v1";
const SUBJECT_HISTORY_STORE_KEY = "westpack:klaviyo-subject-line-history:v1";
const SUBJECT_TEAM_STORE_KEY = "westpack:klaviyo-subject-line-team:v1";
const SUBJECT_TAGS_STORE_KEY = "westpack:klaviyo-subject-line-tags:v1";
const AGENT_WATCHDOG_STORE_KEY = "westpack:agents-watchdog:v1";
const AGENT_EMAIL_CHECKS_STORE_KEY = "westpack:agents-email-checks:v1";
const AGENT_MORNING_BRIEF_STORE_KEY = "westpack:agents-morning-brief:v1";
const AGENT_DAY_PLAN_STORE_KEY = "westpack:agents-day-plan:v1";
const SIGNUP_CONTROL_STORE_KEY = "westpack:signup-control:v1";

const LOCAL_PATHS = {
  [HISTORICAL_STORE_KEY]: path.join(process.cwd(), "data", "meta-historical-intelligence.json"),
  [EXPANSION_STORE_KEY]: path.join(process.cwd(), "data", "meta-expansion-reach.json"),
  [SATURATION_STORE_KEY]: path.join(process.cwd(), "data", "meta-audience-saturation.json"),
  [SUBJECT_HISTORY_STORE_KEY]: path.join(process.cwd(), "data", "klaviyo-subject-line-history.json"),
  [SUBJECT_TEAM_STORE_KEY]: path.join(process.cwd(), "data", "klaviyo-subject-line-team.json"),
  [SUBJECT_TAGS_STORE_KEY]: path.join(process.cwd(), "data", "klaviyo-subject-line-tags.json"),
  [AGENT_WATCHDOG_STORE_KEY]: path.join(process.cwd(), "data", "agents-watchdog.json"),
  [AGENT_EMAIL_CHECKS_STORE_KEY]: path.join(process.cwd(), "data", "agents-email-checks.json"),
  [AGENT_MORNING_BRIEF_STORE_KEY]: path.join(process.cwd(), "data", "agents-morning-brief.json"),
  [AGENT_DAY_PLAN_STORE_KEY]: path.join(process.cwd(), "data", "agents-day-plan.json"),
  [SIGNUP_CONTROL_STORE_KEY]: path.join(process.cwd(), "data", "signup-control.json")
};

const volatileSnapshots = new Map();

function getRedisConfig() {
  return {
    url: String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/+$/, ""),
    token: String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "")
  };
}

// Vercel Blob takes precedence over Redis for these snapshots. On 2026-10-21 the
// Upstash database hit its fixed plan limit and refused every command, reads
// included, so the Expansion tab went blank for days while Meta had the figures
// all along. These are three small JSON documents written once a night; they do
// not need a database, and putting them on a separate service means a full
// Redis can no longer take the dashboard down with the Content Agent.
// The store is private: the snapshots are account figures, and a public Blob
// URL is readable by anyone who has it.
const BLOB_API_URL = "https://vercel.com/api/blob";
const BLOB_API_VERSION = "12";
const BLOB_PATHS = {
  [HISTORICAL_STORE_KEY]: "meta-snapshots/historical-intelligence.json",
  [EXPANSION_STORE_KEY]: "meta-snapshots/expansion-reach.json",
  [SATURATION_STORE_KEY]: "meta-snapshots/audience-saturation.json",
  [SUBJECT_HISTORY_STORE_KEY]: "klaviyo-snapshots/subject-line-history.json",
  [SUBJECT_TEAM_STORE_KEY]: "klaviyo-snapshots/subject-line-team.json",
  [SUBJECT_TAGS_STORE_KEY]: "klaviyo-snapshots/subject-line-tags.json",
  [AGENT_WATCHDOG_STORE_KEY]: "agents/watchdog.json",
  [AGENT_EMAIL_CHECKS_STORE_KEY]: "agents/email-checks.json",
  // Holds the morning's mail subjects and snippets, so it is as private as the rest of the store.
  [AGENT_MORNING_BRIEF_STORE_KEY]: "agents/morning-brief.json",
  // The user's own task list, names and notes included: private like the brief.
  [AGENT_DAY_PLAN_STORE_KEY]: "agents/day-plan.json",
  [SIGNUP_CONTROL_STORE_KEY]: "signup/control.json"
};

function getBlobToken() {
  return String(process.env.BLOB_READ_WRITE_TOKEN || "");
}

// The token is vercel_blob_rw_<storeId>_<secret>; the store id names the host.
function blobUrl(storeKey) {
  const storeId = getBlobToken().split("_")[3] || "";
  if (!storeId) throw new Error("BLOB_READ_WRITE_TOKEN does not name a Blob store.");
  return `https://${storeId}.private.blob.vercel-storage.com/${BLOB_PATHS[storeKey]}`;
}

async function blobRead(storeKey) {
  // cache=0: the snapshot is overwritten in place every night, and a cached
  // copy would serve yesterday's figures under today's date.
  const response = await fetch(`${blobUrl(storeKey)}?cache=0`, {
    headers: { Authorization: `Bearer ${getBlobToken()}` }
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Blob read failed (${response.status}).`);
  return JSON.parse(await response.text());
}

async function blobWrite(storeKey, snapshot) {
  const params = new URLSearchParams({ pathname: BLOB_PATHS[storeKey] });
  const response = await fetch(`${BLOB_API_URL}/?${params.toString()}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${getBlobToken()}`,
      "x-api-version": BLOB_API_VERSION,
      "x-vercel-blob-access": "private",
      "x-add-random-suffix": "0",
      "x-allow-overwrite": "1",
      "x-content-type": "application/json",
      "x-cache-control-max-age": "60"
    },
    body: JSON.stringify(snapshot)
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload?.error?.message || `Blob write failed (${response.status}).`);
  }
}

async function blobLastModified(storeKey) {
  const response = await fetch(`${blobUrl(storeKey)}?cache=0`, {
    method: "HEAD",
    headers: { Authorization: `Bearer ${getBlobToken()}` }
  });
  if (response.status === 404) return { exists: false, lastModified: null };
  if (!response.ok) throw new Error(`Blob read failed (${response.status}).`);
  const header = response.headers.get("last-modified");
  const parsed = header ? Date.parse(header) : NaN;
  return { exists: true, lastModified: Number.isFinite(parsed) ? new Date(parsed).toISOString() : null };
}

// The nightly jobs whose output the dashboard and the subject line generator read. Each entry
// says when it was last written, so the watchdog can tell a stale tab from a quiet night.
async function readNightlySnapshotTimes() {
  if (getHistoricalStoreProfile().mode !== "blob") return null;
  const entries = [
    ["historical_intelligence", HISTORICAL_STORE_KEY],
    ["expansion_reach", EXPANSION_STORE_KEY],
    ["audience_saturation", SATURATION_STORE_KEY],
    ["subject_line_history", SUBJECT_HISTORY_STORE_KEY]
  ];
  const results = {};
  await Promise.all(entries.map(async ([name, storeKey]) => {
    try {
      results[name] = await blobLastModified(storeKey);
    } catch (error) {
      results[name] = { exists: null, lastModified: null, error: error.message };
    }
  }));
  return results;
}

function getHistoricalStoreProfile() {
  if (getBlobToken()) return { mode: "blob", persistent: true };
  const redis = getRedisConfig();
  if (redis.url && redis.token) return { mode: "redis", persistent: true };
  if (!process.env.VERCEL) return { mode: "local_file", persistent: true };
  return { mode: "volatile", persistent: false };
}

async function redisCommand(command) {
  const redis = getRedisConfig();
  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.error) throw new Error(payload?.error || `Redis request failed (${response.status}).`);
  return payload.result;
}

async function readSnapshot(storeKey) {
  const profile = getHistoricalStoreProfile();
  if (profile.mode === "blob") {
    const stored = await blobRead(storeKey);
    if (stored) return stored;
    // Nothing in Blob yet: the first read after the switch can still find the
    // last snapshot Redis holds. Only an answer counts; a full or missing Redis
    // must not fail a read Blob has simply not been asked to serve yet.
    const redis = getRedisConfig();
    if (!redis.url || !redis.token) return null;
    try {
      const raw = await redisCommand(["GET", storeKey]);
      return raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : null;
    } catch {
      return null;
    }
  }
  if (profile.mode === "redis") {
    const raw = await redisCommand(["GET", storeKey]);
    return raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : null;
  }
  if (profile.mode === "local_file") {
    try { return JSON.parse(fs.readFileSync(LOCAL_PATHS[storeKey], "utf8")); } catch { return null; }
  }
  return volatileSnapshots.get(storeKey) || null;
}

async function writeSnapshot(storeKey, snapshot) {
  const profile = getHistoricalStoreProfile();
  if (profile.mode === "blob") {
    await blobWrite(storeKey, snapshot);
  } else if (profile.mode === "redis") {
    await redisCommand(["SET", storeKey, JSON.stringify(snapshot)]);
  } else if (profile.mode === "local_file") {
    const localPath = LOCAL_PATHS[storeKey];
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    // Written to a temp file and renamed, so a reader never sees a half-written
    // snapshot: the nightly job and a dashboard request can overlap.
    const tempPath = `${localPath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(snapshot, null, 2), "utf8");
    fs.renameSync(tempPath, localPath);
  } else {
    volatileSnapshots.set(storeKey, snapshot);
  }
  return snapshot;
}

const readHistoricalIntelligence = () => readSnapshot(HISTORICAL_STORE_KEY);
const writeHistoricalIntelligence = (snapshot) => writeSnapshot(HISTORICAL_STORE_KEY, snapshot);
const readExpansionReach = () => readSnapshot(EXPANSION_STORE_KEY);
const writeExpansionReach = (snapshot) => writeSnapshot(EXPANSION_STORE_KEY, snapshot);
const readAudienceSaturation = () => readSnapshot(SATURATION_STORE_KEY);
const writeAudienceSaturation = (snapshot) => writeSnapshot(SATURATION_STORE_KEY, snapshot);
const readSubjectLineHistory = () => readSnapshot(SUBJECT_HISTORY_STORE_KEY);
const writeSubjectLineHistory = (snapshot) => writeSnapshot(SUBJECT_HISTORY_STORE_KEY, snapshot);
const readSubjectLineTeam = () => readSnapshot(SUBJECT_TEAM_STORE_KEY);
const writeSubjectLineTeam = (snapshot) => writeSnapshot(SUBJECT_TEAM_STORE_KEY, snapshot);
const readSubjectLineTags = () => readSnapshot(SUBJECT_TAGS_STORE_KEY);
const writeSubjectLineTags = (snapshot) => writeSnapshot(SUBJECT_TAGS_STORE_KEY, snapshot);
const readAgentWatchdog = () => readSnapshot(AGENT_WATCHDOG_STORE_KEY);
const writeAgentWatchdog = (snapshot) => writeSnapshot(AGENT_WATCHDOG_STORE_KEY, snapshot);
const readAgentEmailChecks = () => readSnapshot(AGENT_EMAIL_CHECKS_STORE_KEY);
const writeAgentEmailChecks = (snapshot) => writeSnapshot(AGENT_EMAIL_CHECKS_STORE_KEY, snapshot);
const readAgentMorningBrief = () => readSnapshot(AGENT_MORNING_BRIEF_STORE_KEY);
const writeAgentMorningBrief = (snapshot) => writeSnapshot(AGENT_MORNING_BRIEF_STORE_KEY, snapshot);
const readAgentDayPlan = () => readSnapshot(AGENT_DAY_PLAN_STORE_KEY);
// The control room's agent runs: one document per run under agents/runs/, plus an index and the PC runner's heartbeat,
// so a run's progress, the page and the runner never write over each other's document.
function agentDocKey(pathname) {
  const clean = String(pathname || "").replace(/[^a-z0-9/._-]/gi, "");
  if (!/^agents\/[a-z0-9/._-]+\.json$/i.test(clean)) throw new Error("Not an agents document.");
  const key = `westpack:agents-doc:${clean}`;
  if (!BLOB_PATHS[key]) {
    BLOB_PATHS[key] = clean;
    LOCAL_PATHS[key] = path.join(process.cwd(), "data", clean.split("/").join("-"));
  }
  return key;
}
const readAgentDoc = (pathname) => readSnapshot(agentDocKey(pathname));
const writeAgentDoc = (pathname, doc) => writeSnapshot(agentDocKey(pathname), doc);
const writeAgentDayPlan = (snapshot) => writeSnapshot(AGENT_DAY_PLAN_STORE_KEY, snapshot);
// Blob only, never the Redis fallback: the stores read this on every page view (through the CDN), and a full Redis
// must not slow that down. Absent means "use signup/core/markets.js".
const readSignupControl = async () => (getHistoricalStoreProfile().mode === "blob" ? blobRead(SIGNUP_CONTROL_STORE_KEY) : readSnapshot(SIGNUP_CONTROL_STORE_KEY));
const writeSignupControl = (snapshot) => writeSnapshot(SIGNUP_CONTROL_STORE_KEY, snapshot);

module.exports = {
  getHistoricalStoreProfile,
  readHistoricalIntelligence,
  writeHistoricalIntelligence,
  readExpansionReach,
  writeExpansionReach,
  readAudienceSaturation,
  writeAudienceSaturation,
  readSubjectLineHistory,
  writeSubjectLineHistory,
  readSubjectLineTeam,
  writeSubjectLineTeam,
  readSubjectLineTags,
  writeSubjectLineTags,
  readAgentWatchdog,
  writeAgentWatchdog,
  readAgentEmailChecks,
  writeAgentEmailChecks,
  readAgentMorningBrief,
  writeAgentMorningBrief,
  readAgentDayPlan,
  writeAgentDayPlan,
  readAgentDoc,
  writeAgentDoc,
  readSignupControl,
  writeSignupControl,
  readNightlySnapshotTimes
};
