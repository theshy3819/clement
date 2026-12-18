// 관리자 주문 목록의 상품 검색 확인: 여러 낱말, 브랜드만으로 찾기, 주문 당시 이름·지금 이름·상품코드, 특수문자.
// 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/meta-purchase", () => ({ queuePurchaseEvent: vi.fn(), purchased: () => true }));
// 설정·혜택은 한 번만 읽는다 (연결이 하나뿐인 테스트 DB 에서 트랜잭션 안 조회가 멈추지 않게. src/test/memo.ts)
vi.mock("@/lib/server/settings", async (orig) => (await import("@/test/memo")).memoSettings(await orig()));
vi.mock("@/lib/server/benefits", async (orig) => (await import("@/test/memo")).memoBenefits(await orig()));
vi.mock("@/lib/server/mail/order-mails", async (orig) => ({ ...(await orig<typeof import("../mail/order-mails")>()), queueOrderMail: vi.fn() }));

import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { getBenefitRules } from "../benefits";
import { createOrder, type OrderInput } from "../orders";
import { getSettings } from "../settings";
import { listAdminOrders } from "./orders";

const { categories, products, productVariants, carts, cartItems, shopSettings } = schema;

const ACCOUNT = "테스트은행 123-456-7890 상점";
const input: OrderInput = {
  orderer: { name: "홍길동", phone: "010-1234-5678", email: "buyer@example.test" },
  shipping: { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층" },
  paymentMethod: "bank",
  bankAccount: ACCOUNT,
};

async function makeProduct(values: { name: string; code: string; brand: string; brandKeywords?: string }) {
  const [p] = await db.insert(products).values({ ...values, price: 30000, status: "active", categoryId: "test" }).returning();
  const [v] = await db.insert(productVariants).values({ productId: p.id, optionName: "FREE", stock: 10 }).returning();
  return { id: p.id, variantId: v.id };
}

async function placeOrder(variantIds: number[]) {
  const [cart] = await db.insert(carts).values({}).returning();
  await db.insert(cartItems).values(variantIds.map((variantId) => ({ cartId: cart.id, variantId, quantity: 1 })));
  return (await createOrder(cart.id, input, null)).orderNo;
}

/** 검색 결과의 주문번호 (찾은 순서와 무관하게 비교하려고 정렬) */
const find = async (q: string, field: string = "product") => (await listAdminOrders({ q, field })).rows.map((r) => r.orderNo).sort();

let shirtOrder = "";
let coatOrder = "";

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(shopSettings).values({
    id: 1,
    data: {
      shopName: "테스트 상점",
      pay: { cardSimple: false, cardManual: false, bank: true, bankAccounts: [ACCOUNT], bankDeadlineHours: 24, cardHoldMinutes: 30, demoMode: false },
      shipping: { baseFee: 3000, freeThreshold: 50000, returnFee: 3000, defaultCarrier: "CJ대한통운", autoCompleteDays: 7 },
    },
  });
  await db.insert(categories).values({ id: "test", name: "테스트 분류" });
  await getSettings();
  await getBenefitRules();
  const shirt = await makeProduct({ name: "린넨 오버핏 셔츠", code: "LS-0101", brand: "모노 하우스", brandKeywords: "monohouse, 모노" });
  const coat = await makeProduct({ name: "울 100% 롱 코트", code: "WC-0202", brand: "노던" });
  shirtOrder = await placeOrder([shirt.variantId]);
  coatOrder = await placeOrder([coat.variantId]);
  // 주문 뒤에 상품 이름을 바꿨다: 주문 당시 이름과 지금 이름 둘 다로 찾아져야 한다
  await db.update(products).set({ name: "여름 셔츠" }).where(eq(products.id, shirt.id));
});

describe("주문 목록의 상품 검색", () => {
  it("브랜드 이름만으로 찾는다 (띄어쓰기 무시, 달리 부르는 말 포함)", async () => {
    expect(await find("모노하우스")).toEqual([shirtOrder]);
    expect(await find("MONOHOUSE")).toEqual([shirtOrder]);
    expect(await find("노던")).toEqual([coatOrder]);
  });

  it("여러 낱말은 모두 맞아야 하고, 낱말마다 맞는 칸은 달라도 된다", async () => {
    // 브랜드 + 주문 당시 이름
    expect(await find("모노 오버핏")).toEqual([shirtOrder]);
    // 달리 부르는 말 + 상품코드 + 지금 이름
    expect(await find("monohouse ls-0101 여름")).toEqual([shirtOrder]);
    // 한 낱말이라도 안 맞으면 못 찾는다 (다른 주문의 상품 이름과 섞이지 않는다)
    expect(await find("모노하우스 코트")).toEqual([]);
    expect(await find("노던 셔츠")).toEqual([]);
    // 두 주문에 다 맞는 낱말
    expect(await find("0")).toEqual([coatOrder, shirtOrder].sort());
  });

  it("주문 당시 이름과 지금 상품 이름 둘 다로 찾는다", async () => {
    expect(await find("린넨오버핏")).toEqual([shirtOrder]);
    expect(await find("여름셔츠")).toEqual([shirtOrder]);
  });

  it("낱말은 5개까지만 본다", async () => {
    expect(await find("모노 린넨 오버핏 셔츠 ls 없는말")).toEqual([shirtOrder]);
    expect(await find("모노 린넨 오버핏 없는말 셔츠 ls")).toEqual([]);
  });

  it("%, _ 는 글자 그대로 찾는다", async () => {
    expect(await find("100%")).toEqual([coatOrder]);
    expect(await find("1_0")).toEqual([]);
    expect(await find("%")).toEqual([coatOrder]);
  });

  it("검색 대상을 고르지 않아도 상품·브랜드로 찾고, 한 글자로는 상품을 찾지 않는다", async () => {
    expect(await find("노던 코트", "")).toEqual([coatOrder]);
    expect(await find("모노하우스", "")).toEqual([shirtOrder]);
    expect(await find("울", "")).toEqual([]);
  });
});
