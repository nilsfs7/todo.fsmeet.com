"use client";

import { useEffect, useId, useRef, useState } from "react";
import { formatDeadline, isDeadline } from "@/lib/domain";
import { useDeadlineTone } from "./deadline-badge";
import { fieldClass } from "./ui";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

type MonthCursor = { year: number; month: number };

type DayCell = {
  iso: string;
  day: number;
  inMonth: boolean;
};

export function DateField({
  name,
  defaultValue = "",
  disabled,
}: {
  name: string;
  defaultValue?: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState<MonthCursor>(() => monthFrom(defaultValue));
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dialogId = useId();
  const today = todayIso();
  const cells = monthCells(cursor.year, cursor.month);
  const tone = useDeadlineTone(value || null, Date.now());

  useDismiss(open, rootRef, () => setOpen(false));

  function choose(next: string) {
    setValue(next);
    setOpen(false);
    buttonRef.current?.focus();
  }

  function shiftMonth(delta: number) {
    setCursor((current) => {
      const date = new Date(current.year, current.month + delta, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  }

  return (
    <div ref={rootRef} className={`relative w-full ${open ? "z-30" : ""}`}>
      <input type="hidden" name={name} value={value} />
      <button
        ref={buttonRef}
        type="button"
        className={`${fieldClass} flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${
          tone === "overdue"
            ? "border-critical bg-critical/5 text-critical"
            : tone === "today"
              ? "border-amber-400 bg-amber-50 text-amber-950"
              : ""
        }`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dialogId}
        disabled={disabled}
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          setCursor(monthFrom(value));
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      >
        <span
          className={`truncate ${
            tone === "overdue"
              ? "font-medium text-critical"
              : tone === "today"
                ? "font-medium text-amber-950"
                : value
                  ? "text-foreground"
                  : "text-muted-foreground"
          }`}
        >
          {value && isDeadline(value)
            ? `${tone === "overdue" ? "Overdue " : tone === "today" ? "Due today " : ""}${formatDeadline(value)}`
            : "No deadline"}
        </span>
        <CalendarIcon />
      </button>
      {open ? (
        <div
          ref={(node) => {
            menuRef.current = node;
            placeMenu(rootRef.current, node);
          }}
          id={dialogId}
          role="dialog"
          aria-label="Choose a deadline"
          className="absolute z-40 w-full min-w-64 rounded-xl border border-border bg-background p-3 text-sm text-foreground shadow-md"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <button
              type="button"
              className="rounded-lg px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
            >
              ‹
            </button>
            <p className="font-medium">
              {new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(
                new Date(cursor.year, cursor.month, 1),
              )}
            </p>
            <button
              type="button"
              className="rounded-lg px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
            >
              ›
            </button>
          </div>
          <div className="mb-1 grid grid-cols-7 gap-0.5 text-center text-xs font-medium text-muted-foreground">
            {WEEKDAYS.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((cell) => {
              const selected = cell.iso === value;
              const isToday = cell.iso === today;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  className={`rounded-lg py-1.5 text-sm ${
                    selected
                      ? "bg-brand font-medium text-brand-foreground"
                      : cell.inMonth
                        ? "text-foreground hover:bg-muted"
                        : "text-muted-foreground hover:bg-muted"
                  } ${isToday && !selected ? "ring-1 ring-brand/40" : ""}`}
                  aria-pressed={selected}
                  aria-label={formatDeadline(cell.iso)}
                  onClick={() => choose(cell.iso)}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              className="rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => choose("")}
            >
              No deadline
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function monthFrom(value: string): MonthCursor {
  if (isDeadline(value)) {
    const [year, month] = value.split("-").map(Number);
    return { year: year!, month: month! - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function todayIso(): string {
  const now = new Date();
  return toIso(now.getFullYear(), now.getMonth(), now.getDate());
}

function toIso(year: number, month: number, day: number): string {
  const date = new Date(year, month, day);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function monthCells(year: number, month: number): DayCell[] {
  const first = new Date(year, month, 1);
  const weekday = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: DayCell[] = [];
  for (let i = 0; i < weekday; i += 1) {
    const date = new Date(year, month, i - weekday + 1);
    cells.push({ iso: toIso(date.getFullYear(), date.getMonth(), date.getDate()), day: date.getDate(), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ iso: toIso(year, month, day), day, inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const next = cells.length - weekday - daysInMonth + 1;
    const date = new Date(year, month + 1, next);
    cells.push({ iso: toIso(date.getFullYear(), date.getMonth(), date.getDate()), day: date.getDate(), inMonth: false });
  }
  return cells;
}

function CalendarIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0 text-muted-foreground">
      <rect x="1.5" y="2.5" width="11" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M1.5 5.5h11" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M4.5 1.5v2.2M9.5 1.5v2.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function useDismiss(open: boolean, rootRef: React.RefObject<HTMLDivElement | null>, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) closeRef.current();
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, rootRef]);
}

function placeMenu(root: HTMLDivElement | null, menu: HTMLDivElement | null) {
  if (!root || !menu) return;
  const rootRect = root.getBoundingClientRect();
  const boundary = root.closest("dialog")?.getBoundingClientRect();
  const spaceBelow = (boundary?.bottom ?? window.innerHeight) - rootRect.bottom;
  const spaceAbove = rootRect.top - (boundary?.top ?? 0);
  const up = spaceBelow < menu.offsetHeight + 8 && spaceAbove > spaceBelow;
  menu.style.top = up ? "auto" : "calc(100% + 0.25rem)";
  menu.style.bottom = up ? "calc(100% + 0.25rem)" : "auto";
}
