import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { can } from "@/lib/admin-permissions";
import { REVIEW_BULK_MAX } from "@/lib/review-filter";
import { audit, requireAdminApi } from "@/lib/server/admin/auth";
import { handle } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { bulkUpdateReviews, deleteReviews, getAdminReviewCards, reviewPointsFor } from "@/lib/server/reviews";

/**
 * 선택 수정·삭제 (승인=노출, 숨김, 베스트 지정·해제, 삭제=휴지통으로). 적립금은 노출 여부에 맞춰 지급·회수.
 * 응답: 바뀐 카드들(cards), 휴지통에 넣은 번호(deleted)와 그 회원·상품의 남은 후기 적립금(points). 화면은 이것으로 카드만 바꾼다
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdminApi(req, "reviews", "write");
    const { ids, action } = z
      .object({
        ids: z.array(z.coerce.number().int().positive()).min(1, "후기를 고르세요.").max(REVIEW_BULK_MAX, `한 번에 ${REVIEW_BULK_MAX}개까지 처리할 수 있습니다.`),
        action: z.enum(["show", "hide", "best", "unbest", "delete"]),
      })
      .parse(await readJson(req));
    const unique = [...new Set(ids)];
    if (action === "delete") {
      const { n, ids: deleted, pairs } = await deleteReviews(unique);
      await audit(admin.id, "review.bulk.delete", `reviews:${unique.join(",")}`, { n });
      return NextResponse.json({ ok: true, n, deleted, points: await reviewPointsFor(pairs) });
    }
    const n = await bulkUpdateReviews(unique, action === "show" ? { status: "visible" } : action === "hide" ? { status: "hidden" } : { best: action === "best" });
    await audit(admin.id, `review.bulk.${action}`, `reviews:${unique.join(",")}`, { n });
    return NextResponse.json({ ok: true, n, cards: await getAdminReviewCards(unique, { member: can(admin, "members") }) });
  });
}
