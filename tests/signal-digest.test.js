const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const mongoose = require('mongoose');
const request = require('supertest');
const { startRedisProxy } = require('./redis-proxy');

const users = ['sample-alice', 'sample-bob'].map(name => ({
  id: name + '-' + randomUUID(),
  key: randomBytes(32).toString('hex'),
}));

let http;
let proxy;
let worker;
let Signal;
let cacheRedis;
let getQueue;
let closeQueue;
let requeueStuckSignals;

before(async () => {
  const mongoUrl = new URL(process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017');
  mongoUrl.pathname = '/signal_digest_test_' + randomUUID().replaceAll('-', '');
  proxy = await startRedisProxy(process.env.TEST_REDIS_URL || 'redis://127.0.0.1:6379/14');

  process.env.NODE_ENV = 'test';
  process.env.MONGO_URI = mongoUrl.toString();
  process.env.REDIS_URL = proxy.url;
  process.env.DIGEST_CACHE_SECONDS = '60';
  process.env.USER_API_KEYS = users.map(({ id, key }) =>
    id + ':' + createHash('sha256').update(key).digest('hex')
  ).join(',');

  const createApp = require('../src/app');
  ({ cacheRedis } = require('../src/config/redis'));
  ({ getQueue, closeQueue } = require('../src/queue/signalQueue'));
  const workerModule = require('../src/worker');
  ({ requeueStuckSignals } = workerModule);
  Signal = require('../src/models/signal.model');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await Signal.init();
  await cacheRedis.connect();
  worker = workerModule.createWorker();
  await worker.waitUntilReady();
  http = request(createApp());
}, { timeout: 15000 });

after(async () => {
  proxy?.reconnect();
  try {
    await worker?.close();
    await closeQueue?.();
    cacheRedis?.disconnect();
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  } finally {
    await proxy?.close();
  }
}, { timeout: 15000 });

function api(method, path, user = users[0]) {
  return http[method](path).set('X-API-Key', user.key);
}

function sample(overrides = {}) {
  return {
    source: 'github',
    type: 'pull_request',
    title: 'Sample deploy finished',
    url: 'https://example.com/sample-release',
    externalId: 'sample-' + randomUUID(),
    ...overrides,
  };
}

async function postSignal(overrides, user = users[0]) {
  const res = await api('post', '/signals', user).send(sample(overrides)).expect(202);
  assert.equal(res.body.signal.status, 'pending');
  assert.equal(res.body.queued, true);
  return res.body.signal;
}

async function eventually(check, timeout = 7000) {
  const end = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(25);
  } while (Date.now() < end);
  assert.fail('Timed out waiting for the worker or Redis');
}

function waitForSignal(id, statuses = ['processed']) {
  return eventually(async () => {
    const signal = await Signal.findOne({ _id: id });
    if (signal && statuses.includes(signal.status)) {
      // Completion also guarantees the worker has finished cache invalidation.
      const job = await getQueue().getJob('signal-' + id);
      if (job && ['completed', 'failed'].includes(await job.getState())) return signal;
    }
    return null;
  });
}

test('stores a pending signal, queues it, and reads the worker result and tags', async () => {
  const pending = await postSignal({ title: 'Urgent sample deploy for review', body: '@sample' });
  await waitForSignal(pending._id);
  const response = await api('get', '/signals/' + pending._id).expect(200);
  assert.equal(response.body.signal.status, 'processed');
  assert.equal(response.body.signal.userId, users[0].id);
  assert.deepEqual(response.body.signal.tags, ['urgent', 'deploy', 'review', 'mention']);
});

test('concurrent copies with an external ID become one winner and one duplicate', async (t) => {
  const externalId = 'sample-concurrent';
  let arrivals = 0;
  let release;
  const bothRead = new Promise(resolve => { release = resolve; });
  const original = Signal.findById.bind(Signal);
  t.mock.method(Signal, 'findById', async (...args) => {
    const signal = await original(...args);
    if (signal?.externalId === externalId && signal.status === 'pending') {
      arrivals += 1;
      if (arrivals === 2) release();
      // The barrier makes both workers read pending before either updates Mongo.
      await Promise.race([bothRead, delay(5000, null, { ref: false })]);
    }
    return signal;
  });

  const copies = await Promise.all([
    postSignal({ externalId }),
    postSignal({ externalId, title: 'Sample duplicate with revised title' }),
  ]);
  const handled = await Promise.all(copies.map(({ _id }) => waitForSignal(_id, ['processed', 'duplicate'])));
  assert.equal(arrivals, 2);
  assert.deepEqual(handled.map(signal => signal.status).sort(), ['duplicate', 'processed']);
  assert.equal(String(handled.find(signal => signal.status === 'duplicate').duplicateOf),
    handled.find(signal => signal.status === 'processed').id);
});

test('without an external ID, dedupes normalized title and URL within the same UTC day', async () => {
  const first = await postSignal({ externalId: undefined, title: 'Sample daily standup', occurredAt: '2030-05-20T10:00:00Z' });
  await waitForSignal(first._id);
  const sameDay = await postSignal({ externalId: undefined, title: ' sample   daily STANDUP ', occurredAt: '2030-05-21T01:00:00+05:30' });
  const otherDay = await postSignal({ externalId: undefined, title: 'Sample daily standup', occurredAt: '2030-05-21T10:00:00Z' });
  assert.equal(String((await waitForSignal(sameDay._id, ['duplicate'])).duplicateOf), first._id);
  await waitForSignal(otherDay._id);
});

test('filters and limits lists, scopes access to the key, and validates inputs', async () => {
  await http.get('/signals').expect(401);
  await http.get('/digest').set('X-API-Key', 'invalid').expect(401);
  const owned = await postSignal({ title: 'Sample private signal' });
  await waitForSignal(owned._id);

  const response = await api('get', '/signals?status=processed&limit=1').expect(200);
  assert.equal(response.body.count, 1);
  assert.equal(response.body.signals[0].status, 'processed');
  await api('get', '/signals/' + owned._id, users[1]).expect(404, { error: { message: 'Signal not found' } });
  const foreignList = await api('get', '/signals', users[1]).expect(200);
  assert.equal(foreignList.body.count, 0);
  await api('post', '/signals').send(sample({ userId: users[1].id })).expect(400);
  await api('post', '/signals').send(sample({ title: '', url: 'file:///sample' })).expect(400);
  await api('get', '/signals?status=unknown').expect(400);
  await api('get', '/signals?limit=101').expect(400);
  await api('get', '/signals/invalid').expect(400);
  await http.get('/unknown?title=Sample').expect(404, { error: { message: 'Route not found: GET /unknown' } });
});

test('validates occurredAt time zones and calendar dates', async () => {
  const invalidFormats = [
    'May 20, 2030',
    '2030-05-20',
    '2030-05-20T10:00:00',
    '2030-02-28T24:00:00Z',
    1905501600000,
  ];
  const invalidDates = [
    '2030-02-31T10:00:00Z',
    '2031-02-29T10:00:00Z',
    '2030-13-01T00:00:00Z',
  ];

  for (const [values, message] of [
    [invalidFormats, 'occurredAt must be an ISO timestamp with a time zone'],
    [invalidDates, 'occurredAt is not a real date'],
  ]) {
    for (const occurredAt of values) {
      const response = await api('post', '/signals').send(sample({ occurredAt }));
      assert.equal(response.status, 400, JSON.stringify(occurredAt));
      assert.equal(response.body.error.message, message, JSON.stringify(occurredAt));
    }
  }

  const validDates = [
    ['2030-05-20T10:00:00Z', '2030-05-20T10:00:00.000Z'],
    ['2030-05-20T10:00Z', '2030-05-20T10:00:00.000Z'],
    ['2030-05-20T10:00:00.123Z', '2030-05-20T10:00:00.123Z'],
    ['2030-05-21T01:00:00+05:30', '2030-05-20T19:30:00.000Z'],
    ['2032-02-29T10:00:00Z', '2032-02-29T10:00:00.000Z'],
  ];
  for (const [occurredAt, expectedUtc] of validDates) {
    const signal = await postSignal({ occurredAt });
    assert.equal(signal.occurredAt, expectedUtc, occurredAt);
    await waitForSignal(signal._id);
  }

  const beforePost = Date.now();
  const signal = await postSignal();
  const occurredAt = Date.parse(signal.occurredAt);
  assert.ok(occurredAt >= beforePost && occurredAt <= Date.now());
  await waitForSignal(signal._id);
});

test('digest groups and tags processed signals, excludes duplicates and invalidates cache', async () => {
  const user = users[1];
  const first = await postSignal({ title: 'Sample deploy', externalId: 'digest-source-event' }, user);
  await waitForSignal(first._id);
  const copy = await postSignal({ externalId: 'digest-source-event' }, user);
  await waitForSignal(copy._id, ['duplicate']);
  const meeting = await postSignal({ source: 'calendar', type: 'invite', title: 'Sample meeting' }, user);
  await waitForSignal(meeting._id);
  const result = await api('get', '/digest', user).expect(200).expect('X-Cache', 'MISS');
  const { digest } = result.body;
  assert.equal(digest.total, 2);
  assert.match(digest.summary, /2 signals/);
  assert.deepEqual(digest.groups.map(group => [group.source, group.type, group.count]), [
    ['calendar', 'invite', 1], ['github', 'pull_request', 1],
  ]);
  assert.deepEqual(digest.tags, { deploy: 1, meeting: 1 });
  assert.deepEqual((await api('get', '/digest', user).expect('X-Cache', 'HIT')).body, result.body);
  const next = await postSignal({ title: 'Sample urgent deploy' }, user);
  await waitForSignal(next._id);
  assert.equal((await api('get', '/digest', user).expect('X-Cache', 'MISS')).body.digest.total, 3);
  assert.equal((await api('get', '/digest?window=7d', user).expect(200)).body.digest.window, '7d');
  await api('get', '/digest?window=1y', user).expect(400);
});

test('five processing attempts use exponential backoff and mark the signal failed', { timeout: 30000 }, async (t) => {
  let attempts = 0;
  const original = Signal.findById.bind(Signal);
  t.mock.method(Signal, 'findById', async (...args) => {
    const signal = await original(...args);
    if (signal?.externalId === 'sample-retry' && signal.status === 'pending') {
      attempts += 1;
      throw new Error('Synthetic processing failure');
    }
    return signal;
  });
  const start = Date.now();
  const { _id } = await postSignal({ externalId: 'sample-retry' });
  const jobId = 'signal-' + _id;
  await eventually(async () => {
    const job = await getQueue().getJob(jobId);
    return job?.attemptsMade === 1 && (await job.getState()) === 'delayed';
  });
  await eventually(async () => (await Signal.findOne({ _id })).status === 'failed', 25000);
  const job = await getQueue().getJob(jobId);
  assert.equal(job.attemptsMade, 5);
  assert.equal(attempts, 5);
  assert.deepEqual(job.opts.backoff, { type: 'exponential', delay: 1000 });
  assert.ok(Date.now() - start >= 14000);
});

test('Redis loss preserves writes and digest reads, and the sweep recovers pending signals', { timeout: 25000 }, async () => {
  assert.equal((await http.get('/health').expect(200)).body.status, 'ok');
  proxy.disconnect();
  let pending;
  try {
    await eventually(() => cacheRedis.status !== 'ready');
    const res = await api('post', '/signals').send(sample({ title: 'Sample pending during Redis outage' })).expect(202);
    pending = res.body.signal;
    assert.equal(pending.status, 'pending');
    assert.equal(res.body.queued, false);
    const fallback = await api('get', '/digest').expect(200).expect('X-Cache', 'MISS');
    assert.ok(fallback.body.digest.total > 0);
    const health = await http.get('/health').expect(200);
    assert.equal(health.body.status, 'degraded');
    assert.equal(health.body.redis, 'down');
  } finally {
    proxy.reconnect();
  }

  // Age just this fixture so the test exercises sweep logic without a minute-long sleep.
  await Signal.updateOne({ _id: pending._id }, { createdAt: new Date(Date.now() - 61000) },
    { timestamps: false, overwriteImmutable: true });
  await eventually(() => cacheRedis.status === 'ready');
  await requeueStuckSignals();
  await waitForSignal(pending._id);
});

test('health returns 503 without MongoDB', async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  const response = await http.get('/health').expect(503);
  assert.equal(response.body.status, 'down');
  assert.equal(response.body.mongo, 'down');
});
