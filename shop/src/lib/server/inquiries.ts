// 1:1 문의: 문의 유형(설정 inquiryTypes), 주문번호, 사진, 관리자 답변 + 답변 메일
import { and, count, desc, eq, ilike, inArray, isNotNull, isNull, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import type { Customer } from "./customer/auth";
import { badRequest, conflict, notFound } from "./errors";
import { button, esc, layout, plain } from "./mail/layout";
import { queueMail, sendMail, siteUrl } from "./mail/send";
import { getSettings } from "./settings";
import { isUploadedImageUrl } from "./uploads";

const { inquiries: iq, customers, orders } = schema;

export const inquiryInput = z.object({
  /** 설정의 문의 유형 중 하나 (목록은 createInquiry 에서 확인한다) */
  type: z.string().trim().min(1, "문의 유형을 고르세요.").max(30),
  orderNo: z.string().trim().max(40).optional().default(""),
  title: z.string().trim().min(2, "제목을 2자 이상 적어 주세요.").max(100),
  content: z.string().trim().min(5, "내용을 5자 이상 적어 주세요.").max(3000),
  images: z.array(z.string().max(500).refine(isUploadedImageUrl, "사진 주소가 올바르지 않습니다.")).max(5, "사진은 5장까지 올릴 수 있습니다.").default([]),
});

export async function createInquiry(customer: Customer, input: z.infer<typeof inquiryInput>) {
  const { inquiryTypes } = await getSettings();
  if (!inquiryTypes.includes(input.type)) throw badRequest("문의 유형을 다시 골라 주세요.");
  let orderNo: string | null = null;
  if (input.orderNo) {
    // 본인 주문만 연결 (남의 주문번호를 적어도 관리자 화면에 엉뚱한 주문이 뜨지 않게)
    const [o] = await db.select({ no: orders.orderNo }).from(orders).where(and(eq(orders.orderNo, input.orderNo), eq(orders.customerId, customer.id)));
    if (!o) throw badRequest("내 주문 중에 그 주문번호가 없습니다.");
    orderNo = o.no;
  }
  const [r] = await db
    .insert(iq)
    .values({ customerId: customer.id, type: input.type, orderNo, title: input.title, content: input.content, images: input.images })
    .returning({ id: iq.id });
  return r;
}

export const listMyInquiries = (customerId: number) => db.select().from(iq).where(eq(iq.customerId, customerId)).orderBy(desc(iq.createdAt)).limit(100);

/**
 * 내 문의의 답변을 읽었다고 남긴다 (마이페이지 목록에서 답변이 보였을 때). 본인 문의 중 답변이 달렸고 아직 안 읽은 것만 바뀐다.
 * 돌려주는 값: 이번에 읽음으로 바뀐 건수
 */
export async function markInquiryAnswersSeen(customerId: number, ids: number[]) {
  if (!ids.length) return 0;
  const rows = await db
    .update(iq)
    .set({ answerSeenAt: new Date() })
    .where(and(eq(iq.customerId, customerId), inArray(iq.id, ids), isNotNull(iq.answeredAt), isNull(iq.answerSeenAt)))
    .returning({ id: iq.id });
  return rows.length;
}

/** 아직 읽지 않은 답변 수 (마이페이지 '새 답변' 배지) */
export async function unseenInquiryAnswerCount(customerId: number) {
  const [r] = await db
    .select({ n: count() })
    .from(iq)
    .where(and(eq(iq.customerId, customerId), isNotNull(iq.answeredAt), isNull(iq.answerSeenAt)));
  return r.n;
}

/** 답변 전 문의만 지울 수 있다 */
export async function deleteMyInquiry(customerId: number, id: number) {
  const [r] = await db.select({ answeredAt: iq.answeredAt }).from(iq).where(and(eq(iq.id, id), eq(iq.customerId, customerId)));
  if (!r) throw notFound("문의");
  if (r.answeredAt) throw conflict("ANSWERED", "답변이 달린 문의는 지울 수 없습니다.");
  await db.delete(iq).where(eq(iq.id, id));
}

/** 내 주문 (문의 쓸 때 고르기용, 최근 30개) */
export const myRecentOrders = (customerId: number) =>
  db.select({ orderNo: orders.orderNo, createdAt: orders.createdAt }).from(orders).where(eq(orders.customerId, customerId)).orderBy(desc(orders.createdAt)).limit(30);

// ---------------------------------------------------------------- 관리자

export const ADMIN_INQUIRY_PAGE_SIZE = 30;

export async function listAdminInquiries(opts: { answered?: string; type?: string; q?: string; page?: number }) {
  const where: SQL[] = [];
  if (opts.answered === "no") where.push(isNull(iq.answeredAt));
  if (opts.answered === "yes") where.push(isNotNull(iq.answeredAt));
  // 유형 목록은 설정에서 바뀔 수 있어, 예전 유형으로 남은 문의도 찾을 수 있게 값 그대로 비교한다
  if (opts.type) where.push(eq(iq.type, opts.type.slice(0, 30)));
  if (opts.q?.trim()) {
    const k = `%${opts.q.trim()}%`;
    where.push(or(ilike(iq.title, k), ilike(iq.content, k), ilike(iq.orderNo, k), ilike(customers.name, k), ilike(customers.email, k))!);
  }
  const cond = where.length ? and(...where) : undefined;
  const page = Math.max(1, opts.page ?? 1);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ r: iq, name: customers.name, email: customers.email })
      .from(iq)
      .innerJoin(customers, eq(customers.id, iq.customerId))
      .where(cond)
      .orderBy(desc(iq.createdAt), desc(iq.id))
      .limit(ADMIN_INQUIRY_PAGE_SIZE)
      .offset((page - 1) * ADMIN_INQUIRY_PAGE_SIZE),
    db.select({ total: count() }).from(iq).innerJoin(customers, eq(customers.id, iq.customerId)).where(cond),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / ADMIN_INQUIRY_PAGE_SIZE)) };
}

export async function unansweredInquiryCount() {
  const [r] = await db.select({ n: count() }).from(iq).where(isNull(iq.answeredAt));
  return r.n;
}

/**
 * 답변 저장 (빈 값이면 답변 삭제). 답변 내용이 바뀌었을 때만 메일을 보낸다
 * (원본은 답변을 고칠 때마다 다시 보냈다).
 * 답변을 새로 달거나 고치면 '고객이 읽음' 표시를 지운다 (고객 화면에 '새 답변'으로 다시 뜬다).
 */
export async function answerInquiry(adminId: number, id: number, answer: string) {
  const text = answer.trim();
  const [before] = await db
    .select({ answer: iq.answer, title: iq.title, email: customers.email, name: customers.name, withdrawn: customers.withdrawnAt })
    .from(iq)
    .innerJoin(customers, eq(customers.id, iq.customerId))
    .where(eq(iq.id, id));
  if (!before) throw notFound("문의");
  const changed = text !== (before.answer ?? "");
  await db
    .update(iq)
    .set(
      text
        ? { answer: text, answeredAt: new Date(), answeredBy: adminId, ...(changed ? { answerSeenAt: null } : {}) }
        : { answer: null, answeredAt: null, answeredBy: null, answerSeenAt: null },
    )
    .where(eq(iq.id, id));
  const mailed = !!text && text !== before.answer && !before.withdrawn && !!before.email;
  if (mailed && before.email) queueAnswerMail({ kind: "inquiry_answered", to: before.email, name: before.name, title: before.title, answer: text, link: `${siteUrl()}/mypage/inquiries` });
  return { mailed };
}

export async function deleteInquiry(id: number) {
  const d = await db.delete(iq).where(eq(iq.id, id)).returning({ id: iq.id });
  if (!d.length) throw notFound("문의");
}

/** 1:1 문의·상품문의 답변 메일 */
export function queueAnswerMail(m: { kind: "inquiry_answered" | "question_answered"; to: string; name: string; title: string; answer: string; link: string; productName?: string }) {
  const what = m.kind === "inquiry_answered" ? "1:1 문의" : "상품문의";
  queueMail(async () => {
    const html = await layout(
      `${what}에 답변이 등록되었습니다`,
      `<p style="margin:0 0 12px">${esc(m.name)}님, 남겨 주신 ${what}에 답변을 드렸습니다.</p>
${m.productName ? `<p style="margin:0 0 4px;color:#888;font-size:13px">${esc(m.productName)}</p>` : ""}
<p style="margin:0 0 12px;font-weight:700">${esc(m.title)}</p>
<div style="margin:0 0 20px;padding:14px 16px;background:#f7f7f8;border-radius:8px;white-space:pre-line">${esc(m.answer)}</div>
<p style="margin:0">${button(m.link, "답변 보러 가기")}</p>`,
    );
    const text = plain([`${m.name}님, 남겨 주신 ${what}에 답변을 드렸습니다.`, m.productName, `제목: ${m.title}`, "", m.answer, "", m.link]);
    await sendMail({ kind: m.kind, to: m.to, subject: `[${what} 답변] ${m.title}`.slice(0, 120), html, text });
  });
}
