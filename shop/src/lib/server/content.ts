// 배너·팝업·FAQ·공지사항·약관/안내문 (관리자 > 콘텐츠). 쇼핑몰 화면은 캐시해서 읽고, 관리자가 바꾸면 바로 비운다.
import { and, asc, desc, eq, isNull, lte, gt, or, type SQL } from "drizzle-orm";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import type { Banner } from "@/lib/commerce/types";
import { IMAGE_LINE } from "@/components/content/RichText";
import { FAQ_CATEGORIES } from "@/lib/faq";
import { categoryChain, resolveDetailCommon } from "@/lib/detail-common";
import { notFound } from "./errors";
import { isUploadedImageUrl } from "./uploads";

const { banners, popups, notices, faqs, contentPages, detailBlocks } = schema;
export const CONTENT_TAG = "content";

export const PAGE_KEYS = {
  terms: { title: "이용약관", path: "/terms", legal: true },
  privacy: { title: "개인정보처리방침", path: "/privacy", legal: true },
  shipping_guide: { title: "배송 안내", path: null, legal: false },
  return_guide: { title: "교환·반품 안내", path: null, legal: false },
} as const;
export type PageKey = keyof typeof PAGE_KEYS;
export const isPageKey = (k: string): k is PageKey => k in PAGE_KEYS;


const bust = () => revalidateTag(CONTENT_TAG, { expire: 0 });

// ------------------------------------------------------------------ 입력 검증

/** 우리 사이트 주소(/…) 또는 https 주소만. //evil.com, javascript: 같은 건 막는다 */
const link = z
  .string()
  .trim()
  .max(300)
  .refine((v) => (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")) || /^https:\/\/[^\s/]+\.[^\s]+$/.test(v), "주소는 / 로 시작하는 사이트 안 주소나 https:// 주소만 쓸 수 있습니다.");
export const image = z
  .string()
  .trim()
  .max(500)
  .refine((v) => isUploadedImageUrl(v), "이미지는 관리자 화면에서 올린 파일만 쓸 수 있습니다.")
  .nullable();
/** 모션 배너 HTML 파일 내용. undefined = 그대로 둠, null = 지움 */
export const BANNER_HTML_MAX = 500_000;
const bannerHtml = z.string().max(BANNER_HTML_MAX, "HTML 파일은 500KB 까지 올릴 수 있습니다.").nullable().optional();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "색은 #rrggbb 형식이어야 합니다.").transform((v) => v.toLowerCase());
/** datetime-local 값(한국 시간) → Date. 빈 값이면 null */
const kstDateTime = z
  .union([z.literal(""), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "날짜 형식이 올바르지 않습니다.")])
  .transform((v) => (v ? new Date(`${v}:00+09:00`) : null));
const period = <T extends { startsAt: Date | null; endsAt: Date | null }>(v: T) => !v.startsAt || !v.endsAt || v.startsAt < v.endsAt;
const periodMsg = { message: "끝나는 시각은 시작 시각보다 뒤여야 합니다.", path: ["endsAt"] };

export const bannerInput = z
  .object({
    position: z.enum(["hero", "strip", "footer", "lookbook"]),
    eyebrow: z.string().trim().max(40).default(""),
    title: z.string().trim().min(1, "제목을 입력하세요.").max(80),
    subtitle: z.string().trim().max(120).default(""),
    href: link,
    imageUrl: image.default(null),
    mobileImageUrl: image.default(null),
    html: bannerHtml,
    mobileHtml: bannerHtml,
    hideText: z.boolean().default(false),
    textAlign: z.enum(["left", "center", "right"]).default("left"),
    textValign: z.enum(["auto", "top", "middle", "bottom"]).default("auto"),
    bgFrom: color.default("#f3f4f6"),
    bgTo: color.default("#e5e7eb"),
    dark: z.boolean().default(false),
    sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
    active: z.boolean().default(true),
    startsAt: kstDateTime.default(null),
    endsAt: kstDateTime.default(null),
  })
  .refine(period, periodMsg)
  .refine((v) => v.position !== "footer" || v.imageUrl, { message: "푸터 위 배너는 이미지가 있어야 합니다.", path: ["imageUrl"] });

export const popupInput = z
  .object({
    title: z.string().trim().min(1, "제목을 입력하세요.").max(60),
    content: z.string().trim().max(1000).default(""),
    imageUrl: image.default(null),
    href: z.union([z.literal(""), z.null(), link]).transform((v) => v || null).default(null),
    sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
    active: z.boolean().default(true),
    startsAt: kstDateTime.default(null),
    endsAt: kstDateTime.default(null),
  })
  .refine(period, periodMsg)
  .refine((v) => v.content || v.imageUrl, { message: "내용이나 이미지 중 하나는 있어야 합니다.", path: ["content"] });

export const noticeInput = z.object({
  title: z.string().trim().min(2, "제목을 입력하세요.").max(120),
  content: z
    .string()
    .trim()
    .min(2, "내용을 입력하세요.")
    .max(20_000)
    // 사진 줄(![설명](주소))은 관리자 화면에서 올린 사진만
    .refine(
      (v) => v.split(/\r?\n/).every((line) => {
        const m = IMAGE_LINE.exec(line.trim());
        return !m || isUploadedImageUrl(m[2]);
      }),
      "사진은 '사진 넣기'로 올린 것만 넣을 수 있습니다.",
    ),
  pinned: z.boolean().default(false),
  active: z.boolean().default(true),
});

export const faqInput = z.object({
  category: z.enum(FAQ_CATEGORIES, "분류를 고르세요."),
  question: z.string().trim().min(2, "질문을 입력하세요.").max(200),
  answer: z.string().trim().min(2, "답변을 입력하세요.").max(5_000),
  /** 메인 화면 '자주 묻는 질문'에도 보일지 */
  featured: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  active: z.boolean().default(true),
});

export const pageInput = z.object({
  content: z.string().max(100_000),
  effectiveDate: z.union([z.literal(""), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).transform((v) => v || null).default(null),
});

// ------------------------------------------------------------------ 쇼핑몰 화면 (캐시)

/** 노출 기간 안 (캐시 시점 기준이라 예약 시각은 몇 분 안에 반영된다) */
const live = (t: typeof banners | typeof popups, now: Date): SQL =>
  and(eq(t.active, true), or(isNull(t.startsAt), lte(t.startsAt, now)), or(isNull(t.endsAt), gt(t.endsAt, now)))!;

/** 모션 배너 HTML 을 내려주는 주소 (app/slide-html/[id]). 주소에 banner·ad 같은 말이 들어가면 광고 차단 프로그램이 막으므로 쓰지 않는다. v 는 고칠 때마다 바뀌어 브라우저 캐시를 새로 받게 한다 */
export const bannerHtmlUrl = (id: number, kind: "pc" | "mobile", updatedAt: Date) => `/slide-html/${id}?${kind === "mobile" ? "m=1&" : ""}v=${updatedAt.getTime()}`;

/** 모션 배너 HTML 내용. 모바일용이 없으면 PC 용을, PC 용이 없으면 모바일용을 준다 */
export async function getBannerHtml(id: number, kind: "pc" | "mobile") {
  const [row] = await db.select({ html: banners.html, mobileHtml: banners.mobileHtml }).from(banners).where(eq(banners.id, id));
  if (!row) return null;
  return (kind === "mobile" ? (row.mobileHtml ?? row.html) : (row.html ?? row.mobileHtml)) ?? null;
}

const toBanner = (b: typeof banners.$inferSelect): Banner => ({
  id: String(b.id),
  eyebrow: b.eyebrow || undefined,
  title: b.title,
  subtitle: b.subtitle || undefined,
  href: b.href,
  imageUrl: b.imageUrl ?? undefined,
  mobileImageUrl: b.mobileImageUrl ?? undefined,
  htmlUrl: b.html || b.mobileHtml ? bannerHtmlUrl(b.id, b.html ? "pc" : "mobile", b.updatedAt) : undefined,
  mobileHtmlUrl: b.mobileHtml ? bannerHtmlUrl(b.id, "mobile", b.updatedAt) : undefined,
  hideText: b.hideText,
  background: `linear-gradient(135deg, ${b.bgFrom} 0%, ${b.bgTo} 100%)`,
  dark: b.dark,
  textAlign: b.textAlign as Banner["textAlign"],
  textValign: b.textValign as Banner["textValign"],
});

export async function getHeroBanners(): Promise<Banner[]> {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("minutes");
  const rows = await db
    .select()
    .from(banners)
    .where(and(eq(banners.position, "hero"), live(banners, new Date())))
    .orderBy(asc(banners.sortOrder), asc(banners.id));
  return rows.map(toBanner);
}

export async function getStripBanner(): Promise<(Banner & { buttonLabel: string }) | null> {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("minutes");
  const [row] = await db
    .select()
    .from(banners)
    .where(and(eq(banners.position, "strip"), live(banners, new Date())))
    .orderBy(asc(banners.sortOrder), asc(banners.id))
    .limit(1);
  return row ? { ...toBanner(row), buttonLabel: row.eyebrow || "바로가기" } : null;
}

export type LookbookItem = { id: string; title: string; desc: string; href: string; imageUrl: string | null; background: string; buttonLabel: string };

/** 메인 갤러리(룩북) 카드 (관리자 > 배너 관리). 노출 중인 것을 순서대로. 구역 제목은 settings.lookbook */
export async function getLookbook(): Promise<LookbookItem[]> {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("minutes");
  const rows = await db
    .select()
    .from(banners)
    .where(and(eq(banners.position, "lookbook"), live(banners, new Date())))
    .orderBy(asc(banners.sortOrder), asc(banners.id))
    .limit(12);
  return rows.map((b) => ({
    id: String(b.id),
    title: b.title,
    desc: b.subtitle,
    href: b.href,
    imageUrl: b.imageUrl,
    background: `linear-gradient(135deg, ${b.bgFrom} 0%, ${b.bgTo} 100%)`,
    buttonLabel: b.eyebrow || "구매하러 가기",
  }));
}

/** 푸터 바로 위 이미지 배너 (노출 중인 첫 번째 하나). 이미지는 원본 비율 그대로 화면 폭에 맞춰 줄어든다 */
export async function getFooterBanner(): Promise<{ title: string; href: string; imageUrl: string; mobileImageUrl: string | null } | null> {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("minutes");
  const [row] = await db
    .select()
    .from(banners)
    .where(and(eq(banners.position, "footer"), live(banners, new Date())))
    .orderBy(asc(banners.sortOrder), asc(banners.id))
    .limit(1);
  return row?.imageUrl ? { title: row.title, href: row.href, imageUrl: row.imageUrl, mobileImageUrl: row.mobileImageUrl } : null;
}

export type PublicPopup = { id: number; version: string; title: string; content: string; imageUrl: string | null; href: string | null };

export async function getActivePopups(): Promise<PublicPopup[]> {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("minutes");
  const rows = await db
    .select()
    .from(popups)
    .where(live(popups, new Date()))
    .orderBy(asc(popups.sortOrder), asc(popups.id))
    .limit(3);
  // version: 내용을 고치면 '오늘 하루 보지 않기'를 눌렀던 고객에게도 다시 보이게
  return rows.map((p) => ({ id: p.id, version: `${p.id}-${p.updatedAt.getTime()}`, title: p.title, content: p.content, imageUrl: p.imageUrl, href: p.href }));
}

/** 공지 목록 (고정 글 먼저, 그다음 최신순). 본문은 뺀다 */
export async function getPublicNotices() {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("hours");
  return db
    .select({ id: notices.id, title: notices.title, pinned: notices.pinned, createdAt: notices.createdAt })
    .from(notices)
    .where(eq(notices.active, true))
    .orderBy(desc(notices.pinned), desc(notices.createdAt), desc(notices.id))
    .limit(300);
}

export async function getPublicNotice(id: number) {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("hours");
  const [row] = await db
    .select({ id: notices.id, title: notices.title, content: notices.content, pinned: notices.pinned, createdAt: notices.createdAt })
    .from(notices)
    .where(and(eq(notices.id, id), eq(notices.active, true)));
  return row ?? null;
}

export type PublicFaq = { id: number; category: string; question: string; answer: string; featured: boolean };

/** 자주 묻는 질문 (정한 순서, 평면 배열). 분류로 묶는 것은 화면이 한다. featured = 메인 화면에도 노출 */
export async function getPublicFaqs(): Promise<PublicFaq[]> {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("hours");
  return db
    .select({ id: faqs.id, category: faqs.category, question: faqs.question, answer: faqs.answer, featured: faqs.featured })
    .from(faqs)
    .where(eq(faqs.active, true))
    .orderBy(asc(faqs.sortOrder), asc(faqs.id));
}

export async function getContentPage(key: PageKey) {
  "use cache";
  cacheTag(CONTENT_TAG);
  cacheLife("hours");
  const [row] = await db
    .select({ title: contentPages.title, content: contentPages.content, effectiveDate: contentPages.effectiveDate })
    .from(contentPages)
    .where(eq(contentPages.key, key));
  return row ?? { title: PAGE_KEYS[key].title, content: "", effectiveDate: null };
}

/** 상세페이지 공통 상단·하단 이미지 */
export const DETAIL_POSITIONS = {
  top: { label: "공통 상단 이미지", hint: "예: 잠깐! 주의해 주세요" },
  bottom: { label: "공통 하단 이미지", hint: "예: Q&A·문의 안내" },
} as const;
export type DetailPosition = keyof typeof DETAIL_POSITIONS;
export const isDetailPosition = (k: string): k is DetailPosition => k in DETAIL_POSITIONS;
export type DetailBlocks = Record<DetailPosition, string[]>;

export const detailBlockInput = z.object({
  images: z.array(image.unwrap()).max(10, "이미지는 10장까지 넣을 수 있습니다."),
  /** 분류별 이미지면 분류 id. 없거나 "" 이면 전체 공통 */
  categoryId: z.string().trim().max(100).default(""),
});

/**
 * 공통 상단·하단 이미지. categoryId(상품의 분류)를 주면 그 분류 → 상위 분류 순으로 분류별 이미지를 먼저 찾고,
 * 없으면 전체 공통을 쓴다 (lib/detail-common.ts). 안 주면 전체 공통.
 */
export async function getDetailBlocks(categoryId?: string | null): Promise<DetailBlocks> {
  "use cache";
  // 분류의 상위가 바뀌면 고르는 결과도 바뀌므로 상품·분류 캐시 태그("catalog" = commerce/db 의 CATALOG_TAG)도 건다
  cacheTag(CONTENT_TAG, "catalog");
  cacheLife("hours");
  const rows = await db.select({ position: detailBlocks.position, categoryId: detailBlocks.categoryId, images: detailBlocks.images }).from(detailBlocks);
  // 분류별 이미지를 하나도 안 만든 상점은 분류를 읽지 않는다
  const scoped = !!categoryId && rows.some((r) => r.categoryId !== "" && r.images.length > 0);
  const chain = scoped ? categoryChain(await db.select({ id: schema.categories.id, parentId: schema.categories.parentId }).from(schema.categories), categoryId) : [];
  return resolveDetailCommon(rows, chain);
}

/** 관리자 화면용: 저장된 공통 이미지 줄 전부 (전체 공통 + 분류별) */
export const listDetailBlockRows = () =>
  db.select({ position: detailBlocks.position, categoryId: detailBlocks.categoryId, images: detailBlocks.images, updatedAt: detailBlocks.updatedAt }).from(detailBlocks);

// ------------------------------------------------------------------ 관리자

export const listAdminBanners = () => db.select().from(banners).orderBy(asc(banners.position), asc(banners.sortOrder), asc(banners.id));
export const listAdminPopups = () => db.select().from(popups).orderBy(desc(popups.active), asc(popups.sortOrder), asc(popups.id));
export const listAdminNotices = () => db.select().from(notices).orderBy(desc(notices.pinned), desc(notices.createdAt), desc(notices.id));
export const listAdminFaqs = () => db.select().from(faqs).orderBy(asc(faqs.category), asc(faqs.sortOrder), asc(faqs.id));
export const listAdminPages = () => db.select().from(contentPages);

type Table = typeof banners | typeof popups | typeof notices | typeof faqs;
const LABEL = new Map<Table, string>([
  [banners, "배너"],
  [popups, "팝업"],
  [notices, "공지"],
  [faqs, "FAQ"],
]);

export async function createRow<T extends Table>(t: T, values: T["$inferInsert"]) {
  const [row] = await db.insert(t).values(values as never).returning({ id: t.id });
  bust();
  return row.id;
}

export async function updateRow<T extends Table>(t: T, id: number, values: Partial<T["$inferInsert"]>) {
  const done = await db
    .update(t)
    .set({ ...values, updatedAt: new Date() } as never)
    .where(eq(t.id, id))
    .returning({ id: t.id });
  if (!done.length) throw notFound(LABEL.get(t)!);
  bust();
}

export async function deleteRow(t: Table, id: number) {
  const done = await db.delete(t).where(eq(t.id, id)).returning({ id: t.id });
  if (!done.length) throw notFound(LABEL.get(t)!);
  bust();
}

/** 약관·안내문 저장. 바꾸기 전 내용을 돌려줘 기록(admin_logs)에 남길 수 있게 한다 */
export async function savePage(adminId: number, key: PageKey, input: z.infer<typeof pageInput>) {
  const [before] = await db.select().from(contentPages).where(eq(contentPages.key, key));
  await db
    .insert(contentPages)
    .values({ key, title: PAGE_KEYS[key].title, content: input.content, effectiveDate: input.effectiveDate, updatedBy: adminId })
    .onConflictDoUpdate({
      target: contentPages.key,
      set: { content: input.content, effectiveDate: input.effectiveDate, updatedBy: adminId, updatedAt: new Date() },
    });
  bust();
  return before ?? null;
}

/**
 * 공통 상단·하단 이미지 저장. 바꾸기 전 목록을 돌려준다.
 * categoryId "" = 전체 공통. 분류 id 를 주면 그 분류(와 하위 분류) 상품에만 쓰는 이미지이고, 비워서 저장하면 그 줄을 지워 전체 공통으로 돌아간다.
 */
export async function saveDetailBlock(adminId: number, position: DetailPosition, images: string[], categoryId = "") {
  if (categoryId) {
    const [cat] = await db.select({ id: schema.categories.id }).from(schema.categories).where(eq(schema.categories.id, categoryId));
    if (!cat) throw notFound("분류");
  }
  const where = and(eq(detailBlocks.position, position), eq(detailBlocks.categoryId, categoryId));
  const [before] = await db.select({ images: detailBlocks.images }).from(detailBlocks).where(where);
  if (categoryId && !images.length) await db.delete(detailBlocks).where(where);
  else
    await db
      .insert(detailBlocks)
      .values({ position, categoryId, images, updatedBy: adminId })
      .onConflictDoUpdate({ target: [detailBlocks.position, detailBlocks.categoryId], set: { images, updatedBy: adminId, updatedAt: new Date() } });
  bust();
  return before?.images ?? [];
}

export const tables = { banners, popups, notices, faqs };
