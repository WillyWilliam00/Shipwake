// Types shared by the CLI, the server and (through JSDoc imports) the web UI. Type-only: erased at runtime.

export interface EntrySource {
  repo: string;
  kind: "pr" | "commit";
  ref: string;
  branch?: string | null;
  url?: string | null;
  title?: string | null;
  merged_at?: string | null;
  additions?: number | null;
  deletions?: number | null;
}

export interface Entry {
  task: { repo: string; ticket?: string | null; title: string; summary: string; problem?: string; solution?: string; keywords?: string[] };
  sources: EntrySource[];
  technologies?: { name: string; kind?: string; parent?: string | null }[];
  learnings?: { title: string; body: string; technologies?: string[]; keywords?: string[]; learned_at?: string | null }[];
}

export interface AddResult { task_id: number; key: string; action: "created" | "updated" | "unchanged"; learnings: number[]; new_technologies: string[]; ignored_technologies: string[] }

export interface SearchResult {
  type: "task" | "learning";
  id: number;
  title: string;
  repo: string | null;
  ticket: string | null;
  date: string | null;
  techs: string;
  snippet: string;
  score: number;
  task_id: number | null;
  /** PRs and commits of the task (of the learning's task), each with the other tasks it also belongs to */
  sources: SearchSource[];
}

export interface SearchSource { kind: "pr" | "commit"; repo: string; ref: string; url: string | null; tasks: { id: number; ticket: string | null; title: string }[] }

export type Role = "owner" | "reader" | "none";
