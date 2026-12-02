import { useEffect, useState } from "react";
import { api, type GitHost, type GitSetup, type HostTest } from "../api";

const HOSTS: { id: GitHost; name: string; color: string; path: string }[] = [
  {
    id: "github",
    name: "GitHub",
    color: "currentColor",
    path: "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
  },
  {
    id: "gitlab",
    name: "GitLab",
    color: "#FC6D26",
    path: "m23.6004 9.5927-.0337-.0862L20.3.9814a.851.851 0 0 0-.3362-.405.8748.8748 0 0 0-.9997.0539.8748.8748 0 0 0-.29.4399l-2.2055 6.748H7.5375l-2.2057-6.748a.8573.8573 0 0 0-.29-.4412.8748.8748 0 0 0-.9997-.0537.8585.8585 0 0 0-.3362.4049L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 0 0 2.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 0 0 1.2197 0l1.4995-1.1321 2.4619-1.8633 5.006-3.7489.0125-.01a6.0682 6.0682 0 0 0 2.0094-7.003z",
  },
  {
    id: "bitbucket",
    name: "Bitbucket",
    color: "#2684FF",
    path: "M.778 1.213a.768.768 0 00-.768.892l3.263 19.81c.084.5.515.868 1.022.873H19.95a.772.772 0 00.77-.646l3.27-20.03a.768.768 0 00-.768-.891zM14.52 15.53H9.522L8.17 8.466h7.561z",
  },
];

const HostIcon = ({ h }: { h: (typeof HOSTS)[number] }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill={h.color} aria-hidden="true">
    <path d={h.path} />
  </svg>
);

type Note = { ok: boolean; text: string } | null;

export function GitModal({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<GitSetup | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "key" | GitHost>("");
  const [idNote, setIdNote] = useState<Note>(null);
  const [keyNote, setKeyNote] = useState<Note>(null);
  const [tests, setTests] = useState<Partial<Record<GitHost, HostTest>>>({});

  useEffect(() => {
    api.gitSetupInfo().then((i) => {
      setInfo(i);
      setName(i.name);
      setEmail(i.email);
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const saveIdentity = async () => {
    setBusy("save");
    setIdNote(null);
    try {
      await api.gitSetIdentity(name, email);
      setInfo((i) => i && { ...i, name: name.trim(), email: email.trim() });
      setIdNote({ ok: true, text: "Saved. New commits will use this name and email." });
    } catch (err) {
      setIdNote({ ok: false, text: String(err) });
    } finally {
      setBusy("");
    }
  };

  const makeKey = async () => {
    setBusy("key");
    setKeyNote(null);
    try {
      const key = await api.sshGenerateKey(email);
      setInfo((i) => i && { ...i, key });
      setKeyNote({ ok: true, text: "Key made. Copy it and add it on GitHub, GitLab or Bitbucket." });
    } catch (err) {
      setKeyNote({ ok: false, text: String(err) });
    } finally {
      setBusy("");
    }
  };

  const copyKey = async () => {
    if (!info?.key) return;
    try {
      await navigator.clipboard.writeText(info.key.public);
      setKeyNote({ ok: true, text: "Copied. Paste it into the \"Key\" box on the site." });
    } catch {
      setKeyNote({ ok: false, text: "Could not copy. Select the key text and copy it by hand." });
    }
  };

  const runTest = async (id: GitHost) => {
    setBusy(id);
    setTests((t) => ({ ...t, [id]: undefined }));
    try {
      const r = await api.sshTestHost(id);
      setTests((t) => ({ ...t, [id]: r }));
    } catch (err) {
      setTests((t) => ({ ...t, [id]: { ok: false, message: String(err) } }));
    } finally {
      setBusy("");
    }
  };

  const changed = !!info && (name.trim() !== info.name || email.trim() !== info.email);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Git and SSH setup">
        <h2>Git &amp; SSH setup</h2>

        {!info && <p className="muted">Checking…</p>}

        {info && !info.git && (
          <p className="git-note bad">
            Git was not found. Install it from https://git-scm.com, then open this window again.
          </p>
        )}

        {info && info.git && (
          <>
            <section className="git-sec">
              <h3>1. Who you are</h3>
              <p className="muted small">Saved in your global Git config and put on every commit you make.</p>
              <div className="field">
                <label className="label" htmlFor="git-name">Name</label>
                <input id="git-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your Name" />
              </div>
              <div className="field">
                <label className="label" htmlFor="git-email">Email</label>
                <input id="git-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              </div>
              <div className="row">
                <button type="button" className="btn primary" disabled={!changed || busy !== ""} onClick={saveIdentity}>
                  {busy === "save" ? "Saving…" : "Save"}
                </button>
                {idNote && <span className={"git-note " + (idNote.ok ? "ok" : "bad")}>{idNote.text}</span>}
              </div>
            </section>

            <section className="git-sec">
              <h3>2. SSH key</h3>
              {info.key ? (
                <>
                  <p className="muted small">
                    Found <span className="mono">{info.key.path}</span>
                  </p>
                  <div className="field">
                    <textarea
                      className="git-key mono"
                      readOnly
                      value={info.key.public}
                      onFocus={(e) => e.target.select()}
                      rows={4}
                      aria-label="Public SSH key"
                    />
                  </div>
                  <div className="row key-actions">
                    <button type="button" className="btn primary" onClick={copyKey}>Copy key</button>
                    {HOSTS.map((h) => (
                      <button key={h.id} type="button" className="btn" title={`Open the SSH keys page on ${h.name}`} onClick={() => api.openSshKeysPage(h.id)}>
                        <HostIcon h={h} />
                        {h.name}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p className="muted small">
                    No SSH key yet. RunDeck can make one (<span className="mono">~/.ssh/id_ed25519</span>, no passphrase)
                    labelled with the email above.
                  </p>
                  <div className="row">
                    <button type="button" className="btn primary" disabled={busy !== ""} onClick={makeKey}>
                      {busy === "key" ? "Making key…" : "Make SSH key"}
                    </button>
                  </div>
                </>
              )}
              {keyNote && <span className={"git-note " + (keyNote.ok ? "ok" : "bad")}>{keyNote.text}</span>}
            </section>

            <section className="git-sec">
              <h3>3. Check the connection</h3>
              <div className="host-tests">
                {HOSTS.map((h) => {
                  const t = tests[h.id];
                  return (
                    <div key={h.id} className="host-test">
                      <button type="button" className="btn" disabled={!info.key || busy !== ""} onClick={() => runTest(h.id)}>
                        <HostIcon h={h} />
                        {busy === h.id ? "Connecting…" : `Test ${h.name}`}
                      </button>
                      {t && <span className={"git-note " + (t.ok ? "ok" : "bad")}>{t.ok ? "✓ " : ""}{t.message}</span>}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        <div className="actions">
          <button type="button" className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
