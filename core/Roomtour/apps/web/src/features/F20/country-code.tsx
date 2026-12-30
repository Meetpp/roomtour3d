import { t } from "@/messages";
import { Button } from "@/components/ui/button";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from "@/components/ui/combobox";
import { cn } from "@/lib/utils";
import { PHONE_COUNTRIES, type PhoneCountry } from "./phone-countries";

/** The country code in front of a phone number. The list finds a country by its name or its code. */
export function CountryCode({ value, onChange, className = "h-control" }: { value: string; onChange: (code: string) => void; className?: string }) {
  const chosen = PHONE_COUNTRIES.find(({ code }) => code === value) ?? null;
  return (
    <Combobox
      items={PHONE_COUNTRIES}
      autoHighlight
      value={chosen}
      onValueChange={(country: PhoneCountry | null) => country && onChange(country.code)}
      itemToStringLabel={({ name, dial }: PhoneCountry) => `${name} ${dial}`}
    >
      <ComboboxTrigger
        aria-label={t("interest.country", { country: chosen ? `${chosen.name} ${chosen.dial}` : "" })}
        render={<Button variant="outline" className={cn("shrink-0 gap-1.5 rounded-lg px-3 font-normal tabular-nums", className)} />}
      >
        {chosen && `${chosen.code} ${chosen.dial}`}
      </ComboboxTrigger>
      <ComboboxContent className="w-72">
        <ComboboxInput showTrigger={false} aria-label={t("interest.country.search")} placeholder={t("interest.country.search")} />
        <ComboboxEmpty>{t("interest.country.none")}</ComboboxEmpty>
        <ComboboxList>
          {(country: PhoneCountry) => (
            <ComboboxItem key={country.code} value={country} className="min-h-control">
              <span className="min-w-0 flex-1 truncate">{country.name}</span>
              <span className="text-muted-foreground tabular-nums">{country.dial}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
