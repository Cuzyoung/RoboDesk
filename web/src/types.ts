export type AssetKind = "project" | "dataset" | "paper" | "repo" | "note" | "artifact";
export type ViewKind = "chat" | "mindmap" | "data" | "papers" | "code" | "mind";

export interface Asset {
  id: string;
  kind: AssetKind;
  project_id?: string | null;
  title: string;
  uri?: string | null;
  summary: string;
  tags: string[];
  meta: Record<string, any>;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface AssetLink {
  id: string;
  source_id: string;
  target_id: string;
  relation: string;
  created_at: string;
}

export interface ViewportContext {
  view: ViewKind;
  projectId?: string;
  datasetId?: string;
  episodeId?: string;
  timeRange?: [number, number];
  highlightRange?: [number, number];
  selectedSignals?: string[];
  paperId?: string;
  page?: number;
  selection?: string;
  repoId?: string;
  filePath?: string;
  line?: number;
  noteId?: string;
  artifactId?: string;
}

export interface EpisodeSummary {
  id: string;
  label: string;
  task: string;
  success?: boolean | null;
  notes: string;
  num_steps: number;
  duration_sec: number;
  fps: number;
  channels: string[];
  cameras: string[];
  camera_meta?: Array<{ name: string; filename: string; is_video: boolean }>;
  files?: string[];
}

export interface FsBrowseResult {
  current: string;
  parent: string | null;
  shortcuts: Array<{ label: string; path: string }>;
  dirs: Array<{ name: string; path: string; hints: string[] }>;
  files: Array<{ name: string; path: string; ext: string; size_kb: number }>;
}

export interface SignalSeries {
  t: number[];
  v: number[];
  raw_count: number;
  min?: number;
  max?: number;
  mean?: number;
}

export interface SignalPayload {
  episode_id: string;
  t_min: number;
  t_max: number;
  total_steps?: number;
  series: Record<string, SignalSeries>;
}

export interface MemoryHit {
  id: string;
  domain: string;
  title: string;
  content: string;
  fix?: string;
  hit_count: number;
  feedback?: number;
  matched_terms?: string[];
  score?: number;
}

export interface MemoryEntry {
  id: string;
  scope?: "global" | "project";
  project_id?: string;
  domain: string;
  title: string;
  triggers: string[];
  content: string;
  fix?: string;
  hit_count: number;
  feedback: number;
  status: string;
  updated_at: string;
  last_hit_at?: string;
}

export interface TraceStep {
  id?: string;
  kind?: "thought" | "shell" | "code" | "mcp" | "edit" | "search" | "tool";
  tool?: string;
  summary?: string;
  name?: string;
  code?: string;
  output?: string;
  path?: string;
  status?: "running" | "ok" | "error";
  args?: any;
  result?: any;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  viewport?: ViewportContext;
  tool_calls?: TraceStep[];
  ui_actions?: UIAction[];
  memory_hits?: MemoryHit[];
  rating?: number;
  feedback_note?: string;
  created_at: string;
}

export interface UIAction {
  action: "navigate" | "highlight_time_range" | "open_artifact" | "jump_to_code";
  payload: Record<string, any>;
}

export interface SkillInfo {
  name: string;
  category: string;
  maturity: string;
  description: string;
  capabilities: string[];
  tags: string[];
}

export interface CliSlashCmd {
  cmd: string;
  args: string;
  desc: string;
  kind: "local" | "prompt";
}

export interface CliProfile {
  available: boolean;
  default_model: string;
  default_effort: string;
  models: string[];
  efforts: string[];
  commands: CliSlashCmd[];
}

export interface PublicConfig {
  workspace_name: string;
  workspace_root: string;
  research_directions: string[];
  editor_command: string;
  model: {
    provider: "codex_cli" | "claude_cli" | "local_heuristic" | "openai" | "anthropic" | "gemini" | "ollama";
    base_url: string;
    model: string;
    reasoning_effort?: string;
    temperature: number;
    codex_sandbox?: "read-only" | "workspace-write" | "danger-full-access";
    codex_available?: boolean;
    claude_available?: boolean;
    has_api_key: boolean;
    api_key_preview: string;
  };
  cli?: Record<string, CliProfile>;
  consolidator?: {
    enabled: boolean;
    idle_minutes: number;
    base_url: string;
    model: string;
    has_api_key: boolean;
    api_key_preview: string;
  };
}
