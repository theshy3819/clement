import { timingSafeEqual } from "node:crypto";
import { lt } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, schema } from "@/lib/db";
import { runCouponIssuer } from "@/lib/server/coupons";
import { pruneCronRuns, runCronJobs, type CronJob } from "@/lib/server/cron";
import { GRADE_CRON_JOB, recomputeGradesDaily } from "@/lib/server/grades";
import { autoCompleteShipped, checkLatePayments, confirmCardOrders, expireBankOrders } from "@/lib/server/orders";
import { POINT_EXPIRE_CRON_JOB, runPointExpiry } from "@/lib/server/point-expiry";
import { pruneRestockAlerts, sendRestockAlerts } from "@/lib/server/restock";
import { getSettings } from "@/lib/server/settings";

/**
 * 주문 자동 처리. 스케줄러(vercel.json 의 일정 또는 외부 크론)가 GET 으로 부른다.
 * - 카드 결제 대기 주문: 결제됐는지 확인해 입금 처리 (재고 없으면 '환불 필요' 표시), 결제 기한이 지나면 취소하고 상품을 장바구니로 되돌림
 * - 취소된 카드 주문에 뒤늦게 들어온 결제 찾기 ('결제 확인 필요' 표시)
 * - 무통장 주문: 입금 기한이 지나면 자동 취소
 * - 배송 주문: 송장 입력 뒤 설정한 날수가 지나면 배송완료
 * - 쿠폰: 대상자 지정(예약)·조건부(결제·배송완료·첫 구매·수량·후기)·정기 자동 발급
 * - 회원 등급: 하루 한 번 구매 실적으로 다시 산정 (관리자가 직접 지정한 회원은 그대로)
 * - 재입고 알림: 품절이 풀린 옵션의 신청자에게 메일 (주문 취소·반품으로 재고가 돌아온 경우도 여기서 챙긴다)
 * - 적립금: 유효기간이 지난 적립금 중 남은 만큼 소멸, 소멸 7일 전 안내 메일 (유효기간을 쓰는 상점만 할 일이 생긴다)
 * 작업마다 따로 돌리고 결과를 cron_runs 에 남긴다. 하나가 실패해도 나머지는 끝까지 간다.
 * 같은 작업이 겹쳐 돌지 않게 job_locks 로 막는다. 여러 번 불러도 결과가 같다.
 * Authorization: Bearer <CRON_SECRET> 이 맞을 때만 실행한다.
 */
// 결제 확인이 느려도 뒤의 일(무통장 만료·배송완료·쿠폰)까지 끝낼 시간을 준다
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "CRON_SECRET 이 설정되지 않았습니다." }, { status: 503 });
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return NextResponse.json({ ok: false }, { status: 401 });

  const jobs: CronJob[] = [
    { name: "orders.card", run: () => confirmCardOrders() },
    { name: "orders.late-paid", run: async () => ({ found: await checkLatePayments() }) },
    { name: "orders.bank-expire", run: async () => ({ expired: await expireBankOrders() }) },
    { name: "orders.auto-complete", run: async () => ({ completed: await autoCompleteShipped((await getSettings()).shipping.autoCompleteDays) }) },
    { name: "coupons.issue", run: async () => ({ issued: await runCouponIssuer() }) },
    // 회원 등급: 하루 한 번 모든 회원을 다시 산정한다 (주문 완료·환불 때 바로 맞추지만, 놓친 것이 있어도 여기서 바로잡는다)
    { name: GRADE_CRON_JOB, run: () => recomputeGradesDaily() },
    // 재입고 알림: 다시 살 수 있게 된 옵션의 신청자에게 메일, 알린 지 오래된 비회원 신청은 지움
    { name: "restock.notify", run: async () => ({ ...(await sendRestockAlerts()), cleaned: await pruneRestockAlerts() }) },
    // 적립금 유효기간: 기한이 지난 적립의 남은 금액을 빼고, 곧 소멸할 회원에게 안내 메일
    { name: POINT_EXPIRE_CRON_JOB, run: () => runPointExpiry() },
    {
      name: "housekeeping",
      run: async () => {
        const [runs, tokens, sessions] = await Promise.all([
          pruneCronRuns(),
          db.delete(schema.adminPasswordResetTokens).where(lt(schema.adminPasswordResetTokens.expiresAt, new Date())).returning({ id: schema.adminPasswordResetTokens.tokenHash }),
          db.delete(schema.adminSessions).where(lt(schema.adminSessions.expiresAt, new Date())).returning({ id: schema.adminSessions.tokenHash }),
        ]);
        return { cronRuns: runs, resetTokens: tokens.length, adminSessions: sessions.length };
      },
    },
  ];
  const results = await runCronJobs(jobs);
  const ok = results.every((r) => r.status !== "failed");
  // 실패한 작업이 있으면 500 으로 답해 스케줄러 쪽 기록에서도 보이게 한다
  return NextResponse.json({ ok, results }, { status: ok ? 200 : 500 });
}
