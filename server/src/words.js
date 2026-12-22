function plural(count, one, many) {
  return `${count} ${Number(count) === 1 ? one : many}`;
}

function runsWord(count) {
  return plural(count, "run", "runs");
}

function ballsWord(count) {
  return plural(count, "ball", "balls");
}

function wicketsWord(count) {
  return plural(count, "wicket", "wickets");
}

function sixesWord(count) {
  return plural(count, "six", "sixes");
}

function foursWord(count) {
  return plural(count, "four", "fours");
}

function oversWord(count) {
  return plural(count, "over", "overs");
}

function timesWord(count) {
  if (Number(count) === 0) return "not once";
  if (Number(count) === 1) return "once";
  return `${count} times`;
}

function sentenceCase(text) {
  const value = String(text || "").trim();
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

module.exports = { plural, runsWord, ballsWord, wicketsWord, sixesWord, foursWord, oversWord, timesWord, sentenceCase };
