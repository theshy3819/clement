"use client";

// [취소 철회] 버튼 (주문 상세, 취소·교환·반품·환불 목록 공용).
// 누르면 서버에서 무엇이 되돌아가는지(상태·재고·적립금·쿠폰)를 받아 확인창에 보여 준 뒤 실행한다. 막히는 주문은 이유를 알린다.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { won } from "@/lib/format";
import { adminStatusLabel, type ItemStatus } from "@/lib/shop-types";
import Modal from "./Modal";
import { adminBtn, fmtDate } from "./ui";

type Plan = {
  blockers: string[];
  warnings: string[];
  toStatus: ItemStatus | null;
  exact: boolean;
  items: { id: number; name: string; quantity: number; from: ItemStatus; to: ItemStatus }[];
  stock: { name: string; quantity: number; kind: "reserve" | "deduct" }[];
  points: number;
  coupons: { name: string; discount: number }[];
  expiresAt: string | null;
  receiptPrice: number;
};

type View = { kind: "plan"; plan: Plan } | { kind: "error"; text: string } | { kind: "done"; to: ItemStatus | null };

const dt = "w-[64px] shrink-0 text-sub";

export default function CancelWithdrawButton({ orderNo, small = false }: { orderNo: string; small?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const url = `/api/admin/orders/${encodeURIComponent(orderNo)}/withdraw`;

  async function open() {
    if (busy) return;
    setBusy(true);
    try {
      const { plan } = await api<{ plan: Plan }>(url);
      setView({ kind: "plan", plan });
    } catch (e) {
      setView({ kind: "error", text: e instanceof ApiError ? e.message : "불러오지 못했습니다. 잠시 뒤 다시 해 주세요." });
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    setBusy(true);
    try {
      const { plan } = await api<{ plan: Plan }>(url, { method: "POST" });
      setView({ kind: "done", to: plan.toStatus });
    } catch (e) {
      // 그 사이 주문이 바뀌었을 수 있다: 이유를 보여 주고, 닫을 때 목록을 새로 읽는다
      setView({ kind: "error", text: e instanceof ApiError ? e.message : "처리하지 못했습니다. 잠시 뒤 다시 해 주세요." });
    } finally {
      setBusy(false);
    }
  }

  // 결과 창을 닫을 때 목록을 새로 읽는다 (바로 읽으면 이 줄이 목록에서 빠지면서 결과 창도 같이 사라진다)
  const close = () => {
    if (view && view.kind !== "plan") router.refresh();
    setView(null);
  };
  const plan = view?.kind === "plan" ? view.plan : null;
  const blocked = !!plan && (plan.blockers.length > 0 || !plan.toStatus);

  return (
    <>
      <button type="button" disabled={busy} onClick={open} aria-haspopup="dialog" className={small ? adminBtn.small : adminBtn.outline}>
        {busy && !view ? "확인 중…" : "취소 철회"}
      </button>

      {view?.kind === "error" && (
        <Modal title="취소 철회" onClose={close} footer={<button type="button" onClick={close} className={adminBtn.primary}>확인</button>}>
          <p role="alert" className="text-[#d93036]">
            {view.text}
          </p>
        </Modal>
      )}

      {view?.kind === "done" && (
        <Modal title="취소를 철회했습니다" onClose={close} footer={<button type="button" onClick={close} className={adminBtn.primary}>확인</button>}>
          <p role="status">
            주문 <b className="font-mono">{orderNo}</b> 이(가) {view.to ? <b>&lsquo;{adminStatusLabel[view.to]}&rsquo;</b> : "취소 전"} 상태로 돌아갔습니다.
          </p>
          <p className="mt-2 text-sub">고객에게는 알림이 가지 않습니다. 필요하면 직접 연락해 주세요.</p>
        </Modal>
      )}

      {plan && blocked && (
        <Modal title="이 주문은 취소 철회할 수 없습니다" onClose={close} footer={<button type="button" onClick={close} className={adminBtn.primary}>확인</button>}>
          <ul className="list-disc space-y-1 pl-4">
            {plan.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
            {plan.blockers.length === 0 && <li>취소 전 상태를 알 수 없습니다.</li>}
          </ul>
        </Modal>
      )}

      {plan && !blocked && (
        <Modal
          title={`주문 ${orderNo} 의 취소를 철회할까요?`}
          onClose={close}
          busy={busy}
          footer={
            <>
              <button type="button" disabled={busy} onClick={close} className={adminBtn.outline}>
                닫기
              </button>
              <button type="button" disabled={busy} onClick={run} className={adminBtn.primary}>
                {busy ? "처리 중…" : "취소 철회"}
              </button>
            </>
          }
        >
          {plan.warnings.length > 0 && (
            <ul className="mb-3 space-y-1 rounded-lg bg-[#fff8e6] px-3 py-2 text-[#8a5a00]">
              {plan.warnings.map((w) => (
                <li key={w}>⚠ {w}</li>
              ))}
            </ul>
          )}
          <dl className="space-y-2">
            <div className="flex gap-3">
              <dt className={dt}>주문 상태</dt>
              <dd>
                취소 → <b>{adminStatusLabel[plan.toStatus!]}</b>
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className={dt}>상품</dt>
              <dd className="min-w-0">
                <ul>
                  {plan.items.map((i) => (
                    <li key={i.id}>
                      {i.name} {i.quantity}개: {adminStatusLabel[i.from]} → {adminStatusLabel[i.to]}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className={dt}>재고</dt>
              <dd className="min-w-0">
                {plan.stock.length ? (
                  <ul>
                    {plan.stock.map((s, n) => (
                      <li key={n}>
                        {s.name} {s.quantity}개 {s.kind === "deduct" ? "창고재고에서 다시 뺌" : "다시 예약 (가용재고 감소)"}
                      </li>
                    ))}
                  </ul>
                ) : (
                  "변동 없음 (결제 전 카드 주문은 재고를 잡지 않습니다)"
                )}
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className={dt}>적립금</dt>
              <dd>{plan.points ? `${won(plan.points)} 다시 차감` : "변동 없음"}</dd>
            </div>
            <div className="flex gap-3">
              <dt className={dt}>쿠폰</dt>
              <dd className="min-w-0">{plan.coupons.length ? `${plan.coupons.map((c) => `${c.name} (${won(c.discount)})`).join(", ")} 다시 사용 처리` : "변동 없음"}</dd>
            </div>
            <div className="flex gap-3">
              <dt className={dt}>결제</dt>
              <dd className="min-w-0">
                {plan.toStatus === "pending_payment" ? `입금 전 주문으로 돌아갑니다. 새 기한 ${fmtDate(plan.expiresAt)}` : `받은 금액 ${won(plan.receiptPrice)} 그대로 (환불하지 않은 주문)`}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-sub">고객에게는 알림이 가지 않습니다. 살아난 주문을 고객이 모를 수 있으니 필요하면 직접 연락해 주세요.</p>
        </Modal>
      )}
    </>
  );
}
