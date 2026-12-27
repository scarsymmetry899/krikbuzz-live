const { computeMatchState, teamRuns, isTeamWicket } = require("./scoring");
const { parseMatchId, normalizeScorecard } = require("./liveFeed");

function ballsSince(balls, since) {
  return balls.filter((ball) => ball.seq > since);
}

function attachScores(balls) {
  const deliveries = [];
  return balls.map((ball) => {
    deliveries.push(ball.delivery);
    const state = computeMatchState(deliveries);
    return {
      ...ball,
      score: state.score,
      innings: state.innings,
      currentInnings: state.currentInnings,
    };
  });
}

function attachScoresFast(balls) {
  const { isLegalDelivery, isTeamWicket, isBowlerWicket, oversText, runRate } = require("./scoring");
  let innings = 0;
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let battingTeam = null;
  let bowlingTeam = null;
  return balls.map((ball) => {
    const delivery = ball.delivery;
    if (delivery.innings !== innings) {
      innings = delivery.innings;
      runs = 0;
      wickets = 0;
      legalBalls = 0;
      battingTeam = delivery.battingTeam;
      bowlingTeam = delivery.bowlingTeam;
    }
    runs += teamRuns(delivery);
    if (isLegalDelivery(delivery)) legalBalls += 1;
    if (isTeamWicket(delivery)) wickets += 1;
    void isBowlerWicket;
    return {
      ...ball,
      score: {
        battingTeam,
        bowlingTeam,
        runs,
        wickets,
        overs: oversText(legalBalls),
        legalBalls,
        runRate: runRate(runs, legalBalls),
      },
      currentInnings: innings,
    };
  });
}

function liveRecap(snapshot, balls, since) {
  if (snapshot.status === "scheduled" || !balls.length) {
    return {
      text: snapshot.preMatchNote || `${snapshot.teams.join(" v ")} has not started yet.`,
      balls: 0,
    };
  }
  const missed = ballsSince(balls, since);
  if (!missed.length) {
    return { text: "While you were away, no new ball was bowled.", balls: 0 };
  }
  const last = missed[missed.length - 1];
  const scored = attachScores(balls);
  const lastScored = scored.find((ball) => ball.seq === last.seq) || scored[scored.length - 1];
  const wickets = missed.filter((ball) => isTeamWicket(ball.delivery)).length;
  const runs = missed.reduce((sum, ball) => sum + teamRuns(ball.delivery), 0);
  const parts = [
    `While you were away, ${missed.length} ball${missed.length === 1 ? "" : "s"} brought ${runs} run${runs === 1 ? "" : "s"}`,
  ];
  if (wickets) parts[0] += ` and ${wickets} wicket${wickets === 1 ? "" : "s"}`;
  parts[0] += ".";
  if (lastScored?.score) {
    parts.push(
      `${lastScored.score.battingTeam} are ${lastScored.score.runs} for ${lastScored.score.wickets} after ${lastScored.score.overs} overs.`
    );
  }
  if (snapshot.summary) parts.push(snapshot.summary);
  return { text: parts.join(" "), balls: missed.length };
}

function liveHeadToHead(snapshot, history) {
  const last = snapshot.lastBall;
  const current = snapshot.current || {};
  const striker = last?.delivery?.striker || current.striker;
  const bowler = last?.delivery?.bowler || current.bowler;
  const strikerId = last?.delivery?.strikerId;
  const bowlerId = last?.delivery?.bowlerId;
  let batterVsBowler = null;
  if (history?.pair && strikerId && bowlerId) {
    batterVsBowler = history.pair(strikerId, bowlerId);
  }
  if (batterVsBowler) {
    return {
      history: {
        striker: { id: strikerId, name: striker },
        bowler: { id: bowlerId, name: bowler },
        ground: snapshot.ground,
        batterVsBowler,
        batterAtGround: history.atGround ? history.atGround(strikerId, snapshot.ground) : null,
        source: "history",
      },
      fallback: false,
    };
  }
  const batting = (snapshot.innings || []).flatMap((innings) => innings.batting || []);
  const bowling = (snapshot.innings || []).flatMap((innings) => innings.bowling || []);
  const batterRow = batting.find((row) => row.name === striker) || null;
  const bowlerRow = bowling.find((row) => row.name === bowler) || null;
  return {
    history: {
      striker: { id: strikerId, name: striker },
      bowler: { id: bowlerId, name: bowler },
      ground: snapshot.ground,
      batterVsBowler: null,
      live: {
        batter: batterRow,
        bowler: bowlerRow,
        summary: snapshot.summary,
        venue: snapshot.venue,
      },
      source: "live",
      note: "These players are not in the IPL history tables, so this is the live match summary.",
    },
    fallback: true,
  };
}

function inningsLeaders(innings) {
  return (innings || []).map((item) => ({
    innings: item.innings,
    battingTeam: item.battingTeam,
    bowlingTeam: item.bowlingTeam,
    batting: [...(item.batting || [])].sort((a, b) => b.runs - a.runs).slice(0, 3).map((row) => ({
      name: row.name,
      runs: row.runs,
      balls: row.balls,
    })),
    bowling: [...(item.bowling || [])]
      .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
      .slice(0, 3)
      .map((row) => ({
        name: row.name,
        wickets: row.wickets,
        runs: row.runs,
        overs: row.overs,
      })),
  }));
}

function liveFacts(snapshot, balls) {
  const recent = balls
    .slice(-10)
    .map((ball) => ball.commentary?.shortText || ball.commentary?.text || ball.espn?.shortText)
    .filter(Boolean);
  const lastBalls = balls.slice(-10).map((ball) => ({
    seq: ball.seq,
    over: ball.delivery ? `${ball.delivery.overNo}.${ball.delivery.deliveryInOver}` : null,
    striker: ball.delivery?.striker || null,
    bowler: ball.delivery?.bowler || null,
    runs: ball.delivery ? teamRuns(ball.delivery) : null,
    wicket: ball.delivery?.wicketType || null,
    text: ball.commentary?.shortText || ball.commentary?.text || ball.espn?.shortText || null,
  }));
  const topBat = (snapshot.innings || [])
    .flatMap((innings) => innings.batting || [])
    .sort((a, b) => b.runs - a.runs)[0];
  const topBowl = (snapshot.innings || [])
    .flatMap((innings) => innings.bowling || [])
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  return {
    match: snapshot.label,
    teams: snapshot.teams,
    venue: snapshot.venue,
    status: snapshot.status,
    summary: snapshot.summary,
    score: snapshot.score,
    tossWinner: snapshot.tossWinner,
    tossDecision: snapshot.tossDecision,
    current: snapshot.current,
    currentBatters: {
      striker: snapshot.current?.striker || null,
      nonStriker: snapshot.current?.nonStriker || null,
    },
    currentBowler: snapshot.current?.bowler || null,
    inningsLeaders: inningsLeaders(snapshot.innings),
    topBat,
    topBowl,
    squads: snapshot.squads,
    recent,
    lastBalls,
    startDate: snapshot.startDate,
    startTime: snapshot.startDate,
    preMatchNote: snapshot.preMatchNote,
  };
}

function deterministicLiveAnswer(question, snapshot, balls) {
  const text = String(question || "").trim();
  const facts = liveFacts(snapshot, balls);
  if (!text) {
    return {
      answer: "Ask about the score, the chase, the top scorer, the best bowler, the venue, the squads, or the latest balls.",
      suggestions: suggestionsFor(snapshot),
    };
  }
  if (/\b(weather|crowd|pitch map)\b/i.test(text)) {
    return { answer: "The data does not record that.", suggestions: suggestionsFor(snapshot) };
  }
  if (snapshot.status === "scheduled") {
    if (/\b(squad|playing|xi|team)\b/i.test(text)) {
      const lines = (snapshot.squads || []).map((squad) => `${squad.team}: ${(squad.players || []).map((player) => player.name).join(", ")}`);
      return { answer: lines.join(" ") || "Squads are not listed yet.", suggestions: suggestionsFor(snapshot) };
    }
    if (/\b(venue|ground|where)\b/i.test(text)) {
      return { answer: `${snapshot.teams.join(" v ")} is at ${snapshot.venue || "a venue still to be confirmed"}.`, suggestions: suggestionsFor(snapshot) };
    }
    if (/\b(when|start|time)\b/i.test(text)) {
      return { answer: snapshot.preMatchNote || `${snapshot.label} is scheduled for ${snapshot.startDate || "later"}.`, suggestions: suggestionsFor(snapshot) };
    }
    return {
      answer: `${snapshot.teams.join(" v ")} has not started. ${snapshot.preMatchNote || ""} ${snapshot.venue ? `Venue: ${snapshot.venue}.` : ""}`.trim(),
      suggestions: suggestionsFor(snapshot),
    };
  }
  if (/\b(who won|result|winner)\b/i.test(text)) {
    return { answer: snapshot.status === "complete" ? snapshot.summary || "The match is over." : "The match is not finished yet.", suggestions: suggestionsFor(snapshot) };
  }
  if (/\btoss\b/i.test(text)) {
    if (!snapshot.tossWinner) return { answer: "The toss is not recorded for this match.", suggestions: suggestionsFor(snapshot) };
    return {
      answer: `${snapshot.tossWinner} won the toss and chose to ${snapshot.tossDecision || "bat"}.`,
      suggestions: suggestionsFor(snapshot),
    };
  }
  if (/\b(venue|ground)\b/i.test(text)) {
    return { answer: `This match is at ${snapshot.venue || "an unlisted ground"}.`, suggestions: suggestionsFor(snapshot) };
  }
  if (/\b(who is batting|crease|striker)\b/i.test(text)) {
    const current = snapshot.current || {};
    return {
      answer: `${current.striker || "The striker"} is on strike, ${current.nonStriker || "the other batter"} is at the other end, and ${current.bowler || "the bowler"} is bowling.`,
      suggestions: suggestionsFor(snapshot),
    };
  }
  if (/\b(top scorer|most runs)\b/i.test(text) && facts.topBat) {
    return { answer: `${facts.topBat.name} is the top scorer with ${facts.topBat.runs} runs.`, suggestions: suggestionsFor(snapshot) };
  }
  if (/\b(best bowler|most wickets)\b/i.test(text) && facts.topBowl) {
    return { answer: `${facts.topBowl.name} has ${facts.topBowl.wickets} wickets for ${facts.topBowl.runs} runs.`, suggestions: suggestionsFor(snapshot) };
  }
  if (/\b(need|chase|target|required)\b/i.test(text) && snapshot.targetRuns) {
    const needed = Math.max(0, snapshot.targetRuns - (snapshot.score?.runs || 0));
    return { answer: `${snapshot.score.battingTeam} need ${needed} more to reach ${snapshot.targetRuns}. ${snapshot.summary || ""}`.trim(), suggestions: suggestionsFor(snapshot) };
  }
  if (/\b(last ball|latest|commentary)\b/i.test(text) && facts.recent.length) {
    return { answer: facts.recent[facts.recent.length - 1], suggestions: suggestionsFor(snapshot) };
  }
  if (/\b(score|innings)\b/i.test(text) || !text) {
    const score = snapshot.score || {};
    return {
      answer: `${score.battingTeam || snapshot.teams[0]} are ${score.runs || 0} for ${score.wickets || 0} after ${score.overs || "0.0"} overs. ${snapshot.summary || ""}`.trim(),
      suggestions: suggestionsFor(snapshot),
    };
  }
  const named = [];
  for (const innings of snapshot.innings || []) {
    for (const row of [...(innings.batting || []), ...(innings.bowling || [])]) {
      if (row.name && new RegExp(`\\b${row.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) named.push(row);
    }
  }
  if (named[0]?.runs != null && /\b(runs?|scored)\b/i.test(text)) {
    return { answer: `${named[0].name} has scored ${named[0].runs} from ${named[0].balls} balls.`, suggestions: suggestionsFor(snapshot) };
  }
  if (named[0]?.wickets != null && /\bwickets?\b/i.test(text)) {
    return { answer: `${named[0].name} has ${named[0].wickets} wickets.`, suggestions: suggestionsFor(snapshot) };
  }
  return {
    answer: `${snapshot.score?.battingTeam || snapshot.teams.join(" v ")}: ${snapshot.summary || "Ask about the score, a batter, a bowler, the venue, or the latest balls."}`,
    suggestions: suggestionsFor(snapshot),
  };
}

function suggestionsFor(snapshot) {
  if (snapshot.status === "scheduled") {
    return ["When does the match start?", "Where is the match?", "Who is in the squads?"];
  }
  if (snapshot.currentInnings >= 2) {
    return ["What is the score?", "How many runs are needed?", "Who is the top scorer?"];
  }
  return ["What is the score?", "Who is batting?", "Who is the top scorer?"];
}

async function answerLiveQuestion({ question, snapshot, balls, provider }) {
  const computed = deterministicLiveAnswer(question, snapshot, balls);
  if (!provider || provider.name === "none" || typeof provider.complete !== "function" || !String(question || "").trim()) {
    return { ...computed, source: "code" };
  }
  try {
    const facts = liveFacts(snapshot, balls);
    const prompt = [
      "You are a sharp, grounded cricket analyst for Krikbuzz Live.",
      "Answer in 2-3 concise sentences using ONLY the provided match JSON (scores, batters, bowlers, recent balls, venue, squads, status).",
      "Do not invent numbers, players, or events that are not present in the facts.",
      "For tactical or pre-match questions such as \"What should India focus on in the powerplay?\" or \"What should the bowling captain change?\", reason directly from the actual players, venue, score, and recent overs in the facts.",
      "Give a grounded analyst answer from the players, venue, score, and recent overs in the facts.",
      JSON.stringify(facts),
      `Question: ${question}`,
    ].join("\n");
    const reply = String((await provider.complete(prompt, { maxOutputTokens: 320, temperature: 0.45 })) || "").trim();
    if (!reply) return { ...computed, source: "code" };
    return { answer: reply, suggestions: computed.suggestions, source: "gemini", kind: "ai" };
  } catch {
    return { ...computed, source: "code" };
  }
}

function createLiveMatchService({ liveFeed, history }) {
  const cache = new Map();
  const PACK_TTL_MS = 8000;

  async function load(matchId) {
    const parsed = parseMatchId(matchId);
    if (!parsed || parsed.kind !== "espn") {
      const error = new Error("match not found");
      error.status = 404;
      throw error;
    }
    const cached = cache.get(matchId);
    if (cached && Date.now() - cached.at < PACK_TTL_MS) return cached.pack;
    const loaded = await liveFeed.loadMatch(matchId);
    const balls = attachScoresFast(loaded.balls);
    const snapshot = {
      ...loaded.snapshot,
      lastBall: balls[balls.length - 1] || loaded.snapshot.lastBall,
      lastSeq: balls[balls.length - 1]?.seq || 0,
      oldestSeq: balls[0]?.seq || 0,
    };
    const pack = { ...loaded, balls, snapshot };
    cache.set(matchId, { at: Date.now(), pack });
    return pack;
  }

  async function snapshot(matchId) {
    return (await load(matchId)).snapshot;
  }

  async function listBallsSince(matchId, since) {
    const pack = await load(matchId);
    return ballsSince(pack.balls, since).map((ball) => ({
      ...ball,
      commentary: ball.commentary,
    }));
  }

  async function scorecard(matchId) {
    const pack = await load(matchId);
    return normalizeScorecard(pack.snapshot);
  }

  async function recap(matchId, since) {
    const pack = await load(matchId);
    return liveRecap(pack.snapshot, pack.balls, since);
  }

  async function h2h(matchId) {
    const pack = await load(matchId);
    return liveHeadToHead(pack.snapshot, history);
  }

  async function ask(matchId, question, provider) {
    const pack = await load(matchId);
    return answerLiveQuestion({ question, snapshot: pack.snapshot, balls: pack.balls, provider });
  }

  function matchStoreFacade() {
    return {
      demoMatch: {
        targetRuns: 9999,
        players: [],
        teams: [],
        deliveries: [],
      },
      async snapshot(matchId) {
        return snapshot(matchId);
      },
      async loopDeliveriesUntil(matchId, _loopNumber, seq) {
        const pack = await load(matchId);
        return pack.balls.filter((ball) => ball.seq <= seq);
      },
      async loopBallPayloads(matchId) {
        const pack = await load(matchId);
        return pack.balls;
      },
    };
  }

  return {
    load,
    snapshot,
    listBallsSince,
    scorecard,
    recap,
    h2h,
    ask,
    matchStoreFacade,
  };
}

module.exports = {
  createLiveMatchService,
  liveRecap,
  liveHeadToHead,
  answerLiveQuestion,
  deterministicLiveAnswer,
  liveFacts,
  attachScores,
  attachScoresFast,
};
