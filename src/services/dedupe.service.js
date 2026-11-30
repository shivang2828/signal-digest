const { createHash } = require('node:crypto');

function normalise(text) {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

// Two signals with the same fingerprint are the same event.
// - With an externalId (the sender's own ID), the same source, type and ID
//   are the same event, whenever they arrive.
// - Without one, the same source, type, title and link on the same UTC day
//   count as the same event. The day stops a daily "Standup" from being
//   treated as a copy of yesterday's.
function fingerprintOf({ source, type, externalId, title, url, occurredAt }) {
  const identity = externalId
    ? ['id', source, type, externalId]
    : ['content', source, type, normalise(title), url || '', occurredAt.toISOString().slice(0, 10)];
  return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

module.exports = { fingerprintOf };
