import type { Metadata } from "next";
import { desc } from "drizzle-orm";
import { Suspense } from "react";
import { MailTestForm } from "@/components/admin/MailTestForm";
import { fmtDate, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { db, schema } from "@/lib/db";
import { requireAdmin } from "@/lib/server/admin/auth";
import { mailConfigured } from "@/lib/server/mail/send";

export const metadata: Metadata = { title: "메일 발송 설정" };

const KIND: Record<string, string> = {
  password_reset: "비밀번호 재설정",
  order_received: "주문 접수",
  bank_pending: "입금 안내",
  payment_confirmed: "결제 확인",
  shipped: "배송 시작",
  order_cancelled: "주문 취소",
  inquiry_answered: "1:1 문의 답변",
  question_answered: "상품문의 답변",
  restock: "재입고 알림",
  points_expiring: "적립금 소멸 예정 안내",
  claim_approved: "취소·반품·교환 신청 승인",
  claim_rejected: "취소·반품·교환 신청 거절",
  claim_completed: "취소·반품·교환 처리 완료",
  payment_request: "추가 결제 안내",
  test: "테스트",
};
const STATUS: Record<string, { label: string; cls: string }> = {
  sent: { label: "보냄", cls: "text-[#18794e]" },
  failed: { label: "실패", cls: "text-[#d93036]" },
  skipped: { label: "안 보냄 (설정 없음)", cls: "text-[#b25e00]" },
};

export default function MailSettingsPage() {
  return (
    <>
      <PageHeader title="메일 발송 설정" desc="비밀번호 찾기·주문 안내 등 자동으로 나가는 메일의 발송 상태입니다. 테스트 메일로 실제로 가는지 확인할 수 있습니다." />
      <Suspense fallback={<TableSkeleton rows={5} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("settings");
  const ready = mailConfigured();
  const dev = process.env.NODE_ENV !== "production";
  const logs = await db.select().from(schema.mailLogs).orderBy(desc(schema.mailLogs.createdAt), desc(schema.mailLogs.id)).limit(30);
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-line bg-white">
        <h2 className="border-b border-line px-5 py-3.5 text-[14px] font-bold text-ink">발송 계정</h2>
        <dl className="grid gap-3 p-5 text-[13px] md:grid-cols-[140px_1fr]">
          <dt className="font-semibold text-ink">상태</dt>
          <dd className={ready ? "font-semibold text-[#18794e]" : "font-semibold text-[#b25e00]"}>
            {ready ? "설정됨 · 메일을 실제로 보냅니다" : dev ? "설정 없음 · 개발 환경이라 메일을 보내지 않고 파일(.data/mails)로 저장합니다" : "설정 없음 · 메일이 나가지 않습니다"}
          </dd>
          <dt className="font-semibold text-ink">발송 서비스</dt>
          <dd className="text-ink">Resend</dd>
          <dt className="font-semibold text-ink">보내는 주소</dt>
          <dd className="text-ink">{process.env.MAIL_FROM || <span className="text-sub">(없음)</span>}</dd>
        </dl>
        <p className="border-t border-line px-5 py-3.5 text-[12px] leading-5 text-sub">
          발송 키(RESEND_API_KEY)와 보내는 주소(MAIL_FROM)는 보안을 위해 이 화면이 아니라 서버 환경변수로 정합니다. 바꾸려면 배포 설정에서 값을 고친 뒤 다시 배포하세요.
        </p>
      </section>

      {admin.role === "owner" && (
        <section className="space-y-3 rounded-xl border border-line bg-white p-5">
          <h2 className="text-[14px] font-bold text-ink">테스트 메일</h2>
          <MailTestForm defaultTo={admin.email} />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-[15px] font-bold text-ink">최근 발송 기록</h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
              <tr>
                <th className="px-4 py-3 font-semibold">일시</th>
                <th className="px-4 py-3 font-semibold">종류</th>
                <th className="px-4 py-3 font-semibold">받는 사람</th>
                <th className="px-4 py-3 font-semibold">제목</th>
                <th className="px-4 py-3 font-semibold">결과</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 text-sub">{fmtDate(l.createdAt)}</td>
                  <td className="px-4 py-2.5 text-ink">{KIND[l.kind] ?? l.kind}</td>
                  <td className="px-4 py-2.5 text-ink">{l.to}</td>
                  <td className="px-4 py-2.5 text-sub">{l.subject}</td>
                  <td className={`px-4 py-2.5 font-semibold ${STATUS[l.status]?.cls ?? "text-ink"}`}>
                    {STATUS[l.status]?.label ?? l.status}
                    {l.error && <span className="block text-[12px] font-normal text-[#d93036]">{l.error}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {logs.length === 0 && <p className="py-12 text-center text-[13px] text-sub">보낸 메일이 없습니다.</p>}
        </div>
      </section>
    </div>
  );
}