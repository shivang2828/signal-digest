const { Router } = require('express');
const { connection } = require('mongoose');
const { cacheRedis } = require('../config/redis');
const { countWorkers } = require('../queue/signalQueue');

const router = Router();

// ok: everything works. degraded: signals are accepted and stored, but Redis
// or the worker is down, so processing or caching waits. down: MongoDB is down,
// so nothing can be stored (503).
router.get('/', async (_req, res) => {
  let mongo = 'down';
  if (connection.readyState === 1) {
    try {
      await connection.db.command({ ping: 1 }, { timeoutMS: 1000 });
      mongo = 'up';
    } catch {
      // Mongoose's state can lag behind a connection that just broke.
    }
  }

  const redis = cacheRedis.status === 'ready' ? 'up' : 'down';
  let worker = 'unknown';
  if (redis === 'up') {
    try {
      worker = (await countWorkers()) > 0 ? 'up' : 'down';
    } catch {
      // Leave it unknown rather than fail the health check.
    }
  }

  const healthy = redis === 'up' && worker === 'up';
  const status = mongo === 'down' ? 'down' : healthy ? 'ok' : 'degraded';
  res.status(mongo === 'up' ? 200 : 503).json({ status, mongo, redis, worker });
});

module.exports = router;
