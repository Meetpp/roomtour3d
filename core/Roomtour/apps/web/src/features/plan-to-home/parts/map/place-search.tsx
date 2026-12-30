"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { searchPlaces, type MapPlace } from "@/api";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useFormErrors } from "@/hooks/use-form-errors";
import { en } from "@/i18n/en";
import { messageOf } from "../../use-plan";

const TYPING_REST_MS = 350;
const SHORTEST = 3;

/** Finds any place in the world while a person types. It only moves the map. */
export function PlaceSearch({ onFound }: { onFound: (place: MapPlace, words: string) => void }) {
  const { errors, check, clear } = useFormErrors();
  const [text, setText] = useState("");
  const [found, setFound] = useState<MapPlace[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef(0);
  // An old answer can come after a new one.
  const latest = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function search(words: string) {
    window.clearTimeout(timer.current);
    const mine = ++latest.current;
    setBusy(true);
    setError("");
    try {
      const places = await searchPlaces(words);
      if (mine === latest.current) setFound(places);
    } catch (cause) {
      if (mine === latest.current) setError(messageOf(cause));
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }

  function type(value: string) {
    setText(value);
    window.clearTimeout(timer.current);
    const words = value.trim();
    if (words.length >= SHORTEST) {
      timer.current = window.setTimeout(() => void search(words), TYPING_REST_MS);
      return;
    }
    latest.current++;
    setBusy(false);
    setFound(null);
  }

  return (
    <div className="relative">
      <form
        noValidate
        onInput={clear}
        onSubmit={(event) => {
          event.preventDefault();
          if (check(event.currentTarget)) void search(text.trim());
        }}
        className="space-y-1.5"
      >
        <Label htmlFor="map-place" className="text-sm leading-normal">{en.planPlace.question}</Label>
        <div className="flex gap-2">
          <Input
            id="map-place" className="h-10 min-w-0 flex-1" value={text} required minLength={SHORTEST} maxLength={200} autoComplete="off"
            placeholder="Any city, street or landmark in the world"
            aria-invalid={Boolean(errors["map-place"])} aria-describedby={errors["map-place"] ? "map-place-error" : undefined}
            onChange={(event) => type(event.target.value)}
          />
          <Button type="submit" variant="outline" className="h-10" disabled={busy}>
            {busy ? <Spinner /> : <Search className="size-4" />}
            Search
          </Button>
        </div>
        <FieldError id="map-place-error">{errors["map-place"]}</FieldError>
      </form>
      {error && <p role="alert" className="pt-1.5 text-sm text-destructive">{error}</p>}
      {found?.length === 0 && <p role="status" className="pt-1.5 text-sm text-muted-foreground">We found no such place. Try the area and the city.</p>}
      {found && found.length > 0 && (
        // Over the map, so the page does not move while a person types.
        <ul aria-label="Places" className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-2xl bg-popover p-1 shadow-overlay">
          {found.map((place) => (
            <li key={place.id}>
              <Button
                variant="ghost" className="h-auto min-h-10 w-full justify-start gap-2 rounded-lg text-left whitespace-normal"
                onClick={() => {
                  setFound(null);
                  setText(place.name);
                  onFound(place, text.trim());
                }}
              >
                <MapPin className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block">{place.name}</span>
                  {place.detail && <span className="block text-xs font-normal text-muted-foreground">{place.detail}</span>}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
