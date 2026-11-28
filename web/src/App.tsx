import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  createProject,
  listProjects,
  logout,
  me,
  tryRefresh,
  type Project,
  type User,
} from "./api";
import { Auth } from "./Auth";
import { Benchmark } from "./Benchmark";
import { Monitor } from "./Monitor";

type View = "benchmark" | "live";
type Phase = "restoring" | "signed-out" | "signed-in";
const benchmarkOnly = import.meta.env.VITE_BENCHMARK_ONLY === "true";
const hostedLiveUrl = import.meta.env.VITE_LIVE_MONITOR_URL;

function currentView(): View {
  return !benchmarkOnly && window.location.hash === "#live" ? "live" : "benchmark";
}

export function App() {
  const [view, setView] = useState(currentView);
  const [liveVisited, setLiveVisited] = useState(() => currentView() === "live");

  useEffect(() => {
    function onNavigation() {
      const next = currentView();
      setView(next);
      if (next === "live") setLiveVisited(true);
    }

    window.addEventListener("hashchange", onNavigation);
    return () => window.removeEventListener("hashchange", onNavigation);
  }, []);

  return (
    <>
      <header className="site-header">
        <div className="shell site-header-inner">
          <a className="brand" href="#benchmark">
            <span className="brand-mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            Relay
          </a>
          {benchmarkOnly ? (
            <nav className="site-nav" aria-label="Project">
              {hostedLiveUrl && <a href={hostedLiveUrl}>Live monitor</a>}
              <a href="https://github.com/purpoint/Relay-A-Webhook-Delivery-System">
                View on GitHub
              </a>
            </nav>
          ) : (
            <nav className="site-nav" aria-label="Dashboard">
              <a
                href="#benchmark"
                aria-current={view === "benchmark" ? "page" : undefined}
              >
                Benchmark
              </a>
              <a href="#live" aria-current={view === "live" ? "page" : undefined}>
                Live monitor
              </a>
            </nav>
          )}
        </div>
      </header>
      <main className="shell page">
        {view === "benchmark" && <Benchmark />}
        {!benchmarkOnly && liveVisited && (
          <div hidden={view !== "live"}>
            <LiveDashboard visible={view === "live"} />
          </div>
        )}
      </main>
    </>
  );
}

function LiveDashboard({ visible }: { visible: boolean }) {
  const [phase, setPhase] = useState<Phase>("restoring");
  const [user, setUser] = useState<User | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const restoreRequest = useRef<Promise<User | null> | null>(null);

  useEffect(() => {
    let active = true;

    // Share the restore across repeated effect setup so a rotating refresh
    // token is exchanged only once during this mount.
    restoreRequest.current ??= tryRefresh()
      .then((restored) => (restored ? me() : null))
      .catch(() => null);

    void restoreRequest.current.then((restoredUser) => {
      if (!active) return;
      setUser(restoredUser);
      setPhase(restoredUser ? "signed-in" : "signed-out");
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (phase !== "signed-in") return;
    let active = true;

    void listProjects()
      .then((found) => {
        if (!active) return;
        setProjects(found);
        setSelected((current) => current ?? found[0]?.id ?? null);
      })
      .catch(() => {
        if (active) setError("Could not load your projects.");
      });

    return () => {
      active = false;
    };
  }, [phase, loadAttempt]);

  async function signOut() {
    setSigningOut(true);
    setError(null);

    try {
      await logout();
      setUser(null);
      setProjects(null);
      setSelected(null);
      setPhase("signed-out");
    } catch {
      setError("Could not sign out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  const project = projects?.find((item) => item.id === selected);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="indicator online" /> Project workspace
          </div>
          <h1>Live monitor</h1>
          <p className="subtitle">
            Track delivery progress for your project and the shared Redis window.
          </p>
        </div>
        {user && (
          <div className="account">
            <span>{user.email}</span>
            <button
              className="secondary"
              type="button"
              disabled={signingOut}
              onClick={() => void signOut()}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        )}
      </div>

      {phase === "restoring" && (
        <p className="panel muted" role="status">
          Restoring your session…
        </p>
      )}
      {phase === "signed-out" && (
        <Auth
          onSignedIn={(signedIn) => {
            setUser(signedIn);
            setPhase("signed-in");
          }}
        />
      )}

      {error && (
        <div className="error" role="alert">
          {error}
          {!projects && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setError(null);
                setLoadAttempt((attempt) => attempt + 1);
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}

      {phase === "signed-in" && !projects && !error && (
        <p className="panel muted" role="status">
          Loading projects…
        </p>
      )}

      {projects?.length === 0 && (
        <NoProjects
          onCreated={(created) => {
            setProjects([created]);
            setSelected(created.id);
          }}
        />
      )}

      {project && (
        <>
          <div className="project-select">
            <label htmlFor="project">Project</label>
            <select
              id="project"
              value={project.id}
              onChange={(event) => setSelected(event.target.value)}
            >
              {projects?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          {visible && <Monitor key={project.id} project={project} />}
        </>
      )}
    </>
  );
}

function NoProjects({ onCreated }: { onCreated: (project: Project) => void }) {
  const [name, setName] = useState("My project");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      onCreated(await createProject(name.trim()));
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not create the project.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel auth-card" onSubmit={(event) => void submit(event)}>
      <h2>Create your first project</h2>
      <p className="muted">Choose a name to open its live monitor.</p>
      <label htmlFor="project-name">Project name</label>
      <input
        id="project-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary full" type="submit" disabled={busy || !name.trim()}>
        {busy ? "Creating…" : "Create project"}
      </button>
    </form>
  );
}
