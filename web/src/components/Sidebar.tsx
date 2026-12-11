import { LayoutDashboard, Webhook, Activity, KeyRound, Zap } from "lucide-react";

export type DashboardPage = "overview" | "webhooks" | "deliveries" | "api-keys";

interface SidebarProps {
  activePage: DashboardPage;
  onNavigate: (page: DashboardPage) => void;
  projectName: string;
}

const navigation = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "webhooks", label: "Webhooks", icon: Webhook },
  { id: "deliveries", label: "Deliveries", icon: Activity },
  { id: "api-keys", label: "API Keys", icon: KeyRound },
] as const;

export function Sidebar({ activePage, onNavigate, projectName }: SidebarProps) {
  return (
    <aside className="relay-sidebar">
      <div className="sidebar-brand">
        <Zap size={24} />
        <span>Relay</span>
      </div>

      <div className="sidebar-project">
        <span>WORKSPACE</span>
        <strong>{projectName}</strong>
      </div>

      <div className="sidebar-label">MANAGEMENT</div>

      <nav className="sidebar-nav" aria-label="Workspace">
        {navigation.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={`sidebar-link ${activePage === id ? "active" : ""}`}
            aria-current={activePage === id ? "page" : undefined}
            onClick={() => onNavigate(id)}
          >
            <Icon size={19} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <span>Relay Platform</span>
        <small>Webhook Infrastructure</small>
      </div>
    </aside>
  );
}
