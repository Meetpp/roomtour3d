"use client";

import { Building2, MapPin } from "lucide-react";
import { useState } from "react";
import type { Business, BusinessForm, BusinessKind, ProjectCount } from "@/api";
import { en } from "@/i18n/en";
import { COUNTRIES, countryName } from "./countries";
import { Field, SelectField } from "./parts";
import { PhoneField } from "./phone-field";

const t = en.auth;

const choices = (words: Record<string, string>) => Object.entries(words).map(([value, label]) => ({ value, label }));
const COUNTRY_CHOICES = COUNTRIES.map(({ code, name }) => ({ value: code, label: name }));
const YES_NO = [
  { value: "yes", label: t.yes },
  { value: "no", label: t.no },
];

/**
 * The questions about a business: at the sign-up, and again after a refusal. The API checks them again.
 * `inGrid`: the parent is a grid, and each question is one cell of it.
 */
export function BusinessFields({ business, inGrid = false }: { business?: Business; inGrid?: boolean }) {
  const architect = business?.has_architect;
  const [country, setCountry] = useState(business?.country ?? "");
  return (
    <div className={inGrid ? "contents" : "space-y-4"}>
      <Field
        icon={Building2}
        label={t.businessName}
        name="businessName"
        maxLength={150}
        autoComplete="organization"
        defaultValue={business?.name}
      />
      <SelectField label={t.kind} name="kind" options={choices(t.kinds)} defaultValue={business?.kind ?? ""} />
      <div className={inGrid ? "contents" : "grid gap-4 sm:grid-cols-2"}>
        <SelectField
          label={t.projectCount}
          name="projectCount"
          options={choices(t.projectCounts)}
          defaultValue={business?.project_count ?? ""}
        />
        <SelectField
          label={t.hasArchitect}
          name="hasArchitect"
          options={YES_NO}
          defaultValue={architect == null ? "" : architect ? "yes" : "no"}
        />
        <SelectField
          label={t.country}
          name="country"
          autoComplete="country"
          options={COUNTRY_CHOICES}
          defaultValue={country}
          onValue={setCountry}
        />
        <Field
          icon={MapPin}
          label={t.city}
          name="city"
          maxLength={100}
          pattern=".*\p{L}.*"
          data-error={t.cityError}
          autoComplete="address-level2"
          defaultValue={business?.city}
        />
      </div>
      <PhoneField country={country} saved={business?.phone} />
    </div>
  );
}

/** The form data as the API wants it. */
export const businessOf = (data: Record<string, string>): BusinessForm => ({
  name: data.businessName,
  kind: data.kind as BusinessKind,
  project_count: data.projectCount as ProjectCount,
  has_architect: data.hasArchitect === "yes",
  country: data.country,
  city: data.city,
  phone: data.phone,
});

/** The answers with their questions, to read. An old business did not get the questions. */
export function answersOf(business: Business): [label: string, value: string][] {
  const { kind, project_count, has_architect, country } = business;
  return [
    [t.kind, kind ? t.kinds[kind] : t.notGiven],
    [t.projectCount, project_count ? t.projectCounts[project_count] : t.notGiven],
    [t.hasArchitect, has_architect == null ? t.notGiven : has_architect ? t.yes : t.no],
    [t.country, country ? countryName(country) : t.notGiven],
  ];
}
