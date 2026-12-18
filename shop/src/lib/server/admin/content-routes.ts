// 배너·팝업·공지 관리자 API 는 모양이 같아서 한 곳에서 만든다 (route.ts 는 이걸 내보내기만 한다)
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "./auth";
import { createRow, deleteRow, updateRow } from "../content";
import { badRequest, handle } from "../errors";
import type { schema } from "@/lib/db";
import { readJson } from "@/lib/server/http";

type Table = typeof schema.banners | typeof schema.popups | typeof schema.notices | typeof schema.faqs;
type Ctx = { params: Promise<{ id: string }> };

const idOf = async (ctx: Ctx) => {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
  return id;
};
const quick = z
  .object({ active: z.boolean().optional(), sortOrder: z.coerce.number().int().min(0).max(9999).optional() })
  .refine((v) => v.active !== undefined || v.sortOrder !== undefined, "바꿀 내용이 없습니다.");

/** 공지는 순서 대신 '상단 고정'을 바꾼다 */
export const noticeQuick = z
  .object({ active: z.boolean().optional(), pinned: z.boolean().optional() })
  .refine((v) => v.active !== undefined || v.pinned !== undefined, "바꿀 내용이 없습니다.");

export function contentRoutes<T extends Table>(
  table: T,
  input: z.ZodType<T["$inferInsert"]>,
  kind: "banner" | "popup" | "notice" | "faq",
  quickInput: z.ZodType<object> = quick,
) {
  return {
    /** 만들기 */
    POST: (req: NextRequest) =>
      handle(async () => {
        const admin = await requireAdminApi(req, "content");
        const values = input.parse(await readJson(req));
        const id = await createRow(table, values);
        await audit(admin.id, `${kind}.create`, `${kind}:${id}`, values);
        return NextResponse.json({ id }, { status: 201 });
      }),
    /** 전체 수정 */
    PUT: (req: NextRequest, ctx: Ctx) =>
      handle(async () => {
        const admin = await requireAdminApi(req, "content");
        const id = await idOf(ctx);
        const values = input.parse(await readJson(req));
        await updateRow(table, id, values);
        await audit(admin.id, `${kind}.update`, `${kind}:${id}`, values);
        return NextResponse.json({ ok: true });
      }),
    /** 보이기/숨기기·순서만 */
    PATCH: (req: NextRequest, ctx: Ctx) =>
      handle(async () => {
        const admin = await requireAdminApi(req, "content");
        const id = await idOf(ctx);
        const values = quickInput.parse(await readJson(req));
        await updateRow(table, id, values as Partial<T["$inferInsert"]>);
        await audit(admin.id, `${kind}.update`, `${kind}:${id}`, values);
        return NextResponse.json({ ok: true });
      }),
    DELETE: (req: NextRequest, ctx: Ctx) =>
      handle(async () => {
        const admin = await requireAdminApi(req, "content");
        const id = await idOf(ctx);
        await deleteRow(table, id);
        await audit(admin.id, `${kind}.delete`, `${kind}:${id}`);
        return NextResponse.json({ ok: true });
      }),
  };
}
