import type { CanvasPath } from "react-sketch-canvas";

export type WrappingPaper = {
  name: string;
  color: string;
};

export const WRAPS: WrappingPaper[] = [
  { name: "Scuffed", color: "#A4CFC6" },
  { name: "Retro", color: "#795493" },
  { name: "Pixel", color: "#243A5E" },
  { name: "Artdeco", color: "#F5F3EA" },
];

export const DRAWING_MAGIC = "swe-drawing-v1";
export const DRAWING_FILE_EXT = ".swe.txt";
export const MAX_DRAWING_FILE_BYTES = 1024 * 1024; // 1 MiB

export type DrawingEnvelope = {
  magic: string;
  wrap: number;
  giftName: string;
  paths: CanvasPath[];
};

export function buildDrawingEnvelope(
  wrap: number,
  giftName: string,
  paths: CanvasPath[],
): DrawingEnvelope {
  return { magic: DRAWING_MAGIC, wrap, giftName, paths };
}

export function isDrawingEnvelope(value: unknown): value is DrawingEnvelope {
  if (typeof value !== "object" || value === null) return false;
  const env = value as Record<string, unknown>;
  if (env.magic !== DRAWING_MAGIC) return false;
  if (typeof env.wrap !== "number" || !Number.isInteger(env.wrap))
    return false;
  if (env.wrap < 0 || env.wrap >= WRAPS.length) return false;
  if (typeof env.giftName !== "string" || env.giftName.length > 100)
    return false;
  if (!Array.isArray(env.paths)) return false;
  return env.paths.every(
    (p) =>
      typeof p === "object" &&
      p !== null &&
      Array.isArray((p as Record<string, unknown>).paths) &&
      typeof (p as Record<string, unknown>).strokeColor === "string",
  );
}

export function parseDrawingEnvelope(text: string): DrawingEnvelope | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return isDrawingEnvelope(value) ? value : null;
}