import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { saveBenefit } from "@/lib/server/benefits";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { benefitInput } from "./input";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "products", "write");
    const input = benefitInput.parse(await readJson(req));
    const id = await saveBenefit(null, input);
    await audit(admin.id, "benefit.create", `benefit:${id}`, { ...input, productIds: input.productIds.length });
    return NextResponse.json({ id }, { status: 201 });
  });
}
