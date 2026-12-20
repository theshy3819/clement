// 주문서 규칙 (서버·화면 공용, 부수효과 없음).
// - 비회원 주문 판정: 주문서 화면(app/(shop)/checkout/page.tsx)과 주문 API(app/api/orders/route.ts)가 같은 함수를 쓴다.
// - 입력 검증: 화면은 칸 옆에 바로 보여 주고, 서버는 같은 규칙을 zod(lib/server/validation.ts)로 다시 본다.
import { CUSTOMS_CODE_RE } from "./shop-types";

/** settings.checkout.guestOrder: allow 바로 주문서 · login_first 로그인 화면을 먼저 · members_only 회원만 */
export type GuestOrderMode = "allow" | "login_first" | "members_only";
/** settings.checkout.customsCode: off 숨김 · optional 선택 입력 · required 필수 */
export type CustomsCodeMode = "off" | "optional" | "required";

/** 주문서로 돌아오는 로그인 주소 */
export const CHECKOUT_LOGIN_HREF = "/login?next=%2Fcheckout";
/** 로그인 화면의 '비회원으로 주문하기' 가 가는 주소 */
export const GUEST_CHECKOUT_HREF = "/checkout?guest=1";

/**
 * 주문서에 들어올 수 있는지.
 * - 회원은 언제나 들어온다.
 * - allow: 비회원도 바로.
 * - login_first: 비회원은 로그인 화면을 한 번 거쳐야 한다 (거기서 '비회원으로 주문하기' 를 누르면 guest=1 로 돌아온다).
 * - members_only: 비회원은 guest=1 을 직접 쳐도 로그인 화면으로 간다.
 */
export function checkoutGate(mode: GuestOrderMode, who: { loggedIn: boolean; guestParam: boolean }): "enter" | "login" {
  if (who.loggedIn || mode === "allow") return "enter";
  if (mode === "login_first") return who.guestParam ? "enter" : "login";
  return "login";
}

/** 비회원이 주문을 넣을 수 있는 설정인지 (주문 API 가 본다. 화면을 거치지 않고 직접 부르는 요청도 막는다) */
export const guestMayOrder = (mode: GuestOrderMode) => mode !== "members_only";

/** 로그인 화면에 '비회원으로 주문하기' 버튼을 보일지: 주문하려다 온 경우(next=/checkout)이고 비회원 주문을 받는 상점 */
export const showGuestCheckout = (mode: GuestOrderMode, next: string) => guestMayOrder(mode) && next === "/checkout";

// ---------- 주문서 입력 ----------

export type CheckoutForm = {
  ordererName: string;
  ordererPhone: string;
  ordererEmail: string;
  sameAsOrderer: boolean;
  name: string;
  phone: string;
  zipcode: string;
  address1: string;
  address2: string;
  memo: string;
  customsCode: string;
};

export const EMPTY_CHECKOUT_FORM: CheckoutForm = {
  ordererName: "",
  ordererPhone: "",
  ordererEmail: "",
  sameAsOrderer: true,
  name: "",
  phone: "",
  zipcode: "",
  address1: "",
  address2: "",
  memo: "",
  customsCode: "",
};

export type CheckoutField = Exclude<keyof CheckoutForm, "sameAsOrderer">;
export type CheckoutErrors = Partial<Record<CheckoutField, string>>;

/** 화면에 칸이 놓인 순서 (첫 오류 칸으로 옮겨 갈 때 쓴다) */
export const CHECKOUT_FIELD_ORDER: CheckoutField[] = ["ordererName", "ordererPhone", "ordererEmail", "name", "phone", "zipcode", "address1", "address2", "memo", "customsCode"];

const digits = (v: string) => v.replace(/\D/g, "");
export const phoneOk = (v: string) => /^0\d{8,10}$/.test(digits(v));
const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/**
 * 전화번호를 치는 대로 하이픈을 넣는다. 010-1234-5678 · 02-123-4567 · 031-123-4567.
 * 숫자가 아닌 글자는 버리고 11자리(서울 02 는 10자리)까지만 받는다.
 * 자동 완성이 넣는 국가번호(+82 10-…)는 0 으로 바꾼다.
 */
export function formatPhone(input: string): string {
  let all = digits(input);
  if (input.trim().startsWith("+82")) all = `0${all.slice(2).replace(/^0/, "")}`;
  const seoul = all.startsWith("02");
  const d = all.slice(0, seoul ? 10 : 11);
  const head = seoul ? 2 : 3;
  if (d.length <= head) return d;
  const rest = d.slice(head);
  // 뒤 네 자리가 찰 때까지는 가운데를 세 자리로 둔다 (010-123-4567 → 010-1234-5678)
  const mid = rest.length > 7 ? 4 : Math.min(rest.length, 3);
  if (rest.length <= mid) return `${d.slice(0, head)}-${rest}`;
  return `${d.slice(0, head)}-${rest.slice(0, mid)}-${rest.slice(mid)}`;
}

/** 칸 하나의 오류 문구 (없으면 undefined). 칸을 떠날 때와 제출할 때 같은 규칙을 쓴다 */
export function checkoutFieldError(field: CheckoutField, form: CheckoutForm, customs: CustomsCodeMode): string | undefined {
  switch (field) {
    case "ordererName":
      if (!form.ordererName.trim()) return "이름을 입력해 주세요.";
      return form.ordererName.trim().length > 30 ? "이름은 30자까지 입력할 수 있어요." : undefined;
    case "ordererPhone":
      if (!form.ordererPhone.trim()) return "휴대폰 번호를 입력해 주세요.";
      return phoneOk(form.ordererPhone) ? undefined : "휴대폰 번호를 확인해 주세요.";
    case "ordererEmail":
      if (!form.ordererEmail.trim()) return undefined;
      return emailOk(form.ordererEmail.trim()) && form.ordererEmail.trim().length <= 100 ? undefined : "이메일 형식을 확인해 주세요.";
    case "name":
      if (form.sameAsOrderer) return undefined;
      if (!form.name.trim()) return "받는 분 이름을 입력해 주세요.";
      return form.name.trim().length > 30 ? "이름은 30자까지 입력할 수 있어요." : undefined;
    case "phone":
      if (form.sameAsOrderer) return undefined;
      if (!form.phone.trim()) return "받는 분 휴대폰 번호를 입력해 주세요.";
      return phoneOk(form.phone) ? undefined : "휴대폰 번호를 확인해 주세요.";
    case "address1":
      return /^\d{5}$/.test(form.zipcode) && form.address1.trim() ? undefined : "주소 검색으로 배송지를 입력해 주세요.";
    case "address2":
      return form.address2.trim().length > 200 ? "상세 주소가 너무 길어요." : undefined;
    case "memo":
      return form.memo.trim().length > 200 ? "배송 메모는 200자까지 입력할 수 있어요." : undefined;
    case "customsCode": {
      if (customs === "off") return undefined;
      const v = form.customsCode.trim().toUpperCase();
      if (!v) return customs === "required" ? "개인통관고유부호를 입력해 주세요." : undefined;
      return CUSTOMS_CODE_RE.test(v) ? undefined : "P로 시작하는 13자리(P + 숫자 12자리)로 입력해 주세요.";
    }
    default:
      return undefined;
  }
}

/** 주문서 전체 검증. 오류가 있는 칸만 담아 돌려준다 */
export function validateCheckoutForm(form: CheckoutForm, customs: CustomsCodeMode): CheckoutErrors {
  const errors: CheckoutErrors = {};
  for (const f of CHECKOUT_FIELD_ORDER) {
    const e = checkoutFieldError(f, form, customs);
    if (e) errors[f] = e;
  }
  return errors;
}

/** 화면 순서로 첫 오류 칸 */
export const firstErrorField = (errors: CheckoutErrors) => CHECKOUT_FIELD_ORDER.find((f) => errors[f]);

/** 서버 검증 오류(zod issues)의 경로 → 주문서 칸. 모르는 경로는 건너뛴다 */
const SERVER_PATHS: Record<string, CheckoutField> = {
  "orderer.name": "ordererName",
  "orderer.phone": "ordererPhone",
  "orderer.email": "ordererEmail",
  "shipping.name": "name",
  "shipping.phone": "phone",
  "shipping.zipcode": "address1",
  "shipping.address1": "address1",
  "shipping.address2": "address2",
  "shipping.memo": "memo",
  customsCode: "customsCode",
};

const FALLBACK_MESSAGE: Record<CheckoutField, string> = {
  ordererName: "이름을 확인해 주세요.",
  ordererPhone: "휴대폰 번호를 확인해 주세요.",
  ordererEmail: "이메일 형식을 확인해 주세요.",
  name: "받는 분 이름을 확인해 주세요.",
  phone: "받는 분 휴대폰 번호를 확인해 주세요.",
  zipcode: "주소를 확인해 주세요.",
  address1: "주소를 확인해 주세요.",
  address2: "상세 주소를 확인해 주세요.",
  memo: "배송 메모를 확인해 주세요.",
  customsCode: "개인통관고유부호를 확인해 주세요.",
};

/**
 * 서버가 돌려준 검증 오류를 칸별 문구로 바꾼다.
 * sameAsOrderer: 배송지를 주문자와 같게 보낸 경우 shipping.name·phone 오류는 주문자 칸에 보여 준다 (받는 분 칸이 화면에 없다).
 * 한국어 문구가 없는 오류(zod 기본 영어 문구)는 칸마다 정해 둔 문구로 바꾼다.
 */
export function serverFieldErrors(details: unknown, sameAsOrderer: boolean): CheckoutErrors {
  const out: CheckoutErrors = {};
  if (!Array.isArray(details)) return out;
  for (const issue of details) {
    if (!issue || typeof issue !== "object") continue;
    const { path, message } = issue as { path?: unknown; message?: unknown };
    if (!Array.isArray(path)) continue;
    let field = SERVER_PATHS[path.join(".")];
    if (!field) continue;
    if (sameAsOrderer && field === "name") field = "ordererName";
    if (sameAsOrderer && field === "phone") field = "ordererPhone";
    if (out[field]) continue;
    out[field] = typeof message === "string" && /[가-힣]/.test(message) ? message : FALLBACK_MESSAGE[field];
  }
  return out;
}

// ---------- 새로고침해도 남는 주문서 임시 저장 (이 탭의 sessionStorage) ----------

export type CheckoutDraft = { form: CheckoutForm; method: string | null; depositor: string; bankAccount: string };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** 저장해 둔 글자를 읽는다. 모양이 맞지 않으면 null (누가 고쳐 넣었거나 예전 모양) */
export function parseCheckoutDraft(raw: string | null | undefined): CheckoutDraft | null {
  if (!raw || raw.length > 5000) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const d = v as { form?: Record<string, unknown>; method?: unknown; depositor?: unknown; bankAccount?: unknown };
  const f = d.form;
  if (!f || typeof f !== "object") return null;
  return {
    form: {
      ordererName: str(f.ordererName, 30),
      ordererPhone: formatPhone(str(f.ordererPhone, 20)),
      ordererEmail: str(f.ordererEmail, 100),
      sameAsOrderer: f.sameAsOrderer !== false,
      name: str(f.name, 30),
      phone: formatPhone(str(f.phone, 20)),
      zipcode: /^\d{5}$/.test(str(f.zipcode, 5)) ? str(f.zipcode, 5) : "",
      address1: /^\d{5}$/.test(str(f.zipcode, 5)) ? str(f.address1, 200) : "",
      address2: str(f.address2, 200),
      memo: str(f.memo, 200),
      customsCode: str(f.customsCode, 13)
        .toUpperCase()
        .replace(/[^P0-9]/g, ""),
    },
    method: typeof d.method === "string" ? d.method.slice(0, 30) : null,
    depositor: str(d.depositor, 30),
    bankAccount: str(d.bankAccount, 80),
  };
}

/** 저장할 것이 있는지 (아무것도 적지 않은 주문서는 남기지 않는다) */
export const draftWorthSaving = (form: CheckoutForm) =>
  !!(form.ordererName || form.ordererPhone || form.ordererEmail || form.name || form.phone || form.zipcode || form.address2 || form.memo || form.customsCode);
