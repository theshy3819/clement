import { NextResponse, type NextRequest } from "next/server";
import { signup } from "@/lib/server/customer/auth";
import { signupSchema, marketingChoice } from "@/lib/server/customer/validation";
import { assertJoinAllowed, recordJoin } from "@/lib/server/customer/join-guard";
import { handle } from "@/lib/server/errors";
import { assertSameOrigin, readJson } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const input = signupSchema.parse(await readJson(req));
    await assertJoinAllowed(input, req.headers);
    const customer = await signup({ ...input, marketing: marketingChoice(input.agreeMarketingEmail, input.agreeMarketingSms, input.agreeMarketing) });
    await recordJoin(req.headers);
    return NextResponse.json({ customer: { name: customer.name } }, { status: 201 });
  });
}
