import { invoke } from "@tauri-apps/api/core";
import type { Detected, Project, Usage } from "./types";

export type SshKey = { path: string; public: string };
export type GitSetup = { git: boolean; name: string; email: string; key: SshKey | null };
export type GitHost = "github" | "gitlab" | "bitbucket";
export type HostTest = { ok: boolean; message: string };

export type ApiRequest = { method: string; url: string; headers: [string, string][]; body: string | null };
export type ApiResult = {
  status: number;
  status_text: string;
  ms: number;
  size: number;
  truncated: boolean;
  headers: [string, string][];
  body: string;
};

export type RouteInfo = { method: string; path: string; file: string; line: number; body: string | null };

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
  sendRequest: (request: ApiRequest) => invoke<ApiResult>("send_request", { request }),
  scanRoutes: (dir: string) => invoke<RouteInfo[]>("scan_routes", { dir }),
  stats: () => invoke<Record<string, Usage>>("stats"),
  detectProject: (dir: string) => invoke<Detected | null>("detect_project", { dir }),
  exportProjects: (path: string) => invoke<void>("export_projects", { path }),
  importProjects: (path: string) => invoke<number>("import_projects", { path }),
  saveText: (path: string, text: string) => invoke<void>("save_text", { path, text }),
  gitSetupInfo: () => invoke<GitSetup>("git_setup_info"),
  gitSetIdentity: (name: string, email: string) => invoke<void>("git_set_identity", { name, email }),
  sshGenerateKey: (email: string) => invoke<SshKey>("ssh_generate_key", { email }),
  sshTestHost: (hostId: GitHost) => invoke<HostTest>("ssh_test_host", { hostId }),
  openSshKeysPage: (hostId: GitHost) => invoke<void>("open_ssh_keys_page", { hostId }),
};
