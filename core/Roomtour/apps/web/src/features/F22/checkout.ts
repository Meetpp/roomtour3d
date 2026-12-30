import type { Me, PaymentOrder, PaymentResult } from "@/api";
import { CHECKOUT_LOGO } from "./checkout-logo";
import { measureShrink, openFitted } from "./checkout-window";

/** The payment window of Razorpay. The card data goes only to Razorpay, never through Room Tour 3D. */
const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

type Answer = { razorpay_payment_id: string; razorpay_signature: string };
type Failure = { error?: { description?: string } };
type RazorpayWindow = {
  open: () => void;
  on: (event: "payment.failed" | "fault.close", run: (failure: Failure) => void) => void;
};
type RazorpayClass = new (options: Record<string, unknown>) => RazorpayWindow;

const razorpay = () => (window as { Razorpay?: RazorpayClass }).Razorpay;

let loading: Promise<void> | null = null;

/** Loads one time, and only when a person wants to pay. A failed load can be tried again. */
function loadScript(): Promise<void> {
  if (razorpay()) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      loading = null;
      reject(new Error("The Razorpay script did not load"));
    };
    document.head.append(script);
  });
  return loading;
}

/** `reason` is the last problem that Razorpay reported before the person closed the window. */
export type Outcome = { result: PaymentResult } | { result: null; reason: string | null };

/** `payer` is the person who pays. The order can hold their email and phone, for example of the buyer of a booking. */
export async function openCheckout(order: PaymentOrder, payer: Pick<Me, "name" | "email">): Promise<Outcome> {
  const [shrink] = await Promise.all([measureShrink(), loadScript()]);
  const Razorpay = razorpay();
  if (!Razorpay) throw new Error("The Razorpay script did not start");

  let stopFitting = () => {};
  return new Promise<Outcome>((resolve) => {
    let reason: string | null = null;
    const checkout = new Razorpay({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount,
      currency: order.currency,
      name: "Room Tour 3D",
      description: order.name,
      image: CHECKOUT_LOGO,
      theme: { color: getComputedStyle(document.documentElement).getPropertyValue("--brand-olive").trim() },
      prefill: {
        name: payer.name,
        email: order.email ?? payer.email,
        // Without it, Razorpay can fill in the last number of this device.
        ...(order.phone && { contact: order.phone }),
      },
      handler: (answer: Answer) =>
        resolve({
          result: {
            order_id: order.order_id,
            payment_id: answer.razorpay_payment_id,
            signature: answer.razorpay_signature,
          },
        }),
      modal: { ondismiss: () => resolve({ result: null, reason }) },
    });
    // The window stays open after a failure, so the person can try another card.
    checkout.on("payment.failed", (failure) => {
      reason = failure.error?.description ?? null;
    });
    // After an error of its own, Razorpay closes the window and does not call ondismiss.
    checkout.on("fault.close", () => resolve({ result: null, reason }));
    stopFitting = openFitted(() => checkout.open(), shrink);
  }).finally(() => stopFitting());
}
