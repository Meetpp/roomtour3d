"use client";

import { useId, useState } from "react";
import { createInvitation, type Invitation, type Role } from "@/api";
import { Choice } from "@/components/choice";
import { REQUIRED } from "@/components/required";
import { Label } from "@/components/ui/label";
import { Field, Form } from "@/features/auth/parts";
import { en } from "@/i18n/en";

const t = en.invitations;

export function InviteForm({
  roles,
  onCreated,
}: {
  roles: Role[];
  onCreated: (invitation: Invitation, name: string) => Promise<void>;
}) {
  const roleId = useId();
  const [role, setRole] = useState(roles[0]);

  return (
    <section className="space-y-4 rounded-2xl bg-surface-1 p-4 sm:p-6">
      <div className="space-y-1">
        <h2 className="text-base font-medium">{t.newTitle}</h2>
        <p className="text-sm text-muted-foreground">{t.newText}</p>
      </div>
      <Form
        action={t.create}
        onSubmit={async (data) => {
          const invitation = await createInvitation({
            name: data.name,
            email: data.email,
            role,
          });
          await onCreated(invitation, data.name);
          setRole(roles[0]);
        }}
      >
        <div className="grid gap-4 md:grid-cols-3">
          <Field star label={t.name} name="name" maxLength={100} autoComplete="off" />
          <Field star label={t.email} name="email" type="email" maxLength={254} autoComplete="off" />
          <div className="space-y-2">
            <Label htmlFor={roleId} className={REQUIRED}>{t.role}</Label>
            <Choice
              id={roleId}
              name="role"
              value={role}
              onValue={(next) => setRole(next as Role)}
              options={roles.map((one) => ({ value: one, label: en.auth.roles[one] }))}
              className="h-12 bg-surface-2 px-4 data-[size=default]:h-12 dark:bg-surface-2"
            />
          </div>
        </div>
      </Form>
    </section>
  );
}
