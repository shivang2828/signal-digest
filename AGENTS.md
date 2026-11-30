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
src/middleware/    errorHandler.js, authenticate.js, validateSignal.js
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
  explain. The cache and the API's queue connection fail fast when Redis is
  down; the worker's connection waits and retries, as BullMQ requires.
