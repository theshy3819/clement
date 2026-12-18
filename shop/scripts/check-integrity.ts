// 데이터 무결성 점검 (읽기 전용). 사용법: npm run db:check
// DB 제약(외래키·CHECK)으로 막지 못하는, 여러 표에 걸친 규칙을 SQL 로 확인한다.
// 읽기 전용 트랜잭션 안에서만 실행하므로 운영 DB 에 돌려도 아무것도 바꾸지 않는다.
// 오류(error)가 하나라도 있으면 종료 코드 1.
// DATABASE_URL 이 없으면 내장 DB(PGlite, PGLITE_DIR 기본 .data/pglite)를 점검한다 (개발 서버가 쓰는 중이면 먼저 끌 것).
import { existsSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { sslOption } from "../src/lib/db/ssl";
import { DEFAULT_BADGES } from "../src/lib/badges";
import { checkEnv } from "../src/lib/env";

type Check = { level: "error" | "warn"; title: string; sql: string };

const ACTIVE_ORDER = `('paid','preparing','shipped','delivered')`;

const textArray = (ids: string[]) => `ARRAY[${ids.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")}]::text[]`;
/**
 * 설정(shop_settings.data)에 저장된 목록의 id 들. 한 번도 저장하지 않았으면 처음 목록.
 * 배지는 예전 모양({ id: { bg, fg } })이면 처음 목록에 그 키들을 더한 것 (lib/badges.ts badgeListOf 와 같은 기준).
 */
const KNOWN_BADGES = `(SELECT CASE jsonb_typeof(s.data->'badges')
    WHEN 'array' THEN ARRAY(SELECT x->>'id' FROM jsonb_array_elements(s.data->'badges') x)
    WHEN 'object' THEN ${textArray(DEFAULT_BADGES.map((b) => b.id))} || ARRAY(SELECT jsonb_object_keys(s.data->'badges'))
    ELSE ${textArray(DEFAULT_BADGES.map((b) => b.id))} END
  FROM (SELECT 1) one LEFT JOIN shop_settings s ON s.id = 1)`;
const KNOWN_KINDS = `(SELECT CASE jsonb_typeof(s.data->'productKinds')
    WHEN 'array' THEN ARRAY(SELECT x->>'id' FROM jsonb_array_elements(s.data->'productKinds') x)
    ELSE ARRAY['general']::text[] END
  FROM (SELECT 1) one LEFT JOIN shop_settings s ON s.id = 1)`;

const CHECKS: Check[] = [
  // ---- 분류·상품 ----
  { level: "error", title: "상위 분류가 없는 분류", sql: `SELECT c.id, c.parent_id FROM categories c LEFT JOIN categories p ON p.id = c.parent_id WHERE c.parent_id IS NOT NULL AND p.id IS NULL` },
  { level: "error", title: "3단계 이상으로 중첩된 분류 (2단계까지만 지원)", sql: `SELECT c.id, c.parent_id FROM categories c JOIN categories p ON p.id = c.parent_id WHERE p.parent_id IS NOT NULL` },
  { level: "error", title: "선택옵션이 하나도 없는 상품", sql: `SELECT p.id, p.name FROM products p WHERE NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.kind = 'option')` },
  { level: "warn", title: "판매중인데 판매 가능한 옵션이 없는 상품", sql: `SELECT p.id, p.name FROM products p WHERE p.status = 'active' AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.active AND v.kind = 'option')` },
  { level: "error", title: "옵션 없는 상품인데 사용 중인 옵션이 2개 이상", sql: `SELECT p.id, p.name FROM products p WHERE cardinality(p.option_subjects) = 0 AND (SELECT count(*) FROM product_variants v WHERE v.product_id = p.id AND v.active AND v.kind = 'option') > 1` },
  { level: "error", title: "사용 중인 선택옵션의 단계 수가 상품 옵션명 수와 다름", sql: `SELECT p.id, p.name, v.option_name FROM products p JOIN product_variants v ON v.product_id = p.id WHERE v.active AND v.kind = 'option' AND cardinality(v.option_values) <> cardinality(p.option_subjects)` },
  { level: "error", title: "추가옵션의 이름·항목이 비어 있음", sql: `SELECT v.id, v.product_id, v.option_name FROM product_variants v WHERE v.kind = 'supply' AND cardinality(v.option_values) <> 2` },
  { level: "error", title: "추가 분류가 기본 분류와 같은 상품", sql: `SELECT pc.product_id, pc.category_id FROM product_categories pc JOIN products p ON p.id = pc.product_id WHERE p.category_id = pc.category_id` },
  { level: "error", title: "기간 할인 금액이 정가 이상", sql: `SELECT id, name, price, sale_value FROM products WHERE sale_type = 'amount' AND sale_value >= price` },
  { level: "warn", title: "기간 할인 기간이 비어 있음 (적용 안 됨)", sql: `SELECT id, name FROM products WHERE sale_type <> 'none' AND sale_start IS NULL AND sale_end IS NULL` },
  { level: "error", title: "할인가가 정가 이상인 상품", sql: `SELECT id, name, price, sale_price FROM products WHERE sale_price IS NOT NULL AND sale_price >= price` },
  // 배지·상품 종류 목록은 쇼핑몰 설정에 있다 (KNOWN_BADGES · KNOWN_KINDS). 설정에서 지운 값이 상품에 남으면 화면에는 나오지 않는다
  { level: "warn", title: "쇼핑몰 설정의 배지 목록에 없는 배지가 붙은 상품", sql: `SELECT id, name, badges FROM products WHERE deleted_at IS NULL AND NOT (badges <@ (${KNOWN_BADGES})::text[])` },
  { level: "warn", title: "쇼핑몰 설정의 상품 종류 목록에 없는 종류의 상품 (상품정보제공고시가 기본 틀로 보임)", sql: `SELECT id, name, kind FROM products WHERE deleted_at IS NULL AND NOT (kind = ANY((${KNOWN_KINDS})::text[]))` },
  { level: "warn", title: "자동 분류 규칙이 가리키는 배지가 설정에 없음 (그 분류가 비어 보임)", sql: `SELECT id, name, auto_rule FROM categories WHERE auto_rule->>'type' = 'badge' AND NOT (auto_rule->>'value' = ANY((${KNOWN_BADGES})::text[]))` },
  { level: "warn", title: "대표사진이 없는 판매중 상품", sql: `SELECT id, name FROM products WHERE status = 'active' AND image_url IS NULL` },
  { level: "warn", title: "대표사진이 사진 목록에 없는 상품 (예전 형식. 쇼핑몰은 정상이고, 관리자 화면에서 열어 저장하면 맞춰짐)", sql: `SELECT id, name FROM products WHERE image_url IS NOT NULL AND NOT (image_url = ANY(images))` },
  { level: "warn", title: "사진은 있는데 대표사진이 비어 있는 상품", sql: `SELECT id, name FROM products WHERE image_url IS NULL AND cardinality(images) > 0` },
  { level: "warn", title: "여러 옵션이 같은 관리코드(SKU)를 씀", sql: `SELECT sku, count(*) AS n, array_agg(product_id) AS products FROM product_variants WHERE sku IS NOT NULL AND sku <> '' GROUP BY sku HAVING count(*) > 1` },
  { level: "error", title: "지운 옵션이 아직 사용 중으로 표시됨", sql: `SELECT id, product_id, option_name FROM product_variants WHERE deleted_at IS NOT NULL AND active` },
  { level: "error", title: "관련 상품이 한 방향으로만 연결됨 (양쪽에 한 줄씩 있어야 함)", sql: `SELECT r.product_id, r.related_id FROM product_relations r WHERE NOT EXISTS (SELECT 1 FROM product_relations x WHERE x.product_id = r.related_id AND x.related_id = r.product_id)` },
  { level: "error", title: "자기 자신을 관련 상품으로 연결", sql: `SELECT product_id FROM product_relations WHERE product_id = related_id` },
  { level: "warn", title: "휴지통 상품이 메인 진열에 남음", sql: `SELECT h.section_id, h.product_id FROM home_section_products h JOIN products p ON p.id = h.product_id WHERE p.deleted_at IS NOT NULL` },
  { level: "warn", title: "휴지통 상품이 분류 고정 순서에 남음", sql: `SELECT cp.category_id, cp.product_id FROM category_pins cp JOIN products p ON p.id = cp.product_id WHERE p.deleted_at IS NOT NULL` },
  { level: "warn", title: "휴지통 상품이 관련 상품 연결에 남음", sql: `SELECT r.product_id, r.related_id FROM product_relations r JOIN products p ON p.id IN (r.product_id, r.related_id) WHERE p.deleted_at IS NOT NULL` },
  { level: "error", title: "음수 옵션 금액으로 0원 미만이 되는 옵션", sql: `SELECT v.id, p.name, v.option_name FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.kind = 'option' AND coalesce(p.sale_price, p.price) + v.price_delta < 0` },

  // ---- 주문 ----
  { level: "error", title: "상품이 없는 주문", sql: `SELECT o.order_no, o.status FROM orders o WHERE NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id)` },
  { level: "error", title: "주문 상품 금액 = 단가 × 수량 이 아님", sql: `SELECT o.order_no, i.id, i.unit_price, i.quantity, i.line_total FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.line_total <> i.unit_price * i.quantity` },
  { level: "error", title: "주문 상품의 옵션이 사라짐 (상품을 지움)", sql: `SELECT o.order_no, i.product_name, i.option_name FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN product_variants v ON v.id = i.variant_id WHERE v.id IS NULL` },
  { level: "error", title: "주문 상품의 옵션이 다른 상품 것", sql: `SELECT o.order_no, i.id FROM order_items i JOIN orders o ON o.id = i.order_id JOIN product_variants v ON v.id = i.variant_id WHERE v.product_id <> i.product_id` },
  { level: "error", title: "결제 완료 이후 상태인데 결제 시각이 없음", sql: `SELECT order_no, status FROM orders WHERE status IN ${ACTIVE_ORDER} AND paid_at IS NULL` },
  // 운송장은 상품별(order_items)로도 붙는다(부분 출고). 상품에도 주문에도 없을 때만 오류
  { level: "error", title: "배송 중·완료 상품인데 운송장이 상품에도 주문에도 없음", sql: `SELECT o.order_no, i.id, i.status FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.status IN ('shipped','delivered') AND i.tracking_no IS NULL AND o.tracking_no IS NULL` },
  { level: "error", title: "배송 중·완료 주문인데 출고 시각이 없음", sql: `SELECT order_no, status FROM orders WHERE status IN ('shipped','delivered') AND shipped_at IS NULL` },
  { level: "error", title: "취소 철회용 기록(cancel_snapshot)이 취소되지 않은 주문에 남음", sql: `SELECT order_no, status FROM orders WHERE cancel_snapshot IS NOT NULL AND status <> 'cancelled'` },
  { level: "error", title: "배송 완료인데 완료 시각이 없음", sql: `SELECT order_no FROM orders WHERE status = 'delivered' AND delivered_at IS NULL` },
  { level: "error", title: "취소됐는데 취소 시각이 없음", sql: `SELECT order_no FROM orders WHERE status = 'cancelled' AND cancelled_at IS NULL` },
  { level: "warn", title: "무통장 입금기한이 지났는데 아직 입금전 (자동취소 크론이 안 돎)", sql: `SELECT order_no, expires_at FROM orders WHERE status = 'pending_payment' AND payment_method = 'bank' AND receipt_price = 0 AND expires_at < now() - interval '1 hour'` },
  { level: "warn", title: "카드 승인됐는데 재고가 없어 환불이 필요한 주문", sql: `SELECT order_no FROM orders WHERE refund_needed` },
  { level: "error", title: "주문 상태 이력이 현재 상태와 다름", sql: `SELECT o.order_no, o.status, h.to_status FROM orders o JOIN LATERAL (SELECT to_status FROM order_status_history WHERE order_id = o.id ORDER BY created_at DESC, id DESC LIMIT 1) h ON true WHERE h.to_status <> o.status` },
  // ---- 재고 (선결제 우선: 배송·완료 상품만 창고재고에서 빠진다) ----
  { level: "error", title: "배송·완료 상품인데 재고 차감 표시가 없음", sql: `SELECT o.order_no, i.id, i.status FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.status IN ('shipped','delivered') AND NOT i.stock_used` },
  { level: "error", title: "주문·취소·반품·품절 상품인데 재고 차감 표시가 남음", sql: `SELECT o.order_no, i.id, i.status FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.status IN ('pending_payment','cancelled','returned','soldout') AND i.stock_used` },
  { level: "error", title: "교환 줄인데 교환 접수 기록이 없음", sql: `SELECT o.order_no, i.id, i.exchange_role FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.exchange_role IS NOT NULL AND i.exchange_id IS NULL` },
  {
    level: "error",
    title: "교환 접수 금액이 교환 상품 줄 합계와 다름",
    sql: `SELECT o.order_no, e.id, e.before_amount, e.after_amount, s.old_sum, s.new_sum FROM order_exchanges e JOIN orders o ON o.id = e.order_id JOIN LATERAL (SELECT coalesce(sum(unit_price * quantity) FILTER (WHERE role = 'old'), 0) AS old_sum, coalesce(sum(unit_price * quantity) FILTER (WHERE role = 'new'), 0) AS new_sum FROM order_exchange_items WHERE exchange_id = e.id) s ON true WHERE s.old_sum <> e.before_amount OR s.new_sum <> e.after_amount`,
  },
  { level: "warn", title: "가용재고가 음수인 옵션 (예약이 창고재고보다 많음)", sql: `SELECT v.id, v.option_name, v.stock, r.reserved FROM product_variants v JOIN (SELECT i.variant_id, sum(i.quantity) AS reserved FROM order_items i JOIN orders o ON o.id = i.order_id WHERE NOT i.stock_used AND i.status IN ('pending_payment','paid','preparing') AND NOT (o.status = 'pending_payment' AND o.payment_method IN ('card','card_simple','card_manual') AND o.receipt_price = 0) GROUP BY i.variant_id) r ON r.variant_id = v.id WHERE v.stock < r.reserved` },

  // ---- 회원·적립금·쿠폰·후기 ----
  { level: "error", title: "쓸 수 있는 적립금이 음수인 회원", sql: `SELECT customer_id, sum(delta) AS balance FROM point_ledger WHERE available_at <= now() GROUP BY customer_id HAVING sum(delta) < 0` },
  { level: "error", title: "적립금을 썼는데 사용 기록이 맞지 않음", sql: `SELECT o.order_no, o.points_used, -coalesce(sum(l.delta) FILTER (WHERE l.kind = 'order_use'), 0) AS ledger FROM orders o LEFT JOIN point_ledger l ON l.order_id = o.id WHERE o.points_used > 0 AND o.customer_id IS NOT NULL GROUP BY o.id HAVING o.points_used <> -coalesce(sum(l.delta) FILTER (WHERE l.kind = 'order_use'), 0)` },
  { level: "error", title: "쿠폰 사용 주문·사용 시각이 짝이 안 맞음", sql: `SELECT id, used_order_id, used_at FROM customer_coupons WHERE (used_order_id IS NULL) <> (used_at IS NULL)` },
  { level: "error", title: "주문에 쓴 쿠폰이 그 주문에 사용 처리되지 않음", sql: `SELECT o.order_no, o.status, cc.used_order_id FROM orders o JOIN customer_coupons cc ON cc.id = o.customer_coupon_id WHERE o.status NOT IN ('cancelled','expired') AND cc.used_order_id IS DISTINCT FROM o.id` },
  {
    level: "error",
    title: "주문의 쿠폰 할인액과 쓴 쿠폰들의 할인액 합이 다름",
    sql: `SELECT o.order_no, o.coupon_discount, COALESCE(SUM(cc.used_discount), 0) AS used FROM orders o LEFT JOIN customer_coupons cc ON cc.used_order_id = o.id WHERE o.status NOT IN ('cancelled','expired') GROUP BY o.id HAVING o.coupon_discount <> COALESCE(SUM(cc.used_discount), 0)`,
  },
  { level: "error", title: "고정 기간 쿠폰인데 안 쓴 발급분의 기간이 틀과 다름", sql: `SELECT cc.id, c.name FROM customer_coupons cc JOIN coupons c ON c.id = cc.coupon_id WHERE c.period_mode = 'fixed' AND cc.used_order_id IS NULL AND (cc.expires_at IS DISTINCT FROM c.ends_at OR cc.starts_at IS DISTINCT FROM c.starts_at)` },
  { level: "error", title: "지운 쿠폰 틀에 안 쓴 발급분이 남음", sql: `SELECT cc.id, c.name FROM customer_coupons cc JOIN coupons c ON c.id = cc.coupon_id WHERE c.deleted_at IS NOT NULL AND cc.used_order_id IS NULL` },
  { level: "error", title: "다른 회원의 쿠폰을 쓴 주문", sql: `SELECT o.order_no FROM orders o JOIN customer_coupons cc ON cc.id = o.customer_coupon_id WHERE o.customer_id IS DISTINCT FROM cc.customer_id` },
  {
    level: "warn",
    title: "후기 적립이 남아 있는데 그 상품에 노출 중인 본인 후기가 없음 (잔액 부족으로 일부만 회수된 경우 포함)",
    sql: `SELECT pl.customer_id, pl.ref, SUM(pl.delta) AS left FROM point_ledger pl WHERE pl.ref LIKE 'rv:%' GROUP BY pl.customer_id, pl.ref HAVING SUM(pl.delta) > 0 AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.customer_id = pl.customer_id AND 'rv:' || COALESCE(r.moved_from_product_id, r.product_id) = pl.ref AND r.status = 'visible')`,
  },
  { level: "error", title: "후기 적립이 같은 상품에 두 번 이상 나감", sql: `SELECT customer_id, ref, SUM(delta) FROM point_ledger WHERE ref LIKE 'rv:%' GROUP BY customer_id, ref HAVING SUM(delta) > (SELECT MAX(delta) FROM point_ledger p2 WHERE p2.ref LIKE 'rv:%' AND p2.delta > 0)` },
  { level: "error", title: "가져온 후기에 회원·주문 상품이 붙어 있거나, 구매 후기에 가져오기 묶음 번호가 있음", sql: `SELECT id FROM reviews WHERE (source = 'imported' AND (customer_id IS NOT NULL OR order_item_id IS NOT NULL)) OR (source = 'purchase' AND import_batch_id IS NOT NULL)` },
  {
    level: "warn",
    title: "진행 중인 '특정 상품' 혜택에 대상 상품이 없음",
    sql: `SELECT b.id, b.name FROM benefits b WHERE b.active AND b.ends_at > now() AND b.scope = 'items' AND NOT EXISTS (SELECT 1 FROM benefit_products bp WHERE bp.benefit_id = b.id)`,
  },
  {
    level: "warn",
    title: "진열 고정 상품이 이제 그 분류에 없음 (분류를 옮긴 상품, 목록에는 영향 없음)",
    sql: `SELECT cp.category_id, cp.product_id FROM category_pins cp JOIN products p ON p.id = cp.product_id JOIN categories c ON c.id = cp.category_id WHERE NOT EXISTS (SELECT 1 FROM categories x WHERE (x.id = c.id OR x.parent_id = c.id) AND (x.id = p.category_id OR EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id = x.id)))`,
  },
  { level: "error", title: "기본 배송지가 둘 이상인 회원", sql: `SELECT customer_id, count(*) AS n FROM customer_addresses WHERE is_default GROUP BY customer_id HAVING count(*) > 1` },
  { level: "warn", title: "출처를 알 수 없는 후기 (구매 후기인데 회원도 주문 상품도 없음)", sql: `SELECT id, product_id FROM reviews WHERE source = 'purchase' AND order_item_id IS NULL AND customer_id IS NULL` },
  { level: "error", title: "가져온 후기에 원래 번호(external_id)·가져오기 묶음이 모두 없음", sql: `SELECT id, product_id FROM reviews WHERE source = 'imported' AND external_id IS NULL AND import_batch_id IS NULL` },
  { level: "error", title: "후기의 주문 상품이 다른 상품인데 옮겨진 후기로 적혀 있지 않음 (구매 인증 후기로 잘못 집계됨)", sql: `SELECT r.id, r.product_id, i.product_id AS ordered FROM reviews r JOIN order_items i ON i.id = r.order_item_id WHERE i.product_id <> r.product_id AND r.moved_from_product_id IS DISTINCT FROM i.product_id` },
  { level: "error", title: "옮겨진 후기 표시(moved_from_product_id)가 구매 후기가 아닌 후기에 있거나, 지금 상품과 같음", sql: `SELECT id, source, product_id, moved_from_product_id FROM reviews WHERE moved_from_product_id IS NOT NULL AND (source <> 'purchase' OR moved_from_product_id = product_id)` },

  // ---- 운영 ----
  {
    level: "error",
    title: "1:1 문의의 주문번호가 작성자 본인 주문이 아님",
    sql: `SELECT i.id, i.order_no FROM inquiries i WHERE i.order_no IS NOT NULL AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.order_no = i.order_no AND o.customer_id = i.customer_id)`,
  },
  {
    level: "error",
    title: "답변 표시가 어긋난 1:1 문의 (답변 내용과 답변 시각 중 하나만 있음)",
    sql: `SELECT id FROM inquiries WHERE (answer IS NULL) <> (answered_at IS NULL)`,
  },
  { level: "error", title: "로그인 가능한 대표(owner) 계정이 없음", sql: `SELECT 'none' AS owner WHERE NOT EXISTS (SELECT 1 FROM admin_users WHERE role = 'owner' AND active)` },
  { level: "warn", title: "쇼핑몰 설정이 저장되지 않음 (기본값 사용 중)", sql: `SELECT 'none' AS settings WHERE NOT EXISTS (SELECT 1 FROM shop_settings WHERE id = 1)` },
];

type Runner = { name: string; query: (sql: string) => Promise<unknown[]>; close: () => Promise<void> };

/** 읽기 전용 트랜잭션을 연 실행기. Postgres(DATABASE_URL) 또는 내장 PGlite */
async function open(): Promise<Runner> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({ connectionString: url, max: 1, ...sslOption(url, process.env.DATABASE_SSL_CA) });
    const client = await pool.connect();
    await client.query("BEGIN TRANSACTION READ ONLY");
    return {
      name: new URL(url).host,
      query: async (q) => (await client.query(q)).rows,
      close: async () => {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
        await pool.end();
      },
    };
  }
  const dir = process.env.PGLITE_DIR ?? ".data/pglite";
  if (!existsSync(dir)) throw new Error(`내장 DB 폴더가 없습니다 (${dir}). 먼저 npm run db:migrate 를 실행하세요.`);
  const pg = new PGlite(dir);
  await pg.exec("BEGIN TRANSACTION READ ONLY");
  return {
    name: `PGlite (${dir})`,
    query: async (q) => (await pg.query(q)).rows,
    close: async () => {
      await pg.exec("ROLLBACK").catch(() => {});
      await pg.close();
    },
  };
}

async function main() {
  // 환경변수 형식 점검 (값은 찍지 않는다). 오류가 있어도 DB 점검은 계속한다
  const envIssues = checkEnv();
  for (const i of envIssues) console.log(`  ${i.level === "error" ? "✗" : "!"} 환경변수 ${i.key}: ${i.message}`);
  const runner = await open();
  console.log(`점검 대상: ${runner.name}\n`);
  let errors = envIssues.filter((i) => i.level === "error").length;
  let warns = envIssues.filter((i) => i.level === "warn").length;
  try {
    for (const c of CHECKS) {
      const rows = await runner.query(c.sql);
      if (!rows.length) {
        console.log(`  ✓ ${c.title}`);
        continue;
      }
      if (c.level === "error") errors++;
      else warns++;
      console.log(`  ${c.level === "error" ? "✗" : "!"} ${c.title}: ${rows.length}건`);
      for (const r of rows.slice(0, 5)) console.log(`      ${JSON.stringify(r)}`);
      if (rows.length > 5) console.log(`      … 외 ${rows.length - 5}건`);
    }
  } finally {
    await runner.close();
  }
  console.log(`\n오류 ${errors}개 · 확인 필요 ${warns}개 (점검 ${CHECKS.length}개)`);
  process.exit(errors ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
