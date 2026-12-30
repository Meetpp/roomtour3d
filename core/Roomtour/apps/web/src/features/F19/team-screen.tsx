"use client";

import Link from "next/link";
import { UserPlus, UsersRound } from "lucide-react";
import { getMemberPage, getOrganization, type Me } from "@/api";
import { ListPager } from "@/components/list-pager";
import { useListParams } from "@/hooks/use-list-params";
import { usePaged } from "@/hooks/use-paged";
import { notify } from "@/components/notify";
import { Button } from "@/components/ui/button";
import { Waiting } from "@/features/auth/parts";
import { errorText, useMe } from "@/features/auth/session";
import { en } from "@/i18n/en";
import { BusinessDetails } from "./business-details";
import { ManageMember } from "./manage-member";
import { invitableRoles } from "@/features/invitations/rules";
import { LoadError, Page, PILL, Rows, useLoad } from "./parts";
import { StaffList } from "./staff-list";

const t = en.access;

export function TeamScreen() {
  const { me, error, reload } = useMe();
  if (!me) return <Waiting error={error} retry={reload} />;
  if (!me.organization) return null; // The shell shows "not for your role".
  return <Members me={me} organizationId={me.organization.id} />;
}

function Members({ me, organizationId }: { me: Me; organizationId: string }) {
  const isExecutive = me.role === "executive";
  const business = useLoad(() => getOrganization(organizationId));
  // The page of people is in the address (useListParams).
  const list = useListParams();
  const people = usePaged((query) => getMemberPage(organizationId, query), list.query, list.toPage);
  const data = business.data && people.data ? { business: business.data, members: people.data.items } : null;
  const error = business.error || (people.error ? errorText(people.error) : "");
  const reload = () => {
    if (business.error) business.reload();
    people.reload();
  };
  const canManage = data?.members.some((member) => member.can_manage);

  return (
    <Page
      icon={UsersRound}
      title={isExecutive ? t.menu.myAgents : t.menu.team}
      text={isExecutive ? t.myAgentsText : t.teamText(me.organization?.name ?? "")}
      action={
        invitableRoles(me).length > 0 && (
          <Button className={PILL} nativeButton={false} render={<Link href="/invitations" />}>
            <UserPlus />
            {en.auth.invitePeople}
          </Button>
        )
      }
    >
      {error && <LoadError text={error} retry={reload} />}
      {!data && !error && <Rows className="h-16" />}
      {data && (
        <>
          {!isExecutive && <BusinessDetails business={data.business} />}
          <StaffList
            members={data.members}
            action={
              canManage
                ? (member) =>
                    member.can_manage && (
                      <ManageMember
                        member={member}
                        roles={invitableRoles(me)}
                        organizationId={organizationId}
                        onDone={(text) => {
                          notify.success(text);
                          reload();
                        }}
                      />
                    )
                : undefined
            }
          />
          {people.data?.total === 1 && <p className="text-sm text-muted-foreground">{t.onlyYou}</p>}
          <ListPager list={list} total={people.data?.total ?? 0} />
        </>
      )}
    </Page>
  );
}
