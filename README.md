# Relay

[![CI](https://github.com/purpoint/Relay-A-Webhook-Delivery-System/actions/workflows/ci.yml/badge.svg)](https://github.com/purpoint/Relay-A-Webhook-Delivery-System/actions/workflows/ci.yml)

Relay is a webhook delivery service built with TypeScript, Fastify, Postgres, and Redis. **Postgres stores the backlog and retry schedule. Redis coordinates up to 5,000 ready and in-flight deliveries at a time.**

[Play the recorded benchmark](https://relay-a-webhook-delivery-system.vercel.app/) · No account required. The [live monitor](https://relay-live-fp6u.onrender.com/#live) is invite-only and runs on Render.

In the production smoke test on 12 December 2026, a delivery stalled while the Render scheduler lacked a Lua engine. After the fix deployed, the delivery returned **HTTP 200 on its third attempt**, following two connection timeouts that produced no HTTP response. Relay accepted a replay of the same delivery with **HTTP 202**, and the first replay attempt returned **HTTP 200**. PostgreSQL and Valkey both passed the deployed readiness check. [Render fix](https://github.com/purpoint/Relay-A-Webhook-Delivery-System/commit/566e77bd4466fffa1c4b0d81d512b63f041a42f7) · [CI run](https://github.com/purpoint/Relay-A-Webhook-Delivery-System/actions/runs/48854452436)

A final smoke test on the live Render deployment confirmed the signed-in session survived a reload. Publishing a new synthetic event returned **HTTP 202**. The original webhook returned **HTTP 200** on its second attempt. Replay returned **HTTP 202** and the replayed webhook returned **HTTP 200** on its second attempt. In both runs, the first connection timed out before receiving an HTTP response. A publish using the revoked test key returned **HTTP 401**. [Verified Render deployment](https://dashboard.render.com/web/srv-dc5trgk9v7es73c0bb2g/deploys/dep-dce4mih5efls73akm2i0)

In a local outage benchmark, the receiver returned HTTP 500 at least once for every one of **50,000 deliveries**. When it switched back to HTTP 200, **all 50,000 delivered**, with zero terminal failures and no restart. Redis peaked at **5,000 jobs** and drained to zero.

![Relay’s recorded benchmark dashboard showing 45,000 pending deliveries and Redis at its 5,000-job cap](docs/dashboard.png)

## How it works

```mermaid
flowchart LR
    A["Client publishes event"] --> B["API stores event and deliveries in Postgres"]
    B --> C["Scheduler selects eligible deliveries"]
    C --> D["Redis holds up to 5,000 ready and in-flight IDs"]
    D --> E["Worker sends a signed webhook"]
    E -->|"2xx"| F["Postgres records delivery"]
    E -->|"Retryable failure"| G["Postgres stores the next retry time"]
    G -->|"Retry is due"| C
    E -->|"Permanent or exhausted"| H["Postgres records terminal failure"]
```

- **Ingestion.** A project API key authenticates `POST /api/v1/events`. One Postgres transaction saves an immutable event and one delivery per active webhook. A project-scoped idempotency key prevents duplicate events when publishers retry.
- **Scheduling.** Postgres `FOR UPDATE SKIP LOCKED` lets scheduler replicas claim different rows. Redis Lua atomically checks occupancy, deduplicates IDs, and admits jobs. Each attempt frees its Redis slot. Delayed retries wait in Postgres.
- **Delivery.** Workers sign outgoing requests with HMAC and record attempt history. Retryable failures use exponential backoff with jitter. Expiring leases recover abandoned work, and a reconciliation sweep recovers rows marked `QUEUED` that are missing from Redis.
- **Delivery semantics.** A receiver can accept a request just before the worker loses its connection or crashes. Relay can then retry the same delivery, and the receiver can use the stable delivery ID to deduplicate it. Terminal deliveries can also be replayed through the normal execution window.

## Run locally

Use **Node 22.19+ on the 22.x line, or Node 24+**, with Postgres and Redis 7+. Start both datastores and create a Postgres database named `relay`, or use Docker Compose below.

```bash
npm ci
cp .env.example .env
# Set DATABASE_URL, REDIS_URL and JWT_SECRET in .env.
npm run db:generate
npm run db:deploy
npm run build:web
npm run dev
```

Open [the dashboard](http://localhost:3000) for the recorded benchmark, [the live monitor](http://localhost:3000/#live) for the authenticated workspace, or [Swagger UI](http://localhost:3000/docs/) to try the API. `GET /readyz` checks both datastores and returns 503 if either is unavailable.

`npm run dev` runs the API, scheduler, and workers together. Use `npm run dev:api`, `npm run dev:scheduler`, and `npm run dev:worker` to run those roles separately.

### Use the project workspace

Open `/#live`, sign in or register, and create your first project. Select a project above the sidebar to switch workspaces. To develop the UI with hot reload, run `PORT=3100 npm run dev` and `npm run dev:web` in separate terminals. Vite forwards API requests to port 3100.

| Page | Workflow |
| --- | --- |
| Overview | Inspect project event and delivery totals, backlog and all six delivery states. Success rate divides delivered by terminal deliveries (delivered + failed). A dash means the project has no terminal deliveries. |
| Webhooks | Add a receiver URL and optional description. Copy the signing secret at creation. Edit or pause an endpoint, or confirm deletion to remove its deliveries and attempt history. |
| Deliveries | Filter events by exact type, page through older records and inspect JSON payloads. Expand an endpoint delivery to see its HTTP results, errors and attempt durations. Replay a failed or delivered item to return it to the scheduler. |
| API keys | Create a named publishing key and copy it before closing the dialog. The list shows prefixes and last-use information. Revocation immediately prevents new publishes with that key. |

Publish an event using a project key supplied through your shell environment.

```bash
curl --request POST http://localhost:3000/api/v1/events \
  --header "X-API-Key: $RELAY_API_KEY" \
  --header 'Content-Type: application/json' \
  --data '{"eventType":"invoice.created","payload":{"invoiceId":"example-42"}}'
```

**Live data and scope.** The React workspace uses the same-origin Fastify API. TanStack Query caches management reads within the selected project. Switching projects or signing out unmounts that workspace. Plaintext keys and newly issued signing secrets stay in transient component state. Access tokens stay in memory, and an HTTP-only rotating refresh cookie restores the session.

The overview polls the monitor about once a second. Recharts plots the latest 60 observed Redis occupancy readings with server timestamps. Ready and in-flight jobs share one system-wide capacity limit. The chart starts collecting when the overview opens. The recorded benchmark remains available separately at `/#benchmark`.

### Docker Compose

```bash
JWT_SECRET=$(openssl rand -base64 36) docker compose up --build
```

Compose starts Postgres and Redis, applies migrations, and runs the three roles as separate services. Add `--scale worker=5` to run five worker processes.

### Free hosting on Vercel and Render

- On Render, import this repository as a Blueprint using `render.yaml`. It creates a free web service and a free Postgres database. The web container runs all Relay roles alongside a loopback-only Valkey queue. Postgres retains the backlog and the scheduler rebuilds the queue after a restart. Use the generated `REGISTRATION_INVITE_CODE` from the web service's environment when creating a live monitor account.
- On Alpine releases that package Valkey's Lua engine separately, the Docker image installs it and the Render startup script loads it explicitly. The script runs a Lua probe before starting Relay because scheduling depends on atomic Lua queue operations.
- On Vercel, import this repository with `web` as the root directory. Set `VITE_BENCHMARK_ONLY=true` and `VITE_LIVE_MONITOR_URL=https://YOUR-RENDER-SERVICE.onrender.com/#live`. The recorded replay runs on Vercel, and its Live monitor link opens Render directly so sign-in stays on one origin.
- Render's free web service sleeps after 15 minutes of inactivity. Its free Postgres expires after 30 days. The recorded replay remains available while the live service is asleep or after the database expires.

## Reproduce the outage benchmark

Use a local development stack with an otherwise idle Redis window. The load test reads `DATABASE_URL`, `REDIS_URL`, and `EXECUTION_WINDOW_SIZE` from the same environment as Relay. It creates a fresh project and one webhook for each run. For a quicker run, use `--events 100` in step 3.

1. Start the test receiver in failure mode.

   ```bash
   printf 'fail\n' > /tmp/relay-receiver-mode
   npm run receiver
   ```

2. In another terminal, start Relay with loopback webhooks enabled and an ingest rate limit high enough for the benchmark. These settings are for the local test.

   ```bash
   ALLOW_PRIVATE_WEBHOOK_URLS=true REQUIRE_HTTPS_WEBHOOKS=false \
     INGEST_RATE_LIMIT_MAX=60000 LOG_LEVEL=warn npm run dev
   ```

   To see the window hit the cap, run the API and scheduler separately. When the load test shows `Redis 5000/5000`, start the worker. Use the same environment settings for all three processes.

3. In a third terminal, publish the backlog.

   ```bash
   npm run load-test -- --events 50000
   ```

4. When the script reports a recorded HTTP 500 for every delivery, restore the receiver from another shell.

   ```bash
   printf 'ok\n' > /tmp/relay-receiver-mode
   ```

The script exits successfully when every delivery in the run is recorded as delivered and the Redis window is empty. It measures ready and in-flight jobs together, checks the dedupe set, and reports the highest observed occupancy. A cap breach, an early recovery that skipped a failure, a terminal failure, or an incomplete run exits with an error.

## Tests and documentation

GitHub Actions runs typecheck, lint, integration tests against real Postgres and Redis, the frontend and backend builds, and the Docker image build. Vercel hosts the recorded benchmark, and Render hosts the temporary live backend. [Milestone roadmap](docs/milestone.md)

On 12 December 2026, the backend's full and production-only npm audits and the frontend audit each reported **zero vulnerabilities**. A scoped npm override sets Prisma's transitive `effect` dependency to the patched version `3.22.1`. Prisma remains at `7.10.1`. [Security advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw) · [Dependency fix](https://github.com/purpoint/Relay-A-Webhook-Delivery-System/commit/e9fa808d5bffbdac1c5619fd854ffd048084b863)

The fix passed **250 tests across 13 files**, typecheck, lint, production builds, and the Docker image build. Render deployed the fix successfully, and the live `/readyz` check confirmed PostgreSQL and Valkey were healthy. [CI run](https://github.com/purpoint/Relay-A-Webhook-Delivery-System/actions/runs/48855830121) · [Render deployment](https://dashboard.render.com/web/srv-dc5trgk9v7es73c0bb2g/deploys/dep-dce4mih5efls73akm2i0)

| Read                                                        | Covers                                                                        |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [Architecture](docs/Architecture.md)                        | Runtime components, delivery lifecycle, and recovery                          |
| [Walkthrough](docs/walkthrough.md)                          | Relay from first principles                                                   |
| [M1](docs/walkthrough-m1.md) · [M2](docs/walkthrough-m2.md) | Tenancy, API keys, fan-out, and idempotency                                   |
| [M3](docs/walkthrough-m3.md) · [M4](docs/walkthrough-m4.md) | Redis atomicity, scheduling, and the race that stranded deliveries under load |
| [M5](docs/walkthrough-m5.md) · [M6](docs/walkthrough-m6.md) | Delivery history, benchmark design, live monitoring, and CI                   |

[MIT License](LICENSE)
