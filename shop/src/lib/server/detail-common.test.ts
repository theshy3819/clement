// 분류별 상세 안내 이미지: 저장한 것이 상품 분류에 맞게 조회되는지 (메모리 DB)
import { beforeAll, describe, expect, it } from "vitest";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { detailBlockInput, getDetailBlocks, listDetailBlockRows, saveDetailBlock } from "./content";

const IMG = (n: number) => `/uploads/test-${String(n).padStart(16, "0")}s.webp`;
let adminId = 0;

beforeAll(async () => {
  await migrateTestDb();
  const [admin] = await db.insert(schema.adminUsers).values({ email: "p06@example.com", passwordHash: "x", name: "관리자" }).returning({ id: schema.adminUsers.id });
  adminId = admin.id;
  await db.insert(schema.categories).values([
    { id: "outer", name: "아우터", parentId: null },
    { id: "coat", name: "코트", parentId: "outer" },
    { id: "bag", name: "가방", parentId: null },
  ]);
});

describe("상세 안내 이미지 (전체 공통 · 분류별)", () => {
  it("입력 검증: 올린 사진 10장까지, 분류는 안 보내면 전체 공통", () => {
    expect(detailBlockInput.parse({ images: [IMG(1)] })).toEqual({ images: [IMG(1)], categoryId: "" });
    expect(detailBlockInput.safeParse({ images: ["https://evil.example/a.png"] }).success).toBe(false);
    expect(detailBlockInput.safeParse({ images: Array.from({ length: 11 }, (_, i) => IMG(i)) }).success).toBe(false);
  });

  it("전체 공통만 있으면 어느 분류 상품이든 그것을 쓴다", async () => {
    expect(await saveDetailBlock(adminId, "top", [IMG(1)])).toEqual([]);
    await saveDetailBlock(adminId, "bottom", [IMG(2)]);
    expect(await getDetailBlocks()).toEqual({ top: [IMG(1)], bottom: [IMG(2)] });
    expect(await getDetailBlocks("coat")).toEqual({ top: [IMG(1)], bottom: [IMG(2)] });
  });

  it("분류에 따로 두면 그 분류와 하위 분류 상품에만 대신 나간다 (상단·하단 따로)", async () => {
    await saveDetailBlock(adminId, "top", [IMG(3)], "outer");
    expect(await getDetailBlocks("outer")).toEqual({ top: [IMG(3)], bottom: [IMG(2)] });
    expect(await getDetailBlocks("coat")).toEqual({ top: [IMG(3)], bottom: [IMG(2)] });
    expect(await getDetailBlocks("bag")).toEqual({ top: [IMG(1)], bottom: [IMG(2)] });
    expect(await getDetailBlocks()).toEqual({ top: [IMG(1)], bottom: [IMG(2)] });
    // 하위 분류에 또 따로 두면 더 가까운 쪽이 이긴다
    await saveDetailBlock(adminId, "top", [IMG(4)], "coat");
    expect((await getDetailBlocks("coat")).top).toEqual([IMG(4)]);
    expect((await getDetailBlocks("outer")).top).toEqual([IMG(3)]);
  });

  it("분류 것을 비워 저장하면 줄이 지워지고 위 분류·전체 공통으로 돌아간다", async () => {
    expect(await saveDetailBlock(adminId, "top", [], "coat")).toEqual([IMG(4)]);
    expect((await getDetailBlocks("coat")).top).toEqual([IMG(3)]);
    expect((await listDetailBlockRows()).some((r) => r.categoryId === "coat")).toBe(false);
    await saveDetailBlock(adminId, "top", [], "outer");
    expect((await getDetailBlocks("coat")).top).toEqual([IMG(1)]);
    // 전체 공통은 비워도 줄이 남는다 (아무것도 넣지 않음)
    await saveDetailBlock(adminId, "top", []);
    expect(await getDetailBlocks("coat")).toEqual({ top: [], bottom: [IMG(2)] });
    expect((await listDetailBlockRows()).filter((r) => r.categoryId === "").length).toBe(2);
  });

  it("없는 분류에는 저장할 수 없다", async () => {
    await expect(saveDetailBlock(adminId, "top", [IMG(5)], "no-such")).rejects.toMatchObject({ status: 404 });
  });
});
