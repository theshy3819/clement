// 메일 발송.
// - RESEND_API_KEY 가 있으면 Resend(https://resend.com) API 로 보낸다. 보내는 주소는 MAIL_FROM ("내 쇼핑몰 <no-reply@도메인>", Resend 에서 인증한 도메인).
// - 키가 없고 개발 환경이면 .data/mails/ 에 HTML 파일로 저장한다(실제로 보내지 않음).
// - 키가 없는 운영 환경이면 보내지 않고 'skipped' 로 기록만 남긴다.
// 보낸 결과(본문 제외)는 mail_logs 에 남긴다. 발송 실패가 주문·결제를 막지 않도록 예외를 밖으로 던지지 않는다.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { after } from "next/server";
import { db, schema } from "@/lib/db";

export type MailKind = "password_reset" | "order_received" | "bank_pending" | "payment_confirmed" | "shipped" | "order_cancelled" | "inquiry_answered" | "question_answered" | "restock" | "points_expiring" |"claim_approved" | "claim_rejected" | "claim_completed" | "payment_request" | "test";
export type Mail = { kind: MailKind; to: string; subject: string; html: string; text: string; orderId?: number | null };

/** 메일 속 링크의 기준 주소. 요청 Host 로 만들면 재설정 링크를 남의 도메인으로 바꿔치기할 수 있어 환경변수로만 정한다 */
export function siteUrl() {
  const url = process.env.SITE_URL?.trim().replace(/\/+$/, "");
  if (url) return url;
  // Vercel 이 넣어 주는 운영 도메인 (요청과 무관한 값이라 안전)
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;
  if (process.env.NODE_ENV === "production") throw new Error("SITE_URL 이 설정되어 있지 않습니다.");
  return "http://localhost:3000";
}

export const mailConfigured = () => !!process.env.RESEND_API_KEY && !!process.env.MAIL_FROM;

async function deliver(m: Mail): Promise<{ status: "sent" | "skipped"; provider: string | null; providerId: string | null }> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (key && from) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok) throw new Error(`Resend ${res.status}: ${body.message ?? body.name ?? "발송 실패"}`);
    return { status: "sent", provider: "resend", providerId: body.id ?? null };
  }
  if (process.env.NODE_ENV !== "production") {
    const dir = path.resolve(process.env.MAIL_DEV_DIR ?? ".data/mails");
    await mkdir(dir, { recursive: true });
    const file = `${new Date().toISOString().replace(/[:.]/g, "-")}-${m.kind}.html`;
    await writeFile(path.join(dir, file), `<!-- to: ${m.to}\n     subject: ${m.subject} -->\n${m.html}`);
    console.log(`[mail:dev] ${m.kind} → ${m.to} (${path.join(dir, file)})`);
    return { status: "sent", provider: "dev", providerId: file };
  }
  return { status: "skipped", provider: null, providerId: null };
}

/** 보내고 기록한다. 실패해도 던지지 않는다 */
export async function sendMail(m: Mail) {
  let result: Awaited<ReturnType<typeof deliver>> | null = null;
  let error: string | null = null;
  try {
    result = await deliver(m);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    console.error(`[mail] ${m.kind} → 발송 실패: ${error}`);
  }
  await db
    .insert(schema.mailLogs)
    .values({
      kind: m.kind,
      to: m.to,
      subject: m.subject,
      status: result?.status ?? "failed",
      provider: result?.provider ?? null,
      providerId: result?.providerId ?? null,
      error: error?.slice(0, 500) ?? null,
      orderId: m.orderId ?? null,
    })
    .catch((e) => console.error("[mail] 기록 실패", e));
  return result?.status ?? "failed";
}

/** 응답을 보낸 뒤에 실행한다 (메일 때문에 주문·결제 응답이 늦어지지 않게). 요청 밖(스크립트 등)이면 바로 실행 */
export function queueMail(job: () => Promise<unknown>) {
  const run = () => job().catch((e) => console.error("[mail] 작업 실패", e));
  try {
    after(run);
  } catch {
    void run();
  }
}
