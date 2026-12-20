// 상품 검색어 일괄 설정.
// 양식(머리줄): 상품코드, 상품명, 브랜드 검색어, 검색어설정
// 1) 미리보기: CSV(UTF-8·CP949)·엑셀(.xlsx)을 읽어 상품코드로 상품을 찾고, 바뀌는 상품·그대로인 상품·건너뛸 줄을 돌려준다 (저장하지 않음)
// 2) 반영: 파일을 다시 읽어 바뀌는 상품만 한 트랜잭션으로 고친다.
// 상품명 칸은 대조용이다: 상품명은 고치지 않고, 쇼핑몰 상품명과 다르면 알려만 준다. 상품코드가 빈 줄만 상품명이 똑같은 상품(하나뿐일 때)에 붙인다.
// 빈 칸은 지금 값을 그대로 둔다 (clearBlank 를 켜면 지운다). 틀린 줄이 있어도 나머지는 반영한다.
import { isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { cleanKeywords, keywordsProblem } from "@/lib/product-keywords";
import { invalidateCatalog } from "../catalog";
import { badRequest } from "../errors";
import { readXlsx } from "../xlsx";
import { audit, type Admin } from "./auth";
import { decodeCsv, parseCsv } from "./order-files";

const { products } = schema;

// 서버리스 호스팅의 요청 크기 한도(보통 4.5MB)보다 작게
export const KEYWORD_IMPORT_MAX_BYTES = 4 * 1024 * 1024;
export const KEYWORD_IMPORT_MAX_ROWS = 20_000;
const CHUNK = 500;

/** 머리줄 이름 (공백은 무시하고 맞춘다). 첫 번째가 양식에 쓰는 이름 */
const HEADERS = {
  code: ["상품코드", "자체상품코드"],
  name: ["상품명"],
  brandKeywords: ["브랜드 검색어", "브랜드검색어설정"],
  keywords: ["검색어설정", "검색어", "상품 검색어"],
} as const;
type ColKey = keyof typeof HEADERS;

const norm = (s: string) => s.replace(/[\s*]/g, "").toLowerCase();

/** 빈 양식 (엑셀에서 한글이 깨지지 않게 BOM 을 붙인 CSV) */
export function keywordImportTemplate(): string {
  return `﻿${[
    "상품코드,상품명,브랜드 검색어,검색어설정",
    'P000ABCD,도자기 머그컵,"우리브랜드,ourbrand","머그컵,커피잔,도자기컵"',
  ].join("\r\n")}\r\n`;
}

function readRows(buf: Buffer): string[][] {
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const sheet = readXlsx(buf)[0];
    if (!sheet) throw badRequest("엑셀에 시트가 없습니다.");
    return sheet.rows;
  }
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw badRequest("옛 엑셀 형식(.xls)은 읽지 못합니다. 'CSV' 또는 '.xlsx'로 다시 저장해 주세요.");
  return parseCsv(decodeCsv(buf), { keepBlank: true });
}

export type KeywordImportIssue = { row: number; message: string };
type Change = {
  row: number;
  productId: number;
  code: string | null;
  productName: string;
  /** null 이면 그 칸은 그대로 둔다 */
  brandKeywords: string | null;
  keywords: string | null;
  before: { brandKeywords: string; keywords: string };
};
type Parsed = {
  /** 머리줄 아래 내용이 있는 줄 수 */
  total: number;
  /** 값이 실제로 바뀌는 상품 */
  changes: Change[];
  /** 상품은 찾았지만 지금 값과 같아 고칠 것이 없는 줄 */
  same: number;
  issues: KeywordImportIssue[];
  /** 상품은 찾았지만 파일의 상품명이 쇼핑몰 상품명과 다른 줄 (반영은 한다) */
  nameDiffs: { row: number; code: string; fileName: string; shopName: string }[];
  /** 쇼핑몰에 없는 상품코드 */
  unmatched: number;
};

async function parse(buf: Buffer, clearBlank: boolean): Promise<Parsed> {
  if (buf.length > KEYWORD_IMPORT_MAX_BYTES) throw badRequest("파일은 4MB 이하만 올릴 수 있습니다. 나눠서 올려 주세요.");
  const sheet = readRows(buf);

  // 머리줄: '상품코드' 가 있는 첫 줄. 열 순서가 바뀌어도 이름으로 찾는다
  const isCode = (c: string) => HEADERS.code.some((h) => norm(h) === norm(c));
  const headerAt = sheet.findIndex((r) => r.some(isCode));
  if (headerAt < 0) throw badRequest("'상품코드' 머리줄을 찾지 못했습니다. 첫 줄이 '상품코드,상품명,브랜드 검색어,검색어설정' 인지 확인해 주세요.");
  const header = sheet[headerAt].map(norm);
  const colOf = Object.fromEntries(
    (Object.keys(HEADERS) as ColKey[]).map((k) => [k, header.findIndex((h) => HEADERS[k].some((name) => norm(name) === h))]),
  ) as Record<ColKey, number>;
  if (colOf.brandKeywords < 0 && colOf.keywords < 0) throw badRequest("'브랜드 검색어' 또는 '검색어설정' 열이 있어야 합니다.");
  if (sheet.length - headerAt - 1 > KEYWORD_IMPORT_MAX_ROWS) throw badRequest(`한 번에 ${KEYWORD_IMPORT_MAX_ROWS.toLocaleString()}줄까지 올릴 수 있습니다. 나눠서 올려 주세요.`);

  const all = await db
    .select({ id: products.id, name: products.name, code: products.code, brandKeywords: products.brandKeywords, keywords: products.keywords })
    .from(products)
    // 휴지통에 든 상품은 대상이 아니다 (파일에 있으면 '쇼핑몰에 없는 상품'으로 건너뛴다)
    .where(isNull(products.deletedAt));
  const byCode = new Map(all.filter((p) => p.code).map((p) => [p.code!.trim().toLowerCase(), p]));
  const byName = new Map<string, typeof all>();
  for (const p of all) byName.set(norm(p.name), [...(byName.get(norm(p.name)) ?? []), p]);

  const changes: Change[] = [];
  const issues: KeywordImportIssue[] = [];
  const nameDiffs: Parsed["nameDiffs"] = [];
  const seen = new Map<number, number>();
  let total = 0;
  let same = 0;
  let unmatched = 0;

  for (let i = headerAt + 1; i < sheet.length; i++) {
    const r = sheet[i] ?? [];
    const cell = (k: ColKey) => (colOf[k] >= 0 ? (r[colOf[k]] ?? "").trim() : "");
    const c = { code: cell("code"), name: cell("name"), brandKeywords: cell("brandKeywords"), keywords: cell("keywords") };
    if (!Object.values(c).some(Boolean)) continue;
    total++;
    const row = i + 1;
    const skip = (message: string) => issues.push({ row, message });

    let product: (typeof all)[number] | undefined;
    if (c.code) {
      product = byCode.get(c.code.toLowerCase());
      if (!product) {
        unmatched++;
        skip(`쇼핑몰에 없는 상품코드입니다: ${[c.code, c.name].filter(Boolean).join(" · ")}`);
        continue;
      }
    } else {
      const named = c.name ? (byName.get(norm(c.name)) ?? []) : [];
      if (named.length !== 1) {
        if (!c.name) skip("상품코드가 비어 있습니다.");
        else if (named.length > 1) skip(`상품코드가 비어 있고, 상품명 '${c.name}' 인 상품이 ${named.length}개입니다. 상품코드를 적어 주세요.`);
        else {
          unmatched++;
          skip(`상품코드가 비어 있고, 상품명 '${c.name}' 인 상품도 없습니다.`);
        }
        continue;
      }
      product = named[0];
    }

    const prev = seen.get(product.id);
    if (prev) {
      skip(`${prev}번째 줄과 같은 상품입니다. 먼저 나온 줄만 반영합니다.`);
      continue;
    }
    seen.set(product.id, row);

    const next = { brandKeywords: cleanKeywords(c.brandKeywords), keywords: cleanKeywords(c.keywords) };
    const problem = keywordsProblem(next.brandKeywords, "브랜드 검색어") ?? keywordsProblem(next.keywords, "검색어설정");
    if (problem) {
      skip(problem);
      continue;
    }
    if (c.code && c.name && norm(c.name) !== norm(product.name)) nameDiffs.push({ row, code: c.code, fileName: c.name, shopName: product.name });

    // 열이 없으면 건드리지 않는다. 열은 있는데 칸이 비었으면 그대로 두거나(기본) 지운다(clearBlank)
    const pick = (k: "brandKeywords" | "keywords") => (colOf[k] < 0 || (!next[k] && !clearBlank) || next[k] === product[k] ? null : next[k]);
    const change = { brandKeywords: pick("brandKeywords"), keywords: pick("keywords") };
    if (change.brandKeywords === null && change.keywords === null) {
      same++;
      continue;
    }
    changes.push({
      row,
      productId: product.id,
      code: product.code,
      productName: product.name,
      ...change,
      before: { brandKeywords: product.brandKeywords, keywords: product.keywords },
    });
  }
  if (!total) throw badRequest("머리줄 아래에 내용이 없습니다.");
  return { total, changes, same, issues, nameDiffs, unmatched };
}

export async function previewKeywordImport(buf: Buffer, clearBlank: boolean) {
  const p = await parse(buf, clearBlank);
  return {
    total: p.total,
    ready: p.changes.length,
    same: p.same,
    unmatched: p.unmatched,
    issues: p.issues.slice(0, 200),
    issueCount: p.issues.length,
    nameDiffs: p.nameDiffs.slice(0, 100),
    nameDiffCount: p.nameDiffs.length,
    sample: p.changes.slice(0, 50).map((c) => ({
      row: c.row,
      code: c.code,
      productName: c.productName,
      brandKeywords: c.brandKeywords ?? c.before.brandKeywords,
      keywords: c.keywords ?? c.before.keywords,
      brandChanged: c.brandKeywords !== null,
      keywordsChanged: c.keywords !== null,
    })),
  };
}

export async function commitKeywordImport(admin: Admin, buf: Buffer, clearBlank: boolean) {
  const p = await parse(buf, clearBlank);
  if (p.changes.length) {
    await db.transaction(async (tx) => {
      for (let i = 0; i < p.changes.length; i += CHUNK) {
        const values = sql.join(
          p.changes.slice(i, i + CHUNK).map((c) => sql`(${c.productId}::int, ${c.brandKeywords}::text, ${c.keywords}::text)`),
          sql`, `,
        );
        await tx.execute(sql`
          update products p
             set brand_keywords = coalesce(v.bk, p.brand_keywords),
                 keywords = coalesce(v.kw, p.keywords),
                 updated_at = now()
            from (values ${values}) as v(id, bk, kw)
           where p.id = v.id and p.deleted_at is null
        `);
      }
    });
    invalidateCatalog();
    await audit(admin.id, "product.keywords.import", "products", { updated: p.changes.length, total: p.total, clearBlank });
  }
  return { updated: p.changes.length, same: p.same, skipped: p.issues.length };
}
