import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";

export function QueryState<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.isError)
    return (
      <div className="error" role="alert">
        {query.error.message}{" "}
        <button className="secondary" onClick={() => void query.refetch()}>
          Try again
        </button>
      </div>
    );
  if (query.data === undefined) return <p role="status">Loading…</p>;
  return <>{children(query.data)}</>;
}

export function Dialog({
  title,
  children,
  close,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

export function ActionForm({
  title,
  submitLabel,
  close,
  save,
  children,
  queryKey,
}: {
  title: string;
  submitLabel: string;
  close: () => void;
  save: (fields: FormData) => Promise<void>;
  children: ReactNode;
  queryKey: readonly unknown[];
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await save(fields);
      void client.invalidateQueries({ queryKey });
      close();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed");
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} close={close} busy={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>{children}</fieldset>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button className="secondary" disabled={busy} type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Working…" : submitLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function SecretDialog({
  title,
  value,
  close,
}: {
  title: string;
  value: string;
  close: () => void;
}) {
  const [message, setMessage] = useState("");
  return (
    <Dialog title={title} close={close}>
      <p>Save this value in your secret manager before closing.</p>
      <input
        aria-label={title}
        readOnly
        value={value}
        onFocus={(e) => e.target.select()}
      />
      <div className="actions">
        <button
          className="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setMessage("Copied");
            } catch {
              setMessage("Select and copy the value manually.");
            }
          }}
        >
          Copy
        </button>
        <button className="primary" onClick={close}>
          Done
        </button>
      </div>
      <p role="status">{message}</p>
    </Dialog>
  );
}

export function Badge({ value }: { value: string }) {
  return (
    <span className={"status-badge " + value.toLowerCase()}>
      {value.toLowerCase().replaceAll("_", " ")}
    </span>
  );
}
