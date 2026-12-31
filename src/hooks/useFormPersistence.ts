import { useCallback, useRef, useEffect } from "react";
import { put, get, remove } from "@/lib/idb";

const DB_NAME = "swe-app-forms";
const STORE_NAME = "form-data";

/**
 * Hook to persist form field values to IndexedDB so they survive page reloads.
 * Uses a separate database from drawing persistence to keep concerns isolated.
 */
export function useFormPersistence(formId: string) {
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveField = useCallback(
    (fieldName: string, value: unknown) => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        put(DB_NAME, STORE_NAME, `${formId}:${fieldName}`, value).catch(
          console.error,
        );
      }, 300);
    },
    [formId],
  );

  const loadField = useCallback(
    (fieldName: string): Promise<unknown> => {
      return get(DB_NAME, STORE_NAME, `${formId}:${fieldName}`);
    },
    [formId],
  );

  const loadAllFields = useCallback(
    (fieldNames: string[]): Promise<Record<string, unknown>> => {
      const loadPromises = fieldNames.map((fieldName) =>
        get(DB_NAME, STORE_NAME, `${formId}:${fieldName}`).then((value) => ({
          [fieldName]: value,
        })),
      );
      return Promise.all(loadPromises).then((results) => {
        const fields: Record<string, unknown> = {};
        results.forEach((result) => {
          Object.assign(fields, result);
        });
        return fields;
      });
    },
    [formId],
  );

  const clearField = useCallback(
    (fieldName: string): Promise<void> => {
      return remove(DB_NAME, STORE_NAME, `${formId}:${fieldName}`);
    },
    [formId],
  );

  const clearAllFields = useCallback(
    (fieldNames: string[]): Promise<void> => {
      const clearPromises = fieldNames.map((fieldName) =>
        remove(DB_NAME, STORE_NAME, `${formId}:${fieldName}`),
      );
      return Promise.all(clearPromises).then(() => undefined);
    },
    [formId],
  );

  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, []);

  return { saveField, loadField, loadAllFields, clearField, clearAllFields };
}