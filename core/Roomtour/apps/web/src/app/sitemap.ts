import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/** /sitemap.xml: the pages that a search engine must find. Add a new public page here, and listed() to its metadata. */
const PAGES = ["/", "/signup", "/privacy", "/terms"];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((page) => ({ url: `${SITE_URL}${page}` }));
}
