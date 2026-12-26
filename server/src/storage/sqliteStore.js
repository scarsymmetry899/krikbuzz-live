const fs = require("fs");
const os = require("os");
const path = require("path");
const { SQLITE_SCHEMA } = require("./schema");

function createQueue() {
  let tail = Promise.resolve();
  return function enqueue(fn) {
    const run = tail.then(fn, fn);
    tail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };
}

function canWriteDir(dir) {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    const probe = path.join(dir, `.krikbuzz-write-${process.pid}`);
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveLiveDbPath(requestedPath) {
  const resolved = path.resolve(requestedPath);
  if (canWriteDir(path.dirname(resolved))) return resolved;
  const fallback = path.join(os.tmpdir(), "krikbuzz-live.sqlite");
  fs.mkdirSync(path.dirname(fallback), { recursive: true });
  return fallback;
}

function wrapStatement(stmt, enqueue, inTx) {
  function runNow(method, args) {
    if (method === "run") {
      const info = args.length === 1 && args[0] && typeof args[0] === "object" && !Array.isArray(args[0])
        ? stmt.run(args[0])
        : stmt.run(...args);
      return { lastInsertRowid: Number(info.lastInsertRowid), changes: info.changes };
    }
    if (args.length === 1 && args[0] && typeof args[0] === "object" && !Array.isArray(args[0])) {
      return stmt[method](args[0]);
    }
    return stmt[method](...args);
  }

  return {
    get(...args) {
      const work = async () => runNow("get", args);
      return inTx() ? work() : enqueue(work);
    },
    all(...args) {
      const work = async () => runNow("all", args);
      return inTx() ? work() : enqueue(work);
    },
    run(...args) {
      const work = async () => runNow("run", args);
      return inTx() ? work() : enqueue(work);
    },
  };
}

function openSqliteStore(requestedPath) {
  const Database = require("better-sqlite3");
  const liveDbPath = resolveLiveDbPath(requestedPath);
  const db = new Database(liveDbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SQLITE_SCHEMA);

  const enqueue = createQueue();
  let txDepth = 0;
  const inTx = () => txDepth > 0;

  const store = {
    dialect: "sqlite",
    liveDbPath,
    prepare(sql) {
      return wrapStatement(db.prepare(sql), enqueue, inTx);
    },
    exec(sql) {
      const work = async () => {
        db.exec(sql);
      };
      return inTx() ? work() : enqueue(work);
    },
    transaction(fn) {
      return enqueue(async () => {
        txDepth += 1;
        db.exec("BEGIN");
        try {
          const result = await fn(store);
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        } finally {
          txDepth -= 1;
        }
      });
    },
    async close() {
      db.close();
    },
  };

  return store;
}

module.exports = { openSqliteStore, resolveLiveDbPath, canWriteDir };
