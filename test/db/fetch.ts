/**
 * Shared plumbing for the `src/db/*` suites.
 *
 * Those modules read `dburl` from `@/constants` at module-evaluation time, so
 * `loadFresh` resets the module graph between imports to give each test an
 * isolated view of that constant. The fetch helpers below emit exactly the
 * JSON bodies the Go backend sends (see backend/API.md).
 */
import { vi } from "vitest";

/**
 * Loads a module under test with a fresh module graph, so module-level state
 * (notably `dburl`) does not leak between tests.
 */
export async function loadFresh<T>(load: () => Promise<T>): Promise<T> {
  vi.resetModules();
  return await load();
}

/** The default base URL used when `BACKEND_URL` is unset. */
export const DEFAULT_DBURL = "http://localhost:3333/";

function fetchCalls(): [string, RequestInit][] {
  const calls = (
    global.fetch as unknown as { mock: { calls: [string, RequestInit][] } }
  ).mock.calls;
  if (calls.length === 0) {
    throw new Error("expected fetch to have been called");
  }
  return calls;
}

/** The URL + init of the first fetch made during the test. */
export function firstRequest(): { url: URL; init: RequestInit } {
  const [url, init] = fetchCalls()[0];
  return { url: new URL(url), init };
}

/** The URL + init of the most recent fetch made during the test. */
export function lastRequest(): { url: URL; init: RequestInit } {
  const [url, init] = fetchCalls().at(-1)!;
  return { url: new URL(url), init };
}

export function setFetchImpl(impl: (...args: unknown[]) => unknown) {
  global.fetch = vi.fn(impl) as unknown as typeof fetch;
}

/**
 * Builds a stubbed `fetch` resolving to a JSON body with the given status code.
 * Pass `undefined` as the body to emulate a non-JSON response, which makes
 * `response.json()` reject and exercises the catch branches.
 */
export function jsonFetch(
  body: unknown,
  status = 200,
): (...args: unknown[]) => ReturnType<typeof jsonResponse> {
  return () => jsonResponse(body, status);
}

export function jsonResponse(body: unknown, status = 200): Response {
  if (body === undefined) {
    return new Response("not json", { status });
  }
  return Response.json(body, { status });
}

/** A `fetch` stub that rejects, emulating an unreachable backend. */
export function rejectingFetch(error: unknown) {
  return () => Promise.reject(error);
}