import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { ActionForm, Badge, QueryState, SecretDialog } from "./components/Management";

interface Endpoint {
  id: string;
  url: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
}
type Action = { type: "create" } | { type: "edit" | "delete"; endpoint: Endpoint };

export function Webhooks({ projectId }: { projectId: string }) {
  const path = "/api/v1/projects/" + projectId + "/webhooks";
  const queryKey = [projectId, "webhooks"];
  const list = useQuery({
    queryKey,
    queryFn: async () =>
      (await api<Endpoint[]>(path)).map(
        ({ id, url, description, isActive, createdAt }) => ({
          id,
          url,
          description,
          isActive,
          createdAt,
        }),
      ),
  });
  const [action, setAction] = useState<Action | null>(null);
  const [secret, setSecret] = useState("");
  const endpoint = action && action.type !== "create" ? action.endpoint : null;
  const removing = action?.type === "delete";
  return (
    <section className="panel management">
      <header>
        <h2>Webhooks</h2>
        <button className="primary" onClick={() => setAction({ type: "create" })}>
          Add endpoint
        </button>
      </header>
      <QueryState query={list}>
        {(items) =>
          items.length ? (
            items.map((item) => (
              <article className="resource" key={item.id}>
                <div>
                  <Badge value={item.isActive ? "Active" : "Paused"} />
                  <h3>{item.url}</h3>
                  {item.description && <p>{item.description}</p>}
                  <small>Created {new Date(item.createdAt).toLocaleString()}</small>
                </div>
                <div className="actions">
                  <button
                    className="secondary"
                    onClick={() => setAction({ type: "edit", endpoint: item })}
                  >
                    Edit
                  </button>
                  <button
                    className="secondary"
                    onClick={() => setAction({ type: "delete", endpoint: item })}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))
          ) : (
            <p>No endpoints yet. Add a receiver URL to start delivering events.</p>
          )
        }
      </QueryState>
      {action && (
        <ActionForm
          title={
            removing ? "Delete endpoint?" : endpoint ? "Edit endpoint" : "Add endpoint"
          }
          submitLabel={removing ? "Delete endpoint" : "Save endpoint"}
          close={() => setAction(null)}
          queryKey={queryKey}
          save={async (fields) => {
            if (removing && endpoint) {
              await api(path + "/" + endpoint.id, { method: "DELETE" });
              return;
            }
            const body = {
              url: String(fields.get("url")).trim(),
              description: String(fields.get("description")).trim(),
            };
            if (endpoint)
              await api(path + "/" + endpoint.id, {
                method: "PATCH",
                body: { ...body, isActive: fields.has("active") },
              });
            else {
              const created = await api<{ secret: string }>(path, {
                method: "POST",
                body,
              });
              setSecret(created.secret);
            }
          }}
        >
          {removing ? (
            <p>
              Deleting {endpoint?.url} also removes its deliveries and attempt history.
            </p>
          ) : (
            <>
              <label>
                Receiver URL
                <input
                  name="url"
                  type="url"
                  pattern="https?://.+"
                  required
                  maxLength={2048}
                  placeholder="https://example.com/webhook"
                  defaultValue={endpoint?.url}
                />
              </label>
              <label>
                Description
                <input
                  name="description"
                  maxLength={500}
                  defaultValue={endpoint?.description ?? ""}
                />
              </label>
              {endpoint && (
                <label>
                  <input
                    type="checkbox"
                    name="active"
                    defaultChecked={endpoint.isActive}
                  />{" "}
                  Active endpoint
                </label>
              )}
            </>
          )}
        </ActionForm>
      )}
      {secret && (
        <SecretDialog
          title="Webhook signing secret"
          value={secret}
          close={() => setSecret("")}
        />
      )}
    </section>
  );
}
