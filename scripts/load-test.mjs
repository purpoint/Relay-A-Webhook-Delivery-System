#!/usr/bin/env node
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { Redis } from "ioredis";
import pg from "pg";

const { Client } = pg;
const { values } = parseArgs({
  options: {
    events: { type: "string" },
    batch: { type: "string" },
    samples: { type: "string" },
    interval: { type: "string" },
    api: { type: "string" },
    receiver: { type: "string" },
    email: { type: "string" },
    password: { type: "string" },
  },
});

function positiveInt(value, label) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`${label} must be a positive integer`);
  }
  return number;
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} to the same value Relay uses`);
  return value;
}

const events = positiveInt(values.events ?? 50_000, "--events");
const batchSize = positiveInt(values.batch ?? 100, "--batch");
const samples = positiveInt(values.samples ?? 180, "--samples");
const interval = positiveInt(values.interval ?? 2000, "--interval");
const capacity = positiveInt(
  process.env.EXECUTION_WINDOW_SIZE ?? 5000,
  "EXECUTION_WINDOW_SIZE",
);
const apiUrl = values.api ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`;
const receiver =
  values.receiver ?? `http://127.0.0.1:${process.env.RECEIVER_PORT ?? 4000}/hook`;
const modeFile = process.env.RECEIVER_MODE_FILE ?? "/tmp/relay-receiver-mode";
const email = values.email;
const password = process.env.RELAY_LOAD_TEST_PASSWORD ?? values.password;

async function api(path, { token, apiKey, body, expected = 201 } = {}) {
  const response = await fetch(new URL(`/api/v1${path}`, apiUrl), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(apiKey ? { "x-api-key": apiKey } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json();
  if (response.status !== expected) {
    const hint =
      response.status === 429
        ? " Raise INGEST_RATE_LIMIT_MAX before starting Relay."
        : "";
    throw new Error(`${path} returned HTTP ${response.status}.${hint}`);
  }
  return payload.data;
}

async function setUp() {
  if (Boolean(email) !== Boolean(password)) {
    throw new Error(
      "Supply both --email and RELAY_LOAD_TEST_PASSWORD to use an existing account",
    );
  }

  const account = email
    ? { email, password }
    : { email: `load-${randomUUID()}@relay.test`, password: randomUUID() };
  const { token } = await api(email ? "/auth/login" : "/auth/register", {
    body: account,
    expected: email ? 200 : 201,
  });

  // A fresh project keeps counts scoped to this run and limits fan-out to the
  // benchmark receiver, even when the account already owns other webhooks.
  const { id: projectId, name } = await api("/projects", {
    token,
    body: { name: `Load test ${new Date().toISOString()}` },
  });
  const { plaintext: apiKey } = await api(`/projects/${projectId}/api-keys`, {
    token,
    body: { name: "benchmark" },
  });
  await api(`/projects/${projectId}/webhooks`, { token, body: { url: receiver } });
  console.log(
    `Publishing ${events.toLocaleString()} events into "${name}" (${projectId})`,
  );
  return { projectId, apiKey };
}

async function publish(apiKey, checkSampling) {
  const startedAt = Date.now();
  for (let sent = 0; sent < events; sent += batchSize) {
    checkSampling();
    const size = Math.min(batchSize, events - sent);
    const data = await Promise.allSettled(
      Array.from({ length: size }, (_, index) =>
        api("/events", {
          apiKey,
          expected: 202,
          body: { eventType: "load.test", payload: { index: sent + index } },
        }),
      ),
    );
    for (const result of data) {
      if (result.status === "rejected") throw result.reason;
      if (result.value.deliveryCount !== 1)
        throw new Error("Expected one delivery per event");
    }
    if ((sent + size) % 10_000 === 0)
      console.log(`Accepted ${(sent + size).toLocaleString()}`);
  }
  console.log(
    `Accepted ${events.toLocaleString()} events in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
  );
}

async function redisStats(redis) {
  const [ready, inFlight, dedupe] = await redis.eval(
    "return {redis.call('LLEN', KEYS[1]), redis.call('LLEN', KEYS[2]), redis.call('SCARD', KEYS[3])}",
    3,
    "relay:window",
    "relay:inflight",
    "relay:enqueued",
  );
  return { occupancy: ready + inFlight, dedupe };
}

async function projectCounts(database, projectId) {
  const { rows } = await database.query(
    `SELECT deliveries.status, count(*)::int AS count
     FROM deliveries JOIN events ON events.id = deliveries."eventId"
     WHERE events."projectId" = $1
     GROUP BY deliveries.status`,
    [projectId],
  );
  return Object.fromEntries(rows.map(({ status, count }) => [status, count]));
}

async function failedDuringOutage(database, projectId) {
  const {
    rows: [{ count }],
  } = await database.query(
    `SELECT count(DISTINCT attempts."deliveryId")::int AS count
     FROM delivery_attempts AS attempts
     JOIN deliveries ON deliveries.id = attempts."deliveryId"
     JOIN events ON events.id = deliveries."eventId"
     WHERE events."projectId" = $1 AND attempts."responseStatus" = 500`,
    [projectId],
  );
  return count;
}

async function run() {
  const databaseUrl = requiredEnv("DATABASE_URL");
  const redisUrl = requiredEnv("REDIS_URL");
  const database = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5000,
  });
  const redis = new Redis(redisUrl, {
    connectTimeout: 5000,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
    lazyConnect: true,
  });
  const stop = new AbortController();
  let sampled;
  let sampleError;
  let current;
  let peak = 0;
  let count = 0;

  async function measure() {
    current = await redisStats(redis);
    const { occupancy, dedupe } = current;
    if (occupancy > capacity)
      throw new Error(`Redis breach: ${occupancy} jobs exceeds the ${capacity}-job cap`);
    if (occupancy !== dedupe)
      throw new Error(`Redis has ${occupancy} jobs and ${dedupe} dedupe entries`);
    peak = Math.max(peak, occupancy);
    count++;
  }

  function checkSampling() {
    if (sampleError) throw sampleError;
  }

  try {
    await database.connect();
    const schema = new URL(databaseUrl).searchParams.get("schema");
    if (schema) {
      await database.query("SELECT set_config('search_path', quote_ident($1), false)", [
        schema,
      ]);
    }
    await redis.connect();
    sampled = (async () => {
      while (!stop.signal.aborted) {
        await measure();
        await delay(100, undefined, { signal: stop.signal });
      }
    })().catch((error) => {
      if (!stop.signal.aborted) sampleError = error;
    });

    const { projectId, apiKey } = await setUp();
    await publish(apiKey, checkSampling);

    let recoverySignalled = false;
    let previousLine;
    for (let sample = 0; sample < samples; sample++) {
      checkSampling();
      const counts = await projectCounts(database, projectId);
      const stored = Object.values(counts).reduce((sum, amount) => sum + amount, 0);
      const delivered = counts.DELIVERED ?? 0;
      if (stored !== events)
        throw new Error(`Expected ${events} deliveries in Postgres, found ${stored}`);
      if (counts.FAILED)
        throw new Error(`${counts.FAILED} deliveries became terminally failed`);

      const line = `Redis ${current?.occupancy ?? 0}/${capacity} · Postgres ${stored} · pending ${counts.PENDING ?? 0} · waiting ${counts.WAITING ?? 0} · delivered ${delivered}`;
      if (line !== previousLine) console.log(line);
      previousLine = line;

      if (!recoverySignalled && !counts.PENDING) {
        const failed = await failedDuringOutage(database, projectId);
        if (failed === events) {
          recoverySignalled = true;
          console.log(
            `Every delivery has a recorded HTTP 500. Switch the receiver to healthy by writing ok to ${modeFile}.`,
          );
        } else if (delivered) {
          throw new Error(
            `Receiver recovered too early: only ${failed}/${events} deliveries recorded HTTP 500`,
          );
        }
      }

      if (recoverySignalled && delivered === events) {
        await measure();
        checkSampling();
        if (current.occupancy === 0) {
          console.log(
            `PASS: ${delivered}/${events} delivered, zero terminal failures, Redis peak ${peak}/${capacity} across ${count} samples, Redis empty.`,
          );
          return;
        }
      }

      if (sample + 1 < samples) await delay(interval);
    }

    throw new Error(
      `Timed out waiting for ${recoverySignalled ? "all deliveries and an empty Redis window" : "a recorded HTTP 500 for every delivery"}`,
    );
  } finally {
    stop.abort();
    await sampled;
    redis.disconnect();
    await database.end();
  }
}

await run().catch((error) => {
  console.error(`Load test failed: ${error.message}`);
  process.exitCode = 1;
});
