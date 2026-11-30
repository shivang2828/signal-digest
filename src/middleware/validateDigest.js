const { AppError } = require('./errorHandler');
const { WINDOWS } = require('../services/digestCache.service');

// Only fixed windows are allowed, so each user has a small, known set of cache keys.
function validateDigestQuery(req, _res, next) {
  const unknown = Object.keys(req.query).filter((key) => key !== 'window');
  if (unknown.length) throw new AppError(400, `Unknown fields: ${unknown.join(', ')}`);
  const window = req.query.window ?? '24h';
  if (!WINDOWS.includes(window)) throw new AppError(400, `window must be one of: ${WINDOWS.join(', ')}`);
  req.validated = { window };
  next();
}

module.exports = validateDigestQuery;
