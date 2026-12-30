import { ImageResponse } from "next/og";
import type { SharedHome } from "@/api";
import { buildLevels, findHome } from "@/features/F4-F8/home";
import { firstState } from "@/features/F4-F8/state";
import { toExplorerHome } from "@/features/plan-to-home/to-explorer";
import { en } from "@/i18n/en";
import { withDesign } from "./own-changes";
import { drawHome, PREVIEW } from "./preview";

const t = en.shared;

/** The size that chat apps expect. */
export const PREVIEW_SIZE = { width: 1200, height: 630 };
const HOME = { width: 700, height: 570 };

/** The newest home of the project with the furniture of the business, or the sample home. */
export function previewPicture({ name, address, plans, is_sample }: SharedHome) {
  const plan = plans.at(0);
  const home = plan ? toExplorerHome(plan, plan.home) : findHome("flat-london")!;
  const state = withDesign(home, firstState(home), plan?.design ?? null);
  const svg = drawHome(buildLevels(home, home.floors)[0], state.items, HOME.width, HOME.height);
  const chip = { padding: "8px 20px", borderRadius: 999, background: PREVIEW.chip };

  // ImageResponse knows only styles, no classes. The colours are our tokens: see preview.ts.
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", gap: 20, padding: "0 30px 0 60px", background: PREVIEW.canvas, color: PREVIEW.text }}>
        <div style={{ display: "flex", flexDirection: "column", width: 390, gap: 18 }}>
          <div style={{ fontSize: 28, color: PREVIEW.quiet }}>Room Tour 3D</div>
          <div style={{ fontSize: name.length > 30 ? 42 : 56, lineHeight: 1.1, wordBreak: "break-word" }}>{shorten(name, 70)}</div>
          {address && <div style={{ fontSize: 28, color: PREVIEW.quiet }}>{shorten(address, 60)}</div>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 12, fontSize: 24 }}>
            <div style={{ ...chip, color: PREVIEW.accent }}>{t.previewCall}</div>
            <div style={{ ...chip, color: PREVIEW.warning }}>{t.estimate}</div>
            {(!plan || is_sample) && <div style={chip}>{t.sample}</div>}
          </div>
        </div>
        {/* This is no page: next/image cannot work here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" {...HOME} src={`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`} />
      </div>
    ),
    // Short, because the business can make the project private.
    { ...PREVIEW_SIZE, headers: { "Cache-Control": "public, max-age=300" } },
  );
}

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
