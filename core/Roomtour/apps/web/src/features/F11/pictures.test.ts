import assert from "node:assert/strict";
import { test } from "node:test";
import { cutToFit, pictureNames, pictureSize } from "./pictures.ts";

test("two rooms with the same name never get the same file name", () => {
  const names = pictureNames("Mill Court", ["Bedroom", "Bedroom", "Bedroom"]);
  assert.deepEqual(names, [
    "RoomTour3D-Mill-Court-01-Bedroom.jpg",
    "RoomTour3D-Mill-Court-02-Bedroom.jpg",
    "RoomTour3D-Mill-Court-03-Bedroom.jpg",
  ]);
});

test("a file name keeps the letters of each language and drops what a computer refuses", () => {
  assert.deepEqual(pictureNames("../Villa: «Nord» / 2?", ["Küche"]), ["RoomTour3D-Villa-Nord-2-01-Küche.jpg"]);
  assert.deepEqual(pictureNames("घर", ["कमरा"]), ["RoomTour3D-घर-01-कमरा.jpg"]);
  assert.deepEqual(pictureNames("***", ["?"]), ["RoomTour3D-01.jpg"]);
  assert.ok(pictureNames("a".repeat(400), ["b".repeat(400)])[0].length <= 140);
});

test("a picture keeps the shape of the view, with 1600 px on the long side", () => {
  assert.deepEqual(pictureSize(800, 400), { width: 1600, height: 800 });
  assert.deepEqual(pictureSize(375, 750), { width: 800, height: 1600 });
  assert.deepEqual(pictureSize(5000, 3), { width: 1600, height: 1 });
});

test("a long label is cut to the space that it has", () => {
  const measure = (text: string) => [...text].length * 10;
  assert.equal(cutToFit("Mill Court", 100, measure), "Mill Court");
  assert.equal(cutToFit("Mill Court, Bedroom 1", 100, measure), "Mill Cour…");
  assert.equal(cutToFit("Mill Court", 5, measure), "…");
});

test("the referral code at the end of a label always shows in full", () => {
  const measure = (text: string) => [...text].length * 10;
  const end = " · MAY-BNDW";
  assert.equal(cutToFit("Mill Court", 210, measure, end), "Mill Court · MAY-BNDW");
  assert.equal(cutToFit("Mill Court, Bedroom 1", 210, measure, end), "Mill Cour… · MAY-BNDW");
  assert.equal(cutToFit("Mill Court", 20, measure, end), "… · MAY-BNDW");
});
