import { describe, expect, it } from "vitest";
import { DEFAULT_REVIEW_FILTER, fillReplyTemplate, hasReviewFilter, parseReviewFilter, plainReply, reviewFilterHref } from "./review-filter";

describe("관리자 후기 목록의 거르기 조건", () => {
  it("parseReviewFilter: 주소의 조건을 모두 읽고, 모르는 값은 기본값으로 둔다", () => {
    const f = parseReviewFilter({
      tab: "photo",
      category: "bag",
      status: "hidden",
      replied: "no",
      pin: "top",
      best: "yes",
      rating: "4",
      source: "imported",
      batch: "20261215-143022-a1b2c3",
      sort: "low",
      field: "member",
      q: "  kim@example.com ",
      page: "3",
    });
    expect(f).toEqual({
      ...DEFAULT_REVIEW_FILTER,
      tab: "photo",
      category: "bag",
      status: "hidden",
      replied: "no",
      pin: "top",
      best: true,
      rating: 4,
      source: "imported",
      batch: "20261215-143022-a1b2c3",
      sort: "low",
      field: "member",
      q: "kim@example.com",
      page: 3,
    });
    const bad = parseReviewFilter(new URLSearchParams("tab=video&status=deleted&pin=1&rating=9&source=admin&batch=x'--&sort=random&field=phone&page=-2&customer=abc"));
    expect(bad).toEqual(DEFAULT_REVIEW_FILTER);
    // 배열로 들어오면 첫 값
    expect(parseReviewFilter({ status: ["visible", "hidden"] }).status).toBe("visible");
  });

  it("reviewFilterHref: 다시 읽으면 같은 조건이 되고, 기본값은 주소에서 뺀다", () => {
    expect(reviewFilterHref(DEFAULT_REVIEW_FILTER)).toBe("/admin/reviews");
    const f = parseReviewFilter({ tab: "text", status: "visible", pin: "bottom", source: "purchase", sort: "high", field: "code", q: "AB-12", page: "2" });
    const href = reviewFilterHref(f, { page: f.page });
    expect(href).toBe("/admin/reviews?tab=text&status=visible&pin=bottom&source=purchase&sort=high&field=code&q=AB-12&page=2");
    expect(parseReviewFilter(new URLSearchParams(href.split("?")[1]))).toEqual(f);
    // 조건을 바꾸면 1쪽부터, 쪽만 바꾸면 조건은 그대로
    expect(reviewFilterHref(f, { tab: "all" })).toBe("/admin/reviews?status=visible&pin=bottom&source=purchase&sort=high&field=code&q=AB-12");
    expect(reviewFilterHref(f, { page: 5 })).toBe("/admin/reviews?tab=text&status=visible&pin=bottom&source=purchase&sort=high&field=code&q=AB-12&page=5");
    // 검색어가 없으면 검색 대상은 남기지 않는다. 회원 작성 기록이 있으면 비회원 이름은 무시
    expect(reviewFilterHref({ ...DEFAULT_REVIEW_FILTER, field: "author" })).toBe("/admin/reviews");
    expect(reviewFilterHref({ ...DEFAULT_REVIEW_FILTER, customer: 7, author: "x" })).toBe("/admin/reviews?customer=7");
    expect(reviewFilterHref({ ...DEFAULT_REVIEW_FILTER, author: "홍 길동" })).toBe("/admin/reviews?author=%ED%99%8D+%EA%B8%B8%EB%8F%99");
    expect(reviewFilterHref({ ...DEFAULT_REVIEW_FILTER, batch: "20261215-143022-a1b2c3" })).toBe("/admin/reviews?batch=20261215-143022-a1b2c3");
  });

  it("hasReviewFilter: 탭·쪽은 조건으로 치지 않는다", () => {
    expect(hasReviewFilter(DEFAULT_REVIEW_FILTER)).toBe(false);
    expect(hasReviewFilter({ ...DEFAULT_REVIEW_FILTER, tab: "photo", page: 4 })).toBe(false);
    expect(hasReviewFilter({ ...DEFAULT_REVIEW_FILTER, best: true })).toBe(true);
    expect(hasReviewFilter({ ...DEFAULT_REVIEW_FILTER, source: "imported" })).toBe(true);
  });

  it("답글은 태그 없는 글로 저장하고, 문구의 {이름} 을 채운다", () => {
    expect(plainReply("  <script>alert(1)</script>감사합니다\r\n<b>또</b> 오세요 ")).toBe("alert(1)감사합니다\n또 오세요");
    expect(plainReply("1 < 2 > 0")).toBe("1 < 2 > 0");
    expect(plainReply("가격 <10만원> 대비 좋아요")).toBe("가격 <10만원> 대비 좋아요");
    expect(fillReplyTemplate("{이름}님, {이름}님 감사합니다", "김**")).toBe("김**님, 김**님 감사합니다");
  });
});
