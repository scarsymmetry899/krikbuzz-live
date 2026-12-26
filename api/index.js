const { createRuntime } = require("../server/src/runtime");

let runtimePromise;

function getRuntime() {
  if (!runtimePromise) runtimePromise = createRuntime();
  return runtimePromise;
}

function restoreRequestUrl(req) {
  const original =
    req.headers["x-forwarded-uri"] ||
    req.headers["x-vercel-original-url"] ||
    req.headers["x-invoke-path"];
  if (typeof original === "string" && original.startsWith("/")) {
    req.url = original;
  }
}

module.exports = async function handler(req, res) {
  restoreRequestUrl(req);
  const runtime = await getRuntime();
  runtime.app(req, res);
};

module.exports.getRuntime = getRuntime;
