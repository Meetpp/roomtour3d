import { TriangleAlert } from "lucide-react";
import { Brand } from "@/components/shell/brand";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { en } from "@/i18n/en";

const t = en.legal;

function LegalScreen({ title, parts }: { title: string; parts: readonly { title: string; text: string }[] }) {
  return (
    <main className="mx-auto w-full max-w-2xl shrink-0 space-y-6 px-6 py-6">
      <Brand href="/" />
      <h1 className="text-3xl font-medium tracking-tight">{title}</h1>
      <Alert>
        <TriangleAlert />
        <AlertTitle>{t.draftTitle}</AlertTitle>
        <AlertDescription>{t.draftText}</AlertDescription>
      </Alert>
      {parts.map((part) => (
        <section key={part.title} className="space-y-2">
          <h2 className="text-xl">{part.title}</h2>
          <p className="text-base text-muted-foreground">{part.text}</p>
        </section>
      ))}
    </main>
  );
}

export const TermsScreen = () => <LegalScreen title={t.termsTitle} parts={t.terms} />;
