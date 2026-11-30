const { getDigest } = require('../services/digest.service');

async function show(req, res) {
  const { digest, cacheHit } = await getDigest(req.userId, req.validated.window);
  // Lets clients and tests see whether Redis answered.
  res.set('X-Cache', cacheHit ? 'HIT' : 'MISS');
  res.json({ digest });
}

module.exports = { show };
