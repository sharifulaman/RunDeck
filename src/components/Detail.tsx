import { useEffect, useState } from "react";
import { api } from "../api";
import type { Live } from "../App";
import { disposeTerm, hasTerm } from "../terminals";
import { taskRunId, type Project } from "../types";
import { ApiTester } from "./ApiTester";
import { TerminalPane } from "./TerminalPane";
import { statusOf, TermIcon } from "./Sidebar";

type Props = {
  project: Project;
  live: Live;
  showTerm: boolean;
  /** terminal tab: undefined = main command, n = extra command n */
  tab: number | undefined;
  onTab: (t: number | undefined) => void;
  onToggle: (task?: number) => void;
  onToggleTerm: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSeenErrors: (runId: string) => void;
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

function fmtMem(bytes: number) {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

const SmallPlay = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
  </svg>
);
const SmallStop = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" rx="2" />
  </svg>
);

export function Detail({ project: p, live, showTerm, tab, onTab, onToggle, onToggleTerm, onEdit, onDelete, onSeenErrors }: Props) {
  const st = statusOf(p, live);
  const busy = live.running.has(p.id) || live.restarting.has(p.id);
  const portUp = p.port ? live.openPorts.has(p.port) : false;

  // CPU / memory of everything this project is running (main + extra commands)
  const runIds = [p.id, ...p.tasks.map((_, i) => taskRunId(p.id, i))];
  const use = runIds.map((id) => live.usage[id]).filter(Boolean);
  const cpu = use.reduce((a, u) => a + u.cpu, 0);
  const mem = use.reduce((a, u) => a + u.mem, 0);
  const isDocker = /^\s*docker(-compose|\s)/.test(p.cmd);

  // tabs: main, plus every extra command that has been run in this session
  const safeTab = tab !== undefined && tab < p.tasks.length ? tab : undefined;
  const tabs = [
    { key: undefined as number | undefined, label: "Main", runId: p.id },
    ...p.tasks
      .map((t, i) => ({ key: i as number | undefined, label: t.name, runId: taskRunId(p.id, i) }))
      .filter((t) => live.running.has(t.runId) || hasTerm(t.runId) || t.key === safeTab),
  ];
  const [view, setView] = useState<"terminal" | "api">("terminal");
  const [, redraw] = useState(0);
  /** Close an extra command's tab: stop it if it runs, drop its terminal, go back to Main. */
  const closeTab = async (runId: string, key: number) => {
    try {
      if (live.running.has(runId)) {
        await api.stopProject(runId);
        const end = Date.now() + 10_000;
        while (Date.now() < end && (await api.runningIds()).includes(runId)) {
          await new Promise((r) => setTimeout(r, 100));
        }
        await new Promise((r) => setTimeout(r, 300)); // let its last exit message arrive first
      }
    } catch {
      /* closing the tab still works if the stop failed */
    }
    disposeTerm(runId);
    if (safeTab === key) onTab(undefined);
    redraw((n) => n + 1);
  };
  const active = tabs.find((t) => t.key === safeTab) ?? tabs[0];

  const onApi = view === "api";
  const tabStrip = (
    <div className="term-tabs" role="tablist">
      {tabs.map((t) => {
        const on = !onApi && t.runId === active.runId;
        const pick = () => {
          setView("terminal");
          onTab(t.key);
        };
        return (
          <div
            key={t.runId}
            role="tab"
            tabIndex={0}
            aria-selected={on}
            className={"term-tab" + (on ? " on" : "")}
            onClick={pick}
            onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && pick()}
          >
            {live.running.has(t.runId) && <span className="dot on" />}
            {t.label}
            {(live.errors[t.runId] ?? 0) > 0 && <span className="badge err">{live.errors[t.runId]}</span>}
            {t.key !== undefined && (
              <button
                type="button"
                className="tab-x"
                aria-label={`Close ${t.label} tab`}
                title="Close tab (stops it if it is running)"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(t.runId, t.key!);
                }}
              >
                ×
              </button>
            )}
          </div>
        );
      })}
      <span className="tab-gap" aria-hidden="true" />
      <div
        role="tab"
        tabIndex={0}
        aria-selected={onApi}
        className={"term-tab" + (onApi ? " on" : "")}
        onClick={() => setView("api")}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setView("api")}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M22 2 11 13" />
          <path d="M22 2 15 22l-4-9-9-4 20-7z" />
        </svg>
        API tester
      </div>
    </div>
  );

  return (
    <main className="detail">
      <div className="detail-head">
        <div className="titles">
          <div className="title-row">
            <h1>{p.name}</h1>
            {p.lang && <span className="badge big">{p.lang}</span>}
            <span className={"pill " + st.cls}>{st.text}</span>
            {p.watch && (
              <span className="pill watch" title="Saving a code file in this folder stops it and runs it again. Press Stop to pause this.">
                ↻ Auto-reload
              </span>
            )}
          </div>
          <span className="mono muted path-line">{p.dir}</span>
        </div>
        <div className="head-actions">
          {busy && (
            <button type="button" className="btn big stop" onClick={() => onToggle()}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="5" y="5" width="14" height="14" rx="2" />
              </svg>
              Stop
            </button>
          )}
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
        <div className="fact">
          <div className="eyebrow">Command</div>
          <div className="mono ellipsis" title={p.cmd}>{p.cmd}</div>
        </div>
        <div className="fact">
          <div className="eyebrow">Port</div>
          {p.port ? (
            <div className="port-fact">
              <span className="mono">
                <span className={"dot " + (portUp ? "on" : "")} /> {p.port} <span className="muted">· {portUp ? "listening" : "not listening"}</span>
              </span>
              <button type="button" className="btn tiny" onClick={() => api.openPort(p.port!)} disabled={!portUp} title={`Open http://localhost:${p.port}`}>
                Open ↗
              </button>
            </div>
          ) : (
            <div className="muted small">Not set · <button type="button" className="link" onClick={onEdit}>add one</button></div>
          )}
        </div>
        <div className="fact">
          <div className="eyebrow">Uptime</div>
          <div className="mono"><Uptime since={live.running.has(p.id) ? live.started[p.id] : undefined} /></div>
        </div>
        <div className="fact">
          <div className="eyebrow">CPU · Memory</div>
          <div className="mono" title={isDocker ? "Docker containers run inside Docker Desktop, so their usage is not counted here." : "Includes programs it started."}>
            {use.length ? `${cpu.toFixed(1)}% · ${fmtMem(mem)}` : "—"}
          </div>
        </div>
      </div>

      {p.tasks.length > 0 && (
        <div className="tasks">
          <span className="eyebrow">Commands</span>
          {p.tasks.map((t, i) => {
            const on = live.running.has(taskRunId(p.id, i));
            return (
              <button
                key={i}
                type="button"
                className={"task" + (on ? " on" : "")}
                title={t.cmd}
                onClick={() => onToggle(i)}
              >
                {on ? <SmallStop /> : <SmallPlay />}
                {t.name}
              </button>
            );
          })}
        </div>
      )}

      {onApi ? (
        <section className="terminal">
          <div className="terminal-bar">
            <div className="term-left">{tabStrip}</div>
          </div>
          <ApiTester key={p.id} project={p} running={live.running.has(p.id)} />
        </section>
      ) : showTerm ? (
        <TerminalPane
          key={active.runId}
          id={active.runId}
          name={active.key === undefined ? p.name : `${p.name} · ${active.label}`}
          running={live.running.has(active.runId)}
          errors={live.errors[active.runId] ?? 0}
          onSeenErrors={() => onSeenErrors(active.runId)}
          tabs={tabStrip}
        />
      ) : (
        <section className="hidden-note">
          <b>Terminal is hidden</b>
          <span>{busy ? `${p.name} keeps running in the background.` : `${p.name} is not running.`}</span>
        </section>
      )}
    </main>
  );
}
