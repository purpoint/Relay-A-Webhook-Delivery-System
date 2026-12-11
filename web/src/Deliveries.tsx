import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { ActionForm, Badge, QueryState } from "./components/Management";

type Status = "PENDING" | "QUEUED" | "PROCESSING" | "WAITING" | "DELIVERED" | "FAILED";
interface EventRow {
  id: string;
  eventType: string;
  createdAt: string;
  deliveries: Partial<Record<Status, number>>;
}
interface EventPage {
  events: EventRow[];
  nextCursor: string | null;
}
interface Delivery {
  id: string;
  status: Status;
  attempt: number;
  webhook: { url: string };
  lastError: string | null;
  responseStatus: number | null;
  nextRetryAt: string | null;
  deliveredAt: string | null;
  attempts: {
    attempt: number;
    responseStatus: number | null;
    errorMessage: string | null;
    durationMs: number;
    attemptedAt: string;
  }[];
}
export function Deliveries({ projectId }: { projectId: string }) {
  const [input, setInput] = useState("");
  const [filter, setFilter] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [eventId, setEventId] = useState("");
  const path = "/api/v1/projects/" + projectId;
  const cursor = cursors.at(-1);
  const params = new URLSearchParams({ limit: "20" });
  if (cursor) params.set("cursor", cursor);
  if (filter) params.set("eventType", filter);
  const query = useQuery({
    queryKey: [projectId, "events", filter, cursor ?? ""],
    queryFn: () => api<EventPage>(path + "/events?" + params),
  });
  return (
    <section className="panel management">
      <header>
        <h2>Deliveries</h2>
      </header>
      {eventId ? (
        <>
          <button className="secondary" onClick={() => setEventId("")}>
            Back to events
          </button>
          <EventDetails projectId={projectId} eventId={eventId} />
        </>
      ) : (
        <>
          <form
            className="filter"
            onSubmit={(e) => {
              e.preventDefault();
              setFilter(input.trim());
              setCursors([]);
            }}
          >
            <label>
              Event type
              <input
                maxLength={100}
                placeholder="All event types"
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <button className="secondary">Apply filter</button>
          </form>
          <QueryState query={query}>
            {(page) => (
              <>
                {page.events.length ? (
                  page.events.map((event) => (
                    <article className="resource" key={event.id}>
                      <div>
                        <h3>{event.eventType}</h3>
                        <small>
                          {new Date(event.createdAt).toLocaleString()} · {event.id}
                        </small>
                        <div className="badges">
                          {Object.entries(event.deliveries).map(([status, count]) => (
                            <span key={status}>
                              {count} <Badge value={status} />
                            </span>
                          ))}
                        </div>
                      </div>
                      <button className="secondary" onClick={() => setEventId(event.id)}>
                        Inspect event
                      </button>
                    </article>
                  ))
                ) : (
                  <p>
                    {filter
                      ? "No events match this type."
                      : "No events have been published to this project."}
                  </p>
                )}
                <nav className="actions" aria-label="Event pages">
                  <button
                    className="secondary"
                    disabled={!cursor}
                    onClick={() => setCursors(cursors.slice(0, -1))}
                  >
                    Previous
                  </button>
                  <span>Page {cursors.length + 1}</span>
                  <button
                    className="secondary"
                    disabled={!page.nextCursor}
                    onClick={() => {
                      if (page.nextCursor) setCursors([...cursors, page.nextCursor]);
                    }}
                  >
                    Next
                  </button>
                </nav>
              </>
            )}
          </QueryState>
        </>
      )}
    </section>
  );
}
function EventDetails({ projectId, eventId }: { projectId: string; eventId: string }) {
  const path = "/api/v1/projects/" + projectId + "/events/" + eventId;
  const prefix = [projectId, "events", "detail", eventId];
  const event = useQuery({
    queryKey: [...prefix, "payload"],
    queryFn: () => api<EventRow & { payload: unknown }>(path),
  });
  const deliveries = useQuery({
    queryKey: [...prefix, "deliveries"],
    queryFn: () => api<Delivery[]>(path + "/deliveries"),
    refetchInterval: 5000,
  });
  return (
    <div className="event-details">
      <QueryState query={event}>
        {(item) => (
          <>
            <h3>{item.eventType}</h3>
            <small>{item.id}</small>
            <details>
              <summary>Event payload</summary>
              <pre>{JSON.stringify(item.payload, null, 2)}</pre>
            </details>
          </>
        )}
      </QueryState>
      <h3>Endpoint deliveries</h3>
      <QueryState query={deliveries}>
        {(items) =>
          items.length ? (
            items.map((item) => (
              <DeliveryDetails key={item.id} item={item} projectId={projectId} />
            ))
          ) : (
            <p>This event has no deliveries.</p>
          )
        }
      </QueryState>
    </div>
  );
}
function DeliveryDetails({ item, projectId }: { item: Delivery; projectId: string }) {
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState("");
  return (
    <details className="delivery-detail">
      <summary>
        <Badge value={item.status} /> {item.webhook.url}
      </summary>
      <small>Delivery {item.id}</small>
      <p>Attempts in this run · {item.attempt}</p>
      {item.responseStatus !== null && <p>HTTP {item.responseStatus}</p>}
      {item.lastError && <p>{item.lastError}</p>}
      {item.nextRetryAt && (
        <p>Next retry · {new Date(item.nextRetryAt).toLocaleString()}</p>
      )}
      {item.deliveredAt && (
        <p>Delivered · {new Date(item.deliveredAt).toLocaleString()}</p>
      )}
      <h4>Attempt history</h4>
      {item.attempts.length ? (
        <ol>
          {[...item.attempts]
            .sort((a, b) => a.attemptedAt.localeCompare(b.attemptedAt))
            .map((a, i) => (
              <li key={i}>
                {new Date(a.attemptedAt).toLocaleString()} · Attempt {a.attempt} ·{" "}
                {a.responseStatus === null
                  ? "No HTTP response"
                  : "HTTP " + a.responseStatus}{" "}
                · {a.durationMs} ms {a.errorMessage && <p>{a.errorMessage}</p>}
              </li>
            ))}
        </ol>
      ) : (
        <p>No attempts recorded.</p>
      )}
      {(item.status === "DELIVERED" || item.status === "FAILED") && (
        <button className="secondary" onClick={() => setConfirm(true)}>
          Replay delivery
        </button>
      )}
      <p role="status">{notice}</p>
      {confirm && (
        <ActionForm
          title="Replay delivery?"
          submitLabel="Queue replay"
          close={() => setConfirm(false)}
          queryKey={[projectId, "events"]}
          save={async () => {
            await api(
              "/api/v1/projects/" + projectId + "/deliveries/" + item.id + "/replay",
              { method: "POST" },
            );
            setNotice(
              "Replay queued. Delivery status updates after the scheduler and worker run.",
            );
          }}
        >
          <p>
            Send this event to {item.webhook.url} again? The receiver may process it more
            than once.
          </p>
        </ActionForm>
      )}
    </details>
  );
}
