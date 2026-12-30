import type { Business } from "@/api";
import { Badge } from "@/components/ui/badge";
import { answersOf } from "@/features/auth/business-fields";
import { en } from "@/i18n/en";

const t = en.access;

export function StatusBadge({ status }: { status: Business["status"] }) {
  return (
    <Badge variant={status === "rejected" ? "destructive" : status === "pending" ? "outline" : "secondary"}>
      {en.auth.status[status]}
    </Badge>
  );
}

/** City, phone, owner and status of a business. */
export function BusinessDetails({ business }: { business: Business }) {
  const rows = [
    [t.city, business.city],
    [t.phone, business.phone],
    ...answersOf(business),
    [t.owner, `${business.owner_name}\n${business.owner_email}`],
  ];
  return (
    <dl className="panel grid gap-4 p-4 text-sm sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0 space-y-1">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="break-words whitespace-pre-line">{value}</dd>
        </div>
      ))}
      <div className="space-y-1">
        <dt className="text-xs text-muted-foreground">{t.status}</dt>
        <dd>
          <StatusBadge status={business.status} />
        </dd>
      </div>
    </dl>
  );
}
