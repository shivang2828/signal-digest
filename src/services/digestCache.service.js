const { cacheRedis } = require('../config/redis');
const config = require('../config');

const WINDOWS = ['24h', '7d'];
const TIMEOUT_MS = 500;

// One key per user and window, so users never share a cached digest.
function digestKey(userId, window) {
  return `digest:${userId}:${window}`;
}

// Redis is only a cache: if it is down, slow or failing, return null and let
// the caller build the digest from MongoDB.
async function tryRedis(operation) {
  if (cacheRedis.status !== 'ready') return null;
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), TIMEOUT_MS);
  });
  try {
    return await Promise.race([operation(cacheRedis), timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readDigest(userId, window) {
  const json = await tryRedis((client) => client.get(digestKey(userId, window)));
  return json ? JSON.parse(json) : null;
}

// The expiry caps how stale a digest can be if an invalidation is missed,
// for example when a digest built just before a new signal is stored just after it.
function storeDigest(userId, window, digest) {
  return tryRedis((client) =>
    client.set(digestKey(userId, window), JSON.stringify(digest), 'EX', config.digestCacheSeconds)
  );
}

// Called by the worker after a signal is processed, because only then does the
// digest change. Deleting is simpler than updating the cached copy in place.
function invalidateDigests(userId) {
  return tryRedis((client) => client.del(...WINDOWS.map((window) => digestKey(userId, window))));
}

module.exports = { WINDOWS, readDigest, storeDigest, invalidateDigests };
