import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { api } from "./api";

type Entry = { term: Terminal; fit: FitAddon; opened: boolean };

// One terminal per project, created on first use. They live for the whole
// session so hiding the terminal view never loses what was printed.
const entries = new Map<string, Entry>();

function createEntry(id: string): Entry {
  const term = new Terminal({
    fontFamily: '"JetBrains Mono", "Cascadia Mono", Menlo, Consolas, ui-monospace, monospace',
    fontSize: 13,
    lineHeight: 1.25,
    cursorBlink: true,
    scrollback: 1000,
    theme: {
      background: "#0A0E13",
      foreground: "#E6EDF3",
      cursor: "#00ADD8",
      selectionBackground: "#264F66",
    },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  // Ctrl+C copies when text is selected; otherwise sends ^C to the process.
  term.attachCustomKeyEventHandler((e) => {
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
  return { term, fit, opened: false };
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

export function writeBase64(id: string, b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  getTerm(id).term.write(bytes);
}

export function writeNotice(id: string, text: string, color: "dim" | "red" = "dim") {
  const c = color === "red" ? "31" : "90";
  getTerm(id).term.write(`\r\n\x1b[${c}m${text}\x1b[0m\r\n`);
}

export function disposeTerm(id: string) {
  const e = entries.get(id);
  if (e) {
    e.term.dispose();
    entries.delete(id);
  }
}
