// Color themes, accent and button colors. Everything is applied as CSS variables
// on <html>, and the terminals get matching colors.

import { Effect, EffectState, getCurrentWindow } from "@tauri-apps/api/window";

export type Ansi = {
  black: string; red: string; green: string; yellow: string; blue: string; magenta: string; cyan: string; white: string;
  brightBlack: string; brightRed: string; brightGreen: string; brightYellow: string;
  brightBlue: string; brightMagenta: string; brightCyan: string; brightWhite: string;
};

export type Theme = {
  id: string;
  name: string;
  mode: "dark" | "light";
  bg: string;
  side: string;
  card: string;
  /** terminal and input background */
  deep: string;
  line: string;
  line2: string;
  text: string;
  muted: string;
  accent: string;
  green: string;
  amber: string;
  red: string;
  ansi?: Ansi;
};

const LIGHT_ANSI: Ansi = {
  black: "#24292f", red: "#cf222e", green: "#116329", yellow: "#7d4e00", blue: "#0969da", magenta: "#8250df", cyan: "#1b7c83", white: "#6e7781",
  brightBlack: "#57606a", brightRed: "#a40e26", brightGreen: "#1a7f37", brightYellow: "#633c01",
  brightBlue: "#218bff", brightMagenta: "#a475f9", brightCyan: "#3192aa", brightWhite: "#8c959f",
};

export const THEMES: Theme[] = [
  {
    id: "rundeck-dark", name: "RunDeck Dark", mode: "dark",
    bg: "#0d1117", side: "#11161d", card: "#161b22", deep: "#0a0e13", line: "#2a313c", line2: "#3a424d",
    text: "#e6edf3", muted: "#9ba7b4", accent: "#00add8", green: "#3fb950", amber: "#f5a524", red: "#f07070",
  },
  {
    id: "pure-black", name: "Pure Black", mode: "dark",
    bg: "#000000", side: "#050505", card: "#0d0d0d", deep: "#000000", line: "#1f1f1f", line2: "#2e2e2e",
    text: "#ededed", muted: "#9e9e9e", accent: "#00add8", green: "#3fb950", amber: "#f5a524", red: "#f07070",
    ansi: {
      black: "#000000", red: "#ff5f5f", green: "#5fd75f", yellow: "#ffd75f", blue: "#5fafff", magenta: "#d787ff", cyan: "#5fd7d7", white: "#d0d0d0",
      brightBlack: "#6c6c6c", brightRed: "#ff8787", brightGreen: "#87ff87", brightYellow: "#ffff87",
      brightBlue: "#87d7ff", brightMagenta: "#ffafff", brightCyan: "#87ffff", brightWhite: "#ffffff",
    },
  },
  {
    id: "dracula", name: "Dracula", mode: "dark",
    bg: "#282a36", side: "#21222c", card: "#2f3241", deep: "#1e1f29", line: "#44475a", line2: "#565a73",
    text: "#f8f8f2", muted: "#a4abd0", accent: "#bd93f9", green: "#50fa7b", amber: "#ffb86c", red: "#ff5555",
    ansi: {
      black: "#21222c", red: "#ff5555", green: "#50fa7b", yellow: "#f1fa8c", blue: "#bd93f9", magenta: "#ff79c6", cyan: "#8be9fd", white: "#f8f8f2",
      brightBlack: "#6272a4", brightRed: "#ff6e6e", brightGreen: "#69ff94", brightYellow: "#ffffa5",
      brightBlue: "#d6acff", brightMagenta: "#ff92df", brightCyan: "#a4ffff", brightWhite: "#ffffff",
    },
  },
  {
    id: "nord", name: "Nord", mode: "dark",
    bg: "#2e3440", side: "#292e39", card: "#3b4252", deep: "#242933", line: "#434c5e", line2: "#4c566a",
    text: "#eceff4", muted: "#a3adbf", accent: "#88c0d0", green: "#a3be8c", amber: "#ebcb8b", red: "#bf616a",
    ansi: {
      black: "#3b4252", red: "#bf616a", green: "#a3be8c", yellow: "#ebcb8b", blue: "#81a1c1", magenta: "#b48ead", cyan: "#88c0d0", white: "#e5e9f0",
      brightBlack: "#616e88", brightRed: "#bf616a", brightGreen: "#a3be8c", brightYellow: "#ebcb8b",
      brightBlue: "#81a1c1", brightMagenta: "#b48ead", brightCyan: "#8fbcbb", brightWhite: "#eceff4",
    },
  },
  {
    id: "monokai", name: "Monokai", mode: "dark",
    bg: "#272822", side: "#1e1f1c", card: "#2e2f2a", deep: "#1a1b17", line: "#3e3d32", line2: "#575648",
    text: "#f8f8f2", muted: "#a9a89a", accent: "#66d9ef", green: "#a6e22e", amber: "#fd971f", red: "#f92672",
    ansi: {
      black: "#272822", red: "#f92672", green: "#a6e22e", yellow: "#e6db74", blue: "#66d9ef", magenta: "#ae81ff", cyan: "#a1efe4", white: "#f8f8f2",
      brightBlack: "#75715e", brightRed: "#f92672", brightGreen: "#a6e22e", brightYellow: "#e6db74",
      brightBlue: "#66d9ef", brightMagenta: "#ae81ff", brightCyan: "#a1efe4", brightWhite: "#f9f8f5",
    },
  },
  {
    id: "one-dark", name: "One Dark", mode: "dark",
    bg: "#282c34", side: "#21252b", card: "#2c313a", deep: "#1e2227", line: "#3a404b", line2: "#4b5263",
    text: "#dcdfe4", muted: "#9da5b4", accent: "#61afef", green: "#98c379", amber: "#e5c07b", red: "#e06c75",
    ansi: {
      black: "#282c34", red: "#e06c75", green: "#98c379", yellow: "#e5c07b", blue: "#61afef", magenta: "#c678dd", cyan: "#56b6c2", white: "#dcdfe4",
      brightBlack: "#5c6370", brightRed: "#e06c75", brightGreen: "#98c379", brightYellow: "#e5c07b",
      brightBlue: "#61afef", brightMagenta: "#c678dd", brightCyan: "#56b6c2", brightWhite: "#ffffff",
    },
  },
  {
    id: "midnight", name: "Midnight Blue", mode: "dark",
    bg: "#1a1b26", side: "#16161e", card: "#1f2335", deep: "#13131a", line: "#2f334d", line2: "#3b4261",
    text: "#c0caf5", muted: "#8f98c4", accent: "#7aa2f7", green: "#9ece6a", amber: "#e0af68", red: "#f7768e",
    ansi: {
      black: "#15161e", red: "#f7768e", green: "#9ece6a", yellow: "#e0af68", blue: "#7aa2f7", magenta: "#bb9af7", cyan: "#7dcfff", white: "#a9b1d6",
      brightBlack: "#414868", brightRed: "#f7768e", brightGreen: "#9ece6a", brightYellow: "#e0af68",
      brightBlue: "#7aa2f7", brightMagenta: "#bb9af7", brightCyan: "#7dcfff", brightWhite: "#c0caf5",
    },
  },
  {
    id: "rundeck-light", name: "RunDeck Light", mode: "light",
    bg: "#f6f8fa", side: "#eef1f4", card: "#ffffff", deep: "#ffffff", line: "#d8dee4", line2: "#c4ccd5",
    text: "#1f2328", muted: "#59636e", accent: "#0086a8", green: "#1a7f37", amber: "#b76e00", red: "#cf222e",
    ansi: LIGHT_ANSI,
  },
  {
    id: "one-light", name: "One Light", mode: "light",
    bg: "#fafafa", side: "#f0f0f1", card: "#ffffff", deep: "#ffffff", line: "#dbdbdc", line2: "#c8c8ca",
    text: "#383a42", muted: "#696c77", accent: "#4078f2", green: "#50a14f", amber: "#c18401", red: "#e45649",
    ansi: {
      black: "#383a42", red: "#e45649", green: "#50a14f", yellow: "#c18401", blue: "#4078f2", magenta: "#a626a4", cyan: "#0184bc", white: "#a0a1a7",
      brightBlack: "#696c77", brightRed: "#e45649", brightGreen: "#50a14f", brightYellow: "#c18401",
      brightBlue: "#4078f2", brightMagenta: "#a626a4", brightCyan: "#0184bc", brightWhite: "#383a42",
    },
  },
  {
    id: "solarized-light", name: "Solarized Light", mode: "light",
    bg: "#fdf6e3", side: "#f5efdc", card: "#fffbef", deep: "#fdf6e3", line: "#e4dcc4", line2: "#d3cbb3",
    text: "#073642", muted: "#657b83", accent: "#268bd2", green: "#859900", amber: "#b58900", red: "#dc322f",
    ansi: {
      black: "#073642", red: "#dc322f", green: "#859900", yellow: "#b58900", blue: "#268bd2", magenta: "#d33682", cyan: "#2aa198", white: "#93a1a1",
      brightBlack: "#586e75", brightRed: "#cb4b16", brightGreen: "#586e75", brightYellow: "#657b83",
      brightBlue: "#839496", brightMagenta: "#6c71c4", brightCyan: "#93a1a1", brightWhite: "#002b36",
    },
  },
  {
    id: "paper", name: "Paper", mode: "light",
    bg: "#f4f1ec", side: "#ebe6de", card: "#fbf9f6", deep: "#fbf9f6", line: "#dcd5ca", line2: "#c9c0b3",
    text: "#2b2622", muted: "#6b625a", accent: "#c2410c", green: "#3f7d20", amber: "#a16207", red: "#b91c1c",
    ansi: LIGHT_ANSI,
  },
];

export const SWATCHES = [
  { name: "Cyan", color: "#00add8" },
  { name: "Blue", color: "#3b82f6" },
  { name: "Indigo", color: "#6366f1" },
  { name: "Purple", color: "#a855f7" },
  { name: "Pink", color: "#ec4899" },
  { name: "Red", color: "#ef4444" },
  { name: "Orange", color: "#f97316" },
  { name: "Yellow", color: "#eab308" },
  { name: "Green", color: "#22c55e" },
  { name: "Teal", color: "#14b8a6" },
];

/** Fonts offered for the terminal. Only fonts installed on the computer can show. */
export const TERM_FONTS: { id: string; name: string; stack: string }[] = [
  { id: "default", name: "JetBrains Mono (default)", stack: '"JetBrains Mono", "Cascadia Mono", Menlo, Consolas, ui-monospace, monospace' },
  { id: "cascadia", name: "Cascadia Code", stack: '"Cascadia Code", "Cascadia Mono", Consolas, monospace' },
  { id: "fira", name: "Fira Code", stack: '"Fira Code", "Fira Mono", monospace' },
  { id: "consolas", name: "Consolas", stack: 'Consolas, "Courier New", monospace' },
  { id: "menlo", name: "Menlo / Monaco", stack: 'Menlo, Monaco, "SF Mono", monospace' },
  { id: "courier", name: "Courier New", stack: '"Courier New", Courier, monospace' },
  { id: "custom", name: "Other…", stack: "" },
];

/** A word that is colored whenever it shows up in the terminal output. */
export type Highlight = { text: string; color: string };

export const SCROLLBACKS = [1000, 5000, 10000, 25000, 50000];

export type Appearance = {
  mode: "dark" | "light" | "system";
  dark: string;
  light: string;
  /** null = the theme's own color */
  accent: string | null;
  run: string | null;
  stop: string | null;
  buttons: "filled" | "soft" | "outline";
  corners: "sharp" | "rounded" | "pill";
  fontSize: number;
  /** see-through window: off, blurred backdrop, or plain see-through */
  glass: "off" | "blur" | "clear";
  /** how solid the window stays when see-through, 20..95 (%) */
  opacity: number;
  /** terminal font: an id from TERM_FONTS */
  termFont: string;
  /** font name typed by the user when termFont is "custom" */
  termFontCustom: string;
  /** terminal line spacing, 1..1.8 */
  lineHeight: number;
  cursor: "block" | "bar" | "underline";
  cursorBlink: boolean;
  /** lines the terminal remembers above the screen */
  scrollback: number;
  highlights: Highlight[];
};

export const DEFAULT_APPEARANCE: Appearance = {
  mode: "dark",
  dark: "rundeck-dark",
  light: "rundeck-light",
  accent: null,
  run: null,
  stop: null,
  buttons: "filled",
  corners: "rounded",
  fontSize: 13,
  glass: "off",
  opacity: 70,
  termFont: "default",
  termFontCustom: "",
  lineHeight: 1.25,
  cursor: "block",
  cursorBlink: true,
  scrollback: 5000,
  highlights: [],
};

const KEY = "rundeck-appearance";

export function loadAppearance(): Appearance {
  try {
    return { ...DEFAULT_APPEARANCE, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearance(a: Appearance) {
  localStorage.setItem(KEY, JSON.stringify(a));
}

// ── color math ─────────────────────────────────────────────────────────────
function rgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(c: string, a: number) {
  const [r, g, b] = rgb(c);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(Math.min(1, Math.max(0, a)) * 100) / 100})`;
}
function hex([r, g, b]: number[]) {
  return "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
}
/** `t` = how much of `b` (0..1) */
export function mix(a: string, b: string, t: number) {
  const x = rgb(a);
  const y = rgb(b);
  return hex(x.map((v, i) => v + (y[i] - v) * t));
}
function luminance(c: string) {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
/** Dark or white text, whichever reads better on `bg`. */
export function readableOn(bg: string) {
  const dark = mix(bg, "#000000", 0.85);
  return contrast(bg, dark) >= contrast(bg, "#ffffff") ? dark : "#ffffff";
}
/** `c` moved toward the page text color until it is readable as text on every one of `bgs`. */
function inkOn(c: string, bgs: string[], text: string) {
  for (let t = 0; t <= 1.001; t += 0.05) {
    const v = mix(c, text, t);
    if (bgs.every((bg) => contrast(v, bg) >= 4.5)) return v;
  }
  return text;
}
/** A button fill whose label can be read: mid-tone colors are shaded a little if needed. */
function fillable(c: string) {
  for (let t = 0; t <= 0.6; t += 0.04) {
    const dark = mix(c, "#000000", t);
    if (contrast(dark, readableOn(dark)) >= 4.5) return dark;
    const light = mix(c, "#ffffff", t);
    if (contrast(light, readableOn(light)) >= 4.5) return light;
  }
  return c;
}

export function systemPrefersDark() {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true;
}

export function activeTheme(a: Appearance): Theme {
  const dark = a.mode === "dark" || (a.mode === "system" && systemPrefersDark());
  const id = dark ? a.dark : a.light;
  return (
    THEMES.find((t) => t.id === id) ??
    THEMES.find((t) => t.mode === (dark ? "dark" : "light"))!
  );
}

export type TermColors = {
  theme: Record<string, string>;
  fontSize: number;
  fontFamily: string;
  lineHeight: number;
  cursor: Appearance["cursor"];
  cursorBlink: boolean;
  scrollback: number;
  highlights: Highlight[];
  match: { matchBackground: string; activeMatchBackground: string; matchOverviewRuler: string; activeMatchColorOverviewRuler: string };
  errorMatch: { matchBackground: string; activeMatchBackground: string; matchOverviewRuler: string; activeMatchColorOverviewRuler: string };
};

let current: TermColors | null = null;
const listeners = new Set<(c: TermColors) => void>();

export function termColors(): TermColors {
  return current ?? (applyAppearance(loadAppearance()), current!);
}
export function onTermColors(fn: (c: TermColors) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Puts the look into effect: CSS variables, button style, terminal colors. */
export function applyAppearance(a: Appearance) {
  const t = activeTheme(a);
  const dark = t.mode === "dark";
  const accent = a.accent ?? t.accent;
  const run = a.run ?? accent;
  const stop = a.stop ?? t.amber;
  const selBg = mix(t.card, accent, dark ? 0.12 : 0.09);
  const muted = inkOn(t.muted, [t.card, t.side, t.bg], t.text);

  const v: Record<string, string> = {
    "--bg": t.bg,
    "--side": t.side,
    "--card": t.card,
    "--card2": mix(t.card, t.side, 0.5),
    "--deep": t.deep,
    "--line": t.line,
    "--line2": t.line2,
    "--text": t.text,
    "--text2": mix(t.text, t.muted, 0.35),
    "--muted": muted,
    "--dim": mix(muted, t.bg, 0.35),
    "--placeholder": mix(muted, t.bg, 0.25),
    "--hover": mix(t.card, t.text, dark ? 0.06 : 0.05),
    "--hover-line": mix(t.line2, t.text, 0.25),
    "--accent": accent,
    "--accent-text": readableOn(accent),
    "--accent-ink": inkOn(accent, [t.card, selBg, t.side], t.text),
    "--sel-bg": selBg,
    "--accent-line": mix(t.card, accent, 0.45),
    "--green": t.green,
    "--green-line": mix(t.card, t.green, 0.5),
    "--amber": t.amber,
    "--amber-ink": inkOn(t.amber, [t.card, t.side, t.bg], t.text),
    "--red": inkOn(t.red, [t.card, t.side, t.bg, mix(t.card, t.red, dark ? 0.16 : 0.08)], t.text),
    "--red-bg": mix(t.card, t.red, dark ? 0.16 : 0.08),
    "--red-line": mix(t.card, t.red, 0.5),
    "--overlay": dark ? "rgba(5, 8, 12, 0.72)" : "rgba(30, 35, 45, 0.35)",
    "--shadow": dark ? "0 10px 30px rgba(0,0,0,.45)" : "0 10px 30px rgba(30,35,45,.15)",
  };
  // the three colored buttons: Run, Stop and the main button in forms
  for (const [name, c] of [["run", run], ["stop", stop], ["primary", accent]] as const) {
    const fill = fillable(c);
    const soft = mix(t.card, c, dark ? 0.2 : 0.14);
    v[`--${name}`] = fill;
    v[`--${name}-text`] = readableOn(fill);
    v[`--${name}-soft`] = soft;
    v[`--${name}-line`] = mix(t.card, c, 0.55);
    // soft and outline buttons put this color as text on the page and on the soft tint
    v[`--${name}-ink`] = inkOn(c, [t.card, t.side, t.bg, soft], t.text);
  }
  v["--r-btn"] = a.corners === "sharp" ? "3px" : a.corners === "pill" ? "999px" : "8px";
  v["--card-solid"] = t.card;

  // see-through window: surfaces become translucent. The page background sets the
  // overall strength; panels on top of it add only a little more.
  const glass = a.glass !== "off";
  if (glass) {
    const o = Math.min(95, Math.max(20, a.opacity)) / 100;
    v["--bg"] = rgba(t.bg, o);
    v["--side"] = rgba(t.side, o * 0.55);
    v["--card"] = rgba(t.card, 0.25 + o * 0.45);
    v["--card2"] = rgba(mix(t.card, t.side, 0.5), 0.2 + o * 0.4);
    v["--deep"] = rgba(t.deep, 0.2 + o * 0.5);
  }

  const root = document.documentElement;
  for (const [k, val] of Object.entries(v)) root.style.setProperty(k, val);
  root.dataset.buttons = a.buttons;
  root.dataset.mode = t.mode;
  root.dataset.glass = a.glass;
  root.style.colorScheme = t.mode;

  const font = TERM_FONTS.find((f) => f.id === a.termFont) ?? TERM_FONTS[0];
  const typed = (a.termFontCustom ?? "").replace(/["';\\]/g, "").trim();
  const fontFamily = font.id === "custom" && typed ? `"${typed}", ${TERM_FONTS[0].stack}` : font.id === "custom" ? TERM_FONTS[0].stack : font.stack;

  current = {
    fontSize: a.fontSize,
    fontFamily,
    lineHeight: Math.min(2, Math.max(1, Number(a.lineHeight) || 1.25)),
    cursor: a.cursor,
    cursorBlink: a.cursorBlink,
    scrollback: SCROLLBACKS.includes(a.scrollback) ? a.scrollback : 5000,
    highlights: (a.highlights ?? []).filter((h) => h.text.trim()).slice(0, 20),
    theme: {
      // see-through: let the terminal panel's own translucent background show
      background: glass ? "rgba(0, 0, 0, 0)" : t.deep,
      foreground: t.text,
      cursor: accent,
      cursorAccent: t.deep,
      selectionBackground: mix(t.deep, accent, dark ? 0.35 : 0.25),
      ...(t.ansi ?? {}),
    },
    match: {
      matchBackground: mix(t.deep, accent, dark ? 0.3 : 0.2),
      activeMatchBackground: mix(t.deep, accent, dark ? 0.7 : 0.5),
      matchOverviewRuler: accent,
      activeMatchColorOverviewRuler: accent,
    },
    errorMatch: {
      matchBackground: mix(t.deep, t.red, dark ? 0.3 : 0.18),
      activeMatchBackground: mix(t.deep, t.red, dark ? 0.65 : 0.45),
      matchOverviewRuler: t.red,
      activeMatchColorOverviewRuler: t.red,
    },
  };
  listeners.forEach((fn) => fn(current!));
  applyWindowEffect(a.glass, dark);
}

let lastEffect = "";
/** Blur behind the window: Acrylic on Windows, vibrancy on macOS. Linux has no blur. */
function applyWindowEffect(glass: Appearance["glass"], dark: boolean) {
  const key = `${glass}:${dark}`;
  if (key === lastEffect) return;
  lastEffect = key;
  let win;
  try {
    win = getCurrentWindow();
  } catch {
    return; // not running inside Tauri (plain browser)
  }
  const done = glass === "blur"
    ? win.setEffects({
        effects: [Effect.Acrylic, dark ? Effect.HudWindow : Effect.Sidebar],
        state: EffectState.FollowsWindowActiveState,
      })
    : win.clearEffects();
  done.catch(() => {});
}
