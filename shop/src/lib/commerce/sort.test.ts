import { describe, expect, it } from "vitest";
import { soldOutLast } from "./sort";

type P = { id: string; soldOut?: boolean };
const p = (id: number, soldOut = false): P => ({ id: String(id), soldOut });
const ids = (list: P[]) => list.map((x) => Number(x.id));

describe("soldOutLast", () => {
  it("품절만 맨 뒤로, 판매 중끼리·품절끼리는 받은 순서 그대로", () => {
    expect(ids(soldOutLast([p(1), p(2, true), p(3), p(4, true), p(5)]))).toEqual([1, 3, 5, 2, 4]);
    // 품절이 없거나 모두 품절이면 그대로
    expect(ids(soldOutLast([p(3), p(1)]))).toEqual([3, 1]);
    expect(ids(soldOutLast([p(3, true), p(1, true)]))).toEqual([3, 1]);
    expect(soldOutLast([])).toEqual([]);
    // soldOut 이 없으면(undefined) 판매 중으로 본다
    expect(ids(soldOutLast([{ id: "9" }, p(8, true), { id: "7" }]))).toEqual([9, 7, 8]);
  });

  it("받은 배열은 바꾸지 않는다", () => {
    const list = [p(1, true), p(2)];
    const copy = [...list];
    soldOutLast(list);
    expect(list).toEqual(copy);
  });
});
