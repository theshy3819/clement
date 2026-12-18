import { describe, expect, it } from "vitest";
import { cleanKeywords, KEYWORD_COUNT_MAX, KEYWORD_LENGTH_MAX, KEYWORDS_MAX, keywordsProblem, splitKeywords } from "./product-keywords";

describe("상품 검색어", () => {
  it("cleanKeywords: 공백·# 정리, 대소문자 무시 중복 제거, 여러 구분자", () => {
    expect(cleanKeywords("#우리브랜드, OURBRAND|ourbrand")).toBe("우리브랜드,OURBRAND");
    expect(cleanKeywords("  머그컵 ,,  도자기   컵\n선물，머그컵 ")).toBe("머그컵,도자기 컵,선물");
    expect(cleanKeywords(" , | ")).toBe("");
  });

  it("splitKeywords: 빈 칸은 빈 목록", () => {
    expect(splitKeywords("")).toEqual([]);
    expect(splitKeywords("a,b")).toEqual(["a", "b"]);
  });

  it("keywordsProblem: 개수·낱말 길이·전체 길이", () => {
    expect(keywordsProblem("")).toBeNull();
    expect(keywordsProblem("머그컵,도자기컵")).toBeNull();

    const many = Array.from({ length: KEYWORD_COUNT_MAX + 1 }, (_, i) => `k${i}`).join(",");
    expect(keywordsProblem(many)).toContain(`${KEYWORD_COUNT_MAX}개까지`);
    expect(keywordsProblem(Array.from({ length: KEYWORD_COUNT_MAX }, (_, i) => `k${i}`).join(","))).toBeNull();

    expect(keywordsProblem("가".repeat(KEYWORD_LENGTH_MAX + 1))).toContain(`${KEYWORD_LENGTH_MAX}자까지`);
    expect(keywordsProblem("가".repeat(KEYWORD_LENGTH_MAX))).toBeNull();

    // 낱말마다 길이는 괜찮아도 합치면 넘는 경우
    const long = Array.from({ length: 11 }, (_, i) => `${i}`.padEnd(KEYWORD_LENGTH_MAX, "x")).join(",");
    expect(long.length).toBeGreaterThan(KEYWORDS_MAX);
    expect(keywordsProblem(long, "브랜드 검색어")).toMatch(/^브랜드 검색어는 모두 합쳐/);
  });
});
