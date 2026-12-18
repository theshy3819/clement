import { describe, expect, it } from "vitest";
import { BADGE_ID, badgeAttr, badgeColorCss, badgeListOf, DEFAULT_BADGES, knownBadges, type BadgeDef } from "./badges";
import { companyLines, missingCompanyFields, REQUIRED_COMPANY_FIELDS, type CompanyInfo } from "./company-info";
import { HERO_ALIGNS, HERO_VALIGNS, heroTextLayout } from "./hero-text";
import { POPUP_MIN_WIDTH, POPUP_ROW, popupFitWidth } from "./popup-fit";

const EMPTY: CompanyInfo = { name: "", ceo: "", bizNo: "", mailOrderNo: "", address: "", tel: "", email: "", hours: "", privacyOfficer: "" };
const FULL: CompanyInfo = {
  name: "예시상점",
  ceo: "홍길동",
  bizNo: "000-00-00000",
  mailOrderNo: "제0000-서울-0000호",
  address: "서울시 예시구 예시로 1",
  tel: "02-000-0000",
  email: "help@example.com",
  hours: "평일 10:00-17:00",
  privacyOfficer: "홍길동",
};

describe("사업자 정보 (푸터·대시보드 경고)", () => {
  it("다 채우면 빠진 항목이 없고 푸터에 상호·대표·사업자번호·통신판매업 번호·주소·연락처가 모두 나온다", () => {
    expect(missingCompanyFields(FULL)).toEqual([]);
    const text = companyLines(FULL)
      .map((line) => line.map((i) => `${i.label} ${i.value}`).join(" · "))
      .join("\n");
    for (const v of [FULL.name, FULL.ceo, FULL.bizNo, FULL.mailOrderNo, FULL.address, FULL.tel, FULL.email]) expect(text).toContain(v);
    expect(companyLines(FULL)).toHaveLength(4);
  });

  it("비어 있으면 필수 항목 전부를 빠진 것으로 알리고 푸터 줄은 만들지 않는다", () => {
    expect(missingCompanyFields(EMPTY)).toEqual(REQUIRED_COMPANY_FIELDS.map((f) => f.label));
    expect(companyLines(EMPTY)).toEqual([]);
  });

  it("공백만 넣은 항목은 빈 것으로 보고, 채운 항목만 줄에 남긴다", () => {
    const c = { ...EMPTY, name: "예시상점", ceo: "   ", tel: " 02-000-0000 " };
    expect(missingCompanyFields(c)).toEqual(["대표자", "사업자등록번호", "통신판매업 신고번호", "사업장 주소", "이메일"]);
    expect(companyLines(c)).toEqual([[{ label: "상호", value: "예시상점" }], [{ label: "전화", value: "02-000-0000" }]]);
  });

  it("운영시간·개인정보보호책임자는 필수 경고 대상이 아니다", () => {
    expect(missingCompanyFields({ ...FULL, hours: "", privacyOfficer: "" })).toEqual([]);
  });
});

describe("메인 큰 배너 문구 위치", () => {
  it("가로 3 × 세로 3 = 9가지 배치가 서로 다른 클래스를 낸다", () => {
    const boxes = new Set<string>();
    for (const a of HERO_ALIGNS) for (const v of ["top", "middle", "bottom"] as const) boxes.add(heroTextLayout(a, v).box);
    expect(boxes.size).toBe(9);
  });

  it("기본값(auto·left)은 처음 모양인 왼쪽 아래다", () => {
    const d = heroTextLayout(undefined, undefined);
    expect(d).toMatchObject({ align: "left", valign: "auto" });
    expect(d.box).toBe(heroTextLayout("left", "bottom").box);
    expect(d.scrim).toBe(heroTextLayout("left", "bottom").scrim);
  });

  it("목록에 없는 값은 기본값으로 돌린다 (클래스에 임의 글자가 들어가지 않는다)", () => {
    // (Tailwind 가 소스의 글자를 클래스로 읽으므로 여기 값은 클래스처럼 생기지 않게 쓴다)
    const d = heroTextLayout("nowhere", "nope");
    expect(d.align).toBe("left");
    expect(d.valign).toBe("auto");
    expect(d.box).toBe(heroTextLayout("left", "auto").box);
  });

  it("세로 위치마다 글자 쪽에 어두운 막이 깔린다", () => {
    for (const v of HERO_VALIGNS) expect(heroTextLayout("center", v).scrim).toMatch(/black/);
    expect(heroTextLayout("left", "top").scrim).toContain("to-b");
    expect(heroTextLayout("left", "bottom").scrim).toContain("to-t");
  });
});

describe("팝업 상자 폭 (긴 이미지 맞춤)", () => {
  it("세로로 긴 이미지는 화면 높이에서 버튼 줄을 뺀 만큼에 비율을 곱한 폭으로 줄인다", () => {
    expect(popupFitWidth(0.5)).toBe(`min(100%, max(${POPUP_MIN_WIDTH}px, calc((100cqh - ${POPUP_ROW}px) * 0.5000)))`);
  });

  it("비율을 알 수 없으면 폭을 건드리지 않는다", () => {
    for (const r of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(popupFitWidth(r)).toBe("100%");
  });
});

describe("상품 배지 (설정의 목록)", () => {
  it("배지마다 data-badge 속성으로 색을 입히는 CSS 를 낸다", () => {
    const css = badgeColorCss([{ id: "NEW", label: "신상품", text: "NEW", bg: "#112233", fg: "#ffffff" }]);
    expect(css).toBe(':root [data-badge="NEW"]{background:#112233;color:#ffffff}');
    expect(badgeAttr("NEW")).toEqual({ "data-badge": "NEW" });
  });

  it("id·색 형식이 아닌 배지는 CSS 로 내보내지 않는다 (CSS 주입 방지)", () => {
    const css = badgeColorCss([
      { id: "NEW", label: "신상품", text: "NEW", bg: "#112233", fg: "red;}</style><script>" },
      { id: 'x"]{}*{display:none}', label: "나쁜 id", text: "X", bg: "#000000", fg: "#ffffff" },
      { id: "OK", label: "정상", text: "OK", bg: "#000000", fg: "#ffffff" },
    ]);
    expect(css).toBe(':root [data-badge="OK"]{background:#000000;color:#ffffff}');
    expect(css).not.toMatch(/[<>*]/);
  });

  it("상품에 붙은 배지 가운데 설정 목록에 있는 것만, 목록 순서대로 남긴다", () => {
    expect(knownBadges(["HOT", "지운배지", "NEW"], DEFAULT_BADGES).map((b) => b.id)).toEqual(["NEW", "HOT"]);
    expect(knownBadges([], DEFAULT_BADGES)).toEqual([]);
    expect(knownBadges(null, DEFAULT_BADGES)).toEqual([]);
  });

  it("예전 모양(배지별 색)으로 저장된 값은 목록으로 바꿔 읽고, 색은 지킨다", () => {
    const list = badgeListOf({ NEW: { bg: "#000000", fg: "#ffffff" }, EVENT: { bg: "#111111" }, "나쁜 id": {} }) as BadgeDef[];
    expect(list.find((b) => b.id === "NEW")).toMatchObject({ label: "신상품", text: "NEW", bg: "#000000", fg: "#ffffff" });
    expect(list.find((b) => b.id === "EVENT")).toMatchObject({ label: "EVENT", text: "EVENT", bg: "#111111" });
    expect(list.some((b) => b.id === "나쁜 id")).toBe(false);
    // 이미 목록이면 그대로
    expect(badgeListOf(DEFAULT_BADGES)).toBe(DEFAULT_BADGES);
  });

  it("처음 목록에는 업종에 묶인 배지가 없고 id 가 겹치지 않는다", () => {
    expect(DEFAULT_BADGES.map((b) => b.id)).toEqual(["HIT", "MD", "NEW", "BEST", "HOT"]);
    for (const b of DEFAULT_BADGES) expect(BADGE_ID.test(b.id)).toBe(true);
  });
});
