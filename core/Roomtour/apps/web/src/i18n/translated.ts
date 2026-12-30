import { spoken, type Language } from "./language.ts";

type Part = Record<string, unknown>;

const step = (part: unknown, key: string) => (part && typeof part === "object" ? (part as Part)[key] : undefined);

/**
 * The English texts, but each text comes in the language of the screen at the moment that
 * somebody reads it. So a screen can keep `const t = en.shared`, and needs no change.
 * A text that a language does not have, or that is of a different kind, comes in English.
 */
export function translated<T extends object>(
  english: T,
  others: Partial<Record<Language, object>>,
  /** For a value that goes into a sentence, such as a date that a screen wrote in English. */
  value: (text: string) => string = (text) => text
): T {
  const parts = new Map<object, object>();
  type Sentence = (...values: unknown[]) => unknown;
  const withValues = (sentence: Sentence): Sentence => (...values) =>
    sentence(...values.map((one) => (typeof one === "string" ? value(one) : one)));

  function wrap<P extends object>(part: P, path: string[]): P {
    const known = parts.get(part);
    if (known) return known as P;
    const proxy = new Proxy(part, {
      get(target, key, receiver) {
        const own = Reflect.get(target, key, receiver);
        if (typeof key === "symbol" || !Object.hasOwn(target, key)) return own;
        if (own && typeof own === "object") return wrap(own, [...path, key]);
        if (typeof own !== "string" && typeof own !== "function") return own;
        const other = [...path, key].reduce<unknown>(step, others[spoken()]);
        if (typeof other !== typeof own) return own;
        return typeof other === "function" ? withValues(other as Sentence) : other;
      },
    });
    parts.set(part, proxy);
    return proxy;
  }

  return wrap(english, []);
}
