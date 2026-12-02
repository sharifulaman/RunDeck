import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { PRESETS, type Project } from "../types";

type Props = {
  project?: Project;
  onCancel: () => void;
  onSave: (p: Project) => Promise<void>;
};

export function AddModal({ project, onCancel, onSave }: Props) {
  const editing = Boolean(project);
  const [lang, setLang] = useState(project?.lang || "Go");
  const [name, setName] = useState(project?.name ?? "");
  const [dir, setDir] = useState(project?.dir ?? "");
  const [cmd, setCmd] = useState(project?.cmd ?? "go run main.go");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pickFolder = async () => {
    const chosen = await open({ directory: true, multiple: false, defaultPath: dir || undefined });
    if (typeof chosen === "string") {
      setDir(chosen);
      if (!name.trim()) setName(chosen.split(/[\\/]/).filter(Boolean).pop() ?? "");
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !dir.trim() || !cmd.trim()) {
      setError("Name, folder and command are all required.");
      return;
    }
    setBusy(true);
    try {
      await onSave({ id: project?.id ?? "", name, lang, dir, cmd });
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
          <span className="label">Language (fills a starter command, you can edit it)</span>
          <div className="chips">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className={"chip" + (lang === p.label ? " on" : "")}
                onClick={() => {
                  setLang(p.label);
                  setCmd(p.cmd);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="f-name">Name</label>
          <input id="f-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="shop-api" autoFocus />
        </div>

        <div className="field">
          <label className="label" htmlFor="f-dir">Folder</label>
          <div className="row">
            <input id="f-dir" className="mono" value={dir} onChange={(e) => setDir(e.target.value)} placeholder="~/projects/shop/backend" />
            <button type="button" className="btn" onClick={pickFolder}>Browse…</button>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="f-cmd">Command</label>
          <input id="f-cmd" className="mono" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="go run main.go" />
        </div>

        {error && <div className="error" role="alert">{error}</div>}

        <div className="actions">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{editing ? "Save" : "Add project"}</button>
        </div>
      </form>
    </div>
  );
}
