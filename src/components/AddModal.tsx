import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { emptyProject, PRESETS, type Project, type Task } from "../types";

type Props = {
  project?: Project;
  onCancel: () => void;
  onSave: (p: Project) => Promise<void>;
};

export function AddModal({ project, onCancel, onSave }: Props) {
  const editing = Boolean(project);
  const [p, setP] = useState<Project>(() => ({ ...emptyProject(), ...project }));
  const [portText, setPortText] = useState(project?.port ? String(project.port) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const set = <K extends keyof Project>(k: K, v: Project[K]) => setP((cur) => ({ ...cur, [k]: v }));
  const setTask = (i: number, t: Partial<Task>) =>
    setP((cur) => ({ ...cur, tasks: cur.tasks.map((x, j) => (j === i ? { ...x, ...t } : x)) }));

  /** Look at the folder's files and fill in what we can. `overwrite` replaces the command. */
  const detect = async (dir: string, overwrite: boolean) => {
    if (!dir.trim()) return;
    const d = await api.detectProject(dir).catch(() => null);
    if (!d) {
      setNote(overwrite ? "Could not tell what this project is. Pick a language below or type the command." : "");
      return;
    }
    setP((cur) => ({
      ...cur,
      lang: overwrite || !cur.cmd ? d.lang : cur.lang,
      cmd: overwrite || !cur.cmd ? d.cmd : cur.cmd,
      tasks: cur.tasks.length ? cur.tasks : d.tasks,
    }));
    if (d.port) setPortText((cur) => cur || String(d.port));
    const extras = d.tasks.length ? ` and ${d.tasks.length} extra command${d.tasks.length === 1 ? "" : "s"}` : "";
    setNote(`Detected ${d.lang}: filled in the command${d.port ? ", port" : ""}${extras}. Change anything you like.`);
  };

  const pickFolder = async () => {
    const chosen = await open({ directory: true, multiple: false, defaultPath: p.dir || undefined });
    if (typeof chosen !== "string") return;
    set("dir", chosen);
    if (!p.name.trim()) set("name", chosen.split(/[\\/]/).filter(Boolean).pop() ?? "");
    await detect(chosen, !editing);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p.name.trim() || !p.dir.trim() || !p.cmd.trim()) {
      setError("Name, folder and command are all required.");
      return;
    }
    let port: number | null = null;
    if (portText.trim()) {
      port = Number(portText);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        setError("The port must be a number from 1 to 65535.");
        return;
      }
    }
    setBusy(true);
    try {
      await onSave({ ...p, port, tasks: p.tasks.filter((t) => t.cmd.trim()) });
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <form className="modal" role="dialog" aria-label={editing ? "Edit project" : "Add project"} onSubmit={submit}>
        <h2>{editing ? "Edit project" : "Add project"}</h2>

        <div className="field">
          <label className="label" htmlFor="f-dir">Folder</label>
          <div className="row">
            <input id="f-dir" className="mono" value={p.dir} onChange={(e) => set("dir", e.target.value)} placeholder="~/projects/shop/backend" />
            <button type="button" className="btn" onClick={pickFolder}>Browse…</button>
            <button type="button" className="btn" onClick={() => detect(p.dir, true)} disabled={!p.dir.trim()} title="Fill in the command from the files in this folder">
              Detect
            </button>
          </div>
          {note && <span className="hint">{note}</span>}
        </div>

        <div className="field">
          <label className="label" htmlFor="f-name">Name</label>
          <input id="f-name" value={p.name} onChange={(e) => set("name", e.target.value)} placeholder="shop-api" autoFocus />
        </div>

        <div className="field">
          <span className="label">Language (fills a starter command, you can edit it)</span>
          <div className="chips">
            {PRESETS.map((x) => (
              <button
                key={x.label}
                type="button"
                className={"chip" + (p.lang === x.label ? " on" : "")}
                onClick={() => setP((cur) => ({ ...cur, lang: x.label, cmd: x.cmd }))}
              >
                {x.label}
              </button>
            ))}
          </div>
        </div>

        <div className="two">
          <div className="field grow">
            <label className="label" htmlFor="f-cmd">Command</label>
            <input id="f-cmd" className="mono" value={p.cmd} onChange={(e) => set("cmd", e.target.value)} placeholder="go run main.go" />
          </div>
          <div className="field port-field">
            <label className="label" htmlFor="f-port">Port</label>
            <input id="f-port" className="mono" inputMode="numeric" value={portText} onChange={(e) => setPortText(e.target.value.replace(/[^\d]/g, ""))} placeholder="8080" />
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="f-env">Environment variables</label>
          <textarea
            id="f-env"
            className="mono"
            rows={3}
            value={p.env}
            onChange={(e) => set("env", e.target.value)}
            placeholder={"PORT=8080\nDATABASE_URL=postgres://localhost/shop"}
            spellCheck={false}
          />
          <label className="check">
            <input type="checkbox" checked={p.dotenv} onChange={(e) => set("dotenv", e.target.checked)} />
            Also load <code>.env</code> from the folder (the lines above win)
          </label>
        </div>

        <div className="field">
          <span className="label">Extra commands (buttons like Test, Build, Migrate)</span>
          {p.tasks.map((t, i) => (
            <div className="row" key={i}>
              <input className="task-name" value={t.name} onChange={(e) => setTask(i, { name: e.target.value })} placeholder="Test" aria-label="Button name" />
              <input className="mono" value={t.cmd} onChange={(e) => setTask(i, { cmd: e.target.value })} placeholder="go test ./..." aria-label="Command" />
              <button
                type="button"
                className="btn icon"
                aria-label={`Remove ${t.name || "command"}`}
                onClick={() => setP((cur) => ({ ...cur, tasks: cur.tasks.filter((_, j) => j !== i) }))}
              >
                ✕
              </button>
            </div>
          ))}
          <button type="button" className="link left" onClick={() => setP((cur) => ({ ...cur, tasks: [...cur.tasks, { name: "", cmd: "" }] }))}>
            + Add a command
          </button>
        </div>

        <div className="field">
          <label className="check">
            <input type="checkbox" checked={p.watch} onChange={(e) => set("watch", e.target.checked)} />
            Auto-reload: stop and run again when I save a code file
          </label>
          {p.watch && (
            <>
              <input
                className="mono"
                value={p.watchIgnore}
                onChange={(e) => set("watchIgnore", e.target.value)}
                placeholder="Also ignore, e.g.  uploads, *.csv, data/cache"
                aria-label="Also ignore these files or folders"
              />
              <span className="small-note">
                Already ignored: .git, node_modules, target, dist, build, vendor, venv, logs, tmp, *.log, *.db and similar.
              </span>
            </>
          )}
        </div>

        <label className="check">
          <input type="checkbox" checked={p.autoRestart} onChange={(e) => set("autoRestart", e.target.checked)} />
          Restart automatically if it crashes (up to 5 times a minute)
        </label>

        {error && <div className="error" role="alert">{error}</div>}

        <div className="actions">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{editing ? "Save" : "Add project"}</button>
        </div>
      </form>
    </div>
  );
}
