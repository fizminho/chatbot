const sections = [
  { id: "overview", label: "Overview" },
  { id: "holdings", label: "Holdings" },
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
            This is an isolated shell. The live portfolio application is unchanged.
          </p>
        </aside>

        <main className="main-content" id="overview">
          <div className="page-heading">
            <div>
              <p className="eyebrow">PRIVATE PORTFOLIO ADVISOR</p>
              <h1>A clearer view of your portfolio.</h1>
              <p className="muted">
                A new interface foundation, built without changing live calculations or API behaviour.
              </p>
            </div>
            <span className="status-pill">Scaffold only</span>
          </div>

          <section className="intro-card" aria-labelledby="preview-title">
            <div className="intro-copy">
              <p className="eyebrow">WORKSTREAM B · FRONTEND FOUNDATION</p>
              <h2 id="preview-title">The next interface starts here.</h2>
              <p>
                This preview proves the React and Vite build path. It does not connect to
                portfolio data, submit mutations, or replace the existing application.
              </p>
            </div>
            <div className="intro-mark" aria-hidden="true">S</div>
          </section>

          <section className="preview-grid" aria-label="Migration stages">
            <article className="stage-card">
              <span className="stage-number">01</span>
              <h2>Design system</h2>
              <p>Shared responsive foundations, typography, spacing and accessible components.</p>
              <span className="stage-state">Planned next</span>
            </article>
            <article className="stage-card">
              <span className="stage-number">02</span>
              <h2>Feature migration</h2>
              <p>Move screens one at a time while preserving existing API contracts.</p>
              <span className="stage-state">Not started</span>
            </article>
            <article className="stage-card">
              <span className="stage-number">03</span>
              <h2>API adapter</h2>
              <p>Keep the Worker and D1 data model stable as the UI is replaced.</p>
              <span className="stage-state">Not started</span>
            </article>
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
