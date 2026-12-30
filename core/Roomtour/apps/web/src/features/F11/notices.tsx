import { Info } from "lucide-react";

/** What a visitor must know about this home, in normal text size, because it is important on a phone too. */
export function Notices({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {notes.map((note) => (
        <li key={note} className="flex items-center gap-2 rounded-2xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
          <Info aria-hidden className="size-4 shrink-0" />
          {note}
        </li>
      ))}
    </ul>
  );
}
