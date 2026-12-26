function createChatStore(liveDb) {
  const insert = liveDb.prepare(`
    INSERT INTO chat_messages (match_id, user_id, name, text, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const recent = liveDb.prepare(`
    SELECT id, name, text, created_at AS "createdAt"
    FROM chat_messages WHERE match_id = ?
    ORDER BY id DESC LIMIT 50
  `);

  async function list(matchId) {
    return (await recent.all(matchId))
      .map((row) => ({
        id: Number(row.id),
        name: row.name,
        text: row.text,
        createdAt: row.createdat ?? row.createdAt,
      }))
      .reverse();
  }

  async function add(matchId, user, text) {
    const createdAt = new Date().toISOString();
    const info = await insert.run(matchId, user.id, user.name, text, createdAt);
    return { id: Number(info.lastInsertRowid), name: user.name, text, createdAt };
  }

  return { list, add };
}

module.exports = { createChatStore };
