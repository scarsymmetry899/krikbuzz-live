const fs = require("fs");
const path = require("path");
const config = require("./config");
const { FACTS_VERSION, buildFacts } = require("./facts");
const { writeLine } = require("./fallback");
const { validateLine } = require("./validator");
const { templatize, fillTemplate, samePlaceholders, hasBareNumberOrName } = require("./placeholders");

function seedPath() {
  return path.resolve(__dirname, "../../data/commentary_seed.json");
}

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
  const demo = matchStore.demoMatch;
  let queue = Promise.resolve();
  let windowStart = Date.now();
  let windowCount = 0;
  let backoffUntil = 0;
  const lineMemo = [];

  loadSeed();

  function loadSeed() {
    const file = seedPath();
    if (!fs.existsSync(file)) return;
    const seed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (seed.factsVersion !== FACTS_VERSION || !Array.isArray(seed.lines)) return;
    for (const row of seed.lines) {
      if (row && row.source === "ai" && row.text) {
        writeCache.run(row.deliveryIndex, FACTS_VERSION, row.text, "ai");
      }
    }
  }

  function historyForIndex(index) {
    const delivery = demo.deliveries[index];
    const deliveries = demo.deliveries.slice(0, index + 1);
    const stateRuns = deliveries.reduce((sum, ball) => sum, 0);
    void stateRuns;
    const { computeMatchState } = require("./scoring");
    const state = computeMatchState(deliveries);
    return history.forBall(delivery, {
      ground: demo.ground,
      targetRuns: demo.targetRuns,
      score: state.score,
    });
  }

  function factsForIndex(index) {
    const deliveries = demo.deliveries.slice(0, index + 1);
    return buildFacts({
      deliveries,
      deliveryIndex: index,
      history: historyForIndex(index),
      targetRuns: demo.targetRuns,
    });
  }

  function lineForIndex(index) {
    if (lineMemo[index]) return lineMemo[index];
    const previous = [];
    for (let i = 0; i < index; i += 1) previous.push(lineForIndex(i).written);
    const facts = factsForIndex(index);
    const written = writeLine(facts, previous);
    facts.line = written.text;
    facts.shape = written.shape;
    facts.historyKey = written.historyKey;
    for (const match of written.text.matchAll(/\d+(?:\.\d+)?/g)) {
      if (!facts.allowedNumbers.includes(match[0])) facts.allowedNumbers.push(match[0]);
    }
    facts.bindings.push(
      {
        id: "batter-score",
        text: `${facts.batter} reaches ${facts.batterRuns} from ${facts.batterBalls} balls`,
        names: [facts.batter],
        numbers: [String(facts.batterRuns), String(facts.batterBalls)],
      },
      {
        id: "h2h-batter",
        text: facts.h2h ? `${facts.batter} scored ${facts.h2h.runs} from ${facts.h2h.balls} balls` : "",
        names: [facts.batter],
        numbers: facts.h2h ? [String(facts.h2h.runs), String(facts.h2h.balls)] : [],
      },
      {
        id: "dismissed",
        text: facts.dismissedName ? `${facts.dismissedName} made ${facts.dismissedRuns} from ${facts.dismissedBalls} balls` : "",
        names: [facts.dismissedName].filter(Boolean),
        numbers: facts.dismissedName ? [String(facts.dismissedRuns), String(facts.dismissedBalls)] : [],
      },
      {
        id: "stand",
        text: `stand of ${facts.partnershipBefore.runs} runs from ${facts.partnershipBefore.balls} balls`,
        names: [],
        numbers: [String(facts.partnershipBefore.runs), String(facts.partnershipBefore.balls)],
      },
      {
        id: "spell",
        text: facts.spell ? `${facts.spell.wickets} wickets for ${facts.spell.runs} runs` : "",
        names: [facts.bowler],
        numbers: facts.spell ? [String(facts.spell.wickets), String(facts.spell.runs)] : [],
      },
      {
        id: "over-cost",
        text: facts.over ? `${facts.over.runs} runs` : "",
        names: [],
        numbers: facts.over ? [String(facts.over.runs), String(facts.over.overNumber)] : [],
      },
      {
        id: "chase",
        text: facts.chaseAfter ? `${facts.chaseAfter.needed} runs from ${facts.chaseAfter.ballsLeft} balls` : "",
        names: [],
        numbers: facts.chaseAfter
          ? [String(facts.chaseAfter.needed), String(facts.chaseAfter.ballsLeft), String(facts.chaseAfter.requiredRate), String(facts.score.runs), String(facts.wicketsLeft || ""), String(facts.ballsLeft)]
          : [],
      },
      {
        id: "phase-hist",
        text: facts.phaseSample ? `${facts.phaseSample.runs} from ${facts.phaseSample.balls} balls` : "",
        names: [facts.batter],
        numbers: facts.phaseSample ? [String(facts.phaseSample.runs), String(facts.phaseSample.balls)] : [],
      },
      {
        id: "h2h-bowler",
        text: facts.h2h ? `${facts.bowler} dismissed him ${facts.h2h.bowlerWickets || 0} times` : "",
        names: [facts.bowler],
        numbers: facts.h2h ? [String(facts.h2h.bowlerWickets || 0)] : [],
      }
    );
    lineMemo[index] = { facts, written };
    return lineMemo[index];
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

  async function rephrase(facts, codeLine) {
    const packed = templatize(codeLine, [...facts.allowedNames, ...knownNames]);
    const prompt = [
      "Rephrase this cricket commentary in one or two short sentences.",
      "Keep every placeholder token exactly as written, including braces.",
      "Do not add names, numbers, or new facts.",
      "Do not mention line, length, bounce, shot type, fielders, crowd, weather, or emotion.",
      packed.template,
    ].join("\n");
    const raw = await Promise.race([
      provider.complete(prompt),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), config.commentaryTimeoutMs)),
    ]);
    const candidate = String(raw || "").trim();
    if (!samePlaceholders(packed.template, candidate)) return null;
    if (hasBareNumberOrName(candidate, knownNames)) return null;
    const filled = fillTemplate(candidate, packed.nameMap, packed.numberMap);
    const checked = validateLine(filled, facts, knownNames);
    if (!checked.ok) return null;
    return filled;
  }

  async function wordIndex(index) {
    const cached = readCache.get(index, FACTS_VERSION);
    if (cached && cached.source === "ai") return { text: cached.text, source: "cache" };

    const { facts, written } = lineForIndex(index);
    const fallback = written.text;
    if (!provider || provider.name === "none" || !allowCall()) {
      return { text: fallback, source: "fallback", facts };
    }

    try {
      const aiText = await rephrase(facts, fallback);
      if (!aiText) return { text: fallback, source: "fallback", facts };
      writeCache.run(index, FACTS_VERSION, aiText, "ai");
      return { text: aiText, source: "ai", facts };
    } catch (error) {
      if (error.status === 429) backoffUntil = Date.now() + 15000;
      return { text: fallback, source: "fallback", facts };
    }
  }

  function schedule(ball, hub) {
    queue = queue
      .then(async () => {
        const line = await wordIndex(ball.deliveryIndex);
        const facts = lineForIndex(ball.deliveryIndex).facts;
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
      })
      .catch(() => null);
    return queue;
  }

  function prewarm() {
    if (!provider || provider.name === "none") return Promise.resolve();
    queue = queue.then(async () => {
      for (let index = 0; index < demo.deliveries.length; index += 1) {
        const cached = readCache.get(index, FACTS_VERSION);
        if (cached && cached.source === "ai") continue;
        await wordIndex(index);
        const after = readCache.get(index, FACTS_VERSION);
        if (!after && Date.now() < backoffUntil) break;
      }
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

  function factsForBall(ball) {
    return lineForIndex(ball.deliveryIndex).facts;
  }

  return { schedule, get, attach, factsForBall, factsForIndex, lineForIndex, prewarm, provider, wordIndex };
}

module.exports = { createCommentary, seedPath };
