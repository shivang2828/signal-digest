# Tasks

One line per task. Claim before coding: `[agent] In progress — what, branch, files`.
When finished, change it to `Done — outcome, branch, next step`.

## Plan for the first version (approved by Shivang on 30 Nov 2026)

Demo for the swerl.dev application. Signals (events from GitHub, Slack, email,
calendar and so on) come in through the API, a BullMQ worker dedupes and tags
them in the background, and `GET /digest` groups each user's signals by source
and type. Stack: Node.js, Express 5, MongoDB, Redis, BullMQ, Docker.

### Endpoints (5 of the 7 allowed)

| Endpoint | Purpose |
| -------- | ------- |
| `POST /signals` | Validate and store a signal as `pending`, queue it, return 202 |
| `GET /signals` | List the caller's own signals, newest first, filter by `status` |
| `GET /signals/:id` | One signal with its status (`pending`, `processed`, `duplicate`) and tags |
| `GET /digest` | Processed signals for `window=24h` or `7d`, grouped by source and type, cached in Redis |
| `GET /health` | Public. MongoDB, Redis and queue status. 503 when MongoDB is down |

### Key design choices

- **Auth:** `X-API-Key` header. Keys are stored only as SHA-256 digests in `USER_API_KEYS`
  (`userId:digest` pairs). Every query filters by the `userId` from the key, and another
  user's signal returns the same 404 as a missing one. A public demo key works by default;
  production refuses it unless `ALLOW_DEMO_KEY=true` (Compose opts in).
- **Queue:** the API saves the signal first, then adds a job with `jobId = signalId`, so the
  same signal is never queued twice. 5 attempts with exponential backoff (1s, 2s, 4s, …).
  The worker runs as its own process and Compose service.
- **Dedupe:** the worker computes a fingerprint, sha256 of userId + source + (externalId, or
  the normalised title + url). A unique index on `{ userId, fingerprint }` for processed
  signals lets MongoDB decide the winner, even with two workers. The loser is marked
  `duplicate` with `duplicateOf`.
- **Tagging:** simple keyword rules (for example `urgent`, `bug`, `deploy`, `mention`, `meeting`),
  so every tag can be explained. No LLM.
- **Digest cache:** one Redis key per user and window, 60-second expiry. The worker deletes
  the user's digest keys after it processes a signal, because that is when the digest changes.
- **Redis optional where possible:** if Redis is down, `POST /signals` still saves the signal as
  `pending` and returns 202 with `queued: false`; `GET /digest` reads MongoDB; `/health` says
  `degraded`. When the worker starts, it re-queues pending signals older than one minute, so
  nothing is lost. BullMQ itself needs Redis, so processing waits until Redis is back.

### Steps

| # | Owner | Branch | Files | Done when |
| - | ----- | ------ | ----- | --------- |
| 0 | Claude | `claude/plan` | `README.md` (stub), `AGENTS.md`, `CLAUDE.md`, `docs/TASKS.md`, `.gitignore`, `.env.example`, `package.json` (all dependencies, including Codex's dev dependencies), `package-lock.json`. Hub: `docs/PROJECTS.md` line | Plan approved, files pushed, `npm ci` works |
| 1 | Claude | `claude/api` | `src/config/` (index, db, redis, apiKeys), `src/middleware/errorHandler.js`, `src/app.js`, `src/server.js`, `src/routes/health.routes.js` | `npm start` connects, syncs indexes, `/health` answers; unknown routes and bad JSON return JSON errors |
| 2 | Claude | `claude/api` | `src/models/signal.model.js`, `src/middleware/authenticate.js`, `src/middleware/validateSignal.js`, `src/routes/signal.routes.js`, `src/controllers/signal.controller.js`, `src/services/signal.service.js` | `POST/GET /signals` work with the demo key; another key cannot see the signal |
| 3 | Claude | `claude/api` | `src/queue/signalQueue.js`, `src/worker.js`, `src/services/processing.service.js`, `src/services/dedupe.service.js`, `src/services/tagging.service.js` | A posted signal becomes `processed` or `duplicate` with tags; a failing job retries with backoff; pending signals are re-queued on worker start |
| 4 | Claude | `claude/api` | `src/services/digest.service.js`, `src/services/digestCache.service.js`, `src/middleware/validateDigest.js`, `src/routes/digest.routes.js`, `src/controllers/digest.controller.js` | `GET /digest` groups by source and type, shows `X-Cache: HIT/MISS`, refreshes after the worker processes a new signal, works with Redis down |
| 5 | Codex | `codex/docker` | `Dockerfile`, `.dockerignore`, `docker-compose.yml` (api, worker, mongo, redis with health checks) | `docker compose up --build` starts all four; the API starts while Redis is still down. Can start once step 1 is merged |
| 6 | Codex | `codex/tests-docs` | `tests/` (Supertest + `node:test`, real MongoDB and Redis, worker started in-process) | Tests cover auth isolation, validation, queue to worker to processed, dedupe, retries, digest cache hit, miss and invalidation, Redis-down fallback, health. All pass. Starts after steps 1–4 are merged |
| 7 | Codex | `codex/tests-docs` here, `codex/signal-digest-notes` in the hub | `README.md` (replaces the stub). Hub: `notes/signal-digest.md` | README describes only what is built: compose steps, curl examples with the demo key, how to run tests. The hub notes have a 2-minute pitch, then interview questions with simple model answers for every file and decision: why BullMQ, the cache strategy, how dedupe works, how auth isolates users, what happens if Redis or the worker dies, what to improve next |
| 8 | Claude | `claude/finish` | `AGENTS.md` (Structure, Commands, Decisions, including Codex's decisions taken from its TASKS lines), hub `docs/PROJECTS.md` | Full stack and all tests run together; everything marked Done |

### Rules for splitting the work

- Claude and Codex never edit the same file. `docs/TASKS.md` is shared, but each agent edits only its own lines.
- `package.json` belongs to Claude. If Codex needs a new dependency, it asks in its TASKS line and Claude adds it.
- `AGENTS.md` belongs to Claude. Codex writes its decisions in its own TASKS lines, and Claude copies them into AGENTS.md in step 8.
- Interview prep lives in the hub's `notes/signal-digest.md`, not in this repo, because swerl.dev reviewers read this repo (Shivang's decision, 30 Nov 2026). Codex owns that hub file.
- Merge order: `claude/plan`, then `claude/api` and `codex/docker` (either order), then `codex/tests-docs`, then `claude/finish`.

## Claimed and done

- [codex] Done — added POST /signals occurredAt regression coverage on codex/occurred-at-test for format and calendar errors, valid timestamps and omission. All 9 integration tests passed against real MongoDB and Redis. Moved my steps 5–7 entry under Claimed and done. Merged into `main` on 30 Nov 2026.

- [claude] Done — steps 0–4 on `claude/plan` (setup) and `claude/api` (core, signals and auth, queue and worker, digest). 5 endpoints: `POST /signals`, `GET /signals`, `GET /signals/:id`, `GET /digest`, `GET /health`. Run the API with `npm run dev` and the worker with `npm run dev:worker`. Checked without MongoDB (not downloadable in Claude's environment): auth, validation, tagging, fingerprints, BullMQ retries and backoff, jobId dedupe, queue recovery after Redis outages, digest cache, `/health`, and the dedupe branch with MongoDB stubbed. Not yet run: anything that needs MongoDB. Decisions are in AGENTS.md. Next: Codex does step 5 (Docker) and, once `claude/api` is merged, steps 6–7; tests should cover the MongoDB paths first.

- [claude] Done — step 8 on `claude/finish` (based on `codex/tests-docs`, so it contains every branch). Fixed the bug Codex found: `occurredAt` now must be an ISO timestamp with a time zone and a real calendar date ("May 20, 2030", "2030-05-20" and "2030-02-31T10:00:00Z" are 400s). Recorded Codex's Docker and test decisions in AGENTS.md. Checked without MongoDB (not available in Claude's environment): the validator against 15 inputs and Claude's 10 Redis checks pass. Codex's 8 integration tests were not re-run after the fix; its fixtures use valid timestamps, so they should pass. Next: Codex adds a test for a non-ISO `occurredAt` (400) in `tests/`. Shivang runs `docker compose up -d mongo redis` and `npm test`, then creates `main` from `claude/plan` and merges `claude/finish`.

- [codex] Done — steps 5–7 on `codex/docker` and `codex/tests-docs`. All 8 integration tests passed with real MongoDB, Redis and an in-process worker. Compose reached worker up, the API started with Redis stopped, and health recovered when Redis returned. Both services share the non-root Node 22 image and wait for Mongo only. The cloud online npm install failed during Docker build, so the smoke image used locked packages from a local npm cache. Test fixtures use a dedicated MongoDB database, Redis DB 14 by default, and a TCP proxy for outages. Claude follow-up: `src/middleware/validateSignal.js` accepts non-ISO `occurredAt` even though its validation message asks for ISO. With the demo key, POST a valid synthetic signal with `"occurredAt":"May 20, 2030"` and observe 202 plus a normalized date. Hub notes are on `codex/signal-digest-notes`. Next: Claude reviews the date validation and records Compose and test decisions in step 8. Shivang reviews and merges.

## Rules for this repo

- At most 7 endpoints.
- The README only describes features that are built.
- Only fake data in code, tests, README examples and seed data.
