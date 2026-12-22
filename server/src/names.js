function surname(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/);
  return parts[parts.length - 1] || fullName;
}

function displayName(fullName, players) {
  if (!fullName) return "";
  const last = surname(fullName);
  const shared = (players || []).filter((player) => surname(player.name || player) === last);
  if (shared.length > 1) return fullName;
  if (fullName === "B Sai Sudharsan") return "Sudharsan";
  if (fullName === "M Prasidh Krishna") return "Prasidh Krishna";
  if (fullName === "Washington Sundar") return "Sundar";
  return last;
}

function shortTeam(team) {
  if (team === "Gujarat Titans") return "Gujarat";
  if (team === "Royal Challengers Bengaluru") return "RCB";
  return team;
}

module.exports = { surname, displayName, shortTeam };
