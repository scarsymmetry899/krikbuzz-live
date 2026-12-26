const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { prepareEnv } = require("./helpers");

prepareEnv();

const { convertSql, needsSsl, insertReturningId } = require("../src/storage/sql");
const { LIVE_TABLES, postgresRlsStatements, POSTGRES_SCHEMA } = require("../src/storage/schema");
const { resolveLiveDbPath } = require("../src/storage/sqliteStore");
const { poolConfig } = require("../src/storage/postgresStore");
const { openLiveDb } = require("../src/db");
const { createMatchStore, loadDemoMatch } = require("../src/matchStore");
const { createHistory } = require("../src/history");
const { openHistoryDb } = require("../src/db");
const { createChatStore } = require("../src/chat");
const { createPitchTagStore } = require("../src/pitchTags");

describe("storage adapter helpers", () => {
  it("converts SQLite placeholders to Postgres parameters", () => {
    const positional = convertSql("SELECT * FROM balls WHERE match_id = ? AND seq > ?", ["demo", 4], "postgres");
    assert.equal(positional.text, "SELECT * FROM balls WHERE match_id = $1 AND seq > $2");
    assert.deepEqual(positional.values, ["demo", 4]);

    const named = convertSql(
      "INSERT INTO match_runtime (match_id, last_seq) VALUES (@match_id, @last_seq)",
      [{ match_id: "demo", last_seq: 3 }],
      "postgres"
    );
    assert.equal(named.text, "INSERT INTO match_runtime (match_id, last_seq) VALUES ($1, $2)");
    assert.deepEqual(named.values, ["demo", 3]);
  });

  it("uses TLS for remote and Supabase hosts", () => {
    assert.equal(needsSsl("postgresql://krikbuzz@127.0.0.1:5432/krikbuzz"), false);
    assert.equal(needsSsl("postgresql://postgres@db.vjjuhnqecgsycqnxnpvl.supabase.co:5432/postgres"), true);
    const remote = poolConfig("postgresql://postgres@db.example.supabase.co:5432/postgres");
    assert.deepEqual(remote.ssl, { rejectUnauthorized: false });
    const local = poolConfig("postgresql://krikbuzz@127.0.0.1:5432/krikbuzz");
    assert.equal(local.ssl, undefined);
  });

  it("asks Postgres to return ids for serial inserts", () => {
    assert.equal(insertReturningId("INSERT INTO users (email) VALUES (?)"), true);
    assert.equal(insertReturningId("INSERT INTO balls (match_id) VALUES (?)"), false);
  });

  it("enables row level security on every live table", () => {
    const statements = postgresRlsStatements();
    assert.equal(statements.length, LIVE_TABLES.length);
    for (const table of LIVE_TABLES) {
      assert.match(POSTGRES_SCHEMA, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`));
      assert.ok(statements.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`));
    }
  });

  it("falls back to a writable temp path when the app folder cannot be written", () => {
    const blockedFile = path.join(os.tmpdir(), `krikbuzz-not-dir-${Date.now()}`);
    fs.writeFileSync(blockedFile, "not a directory");
    const resolved = resolveLiveDbPath(path.join(blockedFile, "live.sqlite"));
    assert.equal(resolved.startsWith(os.tmpdir()), true);
    assert.equal(path.basename(resolved), "krikbuzz-live.sqlite");
  });
});

async function exerciseStore(liveDb) {
  assert.ok(liveDb.dialect === "sqlite" || liveDb.dialect === "postgres");
  const history = createHistory(openHistoryDb());
  const matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
  await matchStore.ensureRuntime("demo");
  const before = await matchStore.snapshot("demo");
  const ball = await matchStore.emitNextBall("demo");
  assert.equal(ball.seq, before.lastSeq + 1);
  const listed = await matchStore.listBallsSince("demo", ball.seq - 1);
  assert.equal(listed[0].seq, ball.seq);

  const chat = createChatStore(liveDb);
  const user = await liveDb.prepare("SELECT * FROM users WHERE email = ?").get("fan@krikbuzz.local");
  assert.ok(user);
  const message = await chat.add("demo", user, "Storage adapter check");
  assert.equal(message.text, "Storage adapter check");
  const messages = await chat.list("demo");
  assert.equal(messages.at(-1).text, "Storage adapter check");

  const tags = createPitchTagStore(liveDb);
  const saved = await tags.save("demo", 0, { lengthZone: "good", lineZone: "off", x: 0.4, y: 0.5 }, user.id);
  assert.equal(saved.lengthZone, "good");
  const loaded = await tags.get("demo", 0);
  assert.equal(loaded.lineZone, "off");
}

describe("sqlite storage adapter", () => {
  let liveDb;

  before(async () => {
    delete process.env.DATABASE_URL;
    liveDb = await openLiveDb();
  });

  after(async () => {
    if (liveDb) await liveDb.close();
  });

  it("opens SQLite when DATABASE_URL is unset and persists live rows", async () => {
    assert.equal(liveDb.dialect, "sqlite");
    assert.equal(fs.existsSync(liveDb.liveDbPath), true);
    await exerciseStore(liveDb);
  });
});

describe("postgres storage adapter", () => {
  const databaseUrl = process.env.TEST_DATABASE_URL || "";
  let liveDb;

  before(async () => {
    if (!databaseUrl) return;
    process.env.DATABASE_URL = databaseUrl;
    liveDb = await openLiveDb();
  });

  after(async () => {
    if (liveDb) await liveDb.close();
    delete process.env.DATABASE_URL;
  });

  it("opens Postgres when DATABASE_URL is set and persists live rows", async (t) => {
    if (!databaseUrl) {
      t.skip("TEST_DATABASE_URL is not set");
      return;
    }
    assert.equal(liveDb.dialect, "postgres");
    await exerciseStore(liveDb);

    for (const table of LIVE_TABLES) {
      const row = await liveDb.prepare(`
        SELECT c.relrowsecurity AS rls
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = ?
      `).get(table);
      assert.equal(row.rls, true, `${table} should have RLS enabled`);
    }
  });
});
