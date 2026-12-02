import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import { api } from "./api";

type Entry = {
  term: Terminal;
  fit: FitAddon;
  search: SearchAddon;
  opened: boolean;
  /** turns output bytes into text for error spotting (handles split UTF-8) */
  decoder: TextDecoder;
  /** the unfinished last line of output */
  partial: string;
};

/** Lines that look like a problem. `\b` keeps "errors: 0" and "terror" out. */
export const ERROR_RE = /\b(error|panic|exception|fatal|traceback)\b/i;
export const ERROR_SEARCH = "\\b(error|panic|exception|fatal|traceback)\\b";
const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-_]/g;

// One terminal per run, created on first use. They live for the whole
// session so hiding the terminal view never loses what was printed.
const entries = new Map<string, Entry>();

type ErrorListener = (id: string, added: number) => void;
let onErrors: ErrorListener = () => {};
export function setErrorListener(fn: ErrorListener) {
  onErrors = fn;
}

function createEntry(id: string): Entry {
  const term = new Terminal({
    fontFamily: '"JetBrains Mono", "Cascadia Mono", Menlo, Consolas, ui-monospace, monospace',
    fontSize: 13,
    lineHeight: 1.25,
    cursorBlink: true,
    scrollback: 5000,
    allowProposedApi: true, // needed for search highlights
    theme: {
      background: "#0A0E13",
      foreground: "#E6EDF3",
      cursor: "#00ADD8",
      selectionBackground: "#264F66",
    },
  });
  const fit = new FitAddon();
  const search = new SearchAddon();
  term.loadAddon(fit);
  term.loadAddon(search);
  term.attachCustomKeyEventHandler((e) => {
    // Cmd/Ctrl+F opens the search box above the terminal
    if (e.type === "keydown" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
      window.dispatchEvent(new CustomEvent("rundeck-find"));
      return false;
    }
    // Ctrl+C copies when text is selected; otherwise sends ^C to the process.
    if (e.type === "keydown" && e.ctrlKey && e.key === "c") {
      if (term.hasSelection()) {
        navigator.clipboard.writeText(term.getSelection()).catch(() => {});
      }
      return false; // never forward ^C to the process — use the Stop button
    }
    return true;
  });
  term.onData((d) => {
    api.writeTerminal(id, d).catch(() => {});
  });
  return { term, fit, search, opened: false, decoder: new TextDecoder(), partial: "" };
}

export function getTerm(id: string): Entry {
  let e = entries.get(id);
  if (!e) {
    e = createEntry(id);
    entries.set(id, e);
  }
  return e;
}

/** Returns true only if a terminal was already created for this id. */
export function hasTerm(id: string): boolean {
  return entries.has(id);
}

function countErrors(e: Entry, id: string, bytes: Uint8Array) {
  const text = e.partial + e.decoder.decode(bytes, { stream: true });
  const lines = text.split(/\r?\n|\r/);
  e.partial = (lines.pop() ?? "").slice(-2000);
  let n = 0;
  for (const line of lines) if (ERROR_RE.test(line.replace(ANSI_RE, ""))) n++;
  if (n) onErrors(id, n);
}

export function writeBase64(id: string, b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const e = getTerm(id);
  e.term.write(bytes);
  countErrors(e, id, bytes);
}

export function writeNotice(id: string, text: string, color: "dim" | "red" | "amber" = "dim") {
  const c = color === "red" ? "31" : color === "amber" ? "33" : "90";
  getTerm(id).term.write(`\r\n\x1b[${c}m${text}\x1b[0m\r\n`);
}

/** Starts a terminal fresh for a new run. */
export function resetTerm(id: string) {
  const e = getTerm(id);
  e.term.reset();
  e.search.clearDecorations();
  e.partial = "";
}

export function clearTerm(id: string) {
  const e = getTerm(id);
  e.term.clear();
  e.search.clearDecorations();
}

/** Everything in the terminal, including scrollback, as plain text. */
export function termText(id: string): string {
  const buf = getTerm(id).term.buffer.active;
  const out: string[] = [];
  for (let i = 0; i < buf.length; i++) {
    const line = buf.getLine(i);
    if (!line) continue;
    const s = line.translateToString(true);
    if (line.isWrapped && out.length) out[out.length - 1] += s;
    else out.push(s);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out.join("\n") + "\n";
}

const MATCH = {
  matchBackground: "#264F66",
  activeMatchBackground: "#00ADD8",
  matchOverviewRuler: "#00ADD8",
  activeMatchColorOverviewRuler: "#5cd6f2",
};
const ERROR_MATCH = {
  matchBackground: "#5a1d1d",
  activeMatchBackground: "#c0392b",
  matchOverviewRuler: "#f07070",
  activeMatchColorOverviewRuler: "#ff9090",
};

/** Find text (or, with `errors`, error words) and highlight every match. */
export function find(id: string, query: string, back = false, opts: { errors?: boolean; caseSensitive?: boolean } = {}) {
  const e = getTerm(id);
  if (!query && !opts.errors) {
    e.search.clearDecorations();
    e.term.clearSelection();
    return;
  }
  const o: ISearchOptions = opts.errors
    ? { regex: true, caseSensitive: false, decorations: ERROR_MATCH }
    : { caseSensitive: opts.caseSensitive, decorations: MATCH };
  const q = opts.errors ? ERROR_SEARCH : query;
  if (back) e.search.findPrevious(q, o);
  else e.search.findNext(q, o);
}

export function onSearchResults(id: string, fn: (index: number, count: number) => void) {
  return getTerm(id).search.onDidChangeResults((r) => fn(r.resultIndex, r.resultCount));
}

export function clearSearch(id: string) {
  const e = entries.get(id);
  if (!e) return;
  e.search.clearDecorations();
  e.term.clearSelection();
}

export function disposeTerm(id: string) {
  const e = entries.get(id);
  if (e) {
    e.term.dispose();
    entries.delete(id);
  }
}
