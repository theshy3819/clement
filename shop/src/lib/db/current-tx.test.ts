// 트랜잭션 안에서 설정·혜택 규칙을 읽어도 멈추지 않는지 (메모리 DB).
// PGlite 는 연결이 하나라, 트랜잭션 안에서 트랜잭션 밖 연결로 읽으면 서로를 기다리며 영영 끝나지 않는다.
// 가입(적립금 지급)·주문(배송비·혜택 계산)이 이 길을 탄다. 그래서 두 읽기는 currentTx 로 지금 트랜잭션을 찾아 그 연결로 읽는다.
import { AsyncResource } from "node:async_hooks";
import { beforeAll, describe, expect, it } from "vitest";
import { currentTx, db, schema } from "@/lib/db";
import { getBenefitRules } from "@/lib/server/benefits";
import { getSettings } from "@/lib/server/settings";
import { migrateTestDb } from "@/test/db";

beforeAll(async () => {
  await migrateTestDb();
});

describe("currentTx", () => {
  it("트랜잭션 밖에서는 null, 안에서는 그 트랜잭션", async () => {
    expect(currentTx()).toBeNull();
    await db.transaction(async (tx) => {
      expect(currentTx()).toBe(tx);
      // await 를 건너도 같은 트랜잭션
      await tx.select({ id: schema.adminUsers.id }).from(schema.adminUsers);
      expect(currentTx()).toBe(tx);
    });
    expect(currentTx()).toBeNull();
  });

  it("동시에 도는 다른 작업에는 새지 않는다", async () => {
    let inside: unknown;
    const other = new Promise<unknown>((resolve) => setTimeout(() => resolve(currentTx()), 20));
    await db.transaction(async (tx) => {
      inside = currentTx() === tx;
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(inside).toBe(true);
    expect(await other).toBeNull();
  });

  it("트랜잭션 안에서 설정과 혜택 규칙을 읽어도 끝난다", { timeout: 10_000 }, async () => {
    const result = await db.transaction(async (tx) => {
      // 트랜잭션이 연결을 쥐고 있는 상태를 만든다
      await tx.insert(schema.adminUsers).values({ email: "tx@example.com", passwordHash: "x", name: "관리자" });
      const settings = await getSettings();
      const rules = await getBenefitRules();
      return { bank: settings.pay.bank, rules: rules.length };
    });
    expect(result).toEqual({ bank: false, rules: 0 });
  });

  it("트랜잭션 안에서 예약해 둔 일은 끝난 트랜잭션을 쓰지 않는다 (응답 뒤에 보내는 메일)", async () => {
    let later: (() => Promise<unknown>) | null = null;
    await db.transaction(async (tx) => {
      await tx.select({ id: schema.adminUsers.id }).from(schema.adminUsers);
      // 여기서 만든 함수는 이 트랜잭션의 비동기 문맥을 물고 있다 (after() 가 하는 일과 같다)
      later = AsyncResource.bind(async () => ({ tx: currentTx(), settings: await getSettings() }));
    });
    const result = (await later!()) as { tx: unknown; settings: { pay: { bank: boolean } } };
    expect(result.tx).toBeNull();
    expect(result.settings.pay.bank).toBe(false);
  });

  it("트랜잭션이 되돌려지면 밖에서는 다시 평소대로 읽는다", async () => {
    await expect(
      db.transaction(async () => {
        throw new Error("일부러 되돌림");
      }),
    ).rejects.toThrow("일부러 되돌림");
    expect(currentTx()).toBeNull();
    expect((await getSettings()).pay.bank).toBe(false);
  });
});
