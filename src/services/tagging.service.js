// Keyword rules, checked against the title and body. Plain rules instead of a
// model, so every tag can be explained and tested.
const RULES = [
  ['urgent', /\b(urgent|asap|critical|outage|p0|sev ?1)\b/i],
  ['bug', /\b(bugs?|errors?|crash(es|ed)?|fail(s|ed|ing|ure)?|exceptions?|broken)\b/i],
  ['deploy', /\b(deploy(s|ed|ment)?|release[sd]?|rollbacks?|shipped)\b/i],
  ['review', /\b(review(s|ed)?|pull requests?|approve[sd]?|merged?)\b/i],
  ['meeting', /\b(meetings?|calls?|standups?|invites?|calendar)\b/i],
  ['mention', /(^|\s)@[a-z0-9_-]+/i],
];

function tagSignal({ title, body = '' }) {
  const text = `${title}\n${body}`;
  return RULES.filter(([, pattern]) => pattern.test(text)).map(([tag]) => tag);
}

module.exports = { tagSignal, TAGS: RULES.map(([tag]) => tag) };
