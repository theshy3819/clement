// 후기 확인: 가져온 후기의 출처 표시와 평균 분리 · 가져오기 묶음 되돌리기 · 관리자가 별점을 못 바꿈 · 사진 없는 후기에 상품 사진을 쓰지 않음
// · 다른 상품으로 옮긴 구매 후기는 구매 인증 후기로 세지 않음 · 카드형 관리자 목록(고정·탭·선택 처리)과 완전 삭제 때 사진 파일 정리.
// 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

// 관리자 API 는 로그인 쿠키 대신 아래 admin 으로 통과시킨다 (권한 검사 자체는 auth 쪽 몫)
const auth = vi.hoisted(() => ({ admin: null as unknown }));
vi.mock("@/lib/server/admin/auth", async (orig) => ({ ...(await orig<typeof import("./admin/auth")>()), requireAdminApi: vi.fn(async () => auth.admin) }));

import { PATCH as patchReview } from "@/app/api/admin/reviews/[id]/route";
import { POST as bulkReviews } from "@/app/api/admin/reviews/bulk/route";
import { DELETE as undoImport, POST as postImport } from "@/app/api/admin/reviews/import/route";
import { splitLinks } from "@/components/content/RichText";
import { ReviewCardView, ReviewTile } from "@/components/review/ReviewCardView";
import { db, schema } from "@/lib/db";
import { DEFAULT_REPLY_LABEL, replyLabelOf } from "@/lib/reply-label";
import { DEFAULT_REVIEW_FILTER, type ReviewFilter } from "@/lib/review-filter";
import { migrateTestDb } from "@/test/db";
import type { Admin } from "./admin/auth";
import {
  commitReviewImport,
  isPublicHost,
  isReviewImportBatchId,
  listReviewImportBatches,
  mapReviewColumns,
  newReviewImportBatchId,
  parseRating,
  parseReviewDate,
  previewReviewImport,
  reviewImportBatchTime,
  reviewImportTemplate,
  undoReviewImportBatch,
} from "./admin/review-import";
import { AppError } from "./errors";
import { createInquiry } from "./inquiries";
import { listAdminQuestions } from "./questions";
import { isVerifiedReview } from "./review-verified";
import {
  bulkUpdateReviews,
  deleteReviews,
  getAdminReviewCards,
  listAdminReviews,
  listAllReviews,
  listHomeReviews,
  listProductReviews,
  listProductReviewStrip,
  purgeReviews,
  reviewSummary,
  summarizeReviews,
  updateReview,
  type ReviewCard,
} from "./reviews";
import { writeXlsx } from "./xlsx";

const { reviews, products, categories, customers, adminUsers, adminLogs, shopSettings, productQuestions, pointLedger, orders, orderItems } = schema;

let admin: Admin;
let customerId: number;
let mug: typeof products.$inferSelect;
const PRODUCT_IMG = "/uploads/product-0000000000000001s.webp";

const HEAD = ["리뷰번호", "리뷰작성일시", "작성자명", "작성자ID", "작성자종류", "리뷰평점", "상품명", "상품코드", "리뷰내용", "포토URL1", "구매옵션"];
/** [번호, 평점, 상품코드, 내용] 줄들로 후기 파일을 만든다 */
const file = (rows: [string, string, string, string][], head = HEAD) =>
  writeXlsx([{ name: "후기", header: true, rows: [head, ...rows.map(([no, rating, code, content]) => [no, "2026-03-02 10:00:00", "김하늘", "sky01", "회원", rating, "", code, content, "", "기본"])] }]);

/** 관리자 목록 조건: 기본값에 일부만 바꿔서 */
const filter = (over: Partial<ReviewFilter> = {}): ReviewFilter => ({ ...DEFAULT_REVIEW_FILTER, ...over });

const importAll = (buf: Buffer, visible = true) => commitReviewImport(admin, buf, 0, { visible, skipPhotos: true, batchId: null });

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(shopSettings).values({ id: 1, data: { shopName: "테스트 상점", inquiryTypes: ["배송 문의", "기타"] } });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  [mug] = await db
    .insert(products)
    .values([
      { name: "데일리 머그컵", code: "A-1001", price: 12000, status: "active", categoryId: "test", imageUrl: PRODUCT_IMG },
      { name: "유리컵", code: "A-1002", price: 8000, status: "active", categoryId: "test", imageUrl: PRODUCT_IMG },
    ])
    .returning();
  const [a] = await db.insert(adminUsers).values({ email: "owner@example.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  admin = { id: a.id, email: a.email, name: a.name, role: "owner", permissions: {} };
  auth.admin = admin;
  const [c] = await db
    .insert(customers)
    .values({ email: "buyer@example.test", passwordHash: "x", name: "박구매", phone: "01011112222", termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
    .returning();
  customerId = c.id;
  // 이 쇼핑몰 구매 후기 2건 (5점·3점, 5점짜리만 사진)
  await db.insert(reviews).values([
    { productId: mug.id, customerId, authorName: "박구매", rating: 5, content: "잘 쓰고 있어요", images: ["/uploads/review-000000000000001s.webp"] },
    { productId: mug.id, customerId, authorName: "박구매", rating: 3, content: "무난해요" },
  ]);
});

describe("가져온 후기: 출처 표시와 평균 분리", () => {
  let firstBatch = "";

  it("가져온 후기는 source=imported 로 들어가고 회원·적립금과 이어지지 않는다", async () => {
    const r = await importAll(file([["101", "1", "A-1001", "이전 몰 후기 하나"], ["102", "1", "A-1001", "이전 몰 후기 둘"]]));
    expect(r).toMatchObject({ created: 2, already: 0, next: null });
    expect(isReviewImportBatchId(r.batchId)).toBe(true);
    firstBatch = r.batchId;
    const rows = await db.select().from(reviews).where(eq(reviews.importBatchId, r.batchId));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({ source: "imported", customerId: null, orderItemId: null, status: "visible", externalId: expect.stringMatching(/^import:10[12]$/) });
      // 파일에 적힌 작성일을 그대로 둔다 (한국 시간 2026-03-02 10:00)
      expect(row.createdAt.toISOString()).toBe("2026-03-02T01:00:00.000Z");
    }
  });

  it("평균 별점·분포는 구매 후기만으로 내고, 가져온 후기는 따로 센다", async () => {
    const s = await reviewSummary(mug.id);
    expect(s).toEqual({ count: 4, photoCount: 1, avg: 4, dist: [0, 0, 1, 0, 1], rated: 2, imported: { count: 2, avg: 1 }, moved: { count: 0 } });
  });

  it("고객 화면용 목록마다 출처가 함께 나간다", async () => {
    const list = await listProductReviews(mug.id, { page: 1 });
    expect(list.total).toBe(4);
    expect(list.reviews.filter((r) => r.source === "imported")).toHaveLength(2);
    expect(list.reviews.filter((r) => r.source === "purchase")).toHaveLength(2);
    const all = await listAllReviews({});
    expect(all.reviews.map((r) => r.source).sort()).toEqual(["imported", "imported", "purchase", "purchase"]);
    // 메인은 4점 이상만: 구매 후기 5점 하나
    expect((await listHomeReviews()).map((r) => [r.rating, r.source])).toEqual([[5, "purchase"]]);
  });

  it("같은 파일을 다시 올리면 두 번 들어가지 않는다", async () => {
    const again = file([["101", "1", "A-1001", "이전 몰 후기 하나"], ["102", "1", "A-1001", "이전 몰 후기 둘"]]);
    expect(await previewReviewImport(again)).toMatchObject({ valid: 2, ready: 0, already: 2 });
    expect(await importAll(again)).toMatchObject({ created: 0, already: 2 });
  });

  it("묶음을 되돌리면 그 묶음의 후기만 사라진다 (다른 묶음·구매 후기는 그대로)", async () => {
    const second = await importAll(file([["201", "4", "A-1002", "유리컵 후기"]]), false);
    expect(second.batchId).not.toBe(firstBatch);
    const [hidden] = await db.select().from(reviews).where(eq(reviews.importBatchId, second.batchId));
    expect(hidden.status).toBe("hidden");

    const batches = await listReviewImportBatches();
    expect(batches.map((b) => [b.id, b.count, b.visible]).sort()).toEqual([[firstBatch, 2, 2], [second.batchId, 1, 0]].sort());
    expect(batches.every((b) => b.importedAt)).toBe(true);

    expect(await undoReviewImportBatch(admin, firstBatch)).toBe(2);
    const left = await db.select({ source: reviews.source, batch: reviews.importBatchId }).from(reviews);
    expect(left.filter((r) => r.source === "purchase")).toHaveLength(2);
    expect(left.filter((r) => r.source === "imported")).toEqual([{ source: "imported", batch: second.batchId }]);
    expect(await reviewSummary(mug.id)).toMatchObject({ count: 2, avg: 4, rated: 2, imported: { count: 0, avg: 0 } });

    // 없는 묶음·형식이 다른 번호는 거절
    await expect(undoReviewImportBatch(admin, firstBatch)).rejects.toMatchObject({ status: 404 });
    await expect(undoReviewImportBatch(admin, "x' or 1=1 --")).rejects.toBeInstanceOf(AppError);
    // 되돌린 파일은 다시 가져올 수 있다
    expect(await importAll(file([["101", "1", "A-1001", "이전 몰 후기 하나"]]))).toMatchObject({ created: 1 });
    // 누가 가져오고 되돌렸는지 남는다
    const logs = await db.select({ action: adminLogs.action }).from(adminLogs);
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["review.import.start", "review.import", "review.import.undo"]));
  });

  it("틀린 줄은 건너뛰고 이유를 알려 준다: 없는 상품, 별점 없음, 앞날의 날짜", async () => {
    const buf = writeXlsx([
      {
        name: "후기",
        header: true,
        rows: [
          HEAD,
          ["301", "2026-03-02", "김", "", "", "5", "", "NOPE", "없는 상품", "", ""],
          ["302", "2026-03-02", "김", "", "", "", "", "A-1001", "별점 없음", "", ""],
          ["303", "2999-01-01", "김", "", "", "5", "", "A-1001", "앞날", "", ""],
          ["304", "2026-03-02", "김", "", "", "5", "", "A-1001", "", "ftp://example.com/a.jpg", ""],
          ["305", "2026-03-02", "김", "", "", "★★★★☆", "데일리 머그컵", "", "이름으로 찾는 후기", "", ""],
        ],
      },
    ]);
    const p = await previewReviewImport(buf);
    expect(p).toMatchObject({ total: 5, ready: 1, issueCount: 4, unmatchedCount: 1 });
    expect(p.sample[0]).toMatchObject({ productName: "데일리 머그컵", rating: 4 });
    expect(p.issues.map((i) => i.row)).toEqual([2, 3, 4, 5]);
  });

  it("휴지통에 넣은 상품에는 후기를 붙이지 않는다", async () => {
    const [gone] = await db.insert(products).values({ name: "지운 상품", code: "A-9999", price: 1000, status: "hidden", categoryId: "test", deletedAt: new Date() }).returning();
    expect(gone.deletedAt).not.toBeNull();
    expect(await previewReviewImport(file([["401", "5", "A-9999", "지운 상품 후기"]]))).toMatchObject({ ready: 0, unmatchedCount: 1 });
  });
});

describe("가져오기 API", () => {
  const post = (fields: Record<string, string>, buf = file([["501", "5", "A-1002", "API 로 가져온 후기"]])) => {
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array(buf)], "reviews.xlsx"));
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return postImport(new NextRequest("http://localhost/api/admin/reviews/import", { method: "POST", body: fd }));
  };

  it("실제 고객 후기라는 확인 없이는 가져오지 않는다", async () => {
    const res = await post({ mode: "commit", offset: "0" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("실제 구매 고객");
    expect(await db.select().from(reviews).where(eq(reviews.externalId, "import:501"))).toHaveLength(0);
  });

  it("따로 고르지 않으면 숨김으로 가져오고, 묶음 번호로 되돌릴 수 있다", async () => {
    const res = await post({ mode: "commit", offset: "0", confirm: "1" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ created: 1, next: null });
    const [row] = await db.select().from(reviews).where(eq(reviews.externalId, "import:501"));
    expect(row).toMatchObject({ status: "hidden", source: "imported", importBatchId: body.batchId });

    expect((await post({ mode: "commit", offset: "0", confirm: "1", batchId: "nope" })).status).toBe(400);
    expect((await post({ mode: "commit", offset: "-1", confirm: "1" })).status).toBe(400);

    const bad = await undoImport(new NextRequest("http://localhost/api/admin/reviews/import?batch=nope", { method: "DELETE" }));
    expect(bad.status).toBe(400);
    const ok = await undoImport(new NextRequest(`http://localhost/api/admin/reviews/import?batch=${body.batchId}`, { method: "DELETE" }));
    expect(await ok.json()).toEqual({ ok: true, deleted: 1 });
    expect(await db.select().from(reviews).where(eq(reviews.externalId, "import:501"))).toHaveLength(0);
  });

  it("미리보기는 저장하지 않는다", async () => {
    const before = (await db.select({ id: reviews.id }).from(reviews)).length;
    const res = await post({ mode: "preview" }, file([["601", "5", "A-1002", "미리보기"]]));
    expect(await res.json()).toMatchObject({ ready: 1 });
    expect((await db.select({ id: reviews.id }).from(reviews)).length).toBe(before);
  });
});

describe("관리자는 고객 후기의 별점을 바꿀 수 없다", () => {
  const patch = async (id: number, body: unknown) =>
    patchReview(new NextRequest(`http://localhost/api/admin/reviews/${id}`, { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: String(id) }) } as never);

  it("API 는 rating·content 를 받지 않고, 노출·베스트·답글만 바꾼다", async () => {
    const [target] = await db.select().from(reviews).where(eq(reviews.rating, 3));
    expect((await patch(target.id, { rating: 5 })).status).toBe(400);
    expect((await patch(target.id, { status: "visible", rating: 5 })).status).toBe(400);
    expect((await patch(target.id, { content: "고친 글" })).status).toBe(400);
    expect((await patch(target.id, { reply: "감사합니다", best: true })).status).toBe(200);
    const [after] = await db.select().from(reviews).where(eq(reviews.id, target.id));
    expect(after).toMatchObject({ rating: 3, content: "무난해요", adminReply: "감사합니다", best: true });
  });

  it("서버 함수에 rating 을 억지로 넣어도 무시한다", async () => {
    const [target] = await db.select().from(reviews).where(eq(reviews.rating, 3));
    await updateReview(admin.id, target.id, { rating: 5, best: false } as never);
    const [after] = await db.select().from(reviews).where(eq(reviews.id, target.id));
    expect(after).toMatchObject({ rating: 3, best: false });
  });
});

describe("후기 수정: 상품 옮기기와 가져온 후기의 작성일", () => {
  const patch = async (id: number, body: unknown) =>
    patchReview(new NextRequest(`http://localhost/api/admin/reviews/${id}`, { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: String(id) }) } as never);
  const ledger = (productId: number) =>
    db
      .select({ delta: pointLedger.delta })
      .from(pointLedger)
      .where(and(eq(pointLedger.customerId, customerId), eq(pointLedger.ref, `rv:${productId}`)));
  const sum = (rows: { delta: number }[]) => rows.reduce((a, r) => a + r.delta, 0);
  let glassId = 0;
  let purchaseId = 0;
  let importedId = 0;

  beforeAll(async () => {
    const [glass] = await db.select().from(products).where(eq(products.code, "A-1002"));
    glassId = glass.id;
    const [p, i] = await db
      .insert(reviews)
      .values([
        { productId: mug.id, customerId, authorName: "박구매", rating: 4, content: "옮길 구매 후기", status: "hidden", createdAt: new Date("2026-03-02T14:30:00.000Z") },
        { productId: mug.id, authorName: "이전고객", rating: 5, content: "옮길 가져온 후기", source: "imported", status: "hidden", createdAt: new Date("2026-03-02T14:30:00.000Z") },
      ])
      .returning();
    purchaseId = p.id;
    importedId = i.id;
  });

  it("구매 후기의 작성일은 바꿀 수 없다 (400), 가져온 후기는 날짜만 바뀌고 시각은 그대로", async () => {
    expect((await patch(purchaseId, { date: "2026-01-05" })).status).toBe(400);
    // 같은 날짜를 보내도 구매 후기는 받지 않는다
    expect((await patch(purchaseId, { date: "2026-03-02" })).status).toBe(400);
    const [kept] = await db.select().from(reviews).where(eq(reviews.id, purchaseId));
    expect(kept.createdAt.toISOString()).toBe("2026-03-02T14:30:00.000Z");

    expect((await patch(importedId, { date: "2026-01-05" })).status).toBe(200);
    const [after] = await db.select().from(reviews).where(eq(reviews.id, importedId));
    expect(after.createdAt.toISOString()).toBe("2026-01-05T14:30:00.000Z");
    const [log] = await db.select().from(adminLogs).where(and(eq(adminLogs.action, "review.date"), eq(adminLogs.target, `review:${importedId}`)));
    expect(log.detail).toEqual({ from: "2026-03-02", to: "2026-01-05" });
  });

  it("없는 날짜·앞날·형식이 다른 날짜는 거절한다", async () => {
    for (const date of ["2026-02-30", "2999-01-01", "1999-12-31", "26.01.05", ""]) expect((await patch(importedId, { date })).status, date).toBe(400);
    const [after] = await db.select().from(reviews).where(eq(reviews.id, importedId));
    expect(after.createdAt.toISOString()).toBe("2026-01-05T14:30:00.000Z");
  });

  it("상품을 옮기면 옛 상품·새 상품 번호가 작업 기록에 남고, 별점·내용은 그대로다", async () => {
    expect((await patch(importedId, { productId: glassId })).status).toBe(200);
    const [after] = await db.select().from(reviews).where(eq(reviews.id, importedId));
    // 가져온 후기는 옮겨도 '옮겨진 후기' 표시를 쓰지 않는다 (처음부터 구매 인증 후기가 아니다)
    expect(after).toMatchObject({ productId: glassId, rating: 5, content: "옮길 가져온 후기", source: "imported", movedFromProductId: null });
    const logs = await db.select().from(adminLogs).where(and(eq(adminLogs.action, "review.move"), eq(adminLogs.target, `review:${importedId}`)));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ adminId: admin.id, detail: { fromProductId: mug.id, toProductId: glassId, movedFromProductId: null } });
    // 같은 상품으로 다시 보내면 아무것도 바뀌지 않고 기록도 늘지 않는다
    expect((await patch(importedId, { productId: glassId })).status).toBe(200);
    expect(await db.select().from(adminLogs).where(and(eq(adminLogs.action, "review.move"), eq(adminLogs.target, `review:${importedId}`)))).toHaveLength(1);
  });

  it("없는 상품·휴지통 상품·잘못된 번호로는 옮기지 못한다", async () => {
    const [gone] = await db.insert(products).values({ name: "지운 컵", code: "A-1999", price: 1000, status: "active", categoryId: "test", deletedAt: new Date() }).returning();
    expect((await patch(purchaseId, { productId: 99_999_999 })).status).toBe(404);
    expect((await patch(purchaseId, { productId: gone.id })).status).toBe(404);
    expect((await patch(purchaseId, { productId: 0 })).status).toBe(400);
    expect((await patch(purchaseId, { productId: "abc" })).status).toBe(400);
    const [after] = await db.select().from(reviews).where(eq(reviews.id, purchaseId));
    expect(after.productId).toBe(mug.id);
  });

  it("노출 중인 회원 후기를 옮겨도 적립금은 원래 상품 기준 그대로다 (옮겨 간 상품으로는 주지 않는다)", async () => {
    // 이 회원의 다른 후기는 숨겨 두고, 옮길 후기만 노출한다
    const shown = await db.update(reviews).set({ status: "hidden" }).where(and(eq(reviews.customerId, customerId), eq(reviews.status, "visible"))).returning({ id: reviews.id });
    expect((await patch(purchaseId, { status: "visible" })).status).toBe(200);
    const bonus = sum(await ledger(mug.id));
    expect(bonus).toBeGreaterThan(0);

    expect((await patch(purchaseId, { productId: glassId })).status).toBe(200);
    expect(sum(await ledger(mug.id))).toBe(bonus);
    expect(await ledger(glassId)).toHaveLength(0);
    const [after] = await db.select().from(reviews).where(eq(reviews.id, purchaseId));
    // 주문 상품이 없는 구매 후기: 옮기기 전의 상품이 원래 상품으로 남는다
    expect(after).toMatchObject({ productId: glassId, rating: 4, content: "옮길 구매 후기", status: "visible", movedFromProductId: mug.id });
    // 뒤의 확인들이 옮겨진 후기 없이 보도록 원래 상품으로 되돌린다 (다시 구매 인증 후기)
    expect((await patch(purchaseId, { productId: mug.id, status: "hidden" })).status).toBe(200);
    const [back] = await db.select().from(reviews).where(eq(reviews.id, purchaseId));
    expect(back).toMatchObject({ productId: mug.id, movedFromProductId: null });
    expect(sum(await ledger(mug.id))).toBe(0);
    // 뒤의 확인들이 보는 후기를 원래대로 노출해 둔다
    await db.update(reviews).set({ status: "visible" }).where(inArray(reviews.id, shown.map((r) => r.id)));
  });
});

describe("다른 상품으로 옮긴 구매 후기는 구매 인증 후기가 아니다", () => {
  const patch = async (id: number, body: unknown) =>
    patchReview(new NextRequest(`http://localhost/api/admin/reviews/${id}`, { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: String(id) }) } as never);
  const rowOf = async (id: number) => (await db.select().from(reviews).where(eq(reviews.id, id)))[0];
  const points = async (productId: number) =>
    (await db.select({ delta: pointLedger.delta }).from(pointLedger).where(and(eq(pointLedger.customerId, buyerId), eq(pointLedger.ref, `rv:${productId}`)))).reduce((a, r) => a + r.delta, 0);
  let buyerId = 0;
  let pan: typeof products.$inferSelect;
  let pot: typeof products.$inferSelect;
  let lid: typeof products.$inferSelect;
  /** 냄비(pan)를 주문해서 쓴 후기 (주문 상품이 붙어 있다) */
  let orderedId = 0;
  /** 주문 상품 없이 들어 있는 구매 후기 */
  let looseId = 0;
  let bonus = 0;

  beforeAll(async () => {
    [pan, pot, lid] = await db
      .insert(products)
      .values([
        { name: "편수 냄비", code: "B-2001", price: 30000, status: "active", categoryId: "test", imageUrl: PRODUCT_IMG },
        { name: "양수 냄비", code: "B-2002", price: 35000, status: "active", categoryId: "test", imageUrl: PRODUCT_IMG },
        { name: "냄비 뚜껑", code: "B-2003", price: 9000, status: "active", categoryId: "test", imageUrl: PRODUCT_IMG },
      ])
      .returning();
    const [c] = await db
      .insert(customers)
      .values({ email: "pan@example.test", passwordHash: "x", name: "최냄비", phone: "01033334444", termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
      .returning();
    buyerId = c.id;
    const [o] = await db
      .insert(orders)
      .values({ orderNo: "T-MOVED-1", customerId: buyerId, status: "delivered", ordererName: "최냄비", ordererPhone: "01033334444", recipientName: "최냄비", recipientPhone: "01033334444", zipcode: "04524", address1: "서울", subtotal: 30000, shippingFee: 0, total: 30000, expiresAt: new Date() })
      .returning();
    const [item] = await db.insert(orderItems).values({ orderId: o.id, productId: pan.id, variantId: 1, productName: pan.name, optionName: "기본", unitPrice: 30000, quantity: 1, lineTotal: 30000 }).returning();
    const [a, b] = await db
      .insert(reviews)
      .values([
        { productId: pan.id, customerId: buyerId, orderItemId: item.id, authorName: "최냄비", rating: 2, content: "옮겨질 냄비 후기", images: ["/uploads/review-000000000000009s.webp"], status: "hidden" },
        { productId: pan.id, authorName: "손님", rating: 1, content: "주문 상품 없는 구매 후기" },
        // 양수 냄비를 사고 쓴 후기 (5점): 옮겨 온 후기가 이 평균을 건드리면 안 된다
        { productId: pot.id, authorName: "다른손님", rating: 5, content: "양수 냄비 좋아요" },
      ])
      .returning();
    orderedId = a.id;
    looseId = b.id;
    // 노출하면 원래 상품(편수 냄비)으로 후기 적립금이 나간다
    expect((await patch(orderedId, { status: "visible" })).status).toBe(200);
    bonus = await points(pan.id);
    expect(bonus).toBeGreaterThan(0);
  });

  it("옮기기 전에는 원래 상품의 구매 인증 후기로 평균에 들어간다", async () => {
    expect(await reviewSummary(pan.id)).toMatchObject({ count: 2, rated: 2, avg: 1.5, moved: { count: 0 } });
    expect(await reviewSummary(pot.id)).toMatchObject({ count: 1, rated: 1, avg: 5, moved: { count: 0 } });
  });

  it("옮기면 원래 구매 상품이 기록되고, 새 상품의 평균·구매 후기 수에서 빠진다 (후기는 그대로 보인다)", async () => {
    expect((await patch(orderedId, { productId: pot.id })).status).toBe(200);
    const row = await rowOf(orderedId);
    expect(row).toMatchObject({ productId: pot.id, movedFromProductId: pan.id, source: "purchase", rating: 2, status: "visible" });
    expect(isVerifiedReview(row)).toBe(false);

    // 새 상품: 2점짜리가 평균(5.0)에 섞이지 않고 moved 로 따로 센다. 전체 개수·사진 후기 수에는 들어간다
    expect(await reviewSummary(pot.id)).toEqual({ count: 2, photoCount: 1, avg: 5, dist: [0, 0, 0, 0, 1], rated: 1, imported: { count: 0, avg: 0 }, moved: { count: 1 } });
    // 원래 상품에서는 빠진다
    expect(await reviewSummary(pan.id)).toMatchObject({ count: 1, rated: 1, avg: 1 });

    const [log] = await db.select().from(adminLogs).where(and(eq(adminLogs.action, "review.move"), eq(adminLogs.target, `review:${orderedId}`)));
    expect(log.detail).toEqual({ fromProductId: pan.id, toProductId: pot.id, movedFromProductId: pan.id });
  });

  it("고객 화면 목록마다 옮겨진 후기 표시가 함께 나가고, 카드에 '다른 상품에서 옮겨진 후기'가 붙는다", async () => {
    const list = await listProductReviews(pot.id, { page: 1 });
    expect(list.total).toBe(2);
    expect(list.reviews.map((r) => [r.content, r.moved]).sort()).toEqual([["양수 냄비 좋아요", false], ["옮겨질 냄비 후기", true]]);
    const strip = await listProductReviewStrip(pot.id);
    expect(strip.reviews.map((r) => r.moved)).toEqual([true]);
    const all = await listAllReviews({});
    const card = all.reviews.find((r) => r.id === orderedId)!;
    expect(card).toMatchObject({ moved: true, source: "purchase", product: { id: pot.id } });
    const html = renderToStaticMarkup(createElement(ReviewCardView, { review: card }));
    expect(html).toContain("다른 상품에서 옮겨진 후기");
    expect(html).not.toContain("이전 쇼핑몰 후기");
    const plain = all.reviews.find((r) => r.content === "양수 냄비 좋아요")!;
    expect(plain.moved).toBe(false);
    expect(renderToStaticMarkup(createElement(ReviewCardView, { review: plain }))).not.toContain("옮겨진 후기");
  });

  it("옮겨진 후기는 원래 산 상품의 옵션 이름을 고객 화면에 보이지 않는다 (옮기지 않은 후기는 그대로, 되돌리면 다시 보인다)", async () => {
    await db.update(reviews).set({ optionName: "24cm" }).where(eq(reviews.id, orderedId));
    const [plainRow] = await db.update(reviews).set({ optionName: "20cm" }).where(eq(reviews.content, "양수 냄비 좋아요")).returning();
    const optionsOf = (list: { id: number; optionName: string }[]) => Object.fromEntries(list.map((r) => [r.id, r.optionName]));
    expect(optionsOf((await listProductReviews(pot.id, { page: 1 })).reviews)).toEqual({ [orderedId]: "", [plainRow.id]: "20cm" });
    expect((await listProductReviewStrip(pot.id)).reviews.map((r) => r.optionName)).toEqual([""]);
    const card = (await listAllReviews({})).reviews.find((r) => r.id === orderedId)!;
    expect(card.optionName).toBe("");
    expect(renderToStaticMarkup(createElement(ReviewCardView, { review: card }))).not.toContain("24cm");
    // DB 값과 관리자 목록에는 그대로 남는다
    expect((await rowOf(orderedId)).optionName).toBe("24cm");
    expect((await listAdminReviews(filter({ q: "옮겨질 냄비 후기" }))).cards[0].optionName).toBe("24cm");
  });

  it("관리자 목록에 원래 상품 번호·이름이 함께 온다", async () => {
    const { cards } = await listAdminReviews(filter({ q: "옮겨질 냄비 후기" }));
    expect(cards).toHaveLength(1);
    // 적립금은 원래 구매한 상품(편수 냄비) 기준으로 센다
    expect(cards[0]).toMatchObject({ productId: pot.id, productName: "양수 냄비", movedFrom: { id: pan.id, name: "편수 냄비" }, pointProductId: pan.id, points: bonus });
    const loose = await listAdminReviews(filter({ q: "주문 상품 없는 구매 후기" }));
    expect(loose.cards[0]).toMatchObject({ movedFrom: null, pointProductId: pan.id, points: 0 });
  });

  it("적립금: 옮겨 간 상품으로는 주지 않고, 원래 상품 기준으로 숨기면 회수·노출하면 다시 준다", async () => {
    expect(await points(pan.id)).toBe(bonus);
    expect(await points(pot.id)).toBe(0);
    // 옮겨진 상태에서 숨김 → 원래 상품의 적립금을 회수, 다시 노출 → 원래 상품으로 다시 지급 (옮겨 간 상품으로는 여전히 없음)
    expect(await bulkUpdateReviews([orderedId], { status: "hidden" })).toBe(1);
    expect(await points(pan.id)).toBe(0);
    expect(await bulkUpdateReviews([orderedId], { status: "visible" })).toBe(1);
    expect(await points(pan.id)).toBe(bonus);
    expect(await points(pot.id)).toBe(0);
  });

  it("또 다른 상품으로 옮겨도 원래 구매 상품은 주문 상품 기준으로 남는다", async () => {
    expect((await patch(orderedId, { productId: lid.id })).status).toBe(200);
    expect(await rowOf(orderedId)).toMatchObject({ productId: lid.id, movedFromProductId: pan.id });
    expect(await reviewSummary(lid.id)).toMatchObject({ count: 1, rated: 0, avg: 0, moved: { count: 1 } });
    expect(await reviewSummary(pot.id)).toMatchObject({ count: 1, rated: 1, avg: 5, moved: { count: 0 } });
    expect(await points(lid.id)).toBe(0);
  });

  it("원래 구매한 상품으로 되돌리면 다시 구매 인증 후기가 되고, 적립금은 한 번만 남는다", async () => {
    expect((await patch(orderedId, { productId: pan.id })).status).toBe(200);
    // 원래 상품 아래에서는 산 옵션 이름이 다시 보인다
    expect((await listProductReviews(pan.id, { page: 1 })).reviews.find((r) => r.id === orderedId)?.optionName).toBe("24cm");
    const row = await rowOf(orderedId);
    expect(row).toMatchObject({ productId: pan.id, movedFromProductId: null });
    expect(isVerifiedReview(row)).toBe(true);
    expect(await reviewSummary(pan.id)).toMatchObject({ count: 2, rated: 2, avg: 1.5, moved: { count: 0 } });
    expect((await listProductReviews(pan.id, { page: 1 })).reviews.every((r) => !r.moved)).toBe(true);
    expect(await points(pan.id)).toBe(bonus);
    expect(await points(pot.id)).toBe(0);
    expect(await points(lid.id)).toBe(0);
    const logs = await db.select().from(adminLogs).where(and(eq(adminLogs.action, "review.move"), eq(adminLogs.target, `review:${orderedId}`)));
    expect(logs.map((l) => (l.detail as { movedFromProductId: number | null }).movedFromProductId).sort()).toEqual([pan.id, pan.id, null].sort());
  });

  it("주문 상품이 없는 구매 후기는 처음 옮기기 전의 상품이 원래 상품이다", async () => {
    await updateReview(admin.id, looseId, { productId: pot.id });
    expect(await rowOf(looseId)).toMatchObject({ productId: pot.id, movedFromProductId: pan.id });
    await updateReview(admin.id, looseId, { productId: lid.id });
    expect(await rowOf(looseId)).toMatchObject({ productId: lid.id, movedFromProductId: pan.id });
    await updateReview(admin.id, looseId, { productId: pan.id });
    expect(await rowOf(looseId)).toMatchObject({ productId: pan.id, movedFromProductId: null });
  });

  it("DB 제약: 가져온 후기나 지금 상품과 같은 값에는 옮겨진 표시를 넣지 못한다", async () => {
    await expect(db.insert(reviews).values({ productId: pot.id, authorName: "이전고객", rating: 5, content: "가져온 후기", source: "imported", externalId: "import:moved-1", movedFromProductId: pan.id })).rejects.toThrow();
    await expect(db.update(reviews).set({ movedFromProductId: pan.id }).where(eq(reviews.id, looseId))).rejects.toThrow();
  });
});

describe("사진 없는 후기에 상품 사진을 대신 쓰지 않는다", () => {
  const card = (images: string[]): ReviewCard => ({
    id: 1,
    rating: 5,
    content: "글만 있는 후기",
    images,
    author: "박**",
    optionName: "기본",
    createdAt: "2026-03-02T01:00:00.000Z",
    source: "purchase",
    moved: false,
    product: { id: 9, name: "데일리 머그컵", kind: "general", price: 12000, imageUrl: PRODUCT_IMG, tone: "#eee" },
  });

  it("사진 칸: 후기 사진이 없으면 글을 담고, 상품 사진은 쓰지 않는다", () => {
    const html = renderToStaticMarkup(createElement(ReviewTile, { review: card([]), sizes: "50vw" }));
    expect(html).not.toContain("<img");
    expect(html).not.toContain("product-0000000000000001");
    expect(html).toContain("글만 있는 후기");
    const withPhoto = renderToStaticMarkup(createElement(ReviewTile, { review: card(["/uploads/review-000000000000001s.webp", "/uploads/review-000000000000002s.webp"]), sizes: "50vw" }));
    expect(withPhoto).toContain("review-000000000000001");
    expect(withPhoto).toContain("+1");
  });

  it("카드: 가져온 후기에만 '이전 쇼핑몰 후기' 표시가 붙는다", () => {
    expect(renderToStaticMarkup(createElement(ReviewCardView, { review: { ...card([]), source: "imported" } }))).toContain("이전 쇼핑몰 후기");
    expect(renderToStaticMarkup(createElement(ReviewCardView, { review: card([]) }))).not.toContain("이전 쇼핑몰 후기");
  });

  it("전체보기 목록의 사진 없는 후기는 images 가 빈 배열 그대로다", async () => {
    const all = await listAllReviews({});
    const noPhoto = all.reviews.find((r) => r.content === "무난해요");
    expect(noPhoto?.images).toEqual([]);
    expect((await listAllReviews({ photo: true })).reviews.every((r) => r.images.length > 0)).toBe(true);
  });
});

describe("관리자 목록", () => {
  it("후기 목록: 상품 사진과 출처·묶음 필터", async () => {
    const all = await listAdminReviews(filter());
    expect(all.cards[0].productImage).toBe(PRODUCT_IMG);
    const imported = await listAdminReviews(filter({ source: "imported" }));
    expect(imported.cards.every((c) => c.source === "imported")).toBe(true);
    expect(imported.total).toBeLessThan(all.total);
    expect((await listAdminReviews(filter({ batch: newReviewImportBatchId() }))).total).toBe(0);
  });

  it("상품문의 목록에 상품 사진이 함께 온다", async () => {
    await db.insert(productQuestions).values({ productId: mug.id, customerId, authorName: "박구매", title: "재입고", content: "언제 들어오나요?" });
    const { rows } = await listAdminQuestions({});
    expect(rows[0]).toMatchObject({ productName: "데일리 머그컵", productImage: PRODUCT_IMG });
  });
});

describe("카드형 관리자 목록: 고정, 탭, 선택 처리, 사진 정리", () => {
  const json = (body: unknown) => ({ method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  const patch = async (id: number, body: unknown) => patchReview(new NextRequest(`http://localhost/api/admin/reviews/${id}`, json(body)), { params: Promise.resolve({ id: String(id) }) } as never);
  const bulk = async (body: unknown) => bulkReviews(new NextRequest("http://localhost/api/admin/reviews/bulk", { ...json(body), method: "POST" }));
  const at = (day: number) => new Date(`2026-05-${String(day).padStart(2, "0")}T03:00:00.000Z`);
  let tray: typeof products.$inferSelect;
  let memberId = 0;
  /** 작성일 순서: old < mid < photo < fresh */
  let ids: { old: number; mid: number; photo: number; fresh: number };

  beforeAll(async () => {
    [tray] = await db.insert(products).values({ name: "원목 쟁반", code: "C-3001", price: 20000, status: "active", categoryId: "test", imageUrl: PRODUCT_IMG }).returning();
    const [c] = await db
      .insert(customers)
      .values({ email: "tray@example.test", passwordHash: "x", name: "한쟁반", phone: "01055556666", termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
      .returning();
    memberId = c.id;
    const rows = await db
      .insert(reviews)
      .values([
        { productId: tray.id, authorName: "가손님", rating: 5, content: "쟁반 오래된 후기", createdAt: at(1) },
        { productId: tray.id, authorName: "나손님", rating: 4, content: "쟁반 중간 후기", createdAt: at(2) },
        { productId: tray.id, customerId: memberId, authorName: "한쟁반", rating: 5, content: "쟁반 사진 후기", images: ["/uploads/review-000000000000021s.webp"], status: "hidden", createdAt: at(3) },
        { productId: tray.id, authorName: "다손님", rating: 5, content: "쟁반 최신 후기", createdAt: at(4) },
      ])
      .returning();
    ids = { old: rows[0].id, mid: rows[1].id, photo: rows[2].id, fresh: rows[3].id };
  });

  const productOrder = async () => (await listProductReviews(tray.id, { page: 1 })).reviews.map((r) => r.id);

  it("고정: 최상단 고정 → 베스트 → 최신 → 최하단 배치 순서로 상품 페이지에 나온다", async () => {
    expect(await productOrder()).toEqual([ids.fresh, ids.mid, ids.old]);
    const res = await patch(ids.old, { pin: 1 });
    expect(res.status).toBe(200);
    // 응답의 카드로 화면을 바꾼다
    expect((await res.json()).card).toMatchObject({ id: ids.old, pin: 1, productCode: "C-3001", maskedName: "가**" });
    expect((await patch(ids.fresh, { pin: -1 })).status).toBe(200);
    expect((await patch(ids.mid, { best: true })).status).toBe(200);
    expect(await productOrder()).toEqual([ids.old, ids.mid, ids.fresh]);
    // 별점순을 고르면 고정과 상관없이 고른 정렬 그대로
    expect((await listProductReviews(tray.id, { page: 1, sort: "low" })).reviews[0].id).toBe(ids.mid);
    const [log] = await db.select().from(adminLogs).where(and(eq(adminLogs.action, "review.pin"), eq(adminLogs.target, `review:${ids.old}`)));
    expect(log.detail).toMatchObject({ pin: 1 });
  });

  it("고정 값은 -1·0·1 만 받는다 (API 와 DB 제약)", async () => {
    for (const pin of [2, -2, "1", 0.5, null]) expect((await patch(ids.mid, { pin })).status, String(pin)).toBe(400);
    await expect(db.update(reviews).set({ pin: 2 }).where(eq(reviews.id, ids.mid))).rejects.toThrow();
    expect((await db.select().from(reviews).where(eq(reviews.id, ids.mid)))[0].pin).toBe(0);
  });

  it("여러 상품이 섞이는 목록(전체보기·메인)은 최하단 배치만 뒤로 보내고, 최상단 고정은 당기지 않는다", async () => {
    const all = (await listAllReviews({})).reviews.map((r) => r.id);
    expect(all.at(-1)).toBe(ids.fresh);
    // 최상단 고정(old)은 베스트(mid)보다 앞에 오지 않는다
    expect(all.indexOf(ids.mid)).toBeLessThan(all.indexOf(ids.old));
    const home = (await listHomeReviews()).map((r) => r.id);
    expect(home.at(-1)).toBe(ids.fresh);
  });

  it("사진 후기 줄도 고정 → 베스트 → 최신 순서다", async () => {
    await db.update(reviews).set({ status: "visible" }).where(eq(reviews.id, ids.photo));
    const [extra] = await db
      .insert(reviews)
      .values({ productId: tray.id, authorName: "라손님", rating: 3, content: "쟁반 사진 후기 둘", images: ["/uploads/review-000000000000022s.webp"], pin: 1, createdAt: at(1) })
      .returning();
    expect((await listProductReviewStrip(tray.id)).reviews.map((r) => r.id)).toEqual([extra.id, ids.photo]);
    await db.delete(reviews).where(eq(reviews.id, extra.id));
    await db.update(reviews).set({ status: "hidden" }).where(eq(reviews.id, ids.photo));
  });

  it("목록: 탭별 개수는 탭을 뺀 조건으로 세고, 고정·작성 기록·정렬로 거른다", async () => {
    const base = filter({ q: "쟁반" });
    const all = await listAdminReviews(base);
    expect(all.counts).toEqual({ all: 4, photo: 1, text: 3 });
    expect(all.total).toBe(4);
    expect(all.cards.map((c) => c.id)).toEqual([ids.fresh, ids.photo, ids.mid, ids.old]);
    const photo = await listAdminReviews({ ...base, tab: "photo" });
    expect(photo.counts).toEqual(all.counts);
    expect([photo.total, photo.cards.map((c) => c.id)]).toEqual([1, [ids.photo]]);
    expect((await listAdminReviews({ ...base, tab: "text" })).total).toBe(3);
    expect((await listAdminReviews({ ...base, pin: "top" })).cards.map((c) => c.id)).toEqual([ids.old]);
    expect((await listAdminReviews({ ...base, pin: "bottom" })).cards.map((c) => c.id)).toEqual([ids.fresh]);
    expect((await listAdminReviews({ ...base, sort: "old" })).cards[0].id).toBe(ids.old);
    expect((await listAdminReviews({ ...base, sort: "low" })).cards[0].id).toBe(ids.mid);
    expect((await listAdminReviews(filter({ customer: memberId }))).cards.map((c) => c.id)).toEqual([ids.photo]);
    expect((await listAdminReviews(filter({ author: "가손님" }))).cards.map((c) => c.id)).toEqual([ids.old]);
    // 비회원 이름으로 거르면 같은 이름의 회원 후기는 나오지 않는다
    expect((await listAdminReviews(filter({ author: "한쟁반" }))).total).toBe(0);
  });

  it("회원 이메일은 회원 메뉴를 볼 수 있는 관리자에게만 내보내고, 이메일로 찾는 것도 막는다", async () => {
    const [seen] = await getAdminReviewCards([ids.photo]);
    expect(seen).toMatchObject({ customerId: memberId, memberLogin: "tray@example.test", memberWithdrawn: false });
    const [masked] = await getAdminReviewCards([ids.photo], { member: false });
    expect(masked.memberLogin).toBeNull();
    expect((await listAdminReviews(filter({ field: "member", q: "tray@example" }))).cards.map((c) => c.id)).toEqual([ids.photo]);
    expect((await listAdminReviews(filter({ field: "member", q: "tray@example" }), { member: false })).total).toBe(0);
    expect((await listAdminReviews(filter({ q: "tray@example" }), { member: false })).total).toBe(0);
  });

  it("답글은 태그를 뺀 글로 저장하고, 2,000자를 넘으면 받지 않는다", async () => {
    expect((await patch(ids.mid, { reply: " <b>감사합니다</b>\r\n또 오세요 " })).status).toBe(200);
    expect((await db.select().from(reviews).where(eq(reviews.id, ids.mid)))[0].adminReply).toBe("감사합니다\n또 오세요");
    expect((await patch(ids.mid, { reply: "가".repeat(2001) })).status).toBe(400);
    expect((await patch(ids.mid, { reply: "가".repeat(2000) })).status).toBe(200);
    // 태그만 있으면 빈 답글 = 삭제
    expect((await patch(ids.mid, { reply: "<p></p>" })).status).toBe(200);
    expect((await db.select().from(reviews).where(eq(reviews.id, ids.mid)))[0]).toMatchObject({ adminReply: null, repliedAt: null });
  });

  it("선택 처리: 이미 그 상태인 후기는 세지 않고, 바뀐 카드와 적립금을 돌려준다", async () => {
    // 숨김 1건(회원 사진 후기) + 이미 노출 중 2건
    const show = await bulk({ ids: [ids.photo, ids.old, ids.mid, ids.photo], action: "show" });
    expect(show.status).toBe(200);
    const shown = await show.json();
    expect(shown.n).toBe(1);
    expect(shown.cards).toHaveLength(3);
    const card = shown.cards.find((c: { id: number }) => c.id === ids.photo);
    expect(card).toMatchObject({ status: "visible", pointProductId: tray.id });
    expect(card.points).toBeGreaterThan(0);
    expect(await bulkUpdateReviews([ids.photo, ids.old], { status: "visible" })).toBe(0);
    expect(await bulkUpdateReviews([ids.mid, ids.old], { best: true })).toBe(1);

    expect((await bulk({ ids: Array.from({ length: 501 }, (_, i) => i + 1), action: "hide" })).status).toBe(400);
    expect((await bulk({ ids: [], action: "hide" })).status).toBe(400);
  });

  it("삭제는 휴지통으로: 목록·카드에서 빠지고 적립금이 회수된 값이 함께 온다", async () => {
    const res = await bulk({ ids: [ids.photo, 99_999_999], action: "delete" });
    const body = await res.json();
    expect(body).toMatchObject({ n: 1, deleted: [ids.photo], points: [{ customerId: memberId, productId: tray.id, points: 0 }] });
    expect(await getAdminReviewCards([ids.photo])).toEqual([]);
    expect((await listAdminReviews(filter({ q: "쟁반" }))).counts).toEqual({ all: 3, photo: 0, text: 3 });
    const [row] = await db.select().from(reviews).where(eq(reviews.id, ids.photo));
    expect(row.deletedAt).not.toBeNull();
    // 휴지통에 있는 후기는 다시 넣어도 세지 않는다
    expect(await deleteReviews([ids.photo])).toMatchObject({ n: 0, ids: [], pairs: [] });
  });

  it("휴지통에서 완전히 지우면 올린 사진 파일(큰 사진과 작은 크기)도 지운다. 다른 후기가 쓰는 사진과 바깥 주소는 그대로", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "review-photos-"));
    const before = process.env.UPLOAD_DIR;
    process.env.UPLOAD_DIR = dir;
    try {
      const own = "abc123-00000000000000a1s";
      const shared = "abc123-00000000000000a2s";
      const moving = "abc123-00000000000000a3a";
      const files = [`${own}.webp`, `${own}-w400.webp`, `${own}-w800.webp`, `${shared}.webp`, `${shared}-w400.webp`, `${moving}.gif`, `${moving}-w400.webp`, `${moving}-w800.webp`, `${moving}-m640.webp`];
      for (const f of files) await writeFile(path.join(dir, f), "x");
      const [gone, kept] = await db
        .insert(reviews)
        .values([
          { productId: tray.id, authorName: "마손님", rating: 5, content: "지울 후기", images: [`/uploads/${own}.webp`, `/uploads/${shared}.webp`, `/uploads/${moving}.gif`, "https://img.example.test/a.jpg", "/uploads/../secret.webp"] },
          { productId: tray.id, authorName: "바손님", rating: 5, content: "남는 후기", images: [`/uploads/${shared}.webp`] },
        ])
        .returning();
      // 휴지통에 없는 후기는 완전 삭제 대상이 아니다
      expect(await purgeReviews([gone.id])).toBe(0);
      expect(await readdir(dir)).toHaveLength(files.length);
      await deleteReviews([gone.id]);
      // 휴지통에 넣기만 해서는 사진을 지우지 않는다 (복구할 수 있다)
      expect(await readdir(dir)).toHaveLength(files.length);
      expect(await purgeReviews([gone.id])).toBe(1);
      expect((await readdir(dir)).sort()).toEqual([`${shared}-w400.webp`, `${shared}.webp`]);
      await db.delete(reviews).where(eq(reviews.id, kept.id));
    } finally {
      if (before === undefined) delete process.env.UPLOAD_DIR;
      else process.env.UPLOAD_DIR = before;
    }
  });
});

describe("1:1 문의 유형은 설정을 따른다", () => {
  const me = () => ({ id: customerId }) as never;
  it("설정에 있는 유형만 받는다", async () => {
    await expect(createInquiry(me(), { type: "결제 문의", orderNo: "", title: "제목입니다", content: "내용입니다 다섯자", images: [] })).rejects.toMatchObject({ status: 400 });
    const r = await createInquiry(me(), { type: "기타", orderNo: "", title: "제목입니다", content: "내용입니다 다섯자", images: [] });
    expect(r.id).toBeGreaterThan(0);
  });
});

describe("순수 함수", () => {
  it("summarizeReviews: 구매 후기가 없으면 평균은 0 이고 가져온 후기만 따로 센다", () => {
    expect(summarizeReviews([{ rating: 5, source: "imported", verified: false, n: 3, photo: 1 }])).toEqual({ count: 3, photoCount: 1, avg: 0, dist: [0, 0, 0, 0, 0], rated: 0, imported: { count: 3, avg: 5 }, moved: { count: 0 } });
    expect(summarizeReviews([])).toMatchObject({ count: 0, avg: 0, rated: 0 });
    expect(summarizeReviews([{ rating: 4, source: "purchase", verified: true, n: 1, photo: 0 }, { rating: 5, source: "purchase", verified: true, n: 2, photo: 2 }]).avg).toBe(4.7);
    // 옮겨진 구매 후기(verified 아님)는 평균·분포에 넣지 않고 개수만 따로 센다
    expect(summarizeReviews([{ rating: 5, source: "purchase", verified: true, n: 1, photo: 0 }, { rating: 1, source: "purchase", verified: false, n: 4, photo: 2 }])).toEqual({ count: 5, photoCount: 2, avg: 5, dist: [0, 0, 0, 0, 1], rated: 1, imported: { count: 0, avg: 0 }, moved: { count: 4 } });
  });

  it("isVerifiedReview: 구매 후기이고 옮겨지지 않은 것만 구매 인증 후기", () => {
    expect(isVerifiedReview({ source: "purchase", movedFromProductId: null })).toBe(true);
    expect(isVerifiedReview({ source: "purchase", movedFromProductId: 7 })).toBe(false);
    expect(isVerifiedReview({ source: "imported", movedFromProductId: null })).toBe(false);
  });

  it("parseReviewDate: 여러 형식, 엑셀 날짜 숫자, 앞날·엉뚱한 값은 거절", () => {
    const now = Date.parse("2026-12-15T00:00:00+09:00");
    expect(parseReviewDate("", now)).toBeNull();
    expect(parseReviewDate("2026-11-03 14:20:00", now)?.toISOString()).toBe("2026-11-03T05:20:00.000Z");
    expect(parseReviewDate("2026.11.3 오후 2:20", now)?.toISOString()).toBe("2026-11-03T05:20:00.000Z");
    expect(parseReviewDate("2026년 11월 3일", now)?.toISOString()).toBe("2026-11-02T15:00:00.000Z");
    expect(parseReviewDate("46329", now)?.toISOString()).toBe("2026-11-02T15:00:00.000Z");
    expect(parseReviewDate("2027-01-01", now)).toBeUndefined();
    expect(parseReviewDate("어제", now)).toBeUndefined();
    expect(parseReviewDate("1999-01-01", now)).toBeUndefined();
  });

  it("parseRating: 숫자·별 문자, 비었거나 범위를 벗어나면 null (임의로 채우지 않는다)", () => {
    expect(parseRating("5")).toBe(5);
    expect(parseRating("4.5점")).toBe(5);
    expect(parseRating("★★★☆☆")).toBe(3);
    expect(parseRating("")).toBeNull();
    expect(parseRating("0")).toBeNull();
    expect(parseRating("50")).toBeNull();
    expect(parseRating("좋아요")).toBeNull();
  });

  it("mapReviewColumns: 양식 이름과 다른 이름, 열 순서 무관", () => {
    const m = mapReviewColumns(["내용", "별점", "상품번호", " 작성자 ", "사진1", "옵션"]);
    expect(m).toMatchObject({ content: 0, rating: 1, productCode: 2, name: 3, photo1: 4, option: 5, no: -1, productName: -1 });
    expect(mapReviewColumns(["리뷰내용", "리뷰평점", "상품코드"])).toMatchObject({ content: 0, rating: 1, productCode: 2 });
  });

  it("빈 양식을 그대로 올리면 예시 한 줄이 읽힌다", async () => {
    const p = await previewReviewImport(reviewImportTemplate());
    expect(p).toMatchObject({ total: 1, ready: 1, issueCount: 0 });
    expect(p.sample[0]).toMatchObject({ productName: "데일리 머그컵", rating: 5, photos: 1 });
  });

  it("묶음 번호: 만든 번호는 형식에 맞고 시각을 되읽을 수 있다", () => {
    const at = new Date("2026-12-15T05:30:22Z");
    const id = newReviewImportBatchId(at);
    expect(id).toMatch(/^20261215-143022-[a-f0-9]{6}$/);
    expect(reviewImportBatchTime(id)?.toISOString()).toBe("2026-12-15T05:30:22.000Z");
    expect(isReviewImportBatchId("20261215-143022-zzzzzz")).toBe(false);
    expect(reviewImportBatchTime("nope")).toBeNull();
  });

  it("isPublicHost: 서버 안쪽 주소로는 사진을 받으러 가지 않는다", async () => {
    for (const host of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.0.1", "[::1]", "::ffff:127.0.0.1", "0.0.0.0"]) expect(await isPublicHost(host), host).toBe(false);
    expect(await isPublicHost("93.184.216.34")).toBe(true);
  });

  it("splitLinks: https 와 사이트 안 주소만 링크가 된다", () => {
    expect(splitLinks("보기: https://example.com/a. 끝")).toEqual(["보기: ", { label: "https://example.com/a", href: "https://example.com/a" }, ". 끝"]);
    expect(splitLinks("[상품 보기](/category/sale) 그리고 [채팅](https://example.com/chat)")).toEqual([{ label: "상품 보기", href: "/category/sale" }, " 그리고 ", { label: "채팅", href: "https://example.com/chat" }]);
    for (const bad of ["[눌러](javascript:alert(1))", "[눌러](//evil.example/x)", "http://example.com", "[x](data:text/html,1)"]) expect(splitLinks(bad).every((p) => typeof p === "string"), bad).toBe(true);
  });

  it("replyLabelOf: 비워 두면 '판매자 답변'", () => {
    expect(replyLabelOf({ replyLabel: "" })).toBe(DEFAULT_REPLY_LABEL);
    expect(replyLabelOf({ replyLabel: "  " })).toBe("판매자 답변");
    expect(replyLabelOf({ replyLabel: "고객센터 답변" })).toBe("고객센터 답변");
    expect(replyLabelOf(undefined)).toBe("판매자 답변");
  });
});
