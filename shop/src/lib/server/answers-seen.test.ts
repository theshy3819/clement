// 문의 답변 '읽음' 확인 (1:1 문의 · 상품문의): 답변하면 '안 읽음', 본인이 목록을 열면 '읽음', 답변을 고치면 다시 '안 읽음'.
// 남의 문의는 읽음으로 바꿀 수 없고, 답변이 없는 문의는 읽음이 되지 않는다.
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined), has: (k: string) => jar.has(k), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {}, after: (fn: () => unknown) => void fn }));
// 답변 메일은 보내지 않는다 (이 테스트는 읽음 표시만 본다)
vi.mock("@/lib/server/mail/send", async (orig) => ({ ...(await orig<typeof import("./mail/send")>()), queueMail: vi.fn() }));

import { POST as postSeen } from "@/app/api/me/answers/seen/route";
import { GET as getMe } from "@/app/api/me/route";
import { COOKIES } from "@/lib/app-keys";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { answerInquiry, markInquiryAnswersSeen, unseenInquiryAnswerCount } from "./inquiries";
import { markQuestionAnswersSeen, unseenQuestionAnswerCount, updateQuestion } from "./questions";

const { customers, customerSessions, adminUsers, categories, products, inquiries, productQuestions } = schema;

const HOST = "shop.test";
const ORIGIN = `https://${HOST}`;
let seq = 0;
let adminId = 0;
let productId = 0;

async function makeCustomer() {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `seen${seq}@example.test`, passwordHash: "x", name: `고객${seq}`, phone: `0102222${String(seq).padStart(4, "0")}`, termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
    .returning();
  return c;
}
const login = async (customerId: number) => {
  jar.clear();
  const token = `customer-token-${customerId}-${++seq}`;
  await db.insert(customerSessions).values({ tokenHash: createHash("sha256").update(token).digest("hex"), customerId, expiresAt: new Date(Date.now() + 3_600_000) });
  jar.set(COOKIES.session, token);
};
const makeInquiry = async (customerId: number) => (await db.insert(inquiries).values({ customerId, type: "배송 문의", title: "언제 오나요", content: "배송이 언제 되나요?" }).returning())[0];
const makeQuestion = async (customerId: number) => (await db.insert(productQuestions).values({ productId, customerId, authorName: "고객", title: "사이즈 문의", content: "사이즈가 어떻게 되나요?" }).returning())[0];
const inquiryOf = async (id: number) => (await db.select().from(inquiries).where(eq(inquiries.id, id)))[0];
const questionOf = async (id: number) => (await db.select().from(productQuestions).where(eq(productQuestions.id, id)))[0];
const seenReq = (body: unknown) => new NextRequest(`${ORIGIN}/api/me/answers/seen`, { method: "POST", headers: { host: HOST, origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  await migrateTestDb();
  await db.insert(categories).values({ id: "seen", name: "테스트 분류" });
  const [p] = await db.insert(products).values({ name: "문의 상품", price: 10000, status: "active", categoryId: "seen" }).returning();
  productId = p.id;
  const [a] = await db.insert(adminUsers).values({ email: "owner@seen.test", name: "대표", passwordHash: "x", role: "owner" }).returning();
  adminId = a.id;
});
beforeEach(() => jar.clear());

describe("1:1 문의 답변 읽음", () => {
  it("답변하면 안 읽음 → 본인이 읽으면 읽음 → 답변을 고치면 다시 안 읽음", async () => {
    const me = await makeCustomer();
    const other = await makeCustomer();
    const q = await makeInquiry(me.id);

    // 답변 전: 읽음으로 바꿀 것이 없다
    expect(await unseenInquiryAnswerCount(me.id)).toBe(0);
    expect(await markInquiryAnswersSeen(me.id, [q.id])).toBe(0);
    expect((await inquiryOf(q.id)).answerSeenAt).toBeNull();

    await answerInquiry(adminId, q.id, "내일 출고됩니다.");
    expect(await unseenInquiryAnswerCount(me.id)).toBe(1);
    expect(await unseenInquiryAnswerCount(other.id)).toBe(0);

    // 남이 읽음으로 바꿀 수 없다
    expect(await markInquiryAnswersSeen(other.id, [q.id])).toBe(0);
    expect((await inquiryOf(q.id)).answerSeenAt).toBeNull();

    expect(await markInquiryAnswersSeen(me.id, [q.id])).toBe(1);
    const seenAt = (await inquiryOf(q.id)).answerSeenAt;
    expect(seenAt).toBeInstanceOf(Date);
    expect(await unseenInquiryAnswerCount(me.id)).toBe(0);
    // 다시 열어도 처음 읽은 시각이 그대로다
    expect(await markInquiryAnswersSeen(me.id, [q.id])).toBe(0);
    expect((await inquiryOf(q.id)).answerSeenAt).toEqual(seenAt);

    // 같은 내용으로 다시 저장: 읽음 그대로. 내용을 고치면 다시 안 읽음
    await answerInquiry(adminId, q.id, "내일 출고됩니다.");
    expect((await inquiryOf(q.id)).answerSeenAt).toEqual(seenAt);
    await answerInquiry(adminId, q.id, "오늘 출고됐습니다.");
    expect((await inquiryOf(q.id)).answerSeenAt).toBeNull();
    expect(await unseenInquiryAnswerCount(me.id)).toBe(1);

    // 답변을 지우면 읽음 표시도 지워지고, 새 답변 수에도 잡히지 않는다
    await markInquiryAnswersSeen(me.id, [q.id]);
    await answerInquiry(adminId, q.id, "");
    expect(await inquiryOf(q.id)).toMatchObject({ answer: null, answeredAt: null, answerSeenAt: null });
    expect(await unseenInquiryAnswerCount(me.id)).toBe(0);
  });
});

describe("상품문의 답변 읽음", () => {
  it("답변하면 안 읽음 → 본인이 읽으면 읽음 → 답변을 고치면 다시 안 읽음. 숨김만 바꾸면 그대로다", async () => {
    const me = await makeCustomer();
    const other = await makeCustomer();
    const q = await makeQuestion(me.id);

    expect(await markQuestionAnswersSeen(me.id, [q.id])).toBe(0);
    await updateQuestion(adminId, q.id, { answer: "프리 사이즈입니다." });
    expect(await unseenQuestionAnswerCount(me.id)).toBe(1);
    expect(await markQuestionAnswersSeen(other.id, [q.id])).toBe(0);
    expect(await markQuestionAnswersSeen(me.id, [q.id])).toBe(1);
    const seenAt = (await questionOf(q.id)).answerSeenAt;
    expect(seenAt).toBeInstanceOf(Date);

    await updateQuestion(adminId, q.id, { status: "hidden" });
    expect((await questionOf(q.id)).answerSeenAt).toEqual(seenAt);
    await updateQuestion(adminId, q.id, { answer: "프리 사이즈입니다." });
    expect((await questionOf(q.id)).answerSeenAt).toEqual(seenAt);
    await updateQuestion(adminId, q.id, { answer: "프리 사이즈이고 55~66 에 맞습니다." });
    expect((await questionOf(q.id)).answerSeenAt).toBeNull();
    expect(await unseenQuestionAnswerCount(me.id)).toBe(1);
  });
});

describe("읽음 API 와 새 답변 수", () => {
  it("로그인한 본인 문의만 읽음으로 바뀌고, /api/me 의 새 답변 수가 줄어든다", async () => {
    const me = await makeCustomer();
    const other = await makeCustomer();
    const mine = await makeInquiry(me.id);
    const theirs = await makeInquiry(other.id);
    const myQuestion = await makeQuestion(me.id);
    await answerInquiry(adminId, mine.id, "답변입니다.");
    await answerInquiry(adminId, theirs.id, "답변입니다.");
    await updateQuestion(adminId, myQuestion.id, { answer: "답변입니다." });

    // 로그인하지 않으면 안 된다
    expect((await postSeen(seenReq({ kind: "inquiries", ids: [mine.id] }))).status).toBe(401);

    await login(me.id);
    const newAnswers = async () => ((await (await getMe()).json()) as { customer: { newAnswers: number } }).customer.newAnswers;
    expect(await newAnswers()).toBe(2);
    // 남의 문의 번호를 같이 보내도 내 것만 바뀐다
    const res = await postSeen(seenReq({ kind: "inquiries", ids: [mine.id, theirs.id] }));
    expect(await res.json()).toMatchObject({ ok: true, seen: 1 });
    expect((await inquiryOf(theirs.id)).answerSeenAt).toBeNull();
    expect(await newAnswers()).toBe(1);
    expect(await (await postSeen(seenReq({ kind: "questions", ids: [myQuestion.id] }))).json()).toMatchObject({ seen: 1 });
    expect(await newAnswers()).toBe(0);
    expect(await unseenInquiryAnswerCount(other.id)).toBe(1);
  });
});
