import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ask, message, open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api } from "./api";
import { disposeTerm, getTerm, resetTerm, setErrorListener, writeBase64, writeNotice } from "./terminals";
import {
  taskRunId,
  type ExitPayload,
  type OutputPayload,
  type Project,
  type ReloadPayload,
  type RestartPayload,
  type Usage,
} from "./types";
import { Sidebar } from "./components/Sidebar";
import { Detail } from "./components/Detail";
import { AddModal } from "./components/AddModal";
import { AppearanceModal } from "./components/AppearanceModal";
import { GitModal } from "./components/GitModal";
import { applyAppearance, loadAppearance } from "./theme";

const POLL_MS = 2000;

/** Projects being restarted after a code change (their stop is expected, not news). */
const reloadingNow = new Set<string>();

/** Live state of every project, passed to the sidebar and detail views. */
export type Live = {
  running: Set<string>;
  restarting: Set<string>;
  crashed: Record<string, number | null>;
  started: Record<string, number>;
  errors: Record<string, number>;
  openPorts: Set<number>;
  usage: Record<string, Usage>;
};

function without<T>(rec: Record<string, T>, key: string) {
  if (!(key in rec)) return rec;
  const { [key]: _drop, ...rest } = rec;
  return rest;
}

function setHas(set: Set<string>, id: string, on: boolean) {
  if (set.has(id) === on) return set;
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [restarting, setRestarting] = useState<Set<string>>(new Set());
  const [crashed, setCrashed] = useState<Record<string, number | null>>({});
  const [started, setStarted] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, number>>({});
  const [openPorts, setOpenPorts] = useState<Set<number>>(new Set());
  const [usage, setUsage] = useState<Record<string, Usage>>({});
  const [showTerm, setShowTerm] = useState(true);
  /** which terminal tab each project shows: undefined = main command, n = extra command n */
  const [tab, setTab] = useState<Record<string, number | undefined>>({});
  const [modal, setModal] = useState<{ project?: Project } | null>(null);
  const [appearance, setAppearance] = useState(false);
  const [git, setGit] = useState(false);

  // "Same as Mac": follow the system when it switches between light and dark
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = () => {
      const a = loadAppearance();
      if (a.mode === "system") applyAppearance(a);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const setRun = useCallback((id: string, on: boolean) => setRunning((s) => setHas(s, id, on)), []);

  // load saved projects, and listen for output + exit events from Rust
  useEffect(() => {
    api.listProjects().then((list) => {
      setProjects(list);
      setSelId((cur) => cur ?? list[0]?.id ?? null);
    });
    api.runningIds().then((ids) => setRunning(new Set(ids)));
    api.restartingIds().then((ids) => setRestarting(new Set(ids)));
    setErrorListener((id, n) => setErrors((e) => ({ ...e, [id]: (e[id] ?? 0) + n })));

    let cancelled = false;
    const unlisten: Array<() => void> = [];
    const keep = (p: Promise<() => void>) => p.then((f) => (cancelled ? f() : unlisten.push(f)));

    keep(listen<OutputPayload>("pty-output", (e) => writeBase64(e.payload.id, e.payload.data)));
    keep(
      listen<ExitPayload>("project-exit", (e) => {
        const { id, code, by_user, restarting: again } = e.payload;
        setRun(id, false);
        setStarted((s) => without(s, id));
        setUsage((u) => without(u, id));
        if (reloadingNow.has(id)) return;
        if (again) {
          setRestarting((s) => setHas(s, id, true));
          writeNotice(id, `[crashed, exit code ${code ?? "unknown"} · restarting in 2 seconds — press Stop to cancel]`, "amber");
        } else if (by_user) {
          writeNotice(id, "[stopped]");
        } else if (code === 0) {
          writeNotice(id, "[process finished]");
        } else {
          writeNotice(id, `[process ended with exit code ${code ?? "unknown"}]`, "red");
          if (!id.includes("::")) setCrashed((c) => ({ ...c, [id]: code }));
        }
      }),
    );
    keep(
      listen<ReloadPayload>("project-reloading", (e) => {
        const { id, files } = e.payload;
        reloadingNow.add(id);
        setRestarting((s) => setHas(s, id, true));
        setCrashed((c) => without(c, id));
        setErrors((er) => without(er, id));
        const shown = files.slice(0, 3).join(", ") + (files.length > 3 ? ` and ${files.length - 3} more` : "");
        writeNotice(id, `↻ ${shown} changed — restarting…`, "amber");
      }),
    );
    keep(
      listen<RestartPayload>("project-note", (e) => {
        if (e.payload.error) writeNotice(e.payload.id, `Auto-reload is off for this run: ${e.payload.error}`, "amber");
      }),
    );
    keep(
      listen<RestartPayload>("project-restarted", (e) => {
        const { id, error } = e.payload;
        const wasReload = reloadingNow.delete(id);
        setRestarting((s) => setHas(s, id, false));
        if (error === "Stopped.") {
          writeNotice(id, "[stopped]");
          return;
        }
        if (error) {
          writeNotice(id, error, "red");
          setCrashed((c) => ({ ...c, [id]: null }));
          return;
        }
        setRun(id, true);
        setStarted((s) => ({ ...s, [id]: Date.now() }));
        writeNotice(id, wasReload ? "▶ Restarted with the new code" : "▶ Restarted");
      }),
    );
    return () => {
      cancelled = true;
      unlisten.forEach((f) => f());
    };
  }, [setRun]);

  // ports and CPU / memory, every couple of seconds
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const runningRef = useRef(running);
  runningRef.current = running;
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const ports = [...new Set(projectsRef.current.map((p) => p.port).filter((p): p is number => !!p))];
      const [open, use] = await Promise.all([
        ports.length ? api.portStatus(ports).catch(() => []) : Promise.resolve([]),
        runningRef.current.size ? api.stats().catch(() => ({})) : Promise.resolve({}),
      ]);
      if (stop) return;
      setOpenPorts((prev) => {
        const next = new Set(open);
        return next.size === prev.size && [...next].every((p) => prev.has(p)) ? prev : next;
      });
      setUsage(use);
    };
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  /** Start the main command (task undefined) or extra command `task`. */
  const startRun = async (p: Project, task?: number, skipPortCheck = false) => {
    const runId = task === undefined ? p.id : taskRunId(p.id, task);
    const label = task === undefined ? p.cmd : p.tasks[task].cmd;

    if (task === undefined && p.port && !skipPortCheck) {
      const busy = (await api.portStatus([p.port]).catch(() => [])).length > 0;
      if (busy) {
        const go = await ask(
          `Port ${p.port} is already in use, probably by another copy of "${p.name}" or another program. ` +
            `Starting now will likely fail with "address already in use".\n\nStart anyway?`,
          { title: "Port in use", kind: "warning", okLabel: "Start anyway", cancelLabel: "Cancel" },
        );
        if (!go) return;
      }
    }

    resetTerm(runId);
    const t = getTerm(runId);
    writeNotice(runId, `▶ Starting "${task === undefined ? p.name : p.tasks[task].name}"  (${label})`);
    setSelId(p.id);
    setShowTerm(true);
    setTab((s) => ({ ...s, [p.id]: task }));
    setErrors((e) => without(e, runId));
    if (task === undefined) setCrashed((c) => without(c, p.id));
    setRun(runId, true); // optimistic; the exit event (or an error below) corrects it
    setStarted((s) => ({ ...s, [runId]: Date.now() }));
    try {
      await api.startProject(p.id, t.term.cols || 100, t.term.rows || 30, task);
    } catch (err) {
      setRun(runId, false);
      setStarted((s) => without(s, runId));
      writeNotice(runId, String(err), "red");
    }
  };

  const toggleRun = async (p: Project, task?: number) => {
    const runId = task === undefined ? p.id : taskRunId(p.id, task);
    if (running.has(runId) || restarting.has(runId)) {
      try {
        await api.stopProject(runId);
        if (restarting.has(runId)) {
          setRestarting((s) => setHas(s, runId, false));
          writeNotice(runId, "[restart cancelled]");
        }
      } catch (err) {
        writeNotice(runId, String(err), "red");
      }
      return;
    }
    await startRun(p, task);
  };

  /** Stop the running project, wait until it has really ended, then start it again. */
  const restartRun = async (p: Project) => {
    try {
      await api.stopProject(p.id);
    } catch (err) {
      writeNotice(p.id, String(err), "red");
      return;
    }
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (!(await api.runningIds()).includes(p.id)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if ((await api.runningIds()).includes(p.id)) {
      writeNotice(p.id, "It did not stop in time, so it was not restarted.", "red");
      return;
    }
    // the port was in use by this very project a moment ago, so skip the "port in use" question
    await startRun(p, undefined, true);
  };

  const save = async (p: Project) => {
    const saved = await api.saveProject(p);
    setProjects((list) => (list.some((x) => x.id === saved.id) ? list.map((x) => (x.id === saved.id ? saved : x)) : [...list, saved]));
    setSelId(saved.id);
    setModal(null);
  };

  const remove = async (p: Project) => {
    const yes = await ask(`Remove "${p.name}" from the list? Your project files are not touched.`, {
      title: "Remove project",
      kind: "warning",
    });
    if (!yes) return;
    await api.removeProject(p.id);
    for (const id of [p.id, ...p.tasks.map((_, i) => taskRunId(p.id, i))]) {
      disposeTerm(id);
      setRun(id, false);
    }
    setProjects((list) => {
      const next = list.filter((x) => x.id !== p.id);
      setSelId((cur) => (cur === p.id ? next[0]?.id ?? null : cur));
      return next;
    });
  };

  const exportList = async () => {
    const path = await saveDialog({
      defaultPath: "rundeck-projects.json",
      filters: [{ name: "RunDeck projects", extensions: ["json"] }],
    });
    if (!path) return;
    try {
      await api.exportProjects(path);
      await message(`Saved ${projects.length} project${projects.length === 1 ? "" : "s"}.`, { title: "Export" });
    } catch (err) {
      await message(String(err), { title: "Export failed", kind: "error" });
    }
  };

  const importList = async () => {
    const path = await open({ multiple: false, filters: [{ name: "RunDeck projects", extensions: ["json"] }] });
    if (typeof path !== "string") return;
    try {
      const added = await api.importProjects(path);
      const list = await api.listProjects();
      setProjects(list);
      setSelId((cur) => cur ?? list[0]?.id ?? null);
      await message(
        added ? `Added ${added} project${added === 1 ? "" : "s"}.` : "Nothing new: every project in that file is already in your list.",
        { title: "Import" },
      );
    } catch (err) {
      await message(String(err), { title: "Import failed", kind: "error" });
    }
  };

  const live: Live = { running, restarting, crashed, started, errors, openPorts, usage };
  const current = projects.find((p) => p.id === selId) ?? null;

  return (
    <div className="app">
      <Sidebar
        projects={projects}
        selId={selId}
        live={live}
        onSelect={setSelId}
        onToggle={(p) => toggleRun(p)}
        onRestart={(p) => restartRun(p)}
        onTerminal={(id) => {
          setSelId(id);
          setShowTerm(true);
          setTab((s) => ({ ...s, [id]: undefined }));
        }}
        onAdd={() => setModal({})}
        onImport={importList}
        onExport={exportList}
        onAppearance={() => setAppearance(true)}
        onGit={() => setGit(true)}
      />
      {current ? (
        <Detail
          key={current.id}
          project={current}
          live={live}
          showTerm={showTerm}
          tab={tab[current.id]}
          onTab={(t) => setTab((s) => ({ ...s, [current.id]: t }))}
          onToggle={(task) => toggleRun(current, task)}
          onToggleTerm={() => setShowTerm((v) => !v)}
          onEdit={() => setModal({ project: current })}
          onDelete={() => remove(current)}
          onSeenErrors={(runId) => setErrors((e) => without(e, runId))}
        />
      ) : (
        <main className="detail empty">
          <h1>Welcome to RunDeck</h1>
          <p className="muted">Add a project once, then run it with one click, whatever language it is written in.</p>
          <div className="row">
            <button type="button" className="btn big go" onClick={() => setModal({})}>Add your first project</button>
            <button type="button" className="btn big" onClick={importList}>Import a list…</button>
            <button type="button" className="btn big" onClick={() => setGit(true)}>Set up Git &amp; SSH…</button>
          </div>
        </main>
      )}
      {modal && <AddModal project={modal.project} onCancel={() => setModal(null)} onSave={save} />}
      {appearance && <AppearanceModal onClose={() => setAppearance(false)} />}
      {git && <GitModal onClose={() => setGit(false)} />}
    </div>
  );
}
