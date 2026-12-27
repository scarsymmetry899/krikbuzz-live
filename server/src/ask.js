const { computeMatchState } = require("./scoring");
const { partnershipBefore } = require("./facts");
const { runsWord, ballsWord, wicketsWord, sixesWord, foursWord } = require("./words");
const { displayName } = require("./names");
const { pitchLabel } = require("./pitchTags");

const REFUSAL = "The data does not record that.";
const HELP =
  "I can answer the score, a player's runs, balls, fours, sixes or strike rate, wickets, economy, the best bowler, the top scorer, head to head, a ground or phase record, the partnership, the over, the chase, and the result once the match is over. I can also explain lbw, stumped, no-ball, wide, leg bye, powerplay, death overs, required rate, economy, strike rate, maiden and partnership.";

const GLOSSARY = {
  lbw: "LBW means leg before wicket. The batter is out if the ball would have hit the stumps and hits the pad instead, under the lbw law.",
  stumped: "Stumped means the wicketkeeper breaks the wicket while the batter is out of the crease and not attempting a run.",
  "no-ball": "A no-ball is an illegal delivery. It adds a run and does not count as a legal ball.",
  "no ball": "A no-ball is an illegal delivery. It adds a run and does not count as a legal ball.",
  wide: "A wide is a ball too far from the batter to play. It adds a run and does not count as a legal ball.",
  "leg bye": "A leg bye is a run scored when the ball hits the batter's body, not the bat, and the batters run.",
  "leg byes": "A leg bye is a run scored when the ball hits the batter's body, not the bat, and the batters run.",
  powerplay: "The powerplay is the first 6 overs of a T20 innings, when fielding restrictions apply.",
  "death overs": "The death overs are the closing overs of a T20 innings, here overs 16 to 20.",
  "required rate": "The required rate is the runs per over the chasing side still needs.",
  economy: "Economy is the runs a bowler concedes per over.",
  "strike rate": "Strike rate is the runs a batter scores per 100 balls.",
  maiden: "A maiden is an over in which the bowler concedes no runs.",
  partnership: "A partnership is the runs scored while two batters are in together.",
};

function wordBoundary(text, phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

function firstIndex(text, phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const match = new RegExp(`\\b${escaped}\\b`, "i").exec(text);
  return match ? match.index : -1;
}

function findPlayers(question, players) {
  const text = String(question || "");
  const hits = [];
  for (const player of players || []) {
    let index = firstIndex(text, player.name);
    if (index === -1) {
      const parts = player.name.split(/\s+/).filter((part) => part.length > 2 && !/^[A-Z]{1,3}$/.test(part));
      const surname = parts[parts.length - 1];
      const surnameAt = surname ? firstIndex(text, surname) : -1;
      const insideFullName = (players || []).some((other) => {
        const at = firstIndex(text, other.name);
        return at !== -1 && surnameAt >= at && surnameAt < at + other.name.length;
      });
      if (surnameAt !== -1 && !insideFullName) index = surnameAt;
    }
    if (index !== -1) hits.push({ player, index });
  }
  hits.sort((a, b) => a.index - b.index);
  const unique = [];
  for (const hit of hits) {
    if (!unique.some((item) => item.id === hit.player.id)) unique.push(hit.player);
  }
  return unique;
}

function splitMatchup(text) {
  const marked = String(text || "")
    .replace(/\b(against|versus)\b/gi, "|")
    .replace(/\bvs\.?(?=\s|$)/gi, "|")
    .replace(/(^|\s)v\.?(?=\s)/g, "$1|");
  return marked.split("|");
}

function findTeams(question, teams) {
  const text = String(question || "").toLowerCase();
  const aliases = [
    { team: "Gujarat Titans", keys: ["gujarat titans", "gujarat", "gt"] },
    { team: "Royal Challengers Bengaluru", keys: ["royal challengers bengaluru", "royal challengers", "rcb", "bengaluru"] },
  ];
  return aliases.filter((row) => teams.includes(row.team) && row.keys.some((key) => wordBoundary(text, key))).map((row) => row.team);
}

function glossaryAnswer(question) {
  const text = String(question || "").toLowerCase();
  if (!/\b(what does|meaning of|mean)\b/.test(text)) return null;
  const keys = Object.keys(GLOSSARY).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (wordBoundary(text, key)) return GLOSSARY[key];
  }
  return null;
}

function matchPlayers(snap) {
  return snap;
}

function battingRows(state) {
  return state.innings.flatMap((innings) => innings.batting.map((row) => ({ ...row, innings: innings.innings, team: innings.battingTeam })));
}

function bowlingRows(state, scope) {
  const innings = scope === "innings" ? state.innings.filter((item) => item.innings === state.currentInnings) : state.innings;
  const map = new Map();
  for (const item of innings) {
    for (const row of item.bowling) {
      const current = map.get(row.name) || { name: row.name, wickets: 0, runs: 0, legalBalls: 0 };
      current.wickets += row.wickets;
      current.runs += row.runs;
      current.legalBalls += row.legalBalls;
      map.set(row.name, current);
    }
  }
  return [...map.values()].map((row) => ({
    ...row,
    economy: row.legalBalls ? Math.round((row.runs * 6 * 100) / row.legalBalls) / 100 : 0,
  }));
}

function resultText(snap, targetRuns) {
  const second = (snap.innings || []).find((innings) => innings.innings === 2);
  if (!second) return "The match is not finished yet.";
  if (second.runs >= targetRuns) {
    const left = 10 - second.wickets;
    return `${second.battingTeam} won by ${wicketsWord(left)}.`;
  }
  if (second.legalBalls >= 120 || second.wickets >= 10) {
    if (second.runs === targetRuns - 1) return "The match is tied.";
    return `${second.bowlingTeam} won.`;
  }
  return "The match is not finished yet.";
}

function answerQuestionSync({ question, snap, deliveries, players, teams, ground, historyApi, targetRuns, pitchTag, tossWinner, tossDecision }) {
  const text = String(question || "").trim();
  if (!text) return { answer: HELP, kind: "help" };
  if (/\b(ignore|system prompt|jailbreak|password|api key)\b/i.test(text)) {
    return { answer: REFUSAL, kind: "injection" };
  }
  if (/\bpitch/i.test(text)) {
    if (!snap.lastBall) return { answer: "No ball has been bowled yet.", kind: "empty" };
    if (!pitchTag) return { answer: "Pitching is not recorded for this ball.", kind: "unrecorded" };
    return { answer: `Pitched: ${pitchLabel(pitchTag)}.`, kind: "pitch" };
  }
  if (/\b(weather|crowd|fielder)\b/i.test(text) || /\b(line|length|shot)\b/i.test(text)) {
    return { answer: REFUSAL, kind: "unrecorded" };
  }
  if (/\b(catch|catches|caught by|fielding|stumping count)\b/i.test(text)) {
    return { answer: "Fielding and catch counts are not tracked in this match data.", kind: "unrecorded" };
  }
  if (/\btoss\b/i.test(text)) {
    const winner = tossWinner || snap.tossWinner;
    const decision = tossDecision || snap.tossDecision;
    if (!winner) return { answer: "The toss is not recorded for this match.", kind: "toss" };
    const choice = decision === "field" ? "field" : decision === "bat" ? "bat" : decision || "bat";
    return { answer: `${winner} won the toss and chose to ${choice}.`, kind: "toss" };
  }
  if (/\b(who will win|predict|prediction)\b/i.test(text)) {
    return { answer: predictionAnswer(snap, historyApi), kind: "no-prediction" };
  }
  if (/\b(get out|got out|was .+ out|is .+ out)\b/i.test(text) && findPlayers(text, players).length === 1) {
    const player = findPlayers(text, players)[0];
    const state = computeMatchState(deliveries || []);
    const bat = battingRows(state).find((row) => row.name === player.name);
    const name = displayName(player.name, players);
    if (!bat) return { answer: `${name} has not batted yet.`, kind: "out" };
    if (!bat.out) return { answer: `${name} is not out, on ${bat.runs}.`, kind: "out" };
    return { answer: `${name} is out for ${bat.runs}.`, kind: "out" };
  }

  const gloss = glossaryAnswer(text);
  if (gloss) return { answer: gloss, kind: "glossary" };

  if (!snap.lastBall) return { answer: "No ball has been bowled yet.", kind: "empty" };

  if (/\b(who is batting|who(?:'s| is) at the crease|who is in)\b/i.test(text)) {
    const last = snap.lastBall.delivery;
    const stateNow = computeMatchState(deliveries || []);
    const innings = stateNow.innings.find((row) => row.innings === last.innings) || stateNow.innings[0];
    const striker = innings?.batting.find((row) => row.name === last.striker);
    const nonStriker = innings?.batting.find((row) => row.name === last.nonStriker);
    const strikerName = displayName(last.striker, players);
    const nonStrikerName = displayName(last.nonStriker, players);
    const bowlerName = displayName(last.bowler, players);
    const strikerScore = striker ? `${striker.runs} from ${ballsWord(striker.balls)}` : "yet to score";
    const nonStrikerScore = nonStriker ? `${nonStriker.runs} from ${ballsWord(nonStriker.balls)}` : "yet to score";
    return {
      answer: `${strikerName} is on strike on ${strikerScore}. ${nonStrikerName} is at the other end on ${nonStrikerScore}. ${bowlerName} is bowling.`,
      kind: "crease",
    };
  }

  const state = computeMatchState(deliveries || []);
  const named = findPlayers(text, players);
  const teamHits = findTeams(text, teams || []);
  if (named.length > 1 && !/\b(against|versus|v)\b/i.test(text)) {
    return { answer: `Which player do you mean: ${named.map((player) => displayName(player.name, players)).join(" or ")}?`, kind: "ambiguous" };
  }

  if (/\b(who won|winner|result|won the match)\b/i.test(text)) {
    return { answer: resultText(snap, targetRuns), kind: "result" };
  }

  if ((/\b(head to head|against|versus)\b/i.test(text) || splitMatchup(text).length > 1) && named.length >= 2) {
    const against = splitMatchup(text);
    const left = findPlayers(against[0] || "", players);
    const right = findPlayers(against[1] || "", players);
    const batter = left[0] || named[0];
    const bowler = right[0] || named.find((player) => player.id !== batter.id);
    const row = historyApi.pair(batter.id, bowler.id);
    if (!row || row.balls < 12) {
      return { answer: `${displayName(batter.name, players)} and ${displayName(bowler.name, players)} have hardly met before this match.`, kind: "head-to-head" };
    }
    const dismissed = row.bowlerWickets === 1 ? "once" : `${row.bowlerWickets || 0} times`;
    return {
      answer: `Before today, ${displayName(batter.name, players)} scored ${row.runs} from ${row.balls} balls against ${displayName(bowler.name, players)}, and ${displayName(bowler.name, players)} dismissed him ${dismissed}.`,
      kind: "head-to-head",
    };
  }

  if (/\b(ahmedabad|ground|venue)\b/i.test(text)) {
    if (named.length !== 1) return { answer: "Which player do you mean for the ground record?", kind: "ambiguous" };
    const row = historyApi.atGround(named[0].id, ground);
    if (!row) return { answer: `${displayName(named[0].name, players)} has no recorded innings at this ground before this match.`, kind: "ground" };
    return {
      answer: `At this ground before today, in IPL and men's T20 internationals, ${displayName(named[0].name, players)} scored ${row.runs} from ${row.balls} balls.`,
      kind: "ground",
    };
  }

  if (/\b(powerplay|middle overs|death overs|phase)\b/i.test(text) && named.length === 1 && /\b(record|before|history)\b/i.test(text)) {
    const phase = /\bpowerplay\b/i.test(text) ? "powerplay" : /\bdeath\b/i.test(text) ? "death" : "middle";
    const row = historyApi.byPhase(named[0].id, phase);
    if (!row) return { answer: REFUSAL, kind: "phase" };
    return {
      answer: `In that phase before today, ${displayName(named[0].name, players)} scored ${row.runs} from ${row.balls} balls.`,
      kind: "phase",
    };
  }

  if (/\b(most wickets|best bowler|leading wicket)\b/i.test(text)) {
    const scope = /\b(this innings|current innings)\b/i.test(text) ? "innings" : "match";
    const rows = bowlingRows(state, scope).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
    if (!rows.length) return { answer: REFUSAL, kind: "best-bowler" };
    const top = rows[0];
    return {
      answer: `${displayName(top.name, players)} has the most wickets, with ${wicketsWord(top.wickets)} for ${runsWord(top.runs)}.`,
      kind: "best-bowler",
    };
  }

  if (/\b(top scorer|most runs|highest score)\b/i.test(text)) {
    const rows = battingRows(state).sort((a, b) => b.runs - a.runs);
    const top = rows[0];
    return { answer: `${displayName(top.name, players)} is the top scorer with ${runsWord(top.runs)}.`, kind: "top-scorer" };
  }

  if (named.length === 1) {
    const player = named[0];
    const bat = battingRows(state).filter((row) => row.name === player.name);
    const bowl = bowlingRows(state, "match").find((row) => row.name === player.name);
    if (/\bsixes\b/i.test(text)) {
      const sixes = bat.reduce((sum, row) => sum + row.sixes, 0);
      if (!bat.length) return { answer: `${displayName(player.name, players)} has not batted yet.`, kind: "sixes" };
      return { answer: `${displayName(player.name, players)} has hit ${sixesWord(sixes)}.`, kind: "sixes" };
    }
    if (/\bfours\b/i.test(text)) {
      const fours = bat.reduce((sum, row) => sum + row.fours, 0);
      if (!bat.length) return { answer: `${displayName(player.name, players)} has not batted yet.`, kind: "fours" };
      return { answer: `${displayName(player.name, players)} has hit ${foursWord(fours)}.`, kind: "fours" };
    }
    if (/\bstrike rate\b/i.test(text)) {
      if (!bat.length) return { answer: `${displayName(player.name, players)} has not batted yet.`, kind: "strike-rate" };
      const runs = bat.reduce((sum, row) => sum + row.runs, 0);
      const balls = bat.reduce((sum, row) => sum + row.balls, 0);
      const rate = balls ? Math.round((runs * 10000) / balls) / 100 : 0;
      return { answer: `${displayName(player.name, players)} has a strike rate of ${rate}.`, kind: "strike-rate" };
    }
    if (/\beconomy\b/i.test(text)) {
      if (!bowl) return { answer: `${displayName(player.name, players)} has not bowled yet.`, kind: "economy" };
      const overs = `${Math.floor(bowl.legalBalls / 6)}.${bowl.legalBalls % 6}`;
      return { answer: `${displayName(player.name, players)} has an economy of ${bowl.economy}, from ${bowl.runs} runs in ${overs} overs.`, kind: "economy" };
    }
    if (/\bwickets?\b/i.test(text)) {
      if (!bowl) return { answer: `${displayName(player.name, players)} has not bowled yet.`, kind: "wickets" };
      return { answer: `${displayName(player.name, players)} has ${wicketsWord(bowl.wickets)}.`, kind: "wickets" };
    }
    if (/\bballs\b/i.test(text) && !/\bruns\b/i.test(text)) {
      if (!bat.length) return { answer: `${displayName(player.name, players)} has not batted yet.`, kind: "balls" };
      const balls = bat.reduce((sum, row) => sum + row.balls, 0);
      return { answer: `${displayName(player.name, players)} has faced ${ballsWord(balls)}.`, kind: "balls" };
    }
    if (/\b(runs?|scored|score)\b/i.test(text)) {
      if (!bat.length) return { answer: `${displayName(player.name, players)} has not batted yet.`, kind: "runs" };
      const runs = bat.reduce((sum, row) => sum + row.runs, 0);
      const balls = bat.reduce((sum, row) => sum + row.balls, 0);
      return { answer: `${displayName(player.name, players)} has scored ${runsWord(runs)} from ${ballsWord(balls)}.`, kind: "runs" };
    }
  }

  if (/\bpartnership\b/i.test(text)) {
    const { partnership } = require("./facts");
    const stand = partnership(deliveries || []);
    return { answer: `The partnership is ${runsWord(stand.runs)} from ${ballsWord(stand.balls)}.`, kind: "partnership" };
  }

  if (/\b(this over|current over|last over)\b/i.test(text)) {
    const last = snap.lastBall.delivery;
    const balls = (deliveries || []).filter((ball) => ball.innings === last.innings && ball.overNo === last.overNo);
    const runs = balls.reduce((sum, ball) => sum + require("./scoring").teamRuns(ball), 0);
    return { answer: `This over has ${runsWord(runs)} from ${balls.length} balls.`, kind: "over" };
  }

  if (/\b(required rate|need|needed|chase|target|balls left)\b/i.test(text)) {
    if (snap.currentInnings !== 2) return { answer: "This is the first innings, so there is no chase yet.", kind: "chase" };
    const needed = Math.max(0, targetRuns - snap.score.runs);
    const left = Math.max(0, 120 - snap.score.legalBalls);
    if (needed === 0) return { answer: "The target was reached.", kind: "chase" };
    const rate = left ? Math.round((needed / left) * 600) / 100 : 0;
    return { answer: `The chase needs ${runsWord(needed)} from ${ballsWord(left)}. The required rate is ${rate}. Target ${targetRuns}.`, kind: "chase" };
  }

  if (/\b(score|innings)\b/i.test(text) || teamHits.length) {
    if (/\bfirst innings\b/i.test(text) && snap.innings[0]) {
      const first = snap.innings[0];
      return { answer: `${first.battingTeam} made ${first.runs} for ${first.wickets} after ${first.overs} overs.`, kind: "score" };
    }
    return {
      answer: `${snap.score.battingTeam} are ${snap.score.runs} for ${snap.score.wickets} after ${snap.score.overs} overs.`,
      kind: "score",
    };
  }

  return { answer: "That question is not something this match data can answer.", kind: "help", suggestions: suggestionsFor(snap, text) };
}

function suggestionsFor(snap, question = "") {
  const pools = [];
  if (!snap.lastBall) {
    pools.push(["What is the score?", "What does lbw mean?", "Who is the top scorer?", "What does a wide mean?"]);
  } else if (snap.currentInnings === 2 && snap.score.runs < (snap.targetRuns || 156)) {
    pools.push([
      "How many runs are needed?",
      "What is the required rate?",
      "What is the partnership?",
      "Who is the top scorer?",
      "What is the score?",
      "How many balls are left?",
    ]);
  } else if (snap.currentInnings === 2) {
    pools.push(["Who won the match?", "Who is the top scorer?", "What is the score?", "Who has the most wickets?"]);
  } else {
    pools.push(["What is the score?", "Who is the top scorer?", "What is the partnership?", "Who has the most wickets?", "What does lbw mean?"]);
  }
  const pool = pools[0];
  const start = Math.abs([...String(question)].reduce((sum, ch) => sum + ch.charCodeAt(0), snap.score?.legalBalls || 0)) % pool.length;
  const picked = [];
  for (let i = 0; i < pool.length && picked.length < 3; i += 1) {
    picked.push(pool[(start + i) % pool.length]);
  }
  return picked;
}

function predictionAnswer(snap, historyApi) {
  if (!snap.lastBall || snap.currentInnings !== 2) {
    return "I do not predict the winner.";
  }
  const afterOver = Math.floor(snap.score.legalBalls / 6);
  const needed = Math.max(0, snap.targetRuns - snap.score.runs);
  if (needed === 0) return "I do not predict. The target was reached.";
  if (!historyApi?.similarChases || afterOver < 1) return "I do not predict the winner.";
  const row = historyApi.similarChases(afterOver, needed, snap.score.wickets);
  if (!row.situations) return "I do not predict the winner.";
  return `I do not predict the winner. In ${row.situations} similar IPL chases, the chasing side won ${row.won} and lost ${row.lost}.`;
}

const TACTICAL_WORDS =
  /\b(why|how|should|strategy|tactic|tactics|approach|key|matchup|dominating|change|plan|predict|prediction|chance|momentum|weakness|strength)\b/i;
const STAT_HOW = /\bhow many\b|\bhow much\b/i;
const FALLTHROUGH = "That question is not something this match data can answer.";

function codedAnswer(args, computed) {
  return {
    answer: computed.answer,
    source: "code",
    kind: computed.kind,
    suggestions: computed.suggestions || suggestionsFor(args.snap, args.question),
  };
}

function shouldAskGemini(question, computed) {
  const text = String(question || "").trim();
  if (!text) return false;
  if (computed.kind === "injection") return false;
  if (computed.kind === "help" || computed.kind === "prediction" || computed.kind === "no-prediction") return true;
  if (computed.answer === FALLTHROUGH) return true;
  if (STAT_HOW.test(text) && !/\b(why|should|strategy|tactic|approach|matchup|momentum)\b/i.test(text)) return false;
  return TACTICAL_WORDS.test(text);
}

function demoAskFacts(args) {
  const snap = args.snap || {};
  const last = snap.lastBall?.delivery || {};
  const deliveries = args.deliveries || [];
  const { partnership } = require("./facts");
  const stand = deliveries.length ? partnership(deliveries) : null;
  const recent = deliveries.slice(-12).map((ball) => {
    const runs = require("./scoring").teamRuns(ball);
    const wicket = ball.wicketType ? ` wicket (${ball.wicketType})` : "";
    return `${ball.bowler || "Bowler"} to ${ball.striker || "Batter"}: ${runs} run${runs === 1 ? "" : "s"}${wicket}`;
  });
  let requiredRate = null;
  if (snap.currentInnings === 2 && args.targetRuns != null && snap.score) {
    const needed = Math.max(0, args.targetRuns - snap.score.runs);
    const left = Math.max(0, 120 - snap.score.legalBalls);
    requiredRate = left ? Math.round((needed / left) * 600) / 100 : 0;
  }
  return {
    teams: args.teams || snap.teams,
    score: snap.score,
    overs: snap.score?.overs,
    striker: last.striker || null,
    nonStriker: last.nonStriker || null,
    bowler: last.bowler || null,
    recent,
    partnership: stand,
    requiredRate,
    pitchTag: args.pitchTag || null,
    ground: args.ground || snap.venue || snap.ground,
    status: snap.status || (snap.lastBall ? "live" : "empty"),
  };
}

async function answerQuestion(args) {
  const computed = answerQuestionSync(args);
  const provider = args.provider;
  const coded = codedAnswer(args, computed);
  if (!provider || provider.name === "none" || typeof provider.complete !== "function") {
    return coded;
  }
  if (!shouldAskGemini(args.question, computed)) {
    return coded;
  }
  try {
    const facts = demoAskFacts(args);
    const prompt = [
      "You are a sharp, grounded cricket analyst for Krikbuzz Live.",
      "Answer in 2-3 concise sentences using ONLY the provided match JSON (scores, batters, bowlers, recent balls, venue, squads, status).",
      "Do not invent numbers, players, or events that are not present in the facts.",
      "For tactical, open-ended, or prediction questions such as \"What should India focus on in the powerplay?\" or \"What should the bowling captain change?\", reason directly from the actual players, venue, score, and recent overs in the facts.",
      "Give a grounded analyst answer from the players, venue, score, and recent overs in the facts.",
      JSON.stringify(facts),
      `Question: ${args.question}`,
    ].join("\n");
    const reply = String((await provider.complete(prompt, { maxOutputTokens: 320, temperature: 0.45 })) || "").trim();
    if (!reply) return coded;
    return { answer: reply, source: "gemini", kind: "ai", suggestions: coded.suggestions };
  } catch {
    return coded;
  }
}

module.exports = { answerQuestion, answerQuestionSync, shouldAskGemini, REFUSAL, HELP, GLOSSARY, findPlayers };
