import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ask } from "@tauri-apps/plugin-dialog";
import { api } from "./api";
import { disposeTerm, getTerm, writeBase64, writeNotice } from "./terminals";
import type { ExitPayload, OutputPayload, Project } from "./types";
import { Sidebar } from "./components/Sidebar";
import { Detail } from "./components/Detail";
import { AddModal } from "./components/AddModal";

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [started, setStarted] = useState<Record<string, number>>({});
  const [showTerm, setShowTerm] = useState(true);
  const [modal, setModal] = useState<{ project?: Project } | null>(null);

  const setRun = useCallback((id: string, on: boolean) => {
    setRunning((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  // load saved projects, and listen for output + exit events from Rust
  useEffect(() => {
    api.listProjects().then((list) => {
      setProjects(list);
      setSelId((cur) => cur ?? list[0]?.id ?? null);
    });
    api.runningIds().then((ids) => setRunning(new Set(ids)));

    let cancelled = false;
    const unlisten: Array<() => void> = [];
    const keep = (p: Promise<() => void>) => p.then((f) => (cancelled ? f() : unlisten.push(f)));

    keep(listen<OutputPayload>("pty-output", (e) => writeBase64(e.payload.id, e.payload.data)));
    keep(
      listen<ExitPayload>("project-exit", (e) => {
        const { id, code } = e.payload;
        setRun(id, false);
        setStarted((s) => {
          const { [id]: _drop, ...rest } = s;
          return rest;
        });
        writeNotice(id, code === 0 ? "[process finished]" : `[process stopped, exit code ${code ?? "unknown"}]`);
      }),
    );
    return () => {
      cancelled = true;
      unlisten.forEach((f) => f());
    };
  }, [setRun]);

  const toggle = async (p: Project) => {
    if (running.has(p.id)) {
      try {
        await api.stopProject(p.id);
      } catch (err) {
        writeNotice(p.id, String(err), "red");
      }
      return;
    }
    const t = getTerm(p.id);
    t.term.reset();
    writeNotice(p.id, `▶ Starting "${p.name}"  (${p.cmd})`);
    setSelId(p.id);
    setShowTerm(true);
    setRun(p.id, true); // optimistic; the exit event (or an error below) corrects it
    setStarted((s) => ({ ...s, [p.id]: Date.now() }));
    try {
      await api.startProject(p.id, t.term.cols || 100, t.term.rows || 30);
    } catch (err) {
      setRun(p.id, false);
      setStarted((s) => {
        const { [p.id]: _drop, ...rest } = s;
        return rest;
      });
      writeNotice(p.id, String(err), "red");
      setShowTerm(true);
    }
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
    disposeTerm(p.id);
    setRun(p.id, false);
    setProjects((list) => {
      const next = list.filter((x) => x.id !== p.id);
      setSelId((cur) => (cur === p.id ? next[0]?.id ?? null : cur));
      return next;
    });
  };

  const current = projects.find((p) => p.id === selId) ?? null;

  return (
    <div className="app">
      <Sidebar
        projects={projects}
        selId={selId}
        running={running}
        onSelect={setSelId}
        onToggle={toggle}
        onTerminal={(id) => {
          setSelId(id);
          setShowTerm(true);
        }}
        onAdd={() => setModal({})}
      />
      {current ? (
        <Detail
          key={current.id}
          project={current}
          running={running.has(current.id)}
          since={started[current.id]}
          showTerm={showTerm}
          onToggle={() => toggle(current)}
          onToggleTerm={() => setShowTerm((v) => !v)}
          onEdit={() => setModal({ project: current })}
          onDelete={() => remove(current)}
        />
      ) : (
        <main className="detail empty">
          <h1>Welcome to RunDeck</h1>
          <p className="muted">Add a project once, then run it with one click, whatever language it is written in.</p>
          <button type="button" className="btn big go" onClick={() => setModal({})}>Add your first project</button>
        </main>
      )}
      {modal && <AddModal project={modal.project} onCancel={() => setModal(null)} onSave={save} />}
    </div>
  );
}
