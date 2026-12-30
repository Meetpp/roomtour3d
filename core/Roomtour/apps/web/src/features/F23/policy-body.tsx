import type { Policy } from "@/api";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { blocksOf, type Part } from "./policy-text";

const t = en.policy;

export const dayOf = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const Words = ({ parts }: { parts: Part[] }) =>
  parts.map(({ text, bold }, index) =>
    bold ? <strong key={index} className="font-medium text-foreground">{text}</strong> : text,
  );

/** The text of the policy, on the page, in the window of a form and in the preview. */
export function PolicyBody({ text, className }: { text: string; className?: string }) {
  return (
    // The admin writes the policy in English, so it reads from left to right in every language (F16).
    <div lang="en" dir="ltr" className={cn("space-y-4 break-words text-muted-foreground", className)}>
      {blocksOf(text).map((block, index) => {
        if (block.kind === "heading") {
          const Heading = `h${block.level}` as const;
          return (
            <Heading key={index} className={cn("pt-2 text-foreground", block.level === 2 ? "text-xl" : "text-base")}>
              <Words parts={block.parts} />
            </Heading>
          );
        }
        if (block.kind === "paragraph") return <p key={index}><Words parts={block.parts} /></p>;
        const List = block.ordered ? "ol" : "ul";
        return (
          <List key={index} className={cn("space-y-2 pl-5", block.ordered ? "list-decimal" : "list-disc")}>
            {block.items.map((item, at) => <li key={at}><Words parts={item} /></li>)}
          </List>
        );
      })}
    </div>
  );
}

/** Which version it is. A person can write down what they accepted. */
export function PolicyVersionLine({ policy }: { policy: Policy }) {
  return (
    <p className="text-sm text-muted-foreground">
      {t.version(policy.number, dayOf(policy.published_at))}. {t.whatChanged(policy.what_changed)}
    </p>
  );
}
