"use client";

import { useEffect, useRef, useState } from "react";

export type Option = { id: string; label: string; section?: string };

/** A dropdown of checkboxes. An empty selection means every option. */
export function MultiSelect({ options, selected, onChange, noun }: { options: Option[]; selected: Set<string>; onChange: (ids: Set<string>) => void; noun: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const all = selected.size === 0 || selected.size === options.length;
  const label = all
    ? `All ${noun}`
    : selected.size === 1
      ? (options.find((o) => selected.has(o.id))?.label ?? "")
      : `${selected.size} ${noun}`;

  function flip(id: string) {
    // From "all", the first click keeps everything except the clicked option.
    const next = new Set(all ? options.map((o) => o.id) : selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next.size === options.length || next.size === 0 ? new Set() : next);
  }

  return (
    <div className="multi" ref={box}>
      <button type="button" className="multi-button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{label}</span>
        <span aria-hidden>▾</span>
      </button>
      {open ? (
        <div className="multi-menu" role="group" aria-label={noun}>
          <label className="multi-item">
            <input type="checkbox" checked={all} onChange={() => onChange(new Set())} />
            All
          </label>
          {options.map((o, i) => {
            const head = o.section && o.section !== options[i - 1]?.section ? o.section : null;
            return (
              <div key={o.id}>
                {head ? <div className="multi-section">{head}</div> : null}
                <label className="multi-item">
                  <input type="checkbox" checked={all || selected.has(o.id)} onChange={() => flip(o.id)} />
                  {o.label}
                </label>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
