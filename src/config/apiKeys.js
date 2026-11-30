// SHA-256 of the public demo key `signal-digest-demo-key`.
const demoKeyDigest = 'f29729794ae36f44ac776162702bd1451b3b7b16fa2e286fd6af705b6c121dc3';
const demoUserId = 'demo-user';

// Reads "userId:sha256,userId:sha256" into a Map of digest -> userId.
// Only digests are configured, so a leaked .env does not leak usable keys.
function readApiKeys(setting) {
  const users = new Map();
  for (const entry of setting.split(',')) {
    const match = /^([A-Za-z0-9_-]{1,64}):([a-f0-9]{64})$/i.exec(entry.trim());
    if (!match) throw new Error('USER_API_KEYS must contain user IDs paired with SHA-256 digests');
    const [, userId, hash] = match;
    const digest = hash.toLowerCase();
    if (users.has(digest)) throw new Error('USER_API_KEYS contains a duplicate digest');
    users.set(digest, userId);
  }
  return users;
}

module.exports = { demoKeyDigest, demoUserId, readApiKeys };
