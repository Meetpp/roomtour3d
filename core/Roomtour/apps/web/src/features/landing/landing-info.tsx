import type { Ref } from "react";
import Link from "next/link";
import { DraftingCompass, KeyRound, Share2 } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { LandingLogo } from "./landing-logo";

const PEOPLE = [
  { icon: KeyRound, title: "Home buyers", text: "A floor plan is hard to read. Walk through the rooms and understand the home before you decide." },
  { icon: Share2, title: "Builders and agents", text: "Send one link. Your buyer opens the home in 3D, and you decide who can see it." },
  { icon: DraftingCompass, title: "Architects", text: "Show your client the space, the light and the sizes, not only the lines." },
];

/** The facts are from the app: apps/api/app/plan_files.py, routers/plans.py and access.py. */
const QUESTIONS = [
  { ask: "Which files can I use?", answer: "PDF, PNG, JPG, WebP or HEIC, up to 50 MB. A clear photo of a paper plan works too." },
  { ask: "My plan shows no sizes. Can I still use it?", answer: "Yes. Give us the length of one wall, and we calculate the other sizes from it." },
  { ask: "Is the 3D home exact?", answer: "It is an estimate from your plan. You check the rooms, doors and windows first, and you can correct them." },
  { ask: "Who can see my home?", answer: "You decide. Keep it private, share it with some people, or let anyone with the link open it." },
  { ask: "Does it work on a phone?", answer: "Yes. It opens in the browser of a phone, a tablet or a laptop. You install nothing." },
];

const WIDTH = "mx-auto w-full max-w-content px-4 sm:px-8";

/** The part to read, after the 3D tour: a calm background and no scene behind the text. */
export function LandingInfo({ ref }: { ref: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} data-plain className="brand-card relative cursor-auto rounded-t-3xl select-text">
      <section aria-labelledby="people" className={`${WIDTH} pt-24 pb-16 sm:pt-32 sm:pb-20`}>
        <h2 id="people" className="text-3xl text-balance sm:text-4xl">
          Made for everyone around a new home
        </h2>
        <ul className="mt-8 grid gap-4 md:grid-cols-3">
          {PEOPLE.map(({ icon: Icon, title, text }) => (
            <li key={title} className="rounded-2xl bg-(--brand-stone)/45 p-6">
              <Icon className="size-6 text-(--brand-olive)" aria-hidden />
              <h3 className="mt-4 text-xl">{title}</h3>
              <p className="mt-2 text-base text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        id="questions"
        aria-labelledby="questions-title"
        className={`${WIDTH} grid scroll-mt-20 gap-6 pt-8 pb-20 sm:pb-28 lg:grid-cols-[1fr_2fr] lg:gap-12`}
      >
        <h2 id="questions-title" className="text-3xl text-balance sm:text-4xl">
          FAQ
        </h2>
        <Accordion>
          {QUESTIONS.map(({ ask, answer }) => (
            <AccordionItem key={ask} value={ask}>
              <AccordionTrigger className="min-h-14 items-center gap-4 text-lg">{ask}</AccordionTrigger>
              <AccordionContent className="max-w-2xl pb-5 text-base text-muted-foreground">{answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </div>
  );
}

export function LandingFooter({ onExplore }: { onExplore: () => void }) {
  const link = "h-10 rounded-full px-4";
  return (
    <footer data-plain className="relative z-10 cursor-auto border-t border-border/30 bg-background select-text">
      <div className={`${WIDTH} flex flex-col gap-6 py-10`}>
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <LandingLogo />
          <nav aria-label="Footer" className="-ml-4 flex flex-wrap gap-1 md:ml-0">
            <Button variant="ghost" className={link} onClick={onExplore}>
              How it works
            </Button>
            <Button variant="ghost" className={link} render={<a href="#questions" />} nativeButton={false}>
              FAQ
            </Button>
            <Button variant="ghost" className={link} render={<Link href="/login" />} nativeButton={false}>
              Sign in
            </Button>
            <Button variant="ghost" className={link} render={<Link href="/signup" />} nativeButton={false}>
              Create an account
            </Button>
          </nav>
        </div>
        <p className="text-xs text-muted-foreground">
          The home on this page is a sample, not a real property. Light, weather and sizes are an illustration.
        </p>
      </div>
    </footer>
  );
}
