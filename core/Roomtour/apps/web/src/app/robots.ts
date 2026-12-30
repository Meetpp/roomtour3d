import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/**
 * /robots.txt. It blocks nothing on purpose: Google must open a page to see that it says "do not
 * index", and the privacy page gets its text from /api. It is not a lock. The sign-in protects the data.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${SITE_URL}/sitemap.xml` };
}
