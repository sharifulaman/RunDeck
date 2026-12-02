import type { Project } from "../types";

type Props = {
  projects: Project[];
  selId: string | null;
  running: Set<string>;
  onSelect: (id: string) => void;
  onToggle: (p: Project) => void;
  onTerminal: (id: string) => void;
  onAdd: () => void;
};

const Play = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
  </svg>
);
const Stop = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" rx="2" />
  </svg>
);
export const TermIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 17l6-6-6-6M12 19h8" />
  </svg>
);

export function Sidebar({ projects, selId, running, onSelect, onToggle, onTerminal, onAdd }: Props) {
  return (
    <aside className="sidebar">
      <div className="side-head">
        <span className="eyebrow">Projects · {projects.length}</span>
        <button type="button" className="btn outline" onClick={onAdd}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          Add project
        </button>
      </div>

      <div className="list">
        {projects.length === 0 && (
          <p className="muted empty-note">No projects yet. Add a folder and a command to get started.</p>
        )}
        {projects.map((p) => {
          const on = running.has(p.id);
          return (
            <div key={p.id} className={"card" + (p.id === selId ? " selected" : "")}>
              <button type="button" className="card-main" onClick={() => onSelect(p.id)}>
                <span className="card-top">
                  <span className="card-name">
                    <b>{p.name}</b>
                    {p.lang && <span className="badge">{p.lang}</span>}
                  </span>
                  <span className="status">
                    <span className={"dot" + (on ? " on" : "")} />
                    {on ? "Running" : "Stopped"}
                  </span>
                </span>
                <span className="path mono">{p.dir}</span>
              </button>
              <div className="card-actions">
                <code className="cmd">{p.cmd}</code>
                <button type="button" className={"btn run " + (on ? "stop" : "go")} onClick={() => onToggle(p)}>
                  {on ? <Stop /> : <Play />}
                  {on ? "Stop" : "Run"}
                </button>
                <button type="button" className="btn icon" aria-label={`Show terminal for ${p.name}`} onClick={() => onTerminal(p.id)}>
                  <TermIcon />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
