"use client";

import { useEffect, useRef, useState } from "react";
import type { Group } from "@/lib/groups";
import type { Category } from "@/lib/types";

type Props = {
  groups: Group[];
  cats: Category[];
  /** Selected group ids, separated by commas. */
  group: string;
  /** "all" (every category of the selected groups) or category ids separated by commas. */
  cat: string;
  onChange: (group: string, cat: string) => void;
};

const MENU_WIDTH = 260;

/**
 * Group buttons. Tapping a name selects or removes the group. A selected group with more than one
 * category has a ▾ that opens a checklist of that group's categories.
 */
export function GroupBar({ groups, cats, group, cat, onChange }: Props) {
  const [open, setOpen] = useState<{ id: string; left: number; top: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const selected = new Set(group.split(","));
  const members = (g: string) => cats.filter((c) => c.groups?.includes(g));
  const inGroups = (gs: Set<string>) => cats.filter((c) => c.groups?.some((g) => gs.has(g))).map((c) => c.id);
  const ticked = new Set(cat === "all" ? inGroups(selected) : cat.split(","));
  const tickedIn = (g: string, t: Set<string>) => members(g).filter((c) => t.has(c.id)).length;

  function commit(gs: Set<string>, t: Set<string>) {
    const all = inGroups(gs);
    const kept = all.filter((id) => t.has(id));
    onChange(
      groups
        .filter((g) => gs.has(g.id))
        .map((g) => g.id)
        .join(","),
      kept.length === all.length ? "all" : kept.join(","),
    );
  }

  function toggleGroup(id: string) {
    const gs = new Set(selected);
    const t = new Set(ticked);
    if (gs.has(id)) {
      if (gs.size === 1) return; // At least one group stays selected.
      gs.delete(id);
      if (open?.id === id) setOpen(null);
    } else {
      gs.add(id);
      for (const c of members(id)) t.add(c.id);
    }
    commit(gs, t);
  }

  // A category can be unticked unless that would leave a selected group with nothing ticked.
  const canUntick = (id: string) => {
    const t = new Set(ticked);
    t.delete(id);
    return [...selected].every((g) => members(g).length === 0 || tickedIn(g, t) > 0);
  };

  function flip(id: string) {
    const t = new Set(ticked);
    if (t.has(id)) {
      if (!canUntick(id)) return;
      t.delete(id);
    } else t.add(id);
    commit(selected, t);
  }

  function tickAll(g: string) {
    const t = new Set(ticked);
    for (const c of members(g)) t.add(c.id);
    commit(selected, t);
  }

  function toggleMenu(id: string, button: HTMLElement) {
    if (open?.id === id) return setOpen(null);
    const box = wrap.current!.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    const left = b.right - box.left - MENU_WIDTH;
    // The buttons wrap, so open the menu under the row of the button that was tapped.
    setOpen({ id, left: Math.max(0, Math.min(left, box.width - MENU_WIDTH)), top: b.bottom - box.top + 4 });
  }

  const openGroup = open ? groups.find((g) => g.id === open.id) : null;

  return (
    <div className="group-bar" ref={wrap}>
      <div className="tabs">
        {groups.map((g) => {
          const on = selected.has(g.id);
          const total = members(g.id).length;
          const n = tickedIn(g.id, ticked);
          const menu = on && total > 1;
          return (
            <span key={g.id} className={`tab small split g-${g.id}${on ? " active" : ""}`}>
              <button type="button" aria-pressed={on} onClick={() => toggleGroup(g.id)}>
                {g.name}
                {menu && n < total ? <span className="count">{` ${n}/${total}`}</span> : null}
              </button>
              {menu ? (
                <button
                  type="button"
                  className="caret"
                  aria-label={`${g.name} categories`}
                  aria-expanded={open?.id === g.id}
                  onClick={(e) => toggleMenu(g.id, e.currentTarget)}
                >
                  ▾
                </button>
              ) : null}
            </span>
          );
        })}
      </div>
      {open && openGroup ? (
        <div className="multi-menu" style={{ left: open.left, top: open.top, width: MENU_WIDTH }} role="group" aria-label={`${openGroup.name} categories`}>
          <label className="multi-item">
            <input type="checkbox" checked={tickedIn(open.id, ticked) === members(open.id).length} onChange={() => tickAll(open.id)} />
            All
          </label>
          {members(open.id).map((c) => (
            <label key={c.id} className="multi-item">
              <input
                type="checkbox"
                checked={ticked.has(c.id)}
                disabled={ticked.has(c.id) && !canUntick(c.id)}
                onChange={() => flip(c.id)}
              />
              {c.name}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}
