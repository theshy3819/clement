// 고객 화면 상품 목록의 주소 상태(정렬·필터·쪽), 분류 자동 규칙, 상품 종류별 고시 틀
import { describe, expect, it } from "vitest";
import { parseProductFilter } from "./admin-product-filter";
import { autoRuleInput, defaultAutoRule, describeAutoRule, readAutoRule } from "./category-auto-rule";
import { activeFilterCount, clearFilters, EMPTY_LIST_STATE, listStateHref, listStateQuery, pageBounds, pageWindow, parseListState, parsePrice, STORE_PRICE_MAX } from "./product-list";
import { cleanNotice, DEFAULT_NOTICE_TEMPLATE, NOTICE_FIELD_LABELS, NOTICE_KEYS, NOTICE_TEMPLATES, noticeLabels, noticeTemplateOfKind } from "./product-notice";

describe("목록 주소 상태", () => {
  it("빈 주소는 기본 상태다", () => {
    expect(parseListState({})).toEqual(EMPTY_LIST_STATE);
    expect(listStateQuery(EMPTY_LIST_STATE)).toBe("");
    expect(listStateHref("/category/a", EMPTY_LIST_STATE)).toBe("/category/a");
  });

  it("주소 → 상태 → 주소가 같은 값으로 돌아온다", () => {
    const s = parseListState(new URLSearchParams("sort=price_asc&min=10000&max=50000&stock=1&badge=NEW&page=3"), ["NEW"]);
    expect(s).toEqual({ sort: "price_asc", priceMin: 10000, priceMax: 50000, inStock: true, badge: "NEW", page: 3 });
    expect(listStateQuery(s)).toBe("sort=price_asc&min=10000&max=50000&stock=1&badge=NEW&page=3");
    expect(listStateHref("/search", s, { q: "머그 컵" })).toBe("/search?q=%EB%A8%B8%EA%B7%B8+%EC%BB%B5&sort=price_asc&min=10000&max=50000&stock=1&badge=NEW&page=3");
  });

  it("모르는 값은 오류 없이 기본값으로 본다", () => {
    const s = parseListState({ sort: "drop table", min: "abc", max: "-5", stock: "yes", badge: "없는배지", page: "0" }, ["NEW"]);
    expect(s).toEqual(EMPTY_LIST_STATE);
    expect(parseListState({ page: "1e3" }).page).toBe(1);
    expect(parseListState({ sort: ["new", "price_asc"] }).sort).toBe("new");
  });

  it("가격은 쉼표·'원' 을 떼고 읽고, 거꾸로 넣은 범위는 바로잡는다", () => {
    expect(parsePrice("12,000원")).toBe(12000);
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("1.5")).toBeNull();
    expect(parsePrice("999999999999")).toBe(STORE_PRICE_MAX);
    expect(parseListState({ min: "50000", max: "10000" })).toMatchObject({ priceMin: 10000, priceMax: 50000 });
    // 최소 0 은 제한 없음과 같다
    expect(parseListState({ min: "0", max: "3000" })).toMatchObject({ priceMin: null, priceMax: 3000 });
  });

  it("배지 목록을 주지 않으면 id 를 그대로 둔다 (목록은 서버가 준다)", () => {
    expect(parseListState({ badge: "EVENT" }).badge).toBe("EVENT");
    expect(parseListState({ badge: "EVENT" }, []).badge).toBe("");
  });

  it("필터 수는 가격 범위를 하나로 세고, 필터를 지워도 정렬은 남는다", () => {
    const s = parseListState({ sort: "new", min: "1000", max: "2000", stock: "1", page: "4" });
    expect(activeFilterCount(s)).toBe(2);
    expect(activeFilterCount(EMPTY_LIST_STATE)).toBe(0);
    expect(clearFilters(s)).toEqual({ ...EMPTY_LIST_STATE, sort: "new" });
  });

  it("쪽 번호는 범위 안으로 맞춘다", () => {
    expect(pageBounds(0, 3)).toEqual({ page: 1, pages: 1 });
    expect(pageBounds(81, 1)).toEqual({ page: 1, pages: 3 });
    expect(pageBounds(81, 99)).toEqual({ page: 3, pages: 3 });
    expect(pageBounds(10, 2, 5)).toEqual({ page: 2, pages: 2 });
  });

  it("쪽 번호 줄: 처음·끝과 지금 쪽 둘레만 보이고 건너뛴 자리는 null", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(6, 20)).toEqual([1, null, 4, 5, 6, 7, 8, null, 20]);
    expect(pageWindow(1, 20)).toEqual([1, 2, 3, null, 20]);
    expect(pageWindow(20, 20)).toEqual([1, null, 18, 19, 20]);
  });
});

describe("분류 자동 규칙", () => {
  it("네 가지 규칙만 받고 범위를 검사한다", () => {
    expect(autoRuleInput.parse({ type: "badge", value: "NEW" })).toEqual({ type: "badge", value: "NEW" });
    expect(autoRuleInput.parse({ type: "discount", min: 15 })).toEqual({ type: "discount", min: 15 });
    expect(autoRuleInput.parse(null)).toBeNull();
    expect(autoRuleInput.safeParse({ type: "discount", min: 0 }).success).toBe(false);
    expect(autoRuleInput.safeParse({ type: "discount", min: 100 }).success).toBe(false);
    expect(autoRuleInput.safeParse({ type: "new", days: 0 }).success).toBe(false);
    expect(autoRuleInput.safeParse({ type: "bestseller", days: 9999 }).success).toBe(false);
    expect(autoRuleInput.safeParse({ type: "badge", value: "x' or 1=1" }).success).toBe(false);
    expect(autoRuleInput.safeParse({ type: "today" }).success).toBe(false);
  });

  it("DB 에 든 값이 망가져 있으면 규칙 없음으로 본다", () => {
    expect(readAutoRule({ type: "new", days: 30 })).toEqual({ type: "new", days: 30 });
    expect(readAutoRule({ type: "unknown" })).toBeNull();
    expect(readAutoRule("discount")).toBeNull();
    expect(readAutoRule(null)).toBeNull();
  });

  it("처음 값과 설명", () => {
    expect(defaultAutoRule("badge", "BEST")).toEqual({ type: "badge", value: "BEST" });
    for (const type of ["discount", "bestseller", "new"] as const) expect(autoRuleInput.safeParse(defaultAutoRule(type)).success).toBe(true);
    expect(describeAutoRule({ type: "badge", value: "NEW" }, () => "신상품")).toContain("신상품");
    expect(describeAutoRule({ type: "discount", min: 15 })).toContain("15%");
    expect(describeAutoRule({ type: "new", days: 30 })).toContain("30일");
  });
});

describe("상품정보제공고시 틀", () => {
  it("틀의 항목은 모두 저장할 수 있는 키이고 한 틀 안에서 겹치지 않는다", () => {
    for (const t of NOTICE_TEMPLATES) {
      const keys = t.fields.map(([k]) => k);
      expect(new Set(keys).size).toBe(keys.length);
      for (const k of keys) expect(NOTICE_KEYS).toContain(k);
      expect(keys.length).toBeGreaterThan(3);
    }
    for (const k of NOTICE_KEYS) expect(NOTICE_FIELD_LABELS[k]).toBeTruthy();
    expect(new Set(NOTICE_TEMPLATES.map((t) => t.id)).size).toBe(NOTICE_TEMPLATES.length);
  });

  it("기본 틀(기타 재화)에는 의류·잡화에만 있는 항목이 없다", () => {
    const labels = noticeLabels(DEFAULT_NOTICE_TEMPLATE).map(([, l]) => l).join(" ");
    expect(labels).not.toMatch(/세탁|치수|소재|굽/);
  });

  it("상품 종류에 연결한 틀을 쓰고, 모르는 종류·틀은 기본 틀이다", () => {
    const kinds = [
      { id: "general", notice: "general" },
      { id: "snack", notice: "food" },
      { id: "broken", notice: "없는틀" },
      { id: "old" },
    ];
    expect(noticeTemplateOfKind(kinds, "snack").id).toBe("food");
    expect(noticeTemplateOfKind(kinds, "broken").id).toBe(DEFAULT_NOTICE_TEMPLATE);
    expect(noticeTemplateOfKind(kinds, "old").id).toBe(DEFAULT_NOTICE_TEMPLATE);
    expect(noticeTemplateOfKind(kinds, "지운종류").id).toBe(DEFAULT_NOTICE_TEMPLATE);
    expect(noticeTemplateOfKind([], "general").id).toBe(DEFAULT_NOTICE_TEMPLATE);
  });

  it("빈 값은 저장하지 않는다", () => {
    expect(cleanNotice({ model: "  머그  ", origin: "", color: "   " })).toEqual({ model: "머그" });
    expect(cleanNotice(null)).toEqual({});
  });
});

describe("관리자 상품 검색: 종류·배지는 설정의 목록으로 거른다", () => {
  it("목록에 없는 값은 버리고, 목록을 주지 않으면 id 모양만 본다", () => {
    const known = { kinds: ["general", "snack"], badges: ["NEW", "EVENT"] };
    expect(parseProductFilter({ kind: "snack", badge: "EVENT" }, known)).toMatchObject({ kind: "snack", badge: "EVENT" });
    expect(parseProductFilter({ kind: "wear", badge: "HOT" }, known)).toMatchObject({ kind: "", badge: "" });
    expect(parseProductFilter({ kind: "wear", badge: "HOT" })).toMatchObject({ kind: "wear", badge: "HOT" });
    expect(parseProductFilter({ kind: "a b;", badge: "<x>" })).toMatchObject({ kind: "", badge: "" });
  });
});
