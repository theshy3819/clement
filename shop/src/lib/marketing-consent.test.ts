// 마케팅 수신 동의: 이메일·문자 따로 읽고 쓰기, 나누기 전에 동의한 회원(예전 칸만 채워짐) 읽기 (메모리 DB)
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { marketingColumns, marketingConsent } from "./marketing-consent";
import { exportMembersCsv, getMember, listMembers } from "./server/admin/members";
import { updateProfile } from "./server/customer/auth";
import { profileSchema, signupSchema } from "./server/customer/validation";

const { customers } = schema;
const OLD = new Date("2025-03-01T00:00:00Z");
const NOW = new Date("2026-12-18T00:00:00Z");
let seq = 0;

async function makeCustomer(cols: Partial<typeof customers.$inferInsert> = {}) {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `m${seq}@example.test`, passwordHash: "x", name: `회원${seq}`, phone: `0103333${String(seq).padStart(4, "0")}`, termsAgreedAt: OLD, privacyAgreedAt: OLD, ...cols })
    .returning();
  return c;
}
const rowOf = async (id: number) => (await db.select().from(customers).where(eq(customers.id, id)))[0];

beforeAll(async () => {
  await migrateTestDb();
});

describe("읽기", () => {
  it("예전 칸만 채워진 회원은 이메일·문자 둘 다 그때 동의한 것으로 본다", () => {
    expect(marketingConsent({ marketingAgreedAt: OLD, marketingEmailAgreedAt: null, marketingSmsAgreedAt: null })).toEqual({ email: OLD, sms: OLD });
  });

  it("따로 적힌 값이 있으면 그 값만 따른다", () => {
    expect(marketingConsent({ marketingAgreedAt: OLD, marketingEmailAgreedAt: NOW, marketingSmsAgreedAt: null })).toEqual({ email: NOW, sms: null });
    expect(marketingConsent({ marketingAgreedAt: OLD, marketingEmailAgreedAt: null, marketingSmsAgreedAt: NOW })).toEqual({ email: null, sms: NOW });
    expect(marketingConsent({ marketingAgreedAt: null, marketingEmailAgreedAt: null, marketingSmsAgreedAt: null })).toEqual({ email: null, sms: null });
  });
});

describe("쓰기", () => {
  it("가입: 고른 쪽만 지금 시각으로 적는다", () => {
    expect(marketingColumns({ email: true, sms: false }, NOW)).toEqual({ marketingAgreedAt: NOW, marketingEmailAgreedAt: NOW, marketingSmsAgreedAt: null });
    expect(marketingColumns({ email: false, sms: false }, NOW)).toEqual({ marketingAgreedAt: null, marketingEmailAgreedAt: null, marketingSmsAgreedAt: null });
  });

  it("이미 동의한 쪽은 처음 동의한 시각을 유지하고, 새로 동의한 쪽만 지금 시각이 된다", () => {
    const cur = { marketingAgreedAt: OLD, marketingEmailAgreedAt: OLD, marketingSmsAgreedAt: null };
    expect(marketingColumns({ email: true, sms: true }, NOW, cur)).toEqual({ marketingAgreedAt: OLD, marketingEmailAgreedAt: OLD, marketingSmsAgreedAt: NOW });
  });

  it("예전 동의 회원이 문자만 끄면 이메일은 예전 시각 그대로 남는다", () => {
    const legacy = { marketingAgreedAt: OLD, marketingEmailAgreedAt: null, marketingSmsAgreedAt: null };
    const next = marketingColumns({ email: true, sms: false }, NOW, legacy);
    expect(next).toEqual({ marketingAgreedAt: OLD, marketingEmailAgreedAt: OLD, marketingSmsAgreedAt: null });
    expect(marketingConsent(next)).toEqual({ email: OLD, sms: null });
  });
});

describe("입력 검증", () => {
  const signup = { email: "a@example.test", password: "password1234", name: "홍길동", phone: "010-1234-5678", nickname: "", agreeTerms: true, agreePrivacy: true, agreeAge: true };

  it("가입: 선택 동의를 보내지 않으면 둘 다 미동의, 따로 보낼 수 있다", () => {
    const none = signupSchema.parse(signup);
    expect([none.agreeMarketingEmail, none.agreeMarketingSms, none.agreeMarketing]).toEqual([undefined, undefined, undefined]);
    expect(signupSchema.parse({ ...signup, agreeMarketingSms: true })).toMatchObject({ agreeMarketingSms: true });
  });

  it("내 정보: 이메일·문자를 따로 받고, 예전 값(marketing)은 둘 다로 읽는다", () => {
    const me = { name: "홍길동", phone: "010-1234-5678", nickname: "" };
    expect(profileSchema.parse({ ...me, marketingEmail: true, marketingSms: false }).marketing).toEqual({ email: true, sms: false });
    expect(profileSchema.parse({ ...me, marketing: true }).marketing).toEqual({ email: true, sms: true });
    expect(profileSchema.parse(me).marketing).toEqual({ email: false, sms: false });
  });
});

describe("DB", () => {
  it("내 정보 수정: 이메일만 켜면 이메일 칸만 채워지고, 다시 저장해도 동의 시각이 바뀌지 않는다", async () => {
    const c = await makeCustomer();
    await updateProfile(c.id, { name: c.name, phone: c.phone, nickname: "", marketing: { email: true, sms: false } });
    const first = await rowOf(c.id);
    expect(first.marketingEmailAgreedAt).toBeInstanceOf(Date);
    expect(first.marketingSmsAgreedAt).toBeNull();
    expect(first.marketingAgreedAt).toEqual(first.marketingEmailAgreedAt);
    await updateProfile(c.id, { name: c.name, phone: c.phone, nickname: first.nickname ?? "", marketing: { email: true, sms: true } });
    const second = await rowOf(c.id);
    expect(second.marketingEmailAgreedAt).toEqual(first.marketingEmailAgreedAt);
    expect(second.marketingSmsAgreedAt).toBeInstanceOf(Date);
    await updateProfile(c.id, { name: c.name, phone: c.phone, nickname: second.nickname ?? "", marketing: { email: false, sms: false } });
    expect(await rowOf(c.id)).toMatchObject({ marketingAgreedAt: null, marketingEmailAgreedAt: null, marketingSmsAgreedAt: null });
  });

  it("예전 동의 회원이 문자만 끄면 이메일 동의는 예전 시각으로 남는다", async () => {
    const c = await makeCustomer({ marketingAgreedAt: OLD });
    await updateProfile(c.id, { name: c.name, phone: c.phone, nickname: "", marketing: { email: true, sms: false } });
    expect(await rowOf(c.id)).toMatchObject({ marketingAgreedAt: OLD, marketingEmailAgreedAt: OLD, marketingSmsAgreedAt: null });
  });

  it("관리자 회원 목록·상세·엑셀: 예전 동의는 둘 다, 따로 동의는 그 쪽만 동의로 나온다", async () => {
    const legacy = await makeCustomer({ marketingAgreedAt: OLD });
    const emailOnly = await makeCustomer({ marketingAgreedAt: NOW, marketingEmailAgreedAt: NOW });
    const smsOnly = await makeCustomer({ marketingAgreedAt: NOW, marketingSmsAgreedAt: NOW });
    const none = await makeCustomer();
    const { rows } = await listMembers({ pageSize: 100 });
    const flags = (id: number) => {
      const r = rows.find((x) => x.id === id)!;
      return [r.marketing, r.marketingEmail, r.marketingSms];
    };
    expect(flags(legacy.id)).toEqual([true, true, true]);
    expect(flags(emailOnly.id)).toEqual([true, true, false]);
    expect(flags(smsOnly.id)).toEqual([true, false, true]);
    expect(flags(none.id)).toEqual([false, false, false]);

    const agreed = (await listMembers({ marketing: true, pageSize: 100 })).rows.map((r) => r.id);
    expect(agreed).toEqual(expect.arrayContaining([legacy.id, emailOnly.id, smsOnly.id]));
    expect(agreed).not.toContain(none.id);

    expect((await getMember(legacy.id))?.marketing).toEqual({ email: OLD, sms: OLD });
    expect((await getMember(smsOnly.id))?.marketing).toEqual({ email: null, sms: NOW });

    const { csv } = await exportMembersCsv({});
    const [header, ...lines] = csv.replace(/^﻿/, "").trim().split("\r\n");
    const cols = header.split(",").map((h) => h.replace(/"/g, ""));
    const iEmail = cols.indexOf("이메일 수신 동의");
    const iSms = cols.indexOf("문자 수신 동의");
    expect(iEmail).toBeGreaterThan(-1);
    expect(iSms).toBe(iEmail + 1);
    const line = lines.find((l) => l.includes(emailOnly.email!))!.split(",").map((v) => v.replace(/"/g, ""));
    expect([line[iEmail], line[iSms]]).toEqual(["동의", ""]);
  });
});
