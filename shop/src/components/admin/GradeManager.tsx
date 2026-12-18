"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/client/api";
import { won } from "@/lib/format";
import { gradeBenefitText, isManualGrade } from "@/lib/grade-calc";
import { Field } from "./ContentFields";
import Modal from "./Modal";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type GradeRow = {
  id: number;
  name: string;
  sort: number;
  minSpend: number;
  minOrders: number;
  discountPercent: number;
  pointRateBp: number;
  /** 이 등급인 회원 수 */
  members: number;
  /** 그중 관리자가 직접 지정한 회원 수 */
  locked: number;
};

type Form = { name: string; minSpend: string; minOrders: string; discountPercent: string; pointRate: string };

const EMPTY: Form = { name: "", minSpend: "", minOrders: "", discountPercent: "", pointRate: "" };
const formOf = (g: GradeRow): Form => ({
  name: g.name,
  minSpend: g.minSpend ? String(g.minSpend) : "",
  minOrders: g.minOrders ? String(g.minOrders) : "",
  discountPercent: g.discountPercent ? String(g.discountPercent) : "",
  pointRate: g.pointRateBp ? String(g.pointRateBp / 100) : "",
});

const digits = (v: string) => v.replace(/\D/g, "");
/** 적립률: 숫자와 소수점 하나, 소수 둘째 자리까지 */
const rateText = (v: string) => {
  const [a, ...rest] = v.replace(/[^\d.]/g, "").split(".");
  return rest.length ? `${a}.${rest.join("").slice(0, 2)}` : a;
};

const condition = (g: Pick<GradeRow, "minSpend" | "minOrders">) =>
  isManualGrade(g) ? "직접 지정만" : [g.minSpend > 0 ? `누적 구매 ${won(g.minSpend)} 이상` : "", g.minOrders > 0 ? `구매 ${g.minOrders.toLocaleString()}회 이상` : ""].filter(Boolean).join(" · ");

/**
 * 회원 등급 관리. 목록은 낮은 등급부터 보여 준다 (아래로 갈수록 높은 등급).
 * 자동 산정은 기준을 모두 채운 등급 중 가장 아래(가장 높은) 등급을 고른다.
 */
export function GradeManager({ rows, editable }: { rows: GradeRow[]; editable: boolean }) {
  const { busy, error, run } = useAdminAction();
  const [editing, setEditing] = useState<{ id: number | null; form: Form } | null>(null);
  const [removing, setRemoving] = useState<GradeRow | null>(null);
  const [recomputing, setRecomputing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const move = (index: number, by: -1 | 1) => {
    const ids = rows.map((r) => r.id);
    const to = index + by;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    setNotice(null);
    void run(() => api("/api/admin/grades/order", { method: "PUT", body: { ids } }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-sub">
          등급 <b className="text-ink">{rows.length}</b>개 · 아래에 있을수록 높은 등급입니다.
        </p>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={adminBtn.outline} disabled={busy || rows.length === 0} onClick={() => setRecomputing(true)}>
              전체 회원 다시 산정
            </button>
            <button type="button" className={adminBtn.primary} onClick={() => setEditing({ id: null, form: EMPTY })}>
              + 등급 추가
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p role="status" className="rounded-lg bg-[#e9f8ef] px-3 py-2 text-[13px] text-[#18794e]">
          {notice}
        </p>
      )}
      <ErrorNote error={editing || removing || recomputing ? null : error} />

      {editing && <GradeForm key={editing.id ?? "new"} id={editing.id} initial={editing.form} onDone={() => setEditing(null)} />}

      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="border-b border-line bg-[#fafafa] text-left text-[12px] text-sub">
            <tr>
              <th className="px-4 py-3 font-semibold">등급</th>
              <th className="px-4 py-3 font-semibold">자동 승급 기준</th>
              <th className="px-4 py-3 font-semibold">혜택</th>
              <th className="px-4 py-3 text-right font-semibold">회원</th>
              {editable && <th className="px-4 py-3 text-right font-semibold">관리</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((g, i) => (
              <tr key={g.id}>
                <td className="px-4 py-3 font-semibold text-ink">{g.name}</td>
                <td className="px-4 py-3 text-ink">{condition(g)}</td>
                <td className="px-4 py-3 text-ink">{gradeBenefitText(g) || <span className="text-sub">없음</span>}</td>
                <td className="px-4 py-3 text-right text-ink">
                  {g.members.toLocaleString()}명{g.locked > 0 && <span className="block text-[12px] text-sub">직접 지정 {g.locked.toLocaleString()}명</span>}
                </td>
                {editable && (
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      <button type="button" className={adminBtn.small} disabled={busy || i === 0} aria-label={`${g.name} 등급을 한 단계 낮게`} onClick={() => move(i, -1)}>
                        ↑
                      </button>
                      <button type="button" className={adminBtn.small} disabled={busy || i === rows.length - 1} aria-label={`${g.name} 등급을 한 단계 높게`} onClick={() => move(i, 1)}>
                        ↓
                      </button>
                      <button type="button" className={adminBtn.small} disabled={busy} onClick={() => setEditing({ id: g.id, form: formOf(g) })}>
                        수정
                      </button>
                      <button type="button" className={`${adminBtn.small} text-[#d93036]`} disabled={busy} onClick={() => setRemoving(g)}>
                        삭제
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="px-4 py-14 text-center text-[13px] leading-6 text-sub">
            아직 등급이 없습니다. 등급이 없으면 등급 할인·구매 적립 없이 지금처럼 판매합니다.
            {!editable && <span className="block">등급은 대표 관리자(owner)만 만들 수 있습니다.</span>}
          </p>
        )}
      </div>

      <ul className="space-y-1 text-[12px] leading-5 text-sub">
        <li>· 자동 승급: 누적 구매액(결제 금액 − 환불 금액)과 구매 횟수(배송완료 주문 수) 기준을 모두 채운 등급 중 가장 높은 등급이 됩니다. 주문이 완료되거나 환불되면 바로, 그리고 하루 한 번 다시 산정합니다.</li>
        <li>· 기준을 둘 다 비워 둔 등급은 회원 상세에서 직접 지정할 때만 쓰입니다. 직접 지정한 회원의 등급은 자동으로 바뀌지 않습니다.</li>
        <li>· 등급 할인: 상품 금액에 먼저 적용하고, 쿠폰·적립금은 그 뒤 금액으로 계산합니다. 고객 혜택으로 이미 할인된 상품에는 적용하지 않습니다 (중복 할인 없음).</li>
        <li>· 구매 적립: 배송완료 때 실결제 상품 금액(배송비 제외)에 주문 당시 적립률을 곱해 적립합니다. 취소·반품하면 그만큼 회수합니다.</li>
        {!editable && rows.length > 0 && <li>· 등급을 만들거나 고치는 일은 대표 관리자(owner)만 할 수 있습니다.</li>}
      </ul>

      {removing && (
        <Modal
          title={`'${removing.name}' 등급을 삭제할까요?`}
          busy={busy}
          onClose={() => setRemoving(null)}
          footer={
            <>
              <button type="button" className={adminBtn.outline} disabled={busy} onClick={() => setRemoving(null)}>
                닫기
              </button>
              <button
                type="button"
                className={adminBtn.danger}
                disabled={busy}
                onClick={async () => {
                  const g = removing;
                  if (await run(() => api(`/api/admin/grades/${g.id}`, { method: "DELETE" }))) {
                    setNotice(`'${g.name}' 등급을 삭제했습니다.`);
                    setRemoving(null);
                  }
                }}
              >
                {busy ? "삭제 중…" : "삭제"}
              </button>
            </>
          }
        >
          <p>
            이 등급인 회원 {removing.members.toLocaleString()}명은 등급 없음이 되고, 다음 산정 때 기준에 맞는 등급을 다시 받습니다. 이미 접수된 주문의 할인·적립률은 바뀌지 않습니다.
          </p>
          <div className="mt-3">
            <ErrorNote error={error} />
          </div>
        </Modal>
      )}

      {recomputing && (
        <Modal
          title="전체 회원 등급을 다시 산정할까요?"
          busy={busy}
          onClose={() => setRecomputing(false)}
          footer={
            <>
              <button type="button" className={adminBtn.outline} disabled={busy} onClick={() => setRecomputing(false)}>
                닫기
              </button>
              <button
                type="button"
                className={adminBtn.primary}
                disabled={busy}
                onClick={async () => {
                  let res: { checked: number; changed: number } | null = null;
                  if (await run(async () => void (res = await api<{ checked: number; changed: number }>("/api/admin/grades/recompute", { method: "POST", body: {} })))) {
                    const r = res as { checked: number; changed: number } | null;
                    setNotice(r ? `회원 ${r.checked.toLocaleString()}명을 확인해 ${r.changed.toLocaleString()}명의 등급을 바꿨습니다.` : "다시 산정했습니다.");
                    setRecomputing(false);
                  }
                }}
              >
                {busy ? "산정 중…" : "다시 산정"}
              </button>
            </>
          }
        >
          <p>지금 등급 기준과 구매 실적으로 모든 회원의 등급을 다시 정합니다. 관리자가 직접 지정한 회원은 그대로 둡니다. 기준을 채우지 못한 회원은 등급이 내려가거나 없어질 수 있습니다.</p>
          <div className="mt-3">
            <ErrorNote error={error} />
          </div>
        </Modal>
      )}
    </div>
  );
}

function GradeForm({ id, initial, onDone }: { id: number | null; initial: Form; onDone: () => void }) {
  const { busy, error, run } = useAdminAction();
  const [f, setF] = useState<Form>(initial);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      name: f.name.trim(),
      minSpend: Number(f.minSpend) || 0,
      minOrders: Number(f.minOrders) || 0,
      discountPercent: Number(f.discountPercent) || 0,
      // 1.5% → 150 (1/100 % 단위)
      pointRateBp: Math.round((Number(f.pointRate) || 0) * 100),
    };
    if (await run(() => api(id ? `/api/admin/grades/${id}` : "/api/admin/grades", { method: id ? "PATCH" : "POST", body }))) onDone();
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-line bg-white p-5">
      <h2 className="text-[14px] font-bold text-ink">{id ? "등급 수정" : "등급 추가"}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="등급 이름">
          <input required maxLength={30} value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="예: VIP" className={adminInput} />
        </Field>
        <Field label="누적 구매액 (원)" hint="비우면 조건 없음">
          <input inputMode="numeric" value={f.minSpend} onChange={(e) => set("minSpend", digits(e.target.value).slice(0, 10))} placeholder="0" className={adminInput} />
        </Field>
        <Field label="구매 횟수 (회)" hint="배송완료 주문 수. 비우면 조건 없음">
          <input inputMode="numeric" value={f.minOrders} onChange={(e) => set("minOrders", digits(e.target.value).slice(0, 6))} placeholder="0" className={adminInput} />
        </Field>
        <Field label="할인율 (%)" hint="0~99. 비우면 할인 없음">
          <input inputMode="numeric" value={f.discountPercent} onChange={(e) => set("discountPercent", digits(e.target.value).slice(0, 2))} placeholder="0" className={adminInput} />
        </Field>
        <Field label="적립률 (%)" hint="소수 둘째 자리까지. 비우면 적립 없음">
          <input inputMode="decimal" value={f.pointRate} onChange={(e) => set("pointRate", rateText(e.target.value).slice(0, 6))} placeholder="0" className={adminInput} />
        </Field>
      </div>
      <p className="text-[12px] text-sub">누적 구매액과 구매 횟수를 둘 다 비우면 회원 상세에서 직접 지정할 때만 쓰는 등급이 됩니다.</p>
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <button disabled={busy} className={adminBtn.primary}>
          {busy ? "저장 중…" : "저장"}
        </button>
        <button type="button" disabled={busy} className={adminBtn.outline} onClick={onDone}>
          취소
        </button>
      </div>
    </form>
  );
}

/** 회원 상세: 등급 보기 · 직접 지정 · 자동으로 되돌리기 */
export function MemberGrade({
  memberId,
  grades,
  gradeId,
  locked,
  stats,
  canEdit,
}: {
  memberId: number;
  grades: { id: number; name: string; discountPercent: number; pointRateBp: number }[];
  gradeId: number | null;
  locked: boolean;
  stats: { spent: number; orders: number };
  canEdit: boolean;
}) {
  const { busy, error, run } = useAdminAction();
  const [pick, setPick] = useState(gradeId ? String(gradeId) : "");
  const current = grades.find((g) => g.id === gradeId) ?? null;
  const benefit = current ? gradeBenefitText(current) : "";

  return (
    <section className="rounded-xl border border-line bg-white">
      <h2 className="border-b border-line px-5 py-3.5 text-[14px] font-bold text-ink">회원 등급</h2>
      <div className="space-y-3 p-5">
        <div>
          <p className="text-[18px] font-bold text-ink">
            {current?.name ?? "등급 없음"}
            <span className={`ml-2 inline-flex rounded-full px-2 py-0.5 align-middle text-[11px] font-bold ${locked ? "bg-[#fff4e5] text-[#b25e00]" : "bg-[#f4f4f5] text-sub"}`}>{locked ? "직접 지정" : "자동 산정"}</span>
          </p>
          {benefit && <p className="mt-0.5 text-[12px] text-sub">{benefit}</p>}
          <p className="mt-1 text-[12px] text-sub">
            누적 구매 {won(stats.spent)} · 배송완료 주문 {stats.orders.toLocaleString()}건
          </p>
        </div>
        {canEdit ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => api(`/api/admin/members/${memberId}/grade`, { method: "PUT", body: { mode: "manual", gradeId: pick ? Number(pick) : null } }));
            }}
            className="space-y-2 border-t border-line pt-3"
          >
            <div className="flex gap-2">
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="지정할 등급" className={adminInput}>
                <option value="">등급 없음</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <button disabled={busy || (locked && (pick ? Number(pick) : null) === gradeId)} className={`${adminBtn.primary} shrink-0`}>
                직접 지정
              </button>
            </div>
            {locked && (
              <button type="button" disabled={busy} className={`${adminBtn.outline} w-full`} onClick={() => run(() => api(`/api/admin/members/${memberId}/grade`, { method: "PUT", body: { mode: "auto" } }))}>
                자동 산정으로 되돌리기
              </button>
            )}
            <p className="text-[12px] leading-5 text-sub">직접 지정한 등급은 구매 실적이 바뀌어도 자동으로 바뀌지 않습니다.</p>
          </form>
        ) : (
          <p className="text-[12px] text-sub">등급 지정은 대표 관리자(owner)만 할 수 있습니다.</p>
        )}
        <ErrorNote error={error} />
      </div>
    </section>
  );
}
