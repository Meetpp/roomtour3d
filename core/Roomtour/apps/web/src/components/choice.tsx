"use client";

import { Fragment, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { t } from "@/messages";

// The two dropdowns of the app, with the same look. `Choice` is for a short list, and
// `SearchChoice` is for a long one, such as the currencies.

export type ChoiceOption = { value: string; label: string; disabled?: boolean; group?: string };

type ChoiceProps = {
  options: ChoiceOption[];
  value: string;
  onValue: (value: string) => void;
  /** For a `Label` with `htmlFor`. Without a label, give `aria-label`. */
  id?: string;
  disabled?: boolean;
  /** For the closed dropdown. */
  className?: string;
  /** The name in the form. */
  name?: string;
  /** The choice is required, and this is the error when it is empty (useFormErrors). */
  missing?: string;
  /** For the autofill of the browser. */
  autoComplete?: string;
  /** An icon in front of the text. */
  icon?: ReactNode;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

// The height is not `h-control`: `cn` does not know that name, so a page could not give another height.
const TRIGGER =
  "h-(--spacing-control) w-full min-w-0 rounded-lg pr-3 pl-3.5 font-normal data-[size=default]:h-(--spacing-control)";
const POPUP = "rounded-2xl p-1 shadow-overlay";
const ITEM = "min-h-control cursor-pointer rounded-lg pl-3";

/** The hidden field that holds the value in a form. */
function useField(missing?: string) {
  const input = useRef<HTMLInputElement>(null);
  return {
    ref: (element: HTMLInputElement | null) => {
      input.current = element;
      if (element && missing) element.dataset.missing = missing;
    },
    /** A form with `onInput={clear}` (useFormErrors) must hear about a choice, as with a typed text. */
    changed: () => input.current?.dispatchEvent(new Event("input", { bubbles: true })),
  };
}

export function Choice({
  options,
  value,
  onValue,
  disabled,
  className,
  name,
  missing,
  autoComplete,
  icon,
  ...trigger
}: ChoiceProps) {
  const field = useField(missing);
  const groups = [...new Set(options.map((option) => option.group))];
  const item = (option: ChoiceOption) => (
    <SelectItem
      key={option.value}
      value={option.value}
      disabled={option.disabled}
      className={cn(ITEM, "focus:bg-surface-hover focus:text-foreground not-data-[variant=destructive]:focus:**:text-foreground")}
    >
      {option.label}
    </SelectItem>
  );
  return (
    <Select
      items={options}
      // An empty value is a choice too, for example "All statuses".
      value={value}
      onValueChange={(next) => {
        onValue(next ?? "");
        field.changed();
      }}
      disabled={disabled}
      // A page behind an open dropdown can still scroll, as with the dropdown of the browser.
      modal={false}
      name={name}
      required={!!missing}
      autoComplete={autoComplete}
      inputRef={field.ref}
    >
      <SelectTrigger data-choice="" className={cn(TRIGGER, className)} {...trigger}>
        {icon}
        <SelectValue className="min-w-0 truncate" />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start" className={cn(POPUP, "max-h-[min(var(--available-height),20rem)] w-max max-w-(--available-width) min-w-(--anchor-width)")}>
        {groups.map((group, index) =>
          group ? (
            <SelectGroup key={group}>
              <SelectLabel className="px-3 py-1.5">{group}</SelectLabel>
              {options.filter((option) => option.group === group).map(item)}
            </SelectGroup>
          ) : (
            <Fragment key={index}>{options.filter((option) => !option.group).map(item)}</Fragment>
          ),
        )}
      </SelectContent>
    </Select>
  );
}

export function SearchChoice({
  options,
  value,
  onValue,
  disabled,
  className,
  name,
  missing,
  autoComplete,
  icon,
  placeholder,
  ...trigger
}: ChoiceProps & { /** While nothing is chosen. */ placeholder?: string }) {
  const field = useField(missing);
  const chosen = options.find((option) => option.value === value) ?? null;
  return (
    <Combobox
      items={options}
      autoHighlight
      disabled={disabled}
      value={chosen}
      onValueChange={(option: ChoiceOption | null) => {
        if (!option) return;
        onValue(option.value);
        field.changed();
      }}
      name={name}
      required={!!missing}
      autoComplete={autoComplete}
      inputRef={field.ref}
      isItemEqualToValue={(one: ChoiceOption, other: ChoiceOption) => one.value === other.value}
    >
      <ComboboxTrigger
        render={<Button variant="outline" className={cn(TRIGGER, "justify-between", className)} />}
        data-choice=""
        {...trigger}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate text-left">{chosen?.label ?? placeholder}</span>
      </ComboboxTrigger>
      <ComboboxContent className={cn(POPUP, "w-[max(var(--anchor-width),18rem)] min-w-0")}>
        <ComboboxInput showTrigger={false} aria-label={t("choice.search")} placeholder={t("choice.search")} />
        <ComboboxEmpty>{t("choice.none")}</ComboboxEmpty>
        <ComboboxList>
          {(option: ChoiceOption) => (
            <ComboboxItem
              key={option.value}
              value={option}
              className={cn(ITEM, "data-highlighted:bg-surface-hover data-highlighted:text-foreground not-data-[variant=destructive]:data-highlighted:**:text-foreground")}
            >
              <span className="min-w-0 truncate">{option.label}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
