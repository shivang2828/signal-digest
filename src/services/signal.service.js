const Signal = require('../models/signal.model');
const { enqueueSignal } = require('../queue/signalQueue');
const { AppError } = require('../middleware/errorHandler');

// Save first, then queue. MongoDB is the source of truth: if Redis is down the
// signal is still stored as pending, and the worker's sweep queues it later.
async function createSignal(userId, fields) {
  const signal = await Signal.create({ ...fields, userId });
  const queued = await enqueueSignal(signal.id);
  return { signal, queued };
}

function listSignals(userId, { status, limit }) {
  const filter = status ? { userId, status } : { userId };
  return Signal.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit);
}

// Filtering by userId as well as _id means another user's signal looks exactly
// like a missing one, so the API never confirms that someone else's ID exists.
async function getSignal(userId, id) {
  const signal = await Signal.findOne({ _id: id, userId });
  if (!signal) throw new AppError(404, 'Signal not found');
  return signal;
}

module.exports = { createSignal, listSignals, getSignal };
