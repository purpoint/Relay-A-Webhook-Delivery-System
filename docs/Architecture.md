# Relay architecture

The API, scheduler, and worker pool share Postgres and a Redis-compatible execution window. `RELAY_ROLE=all` runs the three roles together. Docker Compose runs the roles as separate services, and the hosted Render demo runs them together with a local Valkey queue and a separate Postgres database.

| Component       | Responsibility                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| API             | Authenticates and validates publishing requests, then commits the event and its deliveries to Postgres. |
| Postgres        | Stores event payloads, delivery states, retry times, worker leases, and attempt history.                |
| Scheduler       | Admits pending deliveries and due retries to the execution window. Reconciles abandoned work.           |
| Redis or Valkey | Holds ready and in-flight delivery IDs and a deduplication set.                                         |
| Workers         | Claim deliveries, send signed HTTP requests, and record the outcome.                                    |

## Ingestion and execution

The event is stored once. Each active webhook gets its own delivery row in the same transaction. A project-scoped idempotency key prevents a retried publish request from creating another event and another set of deliveries. The API returns HTTP 202 after the transaction commits.

The scheduler claims eligible rows with `FOR UPDATE SKIP LOCKED`, marks them `QUEUED`, and commits before publishing their IDs. A Redis Lua script checks the combined ready and in-flight count, deduplicates IDs, and accepts only as many as fit. The default cap is **5,000 jobs**.

Workers move an ID from ready to in-flight and claim the delivery in Postgres. They sign the request with HMAC and keep an attempt record in Postgres. A 2xx response marks the delivery `DELIVERED`. A retryable failure can move it to `WAITING` with a retry time computed using jittered exponential backoff. Permanent failures and exhausted retries become `FAILED`. Completing an attempt frees its queue slot.

## Recovery and delivery semantics

- The scheduler checks for `QUEUED` deliveries missing from the execution window and makes them eligible again. This covers the gap between committing a claim and publishing its ID, including loss of the in-memory queue.
- Expired worker leases let the scheduler reclaim abandoned `PROCESSING` deliveries.
- If a receiver accepts a request before the worker records the outcome, a later retry can send the same delivery again. Receivers can deduplicate using the stable `X-Relay-Delivery-Id`.
- A terminal delivery can be replayed through the normal scheduler and queue.

See the [scheduler race walkthrough](walkthrough-m4.md) for the commit-before-publish decision and the [benchmark instructions](../README.md#reproduce-the-outage-benchmark) for a repeatable recovery test.
