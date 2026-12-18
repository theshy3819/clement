// 이전 쇼핑몰 후기 가져오기.
// 양식(머리줄): 리뷰번호, 리뷰작성일시, 작성자명, 작성자ID, 작성자종류, 리뷰평점, 상품명, 상품코드, 리뷰내용, 포토URL1~5, 동영상URL1, 구매옵션
// (열 이름은 HEADER_ALIASES 의 다른 이름도 받는다. 열 순서는 달라도 된다.)
// 1) 미리보기: 엑셀(.xlsx)·CSV(UTF-8·CP949)를 읽어 가져올 후기 수, 이미 가져온 후기, 건너뛸 줄(상품을 못 찾음 등)을 돌려준다 (저장하지 않음)
// 2) 가져오기: 브라우저가 offset 을 늘려 가며 여러 번 부른다. 한 번에 몇 건씩, 사진을 우리 저장소로 옮겨 담고 후기를 넣는다.
//    리뷰번호를 external_id(import:번호)로 남겨, 중간에 끊겨도 같은 파일을 다시 올리면 남은 것만 들어간다.
// 3) 되돌리기: 가져오기 한 번(묶음)마다 import_batch_id 를 남겨, 묶음 단위로 지울 수 있다.
// 상품 일괄 등록과 달리 틀린 줄이 있어도 나머지는 가져온다 (옮기지 않은 상품의 후기가 섞여 있는 것이 보통이라).
// 가져온 후기는 source = 'imported' 로 넣는다: 회원과 연결하지 않고 적립금도 없으며, 고객 화면에 '이전 쇼핑몰 후기'로 표시되고 평균 별점에 섞이지 않는다.
import { createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { db, schema } from "@/lib/db";
import { badRequest, notFound } from "../errors";
import { encodeImage } from "../image-encode";
import { REVIEWS_TAG } from "../reviews";
import { isUploadedImageUrl, newImageId, storeEncoded } from "../uploads";
import { readXlsx, writeXlsx } from "../xlsx";
import { audit, type Admin } from "./auth";
import { decodeCsv, parseCsv } from "./order-files";

const { reviews, products } = schema;

// 서버리스 요청 크기 한도(4.5MB)보다 작게
export const REVIEW_IMPORT_MAX_BYTES = 4 * 1024 * 1024;
export const REVIEW_IMPORT_MAX_ROWS = 20_000;
const CONTENT_MAX = 5000;
const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
/** 한 번의 요청에서 처리할 후기 수와 시간 (서버리스 시간 제한 안쪽) */
const BATCH_ROWS = 30;
const BATCH_MS = 20_000;
/** external_id 머리말 ("출처:번호") */
const EXTERNAL_PREFIX = "import";

const COLUMNS = [
  { key: "no", label: "리뷰번호", width: 10 },
  { key: "date", label: "리뷰작성일시", width: 20 },
  { key: "name", label: "작성자명", width: 12 },
  { key: "userId", label: "작성자ID", width: 14 },
  { key: "userType", label: "작성자종류", width: 10 },
  { key: "rating", label: "리뷰평점", width: 9 },
  { key: "productName", label: "상품명", width: 28 },
  { key: "productCode", label: "상품코드", width: 14 },
  { key: "content", label: "리뷰내용", width: 40 },
  { key: "photo1", label: "포토URL1", width: 24 },
  { key: "photo2", label: "포토URL2", width: 24 },
  { key: "photo3", label: "포토URL3", width: 24 },
  { key: "photo4", label: "포토URL4", width: 24 },
  { key: "photo5", label: "포토URL5", width: 24 },
  { key: "video", label: "동영상URL1", width: 24 },
  { key: "option", label: "구매옵션", width: 18 },
] as const;
type ColKey = (typeof COLUMNS)[number]["key"];
const PHOTO_KEYS = ["photo1", "photo2", "photo3", "photo4", "photo5"] as const;

/** 쇼핑몰마다 다른 열 이름. 양식의 이름(COLUMNS.label)이 먼저고, 없으면 여기서 찾는다 */
const HEADER_ALIASES: Record<ColKey, string[]> = {
  no: ["후기번호", "글번호", "번호"],
  date: ["작성일시", "작성일", "등록일", "등록일시", "후기작성일시"],
  name: ["작성자", "이름", "구매자명"],
  userId: ["아이디", "작성자아이디", "회원ID", "회원아이디"],
  userType: ["회원구분"],
  rating: ["평점", "별점", "후기평점", "구매자평점"],
  productName: ["상품이름"],
  productCode: ["상품번호", "자체상품코드"],
  content: ["후기내용", "내용", "리뷰상세내용"],
  photo1: ["사진URL1", "사진1", "이미지URL1", "포토URL", "사진URL", "이미지URL"],
  photo2: ["사진URL2", "사진2", "이미지URL2"],
  photo3: ["사진URL3", "사진3", "이미지URL3"],
  photo4: ["사진URL4", "사진4", "이미지URL4"],
  photo5: ["사진URL5", "사진5", "이미지URL5"],
  video: ["동영상URL", "동영상"],
  option: ["옵션", "옵션정보", "구매옵션정보"],
};

const norm = (s: string) => s.replace(/[\s*]/g, "").toLowerCase();
/**
 * 상품명에서 [당일발송]·[BEST] 같은 대괄호 머리말을 뺀 이름. 머리말은 행사 때마다 바뀌어
 * 후기 파일의 상품명과 지금 쇼핑몰 상품명이 머리말만 다른 경우가 많다.
 */
const coreName = (s: string) => norm(s.replace(/\[[^\]]*\]/g, ""));

export function reviewImportTemplate(): Buffer {
  return writeXlsx([
    {
      name: "후기",
      header: true,
      widths: COLUMNS.map((c) => c.width),
      rows: [
        COLUMNS.map((c) => c.label),
        ["1001", "2026-11-03 14:20:00", "김하늘", "sky01", "회원", "5", "데일리 머그컵", "A-1001", "색이 예쁘고 손잡이가 편해요.", "https://example.com/review/1001-1.jpg", "", "", "", "", "", "색상=화이트"],
      ],
    },
  ]);
}

// ---------------------------------------------------------------- 읽기·검사

export type ReviewImportIssue = { row: number; message: string };
type Row = {
  row: number;
  externalId: string;
  productId: number;
  productName: string;
  authorName: string;
  userType: string;
  rating: number;
  content: string;
  photos: string[];
  hasVideo: boolean;
  optionName: string;
  createdAt: Date | null;
};
type Parsed = {
  /** 머리줄 아래 내용이 있는 줄 수 */
  total: number;
  rows: Row[];
  issues: ReviewImportIssue[];
  /** 쇼핑몰에 없는 상품 (상품코드·상품명) 과 그 후기 수 */
  unmatched: { label: string; count: number }[];
};

function readRows(buf: Buffer): string[][] {
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const sheet = readXlsx(buf)[0];
    if (!sheet) throw badRequest("엑셀에 시트가 없습니다.");
    return sheet.rows;
  }
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw badRequest("옛 엑셀 형식(.xls)은 읽지 못합니다. '.xlsx' 또는 'CSV UTF-8'로 다시 저장해 주세요.");
  return parseCsv(decodeCsv(buf), { keepBlank: true });
}

const pad = (n: string | number) => String(n).padStart(2, "0");

/** 작성일시 (한국 시간). 비었으면 null, 읽지 못하면 undefined. 앞으로 올 날짜는 받지 않는다 */
export function parseReviewDate(v: string, now = Date.now()): Date | null | undefined {
  const s = v.trim();
  if (!s) return null;
  let d: Date;
  // 엑셀이 날짜를 숫자로 바꿔 둔 경우 (1900년 기준 일수)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    d = new Date(Math.round((Number(s) - 25569) * 86_400_000) - 9 * 3_600_000);
  } else {
    const m = s.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?:\s*일)?(?:[\sT]+(오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i);
    if (!m) return undefined;
    let hour = Number(m[5] ?? 0);
    const half = (m[4] ?? m[8] ?? "").toUpperCase();
    if ((half === "오후" || half === "PM") && hour < 12) hour += 12;
    if ((half === "오전" || half === "AM") && hour === 12) hour = 0;
    d = new Date(`${m[1]}-${pad(m[2])}-${pad(m[3])}T${pad(hour)}:${m[6] ?? "00"}:${m[7] ?? "00"}+09:00`);
  }
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return undefined;
  // 하루 여유 (시간대가 다른 파일)
  return d.getTime() > now + 86_400_000 ? undefined : d;
}

/** 평점 1~5. '5', '4.5', '★★★★☆' 를 받는다. 읽지 못하거나 범위를 벗어나면 null (임의로 채우지 않는다) */
export function parseRating(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  const stars = [...s].filter((c) => c === "★").length;
  const n = stars ? stars : Number(s.replace(/[점\s]/g, ""));
  if (!Number.isFinite(n) || n < 0.5 || n > 5) return null;
  return Math.min(5, Math.max(1, Math.round(n)));
}

/** 포토 주소: http(s) 또는 // 로 시작하는 주소만 */
function photoUrl(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (s.startsWith("//")) return `https:${s}`;
  return /^https?:\/\//i.test(s) || isUploadedImageUrl(s) ? s : null;
}

/** 머리줄에서 열 위치를 찾는다: 양식 이름 먼저, 없으면 다른 이름 */
export function mapReviewColumns(headerRow: string[]): Record<ColKey, number> {
  const header = headerRow.map(norm);
  const find = (names: string[]) => {
    for (const n of names) {
      const at = header.indexOf(norm(n));
      if (at >= 0) return at;
    }
    return -1;
  };
  return Object.fromEntries(COLUMNS.map((c) => [c.key, find([c.label, ...HEADER_ALIASES[c.key]])])) as Record<ColKey, number>;
}

const CONTENT_NAMES = [COLUMNS.find((c) => c.key === "content")!.label, ...HEADER_ALIASES.content].map(norm);

async function parse(buf: Buffer): Promise<Parsed> {
  if (buf.length > REVIEW_IMPORT_MAX_BYTES) throw badRequest("파일은 4MB 이하만 올릴 수 있습니다. 나눠서 올려 주세요.");
  const sheet = readRows(buf);

  // 머리줄: 후기 내용 열이 있는 첫 줄. 열 순서가 바뀌어도 이름으로 찾는다
  const headerAt = sheet.findIndex((r) => r.some((c) => CONTENT_NAMES.includes(norm(c))));
  if (headerAt < 0) throw badRequest("'리뷰내용' 머리줄을 찾지 못했습니다. 빈 양식을 내려받아 열 이름을 맞춰 주세요.");
  const colOf = mapReviewColumns(sheet[headerAt]);
  if (colOf.rating < 0) throw badRequest("'리뷰평점' 열이 없습니다.");
  if (colOf.productCode < 0 && colOf.productName < 0) throw badRequest("'상품코드' 또는 '상품명' 열이 있어야 합니다.");
  if (sheet.length - headerAt - 1 > REVIEW_IMPORT_MAX_ROWS) throw badRequest(`한 번에 ${REVIEW_IMPORT_MAX_ROWS.toLocaleString()}줄까지 올릴 수 있습니다. 나눠서 올려 주세요.`);

  // 휴지통에 넣은 상품에는 붙이지 않는다
  const all = await db.select({ id: products.id, name: products.name, code: products.code, externalId: products.externalId }).from(products).where(isNull(products.deletedAt));
  // 상품코드: 지금 쇼핑몰의 상품코드, 또는 이전 쇼핑몰 상품번호(external_id 의 ':' 뒤)
  const byCode = new Map<string, (typeof all)[number]>();
  for (const p of all) {
    const old = p.externalId?.slice(p.externalId.indexOf(":") + 1).trim().toLowerCase();
    if (old && !byCode.has(old)) byCode.set(old, p);
  }
  for (const p of all) if (p.code?.trim()) byCode.set(p.code.trim().toLowerCase(), p);
  const byName = new Map<string, typeof all>();
  for (const p of all) byName.set(norm(p.name), [...(byName.get(norm(p.name)) ?? []), p]);
  const byCore = new Map<string, typeof all>();
  for (const p of all) {
    const k = coreName(p.name);
    if (k) byCore.set(k, [...(byCore.get(k) ?? []), p]);
  }

  const rows: Row[] = [];
  const issues: ReviewImportIssue[] = [];
  const unmatched = new Map<string, number>();
  const seen = new Map<string, number>();
  let total = 0;

  for (let i = headerAt + 1; i < sheet.length; i++) {
    const r = sheet[i] ?? [];
    const c = Object.fromEntries(COLUMNS.map((col) => [col.key, colOf[col.key] >= 0 ? (r[colOf[col.key]] ?? "").trim() : ""])) as Record<ColKey, string>;
    if (!Object.values(c).some(Boolean)) continue;
    total++;
    const row = i + 1;
    const skip = (message: string) => issues.push({ row, message });

    // 상품: 상품코드 먼저, 없으면 이름이 똑같은 상품, 그것도 없으면 대괄호 머리말만 다른 상품 (각각 하나뿐일 때만)
    const exact = c.productName ? (byName.get(norm(c.productName)) ?? []) : [];
    const core = c.productName && coreName(c.productName) ? (byCore.get(coreName(c.productName)) ?? []) : [];
    const named = exact.length ? exact : core;
    const product = (c.productCode && byCode.get(c.productCode.toLowerCase())) || (named.length === 1 ? named[0] : undefined);
    if (!product) {
      if (!c.productCode && !c.productName) skip("상품코드와 상품명이 모두 비어 있습니다.");
      else if (named.length > 1) skip(`상품명 '${c.productName}' 인 상품이 ${named.length}개입니다. 상품코드를 적어 주세요.`);
      else {
        const label = [c.productCode, c.productName].filter(Boolean).join(" · ");
        unmatched.set(label, (unmatched.get(label) ?? 0) + 1);
        skip(`쇼핑몰에 없는 상품입니다: ${label}`);
      }
      continue;
    }

    const rating = parseRating(c.rating);
    if (rating == null) {
      skip(c.rating ? `리뷰평점 '${c.rating}' 을(를) 읽지 못했습니다. 1~5 숫자로 적어 주세요.` : "리뷰평점이 비어 있습니다. 별점이 없는 글은 가져오지 않습니다.");
      continue;
    }
    const createdAt = parseReviewDate(c.date);
    if (createdAt === undefined) {
      skip(`리뷰작성일시 '${c.date}' 을(를) 읽지 못했습니다. 지난 날짜를 2026-11-03 14:20:00 처럼 적어 주세요.`);
      continue;
    }
    const photos: string[] = [];
    let badPhoto = "";
    for (const k of PHOTO_KEYS) {
      if (!c[k]) continue;
      const url = photoUrl(c[k]);
      if (!url) badPhoto = c[k];
      else if (!photos.includes(url)) photos.push(url);
    }
    if (badPhoto) {
      skip(`포토 주소 '${badPhoto.slice(0, 60)}' 은(는) http:// 나 https:// 로 시작해야 합니다.`);
      continue;
    }
    if (!c.content && !photos.length) {
      skip("리뷰내용과 사진이 모두 비어 있습니다.");
      continue;
    }

    // 리뷰번호가 없으면 내용으로 만든 값으로 중복을 막는다
    const externalId = c.no
      ? `${EXTERNAL_PREFIX}:${c.no.slice(0, 80)}`
      : `${EXTERNAL_PREFIX}:h:${createHash("sha1").update([product.id, c.name, c.userId, c.date, c.content].join("\u001e")).digest("hex").slice(0, 20)}`;
    const prev = seen.get(externalId);
    if (prev) {
      skip(c.no ? `리뷰번호 '${c.no}' 이(가) ${prev}번째 줄에도 있습니다.` : `${prev}번째 줄과 같은 후기입니다.`);
      continue;
    }
    seen.set(externalId, row);

    rows.push({
      row,
      externalId,
      productId: product.id,
      productName: product.name,
      // 이름이 없으면 아이디를 쓴다. 화면에는 첫 글자만 보인다 (maskName). 아이디 자체는 저장하지 않는다
      authorName: (c.name || c.userId || "고객").slice(0, 40),
      userType: c.userType,
      rating,
      content: c.content.slice(0, CONTENT_MAX),
      photos,
      hasVideo: !!c.video,
      optionName: c.option.slice(0, 200),
      createdAt,
    });
  }
  if (!total) throw badRequest("가져올 후기가 없습니다. 머리줄 아래에 후기를 적어 주세요.");
  return {
    total,
    rows,
    issues,
    unmatched: [...unmatched].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
  };
}

/** 이미 가져온 후기의 external_id */
async function importedIds(ids?: string[]) {
  if (ids && !ids.length) return new Set<string>();
  const found = await db
    .select({ externalId: reviews.externalId })
    .from(reviews)
    .where(ids ? inArray(reviews.externalId, ids) : isNotNull(reviews.externalId));
  return new Set(found.map((r) => r.externalId!));
}

export async function previewReviewImport(buf: Buffer) {
  const p = await parse(buf);
  const done = await importedIds();
  const fresh = p.rows.filter((r) => !done.has(r.externalId));
  return {
    total: p.total,
    /** 가져올 수 있는 줄 (이미 가져온 것 포함). 가져오기 진행률의 분모 */
    valid: p.rows.length,
    ready: fresh.length,
    already: p.rows.length - fresh.length,
    photos: fresh.reduce((n, r) => n + r.photos.length, 0),
    videos: fresh.filter((r) => r.hasVideo).length,
    issues: p.issues.slice(0, 200),
    issueCount: p.issues.length,
    unmatched: p.unmatched.slice(0, 100),
    unmatchedCount: p.unmatched.length,
    sample: fresh.slice(0, 30).map((r) => ({
      row: r.row,
      productName: r.productName,
      authorName: r.authorName,
      userType: r.userType,
      rating: r.rating,
      content: r.content.slice(0, 120),
      photos: r.photos.length,
      optionName: r.optionName,
      createdAt: r.createdAt?.toISOString() ?? null,
    })),
  };
}

// ---------------------------------------------------------------- 사진 옮기기

// 사진 주소는 파일에 적힌 값이라, 서버 안쪽 주소(내부망·메타데이터 서버)로는 요청하지 않는다
const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]] as const) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) PRIVATE.addSubnet(net, bits, "ipv6");

/** 바깥에서 닿는 주소인지 (IP 를 직접 적은 경우 포함). 이름을 풀지 못하면 false */
export async function isPublicHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => []);
  return (
    addrs.length > 0 &&
    addrs.every((a) => {
      const mapped = a.address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
      return mapped ? !PRIVATE.check(mapped[1], "ipv4") : !PRIVATE.check(a.address, a.family === 6 ? "ipv6" : "ipv4");
    })
  );
}

/** 바깥 사진을 받아 우리 저장소에 옮긴다. 받지 못하면 null */
async function movePhoto(src: string): Promise<string | null> {
  if (isUploadedImageUrl(src)) return src;
  try {
    let url = new URL(src);
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      if (!/^https?:$/.test(url.protocol) || !(await isPublicHost(url.hostname))) return null;
      res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { Accept: "image/*" } });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!next) break;
      url = new URL(next, url);
      res = null;
    }
    if (!res?.ok || Number(res.headers.get("content-length") ?? 0) > PHOTO_MAX_BYTES) return null;
    const body = Buffer.from(await res.arrayBuffer());
    if (!body.length || body.length > PHOTO_MAX_BYTES) return null;
    return await storeEncoded(newImageId(), await encodeImage(body));
  } catch (e) {
    console.warn(`[review-import] 사진을 옮기지 못했습니다: ${src.slice(0, 200)}`, e instanceof Error ? e.message : e);
    return null;
  }
}

// ---------------------------------------------------------------- 가져오기

/** 가져오기 묶음 번호: 한국 시간 YYYYMMDD-HHmmss + 임의 6자. 번호에서 가져온 시각을 읽는다 */
const BATCH_ID_RE = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-[a-f0-9]{6}$/;
export const isReviewImportBatchId = (v: unknown): v is string => typeof v === "string" && BATCH_ID_RE.test(v);

export function newReviewImportBatchId(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3_600_000).toISOString();
  return `${kst.slice(0, 10).replaceAll("-", "")}-${kst.slice(11, 19).replaceAll(":", "")}-${randomBytes(3).toString("hex")}`;
}

/** 묶음 번호 → 가져온 시각. 형식이 다르면 null */
export function reviewImportBatchTime(id: string): Date | null {
  const m = BATCH_ID_RE.exec(id);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+09:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * offset 번째(가져올 수 있는 줄 기준)부터 몇 건을 가져온다. next 가 null 이면 끝.
 * 이미 가져온 후기는 건너뛰므로 같은 요청을 다시 보내도 두 번 들어가지 않는다.
 * batchId 가 없으면(첫 요청) 새 묶음을 만들고, 응답의 batchId 를 다음 요청에 그대로 보낸다.
 */
export async function commitReviewImport(admin: Admin, buf: Buffer, offset: number, opts: { visible: boolean; skipPhotos: boolean; batchId: string | null }) {
  const started = Date.now();
  const p = await parse(buf);
  const batchId = opts.batchId ?? newReviewImportBatchId();
  if (!opts.batchId) {
    // 묶음의 시작: 누가 어떤 파일을 실제 고객 후기라고 확인하고 올렸는지 남긴다
    await audit(admin.id, "review.import.start", `review-import:${batchId}`, {
      sha256: createHash("sha256").update(buf).digest("hex"),
      rows: p.rows.length,
      visible: opts.visible,
      confirmedRealReviews: true,
    });
  }
  const batch = p.rows.slice(offset, offset + BATCH_ROWS);
  const done = await importedIds(batch.map((r) => r.externalId));
  let handled = 0;
  let created = 0;
  let already = 0;
  let photoFailed = 0;

  for (const r of batch) {
    if (handled > 0 && Date.now() - started > BATCH_MS) break;
    handled++;
    if (done.has(r.externalId)) {
      already++;
      continue;
    }
    const moved = opts.skipPhotos ? [] : await Promise.all(r.photos.map(movePhoto));
    const images = moved.filter((u): u is string => !!u);
    photoFailed += moved.length - images.length;
    // 글이 없는 사진 후기인데 사진을 못 받았으면 넣을 것이 없다
    if (!r.content && !images.length) continue;
    const inserted = await db
      .insert(reviews)
      .values({
        productId: r.productId,
        authorName: r.authorName,
        optionName: r.optionName,
        rating: r.rating,
        content: r.content,
        images,
        status: opts.visible ? "visible" : "hidden",
        source: "imported",
        importBatchId: batchId,
        externalId: r.externalId,
        ...(r.createdAt ? { createdAt: r.createdAt } : {}),
      })
      .onConflictDoNothing({ target: reviews.externalId })
      .returning({ id: reviews.id });
    if (inserted.length) created++;
    else already++;
  }

  const next = offset + handled < p.rows.length ? offset + handled : null;
  if (created) {
    revalidateTag(REVIEWS_TAG, { expire: 0 });
    await audit(admin.id, "review.import", `review-import:${batchId}`, { created, offset, total: p.rows.length });
  }
  return { next, total: p.rows.length, created, already, photoFailed, batchId };
}

// ---------------------------------------------------------------- 묶음 목록·되돌리기

export type ReviewImportBatch = {
  id: string;
  /** 가져온 시각 (묶음 번호에서 읽는다) */
  importedAt: string | null;
  count: number;
  visible: number;
  /** 휴지통에 넣은 후기 수 (되돌리면 함께 지워진다) */
  trashed: number;
  products: number;
};

/** 가져오기 묶음 (최근 것부터 100개) */
export async function listReviewImportBatches(): Promise<ReviewImportBatch[]> {
  const rows = await db
    .select({
      id: reviews.importBatchId,
      count: sql<number>`count(*)::int`,
      visible: sql<number>`count(*) filter (where ${reviews.status} = 'visible')::int`,
      trashed: sql<number>`count(*) filter (where ${reviews.deletedAt} is not null)::int`,
      products: sql<number>`count(distinct ${reviews.productId})::int`,
    })
    .from(reviews)
    .where(and(eq(reviews.source, "imported"), isNotNull(reviews.importBatchId)))
    .groupBy(reviews.importBatchId)
    .orderBy(desc(reviews.importBatchId))
    .limit(100);
  return rows.map((r) => ({ ...r, id: r.id!, importedAt: reviewImportBatchTime(r.id!)?.toISOString() ?? null }));
}

/**
 * 가져오기 한 묶음을 되돌린다: 그 묶음으로 들어온 후기만 완전히 지운다 (휴지통에 넣어 둔 것 포함).
 * 가져온 후기는 회원·적립금과 이어져 있지 않아 따로 회수할 것이 없다. 지운 뒤 같은 파일을 다시 올리면 다시 가져올 수 있다.
 */
export async function undoReviewImportBatch(admin: Admin, batchId: string) {
  if (!isReviewImportBatchId(batchId)) throw badRequest("가져오기 묶음 번호가 올바르지 않습니다.");
  const deleted = await db
    .delete(reviews)
    .where(and(eq(reviews.importBatchId, batchId), eq(reviews.source, "imported")))
    .returning({ id: reviews.id });
  if (!deleted.length) throw notFound("가져오기 묶음");
  revalidateTag(REVIEWS_TAG, { expire: 0 });
  await audit(admin.id, "review.import.undo", `review-import:${batchId}`, { deleted: deleted.length });
  return deleted.length;
}
