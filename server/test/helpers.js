const fs = require("fs");
const os = require("os");
const path = require("path");

function prepareEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "krikbuzz-"));
  process.env.NODE_ENV = "test";
  process.env.TOKEN_SECRET = "test-token-secret-value";
  delete process.env.DATABASE_URL;
  process.env.LIVE_DB_PATH = path.join(dir, "live.sqlite");
  process.env.HISTORY_DB_PATH = path.resolve(__dirname, "../../data/history.sqlite");
  process.env.DEMO_MATCH_PATH = path.resolve(__dirname, "../../data/demo_match.json");
  process.env.SIMULATOR_ENABLED = "false";
  process.env.BALL_RETENTION = "5000";
  process.env.SEED_FAN_EMAIL = "fan@krikbuzz.local";
  process.env.SEED_FAN_PASSWORD = "fan-password-1";
  process.env.SEED_FAN_NAME = "Test Fan";
  process.env.SEED_ADMIN_EMAIL = "admin@krikbuzz.local";
  process.env.SEED_ADMIN_PASSWORD = "admin-password-1";
  process.env.SEED_ADMIN_NAME = "Test Admin";
  process.env.PORT = "0";
  return dir;
}

module.exports = { prepareEnv };
