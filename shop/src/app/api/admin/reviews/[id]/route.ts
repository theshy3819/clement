import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { badRequest, handle } from "@/lib/server/errors";
import { can } from "@/lib/admin-permissions";
import { getAdminReviewCards, updateReview } from "@/lib/server/reviews";
import { readJson } from "@/lib/server/http";
import { isRealYmd, kstYmd } from "@/lib/review-date";
import { plainReply, REPLY_MAX } from "@/lib/review-filter";

/**
 * 후기 승인·숨김, 베스트, 고정(1 최상단 / 0 / -1 최하단), 답글 저장(빈 값이면 삭제), 연결 상품 옮기기, 가져온 후기의 작성일 바로잡기.
 * 노출을 바꾸면 적립금도 맞춘다. 구매 후기를 다른 상품으로 옮기면 그 상품의 구매 인증 후기로 세지 않는다 (원래 상품으로 되돌리면 다시 센다).
 * 별점·내용은 받지 않는다 (strict: 모르는 항목이 오면 거절). 고객이 남긴 그대로 둔다.
 * 작성일은 이전 쇼핑몰에서 가져온 후기만 바꿀 수 있다 (구매 후기에 date 가 오면 400).
 * 응답의 card 로 화면의 카드만 바꾼다 (목록을 다시 불러오지 않는다).
 */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/admin/reviews/[id]">) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const id = Number((await ctx.params).id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("잘못된 번호입니다.");
    const input = z
      .strictObject({
        status: z.enum(["visible", "hidden"]).optional(),
        best: z.boolean().optional(),
        pin: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
        reply: z
          .string()
          .max(REPLY_MAX * 2)
          .refine((t) => plainReply(t).length <= REPLY_MAX, `답글은 ${REPLY_MAX.toLocaleString()}자까지 쓸 수 있습니다.`)
          .optional(),
        date: z
          .string()
          .refine(isRealYmd, "작성일이 올바르지 않습니다.")
          .refine((d) => d >= "2000-01-01" && d <= kstYmd(new Date()), "작성일은 오늘까지만 고를 수 있습니다.")
          .optional(),
        productId: z.number().int().positive("상품을 고르세요.").max(2_147_483_647).optional(),
      })
      .parse(await readJson(req));
    const { moved, dated } = await updateReview(admin.id, id, input);
    // 상품을 옮긴 일은 따로 남긴다 (옛 상품·새 상품 번호, 옮긴 뒤의 원래 구매 상품: null 이면 구매 인증 후기 또는 가져온 후기). 작성일은 바꾸기 전 날짜도 함께
    if (moved) await audit(admin.id, "review.move", `review:${id}`, { fromProductId: moved.from, toProductId: moved.to, movedFromProductId: moved.movedFrom });
    if (dated) await audit(admin.id, "review.date", `review:${id}`, { from: dated.from, to: dated.to });
    const rest = { status: input.status, best: input.best, pin: input.pin, reply: input.reply };
    if (rest.status !== undefined || rest.best !== undefined || rest.pin !== undefined || rest.reply !== undefined)
      await audit(admin.id, rest.reply !== undefined ? "review.reply" : rest.status ? `review.${rest.status}` : rest.pin !== undefined ? "review.pin" : "review.update", `review:${id}`, rest);
    const [card] = await getAdminReviewCards([id], { member: can(admin, "members") });
    return NextResponse.json({ ok: true, card: card ?? null });
  });
}
