import { useEffect, useState } from "react";
import { monitor, type MonitorSnapshot, type Project } from "./api";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { DeliveryStates, Metrics, formatCount } from "./Dashboard";

const POLL_MS = 1000;

export function Monitor({ project }: { project: Project }) {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [samples, setSamples] = useState<{ time: number; occupancy: number }[]>([]);
  const [peak, setPeak] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    async function tick() {
      try {
        const next = await monitor(project.id);
        if (cancelled) return;
        setSnapshot(next);
        setSamples((points) => [
          ...points.slice(-59),
          { time: Date.parse(next.at), occupancy: next.window.occupancy },
        ]);
        setPeak((previous) => Math.max(previous, next.window.occupancy));
        setError(null);
      } catch (caught) {
        if (!cancelled) {
          setError(
            caught instanceof Error ? caught.message : "Could not load the monitor.",
          );
        }
      } finally {
        if (!cancelled) timer = window.setTimeout(() => void tick(), POLL_MS);
      }
    }

    void tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [project.id]);

  if (!snapshot) {
    return (
      <p className="panel muted" role="status">
        {error ?? "Loading project metrics…"}
      </p>
    );
  }

  const { window: redis, deliveries, totals } = snapshot;

  const delivered = deliveries.DELIVERED ?? 0;
  const terminal = delivered + (deliveries.FAILED ?? 0);
  return (
    <>
      <h2>Overview</h2>
      <section className="metrics" aria-label="Project analytics">
        {[
          ["Total events", formatCount(totals.events), "Project events"],
          [
            "Total deliveries",
            formatCount(totals.deliveries),
            "Across project endpoints",
          ],
          [
            "Success rate",
            terminal ? ((100 * delivered) / terminal).toFixed(1) + "%" : "—",
            "Delivered ÷ (delivered + failed)",
          ],
        ].map(([label, value, note]) => (
          <article key={label} className="panel metric">
            <h2>{label}</h2>
            <p className="metric-number">{value}</p>
            <p className="metric-note">{note}</p>
          </article>
        ))}
      </section>
      <div className="monitor-status">
        <span
          className={`indicator ${error ? "offline" : "online"}`}
          aria-hidden="true"
        />
        {error
          ? "Reconnecting · last successful reading"
          : `Live · updated ${new Date(snapshot.at).toLocaleTimeString()}`}
      </div>

      <Metrics
        backlog={(deliveries.PENDING ?? 0) + (deliveries.WAITING ?? 0)}
        redis={redis.occupancy}
        capacity={redis.capacity}
        delivered={deliveries.DELIVERED ?? 0}
        backlogNote={`Pending + waiting to retry · ${formatCount(totals.events)} events stored`}
        redisNote="Shared across all projects"
        deliveredNote={`Of ${formatCount(totals.deliveries)} project deliveries`}
      />

      <section className="panel live-window" aria-labelledby="live-window-title">
        <header className="panel-heading">
          <div>
            <h2 id="live-window-title">System-wide Redis occupancy</h2>
            <p>Ready jobs and in-flight jobs both count toward the limit.</p>
          </div>
          <strong>
            {formatCount(redis.occupancy)} / {formatCount(redis.capacity)}
          </strong>
        </header>
        <p className="metric-note">
          {(redis.utilisation * 100).toFixed(1)}% utilized · last {samples.length}{" "}
          observed readings
        </p>
        <ResponsiveContainer width="100%" height={170}>
          <LineChart data={samples}>
            <CartesianGrid strokeDasharray="3 4" vertical={false} />
            <XAxis
              dataKey="time"
              type="number"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(time) => new Date(time).toLocaleTimeString()}
              minTickGap={50}
            />
            <YAxis allowDecimals={false} width={44} />
            <Tooltip
              labelFormatter={(time) => new Date(Number(time)).toLocaleTimeString()}
            />
            <Line
              dataKey="occupancy"
              name="Jobs"
              stroke="#167b96"
              strokeWidth={2}
              dot={samples.length === 1}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
        <meter
          min={0}
          max={redis.capacity}
          value={redis.occupancy}
          aria-label="Redis job occupancy"
        />
        <dl className="window-details">
          <div>
            <dt>Ready</dt>
            <dd>{formatCount(redis.ready)}</dd>
          </div>
          <div>
            <dt>In flight</dt>
            <dd>{formatCount(redis.inFlight)}</dd>
          </div>
          <div>
            <dt>Peak since opened</dt>
            <dd>{formatCount(peak)}</dd>
          </div>
        </dl>
      </section>

      <DeliveryStates counts={deliveries} />
    </>
  );
}
