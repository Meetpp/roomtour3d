"use client";

import { useCallback, useState, type FormEvent } from "react";
import { en } from "@/i18n/en";

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const t = en.form;
const keyOf = (control: Control) => control.name || control.id;

/** Only spaces. The browser calls that a value, but the API refuses it. */
const isBlank = (control: Control) =>
  "required" in control && control.required && control.value !== "" && !control.value.trim();

/** Our words for the rule a value breaks. The rules are the normal ones: required, min, type. */
function message(control: Control): string {
  const { validity } = control;
  const label = (control.labels?.[0]?.textContent || control.getAttribute("aria-label") || t.thisField).trim();
  const min = control.getAttribute("min");
  const max = control.getAttribute("max");
  if (control.type === "checkbox" && validity.valueMissing) return t.tick;
  if (isBlank(control)) return control.dataset.missing ?? t.required(label);
  if (validity.badInput) return t.number;
  if (validity.valueMissing) return control.dataset.missing ?? t.required(label);
  if ((validity.patternMismatch || validity.customError) && control.dataset.error) return control.dataset.error;
  if (validity.typeMismatch && control.type === "email") return t.email;
  if (validity.tooShort) return t.tooShort(control.getAttribute("minlength")!);
  if ((validity.rangeUnderflow || validity.rangeOverflow) && min && max) return t.range(min, max);
  if (validity.rangeUnderflow) return t.min(min!);
  if (validity.rangeOverflow) return t.max(max!);
  return t.invalid;
}

/**
 * Field errors in our own design, in place of the browser's bubbles. Put `noValidate` on the
 * form, call `check(form)` first on submit, give the form `onInput={clear}`, and show
 * `errors[name or id]` under each field with `FieldError`. A field with a `pattern` can bring its
 * own text in `data-error` (also for `setCustomValidity`), and an empty field in `data-missing`. CLAUDE.md, "Forms".
 */
export function useFormErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({});

  /** True when every field is right. If not, it marks them and focuses the first one. */
  function check(form: HTMLFormElement): boolean {
    const found: Record<string, string> = {};
    let first: Control | undefined;
    for (const control of Array.from(form.elements) as Control[]) {
      if (!control.willValidate || (control.validity.valid && !isBlank(control))) continue;
      found[keyOf(control)] = message(control);
      first ??= control;
    }
    setErrors(found);
    first?.focus();
    return !first;
  }

  /** A person who types in a field has seen its error. */
  function clear(event: FormEvent) {
    const key = keyOf(event.target as Control);
    setErrors((old) => (key in old ? Object.fromEntries(Object.entries(old).filter(([k]) => k !== key)) : old));
  }

  /** For a form that changes into a different one: its old errors go away, and the values stay. */
  const reset = useCallback(() => setErrors({}), []);

  return { errors, check, clear, reset };
}
