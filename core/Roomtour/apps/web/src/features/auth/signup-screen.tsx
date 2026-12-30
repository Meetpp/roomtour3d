"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import Link from "next/link";
import { Building2, Lock, Mail, User } from "lucide-react";
import { ApiError, signup, type Signup } from "@/api";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { PolicyCheckbox } from "@/features/F23/policy-checkbox";
import { BusinessFields, businessOf } from "./business-fields";
import { AuthScreen, Field, Form, SwitchLink } from "./parts";
import { landingPath, useSkipWhenSignedIn } from "./session";
import { isAboutYou } from "./signup-step";
import { Stepper } from "./stepper";

const t = en.auth;

const TYPES = [
  { value: "individual", icon: User },
  { value: "business", icon: Building2 },
] as const;

const LINK =
  "rounded-full font-medium text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

export function SignupScreen() {
  const router = useRouter();
  const [type, setType] = useState<Signup["account_type"]>("individual");
  const [sentTo, setSentTo] = useState("");
  const [unaccepted, setUnaccepted] = useState(true);
  // A business signs up in two steps. Both stay in one form, so no answer is lost.
  const [step, setStep] = useState<1 | 2>(1);
  const firstStep = useRef<HTMLFieldSetElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const business = type === "business";
  const goOn = business && step === 1;

  /** To the other step. The focus moves to its title, so a phone shows it from the top. */
  function show(next: 1 | 2) {
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus());
  }
  useSkipWhenSignedIn();

  if (sentTo) {
    return (
      <AuthScreen title={t.checkTitle} description={t.checkText(sentTo)}>
        <p className="text-sm text-muted-foreground">
          {t.checkNoEmail}{" "}
          <button
            type="button"
            className={LINK}
            onClick={() => {
              setStep(1);
              setSentTo("");
            }}
          >
            {t.signupAgain}
          </button>
          .
        </p>
        <SwitchLink text={t.haveAccount} href="/login" action={t.loginAction} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen title={t.signupTitle} description={t.signupText} size="wide">
      <div role="group" aria-label={t.accountType} className="relative grid grid-cols-2 rounded-full bg-surface-2 p-1">
        {/* The pill that slides to the chosen side. */}
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-1 left-1 w-[calc(50%-var(--spacing))] rounded-full bg-surface-3 shadow-raised",
            "transition-transform duration-(--duration-base) ease-(--ease-emphasized)",
            type === "business" && "translate-x-full"
          )}
        />
        {TYPES.map(({ value, icon: Icon }) => (
          <Button
            key={value}
            variant="ghost"
            aria-pressed={type === value}
            className={cn(
              "relative h-10 rounded-full hover:bg-transparent aria-pressed:bg-transparent dark:hover:bg-transparent",
              type !== value && "text-muted-foreground"
            )}
            onClick={() => {
              setType(value);
              setStep(1);
            }}
          >
            <Icon aria-hidden />
            {t[value]}
          </Button>
        ))}
      </div>
      <div className="space-y-1 text-sm text-muted-foreground">
        {/* Both texts hold the space, so the form stays in its place when a person switches. */}
        <div className="grid">
          {TYPES.map(({ value }) => (
            <p key={value} className={cn("col-start-1 row-start-1", type !== value && "invisible")}>
              {t.typeText[value]}
            </p>
          ))}
        </div>
        <p>{t.inviteNote}</p>
      </div>

      <Form
        action={goOn ? t.stepNext : t.signupAction}
        kind={type}
        // "Continue" has no checkbox yet.
        blocked={!goOn && unaccepted}
        back={business && step === 2 ? { label: t.stepBack, onClick: () => show(1) } : undefined}
        onInvalid={(field) => firstStep.current?.contains(field) && setStep(1)}
        onRefused={(cause) => {
          if (cause instanceof ApiError && isAboutYou(cause.status, cause.message)) setStep(1);
        }}
        onSubmit={async (data) => {
          // "Continue": the fields of step 1 are right. No request yet.
          if (goOn) {
            show(2);
            return false;
          }
          const me = await signup({
            account_type: type,
            name: data.name,
            email: data.email,
            password: data.password,
            business: business ? businessOf(data) : undefined,
            policy_version: data.policy_version,
          });
          if (me) router.push(landingPath(me));
          else setSentTo(data.email);
        }}
      >
        {business && <Stepper step={step} onBack={() => show(1)} headingRef={heading} />}
        <fieldset ref={firstStep} hidden={business && step === 2} className="min-w-0 space-y-4">
          <div className="grid gap-4 min-[68.75rem]:[--field-h:calc(var(--spacing)*12)]">
            <Field icon={User} label={t.name} name="name" maxLength={100} autoComplete="name" />
            <Field icon={Mail} label={t.email} name="email" type="email" autoComplete="email" placeholder={t.emailExample} />
            <Field
              label={t.password}
              hint={t.passwordHint}
              name="password"
              icon={Lock}
              type="password"
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
            />
          </div>
        </fieldset>
        {business && (
          // Disabled on step 1, so "Continue" does not check these fields.
          <fieldset disabled={step === 1} hidden={step === 1} className="min-w-0">
            <div className="grid gap-4 sm:grid-cols-2 min-[68.75rem]:gap-y-2.5">
              <BusinessFields inGrid />
            </div>
          </fieldset>
        )}
        {/* The last thing before "Create account": on step 2 for a business. */}
        <fieldset disabled={goOn} hidden={goOn} className="min-w-0">
          <PolicyCheckbox kind={type} onBlocked={setUnaccepted} />
        </fieldset>
        {!goOn && (
          <p className="text-sm text-muted-foreground">
            {t.agree}{" "}
            <Link href="/terms" className={LINK}>
              {t.terms}
            </Link>
            .
          </p>
        )}
      </Form>
      <SwitchLink text={t.haveAccount} href="/login" action={t.loginAction} />
    </AuthScreen>
  );
}
