"use client";

import { MutableRefObject, useEffect, useRef, useState } from "react";

export function useWebSocket(url: () => string): MutableRefObject<WebSocket | null> {
  const ref = useRef<WebSocket | null>(null);
  const target = useRef(url);
  const [, update] = useState(0);

  useEffect(() => {
    if (ref.current) return;
    const socket = new WebSocket(target.current());
    Reflect.set(ref, "current", socket);
    update((p) => p + 1);

    return () => {
      socket.close();
      ref.current = null;
    };
  }, []);

  return ref;
}
