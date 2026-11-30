# Signal Digest

Signal Digest accepts events such as pull requests, messages, and calendar
invites. The API stores each event in MongoDB. A BullMQ worker deduplicates
and tags it in the background. The digest groups processed signals by source
and type and shows a short summary, recent items, and tag counts.

Use synthetic data with the public demo key.

## Run locally

```sh
docker compose up --build
curl -sS http://localhost:3000/health
```

When MongoDB, Redis, and the worker are ready, health reports
`{"status":"ok","mongo":"up","redis":"up","worker":"up"}`.

| Method and path | Behavior |
| --- | --- |
| POST /signals | Store a signal and return 202 with its ID, pending status, and whether it was queued. |
| GET /signals | List your signals, optionally filtered by `status` and `limit` (1–100). |
| GET /signals/:id | Read one of your signals and see its processing status and tags. |
| GET /digest | Read your processed signals grouped by source and type. Use `window=24h` (default) or `7d`. |
| GET /health | Check MongoDB, Redis, and worker status without an API key. |

## Try it

Post the same sample event twice. The worker marks one copy `processed`
and the other `duplicate` with a link to the original. Copy a returned
`signal._id` into `SIGNAL_ID` for the single-signal request below.

```sh
for copy in 1 2; do
  curl -sS http://localhost:3000/signals \
    -H 'X-API-Key: signal-digest-demo-key' \
    -H 'Content-Type: application/json' \
    -d '{"source":"github","type":"pull_request","title":"Sample deploy for review","externalId":"sample-release-42","url":"https://example.com/sample-release"}'
done

curl -sS http://localhost:3000/signals \
  -H 'X-API-Key: signal-digest-demo-key' \
  -H 'Content-Type: application/json' \
  -d '{"source":"calendar","type":"invite","title":"Sample planning meeting","url":"https://example.com/sample-meeting"}'
```

Once jobs finish, list the duplicates, read one signal, and request the digest.
Repeating the digest query shows `X-Cache: HIT` until invalidation or expiration.

```sh
curl -sS 'http://localhost:3000/signals?status=duplicate&limit=10' \
  -H 'X-API-Key: signal-digest-demo-key'

curl -sS "http://localhost:3000/signals/$SIGNAL_ID" \
  -H 'X-API-Key: signal-digest-demo-key'

curl -isS 'http://localhost:3000/digest?window=7d' \
  -H 'X-API-Key: signal-digest-demo-key'
```

## Use your own keys

Generate a random client key, then hash the exact string without a trailing
newline. Configure `USER_API_KEYS` as comma-separated `userId:sha256` pairs.
Keep the raw key on the client and send it as `X-API-Key`.

```sh
CLIENT_KEY="$(openssl rand -hex 32)"
DIGEST="$(printf '%s' "$CLIENT_KEY" | openssl dgst -sha256 -r | cut -d' ' -f1)"
USER_API_KEYS="sample-user:$DIGEST" ALLOW_DEMO_KEY=false docker compose up --build -d
```

## When a dependency is down

- **Redis down.** The API stores new signals with `queued: false` and builds
  digests from MongoDB. Pending work waits for Redis and the worker.
- **Worker down.** The API can still queue jobs while Redis is up. BullMQ
  can reclaim stalled jobs when a worker is available. The worker also
  sweeps pending MongoDB records older than a minute on startup and each minute.
- **MongoDB down.** A running API returns HTTP 503 from `/health`. Redis or
  worker outages report `degraded` with HTTP 200 while MongoDB is available.

## Run the integration tests

```sh
docker compose up -d mongo redis
npm ci
npm test
```

The tests use real MongoDB and Redis and run the worker in-process. Set
`TEST_MONGO_URI` or `TEST_REDIS_URL` to use different test instances.
The suite creates and removes its own MongoDB database. By default it uses
Redis DB 14 on localhost. Give the suite a dedicated Redis database because
the application and test workers use the same BullMQ queue name.
