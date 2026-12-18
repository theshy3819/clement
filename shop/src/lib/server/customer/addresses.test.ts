// 회원 배송지 주소록 확인: 기본 배송지 바꾸기 · 20곳 제한 · 기본 배송지를 지우면 최근에 쓴 주소가 이어받음 · 남의 주소는 건드리지 못함
// · 주문에 쓴 배송지 남기기(같은 주소는 다시 넣지 않음). 실제 SQL 을 메모리 PGlite 에서 돌린다.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, schema } from "@/lib/db";
import { migrateTestDb } from "@/test/db";
import { AppError } from "../errors";
import { addressInput, addressPatch, createAddress, deleteAddress, listAddresses, MAX_ADDRESSES, rememberOrderAddress, setDefaultAddress, touchAddress, updateAddress } from "./addresses";

const { customers, customerAddresses } = schema;

let seq = 0;

async function makeCustomer() {
  seq += 1;
  const [c] = await db
    .insert(customers)
    .values({ email: `addr${seq}@example.test`, passwordHash: "x", name: `고객${seq}`, phone: `0103333${String(seq).padStart(4, "0")}`, termsAgreedAt: new Date(), privacyAgreedAt: new Date() })
    .returning();
  return c.id;
}

const input = (over: Record<string, unknown> = {}) =>
  addressInput.parse({ recipientName: "홍길동", recipientPhone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층", ...over });

const defaultsOf = async (customerId: number) => (await listAddresses(customerId)).filter((a) => a.isDefault).map((a) => a.id);

const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as AppError;
  }
  throw new Error("오류가 나야 한다");
};

beforeAll(async () => {
  await migrateTestDb();
});

describe("입력 검증", () => {
  it("연락처는 숫자만 남기고, 형식이 틀린 연락처·우편번호는 받지 않는다", () => {
    expect(input().recipientPhone).toBe("01012345678");
    expect(addressInput.safeParse({ ...input(), recipientPhone: "1234" }).success).toBe(false);
    expect(addressInput.safeParse({ ...input(), zipcode: "1234" }).success).toBe(false);
    expect(addressInput.safeParse({ ...input(), recipientName: " " }).success).toBe(false);
    expect(addressPatch.safeParse({}).success).toBe(false);
    expect(addressPatch.parse({ isDefault: true })).toEqual({ isDefault: true });
  });
});

describe("기본 배송지", () => {
  it("첫 주소는 저절로 기본이 되고, 다음 주소는 기본으로 넣겠다고 할 때만 기본이 바뀐다", async () => {
    const me = await makeCustomer();
    const a = await createAddress(me, input({ address2: "A" }));
    expect(a.isDefault).toBe(true);
    const b = await createAddress(me, input({ address2: "B" }));
    expect(b.isDefault).toBe(false);
    expect(await defaultsOf(me)).toEqual([a.id]);
    const c = await createAddress(me, input({ address2: "C", isDefault: true }));
    expect(c.isDefault).toBe(true);
    expect(await defaultsOf(me)).toEqual([c.id]);
  });

  it("기본 배송지를 다른 주소로 옮기면 하나만 기본으로 남는다", async () => {
    const me = await makeCustomer();
    const a = await createAddress(me, input({ address2: "A" }));
    const b = await createAddress(me, input({ address2: "B" }));
    await setDefaultAddress(me, b.id);
    expect(await defaultsOf(me)).toEqual([b.id]);
    // 목록은 기본 배송지가 맨 앞
    expect((await listAddresses(me))[0].id).toBe(b.id);
    // 고치면서 기본으로 지정
    const fixed = await updateAddress(me, a.id, addressPatch.parse({ label: "회사", isDefault: true }));
    expect(fixed).toMatchObject({ label: "회사", isDefault: true, address2: "A" });
    expect(await defaultsOf(me)).toEqual([a.id]);
    // isDefault: false 로는 기본 배송지를 풀 수 없다 (기본은 늘 하나)
    await updateAddress(me, a.id, { isDefault: false });
    expect(await defaultsOf(me)).toEqual([a.id]);
  });

  it("기본 배송지를 지우면 가장 최근에 쓴 주소가 기본이 된다", async () => {
    const me = await makeCustomer();
    const a = await createAddress(me, input({ address2: "A" }));
    const b = await createAddress(me, input({ address2: "B" }));
    const c = await createAddress(me, input({ address2: "C" }));
    const d = await createAddress(me, input({ address2: "D" }));
    await db.update(customerAddresses).set({ lastUsedAt: new Date("2026-01-01T00:00:00Z") }).where(eq(customerAddresses.id, c.id));
    await touchAddress(me, b.id);
    await deleteAddress(me, a.id);
    expect(await defaultsOf(me)).toEqual([b.id]);
    // 기본이 아닌 주소를 지우면 기본은 그대로
    await deleteAddress(me, c.id);
    expect(await defaultsOf(me)).toEqual([b.id]);
    // 쓴 적 없는 주소만 남으면 그 주소가 기본, 마지막 주소까지 지우면 빈 주소록
    await deleteAddress(me, b.id);
    expect(await defaultsOf(me)).toEqual([d.id]);
    await deleteAddress(me, d.id);
    expect(await listAddresses(me)).toEqual([]);
  });
});

describe("개수 제한", () => {
  it(`${MAX_ADDRESSES}곳을 넘겨 저장할 수 없고, 하나 지우면 다시 넣을 수 있다`, async () => {
    const me = await makeCustomer();
    for (let i = 0; i < MAX_ADDRESSES; i++) await createAddress(me, input({ address2: `${i}호` }));
    const err = await errorOf(createAddress(me, input({ address2: "넘침" })));
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe("ADDRESS_LIMIT");
    const list = await listAddresses(me);
    expect(list).toHaveLength(MAX_ADDRESSES);
    await deleteAddress(me, list[list.length - 1].id);
    await createAddress(me, input({ address2: "다시" }));
    expect(await listAddresses(me)).toHaveLength(MAX_ADDRESSES);
    expect(await defaultsOf(me)).toHaveLength(1);
  });
});

describe("내 주소만", () => {
  it("다른 회원의 주소는 고치거나 지우거나 기본으로 삼거나 쓴 것으로 남길 수 없다", async () => {
    const a = await makeCustomer();
    const b = await makeCustomer();
    const mine = await createAddress(a, input({ address2: "A의 집" }));
    const theirs = await createAddress(b, input({ address2: "B의 집" }));
    const extra = await createAddress(b, input({ address2: "B의 회사" }));

    for (const attempt of [
      () => updateAddress(a, theirs.id, { label: "뺏기" }),
      () => setDefaultAddress(a, extra.id),
      () => deleteAddress(a, theirs.id),
      () => touchAddress(a, theirs.id),
    ]) {
      const err = await errorOf(attempt());
      expect(err.status).toBe(404);
    }
    const [bList, aList] = [await listAddresses(b), await listAddresses(a)];
    expect(bList.map((x) => [x.id, x.label, x.isDefault])).toEqual([
      [theirs.id, "", true],
      [extra.id, "", false],
    ]);
    expect(aList.map((x) => x.id)).toEqual([mine.id]);
    const [row] = await db.select().from(customerAddresses).where(eq(customerAddresses.id, theirs.id));
    expect(row.lastUsedAt).toBeNull();
  });
});

describe("주문에 쓴 배송지 남기기", () => {
  const shipping = { name: "홍길동", phone: "010-1234-5678", zipcode: "04524", address1: "서울 중구 세종대로 110", address2: "1층", memo: "문 앞" };

  it("저장을 고르면 새로 넣고, 같은 주소로 다시 주문하면 쓴 시각만 새로 적는다", async () => {
    const me = await makeCustomer();
    expect(await rememberOrderAddress(me, shipping, false)).toBe("skipped");
    expect(await listAddresses(me)).toEqual([]);

    expect(await rememberOrderAddress(me, shipping, true)).toBe("saved");
    const [saved] = await listAddresses(me);
    expect(saved).toMatchObject({ recipientName: "홍길동", recipientPhone: "01012345678", address2: "1층", deliveryMemo: "문 앞", isDefault: true });

    await db.update(customerAddresses).set({ lastUsedAt: null }).where(eq(customerAddresses.id, saved.id));
    // 저장을 고르지 않아도, 다시 저장을 골라도 같은 주소는 한 번만 남는다
    expect(await rememberOrderAddress(me, shipping, false)).toBe("touched");
    expect(await rememberOrderAddress(me, shipping, true)).toBe("touched");
    expect(await listAddresses(me)).toHaveLength(1);
    const [row] = await db.select().from(customerAddresses).where(eq(customerAddresses.id, saved.id));
    expect(row.lastUsedAt).not.toBeNull();

    // 받는 분이나 상세 주소가 다르면 다른 배송지
    expect(await rememberOrderAddress(me, { ...shipping, name: "김철수" }, true)).toBe("saved");
    expect(await rememberOrderAddress(me, { ...shipping, address2: "2층" }, true)).toBe("saved");
    expect(await listAddresses(me)).toHaveLength(3);
    expect(await defaultsOf(me)).toEqual([saved.id]);
  });

  it("주소록이 꽉 찼으면 넣지 않고 넘어간다 (주문을 막지 않는다)", async () => {
    const me = await makeCustomer();
    for (let i = 0; i < MAX_ADDRESSES; i++) await createAddress(me, input({ address2: `${i}호` }));
    expect(await rememberOrderAddress(me, { ...shipping, address2: "새 주소" }, true)).toBe("skipped");
    expect(await listAddresses(me)).toHaveLength(MAX_ADDRESSES);
  });
});
