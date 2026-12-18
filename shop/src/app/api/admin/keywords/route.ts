import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { addKeywords, saveKeywords } from "@/lib/server/search";

/** 여러 개 추가 (줄바꿈·쉼표) */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display", "write");
    const { text } = z.object({ text: z.string().max(5000) }).parse(await readJson(req));
    const n = await addKeywords(text);
    await audit(admin.id, "keyword.add", "keywords", { n });
    return NextResponse.json({ added: n }, { status: 201 });
  });
}

/** 목록 저장: 단어·노출·순서 (단어를 비우면 삭제) */
export async function PUT(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "display", "write");
    const { rows } = z
      .object({ rows: z.array(z.object({ id: z.number().int().positive(), word: z.string().max(60), visible: z.boolean(), sort: z.coerce.number().int().min(0).max(9999) })).max(500) })
      .parse(await readJson(req));
    await saveKeywords(rows);
    await audit(admin.id, "keyword.save", "keywords", { n: rows.length });
    return NextResponse.json({ ok: true });
  });
}
