const Signal = require('../models/signal.model');
const cache = require('./digestCache.service');

const WINDOW_MS = { '24h': 24 * 60 * 60 * 1000, '7d': 7 * 24 * 60 * 60 * 1000 };
const WINDOW_TEXT = { '24h': 'the last 24 hours', '7d': 'the last 7 days' };
const ITEMS_PER_GROUP = 3;

// One line a person can read at a glance, for example
// "5 signals in the last 24 hours: 3 github pull_request, 2 slack message."
function summarise(total, groups, window) {
  if (!total) return `No new signals in ${WINDOW_TEXT[window]}.`;
  const top = groups.slice(0, 3).map((g) => `${g.count} ${g.source} ${g.type}`);
  const more = groups.length > 3 ? ` and ${groups.length - 3} more groups` : '';
  return `${total} signal${total === 1 ? '' : 's'} in ${WINDOW_TEXT[window]}: ${top.join(', ')}${more}.`;
}

async function buildDigest(userId, window) {
  const since = new Date(Date.now() - WINDOW_MS[window]);
  // Duplicates and failed signals are left out: the digest shows each event once.
  const match = { userId, status: 'processed', occurredAt: { $gte: since } };

  const groups = await Signal.aggregate([
    { $match: match },
    { $sort: { occurredAt: -1 } },
    {
      $group: {
        _id: { source: '$source', type: '$type' },
        count: { $sum: 1 },
        latestAt: { $first: '$occurredAt' },
        items: { $push: { id: '$_id', title: '$title', url: '$url', tags: '$tags', occurredAt: '$occurredAt' } },
      },
    },
    {
      $project: {
        _id: 0, source: '$_id.source', type: '$_id.type', count: 1, latestAt: 1,
        // Newest few per group keep the digest short.
        items: { $slice: ['$items', ITEMS_PER_GROUP] },
      },
    },
    { $sort: { count: -1, source: 1, type: 1 } },
  ]);

  const tagCounts = await Signal.aggregate([
    { $match: match },
    { $unwind: '$tags' },
    { $group: { _id: '$tags', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);

  const total = groups.reduce((sum, group) => sum + group.count, 0);
  return {
    window,
    since,
    generatedAt: new Date(),
    total,
    summary: summarise(total, groups, window),
    groups,
    tags: Object.fromEntries(tagCounts.map((t) => [t._id, t.count])),
  };
}

// Cache-aside: try Redis, otherwise build from MongoDB and store the result.
async function getDigest(userId, window) {
  const cached = await cache.readDigest(userId, window);
  if (cached) return { digest: cached, cacheHit: true };

  const digest = await buildDigest(userId, window);
  await cache.storeDigest(userId, window, digest);
  return { digest, cacheHit: false };
}

module.exports = { getDigest, buildDigest, summarise };
