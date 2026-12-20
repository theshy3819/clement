// 내려받은 Cafe24 원본(.data/cafe24/raw)을 새 쇼핑몰 DB 에 넣는다. 순서: 분류 → 상품(사진 포함) → 할인 혜택 → 회원(적립금 포함) → 후기.
//
// 사용법 (먼저 미리보기, 확인 후 --apply):
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/load.ts                          미리보기: 무엇이 들어가고 무엇이 빠지는지만 보여 준다 (DB·저장소 변경 없음)
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/load.ts -- --apply               실제로 넣는다
//   --only=products,reviews                      일부만 (categories, products, benefits, customers, reviews)
//   --only=benefits                              할인 혜택만 다시 맞춘다: Cafe24 할인율을 새 쇼핑몰 고객 혜택으로 (상품 정보·재고는 그대로)
//   --limit=20                                   상품·회원·후기를 앞에서 20개씩만 (시험 삼아 넣어 볼 때)
//   --products=35,1919                           이 Cafe24 상품번호만 넣는다 (일부만 다시 넣을 때, --only=products 와 함께)
//   --displayed-only                          Cafe24 에서 진열 중인 상품만 넣는다 (진열 안 함 상품과 그 후기는 옮기지 않는다)
//   --storage-urls                               로컬에 옮겨 둔 사진을 Storage 주소로 넣는다 (cafe24:upload-images 로 올린 뒤)
//   --new-only                                   이미 옮긴 것은 건드리지 않고 새로 생긴 것만 넣는다 (새 쇼핑몰 를 연 뒤에는 꼭 이 옵션으로)
//   --marketing=both|either|none                 광고 수신 동의로 볼 기준. both(기본)=문자·메일 둘 다 동의, either=하나라도 동의
//   --no-points                                  적립금 잔액을 옮기지 않는다
//   --category-alias=wallet:wallet2,wear-pants:wear  대응표(category-map.json)의 분류 id 가 이 DB 에서 다른 id 일 때 바꿔 읽는다
//   --default-rating=5                           별점 없는 후기에 줄 별점 (기본: 별점 없는 후기는 넣지 않는다)
//
// - 여러 번 실행해도 중복되지 않는다 (Cafe24 상품번호·회원 아이디·게시글 번호로 찾아 고친다).
//   다만 다시 실행하면 새 쇼핑몰 에서 고친 상품 정보·재고가 Cafe24 값으로 덮인다. 그게 싫으면 --new-only.
// - 회원 비밀번호는 Cafe24 가 주지 않는다. 비밀번호 없는 계정으로 들어가고, 회원이 '비밀번호 찾기'로 새로 정한다.
// - 결과는 .data/cafe24/report.json 에 남는다 (빠진 항목과 이유).
import { readFileSync } from "node:fs";
import path from "node:path";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { DEFAULT_BADGES } from "../../src/lib/badges";
import { MAX_DETAIL_IMAGES } from "../../src/lib/image";
import { benefitCalc } from "../../src/lib/price-rules";
import { db, schema } from "../../src/lib/db";
import { applyProductUpdate, insertProduct } from "../../src/lib/server/admin/products";
import { storagePublicBase } from "../../src/lib/server/uploads";
import { productInput } from "../../src/lib/server/admin/validation";
import { NO_PASSWORD } from "../../src/lib/server/customer/auth";
import { shopUrl } from "./lib/client";
import { parseArgs, readRaw, workDir, writeJson } from "./lib/files";
import { absoluteUrl, extractImages, htmlToText } from "./lib/html";
import { ImageMover } from "./lib/images";
import type { RawArticle, RawCategory, RawCustomer, RawDiscount, RawProduct, RawReviews, RawVariant } from "./lib/types";

const { categories, products, customers, reviews, pointLedger, benefits, benefitProducts } = schema;

const args = parseArgs();
const apply = args.has("apply");
const newOnly = args.has("new-only");
const displayedOnly = args.has("displayed-only");
const storageBase = args.has("storage-urls") ? storagePublicBase() : null;
if (args.has("storage-urls") && !storageBase) throw new Error("--storage-urls 는 SUPABASE_URL 이 있어야 합니다 (.env.local).");
const only = args.list("only");
const want = (step: string) => !only || only.includes(step);
const limit = Number(args.get("limit") ?? Infinity);
const onlyProducts = args.list("products")?.map(Number);
/** 상세 이미지 한도. 관리자 검증(validation.ts)과 같다 */
const MAX_DETAIL = MAX_DETAIL_IMAGES;
const marketingRule = args.get("marketing") ?? "both";
const defaultRating = args.get("default-rating") ? Number(args.get("default-rating")) : null;

const POINT_REF = "cafe24:migrate";
/** 옮겨 온 상품·회원·후기의 external_id 는 "cafe24:{원래 번호}" */
const EXT = "cafe24:";
const extId = (no: number | string) => `${EXT}${no}`;
const fromExt = (v: string | null) => (v?.startsWith(EXT) ? v.slice(EXT.length) : null);
const noFromExt = (v: string | null) => {
  const n = fromExt(v);
  return n != null && /^\d+$/.test(n) ? Number(n) : null;
};
const FALLBACK_CATEGORY = "c24-etc";
const DRY_IMAGE = "/uploads/dry-run.webp";

// ---------------------------------------------------------------- 결과 기록

type Note = { step: string; id: string | number; message: string };
const notes: Note[] = [];
const counts: Record<string, Record<string, number>> = {};
const count = (step: string, key: string, n = 1) => ((counts[step] ??= {})[key] = (counts[step][key] ?? 0) + n);
const note = (step: string, id: string | number, message: string) => notes.push({ step, id, message });

const mover = new ImageMover();

// ---------------------------------------------------------------- 공통 도구

/** Cafe24 날짜 (시간대 표시가 없으면 한국 시간으로 본다) */
function parseDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const iso = /(?:z|[+-]\d\d:?\d\d)$/i.test(s) ? s : `${s.trim().replace(" ", "T")}+09:00`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

const won = (v: string | number | null | undefined) => Math.round(Number(v ?? 0)) || 0;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const abs = (src: string | null | undefined) => (src ? absoluteUrl(src, shopUrl()) : null);

/** 옮긴 사진의 새 쇼핑몰 주소. 미리보기에서는 가짜 주소(검증용), 실패한 사진은 null */
const moved = (url: string) => {
  if (!apply) return DRY_IMAGE;
  const stored = mover.known(url);
  if (!stored) return null;
  // --storage-urls: 로컬에 옮겨 둔 사진을 cafe24:upload-images 로 Storage 에 올린 뒤, DB 에는 Storage 주소로 넣는다
  return storageBase && stored.startsWith("/uploads/") ? storageBase + stored.slice("/uploads/".length) : stored;
};

async function moveImages(step: string, urls: string[]) {
  const todo = [...new Set(urls)].filter((u) => !mover.known(u));
  count(step, "옮길 사진", todo.length);
  if (!apply || !todo.length) return;
  console.log(`  사진 ${todo.length}장을 옮기는 중…`);
  await mover.moveAll(todo, (done, total) => {
    if (done % 100 === 0 || done === total) console.log(`  사진 ${done}/${total}`);
  });
}

// ---------------------------------------------------------------- 분류

type CategoryRule = { name?: string; category: string | null; fallback?: string; badge?: string; brand?: string; promo?: boolean };
type CategoryMap = { create?: { id: string; name: string; parentId: string | null; sort?: number }[]; map: Record<string, CategoryRule> };
type CategoryPlan = {
  /** Cafe24 분류번호 → 규칙 */
  rules: Map<number, CategoryRule>;
  /** 새 쇼핑몰 분류 id → 위 분류 id (대분류는 null). 새로 만들 분류 포함 */
  parents: Map<string, string | null>;
  rows: (typeof categories.$inferInsert)[];
};

/** --category-alias: 대응표의 분류 id → 이 DB 의 분류 id (관리자에서 분류를 고쳐 id 가 달라졌을 때) */
const categoryAlias = new Map((args.list("category-alias") ?? []).map((pair) => pair.split(":") as [string, string]));
const aliased = (id: string) => categoryAlias.get(id) ?? id;
const unaliased = (id: string) => [...categoryAlias].find(([, to]) => to === id)?.[0] ?? id;

/** 분류 대응표. 상점마다 다르므로 저장소에 두지 않고 작업 폴더(.data/cafe24)에 직접 만들어 둔다 (--category-map=경로 로 바꿀 수 있다) */
const CATEGORY_MAP_FILE = path.resolve(args.get("category-map") ?? path.join(workDir(), "category-map.json"));

/**
 * Cafe24 분류를 새 쇼핑몰 에 이미 있는 분류에 연결한다 (category-map.json).
 * Cafe24 분류를 그대로 새로 만들면 새 쇼핑몰 메뉴와 겹치므로, 대응표에 적힌 분류만 쓰고 없는 것만 새로 만든다.
 */
async function planCategories(raw: RawCategory[]): Promise<CategoryPlan> {
  const file = JSON.parse(readFileSync(CATEGORY_MAP_FILE, "utf8")) as CategoryMap;
  const existing = await db.select({ id: categories.id, parentId: categories.parentId }).from(categories);
  const parents = new Map<string, string | null>(existing.map((c) => [c.id, c.parentId]));
  const rows: CategoryPlan["rows"] = [];
  for (const c of file.create ?? []) {
    if (c.parentId && !parents.has(c.parentId)) throw new Error(`category-map.json: 새 분류 '${c.id}' 의 위 분류 '${c.parentId}' 이(가) 새 쇼핑몰 에 없습니다.`);
    if (!parents.has(c.id)) rows.push({ id: c.id, name: c.name, parentId: c.parentId, sort: c.sort ?? 0, visible: true });
    parents.set(c.id, c.parentId);
  }
  const rules = new Map<number, CategoryRule>();
  for (const [no, entry] of Object.entries(file.map)) {
    const rule = { ...entry, category: entry.category && aliased(entry.category), ...(entry.fallback ? { fallback: aliased(entry.fallback) } : {}) };
    for (const target of [rule.category, rule.fallback]) {
      if (target && !parents.has(target)) throw new Error(`category-map.json: Cafe24 분류 ${no} 이(가) 가리키는 새 쇼핑몰 분류 '${target}' 이(가) 없습니다.`);
    }
    if (rule.badge && !DEFAULT_BADGES.some((b) => b.id === rule.badge)) throw new Error(`category-map.json: Cafe24 분류 ${no} 의 상품유형 '${rule.badge}' 은(는) 쓸 수 없습니다.`);
    rules.set(Number(no), rule);
  }
  for (const c of raw) {
    if (!rules.has(c.category_no)) note("categories", c.category_no, `'${c.category_name}': 대응표(category-map.json)에 없어 분류로 쓰지 않음`);
  }
  count("categories", "새 쇼핑몰 기존 분류에 연결", [...rules.values()].filter((r) => r.category).length);
  count("categories", "분류로 쓰지 않음 (상품유형·브랜드·빈 분류)", [...rules.values()].filter((r) => !r.category).length);
  return { rules, parents, rows };
}

async function loadCategories(plan: CategoryPlan) {
  count("categories", "새로 만드는 분류", plan.rows.length);
  if (!apply) return;
  // 대분류부터 (parent_id 참조). 분류를 알 수 없는 상품이 갈 '기타'(메뉴에는 숨김)도 만들어 둔다
  const rows = [...plan.rows].sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId));
  for (const r of rows) await db.insert(categories).values(r).onConflictDoNothing();
  await db.insert(categories).values({ id: FALLBACK_CATEGORY, name: "기타", visible: false, sort: 9999 }).onConflictDoNothing();
}

// ---------------------------------------------------------------- 상품

const KIND_WORDS: ["bag" | "wallet" | "shoes" | "acc", RegExp][] = [
  ["wallet", /지갑|월렛|wallet|카드\s?홀더|머니클립/i],
  ["bag", /가방|백팩|토트|크로스백|숄더백|클러치|브리프케이스|bag/i],
  ["shoes", /신발|슈즈|스니커|로퍼|부츠|샌들|슬리퍼|구두|shoes/i],
  ["acc", /액세서리|악세|acc|벨트|모자|양말|넥타이|시계|안경|선글라스|머플러|장갑|주얼리|반지|목걸이|팔찌/i],
];
/** 상품명으로 상품 종류를 짐작한다. 못 찾으면 null */
function guessKind(text: string) {
  for (const [kind, re] of KIND_WORDS) if (re.test(text)) return kind;
  return /티셔츠|반팔|긴팔|셔츠|니트|가디건|자켓|재킷|패딩|코트|팬츠|바지|데님|후드|맨투맨|점퍼|조끼|베스트/.test(text) ? ("wear" as const) : null;
}

/** 새 쇼핑몰 분류 → 상품 종류(상품정보고시 양식). 대분류 id 로 정한다 */
function kindOfCategory(id: string, parents: Map<string, string | null>) {
  const top = unaliased(id) === "wallet" ? "wallet" : (parents.get(id) ?? id);
  return top === "bag" || top === "wallet" || top === "shoes" || top === "wear" ? top : top === "acc" || top === "watch" ? ("acc" as const) : null;
}

/** 옵션 글자: 새 쇼핑몰 옵션에는 따옴표·<> 를 쓸 수 없고 40자까지 */
const optionText = (s: string) => htmlToText(s).replace(/["'<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40).trim();

function productImages(p: RawProduct) {
  const main = abs(p.detail_image);
  const extra = (p.additionalimages ?? [])
    .map((i) => abs(typeof i === "string" ? i : (i?.big ?? i?.medium ?? i?.small)))
    .filter((u): u is string => !!u && u !== main);
  const detail = extractImages(p.description)
    .map((u) => abs(u))
    .filter((u): u is string => !!u);
  return { main, extra: [...new Set(extra)], detail };
}

function planVariants(p: RawProduct) {
  const id = p.product_no;
  let unlimited = false;
  const base = (v: RawVariant | undefined) => {
    if (v?.use_inventory === "F") unlimited = true;
    return {
      sku: (v?.custom_variant_code || v?.variant_code || "").slice(0, 60),
      // Cafe24 '재고 관리 안 함'은 새 쇼핑몰 에 없으므로 넉넉한 수량으로 둔다
      stock: v?.use_inventory === "F" ? 999 : clamp(v?.quantity ?? 0, 0, 99_999),
      active: v?.display !== "F" && v?.selling !== "F",
    };
  };
  const all = p.variants ?? [];
  const withOptions = all.filter((v) => v.options?.length);
  if (!all.length) note("products", id, "옵션·재고 정보가 없어 재고 0 으로 넣음");

  let optionSubjects: string[] = [];
  let variants: { values?: string[]; sku: string; stock: number; active: boolean; priceDelta: number }[];
  if (!withOptions.length) {
    variants = [{ ...base(all[0]), active: true, priceDelta: 0 }];
  } else {
    const names = withOptions[0].options!.map((o, i) => optionText(o.name) || `옵션${i + 1}`);
    const uniform =
      names.length <= 6 &&
      new Set(names).size === names.length &&
      withOptions.every((v) => v.options!.length === names.length && v.options!.every((o, i) => (optionText(o.name) || `옵션${i + 1}`) === names[i]));
    if (!uniform) note("products", id, "옵션 구성이 조합형이 아니라(독립 선택형 등) '옵션' 한 단계로 합쳐 넣음 — 확인 필요");
    optionSubjects = uniform ? names : ["옵션"];
    const seen = new Set<string>();
    variants = [];
    for (const v of withOptions) {
      const values = uniform ? v.options!.map((o) => optionText(o.value)) : [optionText(v.options!.map((o) => `${o.name} ${o.value}`).join(" "))];
      const key = values.join("\u001f");
      if (values.some((x) => !x) || seen.has(key)) {
        note("products", id, `옵션 '${values.join(" / ")}' 이(가) 비었거나 중복이라 건너뜀`);
        continue;
      }
      seen.add(key);
      variants.push({ values, ...base(v), priceDelta: clamp(won(v.additional_amount), -1_000_000, 1_000_000) });
    }
    if (!variants.length) {
      optionSubjects = [];
      variants = [{ ...base(undefined), stock: 0, priceDelta: 0 }];
      note("products", id, "쓸 수 있는 옵션이 없어 옵션 없는 상품(재고 0)으로 넣음");
    }
  }
  if (unlimited) count("products", "재고 관리 안 함 → 재고 999");
  if (p.options?.use_additional_option === "T") note("products", id, "추가 입력 옵션(문구 입력 등)은 옮기지 않음");
  return { optionSubjects, variants };
}

/** Cafe24 상품번호 → 할인가 (raw/discounts.json: 할인 혜택이 걸린 값). 파일이 없으면 비어 있다 */
const discountByNo = new Map(
  (readRaw<RawDiscount[]>("discounts") ?? []).map((d) => [d.product_no, won(d.discountprice?.pc_discount_price) || won(d.discountprice?.mobile_discount_price)]),
);

/**
 * 가격: 정가 = 소비자가와 판매가 중 높은 쪽, 상시 할인가 = 소비자가보다 낮은 판매가.
 * 할인 혜택이 걸린 값(discount)은 상시 할인가로 넣지 않고 새 쇼핑몰 고객 혜택으로 옮긴다 (loadBenefits). 그래야 종료일에 할인이 풀린다.
 * percent: 그 할인가를 '정가에서 N%' 로 정확히 만들 수 있으면 N, 아니면 null (금액 할인·절사 단위가 있는 혜택)
 */
function planPrice(p: RawProduct) {
  const selling = won(p.price);
  const retail = won(p.retail_price);
  const price = retail > selling ? retail : selling;
  const raw = discountByNo.get(p.product_no) ?? 0;
  const discount = raw > 0 && raw < selling ? raw : null;
  const pct = discount == null ? 0 : Math.round((1 - discount / price) * 100);
  const percent = discount != null && pct >= 1 && pct <= 99 && benefitCalc(price, { type: "percent", value: pct, unit: 1, rounding: "round" }) === discount ? pct : null;
  return { price, salePrice: retail > selling ? selling : null, discount, percent };
}

// ---------------------------------------------------------------- 혜택 (할인율)

const kst = (s: string) => new Date(`${s}:00+09:00`);
/** Cafe24 혜택 기간 (관리자 화면 기준). 혜택 조회 권한(mall.read_promotion)이 없어 화면을 보고 적었다 */
const BENEFIT_PERIOD = { startsAt: kst("2026-12-03T00:00"), endsAt: kst("2027-01-01T00:00") };
const DP_SALE_END = kst("2027-12-31T23:55");
/** 기본 분류 묶음·할인율 → Cafe24 혜택명. 여기 없는 조합은 '분류 이름 N%' 로 만들고 확인 항목에 남긴다 */
const BENEFIT_NAMES: Record<string, string> = {
  "bag:10": "가방 10%",
  "bag:20": "가방 20% (65만원 이상)",
  "bag:30": "가방 30% (100만원 이상)",
  "wear:10": "의류 10% (패딩제외)",
  "wear:20": "패딩 20%",
  "walletacc:10": "지갑, 악세사리 10%",
  "shoes:10": "신발 전체 10%",
};

/**
 * Cafe24 할인 혜택을 새 쇼핑몰 고객 혜택으로 옮긴다. Cafe24 는 혜택마다 '특정상품'을 묶어 두는데 그 목록은 받을 수 없으므로,
 * 상품별 할인가(raw/discounts.json)에서 할인율을 구해 기본 분류·할인율이 같은 상품끼리 혜택 하나로 묶는다.
 * - 같은 이름의 혜택이 이미 있으면 기간·할인율은 그대로 두고, Cafe24 에서 온 상품 목록만 다시 맞춘다 (새 쇼핑몰 에서 직접 담은 상품은 그대로).
 * - 예전에 상시 할인가로 넣어 둔 값(Cafe24 할인가와 같은 값)은 지운다. 남겨 두면 혜택이 끝나도 할인이 이어진다.
 * - 'N%' 로 정확히 안 떨어지는 할인가는 혜택으로 못 옮겨 상시 할인가로 넣는다.
 */
async function loadBenefits(raw: RawProduct[], planned: boolean) {
  if (!discountByNo.size) {
    note("benefits", "-", "할인가 파일(raw/discounts.json)이 없어 할인 혜택을 옮기지 않음. npx tsx --env-file-if-exists=.env.local scripts/cafe24/dump.ts -- --only=discounts 를 먼저 실행하세요.");
    return;
  }
  const existing = await db
    .select({ id: products.id, ext: products.externalId, price: products.price, salePrice: products.salePrice, categoryId: products.categoryId })
    .from(products)
    .where(like(products.externalId, `${EXT}%`));
  const byNo = new Map(existing.flatMap((e) => (noFromExt(e.ext) == null ? [] : [[noFromExt(e.ext)!, e] as const])));
  // 분류는 대응표가 아니라 DB 에 있는 그대로 본다 (상품이 이미 들어가 있는 분류)
  const cats = await db.select({ id: categories.id, name: categories.name, parentId: categories.parentId }).from(categories);
  const catNames = new Map(cats.map((c) => [c.id, c.name]));
  const parents = new Map(cats.map((c) => [c.id, c.parentId]));
  const groupOf = (categoryId: string) => {
    const top = parents.get(categoryId) ?? categoryId;
    return categoryId === "wallet" || top === "wallet" || top === "acc" ? "walletacc" : top;
  };

  type Group = { name: string; value: number; endsAt: Date; guessed: boolean; productIds: number[] };
  const groups = new Map<string, Group>();
  const clear: number[] = [];
  const bake: { id: number; salePrice: number }[] = [];
  const wanted = displayedOnly ? raw.filter((p) => p.display !== "F") : raw;
  const list = (onlyProducts ? wanted.filter((p) => onlyProducts.includes(p.product_no)) : wanted).slice(0, limit);
  for (const p of list) {
    const { price, discount, percent } = planPrice(p);
    if (discount == null) {
      count("benefits", "Cafe24 에 할인 없는 상품");
      continue;
    }
    const cur = byNo.get(p.product_no);
    if (!cur) {
      // 미리보기에서 상품을 함께 넣는 중이면 아직 DB 에 없다: 건수만 센다
      count("benefits", planned ? "할인 상품 (상품을 넣은 뒤 혜택에 담김)" : "새 쇼핑몰 에 없는 상품");
      continue;
    }
    if (cur.price !== price) {
      count("benefits", "새 쇼핑몰 에서 정가가 바뀌어 건너뜀");
      note("benefits", p.product_no, `정가가 다름 (Cafe24 ${price.toLocaleString()}원, 새 쇼핑몰 ${cur.price.toLocaleString()}원) — 할인을 옮기지 않음`);
      continue;
    }
    if (percent == null) {
      count("benefits", "N% 로 안 떨어져 상시 할인가로 넣음");
      note("benefits", p.product_no, `할인가 ${discount.toLocaleString()}원(정가 ${price.toLocaleString()}원)은 혜택으로 옮기지 못해 상시 할인가로 넣음`);
      if (cur.salePrice !== discount) bake.push({ id: cur.id, salePrice: discount });
      continue;
    }
    const group = groupOf(cur.categoryId);
    const key = `${group}:${percent}`;
    let g = groups.get(key);
    if (!g) {
      const known = BENEFIT_NAMES[key];
      const dp = group === "outlet";
      g = {
        name: known ?? (dp ? `(DP SALE) ${percent}%` : `${group === "walletacc" ? "지갑, 악세사리" : (catNames.get(group) ?? group)} ${percent}%`),
        value: percent,
        endsAt: dp ? DP_SALE_END : BENEFIT_PERIOD.endsAt,
        guessed: !known,
        productIds: [],
      };
      groups.set(key, g);
    }
    g.productIds.push(cur.id);
    count("benefits", "혜택에 담는 상품");
    if (cur.salePrice === discount) clear.push(cur.id);
    else if (cur.salePrice != null) note("benefits", p.product_no, `새 쇼핑몰 상시 할인가 ${cur.salePrice.toLocaleString()}원은 그대로 둠 (혜택가 ${discount.toLocaleString()}원과 비교해 싼 쪽이 쓰임)`);
  }
  count("benefits", "상시 할인가 지움 (혜택으로 대신함)", clear.length);

  const cafe24Ids = existing.map((e) => e.id);
  const have = new Map((await db.select({ id: benefits.id, name: benefits.name }).from(benefits)).map((b) => [b.name, b.id]));
  for (const g of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"))) {
    const id = have.get(g.name);
    count("benefits", id ? "있는 혜택의 상품 목록 맞춤" : "새로 만드는 혜택");
    count("benefits", `  ${g.name} (상품 수)`, g.productIds.length);
    if (g.guessed && !id) note("benefits", g.name, `혜택 이름·기간을 짐작해서 만듦 (상품 ${g.productIds.length}개) — 관리자 > 혜택에서 Cafe24 와 맞는지 확인`);
    if (!apply) continue;
    await db.transaction(async (tx) => {
      let bid = id;
      if (!bid) {
        [{ id: bid }] = await tx
          .insert(benefits)
          .values({ name: g.name, active: true, startsAt: BENEFIT_PERIOD.startsAt, endsAt: g.endsAt, type: "percent", value: g.value, unit: 1, rounding: "round", scope: "items" })
          .returning({ id: benefits.id });
      } else if (cafe24Ids.length) {
        await tx.delete(benefitProducts).where(and(eq(benefitProducts.benefitId, bid), inArray(benefitProducts.productId, cafe24Ids)));
      }
      await tx.insert(benefitProducts).values(g.productIds.map((productId) => ({ benefitId: bid!, productId }))).onConflictDoNothing();
    });
  }
  if (!apply) return;
  if (clear.length) await db.update(products).set({ salePrice: null, updatedAt: new Date() }).where(inArray(products.id, clear));
  for (const b of bake) await db.update(products).set({ salePrice: b.salePrice, updatedAt: new Date() }).where(eq(products.id, b.id));
}

function planProduct(p: RawProduct, cat: CategoryPlan, code: string | null) {
  const id = p.product_no;
  const name = htmlToText(p.product_name).replace(/\s+/g, " ").slice(0, 100);

  // 분류: 대응표로 새 쇼핑몰 분류를 찾는다. 하위 분류(구체적인 쪽)를 기본 분류로, 나머지는 추가 분류로
  const rules = (p.category ?? []).map((c) => cat.rules.get(c.category_no)).filter((r): r is CategoryRule => !!r);
  const direct = [...new Set(rules.map((r) => r.category).filter((c): c is string => !!c))];
  // 순서: 하위 분류 → 대분류 → 기획전 분류(아울렛 등). 기획전 분류는 다른 분류가 없을 때만 기본 분류가 된다
  const promo = new Set(rules.filter((r) => r.promo).map((r) => r.category));
  const rank = (c: string) => (promo.has(c) ? 2 : cat.parents.get(c) ? 0 : 1);
  direct.sort((a, b) => rank(a) - rank(b));
  // 하위 분류가 있으면 그 위 분류는 따로 넣지 않는다 (위 분류 화면에는 하위 분류 상품이 함께 나온다)
  let catIds = direct.filter((c) => !direct.some((o) => cat.parents.get(o) === c));
  if (!catIds.length) catIds = [...new Set(rules.map((r) => r.fallback).filter((c): c is string => !!c))].slice(0, 1);
  const byName = guessKind(name);
  if (!catIds.length && byName) {
    catIds = [aliased(byName)];
    note("products", id, `'${name}': 분류가 없어 상품명으로 '${byName}' 분류에 넣음 — 확인 필요`);
  }
  if (!catIds.length) note("products", id, `'${name}': 분류를 알 수 없어 '기타'(숨김 분류)에 넣음`);
  const badges = [...new Set(rules.map((r) => r.badge).filter((b): b is string => !!b))];
  const brand = rules.find((r) => r.brand)?.brand;

  const { price, salePrice } = planPrice(p);

  const img = productImages(p);
  const pick = (urls: string[], max: number, label: string) => {
    // 한도까지만 옮기므로(moveImages) 먼저 자른 뒤 옮겨진 주소로 바꾼다
    if (urls.length > max) note("products", id, `${label}가 ${urls.length}장이라 앞의 ${max}장만 넣음`);
    const wanted = urls.slice(0, max);
    const ok = wanted.map(moved).filter((u): u is string => !!u);
    if (ok.length < wanted.length) note("products", id, `${label} ${wanted.length - ok.length}장을 옮기지 못함`);
    return ok;
  };
  const mainUrl = img.main ? moved(img.main) : null;
  if (img.main && !mainUrl) note("products", id, "대표 이미지를 옮기지 못함");

  // 설명: 요약 설명 + 상세설명의 글자 (사진은 상세 이미지로 따로)
  const detailText = htmlToText(p.description);
  if (detailText) count("products", "상세설명에 글자가 있는 상품");
  const description = [htmlToText(p.summary_description || p.simple_description), detailText].filter(Boolean).join("\n\n").slice(0, 5000);

  return productInput.safeParse({
    name,
    code,
    kind: (catIds[0] && kindOfCategory(catIds[0], cat.parents)) || byName || "wear",
    categoryId: catIds[0] ?? FALLBACK_CATEGORY,
    extraCategoryIds: catIds.slice(1, 21),
    price,
    salePrice,
    description,
    imageUrl: mainUrl,
    images: pick(img.extra, 10, "추가 이미지"),
    detailImages: pick(img.detail, MAX_DETAIL, "상세 이미지"),
    badges,
    ...(brand ? { brand } : {}),
    status: p.display === "F" ? "hidden" : p.sold_out === "T" || p.selling === "F" ? "soldout" : "active",
    ...planVariants(p),
  });
}

async function loadProducts(raw: RawProduct[], cat: CategoryPlan) {
  const wanted = displayedOnly ? raw.filter((p) => p.display !== "F") : raw;
  if (displayedOnly) count("products", "진열 안 함이라 옮기지 않음", raw.length - wanted.length);
  const list = (onlyProducts ? wanted.filter((p) => onlyProducts.includes(p.product_no)) : wanted).slice(0, limit);
  const existing = (await db.select({ id: products.id, ext: products.externalId, code: products.code }).from(products)).map((e) => ({ ...e, no: noFromExt(e.ext) }));
  const idByNo = new Map(existing.filter((e) => e.no != null).map((e) => [e.no!, e.id]));
  // 상품코드는 쇼핑몰 안에서 하나뿐이어야 한다: 자체 상품코드가 겹치거나 못 쓰는 글자면 Cafe24 상품코드를 쓴다
  const codeOwner = new Map(existing.filter((e) => e.code).map((e) => [e.code!, e.no ?? -1]));
  const codeOk = (c: string | null | undefined, no: number): c is string => !!c && c.length <= 40 && /^[^\s,|]+$/.test(c) && (codeOwner.get(c) ?? no) === no;

  await moveImages(
    "products",
    list.filter((p) => !(newOnly && idByNo.has(p.product_no))).flatMap((p) => {
      const i = productImages(p);
      return [...(i.main ? [i.main] : []), ...i.extra.slice(0, 10), ...i.detail.slice(0, MAX_DETAIL)];
    }),
  );

  for (const p of list) {
    const id = idByNo.get(p.product_no);
    if (id && newOnly) {
      count("products", "이미 있어 건너뜀");
      continue;
    }
    const custom = p.custom_product_code?.trim();
    const code = codeOk(custom, p.product_no) ? custom : codeOk(p.product_code, p.product_no) ? p.product_code : null;
    if (custom && code !== custom) note("products", p.product_no, `자체 상품코드 '${custom}' 은(는) 겹치거나 쓸 수 없는 글자가 있어 ${code ?? "코드 없이"} 넣음`);
    if (code) codeOwner.set(code, p.product_no);

    const parsed = planProduct(p, cat, code);
    if (!parsed.success) {
      count("products", "넣지 못함");
      note("products", p.product_no, `'${p.product_name}': ${parsed.error.issues.map((i) => i.message).join("; ")}`);
      continue;
    }
    count("products", id ? "고침" : "새로 넣음");
    if (!apply) continue;
    try {
      await db.transaction(async (tx) => {
        const created = parseDate(p.created_date);
        if (id) {
          await applyProductUpdate(tx, id, parsed.data);
        } else {
          const newId = await insertProduct(tx, parsed.data);
          await tx
            .update(products)
            .set({ externalId: extId(p.product_no), ...(created ? { createdAt: created } : {}) })
            .where(eq(products.id, newId));
        }
      });
    } catch (e) {
      count("products", id ? "고침" : "새로 넣음", -1);
      count("products", "넣지 못함");
      note("products", p.product_no, `'${p.product_name}': ${e instanceof Error ? e.message : e}`);
    }
  }
}

// ---------------------------------------------------------------- 회원

const cleanEmail = (e: string | null | undefined) => {
  const v = e?.trim().toLowerCase() ?? "";
  return v.length <= 200 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : null;
};
const cleanPhone = (c: RawCustomer) => {
  for (const raw of [c.cellphone, c.phone]) {
    const digits = (raw ?? "").replace(/\D/g, "");
    if (/^0\d{8,10}$/.test(digits)) return digits;
  }
  return "";
};
const loginTime = (c: RawCustomer) => parseDate(c.last_login_date)?.getTime() ?? 0;

function marketingAgreed(c: RawCustomer) {
  const sms = c.sms === "T";
  const mail = c.news_mail === "T";
  return marketingRule === "none" ? false : marketingRule === "either" ? sms || mail : sms && mail;
}

async function loadCustomers(raw: RawCustomer[]) {
  const list = raw.slice(0, limit);
  const existing = (await db.select({ id: customers.id, email: customers.email, ext: customers.externalId }).from(customers)).map((e) => ({ ...e, memberId: fromExt(e.ext) }));
  const idByMember = new Map(existing.filter((e) => e.memberId).map((e) => [e.memberId!, e.id]));
  const byEmail = new Map(existing.filter((e) => e.email).map((e) => [e.email!, e]));

  // 같은 이메일을 여러 아이디가 쓰면 가장 최근에 로그인한 아이디만 그 이메일을 갖는다 (새 쇼핑몰 는 이메일로 로그인)
  const emailOwner = new Map<string, RawCustomer>();
  for (const c of raw) {
    const email = cleanEmail(c.email);
    if (!email) continue;
    const cur = emailOwner.get(email);
    if (!cur || loginTime(c) > loginTime(cur)) emailOwner.set(email, c);
  }
  if (list.some((c) => c.sms === undefined && c.news_mail === undefined)) {
    note("customers", "-", "수신 동의 정보가 없는 회원이 있습니다 (모두 미동의로 넣음). cafe24:dump 의 수신 동의 조회 경고를 확인하세요.");
  }

  const pointSums = new Map(
    (
      await db
        .select({ customerId: pointLedger.customerId, sum: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int` })
        .from(pointLedger)
        .where(eq(pointLedger.ref, POINT_REF))
        .groupBy(pointLedger.customerId)
    ).map((r) => [r.customerId, r.sum]),
  );
  const movePoints = !args.has("no-points");

  for (const c of list) {
    const memberId = c.member_id;
    const email = cleanEmail(c.email);
    const ownsEmail = !!email && emailOwner.get(email)?.member_id === memberId;
    if (email && !ownsEmail) note("customers", memberId, "이메일이 다른 아이디와 겹쳐 이메일 없이 넣음 (이메일 로그인·비밀번호 찾기 불가)");
    if (!email) count("customers", "이메일 없음 (이메일 로그인 불가)");
    const joined = parseDate(c.created_date) ?? new Date();
    const name = (c.name ?? "").trim().slice(0, 50) || "고객";
    const phone = cleanPhone(c);
    const agreed = marketingAgreed(c);
    if (agreed) count("customers", "광고 수신 동의");
    const sns = (c.sns_list ?? []).map((s) => s.replace(/\(.*$/, "")).join(", ");
    const memo = `Cafe24 이전 회원 (아이디 ${memberId}${sns ? `, 간편로그인 ${sns}` : ""}${c.use_blacklist === "T" ? ", 불량회원" : ""})`;
    const points = movePoints ? Math.max(0, won(c.available_points)) : 0;
    if (points) count("customers", "적립금 합계(원)", points);

    let id = idByMember.get(memberId);
    const sameEmail = !id && ownsEmail ? byEmail.get(email!) : undefined;
    if (id && newOnly) {
      count("customers", "이미 있어 건너뜀");
      continue;
    }
    count("customers", id ? "고침" : sameEmail ? "새 쇼핑몰 에 이미 가입한 이메일 → 그 계정에 연결" : "새로 넣음");
    if (!apply) continue;

    try {
      await db.transaction(async (tx) => {
        if (id) {
          await tx
            .update(customers)
            .set({ name, phone, marketingAgreedAt: agreed ? joined : null })
            .where(eq(customers.id, id!));
        } else if (sameEmail) {
          // 새 쇼핑몰 에서 이미 같은 이메일로 가입한 사람: 정보는 건드리지 않고 Cafe24 아이디만 연결한다
          id = sameEmail.id;
          if (!sameEmail.memberId) await tx.update(customers).set({ externalId: extId(memberId) }).where(eq(customers.id, id));
        } else {
          const [row] = await tx
            .insert(customers)
            .values({
              email: ownsEmail ? email : null,
              passwordHash: NO_PASSWORD,
              name,
              phone,
              termsAgreedAt: joined,
              privacyAgreedAt: joined,
              marketingAgreedAt: agreed ? joined : null,
              lastLoginAt: parseDate(c.last_login_date),
              createdAt: joined,
              adminMemo: memo,
              externalId: extId(memberId),
            })
            .returning({ id: customers.id });
          id = row.id;
        }
        // 적립금: Cafe24 잔액과 지금까지 옮긴 금액의 차이만 넣는다 (다시 실행해도 두 번 주지 않는다)
        const delta = points - (pointSums.get(id!) ?? 0);
        if (movePoints && delta !== 0) {
          await tx.insert(pointLedger).values({ customerId: id!, delta, kind: "admin", memo: "Cafe24 적립금 이전", ref: POINT_REF });
        }
      });
      idByMember.set(memberId, id!);
    } catch (e) {
      count("customers", "넣지 못함");
      note("customers", memberId, e instanceof Error ? e.message : String(e));
    }
  }
}

// ---------------------------------------------------------------- 후기

function reviewImages(a: RawArticle) {
  const urls = [...(a.attach_file_urls ?? []).map((f) => f.url), ...extractImages(a.content)].map((u) => abs(u)).filter((u): u is string => !!u);
  return [...new Set(urls)].slice(0, 5);
}

async function loadReviews(raw: RawReviews, rawProducts: RawProduct[] | null, rawCustomers: RawCustomer[] | null) {
  const productIds = new Map(
    (await db.select({ id: products.id, ext: products.externalId }).from(products).where(like(products.externalId, `${EXT}%`))).flatMap((r) =>
      noFromExt(r.ext) == null ? [] : [[noFromExt(r.ext)!, r.id] as const],
    ),
  );
  // 미리보기에서는 아직 상품이 DB 에 없으므로 내려받은 상품 목록으로 연결 여부만 본다
  const dryProducts = new Set(apply ? [] : (rawProducts ?? []).filter((p) => !displayedOnly || p.display !== "F").map((p) => p.product_no));
  const customerIds = new Map(
    (await db.select({ id: customers.id, ext: customers.externalId }).from(customers).where(like(customers.externalId, `${EXT}%`))).map((r) => [fromExt(r.ext)!, r.id] as const),
  );
  const dryCustomers = new Set(apply ? [] : (rawCustomers ?? []).map((c) => c.member_id));
  const have = new Set(
    (await db.select({ ext: reviews.externalId }).from(reviews).where(like(reviews.externalId, `${EXT}%`))).flatMap((r) => (noFromExt(r.ext) == null ? [] : [noFromExt(r.ext)!])),
  );

  // deleted: F 가 아니면(T 삭제, B 등) 옮기지 않는다
  const live = raw.articles.filter((a) => !a.deleted || a.deleted === "F");
  // 답글(쇼핑몰 답변)은 원글의 답글 칸으로
  const replies = new Map<number, RawArticle>();
  for (const a of live) if (a.parent_article_no && (a.reply_depth ?? 0) > 0 && !replies.has(a.parent_article_no)) replies.set(a.parent_article_no, a);

  const todo: { a: RawArticle; productId: number; rating: number; content: string; images: string[] }[] = [];
  for (const a of live) {
    if (todo.length >= limit) break;
    if ((a.reply_depth ?? 0) > 0 || a.notice === "T") continue;
    if (have.has(a.article_no) && newOnly) {
      count("reviews", "이미 있어 건너뜀");
      continue;
    }
    const productId = a.product_no ? (productIds.get(a.product_no) ?? (dryProducts.has(a.product_no) ? 0 : undefined)) : undefined;
    if (productId === undefined) {
      count("reviews", "상품을 찾지 못해 건너뜀");
      note("reviews", a.article_no, a.product_no ? `Cafe24 상품 ${a.product_no} 이(가) 새 쇼핑몰 에 없음` : "상품이 연결되지 않은 글");
      continue;
    }
    const stars = Math.round(Number(a.rating ?? 0));
    const rating = stars >= 1 && stars <= 5 ? stars : defaultRating;
    if (!rating || rating < 1 || rating > 5) {
      count("reviews", "별점이 없어 건너뜀 (--default-rating 으로 넣을 수 있음)");
      continue;
    }
    const images = reviewImages(a);
    const content = htmlToText(a.content) || htmlToText(a.title);
    if (!content && !images.length) {
      count("reviews", "내용이 없어 건너뜀");
      continue;
    }
    todo.push({ a, productId, rating, content: content || "사진 후기", images });
  }

  await moveImages("reviews", todo.flatMap((t) => t.images));

  for (const { a, productId, rating, content, images } of todo) {
    const reply = replies.get(a.article_no);
    const replyText = reply ? htmlToText(reply.content) : "";
    const customerId = a.member_id ? (customerIds.get(a.member_id) ?? null) : null;
    if (!customerId && !(a.member_id && dryCustomers.has(a.member_id))) count("reviews", "회원과 연결되지 않은 후기 (작성자 이름만 남음)");
    count("reviews", have.has(a.article_no) ? "고침" : "새로 넣음");
    if (!apply) continue;
    const values = {
      productId,
      customerId,
      authorName: (a.writer ?? "").trim().slice(0, 50) || "고객",
      rating,
      content,
      images: images.map(moved).filter((u): u is string => !!u),
      status: a.display === "F" || a.secret === "T" ? ("hidden" as const) : ("visible" as const),
      adminReply: replyText || null,
      repliedAt: replyText ? parseDate(reply!.created_date) : null,
      createdAt: parseDate(a.created_date) ?? new Date(),
      externalId: extId(a.article_no),
      // 이전 쇼핑몰에서 옮겨 온 후기는 출처를 남긴다 (고객 화면에 표시, 평균 별점은 따로)
      source: "imported" as const,
    };
    try {
      await db.insert(reviews).values(values).onConflictDoUpdate({ target: reviews.externalId, set: values });
    } catch (e) {
      count("reviews", "넣지 못함");
      note("reviews", a.article_no, e instanceof Error ? e.message : String(e));
    }
  }
}

// ---------------------------------------------------------------- 실행

async function main() {
  if (!["both", "either", "none"].includes(marketingRule)) throw new Error("--marketing 은 both, either, none 중 하나입니다.");
  if (defaultRating != null && !(defaultRating >= 1 && defaultRating <= 5)) throw new Error("--default-rating 은 1~5 입니다.");
  const missing = (name: string) => new Error(`.data/cafe24/raw/${name}.json 이 없습니다. 먼저 npx tsx --env-file-if-exists=.env.local scripts/cafe24/dump.ts 를 실행하세요.`);
  console.log(apply ? "Cafe24 데이터를 새 쇼핑몰 DB 에 넣습니다." : "미리보기입니다 (DB·저장소를 바꾸지 않습니다).");

  const rawProducts = readRaw<RawProduct[]>("products");
  if (want("categories") || want("products")) {
    const rawCategories = readRaw<RawCategory[]>("categories");
    if (!rawCategories) throw missing("categories");
    const plan = await planCategories(rawCategories);
    await loadCategories(plan);
    if (want("products")) {
      if (!rawProducts) throw missing("products");
      await loadProducts(rawProducts, plan);
    }
  }
  // 할인 혜택: 상품을 넣은 뒤에 (혜택에 담을 상품이 DB 에 있어야 한다)
  if (want("benefits")) {
    if (!rawProducts) throw missing("products");
    if (only && !discountByNo.size) throw missing("discounts");
    await loadBenefits(rawProducts, !apply && want("products"));
  }
  if (want("customers")) {
    const rawCustomers = readRaw<RawCustomer[]>("customers");
    if (!rawCustomers) throw missing("customers");
    await loadCustomers(rawCustomers);
  }
  if (want("reviews")) {
    const rawReviews = readRaw<RawReviews>("reviews");
    if (!rawReviews) throw missing("reviews");
    await loadReviews(rawReviews, rawProducts, readRaw<RawCustomer[]>("customers"));
  }

  mover.save();
  for (const [url, error] of mover.failed) note("images", url, error);
  const labels: Record<string, string> = { categories: "분류", products: "상품", benefits: "할인 혜택", customers: "회원", reviews: "후기" };
  for (const [step, c] of Object.entries(counts)) {
    console.log(`\n[${labels[step] ?? step}]`);
    for (const [k, v] of Object.entries(c)) if (v) console.log(`  ${k}: ${v.toLocaleString()}`);
  }
  const reportFile = path.join(workDir(), "report.json");
  writeJson(reportFile, { at: new Date().toISOString(), apply, counts, notes });
  if (notes.length) {
    console.log(`\n확인할 항목 ${notes.length}건 (전체는 ${reportFile})`);
    for (const n of notes.slice(0, 15)) console.log(`  [${labels[n.step] ?? n.step} ${n.id}] ${n.message}`);
    if (notes.length > 15) console.log(`  … 외 ${notes.length - 15}건`);
  }
  console.log(
    apply
      ? "\n완료. 쇼핑몰 화면에 바로 안 보이면 서버를 다시 시작(재배포)하거나 관리자에서 상품을 하나 저장하세요."
      : "\n미리보기만 했습니다. 실제로 넣으려면 --apply 를 붙여 실행하세요.",
  );
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
