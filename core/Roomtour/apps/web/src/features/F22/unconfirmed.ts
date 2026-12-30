import type { BillingItem, PaymentResult } from "@/api";

/** Razorpay took this payment, and our server did not confirm it yet. */
export type Unconfirmed = { result: PaymentResult; item: Pick<BillingItem, "kind" | "name"> };

/** If we cannot confirm a payment for a day, the person can pay again. */
const DAY_MS = 86_400_000;

/** By person: in the same browser, another account cannot confirm it. */
const key = (userId: string) => `twinnest.unconfirmed-payment.${userId}`;

/** A closed tab must not lose the payment, because then the person could pay a second time. */
export function keepUnconfirmed(userId: string, payment: Unconfirmed): void {
  try {
    localStorage.setItem(key(userId), JSON.stringify({ ...payment, at: Date.now() }));
  } catch {
    // The browser blocks storage. The page still confirms the payment while it is open.
  }
}

export function readUnconfirmed(userId: string): Unconfirmed | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key(userId)) ?? "null");
    return saved && Date.now() - saved.at < DAY_MS ? saved : null;
  } catch {
    return null;
  }
}

export function watchUnconfirmed(userId: string, onPayment: (payment: Unconfirmed) => void) {
  function check(event?: StorageEvent) {
    if (event && event.key !== key(userId)) return;
    const payment = readUnconfirmed(userId);
    if (payment) onPayment(payment);
  }
  window.addEventListener("storage", check);
  check(); // Also catch payments made while Next.js kept this page hidden.
  return () => window.removeEventListener("storage", check);
}

export function forgetUnconfirmed(userId: string, orderId: string): void {
  // A late response in one tab must not clear a newer payment in another.
  if (readUnconfirmed(userId)?.result.order_id !== orderId) return;
  try {
    localStorage.removeItem(key(userId));
  } catch {
    // Nothing was saved.
  }
}
