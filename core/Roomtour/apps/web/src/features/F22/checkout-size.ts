/** Where the Razorpay popup stands on the screen, in CSS pixels, and how much it is made smaller. */
export type PopupBox = { left: number; top: number; width: number; height: number; scale: number; card: boolean };

/** From this width, Razorpay draws the view of a computer: the price on the left, the form on the right. */
const COMPUTER_VIEW = 1000;
/** With this height, the phone view of Razorpay shows every field above its button. */
const PHONE_VIEW = 700;
/** Below this, the text of the phone view is too small. The form scrolls instead. */
const SMALLEST = 0.85;

/**
 * `height` is the free height now. `fullHeight` is the height without a keyboard, so the text
 * does not change its size while a person types.
 */
export function popupBox(width: number, height: number, fullHeight = height): PopupBox {
  // A tablet, a laptop, or a phone on its side: the view of a computer, made smaller to fit.
  if (width >= 640 || width > fullHeight) {
    const edge = 8;
    const room = width - 2 * edge;
    return {
      left: edge,
      top: edge,
      width: room,
      height: height - 2 * edge,
      scale: Math.min(1, room / COMPUTER_VIEW),
      card: false,
    };
  }
  // A phone: one card over our page.
  const edge = 12;
  const tall = (screen: number) => Math.min(screen - 2 * edge, 760);
  const box = { width: Math.min(width - 2 * edge, 450), height: tall(height) };
  return {
    left: (width - box.width) / 2,
    top: (height - box.height) / 2,
    ...box,
    scale: Math.min(1, Math.max(SMALLEST, tall(fullHeight) / PHONE_VIEW)),
    card: true,
  };
}
