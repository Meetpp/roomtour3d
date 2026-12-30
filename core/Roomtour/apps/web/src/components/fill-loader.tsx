/**
 * The loading state of a page: the word in the middle of the space it is given, filling with
 * light from left to right. It never covers the top bar or the menu. With reduced motion it is the word, already filled.
 */
export function FillLoader({ label }: { label: string }) {
  return (
    <div role="status" className="grid w-full flex-1 place-items-center">
      <span className="relative text-3xl font-medium tracking-tight">
        <span className="text-muted-foreground/30">{label}</span>
        <span aria-hidden className="absolute inset-0 animate-[var(--animate-fill)] overflow-hidden">
          <span className="block animate-[var(--animate-fill-counter)] text-foreground">{label}</span>
        </span>
      </span>
    </div>
  );
}
