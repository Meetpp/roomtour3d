import { getBilling, type Me } from "@/api";
import { t } from "@/messages";
import { day, hasPaidThings } from "./billing";

/** What a person who works alone cannot use any more after they join a business. Empty: they paid for nothing. */
export async function leftBehind(me: Me): Promise<string> {
  if (me.role !== "individual") return "";
  try {
    const billing = await getBilling();
    if (!hasPaidThings(billing)) return "";
    const credits = billing.credits.total.toLocaleString("en-US");
    const { state, ends_at } = billing.plan;
    return state === "active" && ends_at
      ? t("billing.leave.plan", { credits, date: day(ends_at) })
      : t("billing.leave.credits", { credits });
  } catch (cause) {
    // The warning is a help. A problem with it must not stop the person.
    console.error("We could not check the plan before the person joins a business.", cause);
    return "";
  }
}
