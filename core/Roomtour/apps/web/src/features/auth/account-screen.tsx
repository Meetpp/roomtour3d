"use client";

import { BadgeCheck, Building2, CircleUserRound, KeyRound, Lock, Mail, User } from "lucide-react";
import { changeName, changePassword, type Me } from "@/api";
import { IconDot, IconHeading } from "@/components/icon-heading";
import { notify } from "@/components/notify";
import { en } from "@/i18n/en";
import { AccountPicture } from "./account-picture";
import { LeaveBusiness } from "./leave-business";
import { ErrorText, Field, Form, Section, Waiting } from "./parts";
import { useMe } from "./session";

const t = en.auth;

export function AccountScreen() {
  const { me, error, reload } = useMe();
  if (!me) return <Waiting error={error} retry={reload} />;

  return (
    <div className="mx-auto w-full max-w-content shrink-0 space-y-6 px-6 pt-2 pb-10">
      <IconHeading icon={CircleUserRound} title={t.accountTitle} text={t.accountText} />
      <ErrorText text={error} />
      <div className="grid gap-5 lg:grid-cols-3">
        <ProfileCard me={me} />
        <div className="space-y-5 lg:col-span-2">
          <Section icon={User} title={t.accountName} text={t.accountNameText}>
            <Form
              small
              action={t.saveName}
              onSubmit={async (data) => {
                await changeName(data.name);
                await reload();
                notify.success(t.nameSaved);
              }}
            >
              <Field star icon={User} label={t.name} name="name" maxLength={100} autoComplete="name" defaultValue={me.name} />
            </Form>
          </Section>
          <Section icon={KeyRound} title={t.changePassword} text={t.changePasswordText}>
            <Form
              small
              action={t.changePassword}
              variant="secondary"
              onSubmit={async (data) => {
                await changePassword(data.oldPassword, data.password);
                notify.success(t.passwordSaved);
              }}
            >
              {/* For the password manager: it needs to know whose password this is. */}
              <input type="hidden" name="username" autoComplete="username" value={me.email} />
              <div className="grid items-start gap-4 sm:grid-cols-2">
                <Field star icon={Lock} label={t.oldPassword} name="oldPassword" type="password" maxLength={128} autoComplete="current-password" />
                <Field
                  star
                  icon={Lock}
                  label={t.newPassword}
                  hint={t.passwordHint}
                  name="password"
                  type="password"
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                />
              </div>
            </Form>
          </Section>
          <LeaveBusiness me={me} />
        </div>
      </div>
    </div>
  );
}

/** Who is signed in. As high as the two panels beside it. */
function ProfileCard({ me }: { me: Me }) {
  const businesses = me.organizations.map(({ name }) => name).join(", ");
  const facts = [
    { icon: Mail, label: t.email, value: me.email, help: t.accountEmailHint },
    { icon: BadgeCheck, label: t.accountRole, value: t.roles[me.role] },
    ...(businesses ? [{ icon: Building2, label: t.accountBusiness, value: businesses }] : []),
  ];
  return (
    <section aria-label={t.accountProfile} className="panel overflow-hidden">
      <div className="flex flex-col items-center gap-4 border-b border-border bg-surface-2 px-6 py-8 text-center">
        <AccountPicture id={me.id} name={me.name} className="size-20" />
        <h2 className="max-w-full text-xl break-words">{me.name}</h2>
      </div>
      <dl className="divide-y divide-border px-6">
        {facts.map(({ icon, label, value, help }) => (
          <div key={label} className="flex items-start gap-4 py-5">
            <IconDot icon={icon} />
            <div className="min-w-0 space-y-1">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="break-words">{value}</dd>
              {help && <dd className="text-sm text-muted-foreground">{help}</dd>}
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}
