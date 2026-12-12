import React from "react";
import { cn } from "@/lib/utils";

export type VecySemanticStatus = "pending" | "confirmed" | "cancelled" | "info";

interface VecyStatusBadgeProps {
  status: VecySemanticStatus;
  label: string;
  className?: string;
  "data-testid"?: string;
}

const STATUS_CLASS: Record<VecySemanticStatus, string> = {
  pending: "vecy-status-pending",
  confirmed: "vecy-status-confirmed",
  cancelled: "vecy-status-cancelled",
  info: "vecy-status-info",
};

const DOT_CLASS: Record<VecySemanticStatus, string> = {
  pending: "bg-amber-300",
  confirmed: "bg-emerald-300",
  cancelled: "bg-red-300",
  info: "bg-blue-300",
};

export function VecyStatusBadge({
  status,
  label,
  className,
  "data-testid": testId,
}: VecyStatusBadgeProps) {
  return (
    <span
      data-testid={testId}
      className={cn("vecy-status-badge", STATUS_CLASS[status], className)}
    >
      <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", DOT_CLASS[status])} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

interface VecyPageHeaderProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  align?: "left" | "center";
  className?: string;
}

export function VecyPageHeader({
  eyebrow,
  title,
  subtitle,
  meta,
  actions,
  align = "left",
  className,
}: VecyPageHeaderProps) {
  const isCentered = align === "center";
  return (
    <header
      className={cn(
        "vecy-surface-card p-5 sm:p-7 border-[color:var(--vecy-border-gold)] bg-gradient-to-b from-[var(--vecy-graphite)] to-[var(--vecy-black)]",
        isCentered ? "text-center" : "text-left",
        className,
      )}
    >
      <div className={cn("space-y-3", isCentered ? "max-w-2xl mx-auto" : "w-full")}>
        {eyebrow && (
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--vecy-gold)]">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl sm:text-4xl font-bold text-[var(--vecy-ink)] tracking-wide leading-tight break-words">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm sm:text-base text-[var(--vecy-ink-muted)] leading-relaxed">
            {subtitle}
          </p>
        )}
        {(meta || actions) && (
          <div
            className={cn(
              "pt-2 flex flex-wrap items-center gap-3",
              isCentered ? "justify-center" : "justify-between",
            )}
          >
            {meta && <div className="flex flex-wrap items-center gap-2">{meta}</div>}
            {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
          </div>
        )}
      </div>
    </header>
  );
}
