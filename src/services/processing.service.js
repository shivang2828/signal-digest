const Signal = require('../models/signal.model');
const { fingerprintOf } = require('./dedupe.service');
const { tagSignal } = require('./tagging.service');
const { invalidateDigests } = require('./digestCache.service');

// Runs inside the worker for each job. Safe to run more than once for the same
// signal, because BullMQ retries jobs and may run a stalled job again.
async function processSignal(signalId) {
  const signal = await Signal.findById(signalId);
  // Already handled by an earlier attempt, or deleted: nothing to do.
  if (!signal || signal.status !== 'pending') return 'skipped';

  const fingerprint = fingerprintOf(signal);
  const tags = tagSignal(signal);
  const processedAt = new Date();

  try {
    // The unique index on { userId, fingerprint } for processed signals makes
    // MongoDB pick one winner, even when two workers race on two copies.
    await Signal.updateOne(
      { _id: signal._id, status: 'pending' },
      { $set: { status: 'processed', fingerprint, tags, processedAt } }
    );
  } catch (err) {
    if (err.code !== 11000) throw err; // Anything else: let BullMQ retry with backoff.
    const original = await Signal.findOne(
      { userId: signal.userId, fingerprint, status: 'processed' },
      { _id: 1 }
    );
    // The original vanished between the two queries; retrying sorts it out.
    if (!original) throw new Error('Duplicate detected but original not found');
    await Signal.updateOne(
      { _id: signal._id, status: 'pending' },
      { $set: { status: 'duplicate', fingerprint, tags, duplicateOf: original._id, processedAt } }
    );
    return 'duplicate';
  }

  // Only processed signals appear in the digest, so this is the moment it changes.
  await invalidateDigests(signal.userId);
  return 'processed';
}

module.exports = { processSignal };
