// 브랜드 관리 API 입력 검증 (app/api/admin/brands)
import { z } from "zod";
import { isUploadedImageUrl } from "../uploads";

/** 지금 있는 브랜드를 가리키는 이름 (예전에 상품에 적힌 이름일 수 있어 모양은 따지지 않는다) */
const existingName = z.string().min(1, "브랜드를 고르세요.").max(60);

/** 새로 쓰는 브랜드 이름: 상품 수정 화면의 '브랜드'와 같은 60자, 줄바꿈·제어 문자 금지 */
export const brandName = z
  .string()
  .trim()
  .min(1, "브랜드 이름을 입력하세요.")
  .max(60, "브랜드는 60자까지 쓸 수 있습니다.")
  .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "브랜드 이름에 쓸 수 없는 문자가 있습니다.");

export const brandHiddenInput = z.object({ hidden: z.array(z.string().max(60)).max(1000) });

export const brandCreateInput = z.object({ name: brandName });

export const brandUpdateInput = z.object({
  name: existingName,
  newName: brandName,
  logoUrl: z.string().max(500).refine(isUploadedImageUrl, "로고 이미지 주소가 올바르지 않습니다.").nullable().default(null),
  intro: z.string().trim().max(2000, "소개는 2000자까지 쓸 수 있습니다.").default(""),
});

export const brandDeleteInput = z.object({ name: existingName });

export const brandProductsInput = z.object({
  name: existingName,
  action: z.enum(["add", "remove"]),
  productIds: z.array(z.coerce.number().int().positive()).min(1, "상품을 고르세요.").max(1000, "한 번에 1000개까지 고를 수 있습니다."),
});
