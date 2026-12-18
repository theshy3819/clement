// 이미 나간 마이그레이션을 고치면 이 테스트가 막는다 (scripts/migration-lock.ts).
import { describe, expect, it } from "vitest";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fingerprint, lockProblems } from "../../../scripts/migration-lock";

const DIR = path.resolve(__dirname, "../../../drizzle");

function copy() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mig-lock-"));
  cpSync(DIR, dir, { recursive: true });
  return dir;
}

describe("마이그레이션 잠금", () => {
  it("저장소의 마이그레이션이 잠금과 맞는다", () => {
    expect(lockProblems()).toEqual([]);
  });

  it("줄바꿈만 다르면 같은 지문이다", () => {
    expect(fingerprint("a\r\nb\r\n")).toBe(fingerprint("a\nb\n"));
  });

  it("잠근 파일을 고치면 알려 준다", () => {
    const dir = copy();
    try {
      const f = path.join(dir, "0000_init.sql");
      writeFileSync(f, readFileSync(f, "utf8") + "\n-- 몰래 고침\n");
      expect(lockProblems(dir).join(" ")).toContain("0000_init: 이미 잠근 마이그레이션이 바뀌었습니다");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("잠그지 않은 새 마이그레이션이 있으면 알려 준다", () => {
    const dir = copy();
    try {
      const j = path.join(dir, "meta/_journal.json");
      const journal = JSON.parse(readFileSync(j, "utf8"));
      const idx = journal.entries.length;
      const tag = `${String(idx).padStart(4, "0")}_extra`;
      journal.entries.push({ idx, version: "7", when: 1, tag, breakpoints: true });
      writeFileSync(j, JSON.stringify(journal));
      writeFileSync(path.join(dir, `${tag}.sql`), "select 1;\n");
      expect(lockProblems(dir).join(" ")).toContain(`${tag}: 잠금에 없습니다`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
