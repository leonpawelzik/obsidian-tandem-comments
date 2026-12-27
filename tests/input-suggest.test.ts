import { describe, expect, it, vi } from "vitest";
import { InputSuggest, placeList } from "../src/input-suggest";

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

  it("stays visible even when the keyboard completely covers the input", () => {
    expect(placeList({ top: 650, bottom: 700 }, 240, view)).toEqual({ top: 338, maxHeight: null });
    expect(placeList({ top: 650, bottom: 700 }, 600, view)).toEqual({ top: 60, maxHeight: 518 });
  });
});

it("keeps the index while typing and drops it on Escape", () => {
  const reset = vi.fn();
  const list = new InputSuggest([{ suggest: () => [{ title: "Note", apply: vi.fn() }], reset }]);
  const input = new EventTarget();
  Object.assign(list, { render: () => Object.assign(list, { containerEl: { remove: vi.fn() } }) });
  list.attach(input as HTMLTextAreaElement, "Note.md");
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new Event("input"));
  expect(reset).not.toHaveBeenCalled();
  expect(list.handleKey({ target: input, key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as KeyboardEvent)).toBe(true);
  expect(reset).toHaveBeenCalledOnce();
});
