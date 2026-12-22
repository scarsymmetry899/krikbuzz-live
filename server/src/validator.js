const BANNED = [
  "line",
  "length",
  "bounce",
  "pitched",
  "pitching",
  "yorker",
  "bouncer",
  "drive",
  "cover",
  "midwicket",
  "gully",
  "crowd",
  "weather",
  "rain",
  "emotion",
  "nervous",
  "delighted",
  "prediction",
  "will win",
];

const WORD_NUMBERS = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  single: 1,
  double: 2,
  couple: 2,
  pair: 2,
};

function bannedHit(text, phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

function normalizeNumberWords(text) {
  let value = ` ${String(text).toLowerCase()} `;
  value = value.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[-\s](one|two|three|four|five|six|seven|eight|nine)\b/g, (_, tens, ones) => {
    return String(WORD_NUMBERS[tens] + WORD_NUMBERS[ones]);
  });
  value = value.replace(/\b(one|two|three|four|five|six|seven|eight|nine)\s+hundred\b/g, (_, n) => {
    return String(WORD_NUMBERS[n] * 100);
  });
  value = value.replace(/\b(four|six)\b(?=\s+(from|off|for|runs?|balls?|wickets?|times|overs?))/g, (word) => String(WORD_NUMBERS[word]));
  value = value.replace(/\b(is|was|on)\s+(four|six)\b/g, (_, verb, word) => `${verb} ${WORD_NUMBERS[word]}`);
  for (const [word, number] of Object.entries(WORD_NUMBERS)) {
    if (word === "four" || word === "six") continue;
    value = value.replace(new RegExp(`\\b${word}\\b`, "g"), String(number));
  }
  return value;
}

const OTHER_TEAMS = [
  "mumbai indians",
  "mumbai",
  "chennai super kings",
  "chennai",
  "kolkata knight riders",
  "kolkata",
  "rajasthan royals",
  "sunrisers hyderabad",
  "delhi capitals",
  "punjab kings",
  "lucknow super giants",
  "lucknow",
];

function numbersIn(text) {
  return [...normalizeNumberWords(text).matchAll(/\d+(?:\.\d+)?/g)].map((match) => match[0]);
}

function surnamesOf(fullName) {
  const parts = String(fullName).split(/\s+/).filter(Boolean);
  return parts.filter((part) => part.length > 2 && !/^[A-Z]{1,3}$/.test(part));
}

function validateLine(text, facts, knownNames) {
  const line = String(text || "").trim();
  if (!line) return { ok: false, reason: "empty" };
  if (line.length > 420) return { ok: false, reason: "too long" };
  if (/[{}]/.test(line)) return { ok: false, reason: "placeholder" };

  const lower = line.toLowerCase();
  for (const team of OTHER_TEAMS) {
    if (new RegExp(`\\b${team}\\b`, "i").test(line)) return { ok: false, reason: `team:${team}` };
  }
  if (/\bin t20 cricket\b/i.test(line) || /\bacross t20\b/i.test(line)) {
    return { ok: false, reason: "scope" };
  }
  if (/\boff the mark\b/i.test(line) && Number(facts.batterRunsBefore || 0) > 0) {
    return { ok: false, reason: "off the mark" };
  }
  const down = lower.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+down\b/);
  if (down) {
    const spoken = WORD_NUMBERS[down[1]] ?? Number(down[1]);
    const wickets = facts.score ? Number(facts.score.wickets) : null;
    if (wickets == null || spoken !== wickets) return { ok: false, reason: "wickets down" };
  }
  if (/\b(in a row|consecutive|back-to-back|back to back)\b/i.test(line)) {
    const dots = Number(facts.dotsInARow || 0);
    const dotClaim = /\bdots?\b/i.test(line);
    if (!dotClaim || dots < 2) return { ok: false, reason: "streak" };
  }
  for (const word of BANNED) {
    if (bannedHit(line, word)) return { ok: false, reason: `banned:${word}` };
  }

  const allowedNumbers = new Set((facts.allowedNumbers || []).map(String));
  const foundNumbers = numbersIn(line);
  for (const number of foundNumbers) {
    if (!allowedNumbers.has(number)) return { ok: false, reason: `number:${number}` };
  }

  const allowedNames = new Set(facts.allowedNames || []);
  for (const name of knownNames || []) {
    if (!name) continue;
    if (line.includes(name) && !allowedNames.has(name)) {
      return { ok: false, reason: `name:${name}` };
    }
    for (const surname of surnamesOf(name)) {
      const re = new RegExp(`\\b${surname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
      if (re.test(line) && !allowedNames.has(name) && ![...allowedNames].some((allowed) => allowed.includes(surname))) {
        return { ok: false, reason: `surname:${surname}` };
      }
    }
  }

  const bindings = facts.bindings || [];
  if (bindings.length) {
    const normalized = normalizeNumberWords(line);
    for (const name of allowedNames) {
      const labels = [name, ...String(name).split(/\s+/).filter((part) => part.length > 3)];
      for (const label of labels) {
      if (!line.includes(label)) continue;
      const index = line.indexOf(label);
      const rawWindow = normalized.slice(index);
      const stop = rawWindow.search(/[.!?](?:\s|$)/);
      const window = stop === -1 ? rawWindow : rawWindow.slice(0, stop);
      const nearby = [...window.matchAll(/\d+(?:\.\d+)?/g)].map((match) => match[0]);
      for (const number of nearby) {
        const ok = bindings.some((binding) => binding.numbers.includes(number) && binding.names.some((bound) => bound === name || bound.endsWith(` ${label}`) || bound === label));
        const globalOk = bindings.some((binding) => binding.numbers.includes(number) && binding.names.length === 0);
        if (!ok && !globalOk) {
          const anyone = bindings.some((binding) => binding.numbers.includes(number));
          if (anyone) return { ok: false, reason: `pair:${name}:${number}` };
        }
      }
      }
    }

    for (const match of normalizeNumberWords(line).matchAll(/(\d+(?:\.\d+)?)\s+(runs?|balls?|wickets?)/g)) {
      const number = match[1];
      const unit = match[2].replace(/s$/, "");
      const unitOk = bindings.some((binding) => {
        if (!binding.numbers.includes(number)) return false;
        return new RegExp(`\\b${number}\\s+${unit}`).test(normalizeNumberWords(binding.text));
      });
      if (!unitOk && bindings.some((binding) => binding.numbers.includes(number))) {
        // Allow scoreboard figures such as "161 for 5" which are not unit phrases.
        const scoreLike = bindings.some((binding) => binding.id === "score" && binding.numbers.includes(number));
        if (!scoreLike) return { ok: false, reason: `unit:${number}:${unit}` };
      }
    }
  }

  return { ok: true };
}

function digitMultiset(text) {
  return [...String(text).matchAll(/\d+(?:\.\d+)?/g)].map((match) => match[0]).sort();
}

function spelledNumbers(text) {
  const words = Object.keys(WORD_NUMBERS);
  const found = [];
  for (const word of words) {
    const re = new RegExp(`\\b${word}\\b`, "gi");
    if (re.test(text)) found.push(word.toLowerCase());
  }
  return found;
}

function tailOf(line) {
  const text = String(line || "").trim();
  const match = text.match(/^[^.!?]+[.!?]\s*([\s\S]*)$/);
  return match ? match[1].trim() : "";
}

function sentencesOf(text) {
  return String(text || "")
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function validateAiTail(aiLine, codeLine, facts, knownNames, players) {
  const base = validateLine(aiLine, facts, knownNames);
  if (!base.ok) return base;
  const codeTail = tailOf(codeLine);
  const aiTail = tailOf(aiLine);
  if (!codeTail) return { ok: true };
  if (!aiTail) return { ok: false, reason: "missing tail" };

  const codeDigits = digitMultiset(codeTail).join(",");
  const aiDigits = digitMultiset(aiTail).join(",");
  if (codeDigits !== aiDigits) return { ok: false, reason: "tail numbers" };

  for (const word of spelledNumbers(aiTail)) {
    if (!new RegExp(`\\b${word}\\b`, "i").test(codeTail)) return { ok: false, reason: `spelled:${word}` };
  }

  for (const sentence of sentencesOf(aiTail)) {
    if (/^[a-z]/.test(sentence)) return { ok: false, reason: "lowercase sentence" };
  }

  const codeLower = codeTail.toLowerCase();
  const aiLower = aiTail.toLowerCase();
  const labels = [];
  for (const name of knownNames || []) {
    for (const surname of surnamesOf(name)) labels.push(surname);
  }
  for (const team of ["Gujarat", "Titans", "RCB", "Bengaluru", "Gujarat Titans", "Royal Challengers Bengaluru"]) {
    labels.push(team);
  }
  for (const label of labels) {
    const re = new RegExp(`\\b${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (re.test(codeTail) && !re.test(aiTail)) return { ok: false, reason: `missing:${label}` };
    if (!re.test(codeTail) && re.test(aiTail)) return { ok: false, reason: `introduced:${label}` };
  }

  if (/\bstand\b/i.test(codeTail) && !/\b(stand|partnership)\b/i.test(aiTail)) {
    return { ok: false, reason: "stand" };
  }
  void players;
  void codeLower;
  void aiLower;
  return { ok: true };
}

module.exports = { validateLine, validateAiTail, BANNED, numbersIn, normalizeNumberWords, tailOf };
