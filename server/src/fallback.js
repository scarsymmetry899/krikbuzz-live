function fallbackLine(facts, seq) {
  const event = facts.facts.find((fact) => fact.id === "event");
  const extras = facts.facts.filter((fact) => fact.id !== "event");
  const pick = extras[seq % Math.max(extras.length, 1)] || extras[0];
  const openers = [
    event ? event.text : `${facts.bowler} to ${facts.batter}.`,
    `${facts.bowler} bowls to ${facts.batter}. ${event ? event.text.split(": ").slice(1).join(": ") : ""}`.trim(),
    `${facts.batter} faces ${facts.bowler}. ${event ? event.text.split(": ").slice(1).join(": ") : ""}`.trim(),
  ];
  const opener = openers[seq % openers.length];
  if (!pick) return opener;
  return `${opener} ${pick.text}`;
}

module.exports = { fallbackLine };
