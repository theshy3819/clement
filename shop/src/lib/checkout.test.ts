// 주문서 규칙: 비회원 주문 판정 · 입력 검증 · 서버 오류를 칸에 붙이기 · 임시 저장 읽기
import { describe, expect, it } from "vitest";
import {
  EMPTY_CHECKOUT_FORM,
  checkoutFieldError,
  checkoutGate,
  draftWorthSaving,
  firstErrorField,
  formatPhone,
  guestMayOrder,
  parseCheckoutDraft,
  serverFieldErrors,
  showGuestCheckout,
  validateCheckoutForm,
  type CheckoutForm,
} from "./checkout";

const filled: CheckoutForm = {
  ...EMPTY_CHECKOUT_FORM,
  ordererName: "홍길동",
  ordererPhone: "010-1234-5678",
  ordererEmail: "buyer@example.test",
  zipcode: "04524",
  address1: "서울 중구 세종대로 110",
  address2: "1층",
};

describe("비회원 주문 판정", () => {
  it("login_first: 비회원은 로그인 화면을 먼저 거치고, '비회원으로 주문하기'(guest=1)로 돌아오면 들어온다", () => {
    expect(checkoutGate("login_first", { loggedIn: false, guestParam: false })).toBe("login");
    expect(checkoutGate("login_first", { loggedIn: false, guestParam: true })).toBe("enter");
  });

  it("members_only: guest=1 을 직접 쳐도 로그인 화면으로 간다", () => {
    expect(checkoutGate("members_only", { loggedIn: false, guestParam: true })).toBe("login");
    expect(checkoutGate("members_only", { loggedIn: false, guestParam: false })).toBe("login");
    expect(guestMayOrder("members_only")).toBe(false);
  });

  it("allow: 비회원도 바로 주문서로", () => {
    expect(checkoutGate("allow", { loggedIn: false, guestParam: false })).toBe("enter");
  });

  it("회원은 어떤 설정에서도 들어온다", () => {
    for (const mode of ["allow", "login_first", "members_only"] as const) {
      expect(checkoutGate(mode, { loggedIn: true, guestParam: false })).toBe("enter");
    }
  });

  it("로그인 화면의 비회원 주문 버튼은 주문하려다 온 경우에만, 회원 전용 상점에서는 보이지 않는다", () => {
    expect(showGuestCheckout("login_first", "/checkout")).toBe(true);
    expect(showGuestCheckout("allow", "/checkout")).toBe(true);
    expect(showGuestCheckout("login_first", "/mypage")).toBe(false);
    expect(showGuestCheckout("members_only", "/checkout")).toBe(false);
  });
});

describe("전화번호 입력", () => {
  it("치는 대로 하이픈을 넣는다", () => {
    expect(formatPhone("010")).toBe("010");
    expect(formatPhone("0101")).toBe("010-1");
    expect(formatPhone("0101234")).toBe("010-123-4");
    expect(formatPhone("0101234567")).toBe("010-123-4567");
    expect(formatPhone("01012345678")).toBe("010-1234-5678");
  });

  it("지역번호(02·031)와 붙여 넣은 값도 맞춘다", () => {
    expect(formatPhone("021234567")).toBe("02-123-4567");
    expect(formatPhone("0212345678")).toBe("02-1234-5678");
    expect(formatPhone("0311234567")).toBe("031-123-4567");
    expect(formatPhone("+82 10-1234-5678")).toBe("010-1234-5678"); // 자동 완성이 넣는 국가번호
    expect(formatPhone(" +82 010.1234.5678 ")).toBe("010-1234-5678");
    expect(formatPhone("010-1234-5678999")).toBe("010-1234-5678");
  });
});

describe("주문서 검증", () => {
  it("다 채운 주문서는 오류가 없다", () => {
    expect(validateCheckoutForm(filled, "off")).toEqual({});
  });

  it("빈 주문서: 이름·휴대폰·주소가 걸리고, 첫 오류는 화면 순서대로 이름이다", () => {
    const e = validateCheckoutForm(EMPTY_CHECKOUT_FORM, "off");
    expect(Object.keys(e).sort()).toEqual(["address1", "ordererName", "ordererPhone"]);
    expect(firstErrorField(e)).toBe("ordererName");
  });

  it("이메일은 비워도 되고, 적었으면 형식을 본다", () => {
    expect(checkoutFieldError("ordererEmail", { ...filled, ordererEmail: "" }, "off")).toBeUndefined();
    expect(checkoutFieldError("ordererEmail", { ...filled, ordererEmail: "buyer@" }, "off")).toBeTruthy();
  });

  it("받는 분 칸은 '주문자와 동일'을 껐을 때만 본다", () => {
    expect(validateCheckoutForm({ ...filled, sameAsOrderer: true, name: "", phone: "" }, "off")).toEqual({});
    const e = validateCheckoutForm({ ...filled, sameAsOrderer: false, name: "", phone: "123" }, "off");
    expect(Object.keys(e).sort()).toEqual(["name", "phone"]);
  });

  it("주소는 우편번호 5자리와 기본 주소가 모두 있어야 한다", () => {
    expect(checkoutFieldError("address1", { ...filled, zipcode: "" }, "off")).toBeTruthy();
    expect(checkoutFieldError("address1", { ...filled, address1: " " }, "off")).toBeTruthy();
  });

  it("통관부호: 끔이면 보지 않고, 선택이면 적었을 때만, 필수면 비어도 걸린다", () => {
    expect(checkoutFieldError("customsCode", { ...filled, customsCode: "엉터리" }, "off")).toBeUndefined();
    expect(checkoutFieldError("customsCode", { ...filled, customsCode: "" }, "optional")).toBeUndefined();
    expect(checkoutFieldError("customsCode", { ...filled, customsCode: "P12345" }, "optional")).toBeTruthy();
    expect(checkoutFieldError("customsCode", { ...filled, customsCode: "p123456789012" }, "optional")).toBeUndefined();
    expect(checkoutFieldError("customsCode", { ...filled, customsCode: "" }, "required")).toBeTruthy();
    expect(checkoutFieldError("customsCode", { ...filled, customsCode: "P123456789012" }, "required")).toBeUndefined();
  });
});

describe("서버 검증 오류를 칸에 붙이기", () => {
  it("경로를 주문서 칸으로 바꾸고, 한국어 문구가 없으면 칸마다 정해 둔 문구를 쓴다", () => {
    const e = serverFieldErrors(
      [
        { path: ["orderer", "phone"], message: "휴대폰 번호 형식이 올바르지 않습니다." },
        { path: ["shipping", "zipcode"], message: "Invalid string: must match pattern" },
        { path: ["coupons", "order"], message: "모르는 칸" },
      ],
      false,
    );
    expect(e).toEqual({ ordererPhone: "휴대폰 번호 형식이 올바르지 않습니다.", address1: "주소를 확인해 주세요." });
  });

  it("배송지를 주문자와 같게 보냈으면 받는 분 오류를 주문자 칸에 보여 준다 (받는 분 칸이 화면에 없다)", () => {
    const e = serverFieldErrors([{ path: ["shipping", "name"], message: "Too small" }], true);
    expect(e).toEqual({ ordererName: "이름을 확인해 주세요." });
  });

  it("모양이 다른 값은 빈 결과", () => {
    expect(serverFieldErrors(undefined, false)).toEqual({});
    expect(serverFieldErrors([null, "x", { path: "customsCode" }], false)).toEqual({});
  });
});

describe("주문서 임시 저장", () => {
  it("저장한 값을 그대로 읽는다", () => {
    const raw = JSON.stringify({ form: { ...filled, memo: "문 앞" }, method: "bank", depositor: "홍길동", bankAccount: "은행 1-2-3" });
    expect(parseCheckoutDraft(raw)).toEqual({ form: { ...filled, memo: "문 앞" }, method: "bank", depositor: "홍길동", bankAccount: "은행 1-2-3" });
  });

  it("깨진 글자·다른 모양·너무 긴 값은 버린다", () => {
    expect(parseCheckoutDraft(null)).toBeNull();
    expect(parseCheckoutDraft("{")).toBeNull();
    expect(parseCheckoutDraft('"글자"')).toBeNull();
    expect(parseCheckoutDraft(JSON.stringify({ method: "bank" }))).toBeNull();
    expect(parseCheckoutDraft("x".repeat(6000))).toBeNull();
  });

  it("칸마다 길이·형식을 다시 맞춘다 (누가 고쳐 넣은 값이 그대로 화면에 들어가지 않게)", () => {
    const d = parseCheckoutDraft(JSON.stringify({ form: { ordererName: "가".repeat(100), ordererPhone: "01012345678", zipcode: "12", address1: "어딘가", customsCode: "p12<b>", sameAsOrderer: "아니오" }, method: 3 }));
    expect(d?.form.ordererName).toHaveLength(30);
    expect(d?.form.ordererPhone).toBe("010-1234-5678");
    // 우편번호가 맞지 않으면 기본 주소도 버린다 (둘은 주소 검색으로만 같이 들어온다)
    expect(d?.form.zipcode).toBe("");
    expect(d?.form.address1).toBe("");
    expect(d?.form.customsCode).toBe("P12");
    expect(d?.form.sameAsOrderer).toBe(true);
    expect(d?.method).toBeNull();
  });

  it("아무것도 적지 않은 주문서는 저장하지 않는다", () => {
    expect(draftWorthSaving(EMPTY_CHECKOUT_FORM)).toBe(false);
    expect(draftWorthSaving({ ...EMPTY_CHECKOUT_FORM, memo: "문 앞" })).toBe(true);
  });
});
