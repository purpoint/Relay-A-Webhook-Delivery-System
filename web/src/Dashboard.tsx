import type { ReactNode } from "react";

const number = new Intl.NumberFormat("en-US");

export const formatCount = (value: number) => number.format(value);

interface MetricsProps {
  backlog: number;
  redis: number;
  capacity: number;
  delivered: number;
  backlogNote: ReactNode;
  redisNote: ReactNode;
  deliveredNote: ReactNode;
}

export function Metrics({
  backlog,
  redis,
  capacity,
  delivered,
  backlogNote,
  redisNote,
  deliveredNote,
}: MetricsProps) {
  return (
    <section className="metrics" aria-label="Delivery metrics">
      <article className="panel metric">
        <h2>
          <span className="metric-dot backlog" />
          Postgres backlog
        </h2>
        <p className="metric-number">{formatCount(backlog)}</p>
        <p className="metric-note">{backlogNote}</p>
      </article>
      <article className="panel metric">
        <h2>
          <span className="metric-dot redis" />
          Redis execution window
        </h2>
        <p className="metric-number">
          {formatCount(redis)} <span>/ {formatCount(capacity)}</span>
        </p>
        <p className="metric-note">{redisNote}</p>
      </article>
      <article className="panel metric">
        <h2>
          <span className="metric-dot delivered" />
          Delivered
        </h2>
        <p className="metric-number">{formatCount(delivered)}</p>
        <p className="metric-note">{deliveredNote}</p>
      </article>
    </section>
  );
}

const deliveryStates = [
  ["PENDING", "Pending"],
  ["QUEUED", "Queued"],
  ["PROCESSING", "In progress"],
  ["WAITING", "Waiting to retry"],
  ["DELIVERED", "Delivered"],
  ["FAILED", "Failed"],
] as const;

export function DeliveryStates({ counts }: { counts: Record<string, number> }) {
  return (
    <section className="panel state-panel" aria-labelledby="delivery-states-title">
      <h2 id="delivery-states-title">Delivery states</h2>
      <dl className="state-grid">
        {deliveryStates.map(([key, label]) => (
          <div className="state" key={key}>
            <dt>{label}</dt>
            <dd>{formatCount(counts[key] ?? 0)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
