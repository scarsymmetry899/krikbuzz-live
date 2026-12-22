function countText(value) {
  return String(value ?? 0);
}

function sinceText(date) {
  if (!date) return "";
  return `since ${String(date).slice(0, 4)}`;
}

export function formatBatterBowlerLine(stat, emptyLabel) {
  if (!stat) return emptyLabel;
  const bowlerWickets = stat.bowlerWickets ?? 0;
  const dismissals = stat.dismissals ?? 0;
  const otherDismissals = Math.max(0, dismissals - bowlerWickets);
  let line = `${countText(stat.balls)} balls, ${countText(stat.runs)} runs, strike rate ${stat.strikeRate ?? 0}, out ${countText(bowlerWickets)}, ${sinceText(stat.firstDate)}`;
  if (stat.sampleNote) line += `. ${stat.sampleNote}`;
  if (otherDismissals > 0) {
    const label = otherDismissals === 1 ? "other dismissal" : "other dismissals";
    line += `. ${otherDismissals} ${label} not credited to the bowler`;
  }
  return line;
}

export function formatBatterHistoryLine(stat, emptyLabel) {
  if (!stat) return emptyLabel;
  let line = `${countText(stat.balls)} balls, ${countText(stat.runs)} runs, strike rate ${stat.strikeRate ?? 0}, out ${countText(stat.dismissals)}, ${sinceText(stat.firstDate)}`;
  if (stat.sampleNote) line += `. ${stat.sampleNote}`;
  return line;
}
