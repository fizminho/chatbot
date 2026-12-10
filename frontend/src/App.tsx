import { Dashboard } from "./dashboard/Dashboard";

const sections = [
  { id: "overview", label: "Overview" },
  { id: "wallets", label: "Wallets" },
  { id: "holdings", label: "Holdings" },
];

export function App() {
  return (
    <div className="preview-shell">
      <header className="topbar">
        <a className="brand" href="#overview" aria-label="Sembang dashboard home">
          <span className="brand-mark">S</span>
          <span><strong>Sembang</strong><small>Portfolio workspace</small></span>
        </a>
        <span className="preview-status">React migration preview</span>
      </header>
      <div className="workspace">
        <aside className="sidebar">
          <p className="eyebrow">WORKSPACE</p>
          <nav aria-label="Dashboard navigation">
            {sections.map((section, index) => (
              <a className="nav-link" href={`#${section.id}`} key={section.id}>
                <span className="nav-index">{String(index + 1).padStart(2, "0")}</span>
                {section.label}
              </a>
            ))}
          </nav>
          <p className="sidebar-note">Read-only React migration preview. Existing production screens remain unchanged.</p>
        </aside>
        <div className="main-content" id="overview"><Dashboard /></div>
      </div>
    </div>
  );
}
