const config = require('./config');
const { connectMongo, disconnectMongo } = require('./config/db');
const { cacheRedis } = require('./config/redis');
const { getQueue, closeQueue } = require('./queue/signalQueue');
const Signal = require('./models/signal.model');
const createApp = require('./app');

async function start() {
  await connectMongo();
  console.log('Connected to MongoDB');
  // Build indexes before the first request, including the unique index the
  // worker's dedupe depends on.
  await Signal.syncIndexes();

  // Not awaited: Redis is optional for the API. Without it, signals are stored
  // as pending and digests come from MongoDB.
  cacheRedis.connect()
    .then(() => console.log('Connected to Redis'))
    .catch(() => console.error('Could not connect to Redis'));
  // Open the queue connection now, so the first POST /signals does not wait for it.
  getQueue();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`API listening on port ${config.port}`);
  });

  async function shutdown(signal) {
    console.log(`${signal} received, shutting down`);
    // Stop taking new requests and let the ones in progress finish.
    server.close(async () => {
      await closeQueue();
      cacheRedis.disconnect();
      await disconnectMongo();
      process.exit(0);
    });
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch(() => {
  console.error('Failed to start API');
  process.exit(1);
});
