require('dotenv').config({ quiet: true });

const { demoKeyDigest, demoUserId, readApiKeys } = require('./apiKeys');

function required(name) {
  const value = process.env[name];
  if (!value) {
    // Fail at startup, not on the first request that needs the value.
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

// In production the public demo key must be switched on explicitly, so a
// deployment that forgets USER_API_KEYS fails at startup instead of
// accepting a key that is printed in the README.
const demoAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEMO_KEY === 'true';
if (!process.env.USER_API_KEYS && !demoAllowed) {
  throw new Error('USER_API_KEYS is required in production (or set ALLOW_DEMO_KEY=true for the demo)');
}
const apiKeys = readApiKeys(process.env.USER_API_KEYS || `${demoUserId}:${demoKeyDigest}`);
if (apiKeys.has(demoKeyDigest)) {
  console.warn('Public demo API key is enabled. Use demo data only.');
}

const config = {
  apiKeys,
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 3000,
  mongoUri: required('MONGO_URI'),
  redisUrl: required('REDIS_URL'),
  digestCacheSeconds: Number(process.env.DIGEST_CACHE_SECONDS) || 60,
};

module.exports = config;
