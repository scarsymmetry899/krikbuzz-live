export const LENGTH_ZONES = ["yorker", "full", "good", "short"];
export const LINE_ZONES = ["wide_off", "outside_off", "off", "middle", "leg", "down_leg"];

export const LENGTH_LABEL = {
  yorker: "yorker",
  full: "full length",
  good: "good length",
  short: "short",
};

export const LINE_LABEL = {
  wide_off: "wide off",
  outside_off: "outside off",
  off: "off stump",
  middle: "middle stump",
  leg: "leg stump",
  down_leg: "down the leg",
};

export function lengthFromY(y) {
  if (y < 0.18) return "yorker";
  if (y < 0.38) return "full";
  if (y < 0.68) return "good";
  return "short";
}

export function lineFromX(x) {
  const index = Math.min(LINE_ZONES.length - 1, Math.floor(x * LINE_ZONES.length));
  return LINE_ZONES[index];
}

export function pitchNote(tag) {
  if (!tag) return "pitching not recorded";
  const length = LENGTH_LABEL[tag.lengthZone] || tag.lengthZone;
  const line = LINE_LABEL[tag.lineZone] || tag.lineZone;
  return `Pitched: ${length}, ${line}`;
}

export function tagsByIndex(tags) {
  const map = {};
  for (const tag of tags || []) map[tag.deliveryIndex] = tag;
  return map;
}
