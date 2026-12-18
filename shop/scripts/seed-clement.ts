// 사용법: npm run db:seed:clement   (db:migrate · db:seed:defaults 다음에 한 번)
// CLEMENT 의 상품 분류 5개를 넣는다. 이미 있으면 건너뛴다. 여러 번 실행해도 결과가 같다.
// 쇼핑몰 이름·사업자 정보·결제 키는 설치 마법사(/admin/setup)와 관리자 설정에서 넣는다.
export {};
const CATEGORIES = [
  { id: "bag", name: "가방" },
  { id: "shoes", name: "신발" },
  { id: "clothing", name: "의류" },
  { id: "jewelry", name: "시계·주얼리" },
  { id: "accessory", name: "액세서리" },
];

async function main() {
  const { db, schema } = await import("../src/lib/db");
  const rows = CATEGORIES.map((c, i) => ({ ...c, sort: (i + 1) * 10 }));
  const added = await db.insert(schema.categories).values(rows).onConflictDoNothing().returning({ id: schema.categories.id });
  console.log(`  분류 ${added.length}개 추가 (이미 있던 ${rows.length - added.length}개는 그대로)`);
  console.log("✓ CLEMENT 기본 분류 준비됨");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
