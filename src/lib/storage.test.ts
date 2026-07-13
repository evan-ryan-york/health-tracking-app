import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { clearRecord, readRecord, writeRecord } from "./storage";

const KEY = "test.key";

/** A parse function that accepts `{ n: number }` and rejects everything else. */
const parseN = (raw: unknown): { n: number } | null => {
  const r = raw as { n?: unknown };
  return typeof r?.n === "number" ? { n: r.n } : null;
};

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("writeRecord / readRecord", () => {
  it("round-trips a value", () => {
    expect(writeRecord(KEY, { n: 7 })).toBe(true);
    expect(readRecord(KEY, parseN)).toEqual({ n: 7 });
  });

  it("returns null when nothing is stored", () => {
    expect(readRecord(KEY, parseN)).toBeNull();
  });

  it("returns null for unparseable JSON rather than throwing", () => {
    localStorage.setItem(KEY, "{not json");
    expect(() => readRecord(KEY, parseN)).not.toThrow();
    expect(readRecord(KEY, parseN)).toBeNull();
  });

  it("returns null when the stored value fails validation", () => {
    localStorage.setItem(KEY, JSON.stringify({ n: "seven" }));
    expect(readRecord(KEY, parseN)).toBeNull();
  });

  it("reports failure instead of throwing when the quota is exceeded", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });

    expect(writeRecord(KEY, { n: 1 })).toBe(false);
  });

  it("survives a localStorage that throws on read (private browsing)", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("SecurityError");
    });

    expect(readRecord(KEY, parseN)).toBeNull();
  });

  it("clears a key", () => {
    writeRecord(KEY, { n: 7 });
    clearRecord(KEY);
    expect(readRecord(KEY, parseN)).toBeNull();
  });
});

describe("server-side rendering", () => {
  it("is inert with no window: reads are null and writes are a no-op", () => {
    vi.stubGlobal("window", undefined);

    expect(readRecord(KEY, parseN)).toBeNull();
    expect(writeRecord(KEY, { n: 1 })).toBe(false);
    expect(() => clearRecord(KEY)).not.toThrow();
  });
});
