import { useEffect, useState } from "react";
import { DeliveryStates, Metrics, formatCount } from "./Dashboard";

const total = 50_000;
const capacity = 5_000;

// Checkpoints from the 50,000-event local benchmark. Redis and Postgres
// were sampled separately, so their counts need not match at the switch.
const checkpoints = [
  {
    label: "Window full",
    when: "Before workers start",
    message:
      "The scheduler fills Redis to its 5,000-job limit. The other 45,000 deliveries stay pending in Postgres.",
    receiver: "HTTP 500",
    ready: 5_000,
    inFlight: 0,
    counts: {
      PENDING: 45_000,
      QUEUED: 5_000,
      PROCESSING: 0,
      WAITING: 0,
      DELIVERED: 0,
      FAILED: 0,
    },
  },
  {
    label: "Receiver restored",
    when: "23.3 s into the outage",
    message:
      "Every delivery has a recorded HTTP 500. The receiver switches to HTTP 200 while Relay keeps running.",
    receiver: "500 → 200",
    ready: 2_000,
    inFlight: 25,
    counts: {
      PENDING: 0,
      QUEUED: 2_048,
      PROCESSING: 13,
      WAITING: 47_939,
      DELIVERED: 0,
      FAILED: 0,
    },
  },
  {
    label: "Backlog cleared",
    when: "22.2 s after recovery",
    message:
      "All 50,000 deliveries succeeded. Redis is empty, and Relay did not restart.",
    receiver: "HTTP 200",
    ready: 0,
    inFlight: 0,
    counts: {
      PENDING: 0,
      QUEUED: 0,
      PROCESSING: 0,
      WAITING: 0,
      DELIVERED: 50_000,
      FAILED: 0,
    },
  },
] as const;

const lastCheckpoint = checkpoints.length - 1;
const backlogAt = (point: (typeof checkpoints)[number]) =>
  point.counts.PENDING + point.counts.WAITING;
const occupancyAt = (point: (typeof checkpoints)[number]) => point.ready + point.inFlight;

export function Benchmark() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const point = checkpoints[index] ?? checkpoints[0];

  useEffect(() => {
    if (!playing || index >= lastCheckpoint) return;

    const timer = window.setTimeout(() => {
      setIndex(index + 1);
      if (index + 1 === lastCheckpoint) setPlaying(false);
    }, 2400);

    return () => window.clearTimeout(timer);
  }, [index, playing]);

  function toggleReplay() {
    if (playing) {
      setPlaying(false);
      return;
    }

    if (index === lastCheckpoint) setIndex(0);
    setPlaying(true);
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="indicator" /> Recorded benchmark
          </div>
          <h1>Webhook delivery</h1>
          <p className="subtitle">
            Watch Relay hold a 50,000-event backlog through an endpoint outage.
          </p>
        </div>
        <button className="primary replay-button" type="button" onClick={toggleReplay}>
          <span className={playing ? "pause-icon" : "play-icon"} aria-hidden="true" />
          {playing
            ? "Pause replay"
            : index === lastCheckpoint
              ? "Replay benchmark"
              : index === 0
                ? "Play benchmark"
                : "Resume replay"}
        </button>
      </div>

      <Metrics
        backlog={backlogAt(point)}
        redis={occupancyAt(point)}
        capacity={capacity}
        delivered={point.counts.DELIVERED}
        backlogNote="Pending + waiting to retry"
        redisNote={`${formatCount(point.ready)} ready · ${formatCount(point.inFlight)} in flight`}
        deliveredNote={`Of ${formatCount(total)} benchmark deliveries`}
      />

      <div className="dashboard-grid">
        <section className="panel timeline" aria-labelledby="timeline-title">
          <header className="panel-heading">
            <div>
              <h2 id="timeline-title">Outage timeline</h2>
              <p>Three measured checkpoints from the run.</p>
            </div>
          </header>
          <div className="chart">
            <CheckpointSeries
              label="Postgres backlog"
              maximum={total}
              variant="backlog"
              index={index}
              value={backlogAt}
            />
            <CheckpointSeries
              label="Redis jobs"
              maximum={capacity}
              variant="redis"
              index={index}
              value={occupancyAt}
            />
            <div
              className="checkpoint-buttons"
              aria-label="Select a benchmark checkpoint"
            >
              {checkpoints.map((checkpoint, checkpointIndex) => (
                <button
                  key={checkpoint.label}
                  type="button"
                  aria-pressed={index === checkpointIndex}
                  onClick={() => {
                    setPlaying(false);
                    setIndex(checkpointIndex);
                  }}
                >
                  {checkpoint.label}
                </button>
              ))}
            </div>
          </div>
          <div className="checkpoint-note" aria-live="polite">
            <strong>{point.when}</strong>
            <p>{point.message}</p>
          </div>
        </section>

        <aside className="panel run-summary" aria-labelledby="run-summary-title">
          <header className="panel-heading">
            <div>
              <h2 id="run-summary-title">Run summary</h2>
              <p>One endpoint · 25 concurrent workers</p>
            </div>
          </header>
          <dl className="run-stats">
            <div>
              <dt>Peak Redis jobs</dt>
              <dd>5,000 / 5,000</dd>
            </div>
            <div>
              <dt>HTTP 500 responses</dt>
              <dd>50,872</dd>
            </div>
            <div>
              <dt>Delivered after recovery</dt>
              <dd className="success">50,000 / 50,000</dd>
            </div>
            <div>
              <dt>Terminal failures</dt>
              <dd>0</dd>
            </div>
          </dl>
          <div className="receiver">
            <span>Receiver at checkpoint</span>
            <strong>{point.receiver}</strong>
          </div>
        </aside>
      </div>

      <DeliveryStates counts={point.counts} />
      <p className="page-footnote">
        Recorded locally with Postgres and Redis. Backlog counts exclude work already
        queued or in progress.
      </p>
    </>
  );
}

interface SeriesProps {
  label: string;
  maximum: number;
  index: number;
  variant: "backlog" | "redis";
  value: (point: (typeof checkpoints)[number]) => number;
}

function CheckpointSeries({ label, maximum, index, variant, value }: SeriesProps) {
  return (
    <div className="series">
      <div className="series-heading">
        <h3>
          <span className={`metric-dot ${variant}`} />
          {label}
        </h3>
        <span>
          {variant === "redis"
            ? `Limit · ${formatCount(maximum)}`
            : `Scale · ${formatCount(maximum)}`}
        </span>
      </div>
      <div className={`chart-values ${variant}`}>
        {checkpoints.map((point, pointIndex) => {
          const count = value(point);
          return (
            <div
              className="chart-value"
              key={point.label}
              data-active={pointIndex === index}
            >
              <span className="sr-only">{point.label}: </span>
              <span className="chart-count">{formatCount(count)}</span>
              <div className="chart-track" aria-hidden="true">
                <div
                  className="chart-fill"
                  style={{ width: `${(100 * count) / maximum}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
