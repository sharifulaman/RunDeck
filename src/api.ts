import { invoke } from "@tauri-apps/api/core";
import type { Detected, Project, Usage } from "./types";

export const api = {
  listProjects: () => invoke<Project[]>("list_projects"),
  saveProject: (project: Project) => invoke<Project>("save_project", { project }),
  removeProject: (id: string) => invoke<void>("remove_project", { id }),
  /** `task` = index of an extra command; leave it out for the main command */
  startProject: (id: string, cols: number, rows: number, task?: number) =>
    invoke<void>("start_project", { id, task: task ?? null, cols, rows }),
  stopProject: (id: string) => invoke<void>("stop_project", { id }),
  writeTerminal: (id: string, data: string) => invoke<void>("write_terminal", { id, data }),
  resizeTerminal: (id: string, cols: number, rows: number) =>
    invoke<void>("resize_terminal", { id, cols, rows }),
  runningIds: () => invoke<string[]>("running_ids"),
  restartingIds: () => invoke<string[]>("restarting_ids"),
  portStatus: (ports: number[]) => invoke<number[]>("port_status", { ports }),
  openPort: (port: number) => invoke<void>("open_port", { port }),
  stats: () => invoke<Record<string, Usage>>("stats"),
  detectProject: (dir: string) => invoke<Detected | null>("detect_project", { dir }),
  exportProjects: (path: string) => invoke<void>("export_projects", { path }),
  importProjects: (path: string) => invoke<number>("import_projects", { path }),
  saveText: (path: string, text: string) => invoke<void>("save_text", { path, text }),
};
