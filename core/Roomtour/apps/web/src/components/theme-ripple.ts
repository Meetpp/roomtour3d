/**
 * Changes the theme with a ripple. The browser takes a picture of the old
 * theme, and the new one is revealed over it in a circle that grows from the
 * control (the animation is in globals.css).
 */
let running = false;

export async function rippleTheme(
  origin: HTMLElement,
  next: "light" | "dark",
  apply: () => void
) {
  if (running) return;
  // Less motion asked for, or an older browser: change at once.
  if (
    !document.startViewTransition ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    apply();
    return;
  }
  running = true;

  const root = document.documentElement;
  const box = origin.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  // Reaches the corner that is farthest from the control.
  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );
  root.style.setProperty("--ripple-x", `${x}px`);
  root.style.setProperty("--ripple-y", `${y}px`);
  root.style.setProperty("--ripple-radius", `${radius}px`);
  root.dataset.themeRipple = "";

  try {
    await document.startViewTransition(() => {
      // next-themes sets the class later, in an effect. The new picture needs
      // it now.
      root.classList.remove("light", "dark");
      root.classList.add(next);
      root.style.colorScheme = next;
      apply();
    }).finished;
  } finally {
    delete root.dataset.themeRipple;
    running = false;
  }
}
