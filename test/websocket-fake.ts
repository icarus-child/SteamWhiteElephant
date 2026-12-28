/**
 * A minimal stand-in for the browser `WebSocket` global.
 *
 * `useWebSocket` calls `new WebSocket(url)` inside an effect, and
 * `useGameState` registers `message` / `error` / `close` listeners on the
 * result. Tests need a socket they can construct, inspect, and drive by hand
 * without a real network.
 */

export type FakeSocketEvent = {
  data?: unknown;
  wasClean?: boolean;
};

type Listener = (event: unknown) => void;

export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  /** Mirrors the real instance property so `socket.OPEN` works. */
  readonly OPEN = FakeWebSocket.OPEN;

  readyState: number = FakeWebSocket.CONNECTING;

  readonly url: string;
  /** Every payload passed to `send`, raw (strings are not parsed). */
  readonly sent: string[] = [];
  /** `addEventListener(..., options)` registrations, in order. */
  readonly addEventListenerCalls: Array<{
    type: string;
    options: unknown;
  }> = [];

  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(url: string) {
    this.url = url;
    // The real socket opens asynchronously; tests flip readyState themselves
    // via `open()` so ordering stays deterministic.
    this.readyState = FakeWebSocket.CONNECTING;
  }

  addEventListener(type: string, listener: Listener, options?: unknown): void {
    this.addEventListenerCalls.push({ type, options });
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.emit("close", { wasClean: true });
  }

  /** Sets readyState to OPEN so the hook's send guards pass. */
  open(): void {
    this.readyState = FakeWebSocket.OPEN;
  }

  /** Fires a `message` event the way the server would. */
  emitMessage(data: unknown): void {
    this.emit("message", { data });
  }

  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

/** Installs `FakeWebSocket` as the global and returns the constructor spy. */
export function installFakeWebSocket(): {
  instances: FakeWebSocket[];
  last: () => FakeWebSocket;
  urls: () => string[];
} {
  const instances: FakeWebSocket[] = [];

  class TrackedFakeWebSocket extends FakeWebSocket {
    constructor(url: string) {
      super(url);
      instances.push(this);
    }
  }

  globalThis.WebSocket =
    TrackedFakeWebSocket as unknown as typeof WebSocket;

  return {
    instances,
    last: () => {
      if (instances.length === 0) {
        throw new Error("expected a WebSocket to have been constructed");
      }
      return instances.at(-1)!;
    },
    urls: () => instances.map((socket) => socket.url),
  };
}

export function resetWebSocket(): void {
  delete (globalThis as { WebSocket?: unknown }).WebSocket;
}