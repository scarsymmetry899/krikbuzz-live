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

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

const root = path.resolve(__dirname, "../..");

module.exports = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || "development",
  tokenSecret: required("TOKEN_SECRET", process.env.NODE_ENV === "test" ? "test-token-secret" : ""),
  liveDbPath: path.resolve(root, process.env.LIVE_DB_PATH || "./data/live.sqlite"),
  historyDbPath: path.resolve(root, process.env.HISTORY_DB_PATH || "./data/history.sqlite"),
  demoMatchPath: path.resolve(root, process.env.DEMO_MATCH_PATH || "./data/demo_match.json"),
  simulatorEnabled: String(process.env.SIMULATOR_ENABLED ?? "true") !== "false",
  simulatorIntervalMs: Number(process.env.SIMULATOR_INTERVAL_MS || 3000),
  ballRetention: Number(process.env.BALL_RETENTION || 5000),
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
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
