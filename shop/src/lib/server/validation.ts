import { z } from "zod";
import { ALL_PAYMENT_METHODS, CUSTOMS_CODE_RE } from "@/lib/shop-types";
import { MAX_QTY_PER_ITEM } from "./pricing";

const phone = z
  .string()
  .trim()
  .refine((v) => /^0\d{8,10}$/.test(v.replace(/\D/g, "")), "휴대폰 번호 형식이 올바르지 않습니다.");
/** 개인통관고유부호: 비워 두거나 P + 숫자 12자리 (소문자 p 는 대문자로 바꿔 저장) */
export const customsCode = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => v === "" || CUSTOMS_CODE_RE.test(v), "개인통관고유부호는 P로 시작하는 13자리(P + 숫자 12자리)입니다.");
const text = (max: number) => z.string().trim().min(1).max(max);

export const idParam = z.coerce.number().int().positive();

const cartItemInput = z.object({
  variantId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().min(1).max(MAX_QTY_PER_ITEM).default(1),
});

/** 옵션 하나 { variantId, quantity } 또는 여러 개 { items: [...] } */
export const addCartItemSchema = z.union([
  z.object({ items: z.array(cartItemInput).min(1).max(100) }),
  cartItemInput.transform((it) => ({ items: [it] })),
]);

export const updateCartItemSchema = z.object({
  quantity: z.coerce.number().int().min(1).max(MAX_QTY_PER_ITEM),
});

export const createOrderSchema = z.object({
  orderer: z.object({
    name: text(30),
    phone,
    email: z.email().max(100).optional().or(z.literal("")),
  }),
  shipping: z.object({
    name: text(30),
    phone,
    zipcode: z.string().trim().regex(/^\d{5}$/, "우편번호는 5자리 숫자입니다."),
    address1: text(200),
    address2: z.string().trim().max(200).optional(),
    memo: z.string().trim().max(200).optional(),
  }),
  /** 개인통관고유부호 (선택). 적었으면 P + 숫자 12자리 */
  customsCode: customsCode.optional().default(""),
  /** 회원만: 쓸 적립금과 쿠폰 (서버가 다시 확인한다) */
  pointsToUse: z.coerce.number().int().min(0).max(100_000_000).optional().default(0),
  coupons: z
    .object({
      order: z.coerce.number().int().positive().nullable().default(null),
      /** 상품 id → 상품 쿠폰 id */
      items: z.record(z.string().regex(/^\d+$/), z.coerce.number().int().positive()).default({}),
    })
    .optional()
    .default({ order: null, items: {} })
    .transform((c) => ({ order: c.order, items: Object.fromEntries(Object.entries(c.items).map(([k, v]) => [Number(k), v])) as Record<number, number> })),
  /** card 카드결제 · bank 무통장입금 (card_simple · card_manual 은 선택 어댑터를 켠 상점만). 지금 받을 수 있는 수단인지는 주문을 만들 때 본다 */
  paymentMethod: z.enum(ALL_PAYMENT_METHODS, { message: "결제수단을 선택해 주세요." }),
  /** 무통장입금: 고른 입금 계좌 */
  bankAccount: z.string().trim().max(80).optional(),
  /** 무통장입금 입금자명 (비우면 주문자 이름) */
  depositorName: z.string().trim().max(30).optional(),
  /** 회원만: 이 배송지를 주소록에 저장 */
  saveAddress: z.boolean().optional().default(false),
});

/**
 * 주문서 동의 (주문 API 가 주문 내용과 따로 본다. app/api/orders/route.ts).
 * purchase: 주문 내용·결제 금액 확인과 구매 동의 (모두 필수) · privacy: 주문을 위한 개인정보 수집·이용 동의 (비회원만 필수)
 */
export const orderConsentSchema = z.object({
  agree: z
    .object({ purchase: z.boolean().optional().default(false), privacy: z.boolean().optional().default(false) })
    .optional()
    .default({ purchase: false, privacy: false }),
});

/** 카드 결제 화면에서 하는 일 */
export const orderPaySchema = z.discriminatedUnion("action", [
  /** 결제창 주소 받기 */
  z.object({ action: z.literal("start"), mobile: z.boolean().default(false), /** 주문 내역에서 결제하러 옴 (돌아올 주소에 표시를 남긴다) */ fromList: z.boolean().default(false) }),
  /** 결제창에서 돌아옴: 결제됐는지 확인 */
  z.object({ action: z.literal("confirm") }),
  /** 데모 결제 승인 (설정 pay.demoMode). 결제창을 열 때 받은 주문번호와 금액을 그대로 돌려보낸다 */
  z.object({ action: z.literal("mock"), pgOrderId: z.string().trim().min(6).max(64), amount: z.number().int().positive() }),
  /** 결제 전 주문을 고객이 취소: 주문을 취소하고 상품을 장바구니로 되돌린다 */
  z.object({ action: z.literal("cancel") }),
  /** 결제수단 바꾸기 */
  z.object({
    action: z.literal("switch"),
    to: z.enum(ALL_PAYMENT_METHODS),
    bankAccount: z.string().trim().max(80).optional(),
    depositorName: z.string().trim().max(30).optional(),
  }),
]);

export const orderLookupSchema = z.object({
  orderNo: z.string().trim().min(1, "주문번호를 입력해 주세요.").max(64, "주문번호를 확인해 주세요."),
  phone,
});
