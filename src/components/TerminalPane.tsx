import { useEffect, useRef } from "react";
import { api } from "../api";
import { getTerm } from "../terminals";

export function TerminalPane({ id, name, running }: { id: string; name: string; running: boolean }) {
  const host = useRef<HTMLDivElement>(null);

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

  return (
    <section className="terminal">
      <div className="terminal-bar">
        <span>Terminal · {name}</span>
        <span className="muted">{running ? "live" : "not running"}</span>
      </div>
      <div className="terminal-host" ref={host} />
    </section>
  );
}
