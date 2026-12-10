import { useState } from "react";
import { Dashboard } from "./dashboard/Dashboard";
import { Analyser } from "./analyser/Analyser";
import { Opportunities } from "./opportunities/Opportunities";
import { NewsWorkspace } from "./news/NewsWorkspace";
import { ChatWorkspace } from "./chat/ChatWorkspace";
import { ActivityWorkspace } from "./activity/ActivityWorkspace";
import { CashWorkspace } from "./cash/CashWorkspace";
import { PerformanceWorkspace } from "./performance/PerformanceWorkspace";
import { DiagnosticsWorkspace } from "./diagnostics/DiagnosticsWorkspace";
import { HistoricalResearchWorkspace } from "./research/HistoricalResearchWorkspace";
import { HistoricalSimulationWorkspace } from "./research/HistoricalSimulationWorkspace";
import { PortfolioDataWorkspace } from "./data/PortfolioDataWorkspace";
import { PositionDetailWorkspace } from "./positions/PositionDetailWorkspace";
import { RiskEvidenceWorkspace } from "./risk/RiskEvidenceWorkspace";
import "./accessibility-parity.css";

const sections = [
  { id: "overview", label: "Portfolio" },
  { id: "analyser", label: "Analyser" },
  { id: "risk", label: "Risk & Data Quality" },
  { id: "opportunities", label: "Opportunities" },
  { id: "activity", label: "Activity" },
  { id: "cash", label: "Cash" },
  { id: "performance", label: "Performance" },
  { id: "news", label: "News" },
  { id: "chat", label: "AI Chat" },
  { id: "research", label: "Research" },
  { id: "simulation", label: "Simulation" },
  { id: "data", label: "Import / Backup" },
  { id: "diagnostics", label: "Diagnostics" },
];
export function App() {
  const [active, setActive] = useState("overview");
  const [selectedTicker, setSelectedTicker] = useState("");
  const activeSection = active === "position" ? "overview" : active;
  const openPosition = (ticker: string) => {
    setSelectedTicker(ticker);
    setActive("position");
  };
  const screen = active === "overview" ? <Dashboard onOpenPosition={openPosition} />
    : active === "position" ? <PositionDetailWorkspace ticker={selectedTicker} onBack={() => setActive("overview")} onOpenAnalyser={() => setActive("analyser")} />
    : active === "analyser" ? <Analyser />
    : active === "risk" ? <RiskEvidenceWorkspace onOpenPosition={openPosition} />
    : active === "opportunities" ? <Opportunities />
    : active === "activity" ? <ActivityWorkspace />
    : active === "cash" ? <CashWorkspace />
    : active === "performance" ? <PerformanceWorkspace />
    : active === "news" ? <NewsWorkspace />
    : active === "research" ? <HistoricalResearchWorkspace />
    : active === "simulation" ? <HistoricalSimulationWorkspace />
    : active === "data" ? <PortfolioDataWorkspace />
    : active === "diagnostics" ? <DiagnosticsWorkspace /> : <ChatWorkspace />;
  return <div className="preview-shell">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="topbar">
      <a className="brand" href="#overview" aria-label="Sembang dashboard home" onClick={() => setActive("overview")}>
        <span className="brand-mark">S</span><span><strong>Sembang</strong><small>Portfolio workspace</small></span>
      </a>
      <span className="preview-status">Portfolio advisor</span>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <p className="eyebrow">WORKSPACE</p>
        <nav aria-label="Main navigation">
          {sections.map((section, index) => <button type="button"
            className={"nav-link" + (activeSection === section.id ? " active" : "")}
            aria-current={activeSection === section.id ? "page" : undefined}
            key={section.id} onClick={() => setActive(section.id)}>
            <span className="nav-index">{String(index + 1).padStart(2, "0")}</span>{section.label}
          </button>)}
        </nav>
        <p className="sidebar-note">Portfolio overview, research and management.</p>
      </aside>
      <div className="main-content" id="main-content" tabIndex={-1}>{screen}</div>
    </div>
  </div>;
}
