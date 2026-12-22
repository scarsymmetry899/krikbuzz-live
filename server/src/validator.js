const BANNED = [
  "line",
  "length",
  "bounce",
  "pitched",
  "pitching",
  "yorker",
  "bouncer",
  "drive",
  "cut shot",
  "pull shot",
  "sweep",
  "cover",
  "midwicket",
  "mid-off",
  "mid on",
  "fine leg",
  "third man",
  "slip",
  "gully",
  "crowd",
  "weather",
  "rain",
  "emotion",
  "nervous",
  "delighted",
  "pressure cooker",
];

function numbersIn(text) {
  return [...String(text).matchAll(/\d+(?:\.\d+)?/g)].map((match) => match[0]);
}

function validateLine(text, facts, knownNames) {
  const line = String(text || "").trim();
  if (!line) return { ok: false, reason: "empty" };
  if (line.length > 280) return { ok: false, reason: "too long" };
  const lower = line.toLowerCase();
  for (const word of BANNED) {
    if (lower.includes(word)) return { ok: false, reason: `banned:${word}` };
  }
  const allowedNumbers = new Set(facts.allowedNumbers || []);
  for (const number of numbersIn(line)) {
    if (!allowedNumbers.has(number)) return { ok: false, reason: `number:${number}` };
  }
  const allowedNames = new Set(facts.allowedNames || []);
  for (const name of knownNames || []) {
    if (name && line.includes(name) && !allowedNames.has(name)) {
      return { ok: false, reason: `name:${name}` };
    }
  }
  return { ok: true };
}

module.exports = { validateLine, BANNED, numbersIn };
