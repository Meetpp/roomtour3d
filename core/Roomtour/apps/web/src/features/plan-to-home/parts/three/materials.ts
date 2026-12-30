/**
 * Which material a room is finished in.
 *
 * A bathroom floor is not oak, and a render that gives every room the same
 * surface looks like a diagram rather than a home. The plan does not tell us
 * what a room is, so we read it from the name the person confirmed on the
 * check screen. If we cannot tell, the room gets the neutral floor rather than
 * a guess.
 */

import type { Room } from "../../sample";
import { roomKind } from "../../room-kind";
import type { Tokens } from "./use-tokens";

/** The floor colour for a room, taken from the material tokens. */
export function floorColour(room: Room, tokens: Tokens): string {
  switch (roomKind(room)) {
    case "wet":
      return tokens["--mat-floor-cool"];
    case "sleeping":
      return tokens["--mat-floor-soft"];
    case "living":
      return tokens["--mat-floor-warm"];
    default:
      return tokens["--mat-floor-cool"];
  }
}
