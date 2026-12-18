// 운송장 묶음과 배송조회 주소 (DB 없이 계산만)
import { describe, expect, it } from "vitest";
import { carrierOf, CARRIERS, trackUrlFor } from "./settings";
import { itemLabel, shipmentsOf } from "./shipments";

const item = (id: number, status: string, tracking?: [string, string, string]) => ({
  id,
  productName: `상품${id}`,
  optionName: id % 2 ? "M" : "",
  quantity: id,
  status,
  carrier: tracking?.[0] ?? null,
  trackingNo: tracking?.[1] ?? null,
  shippedAt: tracking ? new Date(tracking[2]) : null,
});
const noTracking = { carrier: null, trackingNo: null, shippedAt: null };

describe("trackUrlFor", () => {
  it("송장번호의 하이픈·공백은 조회 주소에서 뺀다", () => {
    expect(trackUrlFor("롯데", "4040-5050-6060")).toBe("https://www.lotteglogis.com/home/reservation/tracking/linkView?InvNo=404050506060");
    expect(trackUrlFor("CJ대한통운", " 1234 5678 9012 ")).toMatch(/wblNo=123456789012$/);
  });

  it("택배사 이름은 띄어쓰기·대소문자·'택배' 붙임을 가리지 않는다", () => {
    for (const name of ["CJ대한통운", "cj 대한통운", "CJ대한통운택배", "대한통운", "cj"]) expect(carrierOf(name)?.name).toBe("CJ대한통운");
    expect(carrierOf("한진택배")?.name).toBe("한진");
    expect(carrierOf("롯데 택배")?.name).toBe("롯데");
    expect(carrierOf("우체국택배")?.name).toBe("우체국");
    expect(carrierOf("fedex")?.name).toBe("FedEx");
    expect(trackUrlFor("한진택배", "123456789012")).toContain("wblnumText2=123456789012");
  });

  it("모르는 택배사·빈 송장번호·조회 주소가 없는 택배사는 null", () => {
    expect(trackUrlFor("없는택배", "123456")).toBeNull();
    expect(trackUrlFor("CJ대한통운", "")).toBeNull();
    expect(trackUrlFor("CJ대한통운", "---")).toBeNull();
    expect(trackUrlFor(null, "123456")).toBeNull();
    expect(trackUrlFor("자체배송", "123456")).toBeNull();
    expect(carrierOf("")).toBeUndefined();
    expect(carrierOf("택배")).toBeUndefined();
  });

  it("조회 주소는 모두 https 이고 끝에 번호를 붙이는 모양이다", () => {
    for (const c of CARRIERS) if (c.trackUrl) expect(c.trackUrl).toMatch(/^https:\/\/[^\s]+[=/]$/);
    expect(new Set(CARRIERS.map((c) => c.name)).size).toBe(CARRIERS.length);
  });
});

describe("shipmentsOf", () => {
  it("운송장별로 묶고 먼저 나간 순서로 돌려준다", () => {
    const items = [
      item(1, "shipped", ["한진", "B-2", "2026-12-02T00:00:00Z"]),
      item(2, "delivered", ["CJ대한통운", "A-1", "2026-12-01T00:00:00Z"]),
      item(3, "shipped", ["한진", "B-2", "2026-12-02T00:00:00Z"]),
      item(4, "preparing"),
      item(5, "cancelled"),
    ];
    const { shipments, partial } = shipmentsOf({ carrier: "한진", trackingNo: "B-2", shippedAt: new Date() }, items);
    expect(partial).toBe(true);
    expect(shipments.map((s) => [s.carrier, s.trackingNo, s.delivered, s.itemIds])).toEqual([
      ["CJ대한통운", "A-1", true, [2]],
      ["한진", "B-2", false, [1, 3]],
    ]);
    expect(shipments[1].items).toEqual(["상품1 (M) 1개", "상품3 (M) 3개"]);
    expect(shipments[1].trackUrl).toMatch(/wblnumText2=B2$/);
  });

  it("남은 상품이 없으면 부분 출고가 아니다 (취소 상품은 세지 않는다)", () => {
    const items = [item(1, "shipped", ["한진", "B-2", "2026-12-02T00:00:00Z"]), item(2, "cancelled")];
    expect(shipmentsOf(noTracking, items).partial).toBe(false);
    expect(shipmentsOf(noTracking, [item(1, "paid"), item(2, "preparing")])).toEqual({ shipments: [], partial: false });
  });

  it("상품에 운송장이 없는 예전 주문은 주문의 운송장 하나로 보여 준다", () => {
    const { shipments, partial } = shipmentsOf({ carrier: "우체국", trackingNo: "6012345678901", shippedAt: new Date("2026-11-01T00:00:00Z") }, [item(1, "shipped"), item(2, "shipped")]);
    expect(partial).toBe(false);
    expect(shipments).toHaveLength(1);
    expect(shipments[0]).toMatchObject({ carrier: "우체국", trackingNo: "6012345678901", itemIds: [] });
  });

  it("상품 이름과 옵션 이름이 같으면 한 번만 적는다", () => {
    expect(itemLabel({ productName: "양말", optionName: "양말", quantity: 2 })).toBe("양말 2개");
    expect(itemLabel({ productName: "양말", optionName: "", quantity: 1 })).toBe("양말 1개");
  });
});
