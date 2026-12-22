const { runsWord, ballsWord, wicketsWord, oversWord, timesWord } = require("./words");

function pick(index, variants) {
  return variants[index % variants.length];
}

function historyUsable(sample) {
  return sample && sample.balls >= 12;
}

function recentHistory(previousLines, batter, key) {
  const window = previousLines.slice(-12);
  return window.some((line) => line.batter === batter && line.historyKey === key);
}

function chaseReason(facts) {
  if (!facts.chaseAfter) return "";
  if (facts.matchWon) {
    return `That takes ${facts.score.battingTeam} to ${facts.score.runs}, so they win by ${wicketsWord(facts.wicketsLeft)} with ${ballsWord(facts.ballsLeft)} left.`;
  }
  const before = facts.chaseBefore;
  const after = facts.chaseAfter;
  if (before && before.requiredRate != null && after.requiredRate != null && before.requiredRate !== after.requiredRate) {
    return `they need ${runsWord(after.needed)} from ${ballsWord(after.ballsLeft)}, so the required rate moves from ${before.requiredRate} to ${after.requiredRate}.`;
  }
  return `they need ${runsWord(after.needed)} from ${ballsWord(after.ballsLeft)}.`;
}

function scoreReason(facts) {
  return `${facts.score.battingTeam} are ${facts.score.runs} for ${facts.score.wickets} after ${facts.score.overs} overs.`;
}

function h2hSentence(facts) {
  const h2h = facts.h2h;
  if (!historyUsable(h2h)) {
    if (h2h && h2h.balls > 0 && h2h.balls < 12) {
      return `${facts.batter} and ${facts.bowler} have hardly met in ${facts.historyScope}.`;
    }
    return "";
  }
  const dismissed =
    (h2h.bowlerWickets || 0) === 0
      ? `${facts.bowler} has not dismissed him`
      : `${facts.bowler} has dismissed him ${timesWord(h2h.bowlerWickets)}`;
  return `In ${facts.historyScope}, ${facts.batter} has scored ${h2h.runs} from ${ballsWord(h2h.balls)} against ${facts.bowler}, and ${dismissed}.`;
}

function writeLine(facts, previousLines = []) {
  const index = facts.deliveryIndex;
  const open = `${facts.bowler} to ${facts.batter}`;
  let historyKey = null;
  let shape = "plain";
  let reason = "";

  if (facts.matchWon) {
    shape = "win";
    reason = chaseReason(facts);
  } else if (facts.firstInningsDone) {
    shape = "innings-end";
    reason = `That closes the innings, so ${facts.score.bowlingTeam} need ${facts.targetSet} to win.`;
  } else if (facts.fifty || facts.hundred) {
    shape = facts.hundred ? "hundred" : "fifty";
    const mark = facts.hundred ? 100 : 50;
    reason = `${facts.batter} reaches ${mark} from ${ballsWord(facts.batterBalls)}, so ${scoreReason(facts)}`;
  } else if (facts.eventKind === "wicket") {
    shape = "wicket";
    const stand = facts.partnershipBefore;
    const standText =
      stand.runs === 0 && stand.balls === 0
        ? "The new batter is out without a run added to a stand."
        : `That ends a stand of ${runsWord(stand.runs)} from ${ballsWord(stand.balls)}.`;
    const scoreBit = facts.dismissedName
      ? `${facts.dismissedName} made ${facts.dismissedRuns} from ${ballsWord(facts.dismissedBalls)}.`
      : "";
    reason = `${scoreBit} ${standText} ${scoreReason(facts)}`.replace(/\s+/g, " ").trim();
    if (!recentHistory(previousLines, facts.batter, "h2h") && historyUsable(facts.h2h)) {
      reason += ` ${h2hSentence(facts)}`;
      historyKey = "h2h";
    }
  } else if (facts.firstBallOfMatch) {
    shape = "first";
    reason = `This is the first ball of the match, so ${scoreReason(facts)}`;
  } else if (facts.chaseAfter && (facts.eventKind === "four" || facts.eventKind === "six" || facts.dotsInARow >= 3)) {
    shape = facts.dotsInARow >= 3 && facts.eventKind === "dot" ? "dots" : "chase-boundary";
    if (shape === "dots") {
      reason = `That is ${facts.dotsInARow} dots in a row. ${chaseReason(facts)}`;
    } else {
      reason = chaseReason(facts);
    }
  } else if (facts.over) {
    shape = "over";
    reason = `That ends over ${facts.over.overNumber}, which cost ${runsWord(facts.over.runs)}. ${facts.chaseAfter ? chaseReason(facts) : scoreReason(facts)}`;
  } else if (facts.newBatterFirstBall) {
    shape = "new-batter";
    reason = `This is ${facts.batter}'s first ball, so ${facts.chaseAfter ? chaseReason(facts) : scoreReason(facts)}`;
  } else if (facts.eventKind === "four" || facts.eventKind === "six") {
    shape = "boundary";
    reason = facts.chaseAfter ? chaseReason(facts) : scoreReason(facts);
    if (!recentHistory(previousLines, facts.batter, "phase") && historyUsable(facts.phaseSample)) {
      reason += ` In the ${facts.phaseName} in ${facts.historyScope}, ${facts.batter} has scored ${facts.phaseSample.runs} from ${ballsWord(facts.phaseSample.balls)}.`;
      historyKey = "phase";
    }
  } else if (facts.eventKind === "dot" && facts.chaseAfter) {
    shape = "chase-dot";
    reason = chaseReason(facts);
  } else if (facts.spell && facts.spell.wickets > 0 && index % 5 === 0) {
    shape = "spell";
    reason = `${facts.bowler} has ${wicketsWord(facts.spell.wickets)} for ${runsWord(facts.spell.runs)} in this innings. ${scoreReason(facts)}`;
  } else {
    shape = "plain";
    const variants = [
      facts.chaseAfter ? chaseReason(facts) : scoreReason(facts),
      scoreReason(facts),
    ];
    reason = pick(index, variants);
  }

  const previousShape = previousLines.length ? previousLines[previousLines.length - 1].shape : null;
  if (previousShape === shape) {
    if (facts.chaseAfter && !facts.matchWon) {
      reason = `${facts.score.battingTeam} are ${facts.score.runs} for ${facts.score.wickets}, and they still need ${runsWord(facts.chaseAfter.needed)} from ${ballsWord(facts.chaseAfter.ballsLeft)}.`;
      shape = `${shape}-alt`;
    } else if (!facts.matchWon && !facts.firstInningsDone && facts.eventKind !== "wicket") {
      reason = `${facts.score.battingTeam} move to ${facts.score.runs} for ${facts.score.wickets} after ${facts.score.overs} overs.`;
    }
    shape = `${shape}-alt`;
  }

  const eventLead = pick(index, [
    `${open}, ${facts.eventPhrase}.`,
    `${open}: ${facts.eventPhrase}.`,
  ]);
  const text = `${eventLead} ${reason}`.replace(/\s+/g, " ").replace(/(^|[.!?]\s+)([a-z])/g, (_, lead, letter) => lead + letter.toUpperCase()).trim();
  return { text, shape, historyKey, batter: facts.batter };
}

function fallbackLine(facts, previousLines) {
  return writeLine(facts, previousLines).text;
}

module.exports = { fallbackLine, writeLine, h2hSentence };
