import { popupBox } from "./checkout-size";

const PROBE = `<body style="margin:0"><script>
const tell = () => {
  const { width } = document.documentElement.getBoundingClientRect();
  if (width) parent.postMessage(width, "*");
};
addEventListener("resize", tell); requestAnimationFrame(tell);
</script>`;

/**
 * The phone mode of Chrome draws a page from another site too small: 2 or 3 times, when the
 * phone has a sharper screen than the computer. The Razorpay form is such a page. This measures it
 * with a small, empty page of our own. On a real phone or laptop the answer is 1.
 */
export function measureShrink(): Promise<number> {
  return new Promise((resolve) => {
    const width = 300;
    const probe = document.createElement("iframe");
    probe.setAttribute("sandbox", "allow-scripts"); // Without our origin, Chrome treats it like another site.
    probe.setAttribute("aria-hidden", "true");
    probe.tabIndex = -1;
    probe.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:20px;border:0;opacity:0;pointer-events:none`;
    probe.srcdoc = PROBE;
    const end = (shrink: number) => {
      clearTimeout(timer);
      removeEventListener("message", hear);
      probe.remove();
      // A small difference is only rounding.
      resolve(Math.abs(shrink - 1) < 0.05 ? 1 : shrink);
    };
    const hear = (event: MessageEvent) => {
      if (event.source === probe.contentWindow && typeof event.data === "number") end(width / event.data);
    };
    const timer = setTimeout(() => end(1), 3000);
    addEventListener("message", hear);
    document.body.append(probe);
  });
}

/** Opens the Razorpay popup and fits it to the screen, also when the screen turns. Returns the function that stops it. */
export function openFitted(open: () => void, shrink: number): () => void {
  const metas = [...document.querySelectorAll<HTMLMetaElement>("meta[name=viewport]")];
  const before = metas.map((meta) => meta.content);
  open();

  const container = document.querySelector<HTMLElement>(".razorpay-container");
  const frame = container?.querySelector<HTMLElement>(".razorpay-checkout-frame");
  const view = window.visualViewport;
  if (!container || !frame || !view) return () => {};

  // Our page is dark and the Razorpay window is light. Without this, the browser paints
  // everything around the window white.
  container.style.setProperty("color-scheme", "light");

  // Razorpay sets its own sizes, some of them with "important".
  const set = (element: HTMLElement, styles: Record<string, string>) =>
    Object.entries(styles).forEach(([name, value]) => element.style.setProperty(name, value, "important"));
  const px = (value: number) => `${value}px`;
  const repair = shrink > 1;
  const scrolled = window.scrollY;
  // In the phone mode of Chrome, a form that is cut or moved from the corner does not get the taps.
  // So there the form fills the screen, and this line around it makes the look of a card.
  const edge = document.createElement("div");
  edge.setAttribute("aria-hidden", "true");
  edge.style.cssText =
    "position:absolute;inset:8px;z-index:3;pointer-events:none;border-radius:var(--radius-2xl);box-shadow:0 0 0 24px var(--background)";
  if (repair) container.append(edge);

  function fit() {
    if (!container || !frame || !view) return;
    const screen = repair
      ? { width: view.width * view.scale, height: view.height * view.scale }
      : { width: container.clientWidth, height: container.clientHeight };
    if (!screen.width || !screen.height) return;
    if (repair) {
      // Chrome draws only the part of the form that fits in the page. A larger page, seen
      // at its normal size, gives it the space for all of the form.
      const wide = Math.ceil(screen.width * shrink);
      const content = `width=${wide}, initial-scale=1, minimum-scale=${1 / shrink}, maximum-scale=1`;
      metas.forEach((meta) => {
        if (meta.content !== content) meta.content = content;
      });
      set(container, {
        width: px(screen.width),
        height: px(screen.height),
        // A swipe at the end of the form must not move the larger page behind it.
        overflow: "hidden",
        "overscroll-behavior": "none",
        // Our own page behind the form also gets the larger size, and it would be cut at the side.
        background: "var(--background)",
      });
    }
    const box = popupBox(screen.width, screen.height, repair ? screen.height : window.innerHeight);
    edge.hidden = !box.card;
    if (repair) Object.assign(box, { left: 0, top: 0, ...screen });
    const size = { width: box.width / box.scale, height: box.height / box.scale };
    set(frame, {
      position: "absolute",
      left: px(box.left),
      top: px(box.top),
      width: px(size.width * shrink),
      height: px(size.height * shrink),
      "min-height": "0",
      "max-width": "none",
      transform: `scale(${box.scale})`,
      "transform-origin": "0 0",
      "clip-path": box.card && !repair ? `inset(0 round calc(var(--radius-2xl) / ${box.scale}))` : "none",
    });
  }

  // Chrome moves the page to a field that a person types in. The form scrolls itself, so stay in place.
  const stay = () => {
    container.scrollTo(0, 0);
    if (view.offsetLeft || view.offsetTop) container.scrollIntoView({ block: "start", inline: "start" });
  };
  if (repair) {
    container.addEventListener("scroll", stay);
    view.addEventListener("scroll", stay);
  }

  fit();
  const watch = new ResizeObserver(fit);
  watch.observe(container);
  view.addEventListener("resize", fit);
  return () => {
    watch.disconnect();
    view.removeEventListener("resize", fit);
    container.removeEventListener("scroll", stay);
    view.removeEventListener("scroll", stay);
    edge.remove();
    if (!repair) return;
    metas.forEach((meta, index) => (meta.content = before[index]));
    requestAnimationFrame(() => window.scrollTo(0, scrolled));
  };
}
