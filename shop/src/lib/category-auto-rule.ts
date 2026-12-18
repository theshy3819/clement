// 분류의 자동 규칙 (categories.auto_rule). 규칙이 있는 분류는 상품을 하나씩 넣지 않아도 조건에 맞는 상품이 모인다.
// 그 분류에 직접 넣은 상품도 함께 보인다 (직접 넣은 상품이 앞). 서버·클라이언트 공용.
// 상품을 모으는 SQL 은 lib/commerce/db.ts autoRuleSql.
import { z } from "zod";
import { BADGE_ID } from "@/lib/badges";
import type { CategoryAutoRule } from "@/lib/db/schema";

export type { CategoryAutoRule };

export const AUTO_RULE_TYPES = [
  { value: "badge", label: "배지가 붙은 상품", hint: "고른 배지를 붙인 상품이 모입니다." },
  { value: "discount", label: "할인 상품", hint: "지금 할인율이 기준 이상인 상품이 할인율 높은 순으로 모입니다." },
  { value: "bestseller", label: "많이 팔린 상품", hint: "기간 안에 결제된 수량이 많은 순으로 모입니다." },
  { value: "new", label: "새로 등록한 상품", hint: "최근에 등록한 상품이 최신순으로 모입니다." },
] as const;
export type AutoRuleType = (typeof AUTO_RULE_TYPES)[number]["value"];

/** 할인율 기준 (%) */
export const AUTO_DISCOUNT_MIN = 1;
export const AUTO_DISCOUNT_MAX = 99;
/** 기간 (일). 많이 팔린 상품은 0 = 전체 기간 */
export const AUTO_DAYS_MAX = 365;

const days = (min: number) => z.coerce.number().int().min(min).max(AUTO_DAYS_MAX);

/** 저장할 때 검사하는 규칙 모양. null 은 규칙 없음 (보통 분류) */
export const autoRuleInput = z
  .discriminatedUnion("type", [
    z.object({ type: z.literal("badge"), value: z.string().trim().regex(BADGE_ID, "배지를 고르세요.") }),
    z.object({ type: z.literal("discount"), min: z.coerce.number().int().min(AUTO_DISCOUNT_MIN, "할인율은 1% 이상으로 입력하세요.").max(AUTO_DISCOUNT_MAX, "할인율은 99% 이하로 입력하세요.") }),
    z.object({ type: z.literal("bestseller"), days: days(0) }),
    z.object({ type: z.literal("new"), days: days(1) }),
  ])
  .nullable();

/** 규칙을 고르면 처음 채워 두는 값 */
export function defaultAutoRule(type: AutoRuleType, firstBadge = ""): CategoryAutoRule {
  if (type === "badge") return { type, value: firstBadge };
  if (type === "discount") return { type, min: 10 };
  if (type === "bestseller") return { type, days: 30 };
  return { type, days: 30 };
}

/** DB 값(모르는 모양일 수 있다) → 규칙. 읽을 수 없으면 null (보통 분류로 본다) */
export function readAutoRule(v: unknown): CategoryAutoRule | null {
  const parsed = autoRuleInput.safeParse(v);
  return parsed.success ? parsed.data : null;
}

/** 관리자 화면에 보이는 한 줄 설명. badgeLabel 은 배지 id → 이름 */
export function describeAutoRule(rule: CategoryAutoRule, badgeLabel: (id: string) => string = (id) => id): string {
  switch (rule.type) {
    case "badge":
      return `'${badgeLabel(rule.value)}' 배지 상품`;
    case "discount":
      return `${rule.min}% 이상 할인 상품`;
    case "bestseller":
      return rule.days > 0 ? `최근 ${rule.days}일 많이 팔린 상품` : "누적 판매량이 많은 상품";
    case "new":
      return `최근 ${rule.days}일 안에 등록한 상품`;
  }
}
