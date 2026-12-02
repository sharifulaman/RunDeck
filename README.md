# RunDeck

Add a backend project once (folder + command). Press **Run** and it starts inside that folder, like
`cd backend && go run main.go`. Press **Show terminal** to watch and type into the live output.
Works for any language: Go, Node.js, Python, Java, PHP, Rust, Docker Compose, or any command you type.

Built with Tauri v2: a Rust core (runs your commands in a real pseudo-terminal) and a React screen.
Runs on Windows, macOS and Linux.

## Run it while developing

1. Install **Rust** (https://rustup.rs) and **Node.js 20+**.
2. Install the system pieces Tauri needs for your OS:
   - **Linux (Ubuntu / Pop!_OS):**
     `sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`
   - **macOS:** `xcode-select --install`
   - **Windows:** Microsoft C++ Build Tools and WebView2 (already on Windows 11).
3. In this folder:

```bash
npm install
npm run tauri dev
source ~/.cargo/env
npm run tauri dev
```

## Build an installer

```bash
npm run tauri build
```

The installer appears in `src-tauri/target/release/bundle/`. You build on each system you want an
installer for. The workflow in `.github/workflows/build.yml` does all three for you on GitHub.

## How it works

| Piece | Where |
| --- | --- |
| Start / stop / write / resize a project process | `src-tauri/src/runner.rs` |
| Saved project list (`projects.json` in the app config folder) | `src-tauri/src/store.rs` |
| Commands the screen can call, and output events | `src-tauri/src/lib.rs` |
| Sidebar, detail, add/edit form | `src/components/` |
| One xterm.js terminal per project (kept when hidden) | `src/terminals.ts` |

- **Stop** ends the whole process group (Windows: `taskkill /T`), so the program that `go run`
  started does not keep the port busy.
- **Docker:** for a `docker compose ... up` command, Stop also runs `docker compose ... stop` in the
  folder, so containers are not left running after the CLI is closed.
- On macOS and Linux the command runs in your login shell, so tools from nvm, pyenv, Homebrew and so
  on are found even when the app is opened from the Dock.
- Closing RunDeck stops every project it started.

## Tests

```bash
cd src-tauri && cargo test
```
# RunDeck
