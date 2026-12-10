"use client";
import { Check, CircleAlert, HelpCircle } from "lucide-react";
import type { ReactNode } from "react";
import { SOURCE_LABELS, type Source, type Status } from "@/core/schemas";

export const STATUS_META: Record<Status, { label: string; icon: typeof Check; chip: string; mark: string; dot: string }> = {
  confirmed: { label: "Confirmed", icon: Check, chip: "bg-emerald-50 text-emerald-800 ring-emerald-600/25", mark: "bg-emerald-100 decoration-emerald-600", dot: "bg-emerald-600" },
  unclear: { label: "Unclear", icon: HelpCircle, chip: "bg-amber-50 text-amber-900 ring-amber-600/30", mark: "bg-amber-100 decoration-amber-600", dot: "bg-amber-500" },
  missing: { label: "Missing", icon: CircleAlert, chip: "bg-rose-50 text-rose-800 ring-rose-600/25", mark: "", dot: "bg-rose-600" },
};

/** Status is never colour alone: icon + word + colour. */
export function StatusChip({ status, compact = false }: { status: Status; compact?: boolean }) {
  const m = STATUS_META[status];
  const Icon = m.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${m.chip}`}>
      <Icon aria-hidden className="size-3.5" />
      {compact ? <span className="sr-only">{m.label}</span> : m.label}
    </span>
  );
}

export function SourceBadge({ source }: { source: Source }) {
  const tone = source === "user" ? "bg-violet-50 text-violet-800 ring-violet-600/25" : source === "reply" ? "bg-sky-50 text-sky-800 ring-sky-600/25" : "bg-slate-50 text-slate-700 ring-slate-500/20";
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${tone}`}>{SOURCE_LABELS[source]}</span>;
}

export function Button({ children, variant = "secondary", className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-indigo-300",
    secondary: "bg-white text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:text-slate-400",
    ghost: "text-slate-700 hover:bg-slate-100",
    danger: "bg-white text-rose-700 ring-1 ring-inset ring-rose-300 hover:bg-rose-50",
  }[variant];
  return (
    <button type="button" className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed ${styles} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Banner({ tone, children }: { tone: "info" | "warn" | "error"; children: ReactNode }) {
  const t = { info: "bg-indigo-50 text-indigo-900 ring-indigo-200", warn: "bg-amber-50 text-amber-950 ring-amber-300", error: "bg-rose-50 text-rose-900 ring-rose-200" }[tone];
  return (
    <div role="status" className={`rounded-lg px-3 py-2 text-sm ring-1 ${t}`}>
      {children}
    </div>
  );
}
