// 상세페이지 빌더: 미니뷰에서 끌어 옮기기 계산, 글자 박스 배경, 블록 복제
import { describe, expect, it } from "vitest";
import { detailBlock } from "./server/admin/validation";
import { dropSlot, isBox, miniMove, moveBlock, styledText, visibleBlocks, type DetailBlock } from "./detail-layout";

describe("dropSlot", () => {
  it("포인터보다 중간이 아래에 있는 첫 항목 앞, 없으면 맨 끝", () => {
    const mids = [10, 30, 50];
    expect(dropSlot(mids, 0)).toBe(0);
    expect(dropSlot(mids, 9.9)).toBe(0);
    expect(dropSlot(mids, 10)).toBe(1);
    expect(dropSlot(mids, 45)).toBe(2);
    expect(dropSlot(mids, 50)).toBe(3);
    expect(dropSlot(mids, 999)).toBe(3);
    expect(dropSlot([], 5)).toBe(0);
  });
});

describe("miniMove", () => {
  it("제자리 틈에 놓으면 옮기지 않는다", () => {
    const real = [0, 1, 2, 3];
    expect(miniMove(real, 1, 1, 4)).toBeNull();
    expect(miniMove(real, 1, 2, 4)).toBeNull();
    expect(miniMove(real, -1, 0, 4)).toBeNull();
    expect(miniMove(real, 4, 0, 4)).toBeNull();
  });

  it("뒤로 옮길 때는 빼낸 블록만큼 번호가 하나 줄어든다", () => {
    const real = [0, 1, 2, 3];
    // 0번을 2번 앞으로 → 빼낸 뒤 1번 자리
    expect(miniMove(real, 0, 2, 4)).toEqual({ from: 0, to: 1 });
    // 0번을 맨 끝으로
    expect(miniMove(real, 0, 4, 4)).toEqual({ from: 0, to: 3 });
    // 뒤에서 앞으로는 그대로
    expect(miniMove(real, 3, 0, 4)).toEqual({ from: 3, to: 0 });
    expect(miniMove(real, 3, 1, 4)).toEqual({ from: 3, to: 1 });
  });

  it("빈 블록이 숨어 있어도 미니뷰 순번을 실제 번호로 맞게 바꾼다", () => {
    // 실제 블록: A, (빈 글), B, (빈 사진 줄), C, (빈 글)  → 미니뷰: A B C
    const names = ["A", "e1", "B", "e2", "C", "e3"];
    const real = [0, 2, 4];
    const apply = (ord: number, slot: number) => {
      const mv = miniMove(real, ord, slot, names.length);
      expect(mv).not.toBeNull();
      return moveBlock(names, mv!.from, mv!.to).filter((n) => !n.startsWith("e"));
    };
    expect(apply(0, 2)).toEqual(["B", "A", "C"]); // A 를 C 앞으로
    expect(apply(0, 3)).toEqual(["B", "C", "A"]); // A 를 맨 끝으로
    expect(apply(2, 0)).toEqual(["C", "A", "B"]); // C 를 맨 앞으로
    expect(apply(2, 1)).toEqual(["A", "C", "B"]); // C 를 B 앞으로
    expect(apply(1, 3)).toEqual(["A", "C", "B"]); // B 를 맨 끝으로
    // A 를 C 앞으로: 빈 블록 e2 는 C 바로 앞에 그대로 남는다
    const mv = miniMove(real, 0, 2, names.length)!;
    expect(moveBlock(names, mv.from, mv.to)).toEqual(["e1", "B", "e2", "A", "C", "e3"]);
    // 맨 끝으로 옮기면 뒤의 빈 블록보다도 뒤
    const end = miniMove(real, 0, 3, names.length)!;
    expect(moveBlock(names, end.from, end.to)).toEqual(["e1", "B", "e2", "C", "e3", "A"]);
    // 제자리
    expect(miniMove(real, 1, 1, names.length)).toBeNull();
    expect(miniMove(real, 1, 2, names.length)).toBeNull();
  });
});

describe("moveBlock", () => {
  it("하나만 옮기고 원래 배열은 건드리지 않는다", () => {
    const src = [1, 2, 3, 4];
    expect(moveBlock(src, 0, 3)).toEqual([2, 3, 4, 1]);
    expect(moveBlock(src, 3, 0)).toEqual([4, 1, 2, 3]);
    expect(src).toEqual([1, 2, 3, 4]);
  });
});

describe("글자 박스 배경", () => {
  it("글 칸이고 배경색이 있고 배경 모양이 box 일 때만 글자 박스다", () => {
    const t = styledText("title", { text: "안녕" });
    expect(isBox(t)).toBe(false);
    expect(isBox({ ...t, bg: "000000" })).toBe(false);
    expect(isBox({ ...t, bgm: "box" })).toBe(false);
    expect(isBox({ ...t, bg: "000000", bgm: "box" })).toBe(true);
    expect(isBox({ t: "space", h: 20, bg: "000000", bgm: "box" } as unknown as DetailBlock)).toBe(false);
  });

  it("저장하고 다시 읽어도 배경 모양과 글이 남는다", () => {
    const blocks: DetailBlock[] = [
      { ...styledText("title", { text: "글자\n둘째 줄", a: "left" }), c: "ffffff", bg: "000000", bgm: "box" },
      { ...styledText("body", { text: "가로 전체" }), bg: "f3f3f3" },
    ];
    // 빌더 [적용하기] → 상품 저장(검증) → DB(JSON) → 다시 읽기
    const saved = JSON.parse(JSON.stringify(visibleBlocks(blocks).map((b) => detailBlock.parse(b)))) as DetailBlock[];
    expect(saved).toEqual(blocks);
    expect(isBox(saved[0])).toBe(true);
    expect(saved[0].t === "txt" && saved[0].text).toBe("글자\n둘째 줄");
    expect(isBox(saved[1])).toBe(false);
    expect("bgm" in saved[1]).toBe(false);
  });

  it("이 기능 전에 저장한 글 칸(bgm 없음)도 그대로 통과한다", () => {
    const old = { t: "txt", s: "body", f: "gothic", z: 17, w: 400, c: "333333", a: "center", text: "예전 글", bg: "f3f3f3" };
    expect(detailBlock.parse(old)).toEqual(old);
    expect(isBox(old as DetailBlock)).toBe(false);
  });

  it("모르는 배경 모양은 받지 않는다", () => {
    expect(detailBlock.safeParse({ ...styledText("body", { text: "x" }), bg: "000000", bgm: "circle" }).success).toBe(false);
  });
});

describe("블록 복제", () => {
  it("깊은 복사라서 복제본을 고쳐도 원본은 그대로다", () => {
    const b: DetailBlock = { t: "tbl", head: ["구분", "S"], rows: [["길이", "70"]], bg: "eeeeee" };
    const copy = structuredClone(b);
    expect(copy).toEqual(b);
    copy.rows[0][1] = "71";
    expect(b.rows[0][1]).toBe("70");
  });
});
