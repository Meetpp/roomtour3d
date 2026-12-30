"use client";

import { useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";

const t = en.access;
const COPIED_MS = 2500;
/** A full line under the buttons. It has no width of its own, so a long text does not move the buttons. */
const UNDER = "w-0 min-w-full text-sm text-muted-foreground";

/** On a phone, a `compact` button is narrow and shows a short word. */
export const pill = (compact: boolean) => cn("h-10 rounded-full px-4", compact && "max-sm:flex-auto max-sm:px-2.5");

/** The text of a button. With `short`, a phone shows that word, and a screen reader still says the full text. */
export function PillText({ text, short }: { text: string; short?: string | false }) {
  if (!short) return <span>{text}</span>;
  return (
    <>
      <span className="max-sm:sr-only">{text}</span>
      <span aria-hidden className="sm:hidden">{short}</span>
    </>
  );
}

/**
 * Copy a link, or send it with WhatsApp. `main` makes "Copy" the main action of the screen.
 * `note`: what the person must know about the link that they just copied or sent.
 */
export function LinkButtons({ url, project, note, main = false, compact = false }: {
  url: string;
  project: string;
  note?: string | false;
  main?: boolean;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [used, setUsed] = useState(false);

  async function copy() {
    setUsed(true);
    try {
      await navigator.clipboard.writeText(url);
      setFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_MS);
    } catch {
      setFailed(true); // The clipboard needs HTTPS or localhost.
    }
  }

  return (
    <>
      <Button
        variant={main ? "default" : "secondary"}
        // The width stays when the text changes.
        className={cn(pill(compact), compact ? "sm:min-w-36" : "min-w-36")}
        data-track-action="copy_link"
        onClick={copy}
      >
        {copied ? <Check /> : <Copy />}
        <PillText
          text={copied ? en.invitations.copied : t.copyLink}
          short={compact && (copied ? en.invitations.copied : t.copyShort)}
        />
      </Button>
      <Button
        variant="secondary"
        className={pill(compact)}
        data-track-action="whatsapp"
        nativeButton={false}
        render={
          <a
            target="_blank"
            rel="noopener noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(t.whatsappText(project, url))}`}
            onClick={() => setUsed(true)}
          />
        }
      >
        <MessageCircle />
        <PillText text={t.whatsapp} short={compact && t.whatsappShort} />
      </Button>
      <span role="status" className="sr-only">{copied && en.invitations.copied}</span>
      {used && note && <p role="status" className={UNDER}>{note}</p>}
      {failed && (
        <p role="alert" className={UNDER}>
          {compact ? t.copyAddress : en.invitations.copyByHand}
        </p>
      )}
    </>
  );
}
