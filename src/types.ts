export type Task = { name: string; cmd: string };

export type Project = {
  id: string;
  name: string;
  lang: string;
  dir: string;
  cmd: string;
  port: number | null;
  env: string;
  dotenv: boolean;
  autoRestart: boolean;
  /** restart when a source file changes */
  watch: boolean;
  watchIgnore: string;
  tasks: Task[];
};

export const emptyProject = (): Project => ({
  id: "",
  name: "",
  lang: "Go",
  dir: "",
  cmd: "go run main.go",
  port: null,
  env: "",
  dotenv: false,
  autoRestart: false,
  watch: false,
  watchIgnore: "",
  tasks: [],
});

export type Detected = { lang: string; cmd: string; port: number | null; tasks: Task[] };
export type Usage = { cpu: number; mem: number };

export type OutputPayload = { id: string; data: string };
export type ExitPayload = { id: string; code: number | null; by_user: boolean; restarting: boolean };
export type RestartPayload = { id: string; error: string | null };
export type ReloadPayload = { id: string; files: string[] };

/** The main command runs as `<id>`, extra command n as `<id>::<n>`. */
export const taskRunId = (id: string, n: number) => `${id}::${n}`;
export const projectOf = (runId: string) => runId.split("::")[0];

export const PRESETS: { label: string; cmd: string }[] = [
  { label: "Go", cmd: "go run main.go" },
  { label: "Node.js", cmd: "npm run dev" },
  { label: "Python", cmd: "python main.py" },
  { label: "Java", cmd: "./mvnw spring-boot:run" },
  { label: "PHP", cmd: "php artisan serve" },
  { label: "Rust", cmd: "cargo run" },
  { label: "Docker", cmd: "docker compose up" },
  { label: "Custom", cmd: "" },
];
