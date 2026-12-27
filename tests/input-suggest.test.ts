import { describe, expect, it } from "vitest";
import { placeList } from "../src/input-suggest";

describe("placeList", () => {
  const view = { top: 60, bottom: 578 };

  it("puts the list under the input when it fits", () => {
    expect(placeList({ top: 100, bottom: 160 }, 240, view)).toEqual({ top: 160, maxHeight: null });
  });

  it("puts the list above the input when it only fits there", () => {
    expect(placeList({ top: 400, bottom: 460 }, 240, view)).toEqual({ top: 160, maxHeight: null });
  });

  it("shortens the list to the larger side when it fits on neither", () => {
    // Phone with the keyboard open: 181 px below, 274 px above.
    expect(placeList({ top: 334, bottom: 397 }, 300, view)).toEqual({ top: 60, maxHeight: 274 });
    expect(placeList({ top: 200, bottom: 263 }, 400, view)).toEqual({ top: 263, maxHeight: 315 });
  });

  it("never returns a negative height for an input outside the visible area", () => {
    expect(placeList({ top: 20, bottom: 700 }, 240, view)).toEqual({ top: 700, maxHeight: 0 });
  });
});
