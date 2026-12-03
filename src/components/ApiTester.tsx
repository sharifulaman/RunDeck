import { useEffect, useRef, useState } from "react";
import { api, type ApiResult, type RouteInfo } from "../api";
import type { Project } from "../types";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
const NO_BODY = ["GET", "HEAD"];

type Saved = { method: string; url: string; headers: string; body: string };
type Form = Saved & { saved: Saved[] };

const keyOf = (id: string) => `rundeck-api-${id}`;

function load(p: Project): Form {
  const fresh: Form = {
    method: "GET",
    url: `http://localhost:${p.port ?? 8080}/`,
    headers: "",
    body: "",
    saved: [],
  };
  try {
    return { ...fresh, ...JSON.parse(localStorage.getItem(keyOf(p.id)) ?? "{}") };
  } catch {
    return fresh;
  }
}

/** "Name: value" per line; blank lines and lines starting with # are ignored. */
export function parseHeaders(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf(":");
    out.push(i < 0 ? [line, ""] : [line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return out;
}

function pretty(text: string): string | null {
  const t = text.trim();
  if (!t || !(t.startsWith("{") || t.startsWith("["))) return null;
  try {
    return JSON.stringify(JSON.parse(t), null, 2);
  } catch {
    return null;
  }
}

const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

const labelOf = (s: Saved) => {
  let path = s.url;
  try {
    const u = new URL(s.url);
    path = u.pathname + u.search;
  } catch {
    /* show the address as typed */
  }
  return `${s.method} ${path}`;
};

export function ApiTester({ project: p, running }: { project: Project; running: boolean }) {
  const [form, setForm] = useState<Form>(() => load(p));
  const [reqTab, setReqTab] = useState<"headers" | "body">("headers");
  const [resTab, setResTab] = useState<"body" | "headers">("body");
  const [raw, setRaw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ApiResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const seq = useRef(0);

  // endpoints found by reading the project's code
  const [routes, setRoutes] = useState<RouteInfo[] | null>(null); // null = still looking
  const [scanError, setScanError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [listOpen, setListOpen] = useState(() => localStorage.getItem("rundeck-api-list") !== "0");
  const base = `http://localhost:${p.port ?? 8080}`;

  const scan = () => {
    setRoutes(null);
    setScanError(null);
    api
      .scanRoutes(p.dir)
      .then(setRoutes)
      .catch((e) => {
        setScanError(String(e));
        setRoutes([]);
      });
  };
  useEffect(scan, [p.dir]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleList = () =>
    setListOpen((v) => {
      try {
        localStorage.setItem("rundeck-api-list", v ? "0" : "1");
      } catch {
        /* remembered only when storage works */
      }
      return !v;
    });

  /** Fill the request from a found endpoint, with the example body found in the code. */
  const pick = (r: RouteInfo) =>
    setForm((f) => {
      const writes = !NO_BODY.includes(r.method) && r.method !== "DELETE";
      return { ...f, method: r.method, url: base + r.path, body: r.body ?? (writes && !f.body.trim() ? "{}" : f.body) };
    });
  const SUGGESTED_HEADERS = ["Content-Type: application/json", "Authorization: Bearer ", "Accept: application/json"];
  const hasHeader = (line: string) => parseHeaders(form.headers).some(([n]) => n.toLowerCase() === line.split(":")[0].toLowerCase());
  const addHeader = (line: string) => {
    if (hasHeader(line)) return;
    const cur = form.headers.replace(/\s+$/, "");
    set("headers", (cur ? cur + "\n" : "") + line);
  };
  const formatBody = () => {
    const nice = pretty(form.body);
    if (nice) set("body", nice);
  };
  const visible = (routes ?? []).filter((r) => (r.method + " " + r.path).toLowerCase().includes(filter.trim().toLowerCase()));

  useEffect(() => {
    try {
      localStorage.setItem(keyOf(p.id), JSON.stringify(form));
    } catch {
      /* storage can be full or blocked; the tester still works */
    }
  }, [p.id, form]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const hasBody = !NO_BODY.includes(form.method);

  const send = async () => {
    const mine = ++seq.current;
    setBusy(true);
    setError(null);
    const headers = parseHeaders(form.headers);
    const body = hasBody ? form.body : "";
    // JSON body and no Content-Type given: say it is JSON, like Postman does
    if (body.trim() && /^[[{]/.test(body.trim()) && !headers.some(([n]) => n.toLowerCase() === "content-type")) {
      headers.push(["Content-Type", "application/json"]);
    }
    try {
      const r = await api.sendRequest({ method: form.method, url: form.url, headers, body: body || null });
      if (mine !== seq.current) return;
      setResult(r);
      setResTab("body");
    } catch (e) {
      if (mine !== seq.current) return;
      setResult(null);
      setError(String(e));
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  };

  const save = () => {
    const entry: Saved = { method: form.method, url: form.url, headers: form.headers, body: form.body };
    const rest = form.saved.filter((s) => labelOf(s) !== labelOf(entry));
    set("saved", [entry, ...rest].slice(0, 30));
  };

  const shown = result ? (raw ? result.body : pretty(result.body) ?? result.body) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard can be blocked */
    }
  };
  const tone = !result ? "" : result.status < 300 ? "ok" : result.status < 400 ? "mid" : "bad";

  return (
    <section className="apit">
      {listOpen && (
        <aside className="apit-routes" aria-label="Endpoints found in the code">
          <div className="rt-head">
            <b>Endpoints{routes ? ` · ${routes.length}` : ""}</b>
            <button type="button" className="tool" title="Look through the code again" onClick={scan} disabled={routes === null}>
              ↻ Rescan
            </button>
          </div>
          <input
            className="rt-filter"
            aria-label="Filter endpoints"
            placeholder="Filter, for example users"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="rt-list">
            {routes === null ? (
              <p className="apit-empty">Reading the code…</p>
            ) : scanError ? (
              <p className="apit-error">{scanError}</p>
            ) : routes.length === 0 ? (
              <p className="apit-empty">No routes found in the code. Type the address yourself.</p>
            ) : visible.length === 0 ? (
              <p className="apit-empty">Nothing matches “{filter}”.</p>
            ) : (
              visible.map((r) => (
                <button
                  key={r.method + r.path}
                  type="button"
                  className={"rt-item" + (form.method === r.method && form.url === base + r.path ? " on" : "")}
                  title={`${r.file}:${r.line}`}
                  onClick={() => pick(r)}
                >
                  <b className={"m-" + r.method.toLowerCase()}>{r.method}</b>
                  <span>{r.path}</span>
                </button>
              ))
            )}
          </div>
          <p className="rt-note">Found by reading your code. A route mounted under a prefix in another file may need it added.</p>
        </aside>
      )}
      <div className="apit-main">
      <form
        className="apit-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) send();
        }}
      >
        <select aria-label="Method" value={form.method} onChange={(e) => set("method", e.target.value)}>
          {METHODS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <input
          className="mono"
          aria-label="Address"
          placeholder="http://localhost:3000/api/…"
          list={"routes-" + p.id}
          spellCheck={false}
          value={form.url}
          onChange={(e) => set("url", e.target.value)}
        />
        <button type="submit" className="btn go" disabled={busy || !form.url.trim()}>
          {busy ? "Sending…" : "Send"}
        </button>
        <button type="button" className="btn" title="Keep this request in the list below" onClick={save} disabled={!form.url.trim()}>
          Save
        </button>
        <button type="button" className={"btn" + (listOpen ? " pressed" : "")} aria-pressed={listOpen} title="Show or hide the endpoints found in the code" onClick={toggleList}>
          Endpoints
        </button>
        <datalist id={"routes-" + p.id}>
          {(routes ?? []).slice(0, 200).map((r) => (
            <option key={r.method + r.path} value={base + r.path} label={r.method} />
          ))}
        </datalist>
      </form>

      {!running && (
        <p className="apit-note">
          {p.name} is not running. Press <b>Run</b> first, or the request will be refused.
        </p>
      )}

      {form.saved.length > 0 && (
        <div className="apit-saved" aria-label="Saved requests">
          {form.saved.map((s, i) => (
            <span key={labelOf(s) + i} className="chip">
              <button
                type="button"
                className="chip-main"
                title={s.url}
                onClick={() => setForm((f) => ({ ...f, method: s.method, url: s.url, headers: s.headers, body: s.body }))}
              >
                <b className={"m-" + s.method.toLowerCase()}>{s.method}</b> {labelOf(s).slice(s.method.length + 1)}
              </button>
              <button
                type="button"
                className="tab-x"
                aria-label={`Remove saved ${labelOf(s)}`}
                onClick={() => set("saved", form.saved.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="apit-grid">
        <div className="apit-col req">
          <div className="apit-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={reqTab === "headers"} className={reqTab === "headers" ? "on" : ""} onClick={() => setReqTab("headers")}>
              Headers
            </button>
            <button type="button" role="tab" aria-selected={reqTab === "body"} className={reqTab === "body" ? "on" : ""} onClick={() => setReqTab("body")}>
              Body
            </button>
          </div>
          {reqTab === "headers" ? (
            <>
              <textarea
                className="mono"
                aria-label="Headers"
                spellCheck={false}
                placeholder={"One per line:\nAuthorization: Bearer your-token"}
                value={form.headers}
                onChange={(e) => set("headers", e.target.value)}
              />
              <div className="apit-suggest">
                <span>Add</span>
                {SUGGESTED_HEADERS.map((h) => (
                  <button key={h} type="button" className="sg" disabled={hasHeader(h)} onClick={() => addHeader(h)}>
                    {h.split(":")[0]}
                  </button>
                ))}
              </div>
            </>
          ) : hasBody ? (
            <>
              <textarea
                className="mono"
                aria-label="Body"
                spellCheck={false}
                placeholder={'{\n  "name": "example"\n}'}
                value={form.body}
                onChange={(e) => set("body", e.target.value)}
              />
              <div className="apit-suggest">
                <button type="button" className="sg" onClick={formatBody} disabled={!pretty(form.body)}>
                  Format JSON
                </button>
                <button type="button" className="sg" onClick={() => set("body", "")} disabled={!form.body}>
                  Clear
                </button>
                <span className="muted">Pick an endpoint on the left and an example body is filled in from your code.</span>
              </div>
            </>
          ) : (
            <p className="apit-empty">{form.method} requests have no body. Pick POST, PUT, PATCH or DELETE to send one.</p>
          )}
        </div>

        <div className="apit-col">
          <div className="apit-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={resTab === "body"} className={resTab === "body" ? "on" : ""} onClick={() => setResTab("body")}>
              Response
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={resTab === "headers"}
              className={resTab === "headers" ? "on" : ""}
              onClick={() => setResTab("headers")}
              disabled={!result}
            >
              Headers{result ? ` (${result.headers.length})` : ""}
            </button>
            {result && (
              <span className="apit-meta">
                <span className={"pill-s " + tone}>
                  {result.status} {result.status_text}
                </span>
                <span>{result.ms} ms</span>
                <span>{fmtSize(result.size)}</span>
              </span>
            )}
          </div>
          {error ? (
            <p className="apit-error" role="alert">{error}</p>
          ) : !result ? (
            <p className="apit-empty">{busy ? "Waiting for the answer…" : "Press Send to see the answer here."}</p>
          ) : resTab === "headers" ? (
            <pre className="apit-out mono">{result.headers.map(([k, v]) => `${k}: ${v}`).join("\n")}</pre>
          ) : (
            <>
              <pre className="apit-out mono">{shown || "(empty body)"}</pre>
              <div className="apit-foot">
                {result.truncated && <span className="muted">Cut at 5 MB.</span>}
                {pretty(result.body) !== null && (
                  <button type="button" className="tool" onClick={() => setRaw((v) => !v)}>
                    {raw ? "Pretty" : "Raw"}
                  </button>
                )}
                <button type="button" className="tool" onClick={copy}>
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      </div>
    </section>
  );
}
