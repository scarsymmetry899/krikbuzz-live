const path = require("path");
const fs = require("fs");

function loadDotEnv() {
  const envPath = path.resolve(__dirname, "../../.env");
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadDotEnv();

const root = path.resolve(__dirname, "../..");

module.exports = {
  root,
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || "development",
  tokenSecret: process.env.TOKEN_SECRET || (process.env.NODE_ENV === "test" ? "test-token-secret" : ""),
  databaseUrl: String(process.env.DATABASE_URL || "").trim(),
  liveDbPath: path.resolve(root, process.env.LIVE_DB_PATH || "./data/live.sqlite"),
  historyDbPath: path.resolve(root, process.env.HISTORY_DB_PATH || "./data/history.sqlite"),
  demoMatchPath: path.resolve(root, process.env.DEMO_MATCH_PATH || "./data/demo_match.json"),
  onVercel: Boolean(process.env.VERCEL),
  simulatorEnabled:
    !process.env.VERCEL && String(process.env.SIMULATOR_ENABLED ?? "true") !== "false",
  catchUpEnabled: Boolean(process.env.VERCEL) || process.env.CATCH_UP_ENABLED === "true",
  // Remote Postgres / Vercel pay a network round-trip per query. Keep each
  // request short so catch-up cannot run into the 30s serverless timeout.
  catchUpMaxBalls: Number(
    process.env.CATCH_UP_MAX_BALLS ||
      (process.env.VERCEL || String(process.env.DATABASE_URL || "").trim() ? 3 : 20)
  ),
  catchUpBudgetMs: Number(
    process.env.CATCH_UP_BUDGET_MS ||
      (process.env.VERCEL || String(process.env.DATABASE_URL || "").trim() ? 3500 : 18000)
  ),
  simulatorIntervalMs: Number(process.env.SIMULATOR_INTERVAL_MS || 3000),
  ballRetention: Number(process.env.BALL_RETENTION || 5000),
  geminiApiKey: String(process.env.GEMINI_API_KEY || "").trim(),
  geminiModel: String(process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim() || "gemini-3.5-flash-lite",
  commentaryTimeoutMs: Number(process.env.COMMENTARY_TIMEOUT_MS || 2500),
  commentaryPerMinute: Number(process.env.COMMENTARY_PER_MINUTE || 8),
  askPerMinute: Number(process.env.ASK_PER_MINUTE || 10),
  seedFan: {
    email: process.env.SEED_FAN_EMAIL || "",
    password: process.env.SEED_FAN_PASSWORD || "",
    name: process.env.SEED_FAN_NAME || "Test Fan",
    role: "fan",
  },
  seedAdmin: {
    email: process.env.SEED_ADMIN_EMAIL || "",
    password: process.env.SEED_ADMIN_PASSWORD || "",
    name: process.env.SEED_ADMIN_NAME || "Test Admin",
    role: "admin",
  },
};
