export function formatBallLabel(ball) {
  if (!ball || ball.overNo == null || ball.deliveryInOver == null) return "0.0";
  return `${ball.overNo + 1}.${ball.deliveryInOver}`;
}

function overGroups(balls) {
  const groups = [];
  for (const ball of balls) {
    const loopNumber = ball.loopNumber || 1;
    const last = groups[groups.length - 1];
    if (!last || last.loopNumber !== loopNumber || last.innings !== ball.innings || last.overNo !== ball.overNo) {
      groups.push({
        loopNumber,
        innings: ball.innings,
        overNo: ball.overNo,
        count: 1,
      });
    } else {
      last.count += 1;
    }
  }
  return groups;
}

export function catchupCopy(balls) {
  if (!balls.length) return { summary: "", caption: "Balls in order, not where they pitched" };
  const groups = overGroups(balls);
  const notes = [];
  for (let i = 1; i < groups.length; i += 1) {
    if (groups[i].loopNumber !== groups[i - 1].loopNumber) notes.push("the replay started a new loop");
    else if (groups[i].innings !== groups[i - 1].innings) notes.push("the innings changed");
  }
  const overBits = groups.map((group) => {
    const over = group.overNo + 1;
    return `${group.count} in Over ${over} of innings ${group.innings}`;
  });
  const first = groups[0];
  const last = groups[groups.length - 1];
  let caption = `Over ${first.overNo + 1}`;
  if (groups.length === 2) caption = `Over ${first.overNo + 1} → Over ${last.overNo + 1}`;
  if (groups.length > 2) caption = `Over ${first.overNo + 1} → Over ${last.overNo + 1}, ${groups.length} overs`;
  if (first.innings !== last.innings) caption += " · innings change";
  if (first.loopNumber !== last.loopNumber) caption += " · new replay loop";

  const noteText = notes.length ? ` ${notes.join(", ")}.` : "";
  return {
    summary: `Covers rolled off · ${balls.length} missed balls landed in order: ${overBits.join(", then ")}.${noteText}`,
    caption,
  };
}

export function phaseChangeNote(previous, next) {
  if (!previous || !next) return "";
  if (next.loopNumber !== previous.loopNumber) return "The replay has started again from ball 1.";
  if (next.innings !== previous.innings) {
    return `Innings change. ${next.battingTeam || "The chasing side"} are batting.`;
  }
  return "";
}
