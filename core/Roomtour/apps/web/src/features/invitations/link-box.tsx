"use client";

import { useRef, useState } from "react";
import { Copy, MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dayOf } from "@/features/auth/parts";
import { en } from "@/i18n/en";

const t = en.invitations;

// Hidden for now. Set it to true to show "Send on WhatsApp" again.
const SHOW_WHATSAPP: boolean = false;

/** A new link. The server keeps only a hash of it, so it can be shown only now. */
export function LinkBox({
  name,
  link,
  business,
  expiresAt,
  emailSent,
  onClose,
}: {
  name: string;
  link: string;
  business: string;
  expiresAt: string;
  emailSent: boolean;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const until = dayOf(expiresAt);
  // The person picks the chat in WhatsApp. Nothing is sent before that.
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(t.whatsappText(business, until, link))}`;
  const field = useRef<HTMLInputElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setNote(t.copied);
    } catch {
      // The clipboard needs HTTPS or localhost. On plain HTTP, copy the selected text of the field.
      field.current?.focus();
      field.current?.select();
      setNote(document.execCommand("copy") ? t.copied : t.copyByHand);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl bg-surface-1 p-4 ring-1 ring-ring sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-medium break-words">{(emailSent ? t.sentTitle : t.linkTitle)(name)}</h2>
          <p className="text-sm text-muted-foreground">{emailSent ? t.sentText : t.linkText}</p>
          <p className="text-sm text-muted-foreground">{t.linkEnds(until)}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-control shrink-0 rounded-full"
          aria-label={t.close}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          ref={field}
          readOnly
          value={link}
          aria-label={t.linkLabel}
          className="h-10 min-w-0 flex-1 basis-60 rounded-full px-4"
          onFocus={(event) => event.target.select()}
        />
        <Button variant="secondary" className="h-10 rounded-full px-4" onClick={copy}>
          <Copy />
          {t.copy}
        </Button>
        {SHOW_WHATSAPP && (
          <Button
            variant="outline"
            className="h-10 rounded-full px-4"
            nativeButton={false}
            render={<a href={whatsapp} target="_blank" rel="noopener noreferrer" />}
          >
            <MessageCircle />
            {t.whatsapp}
          </Button>
        )}
      </div>
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {note}
      </p>
    </section>
  );
}
