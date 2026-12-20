// 사용법: npm run db:seed:defaults   (npm run db:setup 에 들어 있다)
// 새 쇼핑몰이 처음부터 갖고 있어야 하는 기본값을 넣는다. 운영 DB 에 돌려도 된다. 여러 번 실행해도 결과가 같다.
// 넣는 내용은 src/lib/server/default-data.ts 에 있고, 설치 마법사도 같은 함수를 부른다.
// (import 가 없는 파일이 전역 스크립트로 읽혀 다른 스크립트의 main 과 겹치지 않게 모듈로 표시한다)
export {};
async function main() {
  const { seedDefaults } = await import("../src/lib/server/default-data");
  for (const line of await seedDefaults()) console.log(`  ${line}`);
  console.log("✓ default data ready");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
