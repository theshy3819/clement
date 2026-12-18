import { z } from "zod";

export const benefitInput = z
  .object({
    name: z.string().trim().min(1, "혜택명을 입력하세요.").max(100),
    active: z.boolean().default(true),
    startsAt: z.coerce.date({ error: "시작 시각을 입력하세요." }),
    /** null·빈 값 = 끝나는 날 없음 (상시 혜택) */
    endsAt: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.date({ error: "종료 시각이 올바르지 않습니다." }).nullable()),
    type: z.enum(["amount", "percent"]),
    value: z.coerce.number().int().positive("할인 값을 입력하세요.").max(100_000_000),
    unit: z.coerce.number().int().refine((u) => [1, 10, 100, 1000].includes(u), "단위를 고르세요."),
    rounding: z.enum(["round", "floor", "ceil"]),
    scope: z.enum(["all", "items", "exclude", "category"]),
    categoryIds: z.array(z.string().min(1)).max(100).default([]),
    productIds: z.array(z.coerce.number().int().positive()).max(3000).default([]),
  });
