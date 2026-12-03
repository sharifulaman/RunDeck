import { useEffect, useRef, useState } from "react";
import type { Live } from "../App";
import { projectOf, type Project } from "../types";

type Props = {
  projects: Project[];
  selId: string | null;
  live: Live;
  onSelect: (id: string) => void;
  onToggle: (p: Project) => void;
  onRestart: (p: Project) => void;
  onTerminal: (id: string) => void;
  onAdd: () => void;
  onImport: () => void;
  onExport: () => void;
  onAppearance: () => void;
  onGit: () => void;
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
const Restart = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
    <path d="M21 3v5h-5" />
  </svg>
);
export const TermIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 17l6-6-6-6M12 19h8" />
  </svg>
);

/** The words and dot style for a project's main command. */
export function statusOf(p: Project, live: Live): { text: string; cls: "" | "on" | "warn" | "bad" } {
  if (live.running.has(p.id)) return { text: "Running", cls: "on" };
  if (live.restarting.has(p.id)) return { text: "Restarting…", cls: "warn" };
  if (p.id in live.crashed) {
    const code = live.crashed[p.id];
    return { text: code == null ? "Crashed" : `Crashed (${code})`, cls: "bad" };
  }
  return { text: "Stopped", cls: "" };
}

/** Error lines seen in all of a project's terminals. */
export function errorCount(p: Project, live: Live) {
  let n = 0;
  for (const [id, c] of Object.entries(live.errors)) if (projectOf(id) === p.id) n += c;
  return n;
}

function Menu({ onImport, onExport, onGit }: { onImport: () => void; onExport: () => void; onGit: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="menu-wrap" ref={ref}>
      <button type="button" className="btn icon" aria-label="More" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open && (
        <div className="menu" role="menu">
          <button type="button" role="menuitem" onClick={pick(onImport)}>Import projects…</button>
          <button type="button" role="menuitem" onClick={pick(onExport)}>Export projects…</button>
          <button type="button" role="menuitem" onClick={pick(onGit)}>Git &amp; SSH setup…</button>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ projects, selId, live, onSelect, onToggle, onRestart, onTerminal, onAdd, onImport, onExport, onAppearance, onGit }: Props) {
  return (
    <aside className="sidebar">
      <div className="side-head">
        <span className="eyebrow">Projects · {projects.length}</span>
        <div className="row tight">
          <button type="button" className="btn icon" aria-label="Appearance" title="Appearance: dark / light mode, colors" onClick={onAppearance}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-1.8a2 2 0 0 0-1.5 3.3A1.6 1.6 0 0 1 12 22z" />
              <circle cx="7.5" cy="10.5" r="1.2" fill="currentColor" stroke="none" />
              <circle cx="12" cy="7" r="1.2" fill="currentColor" stroke="none" />
              <circle cx="16.5" cy="10.5" r="1.2" fill="currentColor" stroke="none" />
            </svg>
          </button>
          <Menu onImport={onImport} onExport={onExport} onGit={onGit} />
          <button type="button" className="btn outline" onClick={onAdd}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add project
          </button>
        </div>
      </div>

      <div className="list">
        {projects.length === 0 && (
          <p className="muted empty-note">No projects yet. Add a folder and a command to get started.</p>
        )}
        {projects.map((p) => {
          const on = live.running.has(p.id);
          const busy = on || live.restarting.has(p.id);
          const st = statusOf(p, live);
          const errs = errorCount(p, live);
          return (
            <div key={p.id} className={"card" + (p.id === selId ? " selected" : "")}>
              <button type="button" className="card-main" onClick={() => onSelect(p.id)}>
                <span className="card-top">
                  <span className="card-name">
                    <b>{p.name}</b>
                    {p.lang && <span className="badge">{p.lang}</span>}
                    {errs > 0 && (
                      <span className="badge err" title={`${errs} error line${errs === 1 ? "" : "s"} in the output`}>
                        ⚠ {errs > 99 ? "99+" : errs}
                      </span>
                    )}
                  </span>
                  <span className={"status " + st.cls}>
                    <span className={"dot " + st.cls} />
                    {st.text}
                  </span>
                </span>
                <span className="path-row">
                  <span className="path mono">{p.dir}</span>
                  {p.port && (
                    <span className={"port mono" + (live.openPorts.has(p.port) ? " up" : "")} title={live.openPorts.has(p.port) ? "Listening" : "Nothing listening"}>
                      :{p.port}
                    </span>
                  )}
                </span>
              </button>
              <div className="card-actions">
                <code className="cmd">{p.cmd}</code>
                {on ? (
                  // Stop lives in the header of the detail view; the card restarts
                  <button type="button" className="btn run restart" title="Stop and start again" onClick={() => onRestart(p)}>
                    <Restart />
                    Restart
                  </button>
                ) : (
                  <button type="button" className={"btn run " + (busy ? "stop" : "go")} onClick={() => onToggle(p)}>
                    {busy ? <Stop /> : <Play />}
                    {busy ? "Stop" : "Run"}
                  </button>
                )}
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
