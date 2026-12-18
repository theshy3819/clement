// Cafe24 API 사용 승인 (처음 한 번, 또는 2주 넘게 쉬었을 때).
// 사용법: npx tsx --env-file-if-exists=.env.local scripts/cafe24/auth.ts
//   1) 화면에 나온 주소를 브라우저에서 열고 쇼핑몰 대표 관리자로 로그인해 권한을 승인한다.
//   2) 승인하면 CAFE24_REDIRECT_URI 로 이동한다. 그때 주소창의 주소 전체(…?code=…&state=…)를 복사해 붙여 넣는다.
//      코드는 1분 동안만 쓸 수 있으니 바로 붙여 넣을 것.
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { authorizeUrl, exchangeCode, SCOPES } from "./lib/client";

async function main() {
  const state = randomBytes(12).toString("hex");
  console.log("아래 주소를 브라우저에서 열어 승인하세요:\n");
  console.log(authorizeUrl(state));
  console.log("\n'동의' 버튼까지 누른 뒤, 주소창에 ?code=… 가 보이는 주소 전체를 붙여 넣고 Enter (코드는 1분만 유효):");

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let code = "";
  while (!code) {
    const answer = (await rl.question("> ")).trim();
    if (!answer) continue;
    if (!/^https?:\/\//i.test(answer)) {
      code = answer;
      break;
    }
    const u = new URL(answer);
    const err = u.searchParams.get("error");
    if (err) throw new Error(`승인되지 않았습니다: ${err} ${u.searchParams.get("error_description") ?? ""}`);
    if (!u.searchParams.get("code")) {
      console.log("이 주소에는 code 가 없습니다 (아직 동의 화면입니다). 브라우저에서 동의를 누른 뒤 바뀐 주소를 다시 붙여 넣으세요.");
      continue;
    }
    if (u.searchParams.get("state") !== state) throw new Error("state 값이 다릅니다. 방금 연 승인 주소로 다시 시도하세요.");
    code = u.searchParams.get("code")!;
  }
  rl.close();

  const token = await exchangeCode(code);
  const missing = SCOPES.filter((s) => token.scopes && !token.scopes.includes(s));
  console.log("✓ 토큰을 저장했습니다 (.data/cafe24/token.json)");
  if (missing.length) console.warn(`! 승인되지 않은 권한: ${missing.join(", ")} — Cafe24 개발자센터 앱 설정에서 권한을 켜고 다시 승인하세요.`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
