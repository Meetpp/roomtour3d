// Makes public/maintenance.html: one file with everything inside, because nginx shows it while the
// app is down and no other file can load. Run: npm run build:maintenance
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { START_SCRIPT } from "../src/i18n/language.ts";

const web = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(web + path, "utf8");

const bundle = (file, format) => execFileSync(
  "npx",
  ["--yes", "esbuild@0.28.2", `maintenance/${file}`, "--bundle", "--minify", `--format=${format}`, "--charset=utf8", "--target=es2022", "--legal-comments=none"],
  { cwd: web, encoding: "utf8", maxBuffer: 2 ** 26, stdio: ["ignore", "pipe", "inherit"] },
).replaceAll("</script", "<\\/script");

// The colours and the motion of the app, so that a change of a token reaches this page too.
const css = read("src/app/globals.css");
const tokens = new Map();
for (const [, name, value] of css.matchAll(/^\s*(--(?:brand|duration|ease)-[a-z-]+):\s*([^;]+);/gm)) if (!tokens.has(name)) tokens.set(name, value);

// The logo is the one of components/shell/logo.tsx.
const attributes = { strokeWidth: "stroke-width", strokeLinecap: "stroke-linecap", strokeLinejoin: "stroke-linejoin" };
const logo = [...read("src/components/shell/logo.tsx").matchAll(/<svg[\s\S]*?<\/svg>/g)]
  .map(([svg]) =>
    svg
      .replace(/className=\{[^}]*\}/, "")
      .replace('className="stroke-brand-sand"', 'stroke="var(--brand-sand)"')
      .replaceAll('className="fill-brand-sand"', 'fill="var(--brand-sand)"')
      .replace('className="fill-(--brand-olive) stroke-(--brand-olive)"', 'fill="var(--brand-olive)" stroke="var(--brand-olive)"')
      .replace("aria-hidden\n", 'aria-hidden="true"\n')
      .replace(/stroke(Width|Linecap|Linejoin)/g, (name) => attributes[name]),
  )
  .join("");
if (logo.includes("className") || !logo) throw new Error("logo.tsx changed: update this script.");

const page = read("maintenance/page.html")
  .replace("/*TOKENS*/", () => [...tokens].map(([name, value]) => `${name}:${value}`).join(";"))
  .replace("/*LOGO*/", () => logo)
  .replace("/*LANGUAGE*/", () => START_SCRIPT)
  .replace("/*WORDS*/", () => bundle("words.ts", "iife"))
  .replace("/*SCRIPT*/", () => bundle("page.ts", "esm"));
writeFileSync(`${web}public/maintenance.html`, page);
console.log(`public/maintenance.html: ${Math.round(page.length / 1024)} KB`);
