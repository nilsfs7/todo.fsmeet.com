"use client";

import { useSyncExternalStore } from "react";
import { deadlineTone, formatDeadline, type DeadlineTone } from "@/lib/domain";

export function useDeadlineTone(deadline: string | null | undefined, fallbackMs: number): DeadlineTone {
  return useSyncExternalStore(
    subscribe,
    () => deadlineTone(deadline, Date.now()),
    () => deadlineTone(deadline, fallbackMs),
  );
}

export function deadlineCardClass(tone: DeadlineTone): string {
  if (tone === "overdue") return "border-critical/50 bg-critical/5 hover:border-critical";
  if (tone === "today") return "border-amber-400/80 bg-amber-50 hover:border-amber-500";
  return "border-border bg-background hover:border-neutral-300";
}

export function DeadlineBadge({
  deadline,
  generatedAt,
}: {
  deadline: string;
  generatedAt: number;
}) {
  const tone = useDeadlineTone(deadline, generatedAt);
  const label = tone === "overdue" ? "Overdue " : tone === "today" ? "Due today " : "Due ";
  return (
    <span
      className={
        tone === "overdue"
          ? "rounded-full bg-critical px-2 py-0.5 font-medium text-white"
          : tone === "today"
            ? "rounded-full border border-amber-300/80 bg-amber-50 px-2 py-0.5 font-medium text-amber-900"
            : "rounded-full border border-border bg-background px-2 py-0.5 text-muted-foreground"
      }
    >
      {label}
      {formatDeadline(deadline)}
    </span>
  );
}

function subscribe() {
  return () => {};
}
