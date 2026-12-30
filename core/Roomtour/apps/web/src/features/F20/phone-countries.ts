import { getCountryCallingCode, isSupportedCountry, type CountryCode } from "libphonenumber-js/max";
import { COUNTRIES } from "../auth/countries";

export type PhoneCountry = { code: string; name: string; dial: string };

/** India is { code: "IN", name: "India", dial: "+91" }. In the order of the alphabet. */
export const PHONE_COUNTRIES: PhoneCountry[] = COUNTRIES.filter(({ code }) => isSupportedCountry(code)).map(
  ({ code, name }) => ({ code, name, dial: `+${getCountryCallingCode(code as CountryCode)}` }),
);

type WithZones = Intl.Locale & { getTimeZones?: () => string[] | undefined; timeZones?: string[] };

function zonesOf(country: string): string[] {
  const locale = new Intl.Locale(`und-${country}`) as WithZones;
  return locale.getTimeZones?.() ?? locale.timeZones ?? [];
}

/**
 * The country of the buyer, from the clock and the language of the device. It asks nobody and sends
 * nothing. The clock comes first: many people outside the USA use a device in "English (US)".
 */
export function guessCountry(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const spoken = new Intl.Locale(navigator.language).region ?? "";
  if (spoken && zonesOf(spoken).includes(zone)) return spoken;
  const here = PHONE_COUNTRIES.find(({ code }) => zonesOf(code).includes(zone))?.code;
  return here ?? (PHONE_COUNTRIES.some(({ code }) => code === spoken) ? spoken : "IN");
}
