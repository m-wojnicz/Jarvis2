"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Temporary: compare accent palettes on the live preview. Open any page with `?palettes` to show
 * the switcher (it then stays for the tab session). The choice is stored per device and applied
 * before paint by PALETTE_SCRIPT. Remove once a palette is chosen and baked into globals.css.
 */
export const PALETTES = [
  { id: "delft", name: "Soft Delft", swatch: "#3b5bad" },
  { id: "forest", name: "Forest", swatch: "#2f6b55" },
  { id: "navy", name: "Navy", swatch: "#2d3a66" },
] as const;

const KEY = "hw-palette";
const SHOW = "hw-palette-picker";

export const PALETTE_SCRIPT = `try{var p=localStorage.getItem('${KEY}');if(p)document.documentElement.setAttribute('data-palette',p);if(location.search.indexOf('palettes')>-1)sessionStorage.setItem('${SHOW}','1')}catch(e){}`;

export function PaletteSwitcher() {
  const [show, setShow] = useState(false);
  const [current, setCurrent] = useState<string>("delft");

  useEffect(() => {
    // Read once after hydration: the server never knows the stored palette.
    /* eslint-disable react-hooks/set-state-in-effect */
    setShow(sessionStorage.getItem(SHOW) === "1");
    setCurrent(document.documentElement.getAttribute("data-palette") ?? "delft");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  if (!show) return null;

  const pick = (id: string) => {
    setCurrent(id);
    document.documentElement.setAttribute("data-palette", id);
    localStorage.setItem(KEY, id);
  };

  return (
    <div
      role="radiogroup"
      aria-label="Colour palette"
      className="fixed bottom-5 left-1/2 z-[200] flex -translate-x-1/2 items-center gap-1 rounded-2xl bg-surface p-1.5 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--color-line),var(--shadow-float)]"
    >
      {PALETTES.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={current === p.id}
          onClick={() => pick(p.id)}
          className={cn(
            "flex h-9 items-center gap-2 rounded-xl px-3 transition-colors",
            current === p.id ? "bg-subtle" : "text-ink-2 hover:bg-hover",
          )}
        >
          <span className="size-4 rounded-md" style={{ background: p.swatch }} />
          {p.name}
        </button>
      ))}
    </div>
  );
}
