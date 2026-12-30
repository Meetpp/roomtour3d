/** After a deployment, the server has only the files of the new version. A page that is still open asks for the old ones. */
const MISSING = /failed to load chunk|loading chunk|dynamically imported module|importing a module script failed/i;

/** The browser could not load a part of the app: the page is old, or the connection stopped. */
export const isMissingPart = (error: unknown) =>
  error instanceof Error && (error.name === "ChunkLoadError" || MISSING.test(error.message));

/** For this time after a load by itself, the page does not do it again. So it can never go round and round. */
const WAIT_MS = 60_000;

/** `last`: the time of the last load by itself. True: a fresh load of the page brings the new version. */
export const loadsAgain = (error: unknown, { online, last, now }: { online: boolean; last: number | null; now: number }) =>
  isMissingPart(error) && online && (last === null || now - last > WAIT_MS);
