// 회원 배송지 주소록.
// - 회원마다 MAX_ADDRESSES 곳까지. 기본 배송지는 늘 하나 (주소가 하나라도 있으면 반드시 있다)
// - 첫 주소는 저절로 기본 배송지가 되고, 기본 배송지를 지우면 가장 최근에 쓴 주소가 이어받는다
// - 개수 확인·기본 배송지 바꾸기는 회원 행을 잠근 트랜잭션 안에서 한다 (동시에 두 번 눌러도 기본이 둘이 되지 않게)
import { and, count, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema, type Tx } from "@/lib/db";
import { conflict, notFound } from "../errors";
import { lockCustomer } from "../points";

const { customerAddresses: ca } = schema;

export const MAX_ADDRESSES = 20;

const digits = (v: string) => v.replace(/\D/g, "");

/** 주문서의 배송지와 같은 규칙 (연락처·우편번호 형식) */
export const addressInput = z.object({
  /** 배송지 이름 (집·회사 등). 비워도 된다 */
  label: z.string().trim().max(20, "배송지 이름은 20자까지 적을 수 있습니다.").default(""),
  recipientName: z.string().trim().min(1, "받는 분 이름을 입력해 주세요.").max(30, "받는 분 이름은 30자까지 적을 수 있습니다."),
  recipientPhone: z
    .string()
    .trim()
    .refine((v) => /^0\d{8,10}$/.test(digits(v)), "연락처 형식이 올바르지 않습니다.")
    .transform(digits),
  zipcode: z.string().trim().regex(/^\d{5}$/, "우편번호는 5자리 숫자입니다."),
  address1: z.string().trim().min(1, "주소 검색으로 주소를 입력해 주세요.").max(200),
  address2: z.string().trim().max(200, "상세 주소는 200자까지 적을 수 있습니다.").default(""),
  deliveryMemo: z.string().trim().max(200, "배송 메모는 200자까지 적을 수 있습니다.").default(""),
  /** true 면 기본 배송지로 삼는다. false 로 기본 배송지를 풀 수는 없다 (다른 주소를 기본으로 정해야 바뀐다) */
  isDefault: z.boolean().default(false),
});
export type AddressInput = z.infer<typeof addressInput>;

/** 고치기: 보낸 칸만 바꾼다 ({ isDefault: true } 만 보내면 기본 배송지로 지정) */
export const addressPatch = z
  .object({
    label: addressInput.shape.label.unwrap(),
    recipientName: addressInput.shape.recipientName,
    recipientPhone: addressInput.shape.recipientPhone,
    zipcode: addressInput.shape.zipcode,
    address1: addressInput.shape.address1,
    address2: addressInput.shape.address2.unwrap(),
    deliveryMemo: addressInput.shape.deliveryMemo.unwrap(),
    isDefault: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "바꿀 내용이 없습니다.");
export type AddressPatch = z.infer<typeof addressPatch>;

export type CustomerAddress = {
  id: number;
  label: string;
  recipientName: string;
  recipientPhone: string;
  zipcode: string;
  address1: string;
  address2: string;
  deliveryMemo: string;
  isDefault: boolean;
};

const columns = {
  id: ca.id,
  label: ca.label,
  recipientName: ca.recipientName,
  recipientPhone: ca.recipientPhone,
  zipcode: ca.zipcode,
  address1: ca.address1,
  address2: ca.address2,
  deliveryMemo: ca.deliveryMemo,
  isDefault: ca.isDefault,
};

/** 최근에 쓴 순 (안 쓴 주소는 뒤로, 그 안에서는 새로 넣은 순) */
const recentFirst = [sql`${ca.lastUsedAt} desc nulls last`, desc(ca.id)];

/** 기본 배송지가 맨 앞, 그다음은 최근에 쓴 순 */
export function listAddresses(customerId: number): Promise<CustomerAddress[]> {
  return db
    .select(columns)
    .from(ca)
    .where(eq(ca.customerId, customerId))
    .orderBy(desc(ca.isDefault), ...recentFirst);
}

const mine = (customerId: number, id: number) => and(eq(ca.id, id), eq(ca.customerId, customerId));

async function findMine(tx: Tx, customerId: number, id: number) {
  const [row] = await tx.select(columns).from(ca).where(mine(customerId, id));
  // 남의 주소도 '없는 주소'로 답한다 (있는지조차 알려 주지 않는다)
  if (!row) throw notFound("배송지");
  return row;
}

/** 지금의 기본 배송지를 푼다. 부분 유니크 인덱스 때문에 새 기본을 세우기 전에 먼저 불러야 한다 */
const clearDefault = (tx: Tx, customerId: number) => tx.update(ca).set({ isDefault: false }).where(and(eq(ca.customerId, customerId), eq(ca.isDefault, true)));

async function insertAddress(tx: Tx, customerId: number, input: AddressInput, used: boolean) {
  await lockCustomer(tx, customerId);
  const [{ n }] = await tx.select({ n: count() }).from(ca).where(eq(ca.customerId, customerId));
  if (n >= MAX_ADDRESSES) throw conflict("ADDRESS_LIMIT", `배송지는 ${MAX_ADDRESSES}곳까지 저장할 수 있습니다. 쓰지 않는 배송지를 지운 뒤 다시 시도해 주세요.`);
  const isDefault = input.isDefault || n === 0;
  if (isDefault && n > 0) await clearDefault(tx, customerId);
  const [row] = await tx
    .insert(ca)
    .values({ ...input, customerId, isDefault, lastUsedAt: used ? new Date() : null })
    .returning(columns);
  return row;
}

export const createAddress = (customerId: number, input: AddressInput): Promise<CustomerAddress> => db.transaction((tx) => insertAddress(tx, customerId, input, false));

export function updateAddress(customerId: number, id: number, patch: AddressPatch): Promise<CustomerAddress> {
  return db.transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    const cur = await findMine(tx, customerId, id);
    const { isDefault, ...fields } = patch;
    const makeDefault = isDefault === true && !cur.isDefault;
    const changes = { ...fields, ...(makeDefault ? { isDefault: true } : {}) };
    // 바꿀 것이 없다 (이미 기본인 주소를 다시 기본으로 지정하는 등)
    if (!Object.keys(changes).length) return cur;
    if (makeDefault) await clearDefault(tx, customerId);
    const [row] = await tx
      .update(ca)
      .set(changes)
      .where(mine(customerId, id))
      .returning(columns);
    return row;
  });
}

export const setDefaultAddress = (customerId: number, id: number) => updateAddress(customerId, id, { isDefault: true });

/** 지운다. 기본 배송지였으면 가장 최근에 쓴 주소가 기본이 된다 */
export function deleteAddress(customerId: number, id: number): Promise<void> {
  return db.transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    const cur = await findMine(tx, customerId, id);
    await tx.delete(ca).where(mine(customerId, id));
    if (!cur.isDefault) return;
    const [next] = await tx
      .select({ id: ca.id })
      .from(ca)
      .where(eq(ca.customerId, customerId))
      .orderBy(...recentFirst)
      .limit(1);
    if (next) await tx.update(ca).set({ isDefault: true }).where(eq(ca.id, next.id));
  });
}

/** 이 주소로 주문했다고 남긴다 (최근에 쓴 순서에 쓰인다) */
export async function touchAddress(customerId: number, id: number): Promise<void> {
  const rows = await db.update(ca).set({ lastUsedAt: new Date() }).where(mine(customerId, id)).returning({ id: ca.id });
  if (!rows.length) throw notFound("배송지");
}

/**
 * 주문에 쓴 배송지를 주소록에 남긴다.
 * 같은 주소(우편번호·기본 주소·상세 주소·받는 분)가 이미 있으면 쓴 시각만 새로 적고, 없으면 save 일 때만 새로 넣는다.
 * 주소록이 꽉 찼으면 넣지 않고 넘어간다. 부르는 쪽(주문 생성)은 여기서 난 오류로 주문을 실패시키지 않는다.
 */
export async function rememberOrderAddress(
  customerId: number,
  shipping: { name: string; phone: string; zipcode: string; address1: string; address2?: string; memo?: string },
  save: boolean,
): Promise<"touched" | "saved" | "skipped"> {
  const parsed = addressInput.safeParse({
    recipientName: shipping.name,
    recipientPhone: shipping.phone,
    zipcode: shipping.zipcode,
    address1: shipping.address1,
    address2: shipping.address2 ?? "",
    deliveryMemo: shipping.memo ?? "",
  });
  if (!parsed.success) return "skipped";
  const input = parsed.data;
  return db.transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    const [same] = await tx
      .select({ id: ca.id })
      .from(ca)
      .where(and(eq(ca.customerId, customerId), eq(ca.zipcode, input.zipcode), eq(ca.address1, input.address1), eq(ca.address2, input.address2), eq(ca.recipientName, input.recipientName)))
      .limit(1);
    if (same) {
      await tx.update(ca).set({ lastUsedAt: new Date() }).where(eq(ca.id, same.id));
      return "touched";
    }
    if (!save) return "skipped";
    try {
      await insertAddress(tx, customerId, input, true);
      return "saved";
    } catch (e) {
      // 꽉 찬 주소록: 조용히 넘어간다 (주문은 이미 접수됐다)
      if (e instanceof Error && "code" in e && e.code === "ADDRESS_LIMIT") return "skipped";
      throw e;
    }
  });
}
