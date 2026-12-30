import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

/** The first letters of the first and the last name. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return [words[0], words.length > 1 ? words[words.length - 1] : ""]
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}

/** The picture of a person: in the top bar and on My account. */
export function AccountPicture({ id, name, className }: { id: string; name: string; className: string }) {
  return (
    <Avatar className={className}>
      {/* A generated picture. Only the user id leaves the app: no name, no email.
          The initials stay when the service does not answer. */}
      <AvatarImage src={`https://avatar.vercel.sh/${encodeURIComponent(id)}.svg`} alt="" referrerPolicy="no-referrer" />
      <AvatarFallback className="bg-accent text-sm font-medium text-accent-foreground">{initials(name)}</AvatarFallback>
    </Avatar>
  );
}
