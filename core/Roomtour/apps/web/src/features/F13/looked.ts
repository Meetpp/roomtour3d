import type { Looked } from "@/api";
import { t } from "@/messages";

/** A room keeps the name from the plan. A feature has a name in the texts. */
export const lookedName = (item: Looked) => (item.kind === "room" ? item.name : t(`activity.feature.${item.name}`));
