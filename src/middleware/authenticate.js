const { createHash } = require('node:crypto');
const { apiKeys } = require('../config');
const { AppError } = require('./errorHandler');

// Maps the X-API-Key header to a user. Every query after this point filters by
// req.userId, which is how one key is kept from seeing another user's signals.
function authenticate(req, _res, next) {
  const key = req.get('X-API-Key');
  // Compare digests, so the configuration never needs to hold the raw keys.
  const userId = key && apiKeys.get(createHash('sha256').update(key).digest('hex'));
  if (!userId) throw new AppError(401, 'A valid API key is required');
  req.userId = userId;
  next();
}

module.exports = authenticate;
