const { Pool } = require("pg");
const { convertSql, needsSsl, insertReturningId } = require("./sql");
const { LIVE_TABLES, POSTGRES_SCHEMA, postgresRlsStatements } = require("./schema");

function poolConfig(connectionString) {
  const config = { connectionString, max: 8 };
  if (needsSsl(connectionString)) {
    config.ssl = { rejectUnauthorized: false };
  }
  return config;
}

function wrapClient(queryable) {
  async function query(sql, args) {
    const converted = convertSql(sql, args, "postgres");
    return queryable.query(converted.text, converted.values);
  }

  return {
    dialect: "postgres",
    prepare(sql) {
      return {
        async get(...args) {
          const result = await query(sql, args);
          return result.rows[0];
        },
        async all(...args) {
          const result = await query(sql, args);
          return result.rows;
        },
        async run(...args) {
          let text = sql;
          if (insertReturningId(sql)) text = `${sql.replace(/;+\s*$/, "")} RETURNING id`;
          const result = await query(text, args);
          const id = result.rows[0] && result.rows[0].id != null ? Number(result.rows[0].id) : 0;
          return { lastInsertRowid: id, changes: result.rowCount };
        },
      };
    },
    async exec(sql) {
      await queryable.query(sql);
    },
  };
}

async function openPostgresStore(connectionString) {
  const pool = new Pool(poolConfig(connectionString));
  const base = wrapClient(pool);

  const store = {
    dialect: "postgres",
    pool,
    prepare(sql) {
      return base.prepare(sql);
    },
    exec(sql) {
      return base.exec(sql);
    },
    async transaction(fn) {
      const client = await pool.connect();
      const tx = wrapClient(client);
      try {
        await client.query("BEGIN");
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // The connection may already be broken; the original error is the one to throw.
        }
        throw error;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };

  await ensurePostgresSchema(store);
  return store;
}

async function postgresSchemaReady(store) {
  const placeholders = LIVE_TABLES.map(() => "?").join(", ");
  const row = await store.prepare(`
    SELECT count(*)::int AS n
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN (${placeholders})
  `).get(...LIVE_TABLES);
  return Boolean(row && Number(row.n) === LIVE_TABLES.length);
}

async function ensurePostgresSchema(store) {
  if (await postgresSchemaReady(store)) return;
  const statements = [POSTGRES_SCHEMA.trim(), ...postgresRlsStatements()].join("\n");
  await store.transaction(async (tx) => {
    await tx.exec(statements);
  });
}

module.exports = { openPostgresStore, poolConfig };
