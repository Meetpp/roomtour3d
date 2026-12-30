import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { openSharedForPreview } from "@/api";
import { PREVIEW_SIZE } from "@/features/F11/preview-picture";
import { SharedLoading, SharedScreen } from "@/features/F19/shared-screen";
import { en } from "@/i18n/en";

const t = en.shared;

/** A chat app shows this title, text and picture. A project that is not for everybody shows only the general title. */
export async function generateMetadata({ params }: PageProps<"/s/[key]">): Promise<Metadata> {
  const { key } = await params;
  const shared = await openSharedForPreview(key);
  // A link is only for the person who got it, so a search engine must not list it.
  const robots = { index: false, follow: false };
  if (!shared) return { title: t.pageTitle(), robots };

  const from = await headers();
  const host = from.get("x-forwarded-host") ?? from.get("host") ?? "localhost:3000";
  const site = `${from.get("x-forwarded-proto") ?? "http"}://${host}`;
  const title = t.pageTitle(shared.name);
  const description = t.previewText(shared.plans.length, shared.address);
  const picture = { url: `${site}/s/${encodeURIComponent(key)}/preview`, ...PREVIEW_SIZE, alt: t.previewPicture(shared.name) };
  return {
    title,
    description,
    robots,
    openGraph: { title: shared.name, description, siteName: "Room Tour 3D", type: "website", images: [picture] },
    twitter: { card: "summary_large_image", title: shared.name, description, images: [picture] },
  };
}

/** The rest of the page is the same for each link. This tells Next.js that the title is not. */
async function EachLink() {
  await connection();
  return null;
}

export default function Page() {
  return (
    <>
      <Suspense fallback={<SharedLoading />}>
        <SharedScreen />
      </Suspense>
      <Suspense fallback={null}>
        <EachLink />
      </Suspense>
    </>
  );
}
