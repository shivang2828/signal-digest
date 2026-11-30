const { Worker } = require('bullmq');
const { connectMongo, disconnectMongo } = require('./config/db');
const { createRedis, cacheRedis } = require('./config/redis');
const Signal = require('./models/signal.model');
const { QUEUE_NAME, enqueueSignal, closeQueue } = require('./queue/signalQueue');
const { processSignal } = require('./services/processing.service');

const SWEEP_EVERY_MS = 60 * 1000;
const STUCK_AFTER_MS = 60 * 1000;

// Signals stay pending if the API could not queue them (Redis was down) or a
// job was lost. Queueing them again is safe: the jobId stops duplicate jobs,
// and processSignal skips signals that are no longer pending.
async function requeueStuckSignals() {
  const stuck = await Signal.find(
    { status: 'pending', createdAt: { $lt: new Date(Date.now() - STUCK_AFTER_MS) } },
    { _id: 1 }
  ).sort({ createdAt: 1 }).limit(500).lean();

  let queued = 0;
  for (const { _id } of stuck) {
    if (await enqueueSignal(String(_id))) queued += 1;
  }
  if (stuck.length) console.log(`Re-queued ${queued} of ${stuck.length} pending signals`);
}

function createWorker() {
  // BullMQ needs maxRetriesPerRequest: null here: the worker waits for Redis
  // to come back instead of failing, which is what a background process should do.
  const connection = createRedis('worker', { maxRetriesPerRequest: null });
  const worker = new Worker(QUEUE_NAME, (job) => processSignal(job.data.signalId), {
    connection,
    concurrency: 5,
  });
  // BullMQ does not close a connection it was given, so close it with the worker.
  worker.on('closed', () => connection.disconnect());

  worker.on('failed', async (job, err) => {
    if (!job) return;
    // Log ids and the error type only: error messages can contain signal content.
    console.error(`Job ${job.id} failed on attempt ${job.attemptsMade}: ${err.name}`);
    // After the last retry, record the failure so the signal does not look
    // pending forever and the sweep stops picking it up.
    if (job.attemptsMade >= (job.opts.attempts || 1)) {
      await Signal.updateOne({ _id: job.data.signalId, status: 'pending' }, { $set: { status: 'failed' } })
        .catch(() => console.error(`Could not mark signal ${job.data.signalId} as failed`));
    }
  });
  worker.on('error', () => console.error('Worker connection error'));
  return worker;
}

async function start() {
  await connectMongo();
  // The dedupe relies on the unique index, so make sure it exists first.
  await Signal.init();
  cacheRedis.connect().catch(() => console.error('Could not connect to Redis cache'));

  const worker = createWorker();
  console.log('Worker started');

  const sweep = () => requeueStuckSignals().catch(() => console.error('Pending-signal sweep failed'));
  sweep();
  const timer = setInterval(sweep, SWEEP_EVERY_MS);

  async function shutdown(signal) {
    console.log(`${signal} received, shutting down`);
    clearInterval(timer);
    // close() waits for jobs in progress to finish, so a deploy does not
    // leave half-processed signals behind.
    await worker.close();
    await closeQueue();
    cacheRedis.disconnect();
    await disconnectMongo();
    process.exit(0);
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) {
  start().catch(() => {
    console.error('Failed to start worker');
    process.exit(1);
  });
}

module.exports = { createWorker, requeueStuckSignals };
