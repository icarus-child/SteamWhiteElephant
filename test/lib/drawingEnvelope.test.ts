import { describe, expect, it } from "vitest";
import {
  buildDrawingEnvelope,
  DRAWING_MAGIC,
  isDrawingEnvelope,
  parseDrawingEnvelope,
  WRAPS,
  type DrawingEnvelope,
} from "@/lib/drawingEnvelope";
import type { CanvasPath } from "react-sketch-canvas";

function makePath(overrides: Partial<CanvasPath> = {}): CanvasPath {
  return {
    paths: [
      { x: 10, y: 20 },
      { x: 30, y: 40 },
    ],
    strokeWidth: 8,
    strokeColor: "#6699ff",
    drawMode: "pen",
    ...overrides,
  } as CanvasPath;
}

function validEnvelope(overrides: Partial<DrawingEnvelope> = {}) {
  return {
    ...buildDrawingEnvelope(0, "Test Gift", [makePath()]),
    ...overrides,
  };
}

describe("buildDrawingEnvelope", () => {
  it("produces an envelope that passes validation", () => {
    expect(isDrawingEnvelope(validEnvelope())).toBe(true);
  });

  it("embeds the magic string, wrap, gift name, and paths", () => {
    const paths = [makePath()];
    const env = buildDrawingEnvelope(2, "My Gift", paths);
    expect(env).toEqual({
      magic: DRAWING_MAGIC,
      wrap: 2,
      giftName: "My Gift",
      paths,
    });
  });
});

describe("isDrawingEnvelope", () => {
  it("accepts a valid envelope", () => {
    expect(isDrawingEnvelope(validEnvelope())).toBe(true);
  });

  it("accepts an envelope with an empty paths array", () => {
    expect(isDrawingEnvelope(validEnvelope({ paths: [] }))).toBe(true);
  });

  it("rejects non-object input", () => {
    for (const value of [null, undefined, 42, "string", [], true]) {
      expect(isDrawingEnvelope(value)).toBe(false);
    }
  });

  it("rejects a wrong magic string", () => {
    expect(isDrawingEnvelope(validEnvelope({ magic: "not-the-magic" }))).toBe(
      false,
    );
  });

  it("rejects a missing magic string", () => {
    const env = validEnvelope() as Record<string, unknown>;
    delete env.magic;
    expect(isDrawingEnvelope(env)).toBe(false);
  });

  it("rejects out-of-range wrap values", () => {
    expect(isDrawingEnvelope(validEnvelope({ wrap: -1 }))).toBe(false);
    expect(isDrawingEnvelope(validEnvelope({ wrap: WRAPS.length }))).toBe(
      false,
    );
    expect(isDrawingEnvelope(validEnvelope({ wrap: 999 }))).toBe(false);
  });

  it("rejects non-integer or non-number wrap values", () => {
    expect(isDrawingEnvelope(validEnvelope({ wrap: 1.5 }))).toBe(false);
    expect(isDrawingEnvelope(validEnvelope({ wrap: NaN }))).toBe(false);
    expect(isDrawingEnvelope(validEnvelope({ wrap: "0" as any }))).toBe(false);
  });

  it("rejects invalid gift names", () => {
    expect(isDrawingEnvelope(validEnvelope({ giftName: 42 as any }))).toBe(
      false,
    );
    expect(isDrawingEnvelope(validEnvelope({ giftName: "x".repeat(101) }))).toBe(
      false,
    );
  });

  it("accepts a gift name of exactly 100 characters", () => {
    expect(isDrawingEnvelope(validEnvelope({ giftName: "x".repeat(100) }))).toBe(
      true,
    );
  });

  it("rejects a missing paths array", () => {
    expect(isDrawingEnvelope(validEnvelope({ paths: undefined as any }))).toBe(
      false,
    );
  });

  it("rejects malformed paths entries", () => {
    expect(isDrawingEnvelope(validEnvelope({ paths: [null] as any }))).toBe(
      false,
    );
    expect(isDrawingEnvelope(validEnvelope({ paths: [42] as any }))).toBe(false);
    expect(
      isDrawingEnvelope(validEnvelope({ paths: [{ strokeColor: "#000" }] as any })),
    ).toBe(false);
    expect(
      isDrawingEnvelope(
        validEnvelope({ paths: [{ paths: [] } as any] }),
      ),
    ).toBe(false);
  });
});

describe("parseDrawingEnvelope", () => {
  it("round-trips through JSON and validates again", () => {
    const env = validEnvelope({ wrap: 3, giftName: "Round Trip" });
    const text = JSON.stringify(env);
    expect(parseDrawingEnvelope(text)).toEqual(env);
  });

  it("returns null for invalid JSON", () => {
    expect(parseDrawingEnvelope("{not json")).toBeNull();
  });

  it("returns null for valid JSON that is not a drawing envelope", () => {
    expect(parseDrawingEnvelope('{"hello":"world"}')).toBeNull();
    expect(parseDrawingEnvelope("null")).toBeNull();
    expect(parseDrawingEnvelope("[]")).toBeNull();
  });
});