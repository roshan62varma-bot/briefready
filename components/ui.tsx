"use client";
import { Check, CircleAlert, HelpCircle } from "lucide-react";
import type { ReactNode } from "react";
import { SOURCE_LABELS, type Source, type Status } from "@/core/schemas";

export const STATUS_META: Record<Status, { label: string; icon: typeof Check; chip: string; hl: string; bar: string; text: string }> = {
  confirmed: { label: "Confirmed", icon: Check, chip: "bg-hl-mint/70 text-emerald-950", hl: "hl-mint", bar: "bg-emerald-500", text: "text-emerald-800" },
  unclear: { label: "Unclear", icon: HelpCircle, chip: "bg-hl-yellow/80 text-amber-950", hl: "hl-yellow", bar: "bg-amber-400", text: "text-amber-800" },
  missing: { label: "Missing", icon: CircleAlert, chip: "bg-pencil-wash text-pencil", hl: "", bar: "bg-pencil", text: "text-pencil" },
};

/** Status is never colour alone: icon + word + colour. */
export function StatusChip({ status, compact = false }: { status: Status; compact?: boolean }) {
  const m = STATUS_META[status];
  const Icon = m.icon;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${m.chip}`}>
      <Icon aria-hidden className="size-3.5" strokeWidth={2.5} />
      {compact ? <span className="sr-only">{m.label}</span> : m.label}
    </span>
  );
}

export function SourceBadge({ source }: { source: Source }) {
  const tone = source === "user" ? "text-violet-800 bg-violet-50" : source === "reply" ? "text-sky-800 bg-sky-50" : "text-ink-2 bg-paper";
  return <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>{SOURCE_LABELS[source]}</span>;
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-cobalt text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] hover:bg-cobalt-deep active:translate-y-px disabled:bg-cobalt/40 disabled:shadow-none",
  secondary: "bg-sheet text-ink ring-1 ring-inset ring-rule hover:ring-ink-3/50 hover:bg-paper active:translate-y-px disabled:text-ink-3/60",
  ghost: "text-ink-2 hover:bg-ink/5 hover:text-ink disabled:text-ink-3/50",
  danger: "text-pencil ring-1 ring-inset ring-pencil/30 hover:bg-pencil-wash",
};

export function Button({ children, variant = "secondary", className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button type="button" className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 text-sm font-medium transition-[background-color,color,box-shadow,transform] duration-150 disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Banner({ tone, children, icon }: { tone: "info" | "warn" | "error"; children: ReactNode; icon?: ReactNode }) {
  const t = { info: "bg-cobalt-wash text-ink", warn: "bg-hl-yellow/35 text-amber-950", error: "bg-pencil-wash text-pencil" }[tone];
  return (
    <div role="status" className={`arrive flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-sm ${t}`}>
      {icon}
      <div>{children}</div>
    </div>
  );
}

export function Logo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <rect x="2" y="2" width="28" height="28" rx="7" fill="#191c33" />
      <rect x="8" y="10" width="13" height="4" rx="1.5" fill="#a6ebc9" />
      <rect x="8" y="17" width="16" height="4" rx="1.5" fill="#ffe36e" />
      <path d="M9 25.5h6" stroke="#d63a4f" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
