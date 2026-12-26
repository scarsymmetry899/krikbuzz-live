function isNamedParams(args) {
  return (
    args.length === 1 &&
    args[0] &&
    typeof args[0] === "object" &&
    !Array.isArray(args[0]) &&
    !(args[0] instanceof Date) &&
    !Buffer.isBuffer(args[0])
  );
}

function convertSql(sql, args, dialect) {
  if (dialect !== "postgres") {
    if (isNamedParams(args)) return { text: sql, values: args[0], named: true };
    return { text: sql, values: args, named: false };
  }

  if (isNamedParams(args)) {
    const values = [];
    const text = sql.replace(/@([A-Za-z_][A-Za-z0-9_]*)/g, (_match, name) => {
      values.push(args[0][name]);
      return `$${values.length}`;
    });
    return { text, values, named: true };
  }

  let index = 0;
  const text = sql.replace(/\?/g, () => {
    index += 1;
    return `$${index}`;
  });
  return { text, values: args, named: false };
}

function needsSsl(connectionString) {
  try {
    const url = new URL(connectionString);
    const host = (url.hostname || "").toLowerCase();
    if (!host || host === "localhost" || host === "127.0.0.1" || host === "::1") return false;
    return true;
  } catch {
    return /supabase|pooler\.|amazonaws|neon\.tech/i.test(String(connectionString || ""));
  }
}

function insertReturningId(sql) {
  return (
    /^\s*insert\s+into\s+(users|predictions|chat_messages)\b/i.test(sql) &&
    !/\breturning\b/i.test(sql)
  );
}

module.exports = { isNamedParams, convertSql, needsSsl, insertReturningId };
