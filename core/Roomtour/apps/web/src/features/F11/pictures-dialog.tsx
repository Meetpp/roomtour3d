"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Download, RotateCw, Send } from "lucide-react";
import { ApiError } from "@/api";
import { Choice } from "@/components/choice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { ErrorText } from "@/features/auth/parts";
import { buildLevels, type Home } from "@/features/F4-F8/home";
import type { HomeState } from "@/features/F4-F8/state";
import { useTokens } from "@/features/plan-to-home/parts/three/use-tokens";
import { en } from "@/i18n/en";
import { cameraPart, canSend, download, labelled, zipped } from "./files";
import type { openCamera } from "./camera";
import { pictureNames, pictureOfView } from "./pictures";

const t = en.shared;
const PILL = "h-10 rounded-full px-4";

type Props = {
  home: Home;
  /** The project name, for the label and the file names. */
  project: string;
  code: string | null;
  isSample: boolean;
  /** Our box around the 3D view. */
  view: RefObject<HTMLElement | null>;
  /** The furniture and the colours that the visitor sees now. */
  seen: RefObject<HomeState | null>;
};

export function PicturesDialog({
  open,
  onOpenChange,
  ...props
}: Props & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-6 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t.pictures}</DialogTitle>
          <DialogDescription>{t.picturesText}</DialogDescription>
        </DialogHeader>
        {/* The dialog removes this when it closes, so each time starts fresh. */}
        <Pictures {...props} />
      </DialogContent>
    </Dialog>
  );
}

type Picture = { file: File; url: string; title: string };

const VIEW = "view";
const ALL = "all";
const PER_ROOM = 4;

function Pictures({ home, project, code, isSample, view, seen }: Props) {
  const colours = useTokens();
  const { rooms } = buildLevels(home, home.floors)[0];
  const [what, setWhat] = useState(VIEW);
  /** How many pictures we make now. */
  const [expected, setExpected] = useState(0);
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [error, setError] = useState("");
  const [outdated, setOutdated] = useState(false);
  const [note, setNote] = useState("");
  const urls = useRef<string[]>([]);
  const isOpen = useRef(true);

  useEffect(() => {
    const made = urls.current;
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      made.splice(0).forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const busy = expected > 0;

  async function add(picture: HTMLCanvasElement, room: string, title: string, fileName: string) {
    const labels = {
      name: [project, room].filter(Boolean).join(", "),
      code,
      estimate: t.estimate,
      sample: isSample ? t.sample : null,
    };
    const file = await labelled(picture, labels, colours, fileName);
    if (!isOpen.current) return;
    const url = URL.createObjectURL(file);
    urls.current.push(url);
    setPictures((now) => [...now, { file, url, title }]);
  }

  async function create() {
    setError("");
    setOutdated(false);
    setNote("");
    setPictures([]);
    urls.current.splice(0).forEach((url) => URL.revokeObjectURL(url));

    const chosen = rooms.filter((room) => what === ALL || room.id === what);
    const names = pictureNames(project, what === VIEW ? [t.viewFile] : chosen.flatMap(({ name }) => Array(PER_ROOM).fill(name)));
    setExpected(names.length);
    let camera: ReturnType<typeof openCamera> | null = null;
    try {
      if (what === VIEW) await add(await pictureOfView(view.current!), "", t.viewNow, names[0]);
      else {
        const part = await cameraPart();
        if (!part) return setOutdated(true);
        camera = part.openCamera(home, seen.current!, colours);
      }
      for (const [at, { id, name }] of chosen.entries()) {
        if (!isOpen.current) return;
        for (const [index, picture] of (await camera!.take(id)).entries()) {
          await add(picture, name, t.pictureOf(name, index + 1), names[at * PER_ROOM + index]);
        }
      }
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t.picturesFailed);
    } finally {
      camera?.close();
      setExpected(0);
    }
  }

  const files = pictures.map((picture) => picture.file);
  const ready = pictures.length > 0 && !busy;

  async function saveAll() {
    setNote("");
    try {
      if (files.length === 1) return download(files[0]);
      download(await zipped(files, pictureNames(project, [""])[0].replace(/-01\.jpg$/, ".zip")));
    } catch {
      setNote(t.saveFailed);
    }
  }

  async function send() {
    setNote("");
    try {
      await navigator.share({ files });
    } catch (cause) {
      // The person closed the share window. That is not an error.
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setNote(t.sendFailed);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="what-to-save">{t.whatToSave}</Label>
        <Choice
          id="what-to-save"
          value={what}
          disabled={busy}
          onValue={setWhat}
          options={[
            { value: VIEW, label: t.viewNow },
            { value: ALL, label: t.allRooms(rooms.length * PER_ROOM) },
            ...rooms.map((room) => ({ value: room.id, label: t.oneRoom(room.name, PER_ROOM) })),
          ]}
        />
      </div>

      <Button variant={ready ? "outline" : "default"} className={PILL} disabled={busy} onClick={create}>
        {busy && <Spinner />}
        {busy ? t.creating : ready ? t.createAgain : t.create}
      </Button>

      <ErrorText text={outdated ? t.outdated : error} />
      {outdated && (
        <Button variant="outline" className={PILL} onClick={() => window.location.reload()}>
          <RotateCw />
          {t.reload}
        </Button>
      )}
      <p role="status" className="text-sm text-muted-foreground">
        {busy && t.progress(pictures.length, expected)}
        {ready && t.ready(pictures.length)}
      </p>

      {ready && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button className={PILL} onClick={saveAll}>
              <Download />
              {t.download(files.length)}
            </Button>
            {canSend(files) && (
              <Button variant="secondary" className={PILL} onClick={send}>
                <Send />
                {t.send}
              </Button>
            )}
          </div>
          <p role="status" className="text-sm text-muted-foreground empty:hidden">
            {note}
          </p>
        </>
      )}

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {pictures.map((picture) => (
          <li key={picture.url} className="space-y-2">
            {/* A local picture of this tab. next/image cannot make it smaller. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={picture.url} alt={picture.title} className="aspect-4/3 w-full rounded-lg bg-surface-2 object-contain" />
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 text-sm break-words">{picture.title}</span>
              {pictures.length > 1 && ready && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-control shrink-0 rounded-full"
                  aria-label={t.downloadOne(picture.title)}
                  onClick={() => download(picture.file)}
                >
                  <Download />
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
