const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const config = require("./config");
const { hashPassword } = require("./auth");
const { openSqliteStore } = require("./storage/sqliteStore");
const { openPostgresStore } = require("./storage/postgresStore");

function liveDatabaseUrl() {
  return String(process.env.DATABASE_URL || "").trim();
}

function requestedLiveDbPath() {
  if (process.env.LIVE_DB_PATH) {
    return path.resolve(config.root, process.env.LIVE_DB_PATH);
  }
  return config.liveDbPath;
}

async function seedUsers(db) {
  const insert = db.prepare(`
    INSERT INTO users (email, name, password_hash, role, created_at)
    VALUES (@email, @name, @password_hash, @role, @created_at)
    ON CONFLICT(email) DO UPDATE SET
      name = excluded.name,
      password_hash = excluded.password_hash,
      role = excluded.role
  `);
  const now = new Date().toISOString();
  for (const account of [config.seedFan, config.seedAdmin]) {
    if (!account.email || !account.password) continue;
    await insert.run({
      email: account.email.toLowerCase(),
      name: account.name,
      password_hash: hashPassword(account.password),
      role: account.role,
      created_at: now,
    });
  }
}

async function resolveTokenSecret(db) {
  if (process.env.TOKEN_SECRET) {
    config.tokenSecret = process.env.TOKEN_SECRET;
    return config.tokenSecret;
  }
  if ((process.env.NODE_ENV || config.nodeEnv) === "test") {
    config.tokenSecret = config.tokenSecret || "test-token-secret";
    return config.tokenSecret;
  }
  const existing = await db.prepare("SELECT value FROM app_kv WHERE key = ?").get("token_secret");
  if (existing && existing.value) {
    config.tokenSecret = existing.value;
    return config.tokenSecret;
  }
  const crypto = require("crypto");
  const generated = crypto.randomBytes(32).toString("hex");
  await db.prepare(`
    INSERT INTO app_kv (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run("token_secret", generated);
  config.tokenSecret = generated;
  return generated;
}

async function openLiveDb() {
  const databaseUrl = liveDatabaseUrl();
  const db = databaseUrl
    ? await openPostgresStore(databaseUrl)
    : openSqliteStore(requestedLiveDbPath());
  await seedUsers(db);
  await resolveTokenSecret(db);
  return db;
}

function openHistoryDb() {
  if (!fs.existsSync(config.historyDbPath)) {
    throw new Error(
      `History database missing at ${config.historyDbPath}. Run python3 scripts/build_history.py`
    );
  }
  const db = new Database(config.historyDbPath, { readonly: true, fileMustExist: true });
  return db;
}

module.exports = { openLiveDb, openHistoryDb, liveDatabaseUrl, resolveTokenSecret };
