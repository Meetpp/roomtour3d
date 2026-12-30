import { openSharedForPreview } from "@/api";
import { previewPicture } from "@/features/F11/preview-picture";

/** The picture of a link for a chat app. A project that is not for everybody has none. */
export async function GET(_request: Request, { params }: RouteContext<"/s/[key]/preview">) {
  const shared = await openSharedForPreview((await params).key);
  return shared ? previewPicture(shared) : new Response(null, { status: 404 });
}
