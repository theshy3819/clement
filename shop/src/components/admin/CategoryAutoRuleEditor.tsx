"use client";

// 분류의 자동 규칙·메뉴 강조를 고치는 창 (관리자 > 분류 관리). 규칙 종류와 문구는 lib/category-auto-rule.ts
import { useId, useState } from "react";
import { AUTO_DAYS_MAX, AUTO_DISCOUNT_MAX, AUTO_DISCOUNT_MIN, AUTO_RULE_TYPES, defaultAutoRule, describeAutoRule, type AutoRuleType, type CategoryAutoRule } from "@/lib/category-auto-rule";
import Modal from "./Modal";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote } from "./useAdminAction";

type Props = {
  category: { id: string; name: string; autoRule: CategoryAutoRule | null; accent: boolean };
  /** 쇼핑몰 설정의 배지 목록 */
  badges: { id: string; label: string }[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (body: { autoRule: CategoryAutoRule | null; accent: boolean }) => void | Promise<void>;
};

const digits = (v: string, max: number) => Math.min(max, Number(v.replace(/\D/g, "").slice(0, 4)) || 0);

export function CategoryAutoRuleEditor({ category, badges, busy, error, onClose, onSave }: Props) {
  const [rule, setRule] = useState<CategoryAutoRule | null>(category.autoRule);
  const [accent, setAccent] = useState(category.accent);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const type: AutoRuleType | "" = rule?.type ?? "";
  const hint = AUTO_RULE_TYPES.find((t) => t.value === type)?.hint;
  const badgeLabel = (b: string) => badges.find((x) => x.id === b)?.label ?? b;
  // 설정에서 지운 배지를 가리키는 규칙이면 그 값도 목록에 보여 준다 (말없이 다른 배지로 바뀌지 않게)
  const missingBadge = rule?.type === "badge" && rule.value && !badges.some((b) => b.id === rule.value) ? rule.value : null;

  function pickType(next: string) {
    setProblem(null);
    if (!next) return setRule(null);
    // 같은 종류를 다시 고르면 적어 둔 값을 지킨다
    if (next === rule?.type) return;
    setRule(defaultAutoRule(next as AutoRuleType, badges[0]?.id ?? ""));
  }

  function submit() {
    if (rule?.type === "badge" && !badges.some((b) => b.id === rule.value)) return setProblem("배지를 골라 주세요.");
    if (rule?.type === "discount" && (rule.min < AUTO_DISCOUNT_MIN || rule.min > AUTO_DISCOUNT_MAX)) return setProblem(`할인율은 ${AUTO_DISCOUNT_MIN}~${AUTO_DISCOUNT_MAX}% 사이로 입력하세요.`);
    if (rule?.type === "new" && rule.days < 1) return setProblem("기간은 1일 이상으로 입력하세요.");
    setProblem(null);
    void onSave({ autoRule: rule, accent });
  }

  return (
    <Modal
      title={`'${category.name}' 자동 규칙`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={adminBtn.outline}>
            취소
          </button>
          <button type="button" onClick={submit} disabled={busy} className={adminBtn.primary}>
            {busy ? "저장 중…" : "저장"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sub">
          규칙을 걸면 조건에 맞는 상품이 이 분류에 저절로 모입니다. 이 분류에 직접 넣은 상품도 함께 보이고(먼저 나옵니다), 맨 앞 순서는 [분류 진열 순서]에서 고정할 수 있습니다.
        </p>
        <div>
          <label htmlFor={`${id}-type`} className="mb-1.5 block text-[13px] font-semibold text-ink">
            상품을 모으는 기준
          </label>
          <select id={`${id}-type`} value={type} onChange={(e) => pickType(e.target.value)} disabled={busy} className={adminInput}>
            <option value="">규칙 없음 (직접 넣은 상품만)</option>
            {AUTO_RULE_TYPES.map((t) => (
              <option key={t.value} value={t.value} disabled={t.value === "badge" && badges.length === 0}>
                {t.label}
              </option>
            ))}
          </select>
          {hint && <p className="mt-1.5 text-[12px] text-sub">{hint}</p>}
        </div>

        {rule?.type === "badge" && (
          <div>
            <label htmlFor={`${id}-badge`} className="mb-1.5 block text-[13px] font-semibold text-ink">
              배지
            </label>
            <select id={`${id}-badge`} value={rule.value} onChange={(e) => setRule({ type: "badge", value: e.target.value })} disabled={busy} className={adminInput}>
              {missingBadge && <option value={missingBadge}>{missingBadge} (지운 배지)</option>}
              {badges.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
            {missingBadge && <p className="mt-1.5 text-[12px] text-[#d93036]">이 배지는 쇼핑몰 설정에서 지워져 지금은 모이는 상품이 없습니다. 다른 배지를 골라 주세요.</p>}
          </div>
        )}
        {rule?.type === "discount" && (
          <div>
            <label htmlFor={`${id}-min`} className="mb-1.5 block text-[13px] font-semibold text-ink">
              할인율 기준 (% 이상)
            </label>
            <input id={`${id}-min`} inputMode="numeric" value={rule.min || ""} onChange={(e) => setRule({ type: "discount", min: digits(e.target.value, AUTO_DISCOUNT_MAX) })} disabled={busy} className={`${adminInput} max-w-[140px]`} />
            <p className="mt-1.5 text-[12px] text-sub">정가 대비 지금 판매가의 할인율입니다 (기간 할인·고객 혜택 포함).</p>
          </div>
        )}
        {(rule?.type === "bestseller" || rule?.type === "new") && (
          <div>
            <label htmlFor={`${id}-days`} className="mb-1.5 block text-[13px] font-semibold text-ink">
              기간 (최근 며칠)
            </label>
            <input
              id={`${id}-days`}
              inputMode="numeric"
              value={rule.days || (rule.type === "bestseller" ? "0" : "")}
              onChange={(e) => setRule({ type: rule.type, days: digits(e.target.value, AUTO_DAYS_MAX) })}
              disabled={busy}
              className={`${adminInput} max-w-[140px]`}
            />
            <p className="mt-1.5 text-[12px] text-sub">{rule.type === "bestseller" ? `0 이면 전체 기간의 판매량으로 모읍니다 (최대 ${AUTO_DAYS_MAX}일).` : `1~${AUTO_DAYS_MAX}일`}</p>
          </div>
        )}

        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line px-3 py-2.5">
          <input type="checkbox" checked={accent} onChange={(e) => setAccent(e.target.checked)} disabled={busy} className="mt-1" />
          <span>
            <span className="block text-[13px] font-semibold text-ink">메뉴에서 강조색으로 보이기</span>
            <span className="text-[12px] text-sub">할인·기획전처럼 눈에 띄어야 하는 분류에 씁니다.</span>
          </span>
        </label>

        <p aria-live="polite" className="text-[12px] text-sub">
          {rule ? `저장하면: ${describeAutoRule(rule, badgeLabel)}` : "저장하면: 이 분류에 직접 넣은 상품만 보입니다."}
        </p>
        <ErrorNote error={problem ?? error} />
      </div>
    </Modal>
  );
}
