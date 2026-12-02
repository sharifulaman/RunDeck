export type Project = {
  id: string;
  name: string;
  lang: string;
  dir: string;
  cmd: string;
};

export type OutputPayload = { id: string; data: string };
export type ExitPayload = { id: string; code: number | null };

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
