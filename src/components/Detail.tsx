import { useEffect, useState } from "react";
import type { Project } from "../types";
import { TerminalPane } from "./TerminalPane";
import { TermIcon } from "./Sidebar";

type Props = {
  project: Project;
  running: boolean;
  since?: number;
  showTerm: boolean;
  onToggle: () => void;
  onToggleTerm: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

function Uptime({ since }: { since?: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (!since) return <>—</>;
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return <>{pad(Math.floor(s / 3600))}:{pad(Math.floor((s % 3600) / 60))}:{pad(s % 60)}</>;
}

export function Detail({ project, running, since, showTerm, onToggle, onToggleTerm, onEdit, onDelete }: Props) {
  return (
    <main className="detail">
      <div className="detail-head">
        <div className="titles">
          <div className="title-row">
            <h1>{project.name}</h1>
            {project.lang && <span className="badge big">{project.lang}</span>}
            <span className={"pill" + (running ? " on" : "")}>{running ? "Running" : "Stopped"}</span>
          </div>
          <span className="mono muted path-line">{project.dir}</span>
        </div>
        <div className="head-actions">
          <button type="button" className={"btn big " + (running ? "stop" : "go")} onClick={onToggle}>
            {running ? "Stop" : "Run"}
          </button>
          <button type="button" className="btn big" onClick={onToggleTerm}>
            <TermIcon />
            {showTerm ? "Hide terminal" : "Show terminal"}
          </button>
          <span className="head-sep" aria-hidden="true" />
          <button type="button" className="foot-btn top" title="Edit project" onClick={onEdit}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
            Edit
          </button>
          <button type="button" className="foot-btn top danger" title="Remove from list" onClick={onDelete}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6M14 11v6" />
              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </svg>
            Delete
          </button>
        </div>
      </div>

      <div className="facts">
        <div className="fact"><div className="eyebrow">Command</div><div className="mono">{project.cmd}</div></div>
        <div className="fact"><div className="eyebrow">Folder</div><div className="mono ellipsis" title={project.dir}>{project.dir}</div></div>
        <div className="fact"><div className="eyebrow">Uptime</div><div className="mono"><Uptime since={running ? since : undefined} /></div></div>
      </div>

      {showTerm ? (
        <TerminalPane id={project.id} name={project.name} running={running} />
      ) : (
        <section className="hidden-note">
          <b>Terminal is hidden</b>
          <span>{running ? `${project.name} keeps running in the background.` : `${project.name} is not running.`}</span>
        </section>
      )}

    </main>
  );
}
