// 상품 문의 (Q&A).
// - 회원만 작성. 비밀글은 제목만 보이고 내용·답변은 작성자와 관리자만 본다.
// - 답변이 달리기 전에는 작성자가 지울 수 있다. 관리자는 답변·수정·숨김.
import { and, count, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import type { Customer } from "./customer/auth";
import { conflict, notFound } from "./errors";
import { queueAnswerMail } from "./inquiries";
import { siteUrl } from "./mail/send";
import { productThumbUrl } from "./product-thumb";
import { maskName } from "./reviews";

const { productQuestions: q, products, customers } = schema;

export const QUESTION_PAGE_SIZE = 10;

export const questionInput = z.object({
  title: z.string().trim().min(2, "제목을 2자 이상 입력하세요.").max(60),
  content: z.string().trim().min(5, "문의 내용을 5자 이상 입력하세요.").max(1000),
  secret: z.boolean().default(false),
});

/** 상품 상세 문의 목록. viewerId 가 작성자인 비밀글만 내용을 내려 준다 */
export async function listProductQuestions(productId: number, viewerId: number | null, page = 1) {
  const p = Math.max(1, page);
  const where = and(eq(q.productId, productId), eq(q.status, "visible"));
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(q)
      .where(where)
      .orderBy(desc(q.createdAt), desc(q.id))
      .limit(QUESTION_PAGE_SIZE)
      .offset((p - 1) * QUESTION_PAGE_SIZE),
    db.select({ total: count() }).from(q).where(where),
  ]);
  return {
    page: p,
    pages: Math.max(1, Math.ceil(total / QUESTION_PAGE_SIZE)),
    total,
    questions: rows.map((r) => {
      const mine = viewerId !== null && r.customerId === viewerId;
      const open = !r.secret || mine;
      return {
        id: r.id,
        title: open ? r.title : "비밀글입니다.",
        content: open ? r.content : null,
        answer: open ? r.answer : null,
        answered: !!r.answeredAt,
        answeredAt: r.answeredAt?.toISOString() ?? null,
        secret: r.secret,
        mine,
        author: maskName(r.authorName),
        createdAt: r.createdAt.toISOString(),
      };
    }),
  };
}

export async function createQuestion(customer: Customer, productId: number, input: z.infer<typeof questionInput>) {
  const [p] = await db.select({ id: products.id, status: products.status }).from(products).where(eq(products.id, productId));
  if (!p || p.status === "hidden") throw notFound("상품");
  const [row] = await db
    .insert(q)
    .values({ productId, customerId: customer.id, authorName: customer.name, title: input.title, content: input.content, secret: input.secret })
    .returning({ id: q.id });
  return row.id;
}

/** 작성자 삭제: 답변 전만 */
export async function deleteMyQuestion(customerId: number, id: number) {
  const deleted = await db
    .delete(q)
    .where(and(eq(q.id, id), eq(q.customerId, customerId), isNull(q.answeredAt)))
    .returning({ id: q.id });
  if (deleted.length) return;
  // 남의 문의인지, 이미 답변이 달린 내 문의인지 구분해 알려 준다
  const [mine] = await db.select({ id: q.id }).from(q).where(and(eq(q.id, id), eq(q.customerId, customerId)));
  if (!mine) throw notFound("문의");
  throw conflict("NOT_DELETABLE", "답변이 달린 문의는 지울 수 없습니다.");
}

export async function listMyQuestions(customerId: number) {
  return db
    .select({ r: q, productName: products.name })
    .from(q)
    .innerJoin(products, eq(products.id, q.productId))
    .where(eq(q.customerId, customerId))
    .orderBy(desc(q.createdAt))
    .limit(100);
}

/**
 * 내 상품문의의 답변을 읽었다고 남긴다 (마이페이지 목록에서 답변이 보였을 때). 본인 문의 중 답변이 달렸고 아직 안 읽은 것만 바뀐다.
 * 돌려주는 값: 이번에 읽음으로 바뀐 건수
 */
export async function markQuestionAnswersSeen(customerId: number, ids: number[]) {
  if (!ids.length) return 0;
  const rows = await db
    .update(q)
    .set({ answerSeenAt: new Date() })
    .where(and(eq(q.customerId, customerId), inArray(q.id, ids), isNotNull(q.answeredAt), isNull(q.answerSeenAt)))
    .returning({ id: q.id });
  return rows.length;
}

/** 아직 읽지 않은 답변 수 (마이페이지 '새 답변' 배지) */
export async function unseenQuestionAnswerCount(customerId: number) {
  const [r] = await db
    .select({ n: count() })
    .from(q)
    .where(and(eq(q.customerId, customerId), isNotNull(q.answeredAt), isNull(q.answerSeenAt)));
  return r.n;
}

// ---------------------------------------------------------------- 관리자

export const ADMIN_QUESTION_PAGE_SIZE = 30;

export async function listAdminQuestions(opts: { answered?: string; status?: string; q?: string; page?: number }) {
  const where: SQL[] = [];
  if (opts.answered === "no") where.push(isNull(q.answeredAt));
  if (opts.answered === "yes") where.push(isNotNull(q.answeredAt));
  if (opts.status === "visible" || opts.status === "hidden") where.push(eq(q.status, opts.status));
  if (opts.q) where.push(or(ilike(products.name, `%${opts.q}%`), ilike(q.title, `%${opts.q}%`), ilike(q.content, `%${opts.q}%`), ilike(q.authorName, `%${opts.q}%`))!);
  const cond = where.length ? and(...where) : undefined;
  const page = Math.max(1, opts.page ?? 1);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ r: q, productName: products.name, productImage: productThumbUrl })
      .from(q)
      .innerJoin(products, eq(products.id, q.productId))
      .where(cond)
      // 답변 안 한 문의를 먼저
      .orderBy(sql`${q.answeredAt} is not null`, desc(q.createdAt))
      .limit(ADMIN_QUESTION_PAGE_SIZE)
      .offset((page - 1) * ADMIN_QUESTION_PAGE_SIZE),
    db.select({ total: count() }).from(q).innerJoin(products, eq(products.id, q.productId)).where(cond),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / ADMIN_QUESTION_PAGE_SIZE)) };
}

/** 답변 저장(빈 값이면 답변 삭제), 숨김·보이기. 답변 내용이 바뀌면 작성자에게 메일을 보내고 '고객이 읽음' 표시를 지운다 */
export async function updateQuestion(adminId: number, id: number, input: { answer?: string; status?: "visible" | "hidden" }) {
  const [before] = await db
    .select({ answer: q.answer, title: q.title, productId: q.productId, productName: products.name, email: customers.email, name: customers.name, withdrawn: customers.withdrawnAt })
    .from(q)
    .innerJoin(products, eq(products.id, q.productId))
    .leftJoin(customers, eq(customers.id, q.customerId))
    .where(eq(q.id, id));
  if (!before) throw notFound("문의");
  const set: Partial<typeof q.$inferInsert> = {};
  if (input.status) set.status = input.status;
  let answer = "";
  if (input.answer !== undefined) {
    answer = input.answer.trim();
    const changed = answer !== (before.answer ?? "");
    Object.assign(
      set,
      answer ? { answer, answeredAt: new Date(), answeredBy: adminId, ...(changed ? { answerSeenAt: null } : {}) } : { answer: null, answeredAt: null, answeredBy: null, answerSeenAt: null },
    );
  }
  if (!Object.keys(set).length) return { mailed: false };
  await db.update(q).set(set).where(eq(q.id, id));
  const mailed = !!answer && answer !== before.answer && !!before.email && !before.withdrawn;
  if (mailed)
    queueAnswerMail({
      kind: "question_answered",
      to: before.email!,
      name: before.name ?? "",
      title: before.title,
      answer,
      productName: before.productName,
      link: `${siteUrl()}/mypage/questions`,
    });
  return { mailed };
}

export async function unansweredQuestionCount() {
  const [r] = await db.select({ n: count() }).from(q).where(and(isNull(q.answeredAt), eq(q.status, "visible")));
  return r.n;
}
