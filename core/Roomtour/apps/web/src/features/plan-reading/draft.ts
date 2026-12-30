import type { PlanReading, PlanReadingChange } from "@/api";

type CompanyDraft = { model: string; label: string; shown: boolean };

/** What the admin changed on the page and did not save yet. */
export type Draft = { mode: "engine" | "ai"; company: string | null; companies: Record<string, CompanyDraft> };

export const draftOf = (saved: PlanReading): Draft => ({
  mode: saved.mode,
  company: saved.company,
  companies: Object.fromEntries(
    saved.companies.map(({ id, model, label, shown }) => [id, { model: model ?? "", label: label ?? "", shown }]),
  ),
});

/** What the API takes. An empty text is null there. */
export const bodyOf = (draft: Draft): PlanReadingChange => ({
  mode: draft.mode,
  company: draft.company,
  companies: Object.entries(draft.companies).map(([id, { model, label, shown }]) => ({
    id, model: model || null, label: label.trim() || null, shown,
  })),
});

export const isChanged = (draft: Draft, saved: PlanReading): boolean =>
  JSON.stringify(bodyOf(draft)) !== JSON.stringify(bodyOf(draftOf(saved)));

/** The keys are not a part of the draft, so they stay. */
export const defaults = (saved: PlanReading): Draft => ({
  mode: "engine",
  company: null,
  companies: Object.fromEntries(saved.companies.map(({ id }) => [id, { model: "", label: "", shown: true }])),
});

/** This model passed the test with the key that is saved now. The same rule is in the API. */
export function isTested(model: string, id: string, saved: PlanReading): boolean {
  const company = saved.companies.find((one) => one.id === id);
  if (!company?.hasKey || !model) return false;
  return model === company.testedModel || (model === company.model && company.ready);
}

/** The list "AI to use". */
export const choices = (draft: Draft, saved: PlanReading): { id: string; label: string; ready: boolean }[] =>
  saved.companies
    .filter(({ id }) => draft.companies[id].shown)
    .map(({ id, maker }) => {
      const { model, label } = draft.companies[id];
      return { id, label: label.trim() || (model ? `${maker} - ${model}` : maker), ready: isTested(model, id, saved) };
    });
