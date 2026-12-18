// 브라우저 테스트(Playwright) 설정. 실행: npm run test:e2e
// 서버와 DB 는 e2e/support/serve.ts 가 실행마다 새로 준비한다 (전용 DB shop_e2e, 포트 3210, 빌드 폴더 .next-e2e).
// 단위 테스트(vitest)는 src/**/*.test.ts, 여기는 e2e/**/*.spec.ts 만 본다 (서로의 파일을 집지 않는다).
import { defineConfig, devices } from "@playwright/test";
import { E2E_BASE_URL } from "./e2e/support/env";

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  // 한 DB·한 서버를 같이 쓰는 흐름이라 차례로 돌린다
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  outputDir: "e2e/.tmp/results",
  reporter: [["list"], ["html", { outputFolder: "e2e/.tmp/report", open: "never" }]],
  use: {
    baseURL: E2E_BASE_URL,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // 관리자 주문 화면의 표 머리(모두 선택)는 넓은 화면에서만 보인다
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: "npx tsx e2e/support/serve.ts",
    url: E2E_BASE_URL,
    // DB 준비 + next build 까지 기다린다
    timeout: 600_000,
    // 이미 떠 있는 서버(다른 DB 를 보고 있을 수 있다)를 쓰지 않는다
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
  },
});
