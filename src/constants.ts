export const dburl = process.env.BACKEND_URL ?? "http://localhost:3333/";
export const wsscheme =
  typeof window !== "undefined" && window.location.protocol === "https:"
    ? "wss"
    : "ws";
export const maxSteals: number = 4;
