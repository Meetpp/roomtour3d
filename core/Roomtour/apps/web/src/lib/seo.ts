/** The public address. A chat app needs the full address of the share picture (app/opengraph-image.jpg). */
export const SITE_URL = "https://twinnest.homes";

/**
 * Lets a search engine list a page. app/layout.tsx hides every page, so a new page is never listed by
 * accident. A public page adds `...listed("/its-address")` to its metadata, and its address to app/sitemap.ts.
 * The site also opens at www, so the page says which address is the main one: SITE_URL.
 */
export const listed = (path: string) => ({
  robots: { index: true, follow: true },
  alternates: { canonical: `${SITE_URL}${path}` },
});

/** Title and description of the landing page, for Google and for a shared link. */
export const LANDING = {
  title: "Room Tour 3D: walk through a home from its floor plan",
  description:
    "Upload a floor plan and walk through your home in 3D before it is built. See the rooms, the sunlight and the airflow, and share it with a link.",
};

/** The tab of "/" for a signed-in person, who sees the plans there. */
export const PLANS_TITLE = "Plans - Room Tour 3D";
