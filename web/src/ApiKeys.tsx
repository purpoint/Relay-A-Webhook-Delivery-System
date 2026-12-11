import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { ActionForm, Badge, QueryState, SecretDialog } from "./components/Management";

interface Key {
  id: string;
  name: string;
  prefix: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
}
export function ApiKeys({ projectId }: { projectId: string }) {
  const path = "/api/v1/projects/" + projectId + "/api-keys";
  const queryKey = [projectId, "api-keys"];
  const list = useQuery({ queryKey, queryFn: () => api<Key[]>(path) });
  const [action, setAction] = useState<Key | "create" | null>(null);
  const [secret, setSecret] = useState("");
  return (
    <section className="panel management">
      <header>
        <h2>API keys</h2>
        <button className="primary" onClick={() => setAction("create")}>
          Create key
        </button>
      </header>
      <QueryState query={list}>
        {(items) =>
          items.length ? (
            items.map((item) => (
              <article className="resource" key={item.id}>
                <div>
                  <Badge value={item.revokedAt ? "Revoked" : "Active"} />
                  <h3>{item.name}</h3>
                  <code>{item.prefix}…</code>
                  <p>
                    Last used{" "}
                    {item.lastUsedAt
                      ? new Date(item.lastUsedAt).toLocaleString()
                      : "· never"}
                  </p>
                </div>
                {!item.revokedAt && (
                  <button className="secondary" onClick={() => setAction(item)}>
                    Revoke
                  </button>
                )}
              </article>
            ))
          ) : (
            <p>No API keys yet. Create a key to publish events to this project.</p>
          )
        }
      </QueryState>
      {action && (
        <ActionForm
          title={action === "create" ? "Create API key" : "Revoke API key?"}
          submitLabel={action === "create" ? "Create key" : "Revoke key"}
          close={() => setAction(null)}
          queryKey={queryKey}
          save={async (fields) => {
            if (action === "create") {
              const result = await api<{ plaintext: string }>(path, {
                method: "POST",
                body: { name: String(fields.get("name")).trim() },
              });
              setSecret(result.plaintext);
            } else await api(path + "/" + action.id, { method: "DELETE" });
          }}
        >
          {action === "create" ? (
            <label>
              Key name
              <input
                name="name"
                required
                pattern=".*\S.*"
                maxLength={100}
                placeholder="Production publisher"
              />
            </label>
          ) : (
            <p>Publishers using {action.name} will lose access immediately.</p>
          )}
        </ActionForm>
      )}
      {secret && (
        <SecretDialog title="New API key" value={secret} close={() => setSecret("")} />
      )}
    </section>
  );
}
