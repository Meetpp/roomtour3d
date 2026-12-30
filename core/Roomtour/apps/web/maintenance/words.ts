// Runs before the large 3D script, so nobody sees the English words first.
import { texts } from "./texts";

const write = (selector: string, text: string) => {
  document.querySelector(selector)!.textContent = text;
};
document.title = `${texts.title} - Room Tour 3D`;
write("h1", texts.title);
write("#text", texts.text);
write("#retry", texts.retry);
write("#lights", texts.lightsOff);
write("#status", texts.next(20));
document.documentElement.style.visibility = ""; // The start script hides a page that is not in English.
