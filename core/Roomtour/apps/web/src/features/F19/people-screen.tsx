"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import {
  chooseAgents,
  chooseExecutives,
  getProjectPeople,
  setAccess,
  type LinkAccess,
  type Person,
  type ProjectPeople,
} from "@/api";
import { notify } from "@/components/notify";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { ErrorText } from "@/features/auth/parts";
import { errorText } from "@/features/auth/session";
import { ProjectTabs } from "@/features/projects/project-tabs";
import { en } from "@/i18n/en";
import { AccessBadge, LoadError, Page, PILL, Rows, SampleBadge, useLoad } from "./parts";
import { ShareButton } from "./share-dialog";

const t = en.access;
const CHOICES: LinkAccess[] = ["private", "people", "anyone"];

export function PeopleScreen() {
  const { id } = useParams<{ id: string }>();
  const { data, setData, error, reload } = useLoad(() => getProjectPeople(id));

  const back = (
    <Link
      href="/projects"
      className="inline-flex min-h-10 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" />
      {t.backToProjects}
    </Link>
  );

  if (!data) {
    return (
      <Page title={t.peopleAndAccess}>
        {error ? <LoadError text={error} retry={reload} /> : <Rows className="h-48" />}
        {back}
      </Page>
    );
  }

  const { project } = data;
  const can = (action: ProjectPeople["project"]["actions"][number]) =>
    project.actions.includes(action);

  return (
    <Page
      title={project.name}
      text={project.address}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <AccessBadge access={project.access} />
          {project.is_sample && <SampleBadge />}
          <ShareButton project={project} />
        </div>
      }
    >
      <ProjectTabs project={project} current="people" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <AccessCard data={data} canChange={can("set_access_and_price")} onSaved={setData} />
        <div className="space-y-4">
          <PeopleCard
            title={t.executivesTitle}
            text={t.executivesText}
            chosen={data.executives}
            choices={data.can_choose_executives}
            canChange={can("choose_executives")}
            save={(ids) => chooseExecutives(project.id, ids)}
            onSaved={setData}
          />
          <PeopleCard
            title={t.agentsTitle}
            text={t.agentsText}
            chosen={data.agents}
            choices={data.can_choose_agents}
            canChange={can("choose_agents")}
            save={(ids) => chooseAgents(project.id, ids)}
            onSaved={setData}
          />
        </div>
      </div>
      {back}
    </Page>
  );
}

function Card({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="panel space-y-4 p-4 sm:p-6">
      <div className="space-y-1">
        <h2 className="text-base">{title}</h2>
        {text && <p className="text-sm text-muted-foreground">{text}</p>}
      </div>
      {children}
    </section>
  );
}

/** Send a change, and tell the person what happened. */
function useSave(onSaved: (data: ProjectPeople) => void) {
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  async function run(call: Promise<ProjectPeople>) {
    setState({ busy: true });
    try {
      onSaved(await call);
      setState({});
      notify.success(t.saved);
    } catch (cause) {
      setState({ error: errorText(cause) });
    }
  }
  return { ...state, run, clear: () => setState({}), refuse: (error: string) => setState({ error }) };
}

function SaveRow({
  primary = false,
  changed,
  state,
}: {
  primary?: boolean;
  changed: boolean;
  state: ReturnType<typeof useSave>;
}) {
  return (
    <div className="space-y-3">
      <ErrorText text={state.error ?? ""} />
      <div className="flex items-center gap-3">
        <Button
          type="submit"
          variant={primary ? "default" : "secondary"}
          className={PILL}
          disabled={!changed || state.busy}
        >
          {state.busy ? en.auth.working : t.save}
        </Button>
      </div>
    </div>
  );
}

function AccessCard({
  data,
  canChange,
  onSaved,
}: {
  data: ProjectPeople;
  canChange: boolean;
  onSaved: (data: ProjectPeople) => void;
}) {
  const savedEmails = data.emails.join("\n");
  const [access, setChoice] = useState(data.project.access);
  const [emails, setEmails] = useState(savedEmails);
  const state = useSave((next) => {
    setEmails(next.emails.join("\n"));
    onSaved(next);
  });

  if (!canChange) {
    return (
      <Card title={t.accessTitle} text={t.accessReadOnly}>
        <AccessBadge access={data.project.access} />
      </Card>
    );
  }

  const changed =
    access !== data.project.access || (access === "people" && emails.trim() !== savedEmails);

  return (
    <Card title={t.accessTitle}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const list = access === "people" ? emails.split(/[\s,;]+/).filter(Boolean) : [];
          if (access === "people") {
            if (!list.length) return state.refuse(t.accessEmailsMissing);
            const wrong = list.find((email) => !/^[^@]+@[^@]+\.[^@]+$/.test(email));
            if (wrong) return state.refuse(t.accessEmailWrong(wrong));
          }
          state.run(setAccess(data.project.id, access, list));
        }}
      >
        <RadioGroup
          aria-label={t.accessTitle}
          value={access}
          onValueChange={(value) => {
            state.clear();
            setChoice(value as LinkAccess);
          }}
        >
          {CHOICES.map((choice) => (
            <Label
              key={choice}
              className="cursor-pointer items-start gap-3 rounded-lg p-3 leading-normal hover:bg-surface-hover has-data-checked:bg-surface-2"
            >
              <RadioGroupItem value={choice} className="mt-0.5" />
              <span className="space-y-0.5">
                <span className="block">{t.accessNames[choice]}</span>
                <span className="block font-normal text-muted-foreground">
                  {t.accessHints[choice]}
                </span>
              </span>
            </Label>
          ))}
        </RadioGroup>
        {access === "people" && (
          <div className="space-y-2">
            <Label htmlFor="access-emails">{t.accessEmails}</Label>
            <Textarea
              id="access-emails"
              rows={4}
              value={emails}
              placeholder={t.accessEmailsExample}
              spellCheck={false}
              autoCapitalize="none"
              inputMode="email"
              aria-describedby="access-emails-hint"
              onChange={(event) => setEmails(event.target.value)}
            />
            <p id="access-emails-hint" className="text-xs text-muted-foreground">
              {t.accessEmailsHint}
            </p>
          </div>
        )}
        <SaveRow primary changed={changed} state={state} />
      </form>
    </Card>
  );
}

function PeopleCard({
  title,
  text,
  chosen,
  choices,
  canChange,
  save,
  onSaved,
}: {
  title: string;
  text: string;
  chosen: Person[];
  choices: Person[];
  canChange: boolean;
  save: (ids: string[]) => Promise<ProjectPeople>;
  onSaved: (data: ProjectPeople) => void;
}) {
  const [ids, setIds] = useState(() => chosen.map((person) => person.id));
  const state = useSave(onSaved);

  if (!canChange || choices.length === 0) {
    return (
      <Card title={title} text={text}>
        {chosen.length > 0 ? (
          <ul className="space-y-3">
            {chosen.map((person) => (
              <li key={person.id}>
                <Who person={person} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {canChange ? t.nobodyToChoose : t.nobodyChosen}
          </p>
        )}
      </Card>
    );
  }

  const changed =
    ids.length !== chosen.length || chosen.some((person) => !ids.includes(person.id));

  return (
    <Card title={title} text={text}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          state.run(save(ids));
        }}
      >
        <div role="group" aria-label={title} className="space-y-1">
          {choices.map((person) => (
            <Label
              key={person.id}
              className="min-h-12 cursor-pointer gap-3 rounded-lg px-3 py-1 leading-normal hover:bg-surface-hover"
            >
              <Checkbox
                checked={ids.includes(person.id)}
                onCheckedChange={(checked) =>
                  setIds((now) =>
                    checked ? [...now, person.id] : now.filter((id) => id !== person.id)
                  )
                }
              />
              <Who person={person} />
            </Label>
          ))}
        </div>
        <SaveRow changed={changed} state={state} />
      </form>
    </Card>
  );
}

function Who({ person }: { person: Person }) {
  return (
    <span className="block min-w-0 text-sm">
      <span className="block truncate font-medium">{person.name}</span>
      <span className="block truncate font-normal text-muted-foreground">{person.email}</span>
    </span>
  );
}
