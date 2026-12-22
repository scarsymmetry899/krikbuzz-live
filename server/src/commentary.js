const config = require("./config");
const { FACTS_VERSION, buildFacts } = require("./facts");
const { fallbackLine } = require("./fallback");
const { validateLine } = require("./validator");

function createCommentary({ liveDb, history, matchStore, provider }) {
  liveDb.exec(`
    CREATE TABLE IF NOT EXISTS commentary_cache (
      delivery_index INTEGER NOT NULL,
      facts_version TEXT NOT NULL,
      text TEXT NOT NULL,
      source TEXT NOT NULL,
      PRIMARY KEY (delivery_index, facts_version)
    );
    CREATE TABLE IF NOT EXISTS commentary (
      match_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      text TEXT NOT NULL,
      source TEXT NOT NULL,
      facts_json TEXT NOT NULL,
      PRIMARY KEY (match_id, seq)
    );
  `);

  const readCache = liveDb.prepare(
    "SELECT text, source FROM commentary_cache WHERE delivery_index = ? AND facts_version = ?"
  );
  const writeCache = liveDb.prepare(`
    INSERT INTO commentary_cache (delivery_index, facts_version, text, source)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(delivery_index, facts_version) DO UPDATE SET text = excluded.text, source = excluded.source
  `);
  const writeCommentary = liveDb.prepare(`
    INSERT INTO commentary (match_id, seq, text, source, facts_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(match_id, seq) DO UPDATE SET text = excluded.text, source = excluded.source, facts_json = excluded.facts_json
  `);
  const readCommentary = liveDb.prepare("SELECT text, source, facts_json FROM commentary WHERE match_id = ? AND seq = ?");

  const knownNames = matchStore.demoMatch.players.map((player) => player.name);
  let previousFactIds = [];
  let queue = Promise.resolve();
  let windowStart = Date.now();
  let windowCount = 0;
  let backoffUntil = 0;

  function deliveriesForBall(ball) {
    const runtimeLoop = ball.loopNumber;
    return matchStore.loopDeliveriesUntil("demo", runtimeLoop, ball.seq);
  }

  function factsForBall(ball) {
    const deliveries = deliveriesForBall(ball).map((item) => item.delivery);
    return buildFacts({
      delivery: ball.delivery,
      deliveries,
      deliveryIndex: ball.deliveryIndex,
      history: ball.history,
      targetRuns: matchStore.demoMatch.targetRuns,
      previousFactIds,
    });
  }

  function allowCall() {
    const now = Date.now();
    if (now < backoffUntil) return false;
    if (now - windowStart > 60000) {
      windowStart = now;
      windowCount = 0;
    }
    if (windowCount >= config.commentaryPerMinute) return false;
    windowCount += 1;
    return true;
  }

  async function wordFacts(facts, seq) {
    const cached = readCache.get(facts.deliveryIndex, FACTS_VERSION);
    if (cached) return { text: cached.text, source: "cache" };

    const fallback = fallbackLine(facts, seq);
    if (!provider || provider.name === "none" || !allowCall()) {
      writeCache.run(facts.deliveryIndex, FACTS_VERSION, fallback, "fallback");
      return { text: fallback, source: "fallback" };
    }

    const prompt = [
      "Write one short commentary sentence.",
      "Use only the facts below. Do not add any number, name, or event that is not in the facts.",
      "Do not mention line, length, bounce, shot type, fielders, crowd, weather, or emotion.",
      "Facts:",
      ...facts.facts.map((fact) => `- ${fact.text}`),
    ].join("\n");

    try {
      const text = await Promise.race([
        provider.complete(prompt),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), config.commentaryTimeoutMs)),
      ]);
      const checked = validateLine(text, facts, knownNames);
      if (!checked.ok) {
        writeCache.run(facts.deliveryIndex, FACTS_VERSION, fallback, "fallback");
        return { text: fallback, source: "fallback" };
      }
      writeCache.run(facts.deliveryIndex, FACTS_VERSION, text, "ai");
      return { text, source: "ai" };
    } catch (error) {
      if (error.status === 429) backoffUntil = Date.now() + 15000;
      writeCache.run(facts.deliveryIndex, FACTS_VERSION, fallback, "fallback");
      return { text: fallback, source: "fallback" };
    }
  }

  function schedule(ball, hub) {
    queue = queue.then(async () => {
      const facts = factsForBall(ball);
      previousFactIds = facts.factIds;
      const line = await wordFacts(facts, ball.seq);
      writeCommentary.run(ball.matchId, ball.seq, line.text, line.source, JSON.stringify(facts));
      if (hub) {
        hub.broadcastCommentary(ball.matchId, {
          type: "commentary",
          seq: ball.seq,
          text: line.text,
          source: line.source,
        });
      }
      return line;
    }).catch(() => null);
    return queue;
  }

  function get(matchId, seq) {
    const row = readCommentary.get(matchId, seq);
    if (!row) return null;
    return { text: row.text, source: row.source, facts: JSON.parse(row.facts_json) };
  }

  function attach(ball) {
    const row = get(ball.matchId, ball.seq);
    return { ...ball, commentary: row ? { text: row.text, source: row.source } : null };
  }

  return { schedule, get, attach, factsForBall, provider };
}

module.exports = { createCommentary };
