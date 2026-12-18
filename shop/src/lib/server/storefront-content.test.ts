// 배너 자리(footer·lookbook)·히어로 문구 위치·메인 FAQ·팝업 개수: 저장한 것이 쇼핑몰 화면용 조회에 그대로 나오는지 (메모리 DB)
import { beforeAll, describe, expect, it } from "vitest";
import { migrateTestDb } from "@/test/db";
import { bannerInput, createRow, faqInput, getActivePopups, getFooterBanner, getHeroBanners, getLookbook, getPublicFaqs, getStripBanner, popupInput, tables, updateRow } from "./content";

const IMG = (n: number) => `/uploads/test-${String(n).padStart(16, "0")}s.webp`;
const banner = (v: Record<string, unknown>) => bannerInput.parse({ title: "제목", href: "/", ...v });

beforeAll(async () => {
  await migrateTestDb();
});

describe("배너 자리", () => {
  it("테스트용 이미지 주소가 업로드 주소 형식에 맞는다", () => {
    expect(bannerInput.safeParse({ position: "footer", title: "안내", href: "/", imageUrl: IMG(1) }).success).toBe(true);
  });

  it("푸터 위 배너는 이미지 없이는 저장할 수 없다", () => {
    const r = bannerInput.safeParse({ position: "footer", title: "안내", href: "/" });
    expect(r.success).toBe(false);
    expect(bannerInput.safeParse({ position: "elsewhere", title: "안내", href: "/" }).success).toBe(false);
  });

  it("footer 로 저장하면 푸터 위 자리에, 순서가 앞선 하나만 나온다. 숨기면 다음 것이 나온다", async () => {
    expect(await getFooterBanner()).toBeNull();
    const first = await createRow(tables.banners, banner({ position: "footer", title: "무이자 안내", href: "/notice/1", imageUrl: IMG(1), mobileImageUrl: IMG(2), sortOrder: 1 }));
    await createRow(tables.banners, banner({ position: "footer", title: "둘째", href: "https://example.com/event", imageUrl: IMG(3), sortOrder: 2 }));
    expect(await getFooterBanner()).toEqual({ title: "무이자 안내", href: "/notice/1", imageUrl: IMG(1), mobileImageUrl: IMG(2) });
    await updateRow(tables.banners, first, { active: false });
    expect(await getFooterBanner()).toMatchObject({ title: "둘째", href: "https://example.com/event", mobileImageUrl: null });
  });

  it("lookbook 으로 저장하면 갤러리 카드로 순서대로 나오고, 기간이 끝난 카드는 빠진다", async () => {
    expect(await getLookbook()).toEqual([]);
    await createRow(tables.banners, banner({ position: "lookbook", title: "B", subtitle: "설명", href: "/category/a", imageUrl: IMG(4), sortOrder: 2 }));
    await createRow(tables.banners, banner({ position: "lookbook", title: "A", eyebrow: "보러 가기", href: "/category/b", sortOrder: 1 }));
    await createRow(tables.banners, banner({ position: "lookbook", title: "지난 카드", href: "/", sortOrder: 0, startsAt: "2020-01-01T00:00", endsAt: "2020-01-02T00:00" }));
    const cards = await getLookbook();
    expect(cards.map((c) => c.title)).toEqual(["A", "B"]);
    expect(cards[0]).toMatchObject({ buttonLabel: "보러 가기", imageUrl: null });
    expect(cards[1]).toMatchObject({ buttonLabel: "구매하러 가기", desc: "설명", imageUrl: IMG(4) });
  });

  it("자리끼리 섞이지 않는다: footer·lookbook 배너는 메인 슬라이드·띠 배너에 나오지 않는다", async () => {
    expect(await getHeroBanners()).toEqual([]);
    expect(await getStripBanner()).toBeNull();
  });

  it("메인 슬라이드의 문구 위치 9가지가 그대로 저장되어 나온다. 안 정하면 왼쪽·기본", async () => {
    const aligns = ["left", "center", "right"] as const;
    const valigns = ["top", "middle", "bottom"] as const;
    let n = 0;
    for (const textAlign of aligns) for (const textValign of valigns) await createRow(tables.banners, banner({ position: "hero", title: `${textAlign}-${textValign}`, textAlign, textValign, sortOrder: ++n }));
    await createRow(tables.banners, banner({ position: "hero", title: "default", sortOrder: 99 }));
    const hero = await getHeroBanners();
    expect(hero).toHaveLength(10);
    expect(new Set(hero.slice(0, 9).map((b) => `${b.textAlign}-${b.textValign}`)).size).toBe(9);
    for (const b of hero.slice(0, 9)) expect(b.title).toBe(`${b.textAlign}-${b.textValign}`);
    expect(hero[9]).toMatchObject({ textAlign: "left", textValign: "auto" });
    expect(bannerInput.safeParse({ position: "hero", title: "x", href: "/", textAlign: "justify" }).success).toBe(false);
  });
});

describe("메인 FAQ · 팝업", () => {
  it("'메인 화면에도 보이기'를 켠 질문만 featured 로 나온다 (숨긴 질문은 빠진다)", async () => {
    await createRow(tables.faqs, faqInput.parse({ category: "배송", question: "언제 오나요", answer: "보통 이틀 걸립니다", featured: true, sortOrder: 1 }));
    await createRow(tables.faqs, faqInput.parse({ category: "기타", question: "다른 질문", answer: "답변입니다", sortOrder: 2 }));
    await createRow(tables.faqs, faqInput.parse({ category: "기타", question: "숨긴 질문", answer: "답변입니다", featured: true, active: false }));
    const all = await getPublicFaqs();
    expect(all.map((f) => f.question)).toEqual(["언제 오나요", "다른 질문"]);
    expect(all.filter((f) => f.featured).map((f) => f.question)).toEqual(["언제 오나요"]);
  });

  it("팝업은 노출 중인 것 3개까지만 순서대로 나온다", async () => {
    for (let i = 1; i <= 4; i++) await createRow(tables.popups, popupInput.parse({ title: `팝업 ${i}`, content: "내용", sortOrder: i }));
    await createRow(tables.popups, popupInput.parse({ title: "숨김", content: "내용", sortOrder: 0, active: false }));
    const open = await getActivePopups();
    expect(open.map((p) => p.title)).toEqual(["팝업 1", "팝업 2", "팝업 3"]);
    expect(new Set(open.map((p) => p.version)).size).toBe(3);
  });
});
