// What the page "We will be back soon" does: it looks every 20 seconds if Room Tour 3D is back,
// and then opens the page that the visitor wanted.
import { start } from "./scene";
import { texts } from "./texts";

/** This text is in our own page only, so we know when the real app answers again. */
const MARK = "twinnest-maintenance";
const EVERY = 20;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $("status");
const retry = $<HTMLButtonElement>("retry");
const lights = $<HTMLButtonElement>("lights");

let left = EVERY;
let checking = false;
/** Only a check that the person asked for is read aloud. The countdown is not. */
const say = (text: string, aloud = false) => {
  status.textContent = text;
  if (aloud) $("said").textContent = text;
};

async function check(asked: boolean) {
  if (checking) return;
  checking = true;
  retry.setAttribute("aria-disabled", "true");
  say(texts.checking, asked);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 10_000);
  let back = false;
  try {
    const answer = await fetch(location.href, { cache: "no-store", signal: stop.signal });
    back = answer.ok && !(await answer.text()).includes(MARK);
  } catch {
    // No network, or no answer in 10 seconds: look again later.
  }
  clearTimeout(timer);
  if (back) {
    say(texts.back, true);
    location.reload();
    return;
  }
  if (asked) {
    say(navigator.onLine ? texts.notYet : texts.offline, true);
    await new Promise((done) => setTimeout(done, 2500));
  }
  left = EVERY;
  checking = false;
  retry.removeAttribute("aria-disabled");
}

function tick() {
  if (checking) return;
  if (left <= 0) return void check(false);
  say(texts.next(left));
  left -= 1;
}
tick();
setInterval(tick, 1000);
retry.addEventListener("click", () => check(true));
// A person who comes back to this tab does not wait for the countdown.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void check(false);
});

try {
  let on = true;
  const toggle = () => {
    on = !on;
    house.setLights(on);
    lights.textContent = on ? texts.lightsOff : texts.lightsOn;
  };
  const house = start($<HTMLCanvasElement>("house"), () => document.documentElement.classList.add("has-3d"), toggle);
  lights.addEventListener("click", toggle);
} catch {
  // No WebGL: the page keeps the drawing of the plan.
}
