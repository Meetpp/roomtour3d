"use client";

import { useEffect, useRef, useState } from "react";
import { Clapperboard, Download, Send } from "lucide-react";
import { Choice } from "@/components/choice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { isLowEnd, type Device } from "@/features/F4-F8/device";
import { wholeRooms, type Home, type Level } from "@/features/F4-F8/home";
import { Segments } from "@/features/F4-F8/parts";
import type { HomeState } from "@/features/F4-F8/state";
import { canSend, download } from "@/features/F11/files";
import { pictureNames } from "@/features/F11/pictures";
import { useTokens } from "@/features/plan-to-home/parts/three/use-tokens";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import type { Style } from "./clip";
import type { Angle } from "./director";
import { minutesLeft, type Detail, type Shape } from "./format";

const t = en.clips;
const PILL = "h-10 rounded-full px-4";
const UNIT = "";
/** The player has the shape of the clip. A tall one must leave space for the buttons. */
const PLAYER: Record<Shape, string> = { landscape: "aspect-video w-full", portrait: "mx-auto aspect-[9/16] h-[56dvh]", square: "mx-auto aspect-square h-[50dvh] max-w-full" };

type Props = { home: Home; level: Level; state: HomeState; sample: boolean };

/** "Make a video clip": the button and its window (F10). */
export function ClipButton(props: Props) {
  return (
    // A click beside the window must not throw away minutes of work.
    <Dialog disablePointerDismissal>
      <DialogTrigger render={<Button variant="secondary" className="h-control w-full rounded-full" />}>
        <Clapperboard />
        {t.open}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-6 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t.title}</DialogTitle>
          <DialogDescription>{t.text}</DialogDescription>
        </DialogHeader>
        {/* The dialog removes this when it closes, so a clip in work stops and each time starts fresh. */}
        <Clip {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Clip({ home, level, state, sample }: Props) {
  const colours = useTokens();
  const [roomId, setRoomId] = useState(UNIT);
  const [angle, setAngle] = useState<Angle>("walk");
  const [style, setStyle] = useState<Style>("day");
  const [shape, setShape] = useState<Shape>("landscape");
  // A photo for each moment is too much work for a small phone, but a person can still ask for it.
  const [detail, setDetail] = useState<Detail>(() => (isLowEnd(navigator as Device) ? "quick" : "photo"));
  /** From 0 to 1 while we make a clip. */
  const [part, setPart] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [clip, setClip] = useState<{ file: File; url: string; seconds: number; photo: boolean } | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const work = useRef<AbortController | null>(null);
  const url = useRef("");

  useEffect(() => () => {
    work.current?.abort();
    URL.revokeObjectURL(url.current);
  }, []);

  async function create() {
    const stop = (work.current = new AbortController());
    setError("");
    setNote("");
    setPart(0);
    setLeft(null);
    let start = 0;
    const room = level.rooms.find(({ id }) => id === roomId);
    try {
      // Only now, because the encoder is not small.
      const { makeClip } = await import("./clip");
      const made = await makeClip({
        home, state, levelIndex: level.index, choice: { roomId: room?.id ?? null, angle, style, shape, detail }, colours, signal: stop.signal,
        labels: { name: [home.name, room?.name].filter(Boolean).join(", "), code: null, estimate: en.shared.estimate, sample: sample ? en.shared.sample : null },
        fileName: pictureNames(home.name, [room?.name ?? t.unitFile])[0].replace(/\.jpg$/, ".mp4"),
        // One step for each percent, so React does not draw for each picture.
        onProgress: (now) => {
          // The picture that was in work at "Stop" still arrives.
          if (stop.signal.aborted) return;
          start ||= performance.now();
          setPart(Math.floor(now * 100) / 100);
          setLeft(minutesLeft(performance.now() - start, now));
        },
      });
      if (stop.signal.aborted) return;
      URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(made.file);
      setClip({ ...made, url: url.current });
    } catch (cause) {
      if (stop.signal.aborted) return;
      console.error("The clip failed", cause);
      setError(cause instanceof Error && cause.name === "NoClipError" ? t.notHere : t.failed);
    }
    setPart(null);
  }

  function cancel() {
    work.current?.abort();
    setPart(null);
  }

  async function send(file: File) {
    setNote("");
    try {
      await navigator.share({ files: [file] });
    } catch (cause) {
      // The person closed the share window. That is not an error.
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setNote(en.shared.sendFailed);
    }
  }

  if (part !== null) {
    return (
      <div className="space-y-4">
        <p role="status" className="text-sm">{t.making}</p>
        <Progress value={part * 100} aria-label={t.progress} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground tabular-nums">{Math.round(part * 100)}%{left ? ` · ${t.left(left)}` : ""}</span>
          <Button variant="outline" className={PILL} onClick={cancel}>{t.stop}</Button>
        </div>
      </div>
    );
  }

  if (clip) {
    const sendable = canSend([clip.file]);
    return (
      <div className="space-y-4">
        <video key={clip.url} src={clip.url} controls playsInline muted autoPlay={false} preload="auto" aria-label={t.ready} className={cn("rounded-lg bg-surface-2", PLAYER[shape])} />
        <p role="status" className="text-sm text-muted-foreground">{t.facts(Math.round(clip.seconds), (clip.file.size / 1e6).toFixed(1))}</p>
        {detail !== "quick" && !clip.photo && <p className="text-sm text-muted-foreground">{t.noPhoto}</p>}
        <div className="flex flex-wrap gap-2">
          <Button className={PILL} onClick={() => download(clip.file)}><Download />{t.download}</Button>
          {sendable && <Button variant="secondary" className={PILL} onClick={() => send(clip.file)}><Send />{t.send}</Button>}
          <Button variant="outline" className={PILL} onClick={() => setClip(null)}>{t.again}</Button>
        </div>
        {!sendable && <p className="text-sm text-muted-foreground">{t.sendByHand}</p>}
        <p role="status" className="text-sm text-muted-foreground empty:hidden">{note}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="clip-subject">{t.subject}</Label>
        <Choice
          id="clip-subject"
          value={roomId}
          onValue={setRoomId}
          options={[{ value: UNIT, label: t.unit }, ...wholeRooms(level).map(({ room }) => ({ value: room.id, label: room.name }))]}
        />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t.shape}</p>
        <Segments label={t.shape} value={shape} onChange={setShape} options={[{ value: "landscape", label: t.landscape }, { value: "portrait", label: t.portrait }, { value: "square", label: t.square }]} />
        <p className="text-sm text-muted-foreground">{t.shapeText[shape]}</p>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t.angle}</p>
        <Segments label={t.angle} value={angle} onChange={setAngle} options={[{ value: "walk", label: t.walk }, { value: "orbit", label: t.orbit }]} />
        <p className="text-sm text-muted-foreground">{angle === "walk" ? t.walkText : t.orbitText}</p>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t.style}</p>
        <Segments label={t.style} value={style} onChange={setStyle} options={[{ value: "day", label: t.day }, { value: "evening", label: t.evening }]} />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">{t.detail}</p>
        <Segments label={t.detail} value={detail} onChange={setDetail} options={[{ value: "quick", label: t.quick }, { value: "photo", label: t.photo }, { value: "best", label: t.best }]} />
        <p className="text-sm text-muted-foreground">{t.detailText[detail]}</p>
      </div>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {/* F13 counts it. */}
      <Button className={PILL} data-track-action="clip" onClick={create}>{t.create}</Button>
    </div>
  );
}
