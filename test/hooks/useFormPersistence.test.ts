/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useFormPersistence } from "@/hooks/useFormPersistence";

// Mock IndexedDB helpers
vi.mock("@/lib/idb", () => ({
  put: vi.fn().mockResolvedValue(undefined),
  get: vi.fn().mockResolvedValue(null),
  remove: vi.fn().mockResolvedValue(undefined),
}));

import { put, get, remove } from "@/lib/idb";

const mockedPut = vi.mocked(put);
const mockedGet = vi.mocked(get);
const mockedRemove = vi.mocked(remove);

describe("useFormPersistence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mockedGet.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("saveField", () => {
    it("debounces save calls", async () => {
      const { result } = renderHook(() => useFormPersistence("test-form"));

      act(() => {
        result.current.saveField("name", "Alice");
      });

      expect(mockedPut).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(mockedPut).toHaveBeenCalledTimes(1);
      expect(mockedPut).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:name",
        "Alice",
      );
    });

    it("only saves the last value when called rapidly", async () => {
      const { result } = renderHook(() => useFormPersistence("test-form"));

      act(() => {
        result.current.saveField("name", "Alice");
        result.current.saveField("name", "Bob");
        result.current.saveField("name", "Charlie");
      });

      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(mockedPut).toHaveBeenCalledTimes(1);
      expect(mockedPut).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:name",
        "Charlie",
      );
    });

    it("saves different fields independently", async () => {
      const { result } = renderHook(() => useFormPersistence("test-form"));

      act(() => {
        result.current.saveField("name", "Alice");
      });

      act(() => {
        vi.advanceTimersByTime(300);
      });

      act(() => {
        result.current.saveField("room", "room-1");
      });

      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(mockedPut).toHaveBeenCalledTimes(2);
      expect(mockedPut).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:name",
        "Alice",
      );
      expect(mockedPut).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:room",
        "room-1",
      );
    });
  });

  describe("loadField", () => {
    it("loads a field value", async () => {
      mockedGet.mockResolvedValue("Alice");

      const { result } = renderHook(() => useFormPersistence("test-form"));

      let value: unknown;
      await act(async () => {
        value = await result.current.loadField("name");
      });

      expect(value).toBe("Alice");
      expect(mockedGet).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:name",
      );
    });

    it("returns null for missing field", async () => {
      mockedGet.mockResolvedValue(null);

      const { result } = renderHook(() => useFormPersistence("test-form"));

      let value: unknown;
      await act(async () => {
        value = await result.current.loadField("missing");
      });

      expect(value).toBeNull();
    });
  });

  describe("loadAllFields", () => {
    it("loads multiple fields at once", async () => {
      mockedGet
        .mockResolvedValueOnce("Alice")
        .mockResolvedValueOnce("room-1")
        .mockResolvedValueOnce(["730"]);

      const { result } = renderHook(() => useFormPersistence("test-form"));

      let fields: Record<string, unknown> = {};
      await act(async () => {
        fields = await result.current.loadAllFields(["name", "room", "games"]);
      });

      expect(fields).toEqual({
        name: "Alice",
        room: "room-1",
        games: ["730"],
      });
      expect(mockedGet).toHaveBeenCalledTimes(3);
    });

    it("returns empty object for empty field list", async () => {
      const { result } = renderHook(() => useFormPersistence("test-form"));

      let fields: Record<string, unknown> = {};
      await act(async () => {
        fields = await result.current.loadAllFields([]);
      });

      expect(fields).toEqual({});
      expect(mockedGet).not.toHaveBeenCalled();
    });
  });

  describe("clearField", () => {
    it("removes a field", async () => {
      const { result } = renderHook(() => useFormPersistence("test-form"));

      await act(async () => {
        await result.current.clearField("name");
      });

      expect(mockedRemove).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:name",
      );
    });
  });

  describe("clearAllFields", () => {
    it("removes multiple fields", async () => {
      const { result } = renderHook(() => useFormPersistence("test-form"));

      await act(async () => {
        await result.current.clearAllFields(["name", "room", "games"]);
      });

      expect(mockedRemove).toHaveBeenCalledTimes(3);
      expect(mockedRemove).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:name",
      );
      expect(mockedRemove).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:room",
      );
      expect(mockedRemove).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "test-form:games",
      );
    });

    it("handles empty field list", async () => {
      const { result } = renderHook(() => useFormPersistence("test-form"));

      await act(async () => {
        await result.current.clearAllFields([]);
      });

      expect(mockedRemove).not.toHaveBeenCalled();
    });
  });

  describe("cleanup", () => {
    it("clears pending timeout on unmount", async () => {
      const { result, unmount } = renderHook(() =>
        useFormPersistence("test-form"),
      );

      act(() => {
        result.current.saveField("name", "Alice");
      });

      unmount();

      act(() => {
        vi.advanceTimersByTime(300);
      });

      // put should not have been called since timeout was cleared
      expect(mockedPut).not.toHaveBeenCalled();
    });
  });

  describe("form ID isolation", () => {
    it("uses different form IDs as separate namespaces", async () => {
      const { result: result1 } = renderHook(() =>
        useFormPersistence("form-1"),
      );
      const { result: result2 } = renderHook(() =>
        useFormPersistence("form-2"),
      );

      act(() => {
        result1.current.saveField("name", "Alice");
        result2.current.saveField("name", "Bob");
      });

      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(mockedPut).toHaveBeenCalledTimes(2);
      expect(mockedPut).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "form-1:name",
        "Alice",
      );
      expect(mockedPut).toHaveBeenCalledWith(
        "swe-app-forms",
        "form-data",
        "form-2:name",
        "Bob",
      );
    });
  });
});