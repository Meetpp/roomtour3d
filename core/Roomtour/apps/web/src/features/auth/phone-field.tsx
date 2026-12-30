import { useEffect, useRef, useState } from "react";
import { CountryCode } from "@/features/F20/country-code";
import { internationalPhone, splitPhone } from "@/features/F20/leads";
import { guessCountry } from "@/features/F20/phone-countries";
import { en } from "@/i18n/en";
import { t } from "@/messages";
import { countryName } from "./countries";
import { Field } from "./parts";

/**
 * A phone number with its country code in front. The form gets `phone` with the code, for example +919876543210.
 * `country` is the answer to "Country". The code follows it until the person chooses a code.
 */
export function PhoneField({ country, saved = "" }: { country: string; saved?: string }) {
  const [start] = useState(() => splitPhone(saved));
  const [guess] = useState(guessCountry);
  const [chosen, setChosen] = useState(start.country);
  const [typed, setTyped] = useState(start.phone);
  const input = useRef<HTMLInputElement>(null);
  const code = chosen || country || guess;
  const number = internationalPhone(typed, code);
  const wrong = !!typed.trim() && !number;

  // useFormErrors shows `data-error` for it.
  useEffect(() => input.current?.setCustomValidity(wrong ? "wrong" : ""), [wrong]);

  return (
    <div>
      <Field
        ref={input}
        label={en.auth.phone}
        name="phoneNumber"
        type="tel"
        maxLength={30}
        autoComplete="tel"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        data-error={
          typed.trim().startsWith("+")
            ? t("interest.error.phone.code")
            : t("interest.error.phone.wrong", { country: countryName(code) })
        }
        before={
          <CountryCode
            className="h-[var(--field-h,3rem)] bg-surface-2 dark:bg-surface-2"
            value={code}
            onChange={(next) => {
              setChosen(next);
              // An error about the old code goes away.
              input.current?.dispatchEvent(new Event("input", { bubbles: true }));
            }}
          />
        }
      />
      <input type="hidden" name="phone" value={number ?? typed} />
    </div>
  );
}
