"use client";

import Link from "next/link";
import { Brand } from "@/components/shell/brand";
import { LandingLogo } from "@/features/landing/landing-logo";
import { LoadError } from "@/components/load-error/load-error";
import { createContext, useContext, useEffect, useId, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Check, CircleAlert, CircleCheck, Eye, EyeOff, KeyRound, type LucideIcon } from "lucide-react";
import { Choice, SearchChoice } from "@/components/choice";
import { IconDot } from "@/components/icon-heading";
import { REQUIRED } from "@/components/required";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FillLoader } from "@/components/fill-loader";
import { FieldError } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { errorText } from "./session";
import { Villa, villaScreen } from "./villa";
import styles from "./villa.module.css";

/** A day for a person, for example "1 Jan 2027". */
export const dayOf = (value: string) =>
  new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** The page frame from DESIGN.md. The app shell gives screens no padding. */
function Page({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-content shrink-0 px-6 pt-2 pb-10">{children}</div>;
}

export function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <Page>
      <Card className="mx-auto w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-medium tracking-tight">{title}</h1>
          </CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        {children && <CardContent className="space-y-4">{children}</CardContent>}
  </Card>
    </Page>
  );
}

/**
 * The whole screen of a visitor: one form, and on a wide window a house to look at in the other half. It always has
 * the look of the landing page, day and night theme alike, so it has no theme switch.
 */
export function AuthScreen({
  title,
  description,
  size = "normal",
  done = false,
  children,
}: {
  title: string;
  description?: string;
  /**
   * "tight" for a long form, "wide" for a long form in two columns. A wide one keeps its top in one place when its
   * fields change: the space that is left is below the form.
   */
  size?: "normal" | "tight" | "wide";
  /** The person is in, and the next page is on its way: the house opens. */
  done?: boolean;
  children?: ReactNode;
}) {
  const tight = size !== "normal";
  return (
    <main
      className={cn(
        "dark brand-page relative isolate flex w-full shrink-0 grow flex-col items-center justify-center px-3 pt-20 pb-4 sm:px-6 sm:pt-28 sm:pb-8",
        "min-[68.75rem]:bg-background min-[68.75rem]:py-3 min-[68.75rem]:pr-6 min-[68.75rem]:pl-[calc(50%+1.5rem)]",
        size === "wide" && "justify-start min-[68.75rem]:justify-center",
        villaScreen({ done })
      )}
    >
      <Villa />
      <Link
        href="/"
        aria-label={en.auth.firstPage}
        className="absolute top-3 left-4 rounded-full text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:top-6 sm:left-8"
      >
        <LandingLogo />
      </Link>
      <div
        className={cn(
          styles.card,
          "w-full max-w-md rounded-2xl p-5 shadow-float sm:p-7 min-[68.75rem]:shadow-none",
          tight && [styles.tight, "min-[68.75rem]:p-5"],
          size === "wide" && "max-w-2xl min-[68.75rem]:min-h-203"
        )}
      >
        <div className={cn("flex flex-col gap-5", tight && "min-[68.75rem]:gap-3")}>
          <div className="space-y-1">
            <h1 className="text-3xl font-medium tracking-tight text-balance">{title}</h1>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          {children && <div className={cn("space-y-5", tight && "min-[68.75rem]:space-y-2.5")}>{children}</div>}
        </div>
      </div>
    </main>
  );
}

/** The line under a form that leads to the other one. */
export function SwitchLink({ text, href, action }: { text: string; href: string; action: string }) {
  return (
    <p className="text-center text-sm text-muted-foreground">
      {text}{" "}
      <Link
        href={href}
        className="rounded-full font-medium text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {action}
      </Link>
    </p>
  );
}

const SUPPORT = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "";

/** Whom to ask. Nothing while NEXT_PUBLIC_SUPPORT_EMAIL is empty. */
export function SupportContact() {
  if (!SUPPORT) return null;
  return (
    <>
      {en.auth.contact}{" "}
      <a
        href={`mailto:${SUPPORT}`}
        className="rounded-full font-medium break-all text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {SUPPORT}
      </a>
    </>
  );
}

/** A list with more choices than this has a search. */
const LONG_LIST = 20;

/** The errors of the fields in a `Form`, by field name. */
const Errors = createContext<Record<string, string>>({});

export function Field({
  label,
  hint,
  type,
  icon: Icon,
  before,
  star = false,
  onChange,
  ...props
}: ComponentProps<"input"> & { label: string; hint?: string; icon?: LucideIcon; /** A control in front of the input. */ before?: ReactNode; /** Marks the field as required. */ star?: boolean }) {
  const id = useId();
  const problem = useContext(Errors)[props.name ?? id];
  const [shown, setShown] = useState(false);
  const [value, setValue] = useState("");
  const secret = type === "password";
  // A new password has a minimum length: show how close the person is.
  const min = secret ? (props.minLength ?? 0) : 0;
  const length = value.length;
  // The same rules as check_password in apps/api/app/account_rules.py.
  const enough = min > 0 && length >= min && [/\p{L}/u, /\p{Nd}/u, /[^\p{L}\p{N}\s]/u].every((rule) => rule.test(value));

  return (
    <div className="space-y-2">
      <Label htmlFor={id} className={star ? REQUIRED : undefined}>{label}</Label>
      <div className={before ? "flex gap-2" : undefined}>
        {before}
        <div className="group/field relative min-w-0 flex-1">
          {Icon && (
            <Icon
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-4 my-auto size-4 text-muted-foreground transition-colors group-focus-within/field:text-accent"
            />
          )}
          <Input
            id={id}
            required
            type={secret && shown ? "text" : type}
            className={cn("h-[var(--field-h,3rem)] bg-surface-2 px-4 dark:bg-surface-2", Icon && "pl-11", secret && "pr-12")}
            aria-invalid={!!problem}
            aria-describedby={problem ? `${id}-error` : hint ? `${id}-hint` : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              onChange?.(event);
            }}
            {...props}
          />
          {secret && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute inset-y-0 right-1 my-auto size-10 rounded-full text-muted-foreground"
              aria-label={shown ? en.auth.hidePassword : en.auth.showPassword}
              onClick={() => setShown((value) => !value)}
            >
              {shown ? <EyeOff /> : <Eye />}
            </Button>
          )}
        </div>
      </div>
      {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
      {min > 0 && (
        <div aria-hidden className="h-1 overflow-hidden rounded-full bg-surface-2">
          <div
            className={cn(
              "h-full origin-left transition-transform duration-(--duration-base) ease-(--ease-standard)",
              enough ? "bg-success" : "bg-warning"
            )}
            style={{ transform: `scaleX(${Math.min(length / min, 1)})` }}
          />
        </div>
      )}
      {hint && (
        <p id={`${id}-hint`} className="flex items-center gap-1 text-sm text-muted-foreground">
          {enough && <Check aria-hidden className="size-3 text-success" />}
          {enough ? en.auth.passwordOk : hint}
        </p>
      )}
    </div>
  );
}

/** The code of two-step sign-in. A phone offers the code of a new email above the keyboard. */
export function CodeField() {
  return (
    <Field
      icon={KeyRound}
      label={en.auth.code}
      name="code"
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      // A copied code can have a space.
      pattern="\s*([0-9]\s*){6}"
      data-error={en.auth.codeError}
      maxLength={12}
    />
  );
}

/** A choice from a list, with the same look and errors as `Field`. A long list has a search. */
export function SelectField({ label, name, options, defaultValue = "", autoComplete, onValue }: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  autoComplete?: string;
  onValue?: (value: string) => void;
}) {
  const id = useId();
  const problem = useContext(Errors)[name];
  const [value, setValue] = useState(defaultValue);
  const shared = {
    id,
    name,
    value,
    onValue: (next: string) => {
      setValue(next);
      onValue?.(next);
    },
    autoComplete,
    missing: en.form.required(label),
    className: "h-[var(--field-h,3rem)] bg-surface-2 px-4 data-[size=default]:h-[var(--field-h,3rem)] dark:bg-surface-2",
    "aria-invalid": !!problem,
    "aria-describedby": problem ? `${id}-error` : undefined,
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {options.length > LONG_LIST ? (
        <SearchChoice {...shared} options={options} placeholder={en.auth.choose} />
      ) : (
        <Choice {...shared} options={[{ value: "", label: en.auth.choose, disabled: true }, ...options]} />
      )}
      {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
    </div>
  );
}

/** One panel of a settings page. `done`: what was saved a moment ago. */
export function Section({ title, text, done, icon, className, children }: {
  title: string;
  text: string;
  done?: string;
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("panel space-y-4 p-4 sm:p-6", className)}>
      <div className="flex items-center gap-4">
        {icon && <IconDot icon={icon} />}
        <div className="min-w-0 space-y-1">
          <h2 className={icon ? "text-xl" : "text-base"}>{title}</h2>
          <p className="text-sm break-words text-muted-foreground">{text}</p>
        </div>
      </div>
      {done && (
        <Alert role="status">
          <CircleCheck />
          <AlertDescription>{done}</AlertDescription>
        </Alert>
      )}
      {children}
    </section>
  );
}

export function ErrorText({ text }: { text: string }) {
  if (!text) return null;
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  );
}

/** A form that shows loading and error states. */
export function Form({
  action,
  onSubmit,
  variant,
  kind,
  back,
  small = false,
  blocked = false,
  onInvalid,
  onRefused,
  children,
}: {
  action: string;
  /** Return false to keep the values, for example between two steps of one form. */
  onSubmit: (data: Record<string, string>) => Promise<void | false>;
  /** Shows a Back button beside the main one. */
  back?: { label: string; onClick: () => void };
  /** The first field that is wrong, when the form does not go out. */
  onInvalid?: (field: Element | null) => void;
  /** After an error of the server. The message stays on the form. */
  onRefused?: (cause: unknown) => void;
  /** When it changes, the old errors go away. For a form with a switch that changes its fields. */
  kind?: string;
  /** A button of its own size on the right, for a panel of settings. On a phone it stays wide. */
  small?: boolean;
  /** The main button waits, for example for the tick on the policy. */
  blocked?: boolean;
  /** "secondary" for the second form of a page: a page has one white button. */
  variant?: "secondary";
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fields = useFormErrors();
  const { reset } = fields;

  useEffect(() => {
    reset();
    setError("");
  }, [kind, reset]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!fields.check(form)) {
      // A disabled fieldset still matches :invalid for its fields, so leave those out.
      onInvalid?.(form.querySelector(":is(input, select, textarea):invalid:not(:disabled)"));
      return;
    }
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      if ((await onSubmit(data)) !== false) form.reset();
    } catch (cause) {
      setError(errorText(cause));
      onRefused?.(cause);
    } finally {
      setBusy(false);
    }
  }

  return (
    // "post": a click before the page has loaded must not put the password in the address.
    <form method="post" noValidate onSubmit={submit} onInput={fields.clear} className="space-y-4">
      <Errors value={fields.errors}>{children}</Errors>
      <ErrorText text={error} />
      <div className={cn("flex gap-2", small && "justify-end pt-1")}>
        {back && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            className="h-12 rounded-full px-5"
            onClick={() => {
              setError("");
              back.onClick();
            }}
          >
            {back.label}
          </Button>
        )}
        <Button type="submit" variant={variant} disabled={busy || blocked} className={cn("group/submit rounded-full", small ? "h-control px-5 max-sm:flex-1" : "h-12 flex-1")}>
          {busy && <Spinner />}
          {busy ? en.auth.working : action}
          {!busy && !small && (
            <ArrowRight
              aria-hidden
              className="transition-transform duration-(--duration-fast) ease-(--ease-standard) group-hover/submit:translate-x-1"
            />
          )}
        </Button>
      </div>
    </form>
  );
}

/** Loading or error, while useMe() has no user yet. */
export function Waiting({ error, retry }: { error: string; retry: () => void }) {
  if (!error) return <FillLoader label={en.auth.loading} />;
  // Nothing else is on the screen, so the message sits in the middle of it.
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center-safe gap-6 overflow-y-auto p-4">
      <Brand href="/" />
      <div className="w-full max-w-md shrink-0">
        <LoadError text={error} retry={retry} />
      </div>
    </div>
  );
}
