// 상품 구조화 데이터: 가격·재고·별점·경로와 <script> 안에 넣을 때의 글자 처리
import { describe, expect, it } from "vitest";
import { breadcrumbJsonLd, jsonLdText, plainText, productJsonLd, type JsonLdProductInput } from "./product-jsonld";

const SITE = "https://shop.example.test";
const base: JsonLdProductInput = { id: "12", name: "머그컵", description: "  튼튼한\n\n머그컵   입니다. ", images: ["/uploads/a.webp", "", "https://cdn.example.test/b.webp", "/uploads/a.webp"], brand: "가나", price: 20000 };
type Offer = { price: number; priceCurrency: string; availability: string; url: string; priceValidUntil?: string };
const offerOf = (d: Record<string, unknown>) => d.offers as Offer;

describe("productJsonLd", () => {
  it("이름·주소·사진(절대 주소, 중복 없이)·설명(한 줄)·브랜드를 담는다", () => {
    const d = productJsonLd(base, { site: SITE });
    expect(d).toMatchObject({ "@context": "https://schema.org", "@type": "Product", name: "머그컵", url: `${SITE}/product/12`, sku: "12", description: "튼튼한 머그컵 입니다.", brand: { "@type": "Brand", name: "가나" } });
    expect(d.image).toEqual([`${SITE}/uploads/a.webp`, "https://cdn.example.test/b.webp"]);
  });

  it("가격은 원화, 할인 중이면 실제 판매가를 적는다", () => {
    expect(offerOf(productJsonLd(base, { site: SITE }))).toMatchObject({ price: 20000, priceCurrency: "KRW", url: `${SITE}/product/12` });
    const sale = offerOf(productJsonLd({ ...base, salePrice: 15000, saleEndsAt: "2027-01-31T14:59:00.000Z" }, { site: SITE }));
    expect(sale.price).toBe(15000);
    expect(sale.priceValidUntil).toBe("2027-01-31");
    expect(offerOf(productJsonLd({ ...base, salePrice: 15000, saleEndsAt: null }, { site: SITE })).priceValidUntil).toBeUndefined();
  });

  it("재고: 품절이면 OutOfStock, 아니면 InStock", () => {
    expect(offerOf(productJsonLd(base, { site: SITE })).availability).toBe("https://schema.org/InStock");
    expect(offerOf(productJsonLd({ ...base, soldOut: true }, { site: SITE })).availability).toBe("https://schema.org/OutOfStock");
  });

  it("가격 문의 상품은 가격을 내보내지 않는다", () => {
    expect(productJsonLd({ ...base, priceInquiry: true }, { site: SITE })).not.toHaveProperty("offers");
  });

  it("별점은 후기가 하나라도 있을 때만 넣는다", () => {
    expect(productJsonLd(base, { site: SITE })).not.toHaveProperty("aggregateRating");
    expect(productJsonLd(base, { site: SITE, rating: null })).not.toHaveProperty("aggregateRating");
    expect(productJsonLd(base, { site: SITE, rating: { count: 0, average: 0 } })).not.toHaveProperty("aggregateRating");
    expect(productJsonLd(base, { site: SITE, rating: { count: 3, average: 4.7 } }).aggregateRating).toEqual({ "@type": "AggregateRating", ratingValue: 4.7, reviewCount: 3, bestRating: 5, worstRating: 1 });
  });

  it("빈 값은 칸을 만들지 않는다. 설명이 없으면 넘겨준 대신 글을 쓴다", () => {
    const d = productJsonLd({ ...base, description: " ", images: [], brand: " " }, { site: SITE });
    expect(d).not.toHaveProperty("description");
    expect(d).not.toHaveProperty("image");
    expect(d).not.toHaveProperty("brand");
    expect(productJsonLd({ ...base, description: "" }, { site: SITE, description: "상세 글" }).description).toBe("상세 글");
  });

  it("설명은 길이를 줄인다", () => {
    expect(plainText("가".repeat(900)).length).toBe(500);
    expect(plainText("<b>굵게</b> 글")).toBe("굵게 글");
  });
});

describe("breadcrumbJsonLd", () => {
  it("순서대로 번호를 매기고 절대 주소를 적는다", () => {
    const d = breadcrumbJsonLd(SITE, [
      { name: "상의", path: "/category/top" },
      { name: "머그컵", path: "/product/12" },
    ]);
    expect(d?.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "상의", item: `${SITE}/category/top` },
      { "@type": "ListItem", position: 2, name: "머그컵", item: `${SITE}/product/12` },
    ]);
    expect(breadcrumbJsonLd(SITE, [])).toBeNull();
  });
});

describe("jsonLdText", () => {
  it("상품명에 </script> 가 있어도 태그가 끊기지 않고, 읽으면 같은 값이다", () => {
    const data = productJsonLd({ ...base, name: '</script><script>alert(1)</script> & "컵" <!--' }, { site: SITE });
    const text = jsonLdText(data);
    expect(text).not.toContain("<");
    expect(text).not.toContain(">");
    expect(text).not.toContain("&");
    expect(JSON.parse(text)).toEqual(data);
  });
});
