const { partnership } = require("./facts");
const { teamRuns } = require("./scoring");
const { liveFacts } = require("./liveMatch");
const { pitchLabel } = require("./pitchTags");

const CACHE_TTL_MS = 60_000;
const LAST_GOOD_TTL_MS = 10 * 60 * 1000;
const BUCKETS = new Set(["0-5", "6-10", "11+"]);

function lastSeqBucket(snapshot) {
  return Number(snapshot?.lastSeq || 0);
}

function extractJson(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function clampPct(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, n));
}

function teamNames(snapshot) {
  const teams = snapshot?.teams || [];
  return [teams[0] || snapshot?.score?.battingTeam || "Team A", teams[1] || snapshot?.score?.bowlingTeam || "Team B"];
}

function normalizeWinProbability(raw, snapshot) {
  const [nameA, nameB] = teamNames(snapshot);
  let pctA = clampPct(raw?.teamA?.pct ?? raw?.teamA);
  let pctB = clampPct(raw?.teamB?.pct ?? raw?.teamB);
  if (pctA == null && pctB == null) {
    pctA = 50;
    pctB = 50;
  } else if (pctA == null) {
    pctA = 100 - pctB;
  } else if (pctB == null) {
    pctB = 100 - pctA;
  }
  const sum = pctA + pctB;
  if (sum !== 100 && sum > 0) {
    pctA = Math.round((pctA / sum) * 100);
    pctB = 100 - pctA;
  } else if (sum === 0) {
    pctA = 50;
    pctB = 50;
  }
  return {
    teamA: { name: String(raw?.teamA?.name || nameA), pct: pctA },
    teamB: { name: String(raw?.teamB?.name || nameB), pct: pctB },
    note: String(raw?.note || "Grounded estimate from the current match state."),
  };
}

function normalizeBucket(value, scheduled) {
  const raw = String(value || "").replace("–", "-");
  if (BUCKETS.has(raw)) return raw;
  if (scheduled) return "6-10";
  return "6-10";
}

function normalizeInsights(raw, snapshot, source) {
  const scheduled = snapshot?.status === "scheduled";
  const keys = Array.isArray(raw?.tacticalKeys) ? raw.tacticalKeys.map((item) => String(item || "").trim()).filter(Boolean) : [];
  const projection = raw?.nextOverProjection || {};
  return {
    headline: String(raw?.headline || fallbackInsights(snapshot).headline).trim(),
    momentum: {
      team: String(raw?.momentum?.team || snapshot?.score?.battingTeam || teamNames(snapshot)[0]),
      summary: String(raw?.momentum?.summary || fallbackInsights(snapshot).momentum.summary),
    },
    winProbability: normalizeWinProbability(raw?.winProbability, snapshot),
    nextOverProjection: {
      bucket: normalizeBucket(projection.bucket, scheduled),
      label: String(projection.label || (scheduled ? "Powerplay Outlook" : "Next over")),
      rationale: String(projection.rationale || fallbackInsights(snapshot).nextOverProjection.rationale),
    },
    tacticalKeys: (keys.length ? keys : fallbackInsights(snapshot).tacticalKeys).slice(0, 3),
    source,
    generatedAt: new Date().toISOString(),
  };
}

function fallbackInsights(snapshot, extras = {}) {
  const [nameA, nameB] = teamNames(snapshot);
  const scheduled = snapshot?.status === "scheduled";
  const complete = snapshot?.status === "complete";
  const score = snapshot?.score || {};
  const batting = score.battingTeam || nameA;
  const bowling = score.bowlingTeam || nameB;
  let pctA = 50;
  if (complete && snapshot.summary) {
    if (String(snapshot.summary).includes(nameA) && /won/i.test(snapshot.summary)) pctA = 100;
    else if (String(snapshot.summary).includes(nameB) && /won/i.test(snapshot.summary)) pctA = 0;
  } else if (!scheduled && score.runs != null) {
    const runRate = Number(score.runRate || 0);
    pctA = batting === nameA ? Math.max(35, Math.min(65, 50 + Math.round(runRate - 8))) : Math.max(35, Math.min(65, 50 - Math.round(runRate - 8)));
  }
  const pctB = 100 - pctA;
  const headline = scheduled
    ? `${nameA} and ${nameB} are still to start${snapshot.venue ? ` at ${snapshot.venue}` : ""}.`
    : `${batting} are ${score.runs || 0} for ${score.wickets || 0} after ${score.overs || "0.0"} overs.`;
  const current = snapshot?.current || {};
  const keys = [];
  if (scheduled) {
    keys.push(`${nameA} v ${nameB} has not started; squads and venue are the facts on hand.`);
    if (snapshot.preMatchNote) keys.push(snapshot.preMatchNote);
    keys.push("Watch the opening pair and the new-ball bowlers once play begins.");
  } else {
    if (current.striker && current.bowler) keys.push(`${current.striker} is facing ${current.bowler}.`);
    if (extras.partnership) keys.push(`The current partnership is ${extras.partnership.runs} from ${extras.partnership.balls} balls.`);
    if (snapshot.summary) keys.push(snapshot.summary);
    if (!keys.length) keys.push(`${batting} are batting against ${bowling}.`);
  }
  return {
    headline,
    momentum: {
      team: batting,
      summary: scheduled ? "The match has not started, so neither side has momentum yet." : `${batting} are scoring at ${Number(score.runRate || 0).toFixed(2)} an over.`,
    },
    winProbability: {
      teamA: { name: nameA, pct: pctA },
      teamB: { name: nameB, pct: pctB },
      note: "Match snapshot estimate used because Gemini is unavailable.",
    },
    nextOverProjection: {
      bucket: scheduled ? "6-10" : Number(score.runRate || 0) >= 10 ? "11+" : Number(score.runRate || 0) <= 6 ? "0-5" : "6-10",
      label: scheduled ? "Powerplay Outlook" : "Next over",
      rationale: scheduled
        ? "The opening overs should show whether the batting side attacks the new ball."
        : `Recent scoring is ${Number(score.runRate || 0).toFixed(2)} per over.`,
    },
    tacticalKeys: keys.slice(0, 3),
    source: "fallback",
    generatedAt: new Date().toISOString(),
  };
}

function demoFacts({ snapshot, deliveries, pitchTag, ground }) {
  const last = snapshot?.lastBall?.delivery || {};
  const stand = deliveries?.length ? partnership(deliveries) : null;
  let requiredRate = null;
  if (snapshot?.currentInnings === 2 && snapshot.targetRuns != null && snapshot.score) {
    const needed = Math.max(0, snapshot.targetRuns - snapshot.score.runs);
    const left = Math.max(0, 120 - snapshot.score.legalBalls);
    requiredRate = left ? Math.round((needed / left) * 600) / 100 : 0;
  }
  return {
    match: snapshot.label,
    teams: snapshot.teams,
    status: snapshot.status || "live",
    score: snapshot.score,
    overs: snapshot.score?.overs,
    current: {
      striker: last.striker || null,
      nonStriker: last.nonStriker || null,
      bowler: last.bowler || null,
    },
    recent: (deliveries || []).slice(-12).map((ball) => ({
      bowler: ball.bowler,
      striker: ball.striker,
      runs: teamRuns(ball),
      wicket: ball.wicketType || null,
    })),
    partnership: stand,
    requiredRate,
    pitchTag: pitchTag ? pitchLabel(pitchTag) : null,
    ground: ground || snapshot.venue,
    venue: snapshot.venue,
  };
}

function insightFacts(matchId, snapshot, balls, extras = {}) {
  if (matchId === "demo") {
    return demoFacts({
      snapshot,
      deliveries: extras.deliveries || (balls || []).map((ball) => ball.delivery).filter(Boolean),
      pitchTag: extras.pitchTag,
      ground: extras.ground,
    });
  }
  return liveFacts(snapshot, balls || []);
}

function isTransientGeminiError(error) {
  const status = Number(error?.status);
  return status === 429 || status === 503;
}

function createAiInsights({ provider } = {}) {
  const cache = new Map();
  const lastGoodByMatch = new Map();

  function remember(matchId, value) {
    cache.set(matchId, { at: Date.now(), value });
    if (value?.source === "gemini") {
      lastGoodByMatch.set(matchId, { at: Date.now(), value });
    }
  }

  function lastGoodInsight(matchId) {
    const lastGood = lastGoodByMatch.get(matchId);
    if (!lastGood || Date.now() - lastGood.at >= LAST_GOOD_TTL_MS) return null;
    return lastGood.value;
  }

  async function getInsights({ matchId, snapshot, balls, refresh = false, extras = {} }) {
    const cached = cache.get(matchId);
    if (!refresh && cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return cached.value;
    }
    const facts = insightFacts(matchId, snapshot, balls, extras);
    const fallback = fallbackInsights(snapshot, { partnership: facts.partnership });
    if (!provider || provider.name === "none" || typeof provider.complete !== "function") {
      remember(matchId, fallback);
      return fallback;
    }
    try {
      const prompt = [
        "You are a cricket analyst for Krikbuzz Live. Return ONLY JSON with this shape:",
        '{"headline":"string","momentum":{"team":"string","summary":"string"},"winProbability":{"teamA":{"name":"string","pct":0},"teamB":{"name":"string","pct":0},"note":"string"},"nextOverProjection":{"bucket":"0-5"|"6-10"|"11+","label":"string","rationale":"string"},"tacticalKeys":["string","string"]}',
        "Percentages must be integers that sum to 100. Use only these match facts. Do not invent players or scores.",
        snapshot?.status === "scheduled"
          ? 'This match is scheduled. Frame nextOverProjection.label as "Powerplay Outlook" or "Key Matchup".'
          : "Project the next over from the current scoring rate and match situation.",
        JSON.stringify(facts),
      ].join("\n");
      const reply = await provider.complete(prompt, {
        maxOutputTokens: 450,
        temperature: 0.35,
        responseMimeType: "application/json",
      });
      const parsed = extractJson(reply);
      if (!parsed || typeof parsed !== "object") {
        remember(matchId, fallback);
        return fallback;
      }
      const value = normalizeInsights(parsed, snapshot, "gemini");
      remember(matchId, value);
      return value;
    } catch (error) {
      if (isTransientGeminiError(error)) {
        const kept = lastGoodInsight(matchId);
        if (kept) {
          cache.set(matchId, { at: Date.now(), value: kept });
          return kept;
        }
      }
      remember(matchId, fallback);
      return fallback;
    }
  }

  return { getInsights, fallbackInsights, extractJson };
}

module.exports = {
  createAiInsights,
  fallbackInsights,
  extractJson,
  lastSeqBucket,
  CACHE_TTL_MS,
  LAST_GOOD_TTL_MS,
};
