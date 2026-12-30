"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowDown } from "lucide-react";
import { motion, MotionConfig } from "framer-motion";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LandingHeader } from "./landing-header";
import { LandingFooter, LandingInfo } from "./landing-info";
import { LandingLoading } from "./landing-loading";
import { RoomLabels, type Unit } from "./room-labels";
import { AT_DOOR, isBright, stage, sunAt } from "./stage";
import { TypedQuestions } from "./typed-questions";

// Three.js is large, so it loads after the text and stays off the server.
const LandingCanvas = dynamic(() => import("./scene/landing-canvas"), { ssr: false });

/** One section each. stage.ts has the camera, the hour and the weather of every one. */
const CHAPTERS: { title: string; text: string; side: "left" | "right"; clock?: boolean; units?: boolean }[] = [
  { title: "From paper to 3D", text: "Upload your floor plan and watch it become a home.", side: "right" },
  { title: "Follow the sun", text: "See which rooms get light, and when.", side: "left", clock: true },
  { title: "Know every room", text: "Names and sizes, in metres or feet.", side: "right", units: true },
  { title: "Clouds", text: "Softer light on the side that a floor plan never shows you.", side: "left" },
  { title: "Sunset", text: "The sky turns gold behind the house, and the first lamps turn on.", side: "left" },
  { title: "Moonlight", text: "See how the house glows from the street at night.", side: "right" },
  { title: "Rain", text: "Wet stone and a grey sky. The balcony keeps the door dry.", side: "left" },
  { title: "Come in", text: "The front door opens. Keep scrolling.", side: "right" },
  { title: "Living room", text: "Afternoon light through the garden window.", side: "right" },
  { title: "Dining room", text: "Open to the kitchen, with a table for six.", side: "right" },
];

/** The same curve as --ease-emphasized and the time of --duration-slower. */
const ENTER = { duration: 0.48, ease: [0.05, 0.7, 0.1, 1] } as const;
const CARD = "brand-card rounded-2xl p-5 shadow-float sm:p-6";
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function LandingScreen() {
  // The 3D tour. The scroll moves the scene only in this part.
  const page = useRef<HTMLDivElement>(null);
  const info = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState(false);
  const [bright, setBright] = useState(true);
  // The text is on the screen before the house. "still": this browser cannot show 3D.
  const [scene, setScene] = useState<"loading" | "ready" | "still">("loading");
  const onReady = useCallback(() => setScene("ready"), []);
  const onFail = useCallback(() => setScene("still"), []);
  const first = useRef<HTMLElement>(null);
  // The hour in the sunlight card. It changes with the scroll, outside React.
  const clock = useRef<HTMLParagraphElement>(null);
  const [unit, setUnit] = useState<Unit>("m");
  const drag = useRef<{ x: number; turn: number } | null>(null);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const still = reduced();
    const tell = () => {
      const now = sunAt(stage.progress, still);
      if (clock.current && clock.current.textContent !== now) clock.current.textContent = now;
    };
    tell();
    const tween = gsap.fromTo(
      stage,
      { progress: 0 },
      {
        progress: 1,
        ease: "none",
        onUpdate: () => {
          stage.redraw();
          // React renders again only when the value changes, not on every frame.
          setBright(isBright(stage.progress, still));
          tell();
        },
        scrollTrigger: { trigger: page.current, start: "top top", end: "bottom bottom", scrub: still ? true : 0.8 },
      },
    );
    // The header gets a plain background when the text part reaches it.
    const text = ScrollTrigger.create({
      trigger: info.current,
      start: "top 48px",
      onEnter: () => setReading(true),
      onLeaveBack: () => setReading(false),
    });
    // Text fades out just before it reaches the header, so no words run behind the logo.
    const fades = gsap.utils.toArray<HTMLElement>("[data-fade]", page.current).map((part) =>
      gsap.fromTo(
        part,
        { autoAlpha: 1 },
        {
          autoAlpha: 0,
          ease: "none",
          scrollTrigger: { trigger: part.querySelector("h1") ?? part, start: "clamp(top 190px)", end: "top 90px", scrub: true },
        },
      ),
    );
    return () => {
      fades.forEach((fade) => {
        fade.scrollTrigger?.kill();
        fade.kill();
      });
      text.kill();
      tween.scrollTrigger?.kill();
      tween.kill();
      Object.assign(stage, { progress: 0, turn: 0 });
    };
  }, []);

  const toTop = () => window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" });
  const explore = () => first.current?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });

  const onPointerDown = (event: PointerEvent) => {
    if ((event.target as Element).closest("a, button, [data-plain]")) return;
    drag.current = { x: event.clientX, turn: stage.turn };
    stage.dragging = true;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag.current) return;
    // Outside the house turns with the hand. Inside, the visitor looks around.
    const way = stage.progress > AT_DOOR ? 1 : -1;
    stage.turn = drag.current.turn + way * ((event.clientX - drag.current.x) / window.innerWidth) * Math.PI;
    stage.redraw();
  };
  const endDrag = () => {
    drag.current = null;
    stage.dragging = false;
    stage.redraw();
  };

  return (
    <MotionConfig reducedMotion="user" transition={ENTER}>
      <div
        className="brand-page cursor-grab touch-pan-y select-none active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="fixed inset-0">
          {scene === "loading" && <LandingLoading />}
          <LandingCanvas onReady={onReady} onFail={onFail} />
          <RoomLabels unit={unit} />
        </div>
        <LandingHeader bright={reading || scene === "still" || (scene === "ready" && bright)} solid={reading} onExplore={explore} onTop={toTop} />

        <main className="relative z-10">
          <div ref={page}>
            <section data-fade className="flex h-dvh flex-col justify-end bg-linear-to-t from-background/85 via-transparent via-50% to-transparent px-4 pb-6 sm:px-8 sm:pb-8 short:via-background/60 short:via-60% short:pb-4">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between short:flex-row short:items-end short:justify-between">
                <motion.h1
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-4xl text-balance sm:text-6xl xl:text-7xl short:shrink-0 short:text-3xl"
                >
                  Your Future Home.
                  <br />
                  Before It&apos;s Built.
                </motion.h1>
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...ENTER, delay: 0.09 }}
                  className="flex max-w-md flex-col gap-4"
                >
                  <p className="text-base">Transform a simple floor plan into a home you can actually explore.</p>
                  <TypedQuestions onOpen={explore} />
                </motion.div>
              </div>
              <div className="mt-5 flex flex-col gap-2 text-xs text-muted-foreground sm:mt-6 sm:flex-row sm:items-center sm:justify-between sm:gap-4 short:mt-3">
                <span className="flex items-center gap-2">
                  <ArrowDown className="size-4 shrink-0" aria-hidden /> Scroll through the day
                </span>
                <span className="text-pretty sm:text-right">
                  {scene === "still" && "This browser cannot show 3D, so you see a still picture. "}
                  Sample home, not a real property. Light and weather are an illustration.
                </span>
              </div>
            </section>

            {CHAPTERS.map((chapter, i) => (
              <section
                key={chapter.title}
                ref={i === 0 ? first : undefined}
                className="flex h-[140dvh] flex-col justify-center px-4 sm:px-8"
              >
                <div data-fade className={`w-full max-w-sm translate-y-[26dvh] ${chapter.side === "right" ? "self-end" : "self-start"}`}>
                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ margin: "-10% 0px -10% 0px" }}
                    className={CARD}
                  >
                    <h2 className="text-3xl">{chapter.title}</h2>
                    <p className="mt-2 text-lg text-muted-foreground">{chapter.text}</p>
                    {chapter.units && (
                      <ToggleGroup
                        aria-label="Unit of the room sizes"
                        className="mt-4 rounded-full border border-border p-1"
                        spacing={1}
                        value={[unit]}
                        // One unit is always on.
                        onValueChange={([next]) => next && setUnit(next as Unit)}
                      >
                        {(["m", "ft"] as const).map((value) => (
                          <ToggleGroupItem
                            key={value}
                            value={value}
                            className="h-10 rounded-full px-4 hover:bg-primary/10 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                          >
                            {value === "m" ? "Metres" : "Feet"}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    )}
                    {chapter.clock && (
                      <div className="mt-3 border-t border-border pt-3">
                        <p ref={clock} className="text-base font-medium tabular-nums" />
                        <p className="mt-1 text-xs text-muted-foreground">An illustration for this sample home.</p>
                      </div>
                    )}
                  </motion.div>
                </div>
              </section>
            ))}

            <section className="flex h-[140dvh] flex-col justify-end px-4 pb-6 sm:px-8 sm:pb-8">
              <div data-fade className={`${CARD} flex max-w-md flex-col gap-4 self-end`}>
                <h2 className="text-3xl text-balance">Your Dream Home Starts With One Floor Plan.</h2>
                <p className="text-lg text-muted-foreground">See it. Explore it. Experience it before it&apos;s built.</p>
                <Button className="h-11 self-start rounded-full px-5" render={<Link href="/signup" />} nativeButton={false}>
                  Create Your 3D Home
                </Button>
              </div>
            </section>
          </div>
          <LandingInfo ref={info} />
        </main>
        <LandingFooter onExplore={explore} />
      </div>
    </MotionConfig>
  );
}
