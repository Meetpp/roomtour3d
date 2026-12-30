// All screen text is in en.json, so that a translation needs no change to the code (F16).
// The other languages are in es.json and ar.json. A text that is not there shows in English.
import { spoken, type Language } from "@/i18n/language";
import { screenText } from "@/i18n/screen-text";
import ar from "./ar.json";
import en from "./en.json";
import es from "./es.json";

export type MessageKey = keyof typeof en;

const others: Partial<Record<Language, Partial<Record<MessageKey, string>>>> = { es, ar };

export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  const text = others[spoken()]?.[key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (all, name: string) => screenText(String(values[name] ?? all)));
}
