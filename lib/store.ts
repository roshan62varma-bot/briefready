"use client";
/**
 * Drafts live only in this browser (localStorage). No database, nothing on the server.
 */
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { BriefOverride } from "@/core/brief";
import type { MaskEntry } from "@/core/privacy/mask";
import type { Coverage, LimitReason, Point, ProjectType, Question, RunStats, Sentence } from "@/core/schemas";

export interface TraceItem {
  id: string;
  kind: "plan" | "call" | "result" | "note" | "done" | "error";
  name?: string;
  text: string;
  verdict?: string;
  ok?: boolean;
  round?: number;
}

export interface RunState {
  mode: "agent" | "safe";
  status: "idle" | "running" | "done" | "error";
  limit: LimitReason | null;
  filledByRules: boolean;
  stats: RunStats | null;
  message: string | null;
}

export interface ReplyState {
  original: string;
  masked: string;
  maskEntries: MaskEntry[];
  proposals: Point[];
  followUps: Question[];
  decided: Record<string, "accepted" | "rejected">;
  status: "running" | "done" | "error";
  message: string | null;
  trace: TraceItem[];
}

export interface Draft {
  id: string;
  hash: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  original: string;
  masked: string;
  maskEntries: MaskEntry[];
  typeChoice: ProjectType | "auto";
  type: ProjectType;
  sentences: Sentence[];
  points: Point[];
  questions: Question[];
  coverage: Coverage | null;
  trace: TraceItem[];
  run: RunState;
  overrides: Record<string, BriefOverride>;
  checked: Record<string, boolean>;
  reply: ReplyState | null;
  /** Accepted reply sentences, kept so reply quotes stay verifiable. */
  replies: { masked: string; original: string; maskEntries: MaskEntry[] }[];
}

interface Store {
  drafts: Record<string, Draft>;
  currentId: string | null;
  add: (d: Draft) => void;
  update: (id: string, fn: (d: Draft) => Draft) => void;
  remove: (id: string) => void;
  removeAll: () => void;
  open: (id: string | null) => void;
}

export const useStore = create<Store>()(
  persist(
    (set) => ({
      drafts: {},
      currentId: null,
      add: (d) => set((s) => ({ drafts: { ...s.drafts, [d.id]: d }, currentId: d.id })),
      update: (id, fn) =>
        set((s) => {
          const d = s.drafts[id];
          return d ? { drafts: { ...s.drafts, [id]: { ...fn(d), updatedAt: Date.now() } } } : s;
        }),
      remove: (id) =>
        set((s) => {
          const drafts = { ...s.drafts };
          delete drafts[id];
          return { drafts, currentId: s.currentId === id ? null : s.currentId };
        }),
      removeAll: () => set({ drafts: {}, currentId: null }),
      open: (id) => set({ currentId: id }),
    }),
    {
      name: "briefready-drafts-v1",
      storage: createJSONStorage(() => localStorage),
      version: 1,
      // A run in progress cannot survive a reload; mark it stopped.
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        for (const d of Object.values(state.drafts)) if (d.run.status === "running") d.run = { ...d.run, status: "done", limit: "stopped" };
      },
    },
  ),
);

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export async function hashText(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
