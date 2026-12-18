// '정가 취소선 표시' 설정: 끄면 고객 화면용 상품 조회가 판매가만 내려 준다 (메모리 DB)
import { beforeAll, describe, expect, it, vi } from "vitest";

// 상품 상세 조회는 요청 때만 실행되게 표시돼 있다 (테스트에는 요청이 없다)
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));

import { db, schema } from "@/lib/db";
import { DEFAULT_SETTINGS } from "@/lib/server/settings";
import { migrateTestDb } from "@/test/db";
import { getCommerce, withoutListPrice, type Product } from ".";

const { categories, products, productVariants, shopSettings } = schema;

async function setStrike(listPriceStrike: boolean) {
  const data = { ...DEFAULT_SETTINGS, display: { listPriceStrike } };
  await db.insert(shopSettings).values({ id: 1, data }).onConflictDoUpdate({ target: shopSettings.id, set: { data } });
}

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(categories).values({ id: "c", name: "분류" });
  const [p] = await db.insert(products).values({ name: "할인 상품", price: 20000, salePrice: 15000, status: "active", categoryId: "c" }).returning();
  await db.insert(productVariants).values({ productId: p.id, optionName: "기본", stock: 3, sort: 0 });
});

describe("withoutListPrice", () => {
  const base: Product = { id: "1", name: "상품", kind: "general", categoryId: "c", categoryIds: ["c"], price: 20000, tone: "#eee" };

  it("할인가가 있으면 정가 자리에 판매가를 넣고 할인 표시를 지운다", () => {
    const out = withoutListPrice({ ...base, salePrice: 15000, saleEndsAt: null });
    expect(out.price).toBe(15000);
    expect(out).not.toHaveProperty("salePrice");
    expect(out).not.toHaveProperty("saleEndsAt");
  });

  it("할인이 없는 상품은 그대로다", () => {
    expect(withoutListPrice(base)).toBe(base);
  });
});

describe("상품 조회", () => {
  it("기본(켜짐)은 정가와 판매가를 함께 준다", async () => {
    const [p] = await getCommerce().getProducts();
    expect(p).toMatchObject({ price: 20000, salePrice: 15000 });
  });

  it("끄면 목록·한 쪽·상세 모두 판매가만 준다. 옵션 가격은 그대로다", async () => {
    await setStrike(false);
    try {
      const shop = getCommerce();
      const [p] = await shop.getProducts();
      expect(p.price).toBe(15000);
      expect(p.salePrice).toBeUndefined();
      expect((await shop.getProductPage({ categoryId: "c" })).products[0]).toMatchObject({ price: 15000 });
      const detail = await shop.getProduct(p.id);
      expect(detail?.price).toBe(15000);
      expect(detail?.salePrice).toBeUndefined();
      expect(detail?.variants[0].price).toBe(15000);
    } finally {
      await setStrike(true);
    }
  });
});
