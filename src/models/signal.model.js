const mongoose = require('mongoose');

const signalSchema = new mongoose.Schema(
  {
    // Set from the API key, never from the request body.
    userId: { type: String, required: true },
    source: { type: String, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    url: { type: String },
    // The sender's own ID for the event, when it has one. Best dedupe key.
    externalId: { type: String },
    occurredAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['pending', 'processed', 'duplicate', 'failed'],
      default: 'pending',
      required: true,
    },
    // Filled in by the worker.
    tags: { type: [String], default: [] },
    fingerprint: { type: String },
    duplicateOf: { type: mongoose.Schema.Types.ObjectId },
    processedAt: { type: Date },
  },
  { timestamps: true, versionKey: false }
);

// Dedupe: at most one processed signal per user and fingerprint. MongoDB
// enforces it, so two workers processing copies at the same time cannot both win.
signalSchema.index(
  { userId: 1, fingerprint: 1 },
  { unique: true, partialFilterExpression: { status: 'processed' } }
);
// GET /signals, newest first, optionally by status.
signalSchema.index({ userId: 1, status: 1, createdAt: -1 });
signalSchema.index({ userId: 1, createdAt: -1 });
// GET /digest: one user's processed signals in a time window.
signalSchema.index({ userId: 1, status: 1, occurredAt: -1 });
// The worker's sweep for signals stuck in pending.
signalSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model('Signal', signalSchema);
