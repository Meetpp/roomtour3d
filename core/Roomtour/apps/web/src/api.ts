// One place for every call to the API. A component never calls fetch.

import type { OwnCopy } from "./features/F11/own-changes";
import type { HomeDesign } from "./features/F4-F8/plan-design";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api";

/** A hung server accepts the connection and never answers. Fail instead of waiting. */
const TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** One page of a list, and the numbers the API sends in headers (apps/api/app/pagination.py). */
export type Page<T> = {
  items: T[];
  /** All rows that match, over all pages. */
  total: number;
  page: number;
  size: number;
  /** For a list with a status filter: the rows of each status, for the same search. */
  counts: Record<string, number>;
};

/** What a list screen asks for. Empty values are left out of the address. */
export type PageQuery = { page: number; size: number; q?: string; status?: string | string[]; role?: string };

function pageAddress(path: string, query: PageQuery & Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (one !== undefined && one !== null && one !== "") params.append(key, String(one));
    }
  }
  return `${path}${path.includes("?") ? "&" : "?"}${params}`;
}

async function getPage<T>(path: string, query: PageQuery & Record<string, unknown>): Promise<Page<T>> {
  const { data: items, headers } = await request<T[]>(pageAddress(path, query), { credentials: "include" });
  const read = (name: string) => headers.get(name);
  let counts: Record<string, number> = {};
  try {
    counts = JSON.parse(read("X-Status-Counts") ?? "{}");
  } catch {
    // A list with no status sends no counts.
  }
  return {
    items,
    total: Number(read("X-Total-Count") ?? items.length),
    page: Number(read("X-Page") ?? query.page),
    size: Number(read("X-Page-Size") ?? query.size),
    counts,
  };
}

async function get<T>(path: string, init: RequestInit = {}, timeout = TIMEOUT_MS): Promise<T> {
  return (await request<T>(path, init, timeout)).data;
}

/** The answer and its headers. Most calls need only the answer: use get or send. */
async function request<T>(
  path: string,
  init: RequestInit = {},
  timeout = TIMEOUT_MS,
): Promise<{ data: T; headers: Headers }> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      cache: "no-store",
      ...init,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new Error("The server took too long to answer. Try again.");
    }
    throw new Error("We could not reach the server. Check your connection and try again.");
  }

  if (!response.ok) {
    // Every error of the API has the body { message }, with a text for the user.
    const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
    throw new ApiError(
      response.status,
      // No message: the answer did not come from the API itself, for example while it restarts.
      typeof body?.message === "string" ? body.message : "The server is not available. Wait a moment, then try again.",
    );
  }

  const data = response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  return { data, headers: response.headers };
}

/** The API allows no other headers, so a key goes in the body. */
function send<T>(
  path: string,
  method = "GET",
  body?: unknown,
  extra: RequestInit = {},
  timeout = TIMEOUT_MS,
): Promise<T> {
  return get<T>(
    path,
    {
      ...extra,
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    timeout,
  );
}

/** For a request that waits until the mail server took the email. */
const EMAIL_TIMEOUT_MS = 20_000;

// --- The credits in the top bar ---

const creditListeners = new Set<() => void>();
/** Calls back after each call that can change the credits (F22). Returns the function that stops it. */
export function onCreditsChange(listener: () => void): () => void {
  creditListeners.add(listener);
  return () => void creditListeners.delete(listener);
}
const tellCredits = () => creditListeners.forEach((listener) => listener());
/** Put this around a call that uses credits, buys them or gives them back. */
async function changesCredits<T>(call: Promise<T>): Promise<T> {
  const answer = await call;
  tellCredits();
  return answer;
}

// --- Sign-in and invitations ---

export type Role =
  | "platform_admin"
  | "owner"
  | "admin"
  | "architect"
  | "executive"
  | "agent"
  | "buyer"
  | "individual";

export type OrgStatus = "pending" | "approved" | "rejected";

/** `reason`: why Room Tour 3D refused the business. */
export type Organization = { id: string; name: string; status: OrgStatus; reason: string | null };

export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role;
  organization: Organization | null;
  /** An agent can work for more than one business. `organization` is then the first one. */
  organizations: Organization[];
  /** Two-step sign-in: after the password, a code by email. */
};

export type BusinessKind = "builder" | "agency" | "studio";
export type ProjectCount = "1" | "2-5" | "6+";

/** The answers of the business form. `country` is an ISO code, for example IN. */
export type BusinessForm = {
  name: string;
  kind: BusinessKind;
  project_count: ProjectCount;
  has_architect: boolean;
  country: string;
  city: string;
  phone: string;
};

export type Business = {
  id: string;
  name: string;
  status: OrgStatus;
  /** The last refusal. It stays after the owner sends the form again. */
  reason: string | null;
  /** Null for a business from before these questions. */
  kind: BusinessKind | null;
  project_count: ProjectCount | null;
  has_architect: boolean | null;
  country: string | null;
  city: string;
  phone: string;
  owner_name: string;
  owner_email: string;
  created_at: string;
};

export type Invitation = {
  id: string;
  token: string;
  role: Role;
  expires_at: string;
  email_sent: boolean;
};

export type InvitationStatus = "pending" | "accepted" | "expired" | "revoked" | "replaced";

/** One row of the history. Old rows have no name and no email. */
export type InvitationRecord = {
  id: string;
  name: string | null;
  email: string | null;
  role: Role;
  status: InvitationStatus;
  invited_by_name: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  revoked_by_name: string | null;
  can_revoke: boolean;
  can_renew: boolean;
};

export type NewAccount = {
  name: string;
  email: string;
  password: string;
  /** The version of the privacy policy that the person ticked (F23). Without it, the server refuses. */
  policy_version?: string;
};

export type Signup = NewAccount & {
  account_type: "individual" | "business";
  business?: BusinessForm;
};

// The last answer to "who is signed in", so a new page draws at once instead of waiting.
// It only picks the screen. The server still checks every request.
let lastMe: Me | null = null;
export const knownMe = () => lastMe;
export const forgetMe = () => {
  lastMe = null;
};
const remember = (me: Me) => {
  markSignedIn(true);
  return (lastMe = me);
};

// Only to say "your session ended" to a person who was signed in here. It gives no access.
const SIGNED_IN = "twinnest-signed-in";
function markSignedIn(yes: boolean) {
  try {
    if (yes) localStorage.setItem(SIGNED_IN, "1");
    else localStorage.removeItem(SIGNED_IN);
  } catch {
    // A browser can refuse storage. Then the person only misses the message.
  }
}
export function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN) !== null;
  } catch {
    return false;
  }
}
const signedOut = () => {
  markSignedIn(false);
  forgetMe();
};

/** Null: the person must first open the link in our email (EMAIL_CONFIRMATION of the API). */
export const signup = (account: Signup) =>
  send<Me | { status: "check_email" }>("/auth/signup", "POST", account).then((answer) =>
    "status" in answer ? null : remember(answer),
  );
export const confirmEmail = (token: string, password: string) =>
  send<Me>("/auth/confirm-email", "POST", { token, password }).then(remember);
/** Use `useSignIn` in features/auth: with two-step sign-in, the password is not enough. */
export const login = (email: string, password: string) =>
  send<Me | { status: "code_needed" }>("/auth/login", "POST", { email, password }, {}, EMAIL_TIMEOUT_MS).then(
    (answer) => ("status" in answer ? answer : remember(answer)),
  );
const digits = (code: string) => code.replace(/\s/g, "");
export const sendLoginCode = (code: string) =>
  send<Me>("/auth/login/code", "POST", { code: digits(code) }).then(remember);
/** Two-step sign-in for every account. Only the Room Tour 3D admin can read or change it. */
export const getTwoFactor = () => send<{ on: boolean }>("/admin/two-factor");
export const setTwoFactor = (on: boolean) =>
  send<void>(on ? "/admin/two-factor" : "/admin/two-factor/off", "POST");
/** Sends a code to the address of the account, for a home that is shared with some people only. */
export const sendEmailCode = () =>
  send<{ status: "code_needed" }>("/auth/email-code", "POST", undefined, {}, EMAIL_TIMEOUT_MS);
export const confirmEmailCode = (code: string) =>
  send<void>("/auth/email-code/confirm", "POST", { code: digits(code) });
export const logout = () => send<void>("/auth/logout", "POST").then(signedOut);
export const forgotPassword = (email: string) =>
  send<{ status: string }>("/auth/forgot-password", "POST", { email });
export const resetPassword = (token: string, password: string) =>
  send<void>("/auth/reset-password", "POST", { token, password }).then(signedOut);
export const getMe = () => send<Me>("/auth/me").then(remember);
export const changeName = (name: string) => send<Me>("/auth/me", "PATCH", { name }).then(remember);
export const changePassword = (current: string, password: string) =>
  send<void>("/auth/change-password", "POST", { current_password: current, password });

/** The choices of the Settings page, saved on the account, and the values a person can choose. */
export type SettingOption = { value: string; label: string };
export type SettingValues = {
  language: string;
  /** Null: the currency of each unit. */
  currency: string | null;
  unit: "m" | "ft";
};
export type AccountSettings = {
  values: SettingValues;
  options: { languages: SettingOption[]; currencies: SettingOption[]; units: SettingOption[] };
};
export const getAccountSettings = () => send<AccountSettings>("/settings");
export const saveAccountSettings = (values: SettingValues) =>
  send<AccountSettings>("/settings", "PUT", values);

/** The form of the own business, after Room Tour 3D refused it. */
export const getRefusedBusiness = () => send<Business>("/auth/business");
export const sendBusinessAgain = (form: BusinessForm) => send<Business>("/auth/business", "PUT", form);

export const getBusinesses = (status: OrgStatus) =>
  send<Business[]>(`/admin/businesses?status=${status}`);
/** One page of the businesses with this status. `q` searches name, owner and city. */
export const getBusinessPage = (status: OrgStatus, query: PageQuery) =>
  getPage<Business>("/admin/businesses", { ...query, status });
export const approveBusiness = (id: string) =>
  send<Business>(`/admin/businesses/${id}/approve`, "POST");
export const rejectBusiness = (id: string, reason: string) =>
  send<Business>(`/admin/businesses/${id}/reject`, "POST", { reason });

export const createInvitation = (invitee: { name: string; email: string; role: Role }) =>
  send<Invitation>("/invitations", "POST", invitee);
export const listInvitations = () => send<InvitationRecord[]>("/invitations");
/** `status` and `q` (name or email) filter on the server; `counts` has each status. */
export const getInvitationPage = (query: PageQuery) => getPage<InvitationRecord>("/invitations", query);
export const revokeInvitation = (id: string) =>
  send<InvitationRecord>(`/invitations/${encodeURIComponent(id)}/revoke`, "POST");
export const renewInvitation = (id: string) =>
  send<Invitation>(`/invitations/${encodeURIComponent(id)}/renew`, "POST");
export type InvitationInfo = {
  organization_name: string;
  role: Role;
  name: string | null;
  email: string | null;
  invited_by_name: string;
  expires_at: string;
  /** The person signs in and joins, instead of making an account. */
  has_account: boolean;
};
export const getInvitation = (token: string) =>
  send<InvitationInfo>("/invitations/lookup", "POST", { token });
export const acceptInvitation = (token: string, account: NewAccount) =>
  send<Me>("/invitations/accept", "POST", { ...account, token }).then(remember);
/** For a signed-in person: an agent of another business, or a person with none. */
export const joinBusiness = (token: string) =>
  send<Me>("/invitations/join", "POST", { token }).then(remember);

// --- F20: leads ---

export type LeadStatus = "new" | "discussion" | "hold" | "issue" | "call_again" | "booked";

/** `at` and `call_at` are moments with a time zone. `booked_on` is a day: "2026-12-27". */
/** A room or a feature that a visitor opened, and how many times. */
export type Looked = ({ kind: "feature"; name: Feature } | { kind: "room"; name: string }) & { clicks: number };

export type Lead = {
  id: string;
  home_id: string;
  /** Null for a sample home: the web app knows its name. */
  home_name: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  owner: string | null;
  business: string | null;
  status: LeadStatus;
  call_at: string | null;
  booked_on: string | null;
  /** Its booking record (F14). */
  booking_id: string | null;
  /** Both sides confirmed the record: the lead stays booked. */
  booking_locked: boolean;
  /** The most opened first. Null when the buyer did not agree to be counted. */
  looked: Looked[] | null;
  /** The newest first. */
  history: {
    at: string;
    status: LeadStatus | "interested";
    note: string | null;
    by: string | null;
    call_at: string | null;
    booked_on: string | null;
  }[];
};

/** A share link (/s/<key>), or a sample home with the ID of the member who shared it. */
export type SharedFrom = { link: string } | { home_id: string; ref: string | null };

/** open: show the form. own: a person of this business looks. closed: nobody would get the lead. */
export type Receiver = "open" | "own" | "closed";
export const getReceiver = async (from: SharedFrom) =>
  (await send<{ receiver: Receiver }>("/leads/receiver", "POST", from)).receiver;

export const sendInterest = (interest: SharedFrom & {
  name: string;
  phone: string;
  email: string | null;
  agreed: boolean;
  visitor_id: string | null;
}) => send<{ request_id: string }>("/leads", "POST", interest);

/** For a buyer who accepts the count of the visit after the form. */
export const connectVisitor = (request_id: string, visitor_id: string) =>
  send<void>("/leads/visitor", "POST", { request_id, visitor_id });
export const getLeads = () => send<Lead[]>("/leads");
/** `status` and `q` filter on the server; `counts` has each status for the same search. */
export const getLeadPage = (query: PageQuery) => getPage<Lead>("/leads", query);
export const getLead = (id: string) => send<Lead>(`/leads/${encodeURIComponent(id)}`);
export const changeLead = (
  id: string,
  change: { status: LeadStatus; call_at: string | null; booked_on: string | null; note: string | null },
) => send<Lead>(`/leads/${id}`, "PATCH", change);

// --- F14: booking records. There is no call that changes one: only two confirmations ---

/** builder and buyer: who must confirm now. confirmed: locked for good. */
export type BookingStatus = "builder" | "buyer" | "confirmed";
export type BookingRow = {
  id: string;
  lead_id: string;
  status: BookingStatus;
  project: string;
  unit: string;
  floor: number;
  buyer: string;
  price: number;
  currency: string;
  created_at: string;
  buyer_confirmed_at: string | null;
  time_zone: string | null;
  is_sample: boolean;
};
export type Booking = BookingRow & {
  address: string;
  builder: string;
  /** The unit is a mirror of the plan in `home`. */
  mirrored: boolean;
  /** The copy from the day of the record, not the home of today. */
  home: PlanHome;
  /** The price of the unit on the day of the record. */
  unit_price: number | null;
  unit_currency: string | null;
  builder_confirmed_at: string | null;
  builder_confirmed_by: string | null;
  hash: string | null;
  /** The server calculates the hash again at each read. Null before both confirmed. */
  unchanged: boolean | null;
  /** The test payment of the booking amount, in whole units. It is not a part of the locked record. */
  payment: { amount: number; currency: string; paid_at: string; reference: string } | null;
  payments_ready: boolean;
};
export type BookingUnits = {
  project: string;
  units: {
    id: string;
    number: string;
    floor: number;
    price: number | null;
    currency: string | null;
    /** Why this unit cannot have a record now. */
    blocked: "no_plan" | "taken" | null;
  }[];
};
export const getBookingUnits = (leadId: string) => send<BookingUnits>(`/leads/${leadId}/units`);
export const createBooking = (
  leadId: string,
  body: { unit_id: string; buyer: string; price: number; currency: string },
) => changesCredits(send<Booking>(`/leads/${leadId}/booking`, "POST", body));
export const getBookingPage = (query: PageQuery) => getPage<BookingRow>("/bookings", query);
export const getBooking = (id: string) => send<Booking>(`/bookings/${encodeURIComponent(id)}`);
export const confirmAsBuilder = (id: string) => send<Booking>(`/bookings/${id}/builder`, "POST");
export const confirmAsBuyer = (id: string) =>
  send<Booking>(`/bookings/${id}/buyer`, "POST", {
    agreed: true,
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
export const deleteBooking = (id: string) => send<void>(`/bookings/${id}`, "DELETE");
export const startBookingPayment = (id: string, amount: number) =>
  send<PaymentOrder>(`/bookings/${id}/payment`, "POST", { amount });
/** 402: Razorpay did not take the money. After every other error, a later try can still work. */
export const verifyBookingPayment = (id: string, result: PaymentResult) =>
  send<Booking>(`/bookings/${id}/payment/verify`, "POST", result);

// --- F13: visits, clicks and the Activity page ---

export type Feature = "sunlight" | "airflow" | "weather" | "vastu" | "furniture" | "colours" | "floor_view" | "area";
/** The buttons of the share page that we count. */
export type ShareAction = "copy_link" | "whatsapp" | "walk_inside" | "pictures" | "clip";

export type Activity = {
  /** The choices of the two filters: every home and person this user may see. */
  homes: { id: string; name: string | null }[];
  people: { id: string; name: string }[];
  visitors: number;
  link_opens: number;
  interested: number;
  /** The most used first. */
  features: { id: Feature; clicks: number }[];
  actions: { id: ShareAction; clicks: number }[];
  rooms: { name: string; clicks: number }[];
  top_homes: { id: string; name: string | null; opens: number }[];
  /** The plans of the projects: a buyer sees each one as a unit. Missing while the API is older than this page. */
  top_units?: { id: string; name: string; home_name: string | null; opens: number }[];
  /** One row for each person who can share a link, also with no visits yet. */
  results: { id: string; name: string; visitors: number; opens: number; interested: number; booked: number }[];
  /** The most active first. `name` is only there for a person who sent the form. */
  most_active: {
    code: string;
    name: string | null;
    home_id: string;
    home_name: string | null;
    owner: string | null;
    opens: number;
    /** On features, rooms and buttons together. */
    clicks: number;
    /** The most opened first. `likes_first`: the first one has clearly more clicks. */
    looked: Looked[];
    likes_first: boolean;
    call: "asked" | "booked" | "none";
  }[];
};

export type ActivityFilter = { since: Date; homeId: string; memberId: string };

/** An empty ID means "all". */
export const getActivity = ({ since, homeId, memberId }: ActivityFilter) => {
  const query = new URLSearchParams({ since: since.toISOString() });
  if (homeId) query.set("home_id", homeId);
  if (memberId) query.set("member_id", memberId);
  return send<Activity>(`/activity?${query}`);
};

// --- Overview: the numbers of a business, for its owner and admins ---

export type OverviewCount = { key: string; count: number };

export type Overview = {
  days: number;
  /** Plans, projects, leads and members: all time. Visitors and visits: the chosen days. */
  totals: {
    plans: number;
    ready_plans: number;
    projects: number;
    leads: number;
    booked_leads: number;
    visitors: number;
    visits: number;
    members: number;
  };
  /** The largest first. */
  plans_by_status: OverviewCount[];
  leads_by_status: OverviewCount[];
  members_by_role: OverviewCount[];
  /** One row for each day, the oldest first. `date` is YYYY-MM-DD in the person's time zone. */
  daily: { date: string; plans: number; leads: number; visits: number }[];
};

/** The browser sends its own time zone, so each day starts at its midnight. */
export const getOverview = (days: number) => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return send<Overview>(`/overview?${new URLSearchParams({ days: String(days), tz })}`);
};

// --- Overview of the whole platform, for the Room Tour 3D admin ---

export type PlatformOverview = {
  days: number;
  /** new_people, visits and payments: the chosen days. The rest: all time. */
  totals: {
    businesses: number;
    pending_businesses: number;
    people: number;
    new_people: number;
    plans: number;
    ready_plans: number;
    projects: number;
    leads: number;
    visits: number;
    payments: number;
  };
  /** Paid in the chosen days, as one amount in the currency of the admin (Settings, else US dollars), in its
   *  smallest unit. `left_out`: payments that it does not include, because their currency has no rate now. */
  revenue: { currency: string; decimals: number; amount: number; left_out: number };
  businesses_by_status: OverviewCount[];
  plans_by_status: OverviewCount[];
  /** "individual": a person with no business. */
  people_by_role: OverviewCount[];
  /** Approved businesses with the most plans. */
  top_businesses: { id: string; name: string; city: string; plans: number; leads: number }[];
  daily: { date: string; people: number; businesses: number; plans: number; payments: number }[];
  /** The page "Plan reading" tells what is wrong. */
  plan_reading_problem: boolean;
};

export const getPlatformOverview = (days: number) => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return send<PlatformOverview>(`/admin/overview?${new URLSearchParams({ days: String(days), tz })}`);
};

// --- Who reads the plans, for the Room Tour 3D admin ---

export type ReadingCompany = {
  id: string;
  name: string;
  maker: string;
  hasKey: boolean;
  /** We use this key when the first one fails. */
  hasSpareKey: boolean;
  /** A key is saved, but the server cannot open it any more. */
  keyLost: boolean;
  model: string | null;
  label: string | null;
  shown: boolean;
  /** It has a key, and its model passed the test. */
  ready: boolean;
  testedModel: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
};
export type PlanReading = { canSaveKeys: boolean; mode: "engine" | "ai"; company: string | null; companies: ReadingCompany[] };
export type PlanReadingChange = Pick<PlanReading, "mode" | "company"> & {
  companies: Pick<ReadingCompany, "id" | "model" | "label" | "shown">[];
};
/** `imageChecked`: the list has only models that read pictures. */
export type ModelList = { models: { id: string; label: string }[]; imageChecked: boolean };

/** The server asks an outside company, and that can take a minute. */
const COMPANY_TIMEOUT_MS = 70_000;
const askCompany = <T>(id: string, path: string, method?: string, body?: unknown) =>
  send<T>(`/admin/plan-reading/${encodeURIComponent(id)}/${path}`, method, body, {}, COMPANY_TIMEOUT_MS);

export const getPlanReading = () => send<PlanReading>("/admin/plan-reading");
export const savePlanReading = (change: PlanReadingChange) => send<PlanReading>("/admin/plan-reading", "PUT", change);
export type KeySlot = "key" | "spare-key";
export const saveCompanyKey = (id: string, slot: KeySlot, key: string) => askCompany<PlanReading>(id, slot, "PUT", { key });
export const removeCompanyKey = (id: string, slot: KeySlot) => askCompany<PlanReading>(id, slot, "DELETE");
export const getCompanyModels = (id: string) => askCompany<ModelList>(id, "models");
export const testCompanyModel = (id: string, model: string) =>
  askCompany<{ ok: boolean; reason: string | null; settings: PlanReading }>(id, "test", "POST", { model });

export type Visit = SharedFrom & { visitor_id: string; visit_id: string };

/** `keepalive` lets the last clicks leave when the person closes the page. */
export const sendEvents = (visit: Visit, clicks: Feature[], rooms: string[], actions: ShareAction[], plans: string[]) =>
  send<void>("/events", "POST", { ...visit, clicks, rooms, actions, ...(plans.length > 0 && { plans }) }, { keepalive: true });

// --- F22: plan and payment ---

export type CreditLevel = "ok" | "low" | "very_low" | "empty";

/** `decimals` is the number of Razorpay. A browser can have another one for the same currency, so never use that. */
export type Currency = { code: string; decimals: number };

export type BillingItem = {
  id: string;
  kind: "plan" | "pack";
  name: string;
  credits: number;
  /** In the smallest unit: US cents for the Room Tour 3D admin, `Billing.currency` for a payer. */
  price: number;
};

export type Billing = {
  /** False when the server has no Razorpay test keys. Then nobody can pay. */
  ready: boolean;
  plan: { name: string; state: "none" | "active" | "ended"; ends_at: string | null };
  /** Of one month. */
  plan_days: number;
  /** Of the plan, in one payment. Missing while the API is older than this page. */
  max_months?: number;
  credits: { total: number; plan: number; extra: number; level: CreditLevel };
  /** The choice of the person, else of the phone number of the business, else US dollars. Razorpay gives the rate. */
  currency: Currency;
  items: BillingItem[];
  /** Only the actions that this payer can do, and that use credits now. 0 credits: free. */
  rates: { action: string; name: string; credits: number }[];
  /** The newest first. */
  payments: BillingPayment[];
  /** `unknown`: a started payment has no result, so ask with `checkPayments`. `waiting`: Razorpay is busy with it.
   *  The person can pay only when it is `settled`. Missing while the API is older than this page. */
  last_payment?: "settled" | "unknown" | "waiting";
};
export type BillingPayment = {
  id: string;
  name: string;
  /** In the smallest unit of its own currency. */
  amount: number;
  currency: Currency;
  paid_at: string;
  /** Missing while the API is older than this page. */
  invoice?: PaymentInvoice;
};
/** What an invoice says more than the list of payments. */
export type PaymentInvoice = {
  number: string;
  kind: BillingItem["kind"];
  credits: number;
  /** Of a plan. Missing while the API is older than this page. */
  months?: number;
  paid_by: string;
  email: string;
  /** The payment ID of Razorpay. */
  reference: string;
};

export type PaymentOrder = {
  key_id: string;
  order_id: string;
  name: string;
  amount: number;
  currency: string;
  /** Of the buyer of a booking. Empty for a plan or credits: then the signed-in person pays. */
  email?: string | null;
  phone?: string | null;
};

/** What Razorpay gives the browser after a payment. Only the server can say if it is genuine. */
export type PaymentResult = { order_id: string; payment_id: string; signature: string };

/** The actions that use credits now. */
export type CreditAction = "read_plan" | "create_3d" | "booking_record";
/** What an action costs before the person starts it. `cost` is 0 when it is free, or already paid for this thing. */
export type CreditCost = { cost: number; left: number; can_buy: boolean };
/** `reference`: the ID of the plan or the lead, if there is one already. */
export const getCreditCost = (action: CreditAction, reference?: string) =>
  send<CreditCost>(`/credits/${action}${reference ? `?reference=${encodeURIComponent(reference)}` : ""}`);

export const getBilling = () => send<Billing>("/billing");
/** The server asks Razorpay about the payments with no result, for example after a reload in the middle of one. */
export const checkPayments = () => changesCredits(send<Billing>("/billing/check", "POST"));
/** Sends the price that the person saw. The API refuses it (409) if the price or the exchange rate changed since then. */
export const createPaymentOrder = (item: BillingItem, currency: Currency, months = 1) =>
  send<PaymentOrder>("/billing/orders", "POST", {
    item: item.id,
    currency: currency?.code, // None: the API did not get the currencies yet, so it takes dollars.
    amount: item.price * months,
    credits: item.credits * months,
    months: months > 1 ? months : undefined, // An older API does not know it.
  });
/** 402: Razorpay did not take the money. 404: the server does not know this order. After every other error, a later
 *  try can still work. */
export const verifyPayment = (result: PaymentResult) =>
  changesCredits(send<Billing>("/billing/verify", "POST", result));

export type ItemValues = Pick<BillingItem, "credits" | "price">;
export type AdminItem = BillingItem & { lowest: number };
export type Prices = {
  items: AdminItem[];
};
/** `name` is the name before the change. */
export type PriceChange = {
  id: string;
  name: string;
  changed_by: string;
  at: string;
  old: ItemValues;
  new: ItemValues;
};

export type PayerType = "individual" | "enterprise";
/** Both payers, or one of them when the other one cannot do the action. */
export type RateValues = Partial<Record<PayerType, number>>;
/** `in_use` is false when nobody pays for the action yet, whatever its credits are. */
export type AdminRate = { action: string; name: string; credits: RateValues; in_use: boolean };
export type CreditRates = {
  rates: AdminRate[];
};
export type RateChange = {
  id: string;
  name: string;
  payer: PayerType;
  changed_by: string;
  at: string;
  old: number;
  new: number;
};

/** Both histories: the newest first. */
export const getPriceChanges = (query: PageQuery) => getPage<PriceChange>("/admin/price-changes", query);
export const getRateChanges = (query: PageQuery) => getPage<RateChange>("/admin/rate-changes", query);

export const getCreditRates = () => send<CreditRates>("/admin/rates");
/** 409: another admin changed one of these credits since `old`, so load them again. */
export const changeCreditRate = (action: string, old: RateValues, credits: RateValues) =>
  send<CreditRates>(`/admin/rates/${action}`, "PUT", { ...credits, old });

export const getPrices = () => send<Prices>("/admin/prices");
/** 409: another admin changed this item since the page loaded it, so load it again. */
export const changePrice = (seen: AdminItem, { credits, price }: ItemValues) =>
  send<Prices>(`/admin/prices/${seen.id}`, "PUT", {
    credits,
    price,
    old: { credits: seen.credits, price: seen.price },
  });

// --- F4 to F8: sun, weather, Vastu, furniture and colours ---

/** `stale` is true when the outside service failed and this is the last saved answer. */
export type Saved<T> = { data: T; savedAt: number; stale: boolean };

export type FoundAddress = { name: string; lat: number; lon: number };
export const findAddress = (q: string) =>
  get<Saved<FoundAddress[]>>(`/conditions/address?q=${encodeURIComponent(q)}`);

/** Public by design: the map in the browser needs it. Limit it to our address in the Mapbox account. */
export const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? "";

/** `box` is west, south, east, north. A country or a city has one. */
export type MapPlace = { id: string; name: string; detail: string; kind: string; lat: number; lon: number; box: [number, number, number, number] | null };

/**
 * Any place in the world, also while a person types. The terms of Mapbox do not let us save these
 * answers. Use them only to move the map, never in a home.
 */
export async function searchPlaces(text: string): Promise<MapPlace[]> {
  const query = new URLSearchParams({ q: text.slice(0, 200), limit: "6", auto_complete: "true", language: "en", access_token: MAPBOX_TOKEN });
  // "ip" is the default, and it hides far places. A person can look for a plot anywhere.
  query.set("proximity", "0,0");
  type Feature = {
    geometry?: { coordinates?: unknown };
    properties?: { mapbox_id?: string; name?: string; place_formatted?: string; full_address?: string; feature_type?: string; bbox?: unknown };
  };
  let features: Feature[];
  try {
    const response = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error();
    features = ((await response.json()) as { features?: Feature[] }).features ?? [];
  } catch {
    throw new Error("The place search does not answer. Try again, or move the map by hand.");
  }
  const numbers = (value: unknown, count: number): value is number[] =>
    Array.isArray(value) && value.length >= count && value.every((one) => Number.isFinite(one));
  return features.flatMap(({ geometry, properties }, index) => {
    const at = geometry?.coordinates;
    if (!numbers(at, 2) || !properties?.name) return [];
    const { bbox } = properties;
    return [{
      id: properties.mapbox_id ?? String(index), name: properties.name, kind: properties.feature_type ?? "",
      detail: properties.place_formatted ?? properties.full_address ?? "",
      lon: at[0], lat: at[1], box: numbers(bbox, 4) ? (bbox.slice(0, 4) as [number, number, number, number]) : null,
    }];
  });
}

export type WeatherNow = {
  timezone: string;
  time: string;
  temperatureC: number;
  windKmh: number;
  windFromDeg: number;
  code: number;
  sky: "sunny" | "cloudy" | "rain";
};
export const getWeather = (lat: number, lon: number) =>
  get<Saved<WeatherNow>>(`/conditions/weather?lat=${lat}&lon=${lon}`);

/** Points are metres east and north of the home. The data is from OpenStreetMap. */
type AreaPoint = [east: number, north: number];
export type Area = {
  buildings: { points: AreaPoint[]; height: number; heightKnown: boolean }[];
  roads: { points: AreaPoint[]; class: string }[];
  someHeightsUnknown: boolean;
};
export const getArea = (lat: number, lon: number) =>
  get<Saved<Area>>(`/conditions/area?lat=${lat}&lon=${lon}&radius=300`);

export type ClimateMonth = { month: number; highC: number; lowC: number; rainMm: number };
export type Climate = { firstYear: number; lastYear: number; months: ClimateMonth[] };
export const getClimate = (lat: number, lon: number) =>
  get<Saved<Climate>>(`/conditions/climate?lat=${lat}&lon=${lon}`);

export type Rates = { base: string; updated: number; rates: Record<string, number> };
export const getRates = (base: string) => get<Saved<Rates>>(`/conditions/rates?base=${base}`);

export type HomeSettings = { vastuHidden: boolean };
export const getHomeSettings = (homeId: string) => get<HomeSettings>(`/homes/${homeId}/settings`);
export const saveHomeSettings = (homeId: string, settings: HomeSettings, builderKey: string) =>
  send<HomeSettings>(`/homes/${homeId}/settings`, "PUT", { ...settings, builderKey });

type Count = { value: string; buyers: number };
export type BuyerChoices = { buyers: number; colours: Count[]; finishes: Count[]; furniture: Count[] };
export const getBuyerChoices = (homeId: string, builderKey: string) =>
  send<BuyerChoices>(`/homes/${homeId}/choices`, "POST", { builderKey });

export const createCopy = (homeId: string, state: unknown, consent: boolean) =>
  send<{ id: string; editKey: string }>(`/homes/${homeId}/copies`, "POST", { state, consent });
export const updateCopy = (homeId: string, id: string, editKey: string, state: unknown, consent: boolean) =>
  send<{ id: string }>(`/homes/${homeId}/copies/${id}`, "PUT", { state, consent, editKey });
export const readCopy = <T>(homeId: string, id: string) =>
  get<{ id: string; state: T }>(`/homes/${homeId}/copies/${id}`);

// --- Plans (F1). The format of a home is in apps/api/app/home_format.py ---

/** The data is always in metres. The unit tells only how the plan prints its sizes. */
export type LengthUnit = "m" | "cm" | "mm" | "ft" | "in";

export type PlanRoom = {
  id: string;
  name: string;
  type:
    | "living" | "kitchen" | "dining" | "mainBedroom" | "bedroom" | "toilet" | "prayer"
    | "store" | "stairs" | "hall" | "balcony" | "other";
  /** Metres from the top left of the plan: x goes right, y goes down. */
  corners: [number, number][];
  printedSize: string | null;
  /** Why a person must look at this room. */
  note: string | null;
};

export type PlanOpening = {
  id: string;
  kind: "door" | "window" | "passage";
  /** The centre. The server puts it on the nearest wall. */
  x: number;
  y: number;
  width: number;
  main: boolean;
  note: string | null;
};

export type PlanFurniture = {
  id: string;
  kind: "doubleBed" | "wardrobe" | "sofa" | "diningTable" | "coffeeTable" | "tvUnit" | "kitchenCounter" | "toilet" | "basin";
  /** The centre. */
  x: number;
  y: number;
  /** Along its back. */
  width: number;
  depth: number;
  /** Where its back is on the plan: 0 up, 90 right, 180 down, 270 left. */
  turn: 0 | 90 | 180 | 270;
};

export type PlanHome = {
  unit: LengthUnit;
  sizesKnown: boolean;
  rooms: PlanRoom[];
  openings: PlanOpening[];
  /** The walls and the furniture as the plan draws them. Empty when the reader could not trace them. */
  wallBlocks: { x1: number; y1: number; x2: number; y2: number }[];
  furniture: PlanFurniture[];
  wallHeight: number;
  /** Compass direction of the top of the plan. */
  northDeg: number | null;
  address: { name: string; lat: number | null; lon: number | null; timezone: string | null } | null;
  floors: number | null;
  unitFloor: number | null;
};

/** A building is one floor plan that repeats on each floor. */
export type PlanScope = "unit" | "floor" | "building";

export type PlanSummary = {
  id: string;
  name: string;
  /** Reading, Check the plan, 3D ready, Failed. */
  status: "reading" | "check" | "ready" | "failed";
  message: string | null;
  /** The project of the plan. Null: not in a project yet. */
  projectId: string | null;
  /** What the person wants to see. Null: not selected yet, so the reading waits. */
  scope: PlanScope | null;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
};

export type Plan = PlanSummary & {
  pages: number;
  pagesInFile: number;
  isPhoto: boolean;
  /**
   * The plans of the selected scope. A box is left, top, right and bottom, from 0 to 1 of the page.
   * `kind` null: the plan does not tell it. When the file has no plan of the scope, all plans come.
   */
  choices: { page: number; label: string; box: [number, number, number, number]; kind: "unit" | "floor" | null }[];
  /** Null with two or more choices: the user must select one. */
  choice: number | null;
  home: PlanHome | null;
  /** Calculated from the rooms. */
  walls: { x1: number; y1: number; x2: number; y2: number; outside: boolean }[];
  needs: {
    code: "closedRoom" | "sizes" | "north" | "address" | "floors" | "unitFloor";
    message: string;
    /** True: "Create 3D view" is refused until this is solved. */
    blocks: boolean;
  }[];
};

/** 50 MB on a slow phone connection takes longer than a normal call. */
const UPLOAD_TIMEOUT_MS = 300_000;

/** Answers when the file is saved. With a scope the reading starts: ask getPlan again. Without one it waits for readScope. */
export function addPlan(name: string, file: File, projectId?: string, scope?: PlanScope): Promise<Plan> {
  const body = new FormData();
  body.set("name", name);
  body.set("file", file);
  if (projectId) body.set("projectId", projectId);
  if (scope) body.set("scope", scope);
  return changesCredits(get<Plan>("/plans", { method: "POST", credentials: "include", body }, UPLOAD_TIMEOUT_MS));
}

export const getPlans = () => send<{ plans: PlanSummary[] }>("/plans");
/** One page of plans, newest first. `status` can hold several, for example ["check", "failed"]. */
export async function getPlanPage(query: PageQuery): Promise<Page<PlanSummary>> {
  const page = await getPage<never>("/plans", query);
  // This list comes as { plans: [...] }, not as a bare list.
  const items = (page.items as unknown as { plans: PlanSummary[] }).plans;
  return { ...page, items, total: Number.isFinite(page.total) ? page.total : items.length };
}
const readingPlans = new Set<string>();
export async function getPlan(id: string): Promise<Plan> {
  const plan = await send<Plan>(`/plans/${id}`);
  if (plan.status === "reading") readingPlans.add(id);
  // The reading ended. If it failed, the server gave the credits back.
  else if (readingPlans.delete(id)) tellCredits();
  return plan;
}
/** With a choice: read that plan of the page. With null: try again after a failure. */
export const readPlan = (id: string, choice: number | null = null) =>
  changesCredits(send<Plan>(`/plans/${id}/read`, "POST", { choice }));
/** Look for units, floors or a building, and read them. The corrections of this plan go away. */
export const readScope = (id: string, scope: PlanScope) =>
  changesCredits(send<Plan>(`/plans/${id}/read`, "POST", { scope }));
export const savePlanHome = (id: string, home: PlanHome) =>
  send<Plan>(`/plans/${id}/home`, "PUT", home);
/** Metres. The other rooms move with the wall. */
export const setRoomSize = (id: string, roomId: string, size: { width?: number; depth?: number }) =>
  send<Plan>(`/plans/${id}/room-size`, "POST", { roomId, ...size });
/** Metres. Wall 0 goes from the first corner of the room to the second one. */
export const setKnownSize = (id: string, roomId: string, wall: number, length: number) =>
  send<Plan>(`/plans/${id}/known-size`, "POST", { roomId, wall, length });
/** Rename the plan, or move it to a project (null: out of its project). Send only what changes. */
export const changePlan = (id: string, change: { name?: string; projectId?: string | null }) =>
  send<PlanSummary>(`/plans/${id}`, "PATCH", change);
/** Deletes the plan, its file and its pages. Only the person who added it. */
export const deletePlan = (id: string) => changesCredits(send<void>(`/plans/${id}`, "DELETE"));
/** "Create 3D view". */
export const confirmPlan = (id: string) => changesCredits(send<Plan>(`/plans/${id}/confirm`, "POST"));
/** For an <img>: one page of the original plan. */
export const planPageUrl = (id: string, page: number) => `${BASE_URL}/plans/${id}/pages/${page}`;
/** For a download link: the file as the user added it. */
export const planOriginalUrl = (id: string) => `${BASE_URL}/plans/${id}/original`;

// --- F19 and F11: projects, people, link access ---

export type LinkAccess = "private" | "people" | "anyone";

/** What a person can do in a project. The same names as in app/permissions.py. */
export type Action =
  | "open_project"
  | "share_link"
  | "work_on_leads"
  | "try_interior"
  | "edit_plan"
  | "delete_project"
  | "choose_executives"
  | "choose_agents"
  | "set_access_and_price"
  | "create_booking"
  | "see_activity_of_others"
  | "invite_agent"
  | "invite_executive_or_architect"
  | "invite_admin"
  | "manage_staff";

export type Project = {
  id: string;
  name: string;
  address: string;
  access: LinkAccess;
  is_sample: boolean;
  organization_name: string | null;
  actions: Action[];
};

export type Person = { id: string; name: string; email: string };
export type Member = Person & { role: Role; invited_by: string | null; actions: Action[] };
export type TeamMember = Member & { projects: string[]; can_manage: boolean };
export type BusinessStaff = Business & { members: Member[] };

export type ProjectPeople = {
  project: Project;
  emails: string[];
  executives: Person[];
  agents: Person[];
  can_choose_executives: Person[];
  can_choose_agents: Person[];
};

/** A finished plan of a shared project. The id is only for the own copy of the buyer (F7). */
export type SharedPlan = {
  id: string;
  name: string;
  home: PlanHome;
  /** The furniture and the colours that the business saved. Null: nobody saved them yet. */
  design: HomeDesign | null;
  /** Null: nobody set a price, or the units of this plan have different prices. */
  price: number | null;
  currency: string | null;
};

export type SharedHome = {
  name: string;
  address: string;
  is_sample: boolean;
  organization_name: string | null;
  referral_code: string | null;
  /** Newest first. Empty: the project has no finished plan yet, so the page shows the sample home. */
  plans: SharedPlan[];
  /** Only for a person of the team, and only while the link is not open for everybody. */
  for_team: { access: "private" | "people"; project_id: string; can_change: boolean } | null;
};

/** A unit that a buyer can compare (F12). A finished plan with no units is one unit itself. */
export type UnitToCompare = {
  id: string;
  name: string;
  /** 0 is the ground floor. */
  floor: number | null;
  /** The unit is a mirror of its plan. */
  mirrored: boolean;
  plan_id: string;
  price: number | null;
  currency: string | null;
};
export type BuildingToCompare = {
  id: string;
  /** The key of the link that opens the plans of this building. */
  link: string;
  name: string;
  address: string;
  is_sample: boolean;
  floors: number | null;
  units: UnitToCompare[];
};
/** One builder, so two builders are never on one screen. `name` null: a person who works alone. */
export type BuilderToCompare = { name: string | null; buildings: BuildingToCompare[] };

export type ProjectWithPlans = Project & { plans: PlanSummary[] };

export const getProjects = () => send<Project[]>("/projects");
export const getProjectPage = (query: PageQuery) => getPage<Project>("/projects", query);
/** The address can stay empty: "Add a plan" does not ask for it. */
export const createProject = (name: string, address = "") =>
  send<Project>("/projects", "POST", { name, address });
export const getProject = (id: string) => send<ProjectWithPlans>(`/projects/${id}`);
export const changeProject = (id: string, name: string, address: string) =>
  send<Project>(`/projects/${id}`, "PUT", { name, address });
/** The plans stay, out of any project. The share links of the project stop working. */
export const deleteProject = (id: string) => send<void>(`/projects/${id}`, "DELETE");
/** What "Add a plan" asks about the project (F17). */
export type ProjectDetails = {
  propertyType: "flats" | "houses" | "commercial" | "mixed";
  level: "unit" | "floor" | "building";
  /** With the ground floor. */
  floors: number;
};
export type Unit = {
  id: string;
  number: string;
  /** 0 is the ground floor. */
  floor: number;
  /** The unit is a mirror of the plan. */
  mirrored: boolean;
  /** The plan of the unit. Null: the plan was deleted. */
  planId: string | null;
  /** Null: nobody set a price yet. */
  price: number | null;
  currency: string | null;
  /** Its booking record (F14). Such a unit cannot change or go away. */
  booking: "draft" | "confirmed" | null;
};
export type ProjectUnits = { details: ProjectDetails | null; units: Unit[] };
/** Saves the answers and makes the units of this plan. Units that exist stay as they are. */
export type ProjectDetailsIn = ProjectDetails & {
  planId: string;
  /** For the level "unit" and "floor". */
  floor?: number;
  /** For the level "floor" and "building". */
  unitsPerFloor?: number;
  /** For the level "unit". Empty: the server gives a number. */
  unitNumber?: string;
};
export const getProjectUnits = (id: string) => send<ProjectUnits>(`/projects/${id}/units`);
export const saveProjectDetails = (id: string, details: ProjectDetailsIn) =>
  send<ProjectUnits>(`/projects/${id}/details`, "PUT", details);
export const changeUnit = (id: string, unitId: string, number: string, floor: number) =>
  send<ProjectUnits>(`/projects/${id}/units/${unitId}`, "PUT", { number, floor });
export const deleteUnit = (id: string, unitId: string) =>
  send<ProjectUnits>(`/projects/${id}/units/${unitId}`, "DELETE");
/** Needs the action set_access_and_price. unitId null: the price of all units. price null: no price. */
export const setUnitPrice = (id: string, unitId: string | null, price: number | null, currency: string) =>
  send<ProjectUnits>(`/projects/${id}/prices`, "PUT", { unitId, price, currency });

/** The furniture, finishes and colours that the business saved for a plan (F7). T: the design part of HomeState. */
export type PlanDesign<T> = { design: T | null; updatedAt: string | null };
export const getPlanDesign = <T>(planId: string) => send<PlanDesign<T>>(`/plans/${planId}/design`);
export const savePlanDesign = <T>(planId: string, design: T) =>
  send<PlanDesign<T>>(`/plans/${planId}/design`, "PUT", design);

export const getProjectPeople = (id: string) => send<ProjectPeople>(`/projects/${id}/people`);
export const chooseExecutives = (id: string, user_ids: string[]) =>
  send<ProjectPeople>(`/projects/${id}/executives`, "PUT", { user_ids });
export const chooseAgents = (id: string, user_ids: string[]) =>
  send<ProjectPeople>(`/projects/${id}/agents`, "PUT", { user_ids });
export const setAccess = (id: string, access: LinkAccess, emails: string[]) =>
  send<ProjectPeople>(`/projects/${id}/access`, "PUT", { access, emails });
export const createShareLink = (id: string) =>
  send<{ key: string; referral_code: string | null; organization_code: string | null; has_home: boolean }>(
    `/projects/${id}/share-links`,
    "POST",
  );
export const getMembers = (organizationId: string) =>
  send<TeamMember[]>(`/organizations/${organizationId}/members`);
export const getMemberPage = (organizationId: string, query: PageQuery) =>
  getPage<TeamMember>(`/organizations/${organizationId}/members`, query);
export const getOrganization = (organizationId: string) =>
  send<Business>(`/organizations/${organizationId}`);
export const changeRole = (organizationId: string, userId: string, role: Role) =>
  send<void>(`/organizations/${organizationId}/members/${userId}`, "PATCH", { role });
export const removeMember = (organizationId: string, userId: string) =>
  send<void>(`/organizations/${organizationId}/members/${userId}`, "DELETE");
/** For everybody but the owner. The account stays, and its own plan and credits count again. */
export const leaveBusiness = (organizationId: string) =>
  send<void>(`/organizations/${organizationId}/leave`, "POST");
export const getBusinessStaff = (id: string) => send<BusinessStaff>(`/admin/businesses/${id}`);
export const openShared = (key: string) => send<SharedHome>(`/shared/${encodeURIComponent(key)}`);
/** The units of this project, and of the other open projects that the sender of the link has. */
export const getUnitsOfLink = (key: string) => send<BuilderToCompare>(`/shared/${encodeURIComponent(key)}/units`);
export const getPlanOfLink = (key: string, planId: string) =>
  send<SharedPlan>(`/shared/${encodeURIComponent(key)}/plans/${planId}`);
/** The account keeps the link, so "Compare" shows its units on each device. */
export const keepLink = (key: string) => send<void>(`/my-links/${encodeURIComponent(key)}`, "PUT");
/** One group for each builder, the last opened link first. */
export const getMyUnits = () => send<BuilderToCompare[]>("/my-links/units");
/**
 * For the preview of a link in a chat app. The web server asks, with no account, so it gets nothing of a
 * project that is private or only for some people. Null: no preview.
 */
export async function openSharedForPreview(key: string): Promise<SharedHome | null> {
  // The server cannot call "/api" on itself. It calls the API directly, as the proxy in next.config.ts does.
  const base = BASE_URL.startsWith("/") ? (process.env.API_PROXY_TARGET ?? "http://localhost:8000") : BASE_URL;
  try {
    const answer = await fetch(`${base}/shared/${encodeURIComponent(key)}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    return answer.ok ? ((await answer.json()) as SharedHome) : null;
  } catch {
    return null;
  }
}
/** The own copy (F7) that the account keeps, so a person finds it on each device. */
export const getMyCopy = (homeId: string) => send<{ saved: OwnCopy | null }>(`/my-copies/${homeId}`);
export const keepMyCopy = (homeId: string, { id, editKey }: OwnCopy) =>
  send<void>(`/my-copies/${homeId}`, "PUT", { id, editKey });

// The privacy policy (F23)

export type PolicyText = { title: string; text: string; sentence: string };
/** A published version. Nobody can change it. */
export type Policy = PolicyText & { number: string; what_changed: string; published_at: string };
export type PolicyAnswers = { account: number; visits_yes: number; visits_no: number; contact: number };
export type PolicyVersion = Policy & { answers: PolicyAnswers };
export type AdminPolicy = {
  draft: (PolicyText & { saved_at: string }) | null;
  /** The number of the next version, after a small or an important change. */
  next: { small: string; important: string };
  /** The newest is first, and it is online. */
  versions: PolicyVersion[];
};

export const getPolicy = () => get<Policy>("/policy");
/** The answer of a visitor to the count of visits. Only a "yes" brings the visitor ID. */
export const saveVisitsAnswer = (answer: boolean, version: string, visitorId: string | null) =>
  send<void>("/policy/visits", "POST", { answer, version, visitor_id: visitorId });
export const getAdminPolicy = () => send<AdminPolicy>("/admin/policy");
export const savePolicyDraft = ({ title, text, sentence }: PolicyText) =>
  send<PolicyText & { saved_at: string }>("/admin/policy/draft", "PUT", { title, text, sentence });
export const publishPolicy = (important: boolean, what_changed: string) =>
  send<Policy>("/admin/policy/publish", "POST", { important, what_changed });
