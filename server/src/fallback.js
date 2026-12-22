const { runsWord, ballsWord, wicketsWord, timesWord } = require("./words");
const { displayName, shortTeam } = require("./names");

function rate1(value) {
  if (value == null) return null;
  return (Math.round(value * 10) / 10).toFixed(1);
}

function oversSpoken(score) {
  const [overs, balls] = String(score.overs).split(".").map(Number);
  if (!overs && !balls) return "the start";
  if (!balls) return overs === 1 ? "1 over" : `${overs} overs`;
  if (!overs) return balls === 1 ? "1 ball" : `${balls} balls`;
  return `${overs}.${balls} overs`;
}

function used(previous, key) {
  return previous.some((line) => line.historyKey === key);
}

function h2hLink(facts, players) {
  const batter = displayName(facts.batter, players);
  const bowler = displayName(facts.bowler, players);
  const h2h = facts.h2h;
  if (!h2h || !h2h.balls) {
    return `${batter} and ${bowler} have no meeting before today.`;
  }
  if (h2h.balls < 12) {
    return `${batter} and ${bowler} have hardly met before today, only ${ballsWord(h2h.balls)}.`;
  }
  const perBall = (h2h.runs / h2h.balls).toFixed(1);
  const dismissed =
    (h2h.bowlerWickets || 0) === 0
      ? `${bowler} has not dismissed him`
      : `${bowler} has dismissed him ${timesWord(h2h.bowlerWickets)}`;
  return `Before today ${batter} had ${h2h.runs} from ${h2h.balls} balls against ${bowler}, about ${perBall} a ball, and ${dismissed}.`;
}

function phaseLink(facts, players) {
  const batter = displayName(facts.batter, players);
  const phase = facts.phaseSample;
  if (!phase || phase.balls < 12) return "";
  const usual = (phase.runs / phase.balls).toFixed(1);
  const today = facts.batterBalls ? (facts.batterRuns / facts.batterBalls).toFixed(1) : "0.0";
  return `${batter} is scoring at ${today} a ball today, against about ${usual} a ball in the ${facts.phaseName} before today.`;
}

function groundLink(facts, players) {
  const batter = displayName(facts.batter, players);
  const ground = facts.ground;
  if (!ground || ground.balls < 12) return "";
  return `Before today ${batter} had ${ground.runs} from ${ground.balls} balls at this ground.`;
}

function similarLink(facts) {
  const row = facts.similarChases;
  if (!row || !row.situations) return "";
  return `Before today, in ${row.situations} similar IPL chases, the chasing side won ${row.won} and lost ${row.lost}. That is a record, not a prediction.`;
}

function rateMeaning(facts) {
  const after = facts.chaseAfter;
  if (!after || after.requiredRate == null) return "";
  const now = Number(rate1(after.requiredRate));
  const start = facts.startChaseRate;
  const boundary = facts.eventKind === "four" || facts.eventKind === "six";
  if (boundary) {
    return `The chase still needs ${after.needed} from ${after.ballsLeft} balls, and the required rate is ${rate1(now)}.`;
  }
  if (now === Number(rate1(start))) return `The required rate is still ${rate1(start)} an over.`;
  if (now < 6) return `The required rate is now ${rate1(now)}, less than a run a ball.`;
  if (now < start) {
    const variants = [
      `The required rate is ${rate1(now)}, below the ${rate1(start)} they needed at the start.`,
      `They now need ${rate1(now)} an over, down from ${rate1(start)} at the start of the chase.`,
      `The asking rate is ${rate1(now)}, easier than the ${rate1(start)} at the start.`,
    ];
    return variants[facts.deliveryIndex % variants.length];
  }
  return `The required rate is ${rate1(now)}, above the ${rate1(start)} an over they began with.`;
}

function lead(facts, players, previous) {
  const bowler = displayName(facts.bowler, players);
  const batter = displayName(facts.batter, players);
  const kind = facts.eventKind;
  const options = [];
  if (kind === "wicket") {
    const who = displayName(facts.dismissedName || facts.batter, players);
    options.push(`${who} is out for ${facts.dismissedRuns} from ${ballsWord(facts.dismissedBalls)}, ${facts.delivery.wicketType} off ${bowler}.`);
  } else if (kind === "four") {
    options.push(`${bowler} to ${batter}, four.`);
    options.push(`${batter} takes four off ${bowler}.`);
  } else if (kind === "six") {
    options.push(`${bowler} to ${batter}, six.`);
    options.push(`${batter} hits six off ${bowler}.`);
  } else if (kind === "dot") {
    options.push(`${bowler} to ${batter}, no run.`);
    options.push(`No run for ${batter} off ${bowler}.`);
    options.push(`${batter} does not score off ${bowler}.`);
    options.push(`Dot ball from ${bowler} to ${batter}.`);
  } else if (kind === "wide") {
    options.push(`${bowler} to ${batter}, wide.`);
    options.push(`Wide from ${bowler} to ${batter}.`);
  } else if (kind === "noball") {
    options.push(`${bowler} to ${batter}, no-ball.`);
  } else if (kind === "legbye") {
    options.push(`${bowler} to ${batter}, ${facts.delivery.legbyes === 1 ? "a leg bye" : `${facts.delivery.legbyes} leg byes`}.`);
  } else if (kind === "bye") {
    options.push(`${bowler} to ${batter}, ${facts.delivery.byes === 1 ? "a bye" : `${facts.delivery.byes} byes`}.`);
  } else {
    const runs = facts.delivery.runsOffBat;
    options.push(`${bowler} to ${batter}, ${runsWord(runs)}.`);
    options.push(`${batter} takes ${runsWord(runs)} off ${bowler}.`);
    if (runs === 1) {
      options.push(`A single for ${batter} off ${bowler}.`);
      options.push(`${batter} gets a single off ${bowler}.`);
    } else if (runs === 2) {
      options.push(`${batter} takes two off ${bowler}.`);
      options.push(`Two runs for ${batter} off ${bowler}.`);
    } else if (runs === 3) {
      options.push(`${batter} takes three off ${bowler}.`);
    }
  }
  const previousLead = previous.length ? previous[previous.length - 1].leadKind : null;
  const start = facts.deliveryIndex % options.length;
  let choice = options[start];
  let leadKind = `${kind}:${start}`;
  if (leadKind === previousLead) {
    const next = (start + 1) % options.length;
    choice = options[next];
    leadKind = `${kind}:${next}`;
  }
  return { text: choice, leadKind };
}

function routineReason(facts, players) {
  const batter = displayName(facts.batter, players);
  const variants = [];
  variants.push(facts.overRuns ? `That over has ${runsWord(facts.overRuns)} so far.` : "No runs in this over yet.");
  if (facts.batterBalls) variants.push(`${batter} is ${facts.batterRuns} from ${ballsWord(facts.batterBalls)}.`);
  if (facts.dotsInOver) variants.push(`${facts.dotsInOver === 1 ? "One dot" : `${facts.dotsInOver} dots`} in this over.`);
  if (facts.partnershipNow && facts.partnershipNow.runs > 1) {
    variants.push(`The stand is ${facts.partnershipNow.runs} from ${ballsWord(facts.partnershipNow.balls)}.`);
  }
  if (facts.chaseAfter && facts.chaseAfter.needed > 0) {
    variants.push(`${shortTeam(facts.score.battingTeam)} need ${facts.chaseAfter.needed} from ${ballsWord(facts.chaseAfter.ballsLeft)}.`);
  }
  return variants[facts.deliveryIndex % variants.length];
}

function writeLine(facts, previousLines = [], players = []) {
  const index = facts.deliveryIndex;
  const batter = displayName(facts.batter, players);
  const bowler = displayName(facts.bowler, players);
  const opening = lead(facts, players, previousLines);
  let historyKey = null;
  let history = "";
  let shape = "plain";
  let extra = "";
  let maxSentences = 2;

  const pairKey = `${facts.delivery.innings}:${facts.batter}:${facts.bowler}:h2h`;
  const wantH2h =
    (facts.firstContestBall || ((facts.eventKind === "four" || facts.eventKind === "six" || facts.eventKind === "dot") && facts.contestBalls <= 2)) &&
    !used(previousLines, pairKey);

  if (facts.matchWon) {
    shape = "win";
    maxSentences = 3;
    extra = `${batter} finishes on ${facts.batterRuns} not out and wins it with a six. ${shortTeam(facts.score.battingTeam)} win by ${wicketsWord(facts.wicketsLeft)} with ${ballsWord(facts.ballsLeft)} left.`;
  } else if (facts.firstInningsDone) {
    shape = "target";
    maxSentences = 3;
    extra = `That sets a target of ${facts.targetSet}. ${shortTeam(facts.score.battingTeam)} finish on ${facts.score.runs} for ${facts.score.wickets}.`;
  } else if (facts.fifty || facts.hundred) {
    shape = facts.hundred ? "hundred" : "fifty";
    maxSentences = 3;
    extra = `${batter} reaches ${facts.hundred ? 100 : 50} from ${ballsWord(facts.batterBalls)}.`;
  } else if (facts.eventKind === "wicket") {
    shape = "wicket";
    maxSentences = 3;
    const stand = facts.partnershipBefore;
    extra =
      stand.runs || stand.balls
        ? `That ends the stand at ${stand.runs}, and ${shortTeam(facts.score.battingTeam)} are ${facts.score.runs} for ${facts.score.wickets}.`
        : `${shortTeam(facts.score.battingTeam)} are ${facts.score.runs} for ${facts.score.wickets}.`;
  } else if (facts.firstBallOfMatch) {
    shape = "first";
    extra = "The first ball of the match.";
  } else if (facts.powerplayEnd) {
    shape = "powerplay";
    extra = `The powerplay ends with ${shortTeam(facts.score.battingTeam)} on ${facts.score.runs} for ${facts.score.wickets}.`;
  } else if (facts.chaseHalfway) {
    shape = "halfway";
    extra = `Halfway in the chase, ${shortTeam(facts.score.battingTeam)} need ${facts.chaseAfter.needed} from ${ballsWord(facts.chaseAfter.ballsLeft)}.`;
    history = similarLink(facts);
    if (history) historyKey = "similar:halfway";
  } else if (facts.standFifty) {
    shape = "stand";
    extra = `The stand reaches ${facts.partnershipNow.runs}.`;
  } else if (facts.over) {
    shape = "over";
    extra = `That ends the over with ${runsWord(facts.over.runs)}, and ${shortTeam(facts.score.battingTeam)} are ${facts.score.runs} for ${facts.score.wickets}.`;
  } else if (facts.lastOver) {
    shape = "last-over";
    extra = `This is the last over, and ${shortTeam(facts.score.battingTeam)} need ${facts.chaseAfter.needed} from ${ballsWord(facts.chaseAfter.ballsLeft)}.`;
  } else if (facts.targetNear && (facts.eventKind === "four" || facts.eventKind === "six" || facts.eventKind === "wicket")) {
    shape = "near";
    extra = `${shortTeam(facts.score.battingTeam)} need ${facts.chaseAfter.needed} from ${ballsWord(facts.chaseAfter.ballsLeft)}.`;
  } else if (facts.eventKind === "four" || facts.eventKind === "six" || facts.dotsInARow >= 3 || facts.eventKind === "wicket") {
    shape = "notable";
    extra = facts.chaseAfter ? rateMeaning(facts) : `${batter} is ${facts.batterRuns} from ${ballsWord(facts.batterBalls)}.`;
  } else if (facts.newBatterFirstBall) {
    shape = "new";
    extra = `${batter}'s first ball.`;
  } else {
    shape = "plain";
    extra = routineReason(facts, players);
  }

  if (!history && wantH2h) {
    history = h2hLink(facts, players);
    historyKey = pairKey;
  } else if (!history && (facts.eventKind === "four" || facts.eventKind === "six") && index % 4 === 0) {
    const phaseKey = `${facts.delivery.innings}:${facts.batter}:phase`;
    const groundKey = `${facts.delivery.innings}:${facts.batter}:ground`;
    if (!used(previousLines, phaseKey)) {
      history = phaseLink(facts, players);
      if (history) historyKey = phaseKey;
    } else if (!used(previousLines, groundKey)) {
      history = groundLink(facts, players);
      if (history) historyKey = groundKey;
    }
  }

  let text = `${opening.text} ${extra}`.replace(/\s+/g, " ").trim();
  if (history && text.length + history.length + 1 <= 220) {
    text = `${text} ${history}`;
    maxSentences = Math.max(maxSentences, 3);
  } else if (history) {
    historyKey = null;
  }

  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > maxSentences) text = sentences.slice(0, maxSentences).join(" ");
  if (text.length > 220) text = text.slice(0, 217).replace(/\s+\S*$/, "") + ".";

  return {
    text,
    shape,
    leadKind: opening.leadKind,
    historyKey,
    batter: facts.batter,
    historyScope: facts.historyScope,
  };
}

function fallbackLine(facts, previousLines, players) {
  return writeLine(facts, previousLines, players).text;
}

module.exports = { fallbackLine, writeLine, h2hLink };
