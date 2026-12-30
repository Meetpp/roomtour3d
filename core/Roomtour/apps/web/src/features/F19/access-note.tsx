import Link from "next/link";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";

const t = en.access;

/** Tells a person of the team who cannot open the link of this project. The caller gives the surface. */
export function AccessNote({ access, projectId, canChange, className }: {
  access: "private" | "people";
  projectId: string;
  canChange: boolean;
  className: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 p-3", className)}>
      <p>{access === "private" ? t.sharePrivate : t.sharePeople}</p>
      {canChange && (
        <Link
          href={`/projects/${projectId}/people`}
          className="inline-flex min-h-10 items-center rounded-full text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t.changeAccess}
        </Link>
      )}
    </div>
  );
}
