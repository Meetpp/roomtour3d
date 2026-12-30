// The texts of the page "We will be back soon". They are here and not in src/messages, because the
// page has no app behind it. Each text needs all three languages (F16).
import type { Language } from "../src/i18n/language";

const en = {
  title: "We will be back soon",
  text: "Room Tour 3D is being updated. This usually takes a few minutes. Keep this page open, and it brings you back by itself.",
  retry: "Try again",
  lightsOff: "Turn off the lights",
  lightsOn: "Turn on the lights",
  checking: "Checking now",
  back: "Room Tour 3D is back. Opening your page",
  notYet: "Not ready yet. We keep checking for you",
  offline: "You are offline. Check your internet connection",
  next: (seconds: number) => `Next check in ${seconds} second${seconds === 1 ? "" : "s"}`,
};

const es: typeof en = {
  title: "Volvemos enseguida",
  text: "Estamos actualizando Room Tour 3D. Suele tardar unos minutos. Deja esta página abierta y volverás automáticamente.",
  retry: "Intentar de nuevo",
  lightsOff: "Apagar las luces",
  lightsOn: "Encender las luces",
  checking: "Comprobando",
  back: "Room Tour 3D ya está disponible. Abriendo tu página",
  notYet: "Todavía no está listo. Seguimos comprobando",
  offline: "No tienes conexión. Revisa tu conexión a internet",
  next: (seconds) => `Próxima comprobación en ${seconds} segundo${seconds === 1 ? "" : "s"}`,
};

const ar: typeof en = {
  title: "سنعود قريبًا",
  text: "يجري الآن تحديث Room Tour 3D، وعادةً ما يستغرق ذلك بضع دقائق. اترك هذه الصفحة مفتوحة وستعود تلقائيًا.",
  retry: "حاول مرة أخرى",
  lightsOff: "أطفئ الأضواء",
  lightsOn: "أشعل الأضواء",
  checking: "جارٍ التحقق",
  back: "عاد Room Tour 3D. جارٍ فتح صفحتك",
  notYet: "ليس جاهزًا بعد. سنواصل التحقق",
  offline: "أنت غير متصل. تحقق من اتصالك بالإنترنت",
  // Arabic has its own word forms for one, two, 3 to 10, and more.
  next: (seconds) =>
    `التحقق التالي بعد ${seconds === 1 ? "ثانية واحدة" : seconds === 2 ? "ثانيتين" : seconds <= 10 ? `${seconds} ثوانٍ` : `${seconds} ثانية`}`,
};

const all: Record<Language, typeof en> = { en, es, ar };

/** In the language that the start script selected. */
export const texts = all[document.documentElement.lang as Language] ?? en;
