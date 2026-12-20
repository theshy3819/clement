// 주문 엑셀(CSV) 내려받기 · 송장 일괄 등록
//
// - 내려받기: 상품 한 줄당 한 행. 엑셀에서 한글이 깨지지 않도록 UTF-8 BOM 을 붙인다.
//   셀 값이 = + - @ 로 시작하면 엑셀이 수식으로 실행하므로 앞에 ' 를 붙인다(CSV 인젝션 방지).
// - 일괄 등록: 내려받은 파일의 '택배사', '송장번호' 칸을 채워 그대로 올리면 된다.
//   엑셀 기본 CSV(CP949)와 'CSV UTF-8' 둘 다 읽는다.
//   한 주문의 행에 송장이 하나뿐이면 주문 전체를 그 송장으로 출고하고,
//   행마다 송장이 다르면 '주문상품번호' 칸으로 상품을 찾아 상품별로 출고한다 (상품별 부분 출고).

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ITEM_STATUSES } from "@/lib/db/schema";
import { adminStatusLabel, paymentMethodLabel, type ItemStatus, type PaymentMethod } from "@/lib/shop-types";
import { AppError, badRequest } from "../errors";
import { lockOrder, shipItems, shipOrder, WAITING_ITEM } from "../order-flow";
import { carrierOf } from "../settings";
import { invalidateCatalog } from "../catalog";
import type { Admin } from "./auth";
import { orderListWhere, type OrderListOpts } from "./orders";

const { orders, orderItems, products } = schema;

export const EXPORT_MAX_ORDERS = 5000;
export const TRACKING_MAX_ROWS = 2000;
export const TRACKING_MAX_BYTES = 2 * 1024 * 1024;

export const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const kst = (d: Date | null) => (d ? new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 16).replace("T", " ") : "");
const phone = (p: string) => p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");

export const EXPORT_HEADER = [
  "주문번호", "주문일시", "입금일시", "주문상태", "결제수단", "입금자", "주문자", "주문자 연락처", "받는 분", "받는 분 연락처", "우편번호", "주소", "상세주소", "배송메모", "개인통관고유부호",
  "상품명", "상품코드", "옵션", "수량", "상품상태", "판매가", "상품금액", "배송비", "주문금액", "받은 금액", "미수금", "환불액", "택배사", "송장번호", "상점메모", "주문상품번호",
];

/**
 * 상품 줄의 [택배사, 송장번호]. 상품별 운송장이 있으면 그것, 없는 배송·완료 상품(예전 주문)은 주문의 운송장.
 * 아직 안 나간 상품은 비워 둔다 (부분 출고 주문을 내려받아 다시 올릴 때 먼저 나간 운송장으로 출고되지 않게)
 */
const trackingOf = (o: typeof orders.$inferSelect, i: typeof orderItems.$inferSelect): [string, string] => {
  if (i.trackingNo) return [i.carrier ?? "", i.trackingNo];
  if (i.status === "shipped" || i.status === "delivered") return [o.carrier ?? "", o.trackingNo ?? ""];
  return ["", ""];
};

/**
 * 주문관리 화면의 지금 조건(탭·검색어·기간·결제수단) 그대로 내려받는다.
 * itemStatus 를 주면 그 상태의 상품 줄만 (주문내역출력의 상태 필터). 해당 줄이 없는 주문은 빠진다.
 */
export async function exportOrdersCsv(opts: OrderListOpts & { itemStatus?: string }) {
  const { cond } = orderListWhere(opts);
  const list = await db
    .select()
    .from(orders)
    .where(cond)
    .orderBy(desc(orders.createdAt))
    .limit(EXPORT_MAX_ORDERS + 1);
  if (list.length > EXPORT_MAX_ORDERS) {
    throw badRequest(`한 번에 ${EXPORT_MAX_ORDERS.toLocaleString()}건까지 내려받을 수 있습니다. 기간이나 상태를 좁혀 주세요.`);
  }
  const itemStatus = (ITEM_STATUSES as readonly string[]).includes(opts.itemStatus ?? "") ? opts.itemStatus : undefined;
  const items = list.length
    ? await db
        .select({ i: orderItems, code: products.code })
        .from(orderItems)
        .leftJoin(products, eq(products.id, orderItems.productId))
        .where(and(inArray(orderItems.orderId, list.map((o) => o.id)), itemStatus ? eq(orderItems.status, itemStatus) : undefined))
        .orderBy(asc(orderItems.id))
    : [];
  let count = 0;

  const lines = [EXPORT_HEADER.map(csvCell).join(",")];
  for (const o of list) {
    const mine = items.filter((x) => x.i.orderId === o.id);
    if (mine.length) count++;
    for (const { i, code } of mine) {
      lines.push(
        [
          o.orderNo, kst(o.createdAt), kst(o.paidAt), adminStatusLabel[o.status], paymentMethodLabel[o.paymentMethod as PaymentMethod] ?? o.paymentMethod,
          o.depositorName ?? "", o.ordererName, phone(o.ordererPhone), o.recipientName, phone(o.recipientPhone),
          o.zipcode, o.address1, o.address2, o.deliveryMemo, o.customsCode, i.productName, code ?? "", i.optionName, i.quantity, i.exchangeRole === "old" ? "교환 전" : i.exchangeRole === "new" ? `${adminStatusLabel[i.status as ItemStatus]} (교환 상품)` : adminStatusLabel[i.status as ItemStatus],
          i.unitPrice, i.unitPrice * i.quantity, o.shippingFee, o.total, o.receiptPrice, o.misu, o.refundPrice, ...trackingOf(o, i), o.adminMemo, i.id,
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }
  return { csv: "﻿" + lines.join("\r\n") + "\r\n", orders: count };
}

// ------------------------------------------------------------------ 송장 일괄 등록

/** 따옴표·줄바꿈을 지원하는 간단한 CSV 파서. keepBlank 면 빈 줄도 남겨 줄 번호가 엑셀과 같다 */
export function parseCsv(text: string, { keepBlank = false } = {}): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return keepBlank ? rows : rows.filter((r) => r.some((v) => v.trim() !== ""));
}

export function decodeCsv(buf: Buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    // 엑셀 기본 'CSV(쉼표로 분리)' 는 한국어 윈도에서 CP949 로 저장된다
    return new TextDecoder("euc-kr").decode(buf);
  }
}

export type TrackingRowResult = { line: number; orderNo: string; ok: boolean; message: string };

/** 택배사 이름 정리: 흔한 표기(띄어쓰기·대소문자·'택배' 붙임)를 설정의 택배사 이름(CARRIERS)으로 맞춘다. 모르는 이름이면 "" */
export const normalizeCarrier = (s: string) => carrierOf(s)?.name ?? "";

export async function importTracking(admin: Admin, buf: Buffer) {
  if (buf.length > TRACKING_MAX_BYTES) throw badRequest("파일은 2MB 이하만 올릴 수 있습니다.");
  if (buf[0] === 0x50 && buf[1] === 0x4b) throw badRequest("엑셀 파일(.xlsx)은 'CSV UTF-8' 또는 'CSV(쉼표로 분리)'로 저장해서 올려 주세요.");
  const rows = parseCsv(decodeCsv(buf));
  if (!rows.length) throw badRequest("파일이 비어 있습니다.");

  // 머리줄에서 칸 위치를 찾는다. 머리줄이 없으면 [주문번호, 택배사, 송장번호] 순서로 본다
  const head = rows[0].map((h) => h.replace(/\s/g, ""));
  const idx = { orderNo: head.indexOf("주문번호"), carrier: head.indexOf("택배사"), trackingNo: head.indexOf("송장번호"), itemId: head.indexOf("주문상품번호") };
  const hasHeader = idx.orderNo >= 0;
  if (hasHeader && (idx.carrier < 0 || idx.trackingNo < 0)) throw badRequest("'택배사', '송장번호' 칸을 찾을 수 없습니다.");
  const col = hasHeader ? idx : { orderNo: 0, carrier: 1, trackingNo: 2, itemId: -1 };
  const body = rows.slice(hasHeader ? 1 : 0);
  if (body.length > TRACKING_MAX_ROWS) throw badRequest(`한 번에 ${TRACKING_MAX_ROWS.toLocaleString()}줄까지 올릴 수 있습니다.`);

  // 송장이 채워진 줄을 주문별로 모은다 (송장을 비워 둔 줄은 건너뜀: 안 보낸 주문·상품)
  type Line = { line: number; carrier: string; trackingNo: string; itemId: number | null };
  const byOrder = new Map<string, Line[]>();
  for (const [n, r] of body.entries()) {
    const orderNo = (r[col.orderNo] ?? "").trim().replace(/^'/, "");
    const trackingNo = (r[col.trackingNo] ?? "").trim().replace(/^'/, "").replace(/\s/g, "");
    if (!orderNo || !trackingNo) continue;
    const rawItem = col.itemId >= 0 ? (r[col.itemId] ?? "").trim().replace(/^'/, "") : "";
    const one: Line = { line: n + (hasHeader ? 2 : 1), carrier: normalizeCarrier(r[col.carrier] ?? ""), trackingNo, itemId: /^\d+$/.test(rawItem) ? Number(rawItem) : null };
    byOrder.set(orderNo, [...(byOrder.get(orderNo) ?? []), one]);
  }

  const results: TrackingRowResult[] = [];
  const actor = { type: "admin" as const, adminId: admin.id };
  for (const [orderNo, lines] of byOrder) {
    const first = lines[0];
    const fail = (message: string, line = first.line) => results.push({ line, orderNo, ok: false, message });
    const badCarrier = lines.find((l) => !l.carrier);
    if (badCarrier) {
      fail("택배사 이름을 알 수 없습니다. (예: CJ대한통운, 한진, 롯데, 우체국, 로젠)", badCarrier.line);
      continue;
    }
    const badNo = lines.find((l) => !/^[0-9A-Za-z-]{6,30}$/.test(l.trackingNo));
    if (badNo) {
      fail("송장번호 형식이 올바르지 않습니다.", badNo.line);
      continue;
    }
    // 운송장별 묶음 (파일에 나온 순서)
    const groups: { carrier: string; trackingNo: string; line: number; itemIds: number[]; noItem: boolean }[] = [];
    for (const l of lines) {
      let g = groups.find((x) => x.carrier === l.carrier && x.trackingNo === l.trackingNo);
      if (!g) groups.push((g = { carrier: l.carrier, trackingNo: l.trackingNo, line: l.line, itemIds: [], noItem: false }));
      if (l.itemId == null) g.noItem = true;
      else g.itemIds.push(l.itemId);
    }
    if (groups.length > 1 && groups.some((g) => g.noItem)) {
      fail("한 주문에 송장이 여러 개입니다. 상품별로 출고하려면 '주문상품번호' 칸이 있는 파일(주문 엑셀 내려받기)에 채워서 올려 주세요.");
      continue;
    }
    try {
      const out = await db.transaction(async (tx) => {
        const done: TrackingRowResult[] = [];
        let o = await lockOrder(tx, { orderNo });
        if (o.status !== "paid" && o.status !== "preparing") throw new AppError(409, "INVALID_ORDER_STATUS", "입금·준비 상태가 아닙니다 (이미 출고했거나 입금 전·취소된 주문).");
        const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id));
        const mine = new Map(items.map((i) => [i.id, i]));
        for (const g of groups) {
          if (g.itemIds.some((id) => !mine.has(id))) throw new AppError(400, "BAD_ITEM", "주문상품번호가 이 주문의 상품이 아닙니다.");
          // 이미 이 운송장으로 나간 상품 줄 (부분 출고 주문을 내려받아 남은 상품만 채워 다시 올린 경우)은 건너뛴다
          const already = (id: number) => {
            const it = mine.get(id)!;
            return (it.status === "shipped" || it.status === "delivered") && it.trackingNo === g.trackingNo;
          };
          const todo = g.itemIds.filter((id) => !already(id));
          if (g.itemIds.length && !todo.length) continue;
          if (groups.length === 1) {
            // 송장이 하나뿐인 주문: 주문 전체(남은 상품 모두)를 출고. 상품이 여러 줄이어도 한 줄만 채우면 된다
            if (items.some((i) => (i.status === "shipped" || i.status === "delivered") && i.trackingNo === g.trackingNo)) {
              throw new AppError(409, "DUPLICATE_TRACKING", "이 주문에서 이미 출고에 쓴 운송장번호입니다. 남은 상품은 새 운송장번호를 넣어 주세요.");
            }
            await shipOrder(tx, o, g, actor, "송장 일괄 등록");
            done.push({ line: g.line, orderNo, ok: true, message: `${g.carrier} ${g.trackingNo}` });
          } else {
            const ids = todo.filter((id) => WAITING_ITEM.includes(mine.get(id)!.status as ItemStatus));
            if (!ids.length) throw new AppError(409, "INVALID_ITEM_STATUS", "출고할 수 없는 상품입니다 (이미 출고했거나 취소된 상품).");
            o = await shipItems(tx, o, ids, g, actor, "송장 일괄 등록");
            for (const id of ids) mine.set(id, { ...mine.get(id)!, status: "shipped", trackingNo: g.trackingNo });
            done.push({ line: g.line, orderNo, ok: true, message: `${g.carrier} ${g.trackingNo} (상품 ${ids.length}개)` });
          }
        }
        return done;
      });
      results.push(...out);
    } catch (e) {
      fail(e instanceof AppError ? e.message : "처리하지 못했습니다.");
    }
  }
  results.sort((x, y) => x.line - y.line);
  if (results.some((r) => r.ok)) invalidateCatalog();
  return { results, shipped: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
}
