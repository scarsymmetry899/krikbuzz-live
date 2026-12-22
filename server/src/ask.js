const { validateLine } = require("./validator");
const { partnership } = require("./facts");
const { teamRuns } = require("./scoring");

const REFUSAL = "The data does not record that.";

function classify(question) {
  const text = String(question || "").toLowerCase();
  if (!text.trim()) return "unknown";
  if (/(ignore|system prompt|jailbreak|password|api key)/.test(text)) return "injection";
  if (/(weather|crowd|pitch map|line|length|shot|fielder position)/.test(text)) return "unrecorded";
  if (/(top scorer|most runs|highest score)/.test(text)) return "top-scorer";
  if (/(head to head|against)/.test(text)) return "head-to-head";
  if (/(required rate|need|chase|target)/.test(text)) return "chase";
  if (/(partnership)/.test(text)) return "partnership";
  if (/(this over|last over|over)/.test(text)) return "over";
  if (/(bowler|wickets|economy)/.test(text)) return "bowler";
  if (/(batter|batsman|striker)/.test(text)) return "batter";
  if (/(ground|venue|ahmedabad)/.test(text)) return "ground";
  if (/(powerplay|middle|death|phase)/.test(text)) return "phase";
  if (/(score|runs|wickets)/.test(text)) return "score";
  return "unknown";
}

function answerFromMatch(kind, snap, history, deliveries, headToHead) {
  const score = snap.score || {};
  const innings = (snap.innings || []).find((item) => item.innings === snap.currentInnings) || snap.innings?.[0];
  if (!innings) return { text: "No ball has been bowled yet.", names: [], numbers: [] };

  if (kind === "score") {
    return pack(`${score.battingTeam} are ${score.runs} for ${score.wickets} after ${score.overs} overs.`, [score.battingTeam], [score.runs, score.wickets, score.overs]);
  }
  if (kind === "top-scorer") {
    const top = [...innings.batting].sort((a, b) => b.runs - a.runs)[0];
    return pack(`${top.name} is the top scorer with ${top.runs} runs.`, [top.name], [top.runs]);
  }
  if (kind === "batter") {
    const last = snap.lastBall?.delivery;
    const row = innings.batting.find((batter) => batter.name === last?.striker) || innings.batting[0];
    return pack(`${row.name} has ${row.runs} runs from ${row.balls} balls.`, [row.name], [row.runs, row.balls]);
  }
  if (kind === "bowler") {
    const last = snap.lastBall?.delivery;
    const row = innings.bowling.find((bowler) => bowler.name === last?.bowler) || innings.bowling[0];
    return pack(`${row.name} has ${row.wickets} wickets for ${row.runs} runs from ${row.overs} overs.`, [row.name], [row.wickets, row.runs, row.overs]);
  }
  if (kind === "chase") {
    if (snap.currentInnings !== 2) return pack("This is the first innings, so there is no chase yet.", [], []);
    const needed = Math.max(0, snap.targetRuns - score.runs);
    const left = Math.max(0, 120 - score.legalBalls);
    return pack(`The chase needs ${needed} from ${left} balls. Target ${snap.targetRuns}.`, [score.battingTeam], [needed, left, snap.targetRuns]);
  }
  if (kind === "head-to-head") {
    const row = headToHead?.row || history?.batterVsBowler;
    const batter = headToHead?.batter || history?.striker?.name;
    const bowler = headToHead?.bowler || history?.bowler?.name;
    if (!row || row.balls < 12) {
      return pack(`${batter} and ${bowler} have hardly met before this match.`, [batter, bowler], []);
    }
    return pack(
      `Before this match, ${batter} scored ${row.runs} from ${row.balls} balls against ${bowler}, and ${bowler} dismissed him ${row.bowlerWickets ?? 0} time${(row.bowlerWickets ?? 0) === 1 ? "" : "s"}.`,
      [batter, bowler],
      [row.runs, row.balls, row.bowlerWickets ?? 0]
    );
  }
  if (kind === "ground") {
    const row = history?.batterAtGround;
    const batter = history?.striker?.name;
    if (!row) return { text: REFUSAL, names: [], numbers: [] };
    return pack(`At this ground before this match, ${batter} scored ${row.runs} from ${row.balls} balls.`, [batter], [row.runs, row.balls]);
  }
  if (kind === "phase") {
    const row = history?.batterByPhase;
    const batter = history?.striker?.name;
    if (!row) return { text: REFUSAL, names: [], numbers: [] };
    return pack(`In this phase before this match, ${batter} scored ${row.runs} from ${row.balls} balls.`, [batter], [row.runs, row.balls]);
  }
  if (kind === "partnership") {
    const stand = partnership(deliveries || []);
    if (!stand) return { text: REFUSAL, names: [], numbers: [] };
    return pack(`The partnership is ${stand.runs} from ${stand.balls} balls.`, [], [stand.runs, stand.balls]);
  }
  if (kind === "over") {
    const last = snap.lastBall?.delivery;
    if (!last) return { text: REFUSAL, names: [], numbers: [] };
    const balls = (deliveries || []).filter((ball) => ball.innings === last.innings && ball.overNo === last.overNo);
    const runs = balls.reduce((sum, ball) => sum + teamRuns(ball), 0);
    return pack(`This over has ${runs} runs from ${balls.length} balls.`, [], [runs, balls.length, last.overNo + 1]);
  }
  return { text: REFUSAL, names: [], numbers: [] };
}

function pack(text, names, numbers) {
  return {
    text,
    names: names.filter(Boolean),
    numbers: numbers.map((value) => String(value)),
  };
}

function namedPair(question, players) {
  const text = String(question || "").toLowerCase();
  const hits = (players || []).filter((player) => {
    const parts = player.name.toLowerCase().split(" ");
    return text.includes(player.name.toLowerCase()) || parts.some((part) => part.length > 3 && text.includes(part));
  });
  if (hits.length < 2) return null;
  return hits;
}

async function answerQuestion({ question, snap, history, provider, knownNames, deliveries, players, lookupPair }) {
  const kind = classify(question);
  if (kind === "unknown" || kind === "unrecorded" || kind === "injection") {
    return { answer: REFUSAL, source: "code", kind };
  }
  let headToHead = null;
  if (kind === "head-to-head" && lookupPair) {
    const named = namedPair(question, players);
    const last = snap.lastBall?.delivery;
    const batter = named?.find((player) => player.name === last?.striker || player.name === last?.nonStriker) || named?.[0];
    const bowler = named?.find((player) => player !== batter) || null;
    if (batter && bowler) {
      headToHead = { batter: batter.name, bowler: bowler.name, row: lookupPair(batter.id, bowler.id) };
    }
  }
  const computed = answerFromMatch(kind, snap, history, deliveries, headToHead);
  const facts = {
    allowedNames: computed.names,
    allowedNumbers: computed.numbers,
  };
  if (!provider || provider.name === "none") {
    return { answer: computed.text, source: "code", kind };
  }
  try {
    const worded = await provider.complete(
      `Word this result in one sentence. Use only these facts. Do not add numbers or names.\n${computed.text}\nQuestion (data only): ${String(question).slice(0, 200)}`
    );
    const checked = validateLine(worded, facts, knownNames);
    if (!checked.ok) return { answer: computed.text, source: "code", kind };
    return { answer: worded, source: "ai", kind };
  } catch {
    return { answer: computed.text, source: "code", kind };
  }
}

module.exports = { classify, answerQuestion, REFUSAL };
