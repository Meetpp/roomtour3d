/** The last days that each choice covers. Today counts as the first one. */
export const PERIODS = { today: 1, "7d": 7, "30d": 30 } as const;
export type Period = keyof typeof PERIODS;

/** Midnight, in the time zone of the person, at the start of the period. */
export function startOf(period: Period, now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - PERIODS[period] + 1);
}

export type View = { period: Period; homeId: string; memberId: string };

/** The choices in the address: ?period=30d&home=flat-london&person=<id>. A broken value counts as no choice. */
export function readView(params: Pick<URLSearchParams, "get">): View {
  const period = params.get("period") ?? "";
  const valid = (name: string, rule: RegExp) => (rule.test(params.get(name) ?? "") ? params.get(name)! : "");
  return {
    period: Object.hasOwn(PERIODS, period) ? (period as Period) : "7d",
    homeId: valid("home", /^[a-z0-9-]{1,60}$/),
    memberId: valid("person", /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
  };
}

export function addressOf({ period, homeId, memberId }: View): string {
  const query = new URLSearchParams();
  if (period !== "7d") query.set("period", period);
  if (homeId) query.set("home", homeId);
  if (memberId) query.set("person", memberId);
  return query.size ? `?${query}` : "";
}
