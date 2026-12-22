function countText(value) {
  return String(value ?? 0);
}

function baseBits(stat) {
  return [
    `${countText(stat.balls)} balls`,
    `${countText(stat.runs)} runs`,
    `SR ${stat.strikeRate ?? 0}`,
  ];
}

function tailBits(stat) {
  const bits = [
    `${countText(stat.matches)} matches`,
    `${stat.firstDate} to ${stat.lastDate}`,
  ];
  if (stat.sampleNote) bits.push(stat.sampleNote);
  return bits;
}

export function formatBatterBowlerLine(stat, emptyLabel) {
  if (!stat) return emptyLabel;
  const bowlerWickets = stat.bowlerWickets ?? 0;
  const dismissals = stat.dismissals ?? 0;
  const otherDismissals = Math.max(0, dismissals - bowlerWickets);
  const bits = [
    ...baseBits(stat),
    `out ${countText(bowlerWickets)}`,
    ...tailBits(stat),
  ];
  if (otherDismissals > 0) {
    const label = otherDismissals === 1 ? "other dismissal" : "other dismissals";
    bits.push(`${otherDismissals} ${label} not credited to the bowler`);
  }
  return bits.join(" · ");
}

export function formatBatterHistoryLine(stat, emptyLabel) {
  if (!stat) return emptyLabel;
  const bits = [
    ...baseBits(stat),
    `out ${countText(stat.dismissals)}`,
    ...tailBits(stat),
  ];
  return bits.join(" · ");
}
