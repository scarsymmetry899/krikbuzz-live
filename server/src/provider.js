const config = require("./config");

function createProvider(options = {}) {
  if (options.provider) return options.provider;
  if (process.env.COMMENTARY_PROVIDER === "fake") {
    return createFakeProvider(options.fake);
  }
  if (!config.geminiApiKey) {
    return {
      name: "none",
      calls: 0,
      async complete() {
        const error = new Error("no AI key");
        error.code = "NO_KEY";
        throw error;
      },
    };
  }
  return createGeminiProvider();
}

function createFakeProvider(fake = {}) {
  const state = { calls: 0 };
  return {
    name: "fake",
    get calls() {
      return state.calls;
    },
    async complete(prompt) {
      state.calls += 1;
      if (fake.delayMs) await new Promise((resolve) => setTimeout(resolve, fake.delayMs));
      if (fake.fail) {
        const error = new Error("fake failure");
        error.status = fake.status || 500;
        throw error;
      }
      if (typeof fake.reply === "function") return fake.reply(prompt);
      return fake.reply || "A plain line with no extra claim.";
    },
  };
}

function createGeminiProvider() {
  const state = { calls: 0 };
  return {
    name: "gemini",
    get calls() {
      return state.calls;
    },
    async complete(prompt) {
      state.calls += 1;
      const model = config.geminiModel;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": config.geminiApiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 120, temperature: 0.4 },
        }),
      });
      if (!response.ok) {
        const error = new Error(`gemini ${response.status}`);
        error.status = response.status;
        throw error;
      }
      const body = await response.json();
      const text = body?.candidates?.[0]?.content?.parts?.map((part) => part.text).join(" ") || "";
      return text.trim();
    },
  };
}

module.exports = { createProvider, createFakeProvider };
