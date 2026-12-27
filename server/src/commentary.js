const fs = require("fs");
const path = require("path");
const config = require("./config");
const { FACTS_VERSION, buildFacts } = require("./facts");
const { writeLine } = require("./fallback");
const { validateLine, validateAiTail } = require("./validator");
const {
  splitOpening,
  tokenValues,
  templatizeExplanation,
  validateExplanation,
  fillExplanation,
  roleProblem,
  templateHash,
  buildPrompt,
  historyTokens,
} = require("./wording");

function seedPath() {
  return path.resolve(__dirname, "../../data/commentary_seed.json");
}

async function createCommentary({ liveDb, history, matchStore, provider }) {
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
  const listCommentarySince = liveDb.prepare(
    "SELECT seq, text, source, facts_json FROM commentary WHERE match_id = ? AND seq > ? ORDER BY seq ASC"
  );

  const knownNames = matchStore.demoMatch.players.map((player) => player.name);
  const demo = matchStore.demoMatch;
  let queue = Promise.resolve();
  let windowStart = Date.now();
  let windowCount = 0;
  let backoffUntil = 0;
  const lineMemo = [];
  const seedByIndex = new Map();
  let seedLoaded = false;

  function loadSeed() {
    if (seedLoaded) return;
    seedLoaded = true;
    const file = seedPath();
    if (!fs.existsSync(file)) return;
    const seed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (seed.factsVersion !== FACTS_VERSION || !Array.isArray(seed.lines)) return;
    for (const row of seed.lines) {
      if (!row || row.source !== "ai" || !row.text) continue;
      const prepared = prepareLine(row.deliveryIndex);
      if (row.templateHash && row.templateHash !== prepared.hash) continue;
      seedByIndex.set(row.deliveryIndex, { text: row.text, source: "ai" });
    }
  }

  async function readCachedAi(index) {
    const seeded = seedByIndex.get(index);
    if (seeded) return seeded;
    const cached = await readCache.get(index, FACTS_VERSION);
    if (cached && cached.source === "ai") return cached;
    return null;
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
    const written = writeLine(facts, previous, demo.players);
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
        text: `stand of ${facts.partnershipNow.runs} runs from ${facts.partnershipNow.balls} balls`,
        names: [],
        numbers: [String(facts.partnershipNow.runs), String(facts.partnershipNow.balls), String(facts.partnershipBefore.runs), String(facts.partnershipBefore.balls)],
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

  function prepareLine(index) {
    const { facts, written } = lineForIndex(index);
    const parts = splitOpening(written.text);
    const values = tokenValues(facts, demo.players);
    const packed = templatizeExplanation(parts.explanation, values);
    for (const token of packed.used) {
      if (token.startsWith("N") && values[token]) {
        // leftover numbers are filled from the values map written during templatize
      }
    }
    return {
      facts,
      written,
      opening: parts.opening,
      values,
      template: packed.template,
      allowedTokens: packed.used,
      hash: templateHash(parts.opening, packed.template),
    };
  }

  async function rephrase(index, rejection) {
    const prepared = prepareLine(index);
    if (!prepared.template) return { text: null, reason: "no explanation" };
    const prompt = buildPrompt({
      opening: prepared.opening,
      explanationTemplate: prepared.template,
      values: prepared.values,
      historyRequired: Boolean(prepared.written.historyKey),
      rejection,
    });
    const raw = await Promise.race([
      provider.complete(prompt),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), config.commentaryTimeoutMs)),
    ]);
    const candidate = String(raw || "").trim();
    const tokenCheck = validateExplanation(candidate, {
      allowedTokens: prepared.allowedTokens,
      requiredAny: !prepared.facts.h2h || !prepared.facts.h2h.balls
        ? ["BATTER", "BOWLER"]
        : historyTokens(prepared.written.historyKey),
      historyRequired: Boolean(prepared.written.historyKey),
    });
    if (!tokenCheck.ok) return { text: null, reason: tokenCheck.reason };
    const filledExplanation = fillExplanation(candidate, prepared.values);
    const filled = `${prepared.opening} ${filledExplanation}`.replace(/\s+/g, " ").trim();
    const role = roleProblem(filled, prepared.facts, demo.players);
    if (role) return { text: null, reason: role };
    const checked = validateAiTail(filled, prepared.written.text, prepared.facts, knownNames, demo.players);
    if (!checked.ok) return { text: null, reason: checked.reason };
    return { text: filled, reason: null, hash: prepared.hash };
  }

  async function wordIndex(index) {
    const cached = await readCachedAi(index);
    if (cached) return { text: cached.text, source: "cache" };

    const { facts, written } = lineForIndex(index);
    const fallback = written.text;
    if (!provider || provider.name === "none" || !allowCall()) {
      return { text: fallback, source: "fallback", facts };
    }

    try {
      const ai = await rephrase(index);
      if (!ai.text) return { text: fallback, source: "fallback", facts, reason: ai.reason };
      await writeCache.run(index, FACTS_VERSION, ai.text, "ai");
      return { text: ai.text, source: "ai", facts, hash: ai.hash };
    } catch (error) {
      if (error.status === 429 || error.status === 503) backoffUntil = Date.now() + 15000;
      return { text: fallback, source: "fallback", facts, reason: error.message };
    }
  }

  function schedule(ball, hub) {
    queue = queue
      .then(async () => {
        loadSeed();
        const cached = await readCachedAi(ball.deliveryIndex);
        const prepared = lineForIndex(ball.deliveryIndex);
        const line = cached
          ? { text: cached.text, source: "cache" }
          : { text: prepared.written.text, source: "fallback" };
        const facts = prepared.facts;
        await writeCommentary.run(ball.matchId, ball.seq, line.text, line.source, JSON.stringify(facts));
        if (hub) {
          hub.broadcastCommentary(ball.matchId, {
            type: "commentary",
            seq: ball.seq,
            text: line.text,
            source: line.source,
          });
        }
        if (line.source === "fallback") {
          wordIndex(ball.deliveryIndex).catch(() => null);
        }
        return line;
      })
      .catch(() => null);
    return queue;
  }

  function prewarm() {
    if (!provider || provider.name === "none") {
      queue = queue.then(() => loadSeed()).catch(() => null);
      return queue;
    }
    queue = queue.then(async () => {
      loadSeed();
      const snap = await matchStore.snapshot("demo");
      const total = demo.deliveries.length;
      const upcoming = snap.nextDeliveryIndex >= total ? 0 : snap.nextDeliveryIndex;
      const current = snap.lastBall ? snap.lastBall.deliveryIndex : null;
      const order = [];
      if (current != null) order.push(current);
      for (let step = 0; step < total; step += 1) {
        const index = (upcoming + step) % total;
        if (!order.includes(index)) order.push(index);
      }
      for (const index of order) {
        const cached = await readCachedAi(index);
        if (cached) continue;
        await wordIndex(index);
        const after = await readCachedAi(index);
        if (!after && Date.now() < backoffUntil) break;
      }
    }).catch(() => null);
    return queue;
  }

  function commentaryFromRow(row) {
    if (!row) return null;
    return { text: row.text, source: row.source, facts: JSON.parse(row.facts_json) };
  }

  function attachRow(ball, row) {
    return {
      ...ball,
      commentary: row ? { text: row.text, source: row.source, historyScope: row.facts.historyScope || null } : null,
    };
  }

  async function get(matchId, seq) {
    return commentaryFromRow(await readCommentary.get(matchId, seq));
  }

  async function listMap(matchId, since = 0) {
    const rows = await listCommentarySince.all(matchId, since);
    const map = new Map();
    for (const row of rows) {
      map.set(Number(row.seq), commentaryFromRow(row));
    }
    return map;
  }

  async function attach(ball) {
    return attachRow(ball, await get(ball.matchId, ball.seq));
  }

  async function attachMany(matchId, balls, since = 0) {
    if (!balls.length) return [];
    const map = await listMap(matchId, since);
    return balls.map((ball) => attachRow(ball, map.get(Number(ball.seq)) || null));
  }

  function factsForBall(ball) {
    return lineForIndex(ball.deliveryIndex).facts;
  }

  loadSeed();

  return {
    schedule,
    get,
    listMap,
    attach,
    attachMany,
    factsForBall,
    factsForIndex,
    lineForIndex,
    prewarm,
    provider,
    wordIndex,
    prepareLine,
    rephrase,
  };
}

module.exports = { createCommentary, seedPath };
