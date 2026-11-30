const { Queue } = require('bullmq');
const { createRedis } = require('../config/redis');

const QUEUE_NAME = 'signals';

const JOB_OPTIONS = {
  // Most failures are temporary (MongoDB restarting, a network blip), so try
  // 5 times. Exponential backoff (1s, 2s, 4s, 8s) gives the outage time to end
  // instead of hammering a struggling database.
  attempts: 5,
  backoff: { type: 'exponential', delay: 1000 },
  // Keep a bounded history so Redis memory does not grow forever.
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 1000 },
};

let queue;
let connection;

// Created on first use, so code that never queues anything (for example a
// config test) does not open a Redis connection. server.js calls it at startup.
function getQueue() {
  if (!queue) {
    // One retry, then fail: an HTTP request should not hang while Redis is down.
    connection = createRedis('queue', { maxRetriesPerRequest: 1 });
    queue = new Queue(QUEUE_NAME, {
      connection,
      skipWaitingForReady: true,
      defaultJobOptions: JOB_OPTIONS,
    });
    queue.on('error', () => console.error('Queue error'));
  }
  return queue;
}

// If Redis is down when a Queue is created, BullMQ remembers that failure and
// the Queue never recovers. So after any failure we drop it, and the next call
// builds a fresh one, which works as soon as Redis is back.
function resetQueue() {
  const [oldQueue, oldConnection] = [queue, connection];
  queue = undefined;
  if (!oldQueue) return;
  // BullMQ does not close a connection it was given, so close it here too.
  oldQueue.close().catch(() => {}).finally(() => oldConnection.disconnect());
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Redis timed out')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Returns true if the job was queued, false if Redis was unavailable.
// jobId = the signal's id, so queueing the same signal twice (for example from
// the API and from the worker's sweep) creates only one job.
async function enqueueSignal(signalId) {
  try {
    await withTimeout(getQueue().add('process', { signalId }, { jobId: `signal-${signalId}` }), 1000);
    return true;
  } catch {
    resetQueue();
    return false;
  }
}

async function countWorkers() {
  try {
    return await withTimeout(getQueue().getWorkersCount(), 1000);
  } catch (err) {
    resetQueue();
    throw err;
  }
}

async function closeQueue() {
  if (!queue) return;
  const [oldQueue, oldConnection] = [queue, connection];
  queue = undefined;
  // Bounded, so shutdown never hangs on a Redis that is gone.
  await withTimeout(oldQueue.close(), 2000).catch(() => {});
  oldConnection.disconnect();
}

module.exports = { QUEUE_NAME, JOB_OPTIONS, getQueue, enqueueSignal, countWorkers, closeQueue };
