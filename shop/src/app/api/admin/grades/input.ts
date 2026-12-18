import { z } from "zod";

/** 등급 입력. 적립률은 1/100 % 단위 정수 (150 = 1.5%) */
export const gradeInput = z.object({
  name: z.string().trim().min(1, "등급 이름을 입력하세요.").max(30, "등급 이름은 30자까지 입력할 수 있습니다."),
  minSpend: z.coerce.number().int().min(0, "누적 구매액은 0 이상이어야 합니다.").max(2_000_000_000, "누적 구매액이 너무 큽니다."),
  minOrders: z.coerce.number().int().min(0, "구매 횟수는 0 이상이어야 합니다.").max(100_000, "구매 횟수가 너무 큽니다."),
  discountPercent: z.coerce.number().int("할인율은 정수로 입력하세요.").min(0, "할인율은 0~99% 사이로 입력하세요.").max(99, "할인율은 0~99% 사이로 입력하세요."),
  pointRateBp: z.coerce.number().int("적립률은 소수 둘째 자리까지 입력할 수 있습니다.").min(0, "적립률은 0~100% 사이로 입력하세요.").max(10_000, "적립률은 0~100% 사이로 입력하세요."),
});
