/**
 * The format of the policy: headings (##), paragraphs, bold (**) and lists (- or 1.). Nothing else.
 * The page draws these blocks as text, so a tag or a script in the policy never runs.
 * The API refuses links and code too (check_text in apps/api/app/policy.py).
 */
export type Part = { text: string; bold: boolean };
export type Block =
  | { kind: "heading"; level: 2 | 3; parts: Part[] }
  | { kind: "paragraph"; parts: Part[] }
  | { kind: "list"; ordered: boolean; items: Part[][] };

const HEADING = /^(#{1,3})\s+(.+)$/;
const ITEM = /^\s*(?:[-*]|(\d{1,2})[.)])\s+(.+)$/;

function partsOf(text: string): Part[] {
  return text
    .split(/(\*\*\S(?:.*?\S)?\*\*)/)
    .filter(Boolean)
    .map((part) =>
      /^\*\*\S(?:.*\S)?\*\*$/.test(part) ? { text: part.slice(2, -2), bold: true } : { text: part, bold: false },
    );
}

export function blocksOf(text: string): Block[] {
  type Open = { kind: "paragraph"; lines: string[] } | { kind: "list"; ordered: boolean; lines: string[] };
  const blocks: Block[] = [];
  let open: Open | null = null;

  function close() {
    if (open?.kind === "paragraph") blocks.push({ kind: "paragraph", parts: partsOf(open.lines.join(" ")) });
    if (open?.kind === "list") blocks.push({ kind: "list", ordered: open.ordered, items: open.lines.map(partsOf) });
    open = null;
  }

  for (const line of text.split("\n")) {
    const heading = HEADING.exec(line);
    const item = ITEM.exec(line);
    if (!line.trim()) {
      close();
    } else if (heading) {
      close();
      // The page has its own h1, so "#" is a normal heading too.
      blocks.push({ kind: "heading", level: heading[1].length === 3 ? 3 : 2, parts: partsOf(heading[2].trim()) });
    } else if (item) {
      const ordered = item[1] !== undefined;
      if (open?.kind !== "list" || open.ordered !== ordered) {
        close();
        open = { kind: "list", ordered, lines: [] };
      }
      open!.lines.push(item[2].trim());
    } else if (open?.kind === "list" && /^\s/.test(line)) {
      open.lines.push(`${open.lines.pop()} ${line.trim()}`);
    } else {
      if (open?.kind !== "paragraph") {
        close();
        open = { kind: "paragraph", lines: [] };
      }
      open!.lines.push(line.trim());
    }
  }
  close();
  return blocks;
}

/** The sentence beside the checkbox: its words "Privacy Policy" open the policy. */
export function linkIn(sentence: string): { before: string; link: string; after: string } | null {
  const found = /privacy policy/i.exec(sentence);
  if (!found) return null;
  const end = found.index + found[0].length;
  return { before: sentence.slice(0, found.index), link: found[0], after: sentence.slice(end) };
}

export type Mark = "heading" | "bold" | "list";
const LINE_MARK = { heading: "## ", list: "- " };

/** What a button of the toolbar does with the selection, and the selection after it. */
export function format(text: string, start: number, end: number, mark: Mark): { text: string; start: number; end: number } {
  if (mark === "bold") {
    const isBold = text.slice(start - 2, start) === "**" && text.slice(end, end + 2) === "**";
    return isBold
      ? { text: text.slice(0, start - 2) + text.slice(start, end) + text.slice(end + 2), start: start - 2, end: end - 2 }
      : { text: `${text.slice(0, start)}**${text.slice(start, end)}**${text.slice(end)}`, start: start + 2, end: end + 2 };
  }

  // Always full lines, from the start of the first one to the end of the last one.
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const next = text.indexOf("\n", end);
  const to = next < 0 ? text.length : next;
  const lines = text.slice(from, to).split("\n");
  const own = LINE_MARK[mark];
  const isMarked = lines.every((line) => !line.trim() || line.startsWith(own));
  const changed = lines
    .map((line) => {
      if (!line.trim() && lines.length > 1) return line;
      const bare = line.replace(/^(?:#{1,3}|[-*]|\d{1,2}[.)])\s+/, "");
      return isMarked && line.trim() ? bare : own + bare;
    })
    .join("\n");
  return { text: text.slice(0, from) + changed + text.slice(to), start: from, end: from + changed.length };
}
