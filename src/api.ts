import { invoke } from "@tauri-apps/api/core";
import type { Project } from "./types";

export const api = {
  listProjects: () => invoke<Project[]>("list_projects"),
  saveProject: (project: Project) => invoke<Project>("save_project", { project }),
  removeProject: (id: string) => invoke<void>("remove_project", { id }),
  startProject: (id: string, cols: number, rows: number) =>
    invoke<void>("start_project", { id, cols, rows }),
  stopProject: (id: string) => invoke<void>("stop_project", { id }),
  writeTerminal: (id: string, data: string) => invoke<void>("write_terminal", { id, data }),
  resizeTerminal: (id: string, cols: number, rows: number) =>
    invoke<void>("resize_terminal", { id, cols, rows }),
  runningIds: () => invoke<string[]>("running_ids"),
};
