// 관리자 주문 목록의 일괄 처리 계획: 확인창에 보여 줄 건수·대상·제외 사유와 서버에 보낼 값.
import { describe, expect, it } from "vitest";
import { canBulk, isPartial, outcomeText, planBulk, sentGroups, type BoardItem, type BoardRowLike, type ShipDraft } from "./admin-order-board";

let seq = 0;
const item = (status: string, over: Partial<BoardItem> = {}): BoardItem => ({
  id: ++seq,
  name: `상품${seq}`,
  option: "FREE",
  qty: 1,
  status,
  image: null,
  carrier: null,
  trackingNo: null,
  shippedAt: null,
  ...over,
});
const row = (orderNo: string, status: BoardRowLike["status"], items: BoardItem[], over: Partial<BoardRowLike> = {}): BoardRowLike => ({
  orderNo,
  status,
  ordererName: "홍길동",
  total: 30000,
  misu: status === "pending_payment" ? 30000 : 0,
  items,
  ...over,
});
const drafts = (m: Record<string, Partial<ShipDraft>>) => (r: BoardRowLike) => ({ carrier: "CJ대한통운", trackingNo: "", shippedAt: "", ...m[r.orderNo] });
const ok = (p: ReturnType<typeof planBulk>) => {
  if ("error" in p) throw new Error(p.error);
  return p;
};

describe("canBulk · 서버 BULK_FROM 과 같은 표", () => {
  it("입금·취소는 입금 전 주문만, 준비는 입금 주문만", () => {
    const pending = row("A", "pending_payment", [item("pending_payment")]);
    const paid = row("B", "paid", [item("paid")]);
    expect(canBulk("paid", pending)).toBe(true);
    expect(canBulk("cancelled", pending)).toBe(true);
    expect(canBulk("paid", paid)).toBe(false);
    expect(canBulk("preparing", paid)).toBe(true);
    expect(canBulk("preparing", row("C", "preparing", [item("preparing")]))).toBe(false);
  });

  it("완료는 배송 주문, 또는 이미 나간 상품이 있는 입금·준비 주문", () => {
    expect(canBulk("delivered", row("A", "shipped", [item("shipped")]))).toBe(true);
    expect(canBulk("delivered", row("B", "preparing", [item("shipped"), item("preparing")]))).toBe(true);
    expect(canBulk("delivered", row("C", "preparing", [item("preparing")]))).toBe(false);
    // 나간 상품이 이미 완료면 더 완료할 것이 없다
    expect(canBulk("delivered", row("D", "preparing", [item("delivered"), item("preparing")]))).toBe(false);
  });
});

describe("부분 출고 표시", () => {
  it("일부만 나간 주문을 알아보고 운송장별로 묶는다", () => {
    const r = row("A", "preparing", [
      item("shipped", { carrier: "CJ대한통운", trackingNo: "1111", name: "티셔츠" }),
      item("delivered", { carrier: "CJ대한통운", trackingNo: "1111", name: "양말" }),
      item("shipped", { carrier: "한진택배", trackingNo: "2222", name: "바지" }),
      item("preparing"),
    ]);
    expect(isPartial(r)).toBe(true);
    const g = sentGroups(r.items);
    expect(g.map((x) => [x.carrier, x.trackingNo, x.names, x.delivered])).toEqual([
      ["CJ대한통운", "1111", ["티셔츠", "양말"], false],
      ["한진택배", "2222", ["바지"], false],
    ]);
    expect(isPartial(row("B", "shipped", [item("shipped"), item("cancelled")]))).toBe(false);
  });
});

describe("planBulk", () => {
  it("아무것도 고르지 않으면 계획 대신 안내를 돌려준다", () => {
    expect(planBulk({ to: "paid", rows: [row("A", "pending_payment", [item("pending_payment")])], selected: [] })).toEqual({ error: "처리할 주문을 하나 이상 선택하세요." });
  });

  it("입금 → 준비: 건수와 입금 확인 금액 합계, 처리할 수 없는 주문은 제외 사유와 함께 뺀다", () => {
    const rows = [
      row("A", "pending_payment", [item("pending_payment")], { misu: 30000 }),
      row("B", "pending_payment", [item("pending_payment")], { misu: 12000 }),
      row("C", "paid", [item("paid")]),
    ];
    const p = ok(planBulk({ to: "paid", rows, selected: ["C", "B", "A", "없는주문"], thenPrepare: true }));
    expect(p.label).toBe("입금 → 준비");
    expect(p.targets.map((t) => t.orderNo)).toEqual(["A", "B"]); // 화면 순서
    expect(p.skipped).toEqual([{ orderNo: "C", reason: "지금 '입금' 상태라 입금 처리할 수 없습니다" }]);
    expect(p.counts).toEqual([
      { label: "처리할 주문", value: "2건" },
      { label: "입금 확인 금액 합계", value: "42,000원" },
      { label: "제외", value: "1건" },
    ]);
    expect(p.body).toEqual({ to: "paid", orderNos: ["A", "B"], thenPrepare: true, shipments: undefined });
  });

  it("thenPrepare 는 입금 처리에만 붙는다", () => {
    const rows = [row("A", "pending_payment", [item("pending_payment")])];
    expect(ok(planBulk({ to: "cancelled", rows, selected: ["A"], thenPrepare: true })).body.thenPrepare).toBe(false);
  });

  it("배송: 상품 하나만 고르면 그 상품만 보내고(부분 출고), 운송장만 넣은 줄은 체크하지 않아도 포함한다", () => {
    const a1 = item("preparing");
    const a2 = item("preparing");
    const a3 = item("preparing");
    const rows = [
      row("A", "preparing", [a1, a2, a3]),
      row("B", "paid", [item("paid")]),
      row("C", "preparing", [item("preparing")]),
    ];
    const p = ok(
      planBulk({
        to: "shipped",
        rows,
        selected: ["A"],
        shipOf: drafts({ A: { trackingNo: " 1111-2222-3333 " }, B: { trackingNo: "999999", carrier: "한진택배", shippedAt: "2026-03-02T10:30" } }),
        picked: new Set([a1.id]),
        includeTyped: true,
      }),
    );
    expect(p.targets.map((t) => t.orderNo)).toEqual(["A", "B"]);
    expect(p.body.shipments).toEqual({
      A: { carrier: "CJ대한통운", trackingNo: "1111-2222-3333", shippedAt: null, itemIds: [a1.id] },
      // datetime-local 값은 한국 시간으로 읽는다
      B: { carrier: "한진택배", trackingNo: "999999", shippedAt: "2026-03-02T01:30:00.000Z", itemIds: undefined },
    });
    expect(p.targets[0].note).toContain("고른 상품 1개만 출고 · 2개는 준비중으로 남음");
    expect(p.counts).toEqual([
      { label: "처리할 주문", value: "2건" },
      { label: "주문 전체 출고", value: "1건" },
      { label: "상품 일부만 출고", value: "1건 (상품 1개)" },
    ]);
  });

  it("배송: 남은 상품을 전부 고르면 주문 전체 출고로 보낸다 (itemIds 없음)", () => {
    const a1 = item("shipped", { trackingNo: "OLD-0001", carrier: "CJ대한통운" });
    const a2 = item("preparing");
    const rows = [row("A", "preparing", [a1, a2])];
    const p = ok(planBulk({ to: "shipped", rows, selected: ["A"], shipOf: drafts({ A: { trackingNo: "NEW-0002" } }), picked: new Set([a2.id, a1.id]) }));
    expect(p.body.shipments!.A.itemIds).toBeUndefined();
    expect(p.targets[0].note).toContain("남은 상품 1개 모두 출고");
    expect(p.counts).toEqual([{ label: "처리할 주문", value: "1건" }]);
  });

  it("배송: 운송장이 없거나 형식이 틀린 주문은 서버에 보내지 않는다", () => {
    const rows = [row("A", "preparing", [item("preparing")]), row("B", "preparing", [item("preparing")]), row("C", "preparing", [item("preparing")])];
    const p = ok(planBulk({ to: "shipped", rows, selected: ["A", "B", "C"], shipOf: drafts({ B: { trackingNo: "12" }, C: { trackingNo: "123456" } }) }));
    expect(p.body.orderNos).toEqual(["C"]);
    expect(p.skipped.map((s) => s.orderNo)).toEqual(["A", "B"]);
    expect(p.skipped[0].reason).toContain("입력하지 않았습니다");
    expect(p.skipped[1].reason).toContain("6~30자");
    // 카드의 [이 주문 배송] 버튼: 한 건뿐이면 이유를 그대로 알려 준다
    expect(planBulk({ to: "shipped", rows, selected: ["A"], shipOf: drafts({}) })).toEqual({ error: "A: 운송장번호를 입력하지 않았습니다." });
  });

  it("완료: 부분 출고 주문은 '나간 상품만 완료'로 세고, 나간 상품이 없는 주문은 뺀다", () => {
    const rows = [
      row("A", "shipped", [item("shipped")]),
      row("B", "preparing", [item("shipped"), item("preparing")]),
      row("C", "preparing", [item("preparing")]),
    ];
    const p = ok(planBulk({ to: "delivered", rows, selected: ["A", "B", "C"] }));
    expect(p.body.orderNos).toEqual(["A", "B"]);
    expect(p.counts).toEqual([
      { label: "처리할 주문", value: "2건" },
      { label: "주문 전체 완료", value: "1건" },
      { label: "나간 상품만 완료", value: "1건" },
      { label: "제외", value: "1건" },
    ]);
    expect(p.skipped).toEqual([{ orderNo: "C", reason: "아직 나간 상품이 없습니다" }]);
  });

  it("취소: 주문금액 합계와 되돌리는 방법을 알려 준다", () => {
    const rows = [row("A", "pending_payment", [item("pending_payment")], { total: 50000 }), row("B", "pending_payment", [item("pending_payment")], { total: 7000 })];
    const p = ok(planBulk({ to: "cancelled", rows, selected: ["A", "B"] }));
    expect(p.counts[1]).toEqual({ label: "취소할 주문금액 합계", value: "57,000원" });
    expect(p.notes.join(" ")).toContain("취소 철회");
  });
});

describe("outcomeText", () => {
  it("성공·실패·제외 건수를 한 줄로", () => {
    expect(outcomeText({ label: "배송", done: 3, failed: [], skipped: [] })).toBe("배송 처리 3건");
    expect(outcomeText({ label: "입금 → 준비", done: 1, failed: [{ orderNo: "A", message: "x" }], skipped: [{ orderNo: "B", reason: "y" }] })).toBe("입금 → 준비 처리 1건 · 실패 1건 · 제외 1건");
  });
});
