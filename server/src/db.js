const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const config = require("./config");
const { hashPassword } = require("./auth");

function openLiveDb() {
  fs.mkdirSync(path.dirname(config.liveDbPath), { recursive: true });
  const db = new Database(config.liveDbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('fan', 'admin')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS balls (
      match_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      loop_number INTEGER NOT NULL,
      delivery_index INTEGER NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (match_id, seq)
    );
    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
    CREATE TABLE IF NOT EXISTS match_runtime (
      match_id TEXT PRIMARY KEY,
      last_seq INTEGER NOT NULL,
      next_delivery_index INTEGER NOT NULL,
      loop_number INTEGER NOT NULL,
      oldest_seq INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      loop_number INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over_no INTEGER NOT NULL,
      bucket TEXT NOT NULL,
      points INTEGER,
      result TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (match_id, user_id, loop_number, innings, over_no)
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chat_match_id ON chat_messages (match_id, id);
    CREATE TABLE IF NOT EXISTS ball_pitch_tags (
      match_id TEXT NOT NULL,
      delivery_index INTEGER NOT NULL,
      length_zone TEXT NOT NULL,
      line_zone TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      tagged_by INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (match_id, delivery_index)
    );
  `);
  seedUsers(db);
  return db;
}

function seedUsers(db) {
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
    insert.run({
      email: account.email.toLowerCase(),
      name: account.name,
      password_hash: hashPassword(account.password),
      role: account.role,
      created_at: now,
    });
  }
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

module.exports = { openLiveDb, openHistoryDb };
