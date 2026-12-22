function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function templatize(line, names) {
  const ordered = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  let text = String(line);
  const nameMap = [];
  ordered.forEach((name, index) => {
    const token = `{P${index}}`;
    if (text.includes(name)) {
      text = text.split(name).join(token);
      nameMap.push({ token, value: name });
    }
  });
  const numberMap = [];
  text = text.replace(/\{P\d+\}|\d+(?:\.\d+)?/g, (number) => {
    if (number.startsWith("{P")) return number;
    const existing = numberMap.find((item) => item.value === number);
    if (existing) return existing.token;
    const token = `{N${numberMap.length}}`;
    numberMap.push({ token, value: number });
    return token;
  });
  return { template: text, nameMap, numberMap };
}

function fillTemplate(template, nameMap, numberMap) {
  let text = String(template);
  for (const item of nameMap) text = text.split(item.token).join(item.value);
  for (const item of numberMap) text = text.split(item.token).join(item.value);
  return text;
}

function samePlaceholders(template, candidate) {
  const expected = [...String(template).matchAll(/\{[PN]\d+\}/g)].map((match) => match[0]).sort();
  const actual = [...String(candidate).matchAll(/\{[PN]\d+\}/g)].map((match) => match[0]).sort();
  if (expected.length !== actual.length) return false;
  return expected.every((token, index) => token === actual[index]);
}

function hasBareNumberOrName(candidate, names) {
  const withoutTokens = String(candidate).replace(/\{[PN]\d+\}/g, "");
  if (/\d/.test(withoutTokens)) return true;
  for (const name of names) {
    if (name && candidate.includes(name)) return true;
  }
  return false;
}

module.exports = { templatize, fillTemplate, samePlaceholders, hasBareNumberOrName, escapeRegExp };
