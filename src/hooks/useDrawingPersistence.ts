import { useCallback, useRef, useEffect } from "react";
import { put, get, remove } from "@/lib/idb";

const DB_NAME = "swe-app-drawing";
const STORE_NAME = "drawings";

/**
 * Hook to auto-save drawing paths (vector data) to IndexedDB so they survive
 * page reloads. Paths are small JSON compared to a full 1024x1024 PNG blob,
 * so this is very storage-efficient.
 */
export function useDrawingPersistence(storageKey: string) {
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const savePaths = useCallback(
    (paths: unknown) => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        put(DB_NAME, STORE_NAME, storageKey, paths).catch(console.error);
      }, 300);
    },
    [storageKey],
  );

  const loadPaths = useCallback((): Promise<unknown[] | null> => {
    return get(DB_NAME, STORE_NAME, storageKey).then(
      (result) => result as unknown[] | null,
    );
  }, [storageKey]);

  const clearPaths = useCallback((): Promise<void> => {
    return remove(DB_NAME, STORE_NAME, storageKey);
  }, [storageKey]);

  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, []);

  return { savePaths, loadPaths, clearPaths };
}
