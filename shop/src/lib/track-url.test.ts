import { describe, expect, it } from "vitest";
import { carrierOf, CARRIERS, trackUrlFor, trackUrlOf } from "./track-url";

describe("trackUrlOf", () => {
  const base = "https://example.com/track?no=";

  it("하이픈·공백이 든 운송장번호는 글자·숫자만 조회 주소에 붙인다", () => {
    expect(trackUrlOf(base, "1234-5678-9012")).toBe(`${base}123456789012`);
    expect(trackUrlOf(base, " 1234 5678-9012 ")).toBe(`${base}123456789012`);
    expect(trackUrlOf(base, "ab-12_cd")).toBe(`${base}ab12cd`);
  });

  it("조회 주소가 없거나 번호가 비면 null", () => {
    expect(trackUrlOf("", "123456")).toBeNull();
    expect(trackUrlOf(undefined, "123456")).toBeNull();
    expect(trackUrlOf(base, "---")).toBeNull();
    expect(trackUrlOf(base, null)).toBeNull();
  });
});

// 관리자 주문 목록(브라우저)의 운송장 링크와 서버(메일·고객 주문 상세)가 이 함수 하나를 같이 쓴다
describe("trackUrlFor · 택배사 다른 표기", () => {
  it("다른 표기로 저장된 택배사도 같은 조회 주소를 찾는다", () => {
    const cj = CARRIERS.find((c) => c.name === "CJ대한통운")!.trackUrl;
    for (const name of ["CJ대한통운", "cj", "CJ 대한통운 택배", "대한통운", "CJGLS"]) expect(trackUrlFor(name, "1234-5678-9012")).toBe(`${cj}123456789012`);
    expect(carrierOf("한진택배")?.name).toBe("한진");
    expect(carrierOf("롯데글로벌로지스")?.name).toBe("롯데");
    expect(carrierOf("우체국 소포")?.name).toBe("우체국");
    expect(carrierOf("페덱스")?.name).toBe("FedEx");
  });

  it("모르는 택배사·조회 주소가 없는 택배사·빈 번호는 링크를 만들지 않는다", () => {
    expect(trackUrlFor("없는택배", "123456")).toBeNull();
    expect(trackUrlFor("자체배송", "123456")).toBeNull();
    expect(trackUrlFor("택배", "123456")).toBeNull();
    expect(trackUrlFor(null, "123456")).toBeNull();
    expect(trackUrlFor("한진", "")).toBeNull();
  });
});
