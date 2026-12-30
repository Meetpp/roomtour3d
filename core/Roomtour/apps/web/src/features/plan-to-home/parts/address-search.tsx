"use client";

import { useId, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { findAddress, type FoundAddress, type PlanHome } from "@/api";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { messageOf } from "../use-plan";

const t = en.planPlace;

/** The one address field of a plan: type, search, and select an answer. That also puts the home on the map. */
export function AddressSearch(props: { address: PlanHome["address"]; disabled: boolean; onFound: (address: FoundAddress) => void; children?: React.ReactNode }) {
  // A new address from the map starts the field again.
  return <Fields key={props.address?.name ?? ""} {...props} />;
}

function Fields({ address, disabled, onFound, children }: Parameters<typeof AddressSearch>[0]) {
  const id = useId();
  const { errors, check, clear } = useFormErrors();
  const [text, setText] = useState(address?.name ?? "");
  const [found, setFound] = useState<FoundAddress[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check(event.currentTarget)) return;
    setBusy(true);
    setError("");
    setFound(null);
    try {
      setFound((await findAddress(text.trim())).data);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <form noValidate onSubmit={search} onInput={clear} className="space-y-1.5">
        <Label htmlFor={id} className="text-xs text-muted-foreground">{t.address}</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={id} name="address" className="h-10 min-w-48 flex-1" value={text} disabled={disabled} required minLength={3} maxLength={200}
            autoComplete="off" placeholder={t.placeholder} aria-invalid={Boolean(errors.address)}
            aria-describedby={errors.address ? `${id}-error` : undefined}
            onChange={(event) => { setText(event.target.value); setFound(null); }}
          />
          <Button type="submit" variant="outline" className="h-10" disabled={disabled || busy}>
            {busy ? <Spinner /> : <Search className="size-4" />}
            {t.search}
          </Button>
          {children}
        </div>
        <FieldError id={`${id}-error`}>{errors.address}</FieldError>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {found?.length === 0 && <p role="status" className="text-sm text-muted-foreground">{t.none}</p>}
      {found && found.length > 0 && (
        <ul aria-label={t.results} className="space-y-1">
          {found.map((one) => (
            <li key={`${one.lat},${one.lon}`}>
              <Button
                variant="ghost" className="h-auto min-h-10 w-full justify-start gap-2 rounded-lg text-left whitespace-normal"
                onClick={() => { setFound(null); onFound(one); }}
              >
                <MapPin className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">{one.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">{typeof address?.lat === "number" ? t.set : t.notSet}</p>
      {found && <p className="text-xs text-muted-foreground">{t.source}</p>}
    </div>
  );
}
