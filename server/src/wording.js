const crypto = require("crypto");
const { displayName, shortTeam } = require("./names");

const TOKEN_HELP = {
  BATTER: "the batter facing this ball",
  BOWLER: "the bowler of this ball",
  OUT_BATTER: "the batter who is out, if anyone",
  BATTING_TEAM: "the batting team",
  BOWLING_TEAM: "the bowling team",
  RUNS_NEEDED: "runs still needed in the chase",
  BALLS_LEFT: "balls left in the chase",
  REQUIRED_RATE: "required rate now, one decimal",
  START_RATE: "required rate at the start of the chase",
  H2H_RUNS: "runs the batter scored off this bowler before today",
  H2H_BALLS: "balls the batter faced from this bowler before today",
  H2H_WICKETS: "times this bowler dismissed this batter before today",
  H2H_RATE: "the batter's runs per ball against this bowler before today",
  BATTER_RUNS: "the batter's runs today",
  BATTER_BALLS: "the batter's balls today",
  SCORE_RUNS: "team runs",
  SCORE_WICKETS: "team wickets",
  OVER_RUNS: "runs in this over so far",
  STAND_RUNS: "partnership runs",
  STAND_BALLS: "partnership balls",
  GROUND_RUNS: "batter's runs at this ground before today",
  GROUND_BALLS: "batter's balls at this ground before today",
  PHASE_RATE: "batter's usual runs per ball in this phase before today",
  TODAY_RATE: "batter's runs per ball today",
  SIMILAR_N: "number of similar past IPL chases",
  SIMILAR_WON: "how many of those chases were won",
  SIMILAR_LOST: "how many of those chases were lost",
  HISTORY_BALLS: "balls in a small head-to-head sample before today",
};

const GROUPS = {
  H2H_RUNS: "h2h",
  H2H_BALLS: "h2h",
  H2H_WICKETS: "h2h",
  H2H_RATE: "h2h",
  BATTER_RUNS: "batter",
  BATTER_BALLS: "batter",
  RUNS_NEEDED: "chase",
  BALLS_LEFT: "chase",
  REQUIRED_RATE: "chase",
  START_RATE: "chase",
  SCORE_RUNS: "score",
  SCORE_WICKETS: "score",
  OVER_RUNS: "over",
  STAND_RUNS: "stand",
  STAND_BALLS: "stand",
  GROUND_RUNS: "ground",
  GROUND_BALLS: "ground",
  PHASE_RATE: "phase",
  TODAY_RATE: "phase",
  SIMILAR_N: "similar",
  SIMILAR_WON: "similar",
  SIMILAR_LOST: "similar",
};

function splitOpening(line) {
  const text = String(line || "").trim();
  const match = text.match(/^(.+?[.!?])\s*([\s\S]*)$/);
  if (!match) return { opening: text, explanation: "" };
  return { opening: match[1], explanation: match[2] || "" };
}

function tokenValues(facts, players) {
  const h2h = facts.h2h || {};
  const values = {
    BATTER: displayName(facts.batter, players),
    BOWLER: displayName(facts.bowler, players),
    OUT_BATTER: facts.dismissedName ? displayName(facts.dismissedName, players) : "",
    BATTING_TEAM: shortTeam(facts.score.battingTeam),
    BOWLING_TEAM: shortTeam(facts.score.bowlingTeam),
    RUNS_NEEDED: facts.chaseAfter ? String(facts.chaseAfter.needed) : "",
    BALLS_LEFT: facts.chaseAfter ? String(facts.chaseAfter.ballsLeft) : "",
    REQUIRED_RATE: facts.chaseAfter && facts.chaseAfter.requiredRate != null ? Number(facts.chaseAfter.requiredRate).toFixed(1) : "",
    START_RATE: facts.startChaseRate != null ? Number(facts.startChaseRate).toFixed(1) : "",
    H2H_RUNS: h2h.runs != null ? String(h2h.runs) : "",
    H2H_BALLS: h2h.balls != null ? String(h2h.balls) : "",
    H2H_WICKETS: h2h.bowlerWickets != null ? String(h2h.bowlerWickets) : "",
    H2H_RATE: h2h.balls ? (h2h.runs / h2h.balls).toFixed(1) : "",
    BATTER_RUNS: String(facts.batterRuns ?? ""),
    BATTER_BALLS: String(facts.batterBalls ?? ""),
    SCORE_RUNS: String(facts.score.runs),
    SCORE_WICKETS: String(facts.score.wickets),
    OVER_RUNS: String(facts.overRuns ?? ""),
    STAND_RUNS: facts.partnershipNow ? String(facts.partnershipNow.runs) : "",
    STAND_BALLS: facts.partnershipNow ? String(facts.partnershipNow.balls) : "",
    GROUND_RUNS: facts.ground ? String(facts.ground.runs) : "",
    GROUND_BALLS: facts.ground ? String(facts.ground.balls) : "",
    PHASE_RATE: facts.phaseSample && facts.phaseSample.balls ? (facts.phaseSample.runs / facts.phaseSample.balls).toFixed(1) : "",
    TODAY_RATE: facts.batterBalls ? (facts.batterRuns / facts.batterBalls).toFixed(1) : "",
    SIMILAR_N: facts.similarChases ? String(facts.similarChases.situations) : "",
    SIMILAR_WON: facts.similarChases ? String(facts.similarChases.won) : "",
    SIMILAR_LOST: facts.similarChases ? String(facts.similarChases.lost) : "",
    HISTORY_BALLS: h2h.balls != null ? String(h2h.balls) : "",
    STAND_END: facts.partnershipBefore ? String(facts.partnershipBefore.runs) : "",
    TARGET: facts.targetSet ? String(facts.targetSet) : "",
    FIFTY: facts.fifty ? "50" : facts.hundred ? "100" : "",
  };
  return values;
}

function templatizeExplanation(explanation, values) {
  let text = String(explanation || "");
  const used = [];
  const phrases = [
    [`${values.BATTER_RUNS} from ${values.BATTER_BALLS} balls`, "{BATTER_RUNS} from {BATTER_BALLS} balls", ["BATTER_RUNS", "BATTER_BALLS"]],
    [`${values.H2H_RUNS} from ${values.H2H_BALLS} balls`, "{H2H_RUNS} from {H2H_BALLS} balls", ["H2H_RUNS", "H2H_BALLS"]],
    [`${values.STAND_RUNS} from ${values.STAND_BALLS} balls`, "{STAND_RUNS} from {STAND_BALLS} balls", ["STAND_RUNS", "STAND_BALLS"]],
    [`${values.RUNS_NEEDED} from ${values.BALLS_LEFT} balls`, "{RUNS_NEEDED} from {BALLS_LEFT} balls", ["RUNS_NEEDED", "BALLS_LEFT"]],
  ];
  for (const [phrase, tokenPhrase, tokens] of phrases) {
    if (phrase && !phrase.includes("undefined") && text.includes(phrase)) {
      text = text.split(phrase).join(tokenPhrase);
      used.push(...tokens);
    }
  }
  const entries = Object.entries(values)
    .filter(([, value]) => value)
    .sort((a, b) => String(b[1]).length - String(a[1]).length);
  for (const [token, value] of entries) {
    const parts = text.split(/(\{[A-Z0-9_]+\})/g);
    let hit = false;
    text = parts
      .map((part) => {
        if (part.startsWith("{") || !part.includes(value)) return part;
        hit = true;
        return part.split(value).join(`{${token}}`);
      })
      .join("");
    if (hit) used.push(token);
  }
  const leftover = text.split(/(\{[A-Z0-9_]+\}|\bT20\b)/g);
  let extra = 0;
  text = leftover
    .map((part) => {
      if (!part || part.startsWith("{") || part === "T20") return part;
      return part.replace(/\d+(?:\.\d+)?/g, (number) => {
        extra += 1;
        const token = `N${extra}`;
        used.push(token);
        values[token] = number;
        return `{${token}}`;
      });
    })
    .join("");
  return { template: text, used };
}

function tokensIn(text) {
  return [...String(text).matchAll(/\{([A-Z0-9_]+)\}/g)].map((match) => match[1]);
}

function historyTokens(historyKey) {
  if (!historyKey) return [];
  if (historyKey.includes("h2h") || historyKey.endsWith(":h2h")) return ["H2H_RUNS", "H2H_BALLS", "H2H_RATE", "HISTORY_BALLS"];
  if (historyKey.includes("ground")) return ["GROUND_RUNS", "GROUND_BALLS"];
  if (historyKey.includes("phase")) return ["PHASE_RATE", "TODAY_RATE"];
  if (historyKey.includes("similar")) return ["SIMILAR_N", "SIMILAR_WON", "SIMILAR_LOST"];
  return ["H2H_RUNS", "GROUND_RUNS", "PHASE_RATE", "SIMILAR_N"];
}

function validateExplanation(candidate, { allowedTokens, requiredAny, historyRequired }) {
  const text = String(candidate || "").trim();
  if (!text) return { ok: false, reason: "empty explanation" };
  const found = tokensIn(text);
  for (const token of found) {
    if (!allowedTokens.includes(token)) return { ok: false, reason: `unknown token ${token}` };
  }
  if (historyRequired) {
    const needed = requiredAny || [];
    if (!needed.some((token) => found.includes(token))) {
      return { ok: false, reason: "history token missing" };
    }
  }
  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    if (sentence.includes("{H2H_RUNS}") && sentence.includes("{BATTER_BALLS}")) {
      return { ok: false, reason: "runs and balls swapped" };
    }
    if (sentence.includes("{BATTER_RUNS}") && sentence.includes("{H2H_BALLS}")) {
      return { ok: false, reason: "runs and balls swapped" };
    }
  }
  const bare = text.replace(/\{[A-Z0-9_]+\}/g, "").replace(/\bT20\b/g, "");
  if (/\d/.test(bare)) return { ok: false, reason: "bare number" };
  return { ok: true };
}

function fillExplanation(template, values) {
  let text = String(template);
  for (const [token, value] of Object.entries(values)) {
    text = text.split(`{${token}}`).join(value);
  }
  return text;
}

function roleProblem(text, facts, players) {
  const batters = [...new Set([facts.batter, displayName(facts.batter, players)].filter(Boolean))];
  const bowlers = [...new Set([facts.bowler, displayName(facts.bowler, players)].filter(Boolean))];
  const line = String(text);
  const scoring = "(hits|scores|takes|reaches|faces)";
  const bowling = "(bowls|dismisses|concedes)";
  for (const bowler of bowlers) {
    if (new RegExp(`\\b${bowler}\\s+${scoring}\\b`, "i").test(line)) return "bowler used as batter";
    if (new RegExp(`\\b${bowler}\\s+hits\\s+`, "i").test(line)) return "bowler and batter swapped";
  }
  for (const batter of batters) {
    if (new RegExp(`\\b${batter}\\s+${bowling}\\b`, "i").test(line)) return "batter used as bowler";
  }
  for (const bowler of bowlers) {
    for (const batter of batters) {
      if (new RegExp(`\\b${batter}\\s+to\\s+${bowler}\\b`, "i").test(line)) return "bowler and batter swapped";
    }
  }
  return null;
}

function templateHash(opening, template) {
  return crypto.createHash("sha256").update(`${opening}\n${template}`).digest("hex").slice(0, 16);
}

function buildPrompt({ opening, explanationTemplate, values, historyRequired, rejection }) {
  const meanings = Object.keys(TOKEN_HELP)
    .filter((token) => explanationTemplate.includes(`{${token}}`))
    .map((token) => `{${token}}: ${TOKEN_HELP[token]}`);
  return [
    "Write only the explanation that follows a cricket commentary opening.",
    "This will be read aloud. Use warm, plain, spoken cricket language.",
    "Do not rewrite the opening. Do not swap the batter and the bowler.",
    "You may leave optional tokens out. Do not invent tokens. Keep T20 as T20.",
    historyRequired ? "This ball has a history fact. Keep at least one history token." : "History tokens are optional on this ball.",
    "Do not use corporate phrasing such as securing a victory, requires, or changing the required rate.",
    "Use only the two teams in this match. Do not name any other team.",
    "Do not write digits or spelled-out numbers. Keep every number as a token.",
    "Do not leave braces in the answer. Do not say off the mark unless the batter had no runs before this ball.",
    "Do not say in a row, consecutive, or back-to-back unless the facts show that streak.",
    "History is IPL and men's T20 internationals before today. Do not widen that to T20 cricket.",
    "After a four or a six, do not describe the boundary as slow. If you mention the rate, call it the chase requirement.",
    "Good example: Before today Kohli had {H2H_RUNS} from {H2H_BALLS} balls against Rabada, about {H2H_RATE} a ball.",
    "Good example: RCB need {RUNS_NEEDED} from {BALLS_LEFT} balls, and the rate is still under what they began with.",
    `Opening, already written, outcome for context: ${opening}`,
    "Explanation template:",
    explanationTemplate,
    "Tokens:",
    ...meanings,
    rejection ? `Previous attempt was rejected because: ${rejection}` : "",
  ].filter(Boolean).join("\n");
}

module.exports = {
  TOKEN_HELP,
  splitOpening,
  tokenValues,
  templatizeExplanation,
  validateExplanation,
  fillExplanation,
  roleProblem,
  templateHash,
  buildPrompt,
  historyTokens,
  tokensIn,
};
