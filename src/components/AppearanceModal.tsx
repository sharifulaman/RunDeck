import { useEffect, useState } from "react";
import {
  activeTheme,
  applyAppearance,
  DEFAULT_APPEARANCE,
  loadAppearance,
  saveAppearance,
  SWATCHES,
  THEMES,
  type Appearance,
  type Theme,
} from "../theme";

function ThemeCard({ t, on, accent, onPick }: { t: Theme; on: boolean; accent: string | null; onPick: () => void }) {
  const a = accent ?? t.accent;
  return (
    <button type="button" className={"theme-card" + (on ? " on" : "")} onClick={onPick} aria-pressed={on}>
      <div className="theme-prev" style={{ background: t.bg }}>
        <div className="tp-side" style={{ background: t.side, borderRight: `1px solid ${t.line}` }}>
          <i style={{ background: a, width: "70%" }} />
          <i style={{ background: t.muted, width: "90%", opacity: 0.6 }} />
          <i style={{ background: t.muted, width: "60%", opacity: 0.6 }} />
        </div>
        <div className="tp-main">
          <i style={{ background: t.text, width: "55%" }} />
          <div style={{ display: "flex", gap: 4 }}>
            <span className="tp-btn" style={{ background: a }} />
            <span className="tp-btn" style={{ background: t.card, border: `1px solid ${t.line2}` }} />
          </div>
          <i style={{ background: t.deep, height: 14, border: `1px solid ${t.line}` }} />
        </div>
      </div>
      <div className="theme-name">
        {t.name}
        {on && <span aria-hidden="true">✓</span>}
      </div>
    </button>
  );
}

function ColorPick({ value, fallback, onChange, label }: { value: string | null; fallback: string; onChange: (c: string | null) => void; label: string }) {
  const custom = value && !SWATCHES.some((s) => s.color === value);
  return (
    <div className="swatches" role="group" aria-label={label}>
      <button type="button" className={"swatch auto" + (value === null ? " on" : "")} onClick={() => onChange(null)} title={fallback}>
        <span className="dot" style={{ background: fallback, marginRight: 6 }} />
        Theme
      </button>
      {SWATCHES.map((s) => (
        <button
          key={s.color}
          type="button"
          className={"swatch" + (value === s.color ? " on" : "")}
          style={{ background: s.color }}
          aria-label={s.name}
          title={s.name}
          onClick={() => onChange(s.color)}
        />
      ))}
      <label className={"swatch custom" + (custom ? " on" : "")} title="Pick any color">
        <input type="color" value={value ?? fallback} onChange={(e) => onChange(e.target.value)} aria-label={`Custom ${label}`} />
      </label>
      {custom && <span className="mono muted" style={{ fontSize: 12 }}>{value}</span>}
    </div>
  );
}

export function AppearanceModal({ onClose }: { onClose: () => void }) {
  const [a, setA] = useState<Appearance>(loadAppearance);

  // every change shows right away and is remembered
  useEffect(() => {
    applyAppearance(a);
    saveAppearance(a);
  }, [a]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = <K extends keyof Appearance>(k: K, v: Appearance[K]) => setA((cur) => ({ ...cur, [k]: v }));
  const theme = activeTheme(a);
  const accent = a.accent ?? theme.accent;
  const darkThemes = THEMES.filter((t) => t.mode === "dark");
  const lightThemes = THEMES.filter((t) => t.mode === "light");
  const showDark = a.mode !== "light";
  const showLight = a.mode !== "dark";

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-label="Appearance">
        <h2>Appearance</h2>

        <div className="field">
          <span className="label">Mode</span>
          <div className="seg" role="radiogroup" aria-label="Mode">
            {(
              [
                ["dark", "🌙 Dark"],
                ["light", "☀️ Light"],
                ["system", "💻 Same as Mac"],
              ] as const
            ).map(([m, label]) => (
              <button key={m} type="button" role="radio" aria-checked={a.mode === m} className={a.mode === m ? "on" : ""} onClick={() => set("mode", m)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {showDark && (
          <div className="field">
            <span className="label">{a.mode === "system" ? "Theme when the Mac is dark" : "Theme"}</span>
            <div className="themes">
              {darkThemes.map((t) => (
                <ThemeCard key={t.id} t={t} on={a.dark === t.id} accent={a.accent} onPick={() => set("dark", t.id)} />
              ))}
            </div>
          </div>
        )}
        {showLight && (
          <div className="field">
            <span className="label">{a.mode === "system" ? "Theme when the Mac is light" : "Theme"}</span>
            <div className="themes">
              {lightThemes.map((t) => (
                <ThemeCard key={t.id} t={t} on={a.light === t.id} accent={a.accent} onPick={() => set("light", t.id)} />
              ))}
            </div>
          </div>
        )}

        <div className="field">
          <span className="label">Transparent window</span>
          <div className="seg" role="radiogroup" aria-label="Transparent window">
            {(
              [
                ["off", "Off"],
                ["blur", "Frosted glass"],
                ["clear", "Clear"],
              ] as const
            ).map(([g, label]) => (
              <button key={g} type="button" role="radio" aria-checked={a.glass === g} className={a.glass === g ? "on" : ""} onClick={() => set("glass", g)}>
                {label}
              </button>
            ))}
          </div>
          {a.glass !== "off" && (
            <>
              <div className="range">
                <input
                  type="range"
                  min={20}
                  max={95}
                  step={5}
                  value={a.opacity}
                  onChange={(e) => set("opacity", Number(e.target.value))}
                  aria-label="Window opacity"
                />
                <span className="mono">{a.opacity}%</span>
              </div>
              <span className="muted" style={{ fontSize: 12 }}>
                {a.glass === "blur"
                  ? "Blurs what is behind the window (Windows 10/11 and macOS). On Linux it shows as Clear."
                  : "See straight through to the desktop and other windows."}
                {" "}Lower the slider for more see-through.
              </span>
            </>
          )}
        </div>

        <div className="field">
          <span className="label">Accent color (selection, links, highlights)</span>
          <ColorPick label="accent color" value={a.accent} fallback={theme.accent} onChange={(c) => set("accent", c)} />
        </div>

        <div className="sub">
          <div className="field">
            <span className="label">Run button</span>
            <ColorPick label="Run button color" value={a.run} fallback={accent} onChange={(c) => set("run", c)} />
          </div>
          <div className="field">
            <span className="label">Stop button</span>
            <ColorPick label="Stop button color" value={a.stop} fallback={theme.amber} onChange={(c) => set("stop", c)} />
          </div>
        </div>

        <div className="sub">
          <div className="field">
            <span className="label">Button style</span>
            <div className="seg" role="radiogroup" aria-label="Button style">
              {(["filled", "soft", "outline"] as const).map((b) => (
                <button key={b} type="button" role="radio" aria-checked={a.buttons === b} className={a.buttons === b ? "on" : ""} onClick={() => set("buttons", b)}>
                  {b[0].toUpperCase() + b.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="label">Corners</span>
            <div className="seg" role="radiogroup" aria-label="Corners">
              {(["sharp", "rounded", "pill"] as const).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={a.corners === c} className={a.corners === c ? "on" : ""} onClick={() => set("corners", c)}>
                  {c[0].toUpperCase() + c.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="field">
          <span className="label">Preview</span>
          <div className="preview-row">
            <button type="button" className="btn big go" tabIndex={-1}>Run</button>
            <button type="button" className="btn big stop" tabIndex={-1}>Stop</button>
            <button type="button" className="btn primary" tabIndex={-1}>Save</button>
            <button type="button" className="btn" tabIndex={-1}>Cancel</button>
            <span className="pill on">Running</span>
            <span className="badge err">⚠ 2</span>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="ap-font">Terminal text size</label>
          <div className="range">
            <input id="ap-font" type="range" min={10} max={20} step={1} value={a.fontSize} onChange={(e) => set("fontSize", Number(e.target.value))} />
            <span className="mono">{a.fontSize}px</span>
          </div>
        </div>

        <div className="actions">
          <button type="button" className="btn" onClick={() => setA({ ...DEFAULT_APPEARANCE })}>Reset to default</button>
          <button type="button" className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
