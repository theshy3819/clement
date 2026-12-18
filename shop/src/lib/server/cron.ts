// 자동 처리(크론) 실행 틀. 작업마다 따로 돌려 하나가 실패해도 나머지는 끝까지 간다.
// - cron_runs: 작업별 실행 기록 (관리자 화면의 '마지막 실행'과 실패 확인)
// - job_locks: 같은 작업이 겹쳐 돌지 않게 하는 잠금. 실행이 죽어도 locked_until 이 지나면 다음 실행이 가져간다
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

const { cronRuns, jobLocks } = schema;

/** 한 작업이 잠금을 쥐고 있을 수 있는 가장 긴 시간 (라우트의 maxDuration 보다 길게) */
const LOCK_MS = 5 * 60_000;
/** 실행 기록 보관 기간 */
const KEEP_DAYS = 30;

export type CronJob = { name: string; run: () => Promise<unknown> };
export type CronResult = { job: string; status: "ok" | "failed" | "skipped"; detail: unknown; ms: number };

async function acquire(name: string) {
  const until = new Date(Date.now() + LOCK_MS);
  const got = await db
    .insert(jobLocks)
    .values({ name, lockedUntil: until })
    .onConflictDoUpdate({ target: jobLocks.name, set: { lockedUntil: until }, setWhere: lt(jobLocks.lockedUntil, sql`now()`) })
    .returning({ name: jobLocks.name });
  return got.length > 0;
}

const release = (name: string) =>
  db
    .delete(jobLocks)
    .where(eq(jobLocks.name, name))
    .catch((e) => console.error(`[cron] ${name} 잠금 해제 실패`, e));

/** jsonb 에 넣을 수 있는 작은 값으로 (오류는 메시지만) */
const brief = (v: unknown): unknown => {
  if (v instanceof Error) return { error: v.message.slice(0, 500) };
  if (v === undefined) return null;
  try {
    const json = JSON.stringify(v);
    return json.length > 4000 ? { note: "결과가 길어 줄였습니다.", head: json.slice(0, 1000) } : JSON.parse(json);
  } catch {
    return { note: "결과를 기록할 수 없습니다." };
  }
};

/** 작업 하나를 잠금·기록과 함께 돌린다. 던지지 않는다 */
export async function runCronJob(job: CronJob): Promise<CronResult> {
  const started = Date.now();
  let locked = false;
  try {
    locked = await acquire(job.name);
  } catch (e) {
    console.error(`[cron] ${job.name} 잠금 확인 실패`, e);
    return { job: job.name, status: "failed", detail: brief(e), ms: Date.now() - started };
  }
  if (!locked) return { job: job.name, status: "skipped", detail: { note: "앞선 실행이 아직 끝나지 않았습니다." }, ms: 0 };

  let runId: number | null = null;
  try {
    const [row] = await db.insert(cronRuns).values({ job: job.name }).returning({ id: cronRuns.id });
    runId = row.id;
  } catch (e) {
    // 기록을 못 남겨도 작업은 돌린다
    console.error(`[cron] ${job.name} 실행 기록 실패`, e);
  }
  let status: CronResult["status"] = "ok";
  let detail: unknown;
  try {
    detail = brief(await job.run());
  } catch (e) {
    status = "failed";
    detail = brief(e);
    console.error(`[cron] ${job.name} 실패`, e);
  }
  if (runId !== null) {
    await db
      .update(cronRuns)
      .set({ finishedAt: new Date(), ok: status === "ok", detail })
      .where(eq(cronRuns.id, runId))
      .catch((e) => console.error(`[cron] ${job.name} 결과 기록 실패`, e));
  }
  await release(job.name);
  return { job: job.name, status, detail, ms: Date.now() - started };
}

/** 작업을 차례로 돌린다. 하나가 실패해도 다음 작업으로 넘어간다 */
export async function runCronJobs(jobs: CronJob[]): Promise<CronResult[]> {
  const out: CronResult[] = [];
  for (const job of jobs) out.push(await runCronJob(job));
  return out;
}

/** 오래된 실행 기록을 지운다 */
export async function pruneCronRuns() {
  const gone = await db
    .delete(cronRuns)
    .where(lt(cronRuns.startedAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)))
    .returning({ id: cronRuns.id });
  return gone.length;
}

export type CronStatus = { job: string; startedAt: Date; finishedAt: Date | null; ok: boolean | null; detail: unknown };

/** 작업별 가장 최근 실행 */
export async function lastCronRuns(): Promise<CronStatus[]> {
  const rows = await db
    .selectDistinctOn([cronRuns.job], { job: cronRuns.job, startedAt: cronRuns.startedAt, finishedAt: cronRuns.finishedAt, ok: cronRuns.ok, detail: cronRuns.detail })
    .from(cronRuns)
    .orderBy(cronRuns.job, desc(cronRuns.startedAt));
  return rows;
}

/** 작업 하나의 가장 최근 성공 시각 */
export async function lastCronSuccess(job?: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: cronRuns.startedAt })
    .from(cronRuns)
    .where(job ? and(eq(cronRuns.ok, true), eq(cronRuns.job, job)) : eq(cronRuns.ok, true))
    .orderBy(desc(cronRuns.startedAt))
    .limit(1);
  return row?.at ?? null;
}

/** 관리자 화면에 보이는 작업 이름 */
export const CRON_JOB_LABEL: Record<string, string> = {
  "orders.card": "카드 결제 확인",
  "orders.late-paid": "취소 주문의 뒤늦은 결제 확인",
  "orders.bank-expire": "무통장 미입금 자동 취소",
  "orders.auto-complete": "자동 배송완료",
  "coupons.issue": "쿠폰 자동 발급",
  "grades.recompute": "회원 등급 산정 (하루 한 번)",
  "restock.notify": "재입고 알림 발송",
  "points.expire": "적립금 유효기간 만료 처리",
  housekeeping: "기록 정리",
};

/** 자동 처리가 멈춘 것으로 보는 간격 (일정은 10분마다) */
export const CRON_STALE_MS = 30 * 60_000;
