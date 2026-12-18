// 고객 혜택 폼 값 (서버 페이지와 폼이 같이 쓴다)
import { toKstInput } from "@/lib/kst-input";

export type BenefitDraft = {
  id: number | null;
  name: string;
  active: boolean;
  startsAt: string;
  /** 비우면 끝나는 날 없음 (상시 혜택) */
  endsAt: string;
  type: "amount" | "percent";
  value: number;
  unit: number;
  rounding: "round" | "floor" | "ceil";
  scope: "all" | "items" | "exclude" | "category";
  categoryIds: string[];
  products: { id: number; name: string; price: number; status?: string }[];
};

/** 새 혜택 기본값: 오늘 00:00 ~ 7일 뒤 23:59 */
export function newBenefitDraft(): BenefitDraft {
  const day = (n: number) => new Date(Date.now() + 9 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
  return { id: null, name: "", active: true, startsAt: `${day(0)}T00:00`, endsAt: `${day(7)}T23:59`, type: "percent", value: 10, unit: 1, rounding: "round", scope: "items", categoryIds: [], products: [] };
}

export const draftFrom = (b: Omit<BenefitDraft, "startsAt" | "endsAt"> & { startsAt: string; endsAt: string | null }): BenefitDraft => ({ ...b, startsAt: toKstInput(b.startsAt), endsAt: toKstInput(b.endsAt) });

