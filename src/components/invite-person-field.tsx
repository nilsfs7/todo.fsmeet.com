"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { DirectoryPerson } from "@/lib/directory";
import { fieldClass } from "./ui";

const menuClass =
  "absolute z-40 max-h-64 w-full overflow-auto rounded-xl border border-border bg-background p-1 text-sm text-foreground shadow-md";

export function InvitePersonField({
  people,
  disabled,
}: {
  people: DirectoryPerson[];
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<DirectoryPerson | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const needle = query.trim().toLowerCase();
  const filtered = people.filter((person) => {
    if (!needle) return true;
    return person.name.toLowerCase().includes(needle) || person.username.toLowerCase().includes(needle);
  });
  const matches = filtered.slice(0, 40);
  const hiddenCount = filtered.length - matches.length;

  useDismiss(open, rootRef, () => setOpen(false));
  useScrollActive(open, activeIndex, menuRef);

  function pick(person: DirectoryPerson) {
    setSelected(person);
    setQuery(labelFor(person));
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (matches.length === 0) return;
      setActiveIndex((current) => (current + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
      return;
    }
    if (event.key === "Enter" && open && matches[activeIndex]) {
      event.preventDefault();
      pick(matches[activeIndex]!);
      return;
    }
    if (event.key === "Escape") setOpen(false);
  }

  return (
    <div ref={rootRef} className={`relative min-w-0 flex-1 ${open ? "z-30" : ""}`}>
      <input type="hidden" name="username" value={selected?.username ?? ""} />
      <input
        value={query}
        disabled={disabled}
        placeholder="Search by name or username"
        role="combobox"
        aria-label="Search people"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        required
        className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
        onChange={(event) => {
          setQuery(event.target.value);
          setSelected(null);
          setActiveIndex(0);
          setOpen(true);
        }}
        onPointerDown={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {open ? (
        <ul
          ref={(node) => {
            menuRef.current = node;
            placeMenu(rootRef.current, node);
          }}
          id={listId}
          role="listbox"
          className={menuClass}
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">No matching people</li>
          ) : (
            matches.map((person, index) => (
              <li
                key={person.id}
                role="option"
                aria-selected={selected?.id === person.id}
                data-index={index}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(person);
                }}
                className={`cursor-pointer rounded-lg px-3 py-2 ${
                  selected?.id === person.id
                    ? "bg-brand font-medium text-brand-foreground"
                    : index === activeIndex
                      ? "bg-muted text-foreground"
                      : "text-foreground"
                }`}
              >
                <span className="block truncate font-medium">{person.name}</span>
                {person.name !== person.username ? (
                  <span className={`block truncate text-xs ${selected?.id === person.id ? "text-brand-foreground/80" : "text-muted-foreground"}`}>
                    {person.username}
                  </span>
                ) : null}
              </li>
            ))
          )}
          {hiddenCount > 0 ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">{hiddenCount} more. Keep typing to narrow the list.</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function labelFor(person: DirectoryPerson): string {
  return person.name === person.username ? person.username : `${person.name} (${person.username})`;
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

function placeMenu(root: HTMLDivElement | null, menu: HTMLUListElement | null) {
  if (!root || !menu) return;
  const rootRect = root.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rootRect.bottom;
  const spaceAbove = rootRect.top;
  const up = spaceBelow < menu.offsetHeight + 8 && spaceAbove > spaceBelow;
  menu.style.top = up ? "auto" : "calc(100% + 0.25rem)";
  menu.style.bottom = up ? "calc(100% + 0.25rem)" : "auto";
}

function useScrollActive(open: boolean, activeIndex: number, menuRef: React.RefObject<HTMLUListElement | null>) {
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, menuRef]);
}
