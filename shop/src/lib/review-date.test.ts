import { describe, expect, it } from "vitest";
import { isRealYmd, kstYmd, reviewDateAt } from "./review-date";

describe("후기 작성일 바꾸기", () => {
  it("isRealYmd: 달력에 있는 날짜만 받는다", () => {
    expect(isRealYmd("2026-12-16")).toBe(true);
    expect(isRealYmd("2024-02-29")).toBe(true);
    expect(isRealYmd("2026-02-29")).toBe(false);
    expect(isRealYmd("2026-13-01")).toBe(false);
    expect(isRealYmd("2026-1-1")).toBe(false);
    expect(isRealYmd("26. 12. 16.")).toBe(false);
    expect(isRealYmd("")).toBe(false);
  });

  it("reviewDateAt: 날짜만 바꾸고 한국 시각은 그대로 둔다", () => {
    // 2026-12-16 23:30 (한국)
    const moved = reviewDateAt("2026-03-01", new Date("2026-12-16T14:30:00.123Z"));
    expect(moved.toISOString()).toBe("2026-03-01T14:30:00.123Z");
    expect(kstYmd(moved)).toBe("2026-03-01");
    // 한국 새벽 시각(UTC 로는 전날)도 고른 날짜로 남는다
    const early = reviewDateAt("2026-03-01", new Date("2026-12-15T16:05:00Z"));
    expect(kstYmd(early)).toBe("2026-03-01");
    expect(early.toISOString()).toBe("2026-02-28T16:05:00.000Z");
  });
});
