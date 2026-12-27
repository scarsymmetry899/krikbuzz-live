const LENGTH_ZONES = ["yorker", "full", "good", "short"];
const LINE_ZONES = ["wide_off", "outside_off", "off", "middle", "leg", "down_leg"];

const LENGTH_LABEL = {
  yorker: "yorker",
  full: "full length",
  good: "good length",
  short: "short",
};

const LINE_LABEL = {
  wide_off: "wide off",
  outside_off: "outside off",
  off: "off stump",
  middle: "middle stump",
  leg: "leg stump",
  down_leg: "down the leg",
};

function inUnit(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function lengthFromY(y) {
  if (y < 0.18) return "yorker";
  if (y < 0.38) return "full";
  if (y < 0.68) return "good";
  return "short";
}

function lineFromX(x) {
  const index = Math.min(LINE_ZONES.length - 1, Math.floor(x * LINE_ZONES.length));
  return LINE_ZONES[index];
}

function pitchLabel(tag) {
  if (!tag) return "";
  const length = LENGTH_LABEL[tag.lengthZone] || tag.lengthZone;
  const line = LINE_LABEL[tag.lineZone] || tag.lineZone;
  return `${length}, ${line}`;
}

function publicTag(row) {
  if (!row) return null;
  return {
    matchId: row.match_id,
    deliveryIndex: row.delivery_index,
    lengthZone: row.length_zone,
    lineZone: row.line_zone,
    x: row.x,
    y: row.y,
    taggedBy: row.tagged_by,
    updatedAt: row.updated_at,
    label: pitchLabel({ lengthZone: row.length_zone, lineZone: row.line_zone }),
  };
}

function validateTag(body) {
  const x = Number(body?.x);
  const y = Number(body?.y);
  if (!inUnit(x) || !inUnit(y)) {
    return { error: "x and y must be numbers from 0 to 1" };
  }
  const lengthZone = body?.length_zone || body?.lengthZone || lengthFromY(y);
  const lineZone = body?.line_zone || body?.lineZone || lineFromX(x);
  if (!LENGTH_ZONES.includes(lengthZone)) {
    return { error: "length_zone must be yorker, full, good or short" };
  }
  if (!LINE_ZONES.includes(lineZone)) {
    return { error: "line_zone must be wide_off, outside_off, off, middle, leg or down_leg" };
  }
  return { x, y, lengthZone, lineZone };
}

function createPitchTagStore(liveDb) {
  const listStmt = liveDb.prepare(`
    SELECT * FROM ball_pitch_tags WHERE match_id = ? ORDER BY delivery_index ASC
  `);
  const getStmt = liveDb.prepare(`
    SELECT * FROM ball_pitch_tags WHERE match_id = ? AND delivery_index = ?
  `);
  const upsertStmt = liveDb.prepare(`
    INSERT INTO ball_pitch_tags (
      match_id, delivery_index, length_zone, line_zone, x, y, tagged_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_id, delivery_index) DO UPDATE SET
      length_zone = excluded.length_zone,
      line_zone = excluded.line_zone,
      x = excluded.x,
      y = excluded.y,
      tagged_by = excluded.tagged_by,
      updated_at = excluded.updated_at
  `);
  const deleteStmt = liveDb.prepare(`
    DELETE FROM ball_pitch_tags WHERE match_id = ? AND delivery_index = ?
  `);

  async function list(matchId) {
    return (await listStmt.all(matchId)).map(publicTag);
  }

  async function listMap(matchId) {
    const rows = await listStmt.all(matchId);
    const map = new Map();
    for (const row of rows) {
      map.set(Number(row.delivery_index), publicTag(row));
    }
    return map;
  }

  async function get(matchId, deliveryIndex) {
    return publicTag(await getStmt.get(matchId, deliveryIndex));
  }

  async function save(matchId, deliveryIndex, tag, taggedBy) {
    const updatedAt = new Date().toISOString();
    await upsertStmt.run(
      matchId,
      deliveryIndex,
      tag.lengthZone,
      tag.lineZone,
      tag.x,
      tag.y,
      taggedBy,
      updatedAt
    );
    return get(matchId, deliveryIndex);
  }

  async function clear(matchId, deliveryIndex) {
    const existing = await get(matchId, deliveryIndex);
    await deleteStmt.run(matchId, deliveryIndex);
    return existing;
  }

  return { list, listMap, get, save, clear };
}

module.exports = {
  LENGTH_ZONES,
  LINE_ZONES,
  lengthFromY,
  lineFromX,
  pitchLabel,
  validateTag,
  createPitchTagStore,
};
