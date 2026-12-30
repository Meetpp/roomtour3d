"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { Skeleton } from "@/components/ui/skeleton";
import type { Palette } from "./materials";
import { drawPicture, type Picture } from "./thumbs";

export const PictureColours = createContext<Palette | null>(null);

function Thumb({ picture }: { picture: Picture }) {
  const colours = useContext(PictureColours);
  const [url, setUrl] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const key = JSON.stringify(picture);
  // Only a picture that is almost on the screen loads its models.
  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "300px" });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    let on = true;
    // Without 3D there is no picture. The name below it still says what it is.
    if (colours && near) drawPicture(JSON.parse(key) as Picture, colours).then((u) => on && setUrl(u), () => {});
    return () => { on = false; };
  }, [key, colours, near]);
  // eslint-disable-next-line @next/next/no-img-element -- drawn in the browser, there is no file to optimise
  return url ? <img src={url} alt="" draggable={false} className="aspect-4/3 w-full object-cover" /> : <div ref={box}><Skeleton className="aspect-4/3 w-full rounded-none" /></div>;
}

/** Options as pictures. The name is below each one. */
export function PictureChoice<T extends string>({
  label, value, options, onChange, onDrag, columns = 2,
}: {
  label: string;
  value: T | null;
  options: { value: T; label: string; picture: Picture; suggested?: boolean }[];
  onChange: (value: T) => void;
  /** The user starts to drag the picture. */
  onDrag?: (value: T) => void;
  columns?: 2 | 3;
}) {
  return (
    <div role="group" aria-label={label} className={cn("grid gap-2", columns === 3 ? "grid-cols-3" : "grid-cols-2")}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          draggable={!!onDrag} onDragStart={onDrag && ((e) => {
            e.dataTransfer.effectAllowed = "copy";
            e.dataTransfer.setData("text/plain", o.label);
            // The picture hangs beside the pointer, so the item in the 3D view stays visible.
            e.dataTransfer.setDragImage(e.currentTarget, -16, -16);
            onDrag(o.value);
          })}
          className={cn(
            "relative overflow-hidden rounded-2xl bg-surface-2 text-left transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
            "hover:bg-surface-hover focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none",
            o.value === value && "ring-2 ring-accent",
            onDrag && "cursor-grab active:cursor-grabbing",
          )}>
          <Thumb picture={o.picture} />
          {o.value === value && <Check className="absolute top-2 right-2 size-5 rounded-full bg-background p-0.5 text-foreground" />}
          <span className="block px-3 py-2 text-sm leading-tight">
            {o.label}
            {o.suggested && <span className="block text-sm text-success">{t("design.suggested")}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Colours of real paint and fabric, not colours of the screen design. */
export function Swatches({ label, value, options, onChange }: {
  label: string; value: string; options: { hex: string; name: string }[]; onChange: (hex: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-6 gap-2">
      {options.map((p) => (
        <button key={p.hex} type="button" aria-pressed={p.hex === value} aria-label={p.name} title={p.name} onClick={() => onChange(p.hex)}
          style={{ backgroundColor: p.hex }}
          className={cn("grid aspect-square place-items-center rounded-lg ring-1 ring-border-strong focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none",
            p.hex === value && "ring-3 ring-ring")}>
          {p.hex === value && <Check className="size-5 rounded-full bg-background p-0.5 text-foreground" />}
        </button>
      ))}
    </div>
  );
}
