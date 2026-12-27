const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();
process.env.GEMINI_API_KEY = "  test-gemini-key  ";
process.env.GEMINI_MODEL = "  gemini-3.5-flash-lite  ";

const config = require("../src/config");
const { createGeminiProvider } = require("../src/provider");

describe("gemini provider", () => {
  it("trims the API key and model from the environment", () => {
    assert.equal(config.geminiApiKey, "test-gemini-key");
    assert.equal(config.geminiModel, "gemini-3.5-flash-lite");
  });

  it("sends maxOutputTokens, temperature, and optional JSON mime type", async () => {
    const originalFetch = global.fetch;
    const calls = [];
    const warnings = [];
    const originalWarn = console.warn;
    console.warn = (...args) => warnings.push(args.join(" "));
    global.fetch = async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: "  grounded reply  " }] } }] }),
      };
    };
    try {
      const provider = createGeminiProvider();
      const text = await provider.complete("hello", {
        maxOutputTokens: 320,
        temperature: 0.45,
        responseMimeType: "application/json",
      });
      assert.equal(text, "grounded reply");
      assert.equal(calls.length, 1);
      assert.match(calls[0].url, /gemini-3.5-flash-lite/);
      assert.equal(calls[0].init.headers["x-goog-api-key"], "test-gemini-key");
      assert.equal(calls[0].body.generationConfig.maxOutputTokens, 320);
      assert.equal(calls[0].body.generationConfig.temperature, 0.45);
      assert.equal(calls[0].body.generationConfig.responseMimeType, "application/json");
      const defaults = [];
      global.fetch = async (_url, init) => {
        defaults.push(JSON.parse(init.body));
        return {
          ok: true,
          status: 200,
          json: async () => ({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }),
        };
      };
      await provider.complete("defaults");
      assert.equal(defaults[0].generationConfig.maxOutputTokens, 450);
      assert.equal(defaults[0].generationConfig.temperature, 0.4);
    } finally {
      global.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });

  it("logs a non-secret gemini status when the request fails", async () => {
    const originalFetch = global.fetch;
    const warnings = [];
    const originalWarn = console.warn;
    console.warn = (...args) => warnings.push(args.map(String).join(" "));
    global.fetch = async () => ({ ok: false, status: 429, json: async () => ({}) });
    try {
      const provider = createGeminiProvider();
      await assert.rejects(() => provider.complete("fail"), /gemini 429/);
      assert.ok(warnings.some((line) => line.includes("gemini 429")));
      assert.ok(warnings.every((line) => !line.includes("test-gemini-key")));
    } finally {
      global.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });
});
