const IORedis = require('ioredis');
const config = require('./index');

// Creates a Redis connection. Every connection gets an 'error' listener,
// because an ioredis error with no listener would crash the Node process.
function createRedis(name, options) {
  const client = new IORedis(config.redisUrl, { connectTimeout: 1000, ...options });
  client.on('error', () => console.error(`Redis connection error (${name})`));
  return client;
}

// Cache client for the API. Commands fail at once while Redis is down
// (no offline queue, no retries), so requests fall back to MongoDB quickly.
const cacheRedis = createRedis('cache', {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 0,
});

module.exports = { createRedis, cacheRedis };
