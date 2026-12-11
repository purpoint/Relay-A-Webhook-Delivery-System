import { lazy, Suspense, useEffect, useState } from "react";
import { Benchmark } from "./Benchmark";
const LiveDashboard = lazy(() => import("./LiveDashboard"));
type View = "benchmark" | "live";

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
                Workspace
              </a>
            </nav>
          )}
        </div>
      </header>
      <main className="shell page">
        {view === "benchmark" && <Benchmark />}
        {!benchmarkOnly && liveVisited && (
          <div hidden={view !== "live"}>
            <Suspense fallback={<p role="status">Opening workspace…</p>}>
              <LiveDashboard visible={view === "live"} />
            </Suspense>
          </div>
        )}
      </main>
    </>
  );
}
