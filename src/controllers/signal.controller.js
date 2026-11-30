const signals = require('../services/signal.service');

async function create(req, res) {
  const { signal, queued } = await signals.createSignal(req.userId, req.validated);
  // 202: the signal is stored, but tagging and dedupe happen later in the worker.
  res.status(202).json({ signal, queued });
}

async function list(req, res) {
  const records = await signals.listSignals(req.userId, req.validated);
  res.json({ count: records.length, signals: records });
}

async function get(req, res) {
  res.json({ signal: await signals.getSignal(req.userId, req.params.id) });
}

module.exports = { create, list, get };
