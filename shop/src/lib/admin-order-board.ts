// 관리자 주문 목록의 일괄 처리 규칙 (화면용 순수 함수).
// 무엇이 처리 대상이고 무엇이 빠지는지, 서버에 보낼 값이 무엇인지를 화면이 그리기 전에 한 번에 계산한다.
// 서버(bulkOrderAction)가 같은 규칙을 다시 확인하므로, 여기는 "누르기 전에 알려 주기" 용이다.
import { fromKstInput } from "./kst-input";
import { adminStatusLabel, type ItemStatus, type OrderStatus } from "./shop-types";

export type BulkTo = "cancelled" | "paid" | "preparing" | "shipped" | "delivered";

export const BULK_LABEL: Record<BulkTo, string> = { cancelled: "취소", paid: "입금", preparing: "준비", shipped: "배송", delivered: "완료" };

export type BoardItem = {
  /** new = 교환 처리 창으로 들어온 교환 상품 */
  role?: "old" | "new" | null;
  id: number;
  name: string;
  option: string;
  qty: number;
  status: string;
  image: string | null;
  carrier: string | null;
  trackingNo: string | null;
  shippedAt: string | null;
};

export type BoardRowLike = {
  orderNo: string;
  status: OrderStatus;
  ordererName: string;
  total: number;
  misu: number;
  items: BoardItem[];
};

/** 운송장 입력칸의 값. shippedAt 은 datetime-local 값(한국 시간), 비우면 지금 */
export type ShipDraft = { carrier: string; trackingNo: string; shippedAt: string };

/** 서버 검증(validation.ts trackingNo)과 같은 형식 */
export const TRACKING_RE = /^[0-9A-Za-z-]{6,30}$/;

/** 아직 안 나간 상품 (입금·준비) */
export const isWaitItem = (it: { status: string }) => it.status === "paid" || it.status === "preparing";
/** 이미 나간 상품 (배송·완료) */
export const isSentItem = (it: { status: string }) => it.status === "shipped" || it.status === "delivered";
/** 일부 상품만 나간 주문 */
export const isPartial = (r: { items: { status: string }[] }) => r.items.some(isSentItem) && r.items.some(isWaitItem);

export type SentGroup = { carrier: string; trackingNo: string; shippedAt: string | null; delivered: boolean; names: string[] };

/** 운송장별로 묶은 출고 내역 (목록에 나온 순서) */
export function sentGroups(items: BoardItem[]): SentGroup[] {
  const out: SentGroup[] = [];
  for (const it of items) {
    if (!isSentItem(it) || !it.trackingNo) continue;
    let g = out.find((x) => x.trackingNo === it.trackingNo && x.carrier === (it.carrier ?? ""));
    if (!g) out.push((g = { carrier: it.carrier ?? "", trackingNo: it.trackingNo, shippedAt: it.shippedAt, delivered: true, names: [] }));
    if (it.status !== "delivered") g.delivered = false;
    g.names.push(it.name);
  }
  return out;
}

/** 이 주문을 지금 그 단계로 넘길 수 있는가 (서버 BULK_FROM 과 같은 표) */
export function canBulk(to: BulkTo, r: { status: OrderStatus; items: { status: string }[] }) {
  switch (to) {
    case "cancelled":
    case "paid":
      return r.status === "pending_payment";
    case "preparing":
      return r.status === "paid";
    case "shipped":
      return r.status === "paid" || r.status === "preparing";
    case "delivered":
      // 입금·준비 주문은 부분 출고로 이미 나간 상품이 있을 때만 (그 상품만 완료)
      return r.status === "shipped" || ((r.status === "paid" || r.status === "preparing") && r.items.some((it) => it.status === "shipped"));
  }
}

export type BulkTarget = { orderNo: string; name: string; note: string };
export type BulkSkip = { orderNo: string; reason: string };

export type BulkPlan = {
  to: BulkTo;
  /** 확인창 제목에 쓰는 동작 이름 ("입금 → 준비" 등) */
  label: string;
  thenPrepare: boolean;
  targets: BulkTarget[];
  /** 골랐지만 이번에 처리하지 않는 주문과 이유 */
  skipped: BulkSkip[];
  /** 건수 요약 (확인창 맨 위) */
  counts: { label: string; value: string }[];
  /** 알고 눌러야 할 것 */
  notes: string[];
  /** POST /api/admin/orders/bulk 에 보낼 값 */
  body: {
    to: BulkTo;
    orderNos: string[];
    thenPrepare: boolean;
    shipments?: Record<string, { carrier: string; trackingNo: string; shippedAt: string | null; itemIds?: number[] }>;
  };
};

type PlanInput<R extends BoardRowLike> = {
  to: BulkTo;
  rows: R[];
  /** 체크한 주문번호 */
  selected: Iterable<string>;
  /** 입금 처리 뒤 바로 '준비'로 넘길지 (입금전 화면) */
  thenPrepare?: boolean;
  /** 주문의 운송장 입력값 */
  shipOf?: (r: R) => ShipDraft;
  /** 이번에 내보낼 상품 (주문상품 번호). 상품별 부분 출고 */
  picked?: ReadonlySet<number>;
  /** 운송장을 입력한 줄을 체크하지 않아도 대상에 넣는다 (목록 위 [배송] 버튼) */
  includeTyped?: boolean;
};

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/**
 * 일괄 처리 계획. 대상이 하나도 없으면 { error } 를 돌려준다.
 * 처리할 수 없는 주문은 서버에 보내지 않고 skipped 에 이유와 함께 담는다.
 */
export function planBulk<R extends BoardRowLike>(input: PlanInput<R>): BulkPlan | { error: string } {
  const { to, rows } = input;
  const byNo = new Map(rows.map((r) => [r.orderNo, r]));
  const picked = input.picked ?? new Set<number>();
  const shipOf = input.shipOf ?? (() => ({ carrier: "", trackingNo: "", shippedAt: "" }));
  const thenPrepare = to === "paid" && !!input.thenPrepare;

  let nos = [...new Set(input.selected)].filter((no) => byNo.has(no));
  if (to === "shipped" && input.includeTyped) {
    const typed = rows.filter((r) => canBulk("shipped", r) && shipOf(r).trackingNo.trim()).map((r) => r.orderNo);
    nos = [...new Set([...nos, ...typed])];
  }
  // 화면에 보이는 순서대로
  const order = new Map(rows.map((r, i) => [r.orderNo, i]));
  nos.sort((a, b) => order.get(a)! - order.get(b)!);
  if (!nos.length) return { error: to === "shipped" ? "운송장번호를 입력하거나 주문을 선택하세요." : "처리할 주문을 하나 이상 선택하세요." };

  const targets: BulkTarget[] = [];
  const skipped: BulkSkip[] = [];
  const shipments: NonNullable<BulkPlan["body"]["shipments"]> = {};
  let partOrders = 0;
  let partItems = 0;
  let amount = 0;

  for (const no of nos) {
    const r = byNo.get(no)!;
    if (!canBulk(to, r)) {
      skipped.push({
        orderNo: no,
        reason:
          to === "delivered" && (r.status === "paid" || r.status === "preparing")
            ? "아직 나간 상품이 없습니다"
            : `지금 '${adminStatusLabel[r.status as ItemStatus | "expired"] ?? r.status}' 상태라 ${BULK_LABEL[to]} 처리할 수 없습니다`,
      });
      continue;
    }
    let note = "";
    if (to === "shipped") {
      const s = shipOf(r);
      const trackingNo = s.trackingNo.trim();
      if (!trackingNo) {
        skipped.push({ orderNo: no, reason: "운송장번호를 입력하지 않았습니다" });
        continue;
      }
      if (!TRACKING_RE.test(trackingNo)) {
        skipped.push({ orderNo: no, reason: "운송장번호는 영문·숫자·하이픈(-) 6~30자입니다" });
        continue;
      }
      if (!s.carrier) {
        skipped.push({ orderNo: no, reason: "택배사를 선택하지 않았습니다" });
        continue;
      }
      const waiting = r.items.filter(isWaitItem);
      const mine = waiting.filter((it) => picked.has(it.id)).map((it) => it.id);
      // 남은 상품을 전부 골랐으면 주문 전체 출고와 같다
      const some = mine.length > 0 && mine.length < waiting.length;
      if (some) {
        partOrders += 1;
        partItems += mine.length;
        note = `고른 상품 ${mine.length}개만 출고 · ${waiting.length - mine.length}개는 준비중으로 남음`;
      } else if (r.items.some(isSentItem) && waiting.length) {
        note = `남은 상품 ${waiting.length}개 모두 출고`;
      }
      shipments[no] = { carrier: s.carrier, trackingNo, shippedAt: fromKstInput(s.shippedAt), itemIds: some ? mine : undefined };
      note = [`${s.carrier} ${trackingNo}`, note].filter(Boolean).join(" · ");
    }
    if (to === "delivered" && r.status !== "shipped") {
      partOrders += 1;
      note = "나간 상품만 완료 · 남은 상품은 준비중 그대로";
    }
    if (to === "paid") {
      amount += Math.max(0, r.misu);
      note = `입금 확인 ${won(Math.max(0, r.misu))}`;
    }
    if (to === "cancelled") amount += r.total;
    targets.push({ orderNo: no, name: r.ordererName, note });
  }

  if (!targets.length) {
    const first = skipped[0];
    return { error: skipped.length === 1 ? `${first.orderNo}: ${first.reason}.` : `처리할 수 있는 주문이 없습니다. (${first.reason} 등 ${skipped.length}건)` };
  }

  const label = thenPrepare ? "입금 → 준비" : BULK_LABEL[to];
  const counts: BulkPlan["counts"] = [{ label: "처리할 주문", value: `${targets.length}건` }];
  const notes: string[] = [];
  switch (to) {
    case "paid":
      counts.push({ label: "입금 확인 금액 합계", value: won(amount) });
      notes.push(thenPrepare ? "입금 처리한 뒤 바로 '준비'로 넘깁니다. 배송 준비중 화면에서 운송장을 입력할 수 있습니다." : "받은 금액에 미수금만큼 더해 '입금' 상태로 바꿉니다.");
      notes.push("실제로 입금된 주문인지 확인한 뒤 진행하세요.");
      break;
    case "cancelled":
      counts.push({ label: "취소할 주문금액 합계", value: won(amount) });
      notes.push("쓴 적립금과 쿠폰을 돌려주고, 잡아 둔 재고를 풉니다.");
      notes.push("잘못 취소했다면 취소 화면의 [취소 철회]로 되돌릴 수 있습니다.");
      break;
    case "preparing":
      notes.push("'입금' 주문을 '준비'로 바꿉니다. 고객에게 알림은 가지 않습니다.");
      break;
    case "shipped":
      if (partOrders) {
        counts.push({ label: "주문 전체 출고", value: `${targets.length - partOrders}건` });
        counts.push({ label: "상품 일부만 출고", value: `${partOrders}건 (상품 ${partItems}개)` });
        notes.push("일부만 출고한 주문은 배송중 화면에 '부분 출고'로 보이고, 남은 상품은 배송 준비중에 그대로 남습니다.");
      }
      notes.push("창고재고에서 빠지고, 고객에게 출고 안내 메일을 보냅니다.");
      break;
    case "delivered":
      if (partOrders) {
        counts.push({ label: "주문 전체 완료", value: `${targets.length - partOrders}건` });
        counts.push({ label: "나간 상품만 완료", value: `${partOrders}건` });
      }
      notes.push("배송이 끝난 주문으로 표시합니다.");
      break;
  }
  if (skipped.length) counts.push({ label: "제외", value: `${skipped.length}건` });

  return {
    to,
    label,
    thenPrepare,
    targets,
    skipped,
    counts,
    notes,
    body: { to, orderNos: targets.map((t) => t.orderNo), thenPrepare, shipments: to === "shipped" ? shipments : undefined },
  };
}

export type BulkOutcome = {
  label: string;
  done: number;
  failed: { orderNo: string; message: string }[];
  skipped: BulkSkip[];
};

/** 처리 결과 한 줄 요약 ("배송 처리 3건 · 실패 1건 · 제외 2건") */
export function outcomeText(o: BulkOutcome) {
  return [`${o.label} 처리 ${o.done}건`, o.failed.length ? `실패 ${o.failed.length}건` : "", o.skipped.length ? `제외 ${o.skipped.length}건` : ""].filter(Boolean).join(" · ");
}
