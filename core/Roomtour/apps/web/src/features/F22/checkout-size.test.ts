import assert from "node:assert/strict";
import { test } from "node:test";
import { popupBox } from "./checkout-size.ts";

test("F22: the payment popup is inside every screen", () => {
  for (const [width, height] of [[320, 568], [360, 740], [375, 667], [390, 844], [667, 375], [768, 1024], [1280, 720]]) {
    const box = popupBox(width, height);
    assert.ok(box.left > 0 && box.top > 0, `${width}x${height}`);
    assert.ok(box.left + box.width < width && box.top + box.height < height, `${width}x${height}`);
  }
});

test("F22: a phone gets one card, and a wide screen gets the view of a computer", () => {
  assert.equal(popupBox(375, 667).card, true);
  for (const [width, height] of [[667, 375], [768, 1024], [1280, 720]]) {
    const box = popupBox(width, height);
    assert.equal(box.card, false);
    assert.ok(box.width / box.scale >= 1000 - 0.001);
  }
});

test("F22: the text never gets too small on a phone, and a keyboard does not change its size", () => {
  assert.equal(popupBox(320, 480).scale, 0.85);
  assert.equal(popupBox(390, 844).scale, 1);
  assert.equal(popupBox(375, 330, 667).scale, popupBox(375, 667).scale);
});
