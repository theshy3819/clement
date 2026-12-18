// Cafe24 데이터를 원본 그대로 내려받아 .data/cafe24/raw/*.json 에 저장한다 (새 쇼핑몰 DB 는 건드리지 않는다).
//
// 사용법:
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/dump.ts                              전부 (분류 → 상품 → 할인가 → 회원 → 후기)
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/dump.ts -- --only=products,reviews   일부만 (categories, products, discounts, customers, reviews)
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/dump.ts -- --board=4                 후기 게시판 번호를 직접 지정
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/dump.ts -- --fresh                   상품을 이어받지 않고 처음부터 다시
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/dump.ts -- --since=2015-01-01        후기를 이 날짜부터 (기본 2005-01-01)
//
// - 상품은 하나씩 상세를 받느라 오래 걸린다 (1,000개에 10분쯤). 중간에 끊겨도 다시 실행하면 이어받는다.
// - 회원 파일에는 개인정보가 들어 있다. 이전이 끝나면 .data/cafe24 폴더를 지울 것.
import { ApiError, Cafe24, loadToken, PRIVACY_SCOPE } from "./lib/client";
import { parseArgs, readRaw, writeRaw } from "./lib/files";
import type { RawArticle, RawBoard, RawCategory, RawCustomer, RawDiscount, RawProduct, RawReviews } from "./lib/types";

const args = parseArgs();
const api = new Cafe24();
const only = args.list("only");
const want = (step: string) => !only || only.includes(step);

async function dumpCategories() {
  const all: RawCategory[] = [];
  for (let offset = 0; offset <= 8000; offset += 100) {
    const { categories } = await api.get<{ categories: RawCategory[] }>("categories", { limit: 100, offset });
    all.push(...categories);
    if (categories.length < 100) break;
  }
  writeRaw("categories", all);
  console.log(`✓ 분류 ${all.length}개`);
}

async function dumpProducts() {
  // 1) 상품번호 목록 (since_product_no 로 끝까지 — offset 은 5,000 까지만 되므로 쓰지 않는다)
  const nos: number[] = [];
  for (let since = 0; ; ) {
    const { products } = await api.get<{ products: { product_no: number }[] }>("products", { limit: 100, since_product_no: since, fields: "product_no" });
    if (!products.length) break;
    const max = Math.max(...products.map((p) => p.product_no));
    nos.push(...products.map((p) => p.product_no));
    if (max <= since) break;
    since = max;
  }
  const unique = [...new Set(nos)].sort((a, b) => a - b);
  console.log(`상품 ${unique.length}개 — 상세를 받는 중…`);

  // 2) 상세 (설명·분류·옵션·추가 이미지는 상세에서만 나온다). 50개마다 저장해서 이어받을 수 있게 한다
  const have = new Map<number, RawProduct>();
  if (!args.has("fresh")) for (const p of readRaw<RawProduct[]>("products") ?? []) have.set(p.product_no, p);
  const save = () => writeRaw("products", unique.map((no) => have.get(no)).filter(Boolean));
  let fetched = 0;
  for (const no of unique) {
    if (have.has(no)) continue;
    const { product } = await api.get<{ product: RawProduct }>(`products/${no}`, { embed: "variants,options,additionalimages" });
    have.set(no, product);
    if (++fetched % 50 === 0) {
      save();
      console.log(`  ${have.size}/${unique.length}`);
    }
  }
  save();
  console.log(`✓ 상품 ${unique.length}개 (이번에 ${fetched}개 받음)`);
}

/**
 * 할인가 (프로모션 > 할인 혜택이 걸린 값). 상품 상세에는 없고 discountprice 로 따로 받아야 한다.
 * 목록 조회에 붙여 받을 수 있어 100개씩 금방 끝난다. 혜택은 수시로 바뀌므로 이어받지 않고 매번 새로 받는다.
 */
async function dumpDiscounts() {
  const all: RawDiscount[] = [];
  for (let since = 0; ; ) {
    const { products } = await api.get<{ products: (RawDiscount & { discountprice?: RawDiscount["discountprice"] })[] }>("products", {
      limit: 100,
      since_product_no: since,
      embed: "discountprice",
      fields: "product_no,price,discountprice",
    });
    if (!products.length) break;
    const max = Math.max(...products.map((p) => p.product_no));
    all.push(...products.map((p) => ({ product_no: p.product_no, price: p.price, discountprice: p.discountprice ?? null })));
    if (max <= since) break;
    since = max;
  }
  const byNo = new Map(all.map((d) => [d.product_no, d]));
  const rows = [...byNo.values()].sort((a, b) => a.product_no - b.product_no);
  writeRaw("discounts", rows);
  const discounted = rows.filter((d) => {
    const sale = Number(d.discountprice?.pc_discount_price ?? d.discountprice?.mobile_discount_price ?? 0);
    return sale > 0 && sale < Number(d.price);
  }).length;
  console.log(`✓ 할인가 ${rows.length}개 (그중 할인 중 ${discounted}개)`);
}

async function dumpCustomers() {
  if (loadToken()?.scopes && !loadToken()!.scopes!.includes(PRIVACY_SCOPE)) {
    console.warn("! 회원은 건너뜁니다: 개인정보 권한(mall.read_privacy)이 없습니다. Cafe24 에 권한을 신청하거나 관리자 화면의 회원 엑셀 다운로드를 쓰세요.");
    return;
  }
  // 개인정보 조회 API(customersprivacy)만 전체 목록을 준다. 회원 아이디 순서로 끝까지 넘겨 받는다.
  const byId = new Map<string, RawCustomer>();
  const page = (extra: Record<string, string | number>) => api.get<{ customersprivacy: RawCustomer[] }>("customersprivacy", { limit: 1000, ...extra });
  try {
    for (let since = ""; ; ) {
      const { customersprivacy: rows } = await page(since ? { search_type: "member_id", since_member_id: since } : { search_type: "member_id" });
      const before = byId.size;
      for (const r of rows) byId.set(r.member_id, r);
      if (rows.length < 1000) break;
      if (byId.size === before) throw new Error("회원 목록이 다음 쪽으로 넘어가지 않습니다 (since_member_id).");
      since = rows[rows.length - 1].member_id;
    }
  } catch (e) {
    // 아이디 순 넘기기가 안 되는 쇼핑몰이면 offset 으로 받는다 (8,000 + 1,000 명까지)
    const msg = e instanceof Error ? e.message : String(e);
    if (!(e instanceof ApiError && e.status < 500) && !msg.includes("since_member_id")) throw e;
    console.warn(`! 회원 아이디 순 조회가 되지 않아 offset 방식으로 받습니다: ${msg.slice(0, 200)}`);
    byId.clear();
    for (let offset = 0; offset <= 8000; offset += 1000) {
      const { customersprivacy: rows } = await page({ offset });
      for (const r of rows) byId.set(r.member_id, r);
      if (rows.length < 1000) break;
      if (offset === 8000) console.warn("! 회원이 9,000명을 넘어 일부만 받았습니다. 관리자 화면의 회원 엑셀 다운로드와 비교해 확인하세요.");
    }
  }

  // 수신 동의(sms·news_mail)는 다른 API 에만 있다. 아이디 100개씩 묶어 받아 붙인다
  const ids = [...byId.keys()];
  let agreed = 0;
  for (let i = 0; i < ids.length; i += 100) {
    try {
      const { customers } = await api.get<{ customers: { member_id: string; sms?: string; news_mail?: string }[] }>("customers", {
        member_id: ids.slice(i, i + 100).join(","),
      });
      for (const c of customers) {
        const row = byId.get(c.member_id);
        if (!row) continue;
        row.sms = c.sms;
        row.news_mail = c.news_mail;
        agreed++;
      }
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      console.warn(`! 수신 동의 조회 실패 (${i + 1}~${i + 100}번째 회원): ${e.message.slice(0, 200)}`);
    }
  }
  writeRaw("customers", [...byId.values()]);
  console.log(`✓ 회원 ${byId.size}명 (수신 동의 확인 ${agreed}명)`);
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const DAY = 86_400_000;

/** 기간 안의 글을 모두 받는다. offset 한도(8,000)를 넘는 기간은 반으로 나눠 다시 받는다 */
async function articlesBetween(boardNo: number, start: Date, end: Date, out: Map<number, RawArticle>) {
  const got: RawArticle[] = [];
  for (let offset = 0; ; offset += 100) {
    if (offset > 8000) {
      const mid = new Date(start.getTime() + Math.floor((end.getTime() - start.getTime()) / DAY / 2) * DAY);
      if (mid.getTime() >= end.getTime()) throw new Error(`${ymd(start)} 하루에 글이 8,000개를 넘어 받을 수 없습니다.`);
      await articlesBetween(boardNo, start, mid, out);
      await articlesBetween(boardNo, new Date(mid.getTime() + DAY), end, out);
      return;
    }
    const { articles } = await api.get<{ articles: RawArticle[] }>(`boards/${boardNo}/articles`, {
      limit: 100,
      offset,
      start_date: ymd(start),
      end_date: ymd(end),
    });
    got.push(...articles);
    if (articles.length < 100) break;
  }
  for (const a of got) out.set(a.article_no, a);
}

async function dumpReviews() {
  const { boards } = await api.get<{ boards: RawBoard[] }>("boards");
  writeRaw("boards", boards);
  const picked = args.get("board");
  const candidates = picked ? boards.filter((b) => String(b.board_no) === picked) : boards.filter((b) => /후기|리뷰|review/i.test(b.board_name));
  if (candidates.length !== 1) {
    console.log("게시판 목록:");
    for (const b of boards) console.log(`  ${b.board_no}  ${b.board_name}`);
    throw new Error(
      candidates.length ? "후기 게시판으로 보이는 것이 여러 개입니다. --board=<번호> 로 지정하세요." : "후기 게시판을 찾지 못했습니다. --board=<번호> 로 지정하세요.",
    );
  }
  const board = candidates[0];

  // 한 번에 1년까지만 조회할 수 있어 360일씩 끊어 받는다
  const out = new Map<number, RawArticle>();
  const today = new Date(`${ymd(new Date(Date.now() + 9 * 3600_000))}T00:00:00Z`);
  let start = new Date(`${args.get("since") ?? "2005-01-01"}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) throw new Error("--since 는 YYYY-MM-DD 로 적으세요.");
  while (start.getTime() <= today.getTime()) {
    const end = new Date(Math.min(start.getTime() + 359 * DAY, today.getTime()));
    await articlesBetween(board.board_no, start, end, out);
    start = new Date(end.getTime() + DAY);
  }
  const data: RawReviews = { board_no: board.board_no, board_name: board.board_name, articles: [...out.values()].sort((a, b) => a.article_no - b.article_no) };
  writeRaw("reviews", data);
  console.log(`✓ 후기 게시판 '${board.board_name}'(${board.board_no}) 글 ${out.size}개`);
}

async function main() {
  if (want("categories")) await dumpCategories();
  if (want("products")) await dumpProducts();
  if (want("discounts")) await dumpDiscounts();
  if (want("customers")) await dumpCustomers();
  if (want("reviews")) await dumpReviews();
  console.log(`완료 (API 호출 ${api.calls}번). 다음: npx tsx --env-file-if-exists=.env.local scripts/cafe24/load.ts`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
