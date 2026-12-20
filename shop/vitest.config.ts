// 단위 테스트 설정. DB 는 테스트 파일마다 메모리 안의 PGlite 를 새로 만든다 (src/test/setup.ts).
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/test/setup.ts"],
    // 마이그레이션을 메모리 DB 에 올리는 데 몇 초 걸린다
    testTimeout: 60_000,
    hookTimeout: 120_000,
    pool: "forks",
  },
});
