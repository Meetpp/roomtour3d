import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { forgetUnconfirmed, keepUnconfirmed, readUnconfirmed } from "./unconfirmed.ts";

const payment = {
  result: { order_id: "order_1", payment_id: "pay_1", signature: "0" },
  item: { kind: "plan", name: "Individual" },
} as const;

function storage(change: Partial<Storage> = {}) {
  const values = new Map<string, string>();
  const fake = {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => void values.set(name, value),
    removeItem: (name: string) => void values.delete(name),
    ...change,
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
}

afterEach(() => Reflect.deleteProperty(globalThis, "localStorage"));

test("F22: a reload keeps a payment that is not confirmed, only for the person who paid", () => {
  storage();
  assert.equal(readUnconfirmed("asha"), null);
  keepUnconfirmed("asha", payment);
  assert.deepEqual(readUnconfirmed("asha")?.result, payment.result);
  assert.equal(readUnconfirmed("ravi"), null);
  forgetUnconfirmed("ravi", payment.result.order_id);
  assert.deepEqual(readUnconfirmed("asha")?.result, payment.result);
  forgetUnconfirmed("asha", payment.result.order_id);
  assert.equal(readUnconfirmed("asha"), null);
});

test("F22: a browser that blocks storage can still pay", () => {
  const blocked = () => {
    throw new Error("blocked");
  };
  storage({ getItem: blocked, setItem: blocked, removeItem: blocked });
  keepUnconfirmed("asha", payment);
  assert.equal(readUnconfirmed("asha"), null);
  forgetUnconfirmed("asha", payment.result.order_id);
});

test("F22: after a day without an answer, the person can pay again", (context) => {
  storage();
  keepUnconfirmed("asha", payment);
  context.mock.timers.enable({ apis: ["Date"], now: Date.now() + 86_400_001 });
  assert.equal(readUnconfirmed("asha"), null);
});

test("F22: a late confirmation in another tab cannot clear a newer payment", () => {
  storage();
  keepUnconfirmed("asha", payment);
  forgetUnconfirmed("asha", "order_old");
  assert.deepEqual(readUnconfirmed("asha")?.result, payment.result);
});
