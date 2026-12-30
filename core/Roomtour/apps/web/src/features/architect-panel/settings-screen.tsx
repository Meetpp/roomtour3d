"use client";

import Link from "next/link";
import { useState, type ComponentType, type ReactNode } from "react";
import { Banknote, BookOpen, Languages, Ruler, Settings as SettingsIcon, ShieldCheck } from "lucide-react";
import { Choice, SearchChoice } from "@/components/choice";
import { IconDot, IconHeading } from "@/components/icon-heading";
import { notify } from "@/components/notify";
import { HelpDialog } from "@/components/shell/help-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { SettingOption } from "@/api";
import { LANGUAGES } from "@/i18n/language";
import { PAGE } from "./parts";
import { SettingsPreview } from "./settings-preview";
import { CURRENCIES, loadSettings, saveSettings, useSettingsState, type Settings } from "./settings";

const pill = "h-control rounded-full px-5";

/** The lists until the API answers, or for a person who is not signed in. */
const FALLBACK = {
  languages: Object.entries(LANGUAGES).map(([value, label]) => ({ value, label })),
  currencies: CURRENCIES.map(([value, label]) => ({ value, label })),
  units: [
    { value: "m", label: "Metres" },
    { value: "ft", label: "Feet" },
  ],
};

export function SettingsScreen() {
  const { settings, options, source, error: loadError } = useSettingsState();
  const lists = options ?? FALLBACK;
  // What the person selected and did not save yet.
  const [draft, setDraft] = useState<Partial<Settings>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const values = { ...settings, ...draft };
  const changed = values.currency !== settings.currency || values.unit !== settings.unit || values.language !== settings.language;

  const change = (next: Partial<Settings>) => {
    setDraft((now) => ({ ...now, ...next }));
    setSaveError("");
  };

  const save = async () => {
    setSaving(true);
    setSaveError("");
    try {
      await saveSettings(draft);
      setDraft({});
      notify.success("Settings saved", { text: source === "account" ? "They count on every device." : "Only in this browser." });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const choice = (id: keyof Settings, list: SettingOption[]) => {
    // Nobody wants to scroll through all currencies.
    const List = id === "currency" ? SearchChoice : Choice;
    return (
      <List
        id={`set-${id}`}
        aria-describedby={`set-${id}-help`}
        className="h-12 bg-surface-2 data-[size=default]:h-12 dark:bg-surface-2"
        value={values[id]}
        disabled={saving}
        onValue={(value) => change({ [id]: value } as Partial<Settings>)}
        options={list}
      />
    );
  };

  if (source === "loading") {
    return (
      <div className={PAGE}>
        {head}
        <div className="space-y-5" aria-busy="true" aria-label="Loading your settings">
          <Skeleton className="h-96 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className={PAGE}>
      {head}
      {source === "failed" && (
        <Alert variant="destructive">
          <AlertTitle>Could not load the settings of your account</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{loadError}. These are the choices of this browser.</p>
            <Button variant="outline" className={pill} onClick={() => loadSettings(true)}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-3 lg:grid-rows-[auto_1fr]">
      <Group title="Your choices">
        <Row id={lists.languages.length < 2 ? undefined : "language"} icon={Languages} label="Language" help={lists.languages.length < 2 ? "More languages come later." : "The language of the app."}>
          {lists.languages.length < 2 ? (
            <p className="sm:text-right">{lists.languages[0]?.label ?? "English"}</p>
          ) : (
            choice("language", lists.languages)
          )}
        </Row>
        <Row
          id="currency"
          icon={Banknote}
          label="Currency"
          help="Automatic: each home keeps its own currency. A business pays in the currency of its phone number, and an individual in US dollars."
        >
          {choice("currency", [
            { value: "", label: "Automatic" },
            ...lists.currencies.map(({ value, label }) => ({ value, label: `${value} – ${label}` })),
          ])}
        </Row>
        <Row icon={Ruler} label="Sizes" help="Temperatures follow it: °C with metres, °F with feet.">
          <ToggleGroup
            aria-label="Sizes"
            value={[values.unit]}
            disabled={saving}
            // An empty list means the chosen unit was pressed again. Keep it.
            onValueChange={([next]) => next && change({ unit: next as Settings["unit"] })}
            spacing={1}
            className="w-full rounded-full bg-surface-2"
          >
            {lists.units.map(({ value, label }) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="h-control flex-1 rounded-full px-4 text-muted-foreground transition-colors aria-pressed:bg-surface-3 aria-pressed:text-foreground"
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Row>
        <div className="space-y-4 py-5">
          {saveError && (
            <Alert variant="destructive">
              <AlertTitle>Your changes are not saved</AlertTitle>
              <AlertDescription>{saveError}. Select “Save changes” again.</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground" role="status">
              {changed
                ? "You have changes that are not saved."
                : source === "account"
                  ? "Saved on your account, for every device."
                  : "Saved only in this browser. Sign in to keep them on your account."}
            </p>
            <div className="flex gap-2 max-sm:w-full">
              {changed && (
                <Button variant="ghost" className={`${pill} max-sm:flex-1`} disabled={saving} onClick={() => setDraft({})}>
                  Cancel
                </Button>
              )}
              <Button className={`${pill} max-sm:flex-1`} disabled={!changed || saving} onClick={save}>
                {saving && <Spinner className="size-4" />}
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        </div>
      </Group>

      <div className="lg:col-start-3 lg:row-span-2 lg:row-start-1">
        <SettingsPreview currency={values.currency} unit={values.unit} />
      </div>

      <Group title="Help and privacy">
        <Row icon={BookOpen} label="How Room Tour 3D works" help="A short list of the steps, from a floor plan to a 3D home.">
          <HelpDialog trigger={<Button variant="secondary" className={pill} />} label="Show the steps" />
        </Row>
        <Row icon={ShieldCheck} label="Privacy policy" help="Which data we keep, and why.">
          <Button variant="secondary" className={pill} render={<Link href="/privacy" />} nativeButton={false}>
            Read the policy
          </Button>
        </Row>
      </Group>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel px-5 pt-5 lg:col-span-2">
      <h2 className="text-xl">{title}</h2>
      <div className="mt-2 divide-y divide-border">{children}</div>
    </section>
  );
}

const head = <IconHeading icon={SettingsIcon} title="Settings" text="How Room Tour 3D shows prices and sizes to you." />;

/** The words on the left and the control on the right. One below the other on a phone. */
function Row({ id, icon, label, help, children }: {
  id?: keyof Settings;
  icon: ComponentType<{ className?: string }>;
  label: string;
  help: string;
  children: ReactNode;
}) {
  return (
    <div className="grid items-center gap-3 py-5 sm:grid-cols-[minmax(0,1fr)_16rem] sm:gap-8">
      <div className="flex items-start gap-4">
        <IconDot icon={icon} />
        <div className="min-w-0 space-y-1">
          {id ? <label htmlFor={`set-${id}`} className="font-medium">{label}</label> : <p className="font-medium">{label}</p>}
          <p id={id && `set-${id}-help`} className="text-sm text-muted-foreground">{help}</p>
        </div>
      </div>
      <div className="max-sm:pl-14 sm:justify-self-end sm:has-[[data-choice]]:w-full sm:has-[[role=group]]:w-full">{children}</div>
    </div>
  );
}
