import {
  Button,
  Card,
  EmptyState,
  MetricCard,
  SectionHeading,
  StatusBadge,
} from "./components/ui";

const sections = [
  { id: "overview", label: "Overview" },
  { id: "holdings", label: "Portfolio" },
  { id: "analysis", label: "Analysis" },
  { id: "research", label: "Research" },
];

export function App() {
  return (
    <div className="preview-shell">
      <header className="topbar">
        <a className="brand" href="#overview" aria-label="Sembang preview home">
          <span className="brand-mark">S</span>
          <span>
            <strong>Sembang</strong>
            <small>Portfolio workspace</small>
          </span>
        </a>
        <span className="preview-status">UI migration preview</span>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <p className="eyebrow">WORKSPACE</p>
          <nav aria-label="Preview navigation">
            {sections.map((section, index) => (
              <a
                className={index === 0 ? "nav-link active" : "nav-link"}
                href={`#${section.id}`}
                key={section.id}
              >
                <span className="nav-index">{String(index + 1).padStart(2, "0")}</span>
                {section.label}
              </a>
            ))}
          </nav>
          <p className="sidebar-note">
            Isolated preview only. The live portfolio application is unchanged.
          </p>
        </aside>

        <main className="main-content" id="overview">
          <div className="page-heading">
            <div>
              <p className="eyebrow">PRIVATE PORTFOLIO ADVISOR</p>
              <h1>A clearer view of your portfolio.</h1>
              <p className="muted">
                A mobile-first interface foundation with reusable, accessible analyst components.
              </p>
            </div>
            <span className="status-pill">Design system preview</span>
          </div>

          <section className="intro-card" aria-labelledby="preview-title">
            <div className="intro-copy">
              <p className="eyebrow">WORKSTREAM B · DESIGN SYSTEM</p>
              <h2 id="preview-title">Clarity before decoration.</h2>
              <p>
                Consistent surfaces, restrained status colours, readable financial values and
                touch-friendly controls. No live portfolio data or actions are connected here.
              </p>
            </div>
            <div className="intro-mark" aria-hidden="true">S</div>
          </section>

          <section className="design-section" aria-labelledby="metrics-title">
            <SectionHeading
              eyebrow="01 / Data hierarchy"
              title="Metric cards"
              description="Numeric values use tabular figures and clear labels. Empty values stay explicit rather than becoming invented zeros."
            />
            <div className="design-metrics" id="metrics-title">
              <MetricCard label="Portfolio value" value="—" detail="Waiting for live data" />
              <MetricCard label="Available cash" value="—" detail="Shown in native currencies" />
              <MetricCard label="Unrealised P/L" value="—" detail="No sample figures" />
            </div>
          </section>

          <section className="design-section">
            <SectionHeading
              eyebrow="02 / Interaction language"
              title="Actions and status"
              description="Buttons have clear hierarchy. Status badges communicate state without relying on colour alone."
            />
            <div className="design-samples">
              <Card>
                <p className="sample-caption">Button variants</p>
                <div className="sample-stack">
                  <Button>Primary action</Button>
                  <Button variant="secondary">Secondary</Button>
                  <Button variant="quiet">Quiet action</Button>
                  <Button variant="danger">Destructive</Button>
                </div>
                <p className="sample-caption" style={{ marginTop: 22 }}>Status examples</p>
                <div className="sample-stack">
                  <StatusBadge tone="positive">Fresh</StatusBadge>
                  <StatusBadge tone="caution">Review</StatusBadge>
                  <StatusBadge tone="negative">Unavailable</StatusBadge>
                  <StatusBadge tone="info">Informational</StatusBadge>
                  <StatusBadge>Not assessed</StatusBadge>
                </div>
              </Card>
              <Card>
                <EmptyState
                  title="No live data connected"
                  description="This preview demonstrates the empty state used when a screen has no records to show."
                />
              </Card>
            </div>
          </section>

          <p className="footnote">
            Preview build only. Production continues to serve the current application from
            <code> public/</code>.
          </p>
        </main>
      </div>
    </div>
  );
}
