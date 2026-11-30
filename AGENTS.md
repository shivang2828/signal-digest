# signal-digest: notes for AI agents

The shared rules for all of Shivang's repos are in the hub repo:
https://github.com/shivang2828/shivang-preparation/blob/main/AGENTS.md

Follow those rules here too: start-of-session routine, one branch per task,
claim in `docs/TASKS.md` before coding, never commit to `main`, never
force-push, stop on merge conflicts. Interview questions and file explanations
go in the hub's `notes/signal-digest.md`, never in this repo, because swerl.dev
reviewers read it. This file only adds what is specific to this repo.

## What this repo is

A demo for the swerl.dev job application. Signals (events such as pull
requests, messages and calendar invites) come in through the API, a BullMQ
worker dedupes and tags them in the background, and `GET /digest` groups each
user's processed signals by source and type.

## Hard rules

- **Fake data only** in code, tests, README examples and seed data.
- **Never log signal content.** Logs may contain the method, path, status, user
  ids and signal ids, never request bodies, query strings, titles or bodies.
- **At most 7 endpoints.**
- **The README only describes what is built.**
- **Claude and Codex never edit the same file.** See the ownership rules in
  `docs/TASKS.md`.

## Commands

```bash
cp .env.example .env
npm run dev            # API on :3000 with auto-restart (needs MongoDB)
npm run dev:worker     # BullMQ worker (needs MongoDB and Redis)
npm test               # node:test
```

Codex adds the Docker Compose commands in step 5.

## Structure

```
src/config/        index.js (env, API keys, demo-key rule), apiKeys.js,
                   db.js (MongoDB), redis.js (ioredis connections)
src/middleware/    errorHandler.js, authenticate.js, validateSignal.js, validateDigest.js
src/models/        signal.model.js (schema and indexes, including the dedupe index)
src/routes/        signal, digest and health routers
src/controllers/   HTTP responses
src/services/      signal, processing, dedupe, tagging, digest and digestCache
src/queue/         signalQueue.js (BullMQ queue and job options)
src/app.js         builds the Express app without starting it
src/server.js      API process: connects, syncs indexes, listens, shuts down
src/worker.js      worker process: processes jobs, re-queues stuck pending signals
tests/             node:test + Supertest (Codex, step 6)
```

## Decisions

- **Express 5,** so errors thrown in async handlers reach the error handler
  without try/catch.
- **Tests use `node:test`, not Jest.** In callmemory-api, Jest's sandbox broke
  the MongoDB driver.
- **ioredis for both BullMQ and the cache,** so there is one Redis library to
  explain. The cache client fails at once while Redis is down; the API's queue
  connection gives up after one retry (and a 1-second timeout); the worker's
  connection waits and retries forever, as BullMQ requires for workers.
- **Save, then queue.** `POST /signals` stores the signal as `pending` and returns
  202 with `queued: true/false`. MongoDB is the source of truth, so a Redis
  outage loses nothing: the worker re-queues pending signals older than one
  minute at startup and every minute.
- **`jobId` is `signal-<id>`,** so the API and the sweep can both queue the same
  signal and BullMQ keeps one job. `processSignal` skips signals that are no
  longer pending, so retries and stalled jobs are harmless.
- **5 attempts with exponential backoff from 1 second.** After the last attempt
  the worker marks the signal `failed`, so it stops looking pending.
- **The API rebuilds its BullMQ Queue after any failure.** Found while testing:
  if Redis is down when a Queue is created, BullMQ keeps that failure and the
  Queue never recovers. BullMQ also does not close connections it is given, so
  the code closes them itself.
- **Dedupe by fingerprint plus a unique partial index.** The fingerprint is
  source + type + externalId, or, without one, source + type + normalised title +
  url + UTC day. MongoDB's unique index on `{ userId, fingerprint }` for
  processed signals picks one winner even with two workers; the loser becomes
  `duplicate` with `duplicateOf`.
- **Tags come from keyword rules** (`urgent`, `bug`, `deploy`, `review`,
  `meeting`, `mention`), so each one can be explained and tested. No model.
- **Digest cache: one Redis key per user and window (`24h`, `7d`), 60 seconds.**
  The worker deletes the user's keys after it processes a signal, because only
  then does the digest change. A digest built just before that can be stored
  just after it; the expiry caps that staleness. `X-Cache: HIT/MISS` shows which.
- **Another user's signal returns the same 404 as a missing one,** because every
  query filters by the `userId` from the API key. The body cannot set `userId`:
  unknown fields are a 400.
- **Keys are stored only as SHA-256 digests** in `USER_API_KEYS`. The public demo
  key works by default; production refuses it unless `ALLOW_DEMO_KEY=true`.
- **`/health`:** 503 when MongoDB is down; `degraded` when Redis or the worker is
  down (signals are still stored); the worker count comes from BullMQ.
- **Verification so far (Claude, 30 Nov 2026):** MongoDB could not be downloaded
  in Claude's environment, so steps 1–4 were checked without it: auth, validation,
  tagging, fingerprints, queue retries and backoff, jobId dedupe, queue recovery
  after a Redis outage, the digest cache, `/health` and the dedupe branch of
  `processSignal` (MongoDB calls stubbed). The MongoDB paths (storing, listing,
  the unique index, the digest aggregation) are first exercised by Codex's tests.
