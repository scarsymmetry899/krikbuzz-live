const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  validateExplanation,
  roleProblem,
  templatizeExplanation,
  splitOpening,
} = require("../src/wording");

describe("AI wording design", () => {
  const facts = { batter: "V Kohli", bowler: "K Rabada" };
  const players = [{ name: "V Kohli" }, { name: "K Rabada" }, { name: "Arshad Khan" }];

  it("rejects the real swapped lines and their reverse", () => {
    assert.ok(roleProblem("K Rabada hits V Kohli for six", facts, players));
    assert.ok(roleProblem("Arshad Khan hits V Kohli for six", { batter: "V Kohli", bowler: "Arshad Khan" }, players));
    assert.equal(roleProblem("V Kohli bowls to K Rabada", facts, players), "batter used as bowler");
    assert.equal(roleProblem("Kohli takes four off Rabada", facts, players), null);
  });

  it("allows an optional token to be dropped and rejects unknown tokens", () => {
    const allowed = ["BATTER", "BATTER_RUNS", "BATTER_BALLS", "OVER_RUNS"];
    assert.equal(validateExplanation("{BATTER} is on {BATTER_RUNS}.", { allowedTokens: allowed, historyRequired: false }).ok, true);
    assert.equal(validateExplanation("{BATTER} is on {MADE_UP}.", { allowedTokens: allowed, historyRequired: false }).ok, false);
  });

  it("requires a history token when history was chosen", () => {
    const allowed = ["H2H_RUNS", "H2H_BALLS", "BATTER_RUNS"];
    assert.equal(validateExplanation("{BATTER} is on {BATTER_RUNS}.", { allowedTokens: allowed, requiredAny: ["H2H_RUNS"], historyRequired: true }).ok, false);
    assert.equal(validateExplanation("Before today he had {H2H_RUNS} from {H2H_BALLS} balls.", { allowedTokens: allowed, requiredAny: ["H2H_RUNS"], historyRequired: true }).ok, true);
  });

  it("does not split T20 into a token", () => {
    const packed = templatizeExplanation("Before today in T20 cricket.", { BATTER: "Kohli" });
    assert.match(packed.template, /T20/);
    assert.doesNotMatch(packed.template, /T\{/);
  });

  it("keeps the code opening separate from the explanation", () => {
    const parts = splitOpening("Rabada to Kohli, six. The stand reaches 50.");
    assert.equal(parts.opening, "Rabada to Kohli, six.");
    assert.equal(parts.explanation, "The stand reaches 50.");
  });
});
