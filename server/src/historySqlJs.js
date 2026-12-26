const fs = require("fs");

function wrapSqlJs(db) {
  return {
    prepare(sql) {
      return {
        get(...args) {
          const stmt = db.prepare(sql);
          try {
            if (args.length) stmt.bind(args);
            if (!stmt.step()) return undefined;
            return stmt.getAsObject();
          } finally {
            stmt.free();
          }
        },
        all(...args) {
          const stmt = db.prepare(sql);
          const rows = [];
          try {
            if (args.length) stmt.bind(args);
            while (stmt.step()) rows.push(stmt.getAsObject());
            return rows;
          } finally {
            stmt.free();
          }
        },
      };
    },
    close() {
      db.close();
    },
  };
}

async function openHistoryWithSqlJs(historyDbPath) {
  const initSqlJs = require("sql.js");
  const SQL = await initSqlJs();
  const file = fs.readFileSync(historyDbPath);
  return wrapSqlJs(new SQL.Database(file));
}

module.exports = { openHistoryWithSqlJs, wrapSqlJs };
