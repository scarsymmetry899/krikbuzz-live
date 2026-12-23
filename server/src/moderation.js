const BLOCKED = [
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "bastard",
  "dick",
  "slut",
  "whore",
  "retard",
  "nigger",
  "faggot",
  "rape",
  "kill yourself",
  "kys",
];

function localModerate(text) {
  const value = String(text || "").trim();
  if (!value) return { ok: false, reason: "Write a message before sending." };
  if (value.length > 280) return { ok: false, reason: "Keep chat messages to 280 characters." };
  if (/https?:\/\/|www\./i.test(value)) return { ok: false, reason: "Links are not allowed in the stands." };
  if (/(.)\1{9,}/.test(value)) return { ok: false, reason: "That message looks like spam." };
  const lower = value.toLowerCase();
  for (const word of BLOCKED) {
    const pattern = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (pattern.test(lower)) {
      return { ok: false, reason: "That message was blocked by the stands filter." };
    }
  }
  return { ok: true };
}

async function moderateMessage(text, provider) {
  const local = localModerate(text);
  if (!local.ok) return local;
  if (!provider || provider.name === "none") return local;
  try {
    const reply = await provider.complete(
      `You moderate cricket fan chat. Reply with ALLOW or REJECT only. Reject insults, slurs, harassment, hate, sexual content, threats, spam, or links.\nMessage: ${text}`
    );
    if (/^\s*REJECT\b/i.test(String(reply || ""))) {
      return { ok: false, reason: "That message was blocked by the stands filter." };
    }
  } catch {
    return local;
  }
  return local;
}

module.exports = { localModerate, moderateMessage };
