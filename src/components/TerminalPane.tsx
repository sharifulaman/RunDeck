import { useEffect, useRef, useState, type ReactNode } from "react";
import { message, save } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { clearSearch, clearTerm, find, getTerm, onSearchResults, termText } from "../terminals";

type Props = {
  id: string;
  name: string;
  running: boolean;
  errors: number;
  onSeenErrors: () => void;
  tabs: ReactNode;
};

export function TerminalPane({ id, name, running, errors, onSeenErrors, tabs }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mode, setMode] = useState<"text" | "errors">("text");
  const [result, setResult] = useState<{ index: number; count: number } | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const t = getTerm(id);
    el.replaceChildren();
    if (!t.opened) {
      t.term.open(el);
      t.opened = true;
    } else if (t.term.element) {
      el.appendChild(t.term.element);
    }
    const refit = () => {
      try {
        t.fit.fit();
        api.resizeTerminal(id, t.term.cols, t.term.rows).catch(() => {});
      } catch {
        /* the pane is not visible yet */
      }
    };
    refit();
    const ro = new ResizeObserver(refit);
    ro.observe(el);
    if (running) t.term.focus();
    return () => ro.disconnect();
  }, [id, running]);

  useEffect(() => {
    const sub = onSearchResults(id, (index, count) => setResult({ index, count }));
    return () => {
      sub.dispose();
      clearSearch(id);
    };
  }, [id]);

  // Cmd/Ctrl+F, from the terminal or anywhere in the window
  useEffect(() => {
    const openSearch = () => {
      setSearchOpen(true);
      setMode("text");
      requestAnimationFrame(() => input.current?.select());
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("rundeck-find", openSearch);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("rundeck-find", openSearch);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const runFind = (back = false, q = query, m = mode) => find(id, q, back, { errors: m === "errors" });

  const closeSearch = () => {
    setSearchOpen(false);
    setResult(null);
    setMode("text");
    clearSearch(id);
    getTerm(id).term.focus();
  };

  const showErrors = () => {
    setSearchOpen(true);
    setMode("errors");
    runFind(false, "", "errors");
    onSeenErrors();
  };

  const saveLog = async () => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");
    const path = await save({
      defaultPath: `${name.replace(/[^\w.-]+/g, "_")}-${stamp}.log`,
      filters: [{ name: "Log", extensions: ["log", "txt"] }],
    });
    if (!path) return;
    try {
      await api.saveText(path, termText(id));
    } catch (err) {
      await message(String(err), { title: "Could not save the log", kind: "error" });
    }
  };

  return (
    <section className="terminal">
      <div className="terminal-bar">
        <div className="term-left">
          {tabs ?? <span>Terminal · {name}</span>}
          <span className="muted">{running ? "live" : "not running"}</span>
        </div>
        <div className="term-tools">
          {searchOpen && (
            <div className="search">
              {mode === "errors" ? (
                <span className="search-mode">Errors</span>
              ) : (
                <input
                  ref={input}
                  className="mono"
                  placeholder="Find in output"
                  aria-label="Find in output"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    runFind(false, e.target.value);
                    if (!e.target.value) setResult(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") runFind(e.shiftKey);
                    if (e.key === "Escape") closeSearch();
                  }}
                />
              )}
              <span className="muted count">
                {result && (mode === "errors" || query) ? (result.count ? `${result.index + 1}/${result.count}` : "0") : ""}
              </span>
              <button type="button" className="tool" aria-label="Previous match" onClick={() => runFind(true)}>↑</button>
              <button type="button" className="tool" aria-label="Next match" onClick={() => runFind(false)}>↓</button>
              <button type="button" className="tool" aria-label="Close search" onClick={closeSearch}>✕</button>
            </div>
          )}
          {!searchOpen && (
            <button type="button" className="tool" title="Find (⌘F)" onClick={() => window.dispatchEvent(new CustomEvent("rundeck-find"))}>
              Find
            </button>
          )}
          <button type="button" className={"tool" + (errors ? " err" : "")} title="Highlight error lines" onClick={showErrors}>
            ⚠ Errors{errors ? ` · ${errors}` : ""}
          </button>
          <button type="button" className="tool" title="Clear the screen" onClick={() => clearTerm(id)}>Clear</button>
          <button type="button" className="tool" title="Save the output to a file" onClick={saveLog}>Save log</button>
        </div>
      </div>
      <div className="terminal-host" ref={host} />
    </section>
  );
}
