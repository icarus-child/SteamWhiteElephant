import { useCallback, useRef, useEffect } from "react";

const DB_NAME = "swe-app-drawing";
const STORE_NAME = "drawings";
const DB_VERSION = 1;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function put(key: string, value: unknown): Promise<void> {
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

function get(key: string): Promise<unknown | null> {
  return openDB().then(
    (db) =>
      new Promise<unknown | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const request = tx.objectStore(STORE_NAME).get(key);
        request.onsuccess = () => {
          db.close();
          resolve(request.result ?? null);
        };
        request.onerror = () => {
          db.close();
          reject(request.error);
        };
      }),
  );
}

function remove(key: string): Promise<void> {
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

/**
 * Hook to auto-save drawing paths (vector data) to IndexedDB so they survive
 * page reloads. Paths are small JSON compared to a full 1024x1024 PNG blob,
 * so this is very storage-efficient.
 */
export function useDrawingPersistence(storageKey: string) {
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Debounced save of paths data.
   */
  const savePaths = useCallback(
    (paths: unknown) => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        put(storageKey, paths).catch(console.error);
      }, 300);
    },
    [storageKey],
  );

  /**
   * Load previously saved paths, if any.
   */
  const loadPaths = useCallback((): Promise<unknown[] | null> => {
    return get(storageKey).then((result) => result as unknown[] | null);
  }, [storageKey]);

  /**
   * Clear the saved drawing from IndexedDB.
   */
  const clearPaths = useCallback((): Promise<void> => {
    return remove(storageKey);
  }, [storageKey]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, []);

  return { savePaths, loadPaths, clearPaths };
}