"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Minus, Plus, Search } from "lucide-react";
import { findAddress, getRates, MAPBOX_TOKEN, type FoundAddress, type Saved, type Rates } from "@/api";
import { t } from "@/messages";
import { Choice } from "@/components/choice";
import { FieldError } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Spinner } from "@/components/ui/spinner";
import { MapButton } from "../plan-to-home/parts/map/map-button";
import { directionName, money } from "./format";
import type { Home, Level, Place } from "./home";
import { Note, Section } from "./parts";
import { MAX_FLOORS, type HomeState } from "./state";
import { toDirection } from "./vastu";

export function HomePanel({
  home, level, state, onFloors, onChange, onPlace,
}: {
  home: Home;
  level: Level;
  state: HomeState;
  onFloors: (floors: number) => void;
  onChange: (part: Partial<HomeState>) => void;
  onPlace: (place: Omit<Place, "timezone">) => void;
}) {
  const flat = home.kind === "flat";
  const count = flat ? state.unitFloor : state.floors;
  const [min, max] = flat ? [0, home.floors] : [1, MAX_FLOORS];
  /** The rooms for the map, which measures in centimetres. */
  const mapHome = useMemo(() => ({
    id: home.id, name: home.name, source: "", wallHeight: home.ceiling * 100,
    rooms: level.rooms.map((r) => ({ id: r.id, name: r.name, x: r.x * 100, y: r.y * 100, width: r.w * 100, depth: r.d * 100, confidence: 1, openings: [] })),
  }), [home, level]);
  const setCount = (n: number) => (flat ? onChange({ unitFloor: n }) : onFloors(n));

  return (
    <div className="space-y-5">
      {/* An uploaded plan (F1) has no price. */}
      {home.price.amount > 0 && <Price price={home.price} />}
      <Section title={flat ? t("unitFloor.title") : t("floors.title")} text={flat ? undefined : t("floors.text")}>
        <div className="flex items-center gap-3">
          <Button variant="secondary" size="icon" className="size-control rounded-full" aria-label={t("floors.less")} data-track="floor_view"
            disabled={count <= min} onClick={() => setCount(count - 1)}>
            <Minus />
          </Button>
          <span aria-live="polite" className="min-w-8 text-center text-base">
            {flat ? t("unitFloor.value", { floor: count, floors: home.floors }) : count}
          </span>
          <Button variant="secondary" size="icon" className="size-control rounded-full" aria-label={t("floors.more")} data-track="floor_view"
            disabled={count >= max} onClick={() => setCount(count + 1)}>
            <Plus />
          </Button>
        </div>
      </Section>
      <Section title={t("north.title")} text={t("north.text", {
        direction: directionName(toDirection(state.northDeg)), degrees: state.northDeg,
      })}>
        <Slider aria-label={t("north.title")} value={[state.northDeg]} min={0} max={355} step={5} className="py-2"
          onValueChange={(v) => onChange({ northDeg: Array.isArray(v) ? v[0] : v })} />
      </Section>
      <Address place={state.place} onPlace={onPlace} map={MAPBOX_TOKEN && (
        <MapButton home={mapHome} site={{
          address: state.place, northDeg: state.northDeg, saving: false, error: null,
          save: ({ address, northDeg }) => {
            if (address && address.lat !== null && address.lon !== null) onPlace({ name: address.name, lat: address.lat, lon: address.lon });
            if (typeof northDeg === "number") onChange({ northDeg });
          },
        }} />
      )} />
    </div>
  );
}

const CURRENCIES = ["INR", "GBP", "USD", "EUR", "AED", "AUD", "SGD", "CAD", "SAR", "CNY", "JPY"];

function Price({ price }: { price: Home["price"] }) {
  const [currency, setCurrency] = useState(price.currency);
  const [rates, setRates] = useState<Saved<Rates> | null>(null);
  const [error, setError] = useState("");
  const other = currency !== price.currency;

  useEffect(() => {
    if (!other || rates) return;
    let on = true;
    getRates(price.currency).then(
      (r) => on && (setRates(r), setError("")),
      (e: Error) => on && setError(e.message),
    );
    return () => { on = false; };
  }, [other, rates, price.currency]);

  const rate = rates?.data.rates[currency];
  return (
    <Section title={t("price.title")}>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          {other && !rate && !error
            ? <Skeleton className="h-7 w-36" />
            : <p className="text-xl" aria-live="polite">{other && rate ? money(price.amount * rate, currency) : money(price.amount, price.currency)}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="currency">{t("price.currency")}</Label>
          <Choice
            id="currency"
            value={currency}
            onValue={(next) => { setError(""); setCurrency(next); }}
            options={CURRENCIES.map((code) => ({ value: code, label: code }))}
            className="w-28"
          />
        </div>
      </div>
      {other && rates && rate && (
        <Note>
          {t("price.original", { price: money(price.amount, price.currency) })}<br />
          {rates.stale && <>{t("price.saved")}<br /></>}
          <a className="text-accent hover:underline" href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">
            {t("price.source", { date: new Date(rates.data.updated * 1000).toLocaleDateString("en", { dateStyle: "medium" }) })}
          </a>
        </Note>
      )}
      {other && error && (
        <Alert variant="destructive"><AlertDescription>{t("price.failed", { message: error })}</AlertDescription></Alert>
      )}
    </Section>
  );
}

function Address({ place, onPlace, map }: {
  place: Place;
  onPlace: (place: Omit<Place, "timezone">) => void;
  /** The button that opens the map. Empty when this server has no map. */
  map: ReactNode;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<FoundAddress[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");

  const fields = useFormErrors();

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fields.check(event.currentTarget)) return;
    setBusy(true);
    setError("");
    setFound(null);
    try {
      setFound((await findAddress(text)).data);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  function usePoint(event: React.FormEvent) {
    event.preventDefault();
    const a = Number(lat), o = Number(lon);
    if (!lat.trim() || !lon.trim() || !(Math.abs(a) <= 85) || !(Math.abs(o) <= 180)) return setError(t("address.wrong"));
    setError("");
    setFound(null);
    onPlace({ name: t("address.point", { lat: a, lon: o }), lat: a, lon: o });
  }

  return (
    <Section title={t("address.title")} text={place.name}>
      <form noValidate onSubmit={search} onInput={fields.clear} className="space-y-1.5">
        <Label htmlFor="address">{t("address.label")}</Label>
        <div className="flex gap-2">
          <Input id="address" className="rounded-full" value={text} minLength={3} maxLength={200} required data-missing={t("address.missing")} aria-invalid={!!fields.errors.address}
            onChange={(e) => setText(e.target.value)} />
          <Button type="submit" variant="secondary" className="rounded-full" disabled={busy}>
            {busy ? <Spinner /> : <Search />}{t("address.search")}
          </Button>
        </div>
        <FieldError>{fields.errors.address}</FieldError>
      </form>
      <div aria-live="polite">
        {found && found.length > 0 && (
          <ul className="space-y-1">
            {found.map((f) => (
              <li key={`${f.lat},${f.lon}`}>
                <Button variant="ghost" className="h-auto w-full justify-start rounded-lg py-2 text-left whitespace-normal"
                  onClick={() => { onPlace(f); setFound(null); setText(""); }}>
                  {f.name}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      </div>
      {(found?.length === 0 || error) && (
        <form onSubmit={usePoint} className="space-y-2">
          {found?.length === 0 && <p className="text-sm">{t(map ? "address.noneMap" : "address.none")}</p>}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="lat">{t("address.lat")}</Label>
              <Input id="lat" inputMode="text" value={lat} onChange={(e) => setLat(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lon">{t("address.lon")}</Label>
              <Input id="lon" inputMode="text" value={lon} onChange={(e) => setLon(e.target.value)} />
            </div>
          </div>
          <Button type="submit" variant="secondary" className="rounded-full">{t("address.use")}</Button>
        </form>
      )}
      {map}
      <Note>{t("address.source")}</Note>
    </Section>
  );
}
