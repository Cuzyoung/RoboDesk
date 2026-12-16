import type { Asset, AssetLink, ChatMessage, FsBrowseResult, PublicConfig, SkillInfo, ViewportContext } from "./types";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { "Content-Type": "application/json", ...(init?.headers || {}) }, ...init });
  if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

async function readSse(url: string, body: Record<string, any>, onEvent: (ev: any) => void, signal?: AbortSignal): Promise<void> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) throw new Error(`Stream error: HTTP ${res.status}`);
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() || "";
    for (const frame of frames) {
      const line = frame.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      try { onEvent(JSON.parse(line.slice(6))); } catch { /* partial frame */ }
    }
  }
}

export const api = {
  health: () => req<{ status: string; workspace_root: string; adapters: string[]; skills_count: number }>("/api/health"),
  browseFs: (path?: string, mode: "dir" | "file" = "dir") => req<FsBrowseResult>(`/api/fs/browse?mode=${mode}${path ? `&path=${encodeURIComponent(path)}` : ""}`),
  getConfig: () => req<PublicConfig>("/api/config"),
  updateConfig: (payload: Record<string, any>) => req<PublicConfig>("/api/config", { method: "PUT", body: JSON.stringify(payload) }),
  search: (q: string, kind?: string) => req<{ items: Asset[] }>(`/api/search?q=${encodeURIComponent(q)}${kind ? `&kind=${kind}` : ""}`),
  listAssets: (kind?: string) => req<{ items: Asset[] }>(`/api/assets${kind ? `?kind=${kind}` : ""}`),
  createAsset: (payload: Record<string, any>) => req<Asset>("/api/assets", { method: "POST", body: JSON.stringify(payload) }),
  patchAsset: (id: string, payload: Record<string, any>) => req<Asset>(`/api/assets/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteAsset: (id: string) => req<{ deleted: boolean }>(`/api/assets/${id}`, { method: "DELETE" }),
  listLinks: (assetId?: string) => req<{ items: AssetLink[] }>(`/api/links${assetId ? `?asset_id=${assetId}` : ""}`),
  createLink: (source_id: string, target_id: string, relation = "relates_to") => req<AssetLink>("/api/links", { method: "POST", body: JSON.stringify({ source_id, target_id, relation }) }),
  assetDir: (assetId: string, rel = "") => req<{ path: string; dirs: Array<{ name: string; path: string }>; files: Array<{ name: string; path: string; ext: string; kind: string; size: number; is_text: boolean }> }>(`/api/assets/${assetId}/dir?rel=${encodeURIComponent(rel)}`),
  assetFiles: (assetId: string, opts?: { kind?: string; q?: string }) => {
    const p = new URLSearchParams();
    if (opts?.kind) p.set("kind", opts.kind);
    if (opts?.q) p.set("q", opts.q);
    const qs = p.toString();
    return req<{ asset: Asset; root: string; is_dir: boolean; files: Array<{ path: string; ext: string; kind: string; size: number; is_text: boolean }>; counts: Record<string, number>; primary_pdf: string | null }>(`/api/assets/${assetId}/files${qs ? `?${qs}` : ""}`);
  },
  assetText: (assetId: string, rel: string) => req<{ path: string; size: number; content: string }>(`/api/assets/${assetId}/text?rel=${encodeURIComponent(rel)}`),
  assetRawUrl: (assetId: string, rel: string) => `/api/assets/${assetId}/raw?rel=${encodeURIComponent(rel)}`,
  resolvePath: (path: string, projectId?: string) => req<{ found: boolean; auto_mounted?: boolean; asset_id?: string; kind?: string; view?: string; rel_path?: string; line?: number }>("/api/assets/resolve-path", { method: "POST", body: JSON.stringify({ path, project_id: projectId }) }),
  paperContent: (paperId: string) => req<{ paper: Asset; is_dir: boolean; is_pdf: boolean; primary_pdf: string | null; files: Array<{ path: string; ext: string; kind: string; size: number; is_text: boolean }>; pages: Array<{ page: number; text: string }>; card_schema: [string, string][] }>(`/api/papers/${paperId}/content`),
  savePaperCard: (paperId: string, card: Record<string, any>) => req<Asset>(`/api/papers/${paperId}/card`, { method: "PUT", body: JSON.stringify(card) }),
  repoTree: (repoId: string) => req<{ files: Array<{ path: string; ext: string; size: number; roles: string[]; is_text: boolean }>; outline: any }>(`/api/repos/${repoId}/tree`),
  repoFile: (repoId: string, path: string, startLine = 1, endLine?: number) => req<{ path: string; total_lines: number; start_line: number; end_line: number; language: string; content: string; outline: any }>(`/api/repos/${repoId}/file?path=${encodeURIComponent(path)}&start_line=${startLine}${endLine ? `&end_line=${endLine}` : ""}`),
  repoSearch: (repoId: string, q: string) => req<{ matches: Array<{ path: string; line: number; text: string }> }>(`/api/repos/${repoId}/search?q=${encodeURIComponent(q)}`),
  openInEditor: (repoId: string, path: string, line = 1) => req<{ opened: boolean; error?: string }>(`/api/repos/${repoId}/open-editor`, { method: "POST", body: JSON.stringify({ path, line }) }),
  runWorkflow: (workflow: string, target_id: string) => req<any>("/api/workflows/run", { method: "POST", body: JSON.stringify({ workflow, target_id }) }),
  getMemory: (projectId?: string) => req<{ content: string }>(`/api/memory${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`),
  saveMemory: (content: string) => req<{ content: string }>("/api/memory", { method: "PUT", body: JSON.stringify({ content }) }),
  getMemoryPack: (projectId?: string) => req<any>(`/api/memory/pack${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`),
  upsertMemoryEntry: (payload: Record<string, any>) => req<any>("/api/memory/entries", { method: "POST", body: JSON.stringify(payload) }),
  feedbackMemoryEntry: (id: string, delta: number, project_id?: string) => req<any>(`/api/memory/entries/${id}/feedback`, { method: "POST", body: JSON.stringify({ delta, project_id }) }),
  deleteMemoryEntry: (id: string, projectId?: string) => req<{ deleted: boolean }>(`/api/memory/entries/${id}${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`, { method: "DELETE" }),
  sleepConsolidateNow: () => req<any>("/api/memory/sleep-now", { method: "POST" }),
  steerSleep: (prompt: string) => req<{ queued: boolean; pending: number }>("/api/memory/sleep-steer", { method: "POST", body: JSON.stringify({ prompt }) }),
  streamSleep: (prompt: string, include_radar: boolean, onEvent: (ev: any) => void, signal?: AbortSignal, project_id?: string) => readSse("/api/memory/sleep-stream", { prompt, include_radar, project_id }, onEvent, signal),
  importMemoryPack: async (file: File) => {
    const res = await fetch("/api/memory/import", { method: "POST", body: await file.arrayBuffer() });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },
  listSkills: () => req<{ items: SkillInfo[] }>("/api/skills"),
  listSessions: (projectId?: string) => req<{ items: Array<{ id: string; project_id?: string | null; title: string; updated_at: string }> }>(`/api/chat/sessions${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`),
  createSession: (title?: string, project_id?: string) => req<{ id: string; title: string; project_id?: string | null }>("/api/chat/sessions", { method: "POST", body: JSON.stringify({ title, project_id }) }),
  deleteSession: (sessionId: string) => req<{ deleted: boolean }>(`/api/chat/sessions/${sessionId}`, { method: "DELETE" }),
  sessionMessages: (sessionId: string) => req<{ items: ChatMessage[] }>(`/api/chat/sessions/${sessionId}/messages`),
  rateMessage: (messageId: string, rating: number, note = "") => req<{ id: string; rating: number; feedback_note: string }>(`/api/chat/messages/${messageId}/rate`, { method: "POST", body: JSON.stringify({ rating, note }) }),
  clearDemo: () => req<{ removed: number }>("/api/demo", { method: "DELETE" }),
  curatorStatus: () => req<{ is_curating: boolean; at: string; updated: boolean; summary: string; mounted: string[]; mindmap_id: string | null }>("/api/curator/status"),
  getRadar: (domain = "", q = "") => req<{ last_refreshed_at: string; last_summary: string; is_refreshing: boolean; items: Array<{ id: string; date: string; domain: string; tier: string; title: string; url: string; code?: string; why: string }> }>(`/api/radar?domain=${encodeURIComponent(domain)}&q=${encodeURIComponent(q)}`),
  refreshRadar: () => req<any>("/api/radar/refresh", { method: "POST" }),
  dismissRadar: (id: string) => req<{ dismissed: boolean }>(`/api/radar/${encodeURIComponent(id)}`, { method: "DELETE" }),
  stopChat: (sessionId: string) => req<{ stopped: boolean }>(`/api/chat/sessions/${sessionId}/stop`, { method: "POST" }),
  uploadChatImage: (data_url: string, filename = "paste.png") => req<{ path: string; name: string }>("/api/chat/upload-image", { method: "POST", body: JSON.stringify({ data_url, filename }) }),
  streamChat: (sessionId: string | undefined, message: string, viewport: ViewportContext, onEvent: (ev: any) => void, opts?: { images?: string[]; signal?: AbortSignal }) =>
    readSse("/api/chat/stream", { session_id: sessionId, message, viewport, images: opts?.images || [] }, onEvent, opts?.signal),
};
