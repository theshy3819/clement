// 금액 표기: 빼는 금액이 0원이면 부호를 붙이지 않는다
import { describe, expect, it } from "vitest";
import { minusWon, won } from "./format";

describe("minusWon", () => {
  it("0보다 크면 앞에 빼기 부호를 붙인다", () => {
    expect(minusWon(3000)).toBe("-3,000원");
    expect(minusWon(1234567)).toBe(`-${won(1234567)}`);
  });

  it("0원은 부호 없이 보여 준다", () => {
    expect(minusWon(0)).toBe("0원");
    expect(minusWon(-0)).toBe("0원");
  });

  it("부호 글자를 바꿀 수 있다", () => {
    expect(minusWon(500, "−")).toBe("−500원");
    expect(minusWon(0, "−")).toBe("0원");
  });
});
