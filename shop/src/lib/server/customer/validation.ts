import { z } from "zod";
import { PASSWORD_MIN_LENGTH } from "../password";
import { isUploadedImageUrl } from "../uploads";
import { nicknameField } from "./nickname";

const phone = z
  .string()
  .trim()
  .refine((v) => /^01\d{8,9}$/.test(v.replace(/\D/g, "")), "휴대폰 번호를 확인해 주세요.");

/** 영문과 숫자를 모두 포함한 10자 이상 */
export const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`)
  .max(100)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "비밀번호는 영문과 숫자를 모두 포함해야 합니다.");

export const signupSchema = z.object({
  email: z.email("이메일 형식을 확인해 주세요.").max(100),
  password: newPassword,
  name: z.string().trim().min(1, "이름을 입력해 주세요.").max(30),
  phone,
  nickname: nicknameField,
  agreeTerms: z.literal(true, "이용약관에 동의해 주세요."),
  agreePrivacy: z.literal(true, "개인정보 수집·이용에 동의해 주세요."),
  agreeAge: z.literal(true, "만 14세 이상만 가입할 수 있습니다."),
  /** 선택 동의: 이메일·문자 따로. agreeMarketing 은 예전 화면이 보내던 값 (둘 다) */
  agreeMarketingEmail: z.boolean().optional(),
  agreeMarketingSms: z.boolean().optional(),
  agreeMarketing: z.boolean().optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(200),
});

export const forgotPasswordSchema = z.object({ email: z.string().trim().min(3).max(200) });

export const resetPasswordSchema = z.object({
  token: z.string().regex(/^[\w-]{20,100}$/, "링크가 올바르지 않습니다."),
  password: newPassword,
});

/** 가입·내 정보 입력의 마케팅 수신 값 → { email, sms }. 따로 보낸 값이 먼저고, 없으면 예전 값(둘 다)을 쓴다 */
export const marketingChoice = (email: boolean | undefined, sms: boolean | undefined, both: boolean | undefined) => ({
  email: email ?? both ?? false,
  sms: sms ?? both ?? false,
});

/** 내 정보 수정. 결과의 marketing 은 { email, sms } (updateProfile 이 받는 모양) */
export const profileSchema = z
  .object({
    name: z.string().trim().min(1, "이름을 입력해 주세요.").max(30),
    phone,
    nickname: nicknameField,
    /** 할인·이벤트 소식 수신: 이메일·문자 따로. marketing 은 예전 화면이 보내던 값 (둘 다) */
    marketingEmail: z.boolean().optional(),
    marketingSms: z.boolean().optional(),
    marketing: z.boolean().optional(),
  })
  .transform(({ marketingEmail, marketingSms, marketing, ...rest }) => ({ ...rest, marketing: marketingChoice(marketingEmail, marketingSms, marketing) }));

// current·password 는 비밀번호가 없는 계정(카카오 가입)이면 비워서 보낸다. 있는 계정은 서버에서 확인한다
export const passwordChangeSchema = z.object({
  current: z.string().max(200).default(""),
  next: newPassword,
});

export const withdrawSchema = z.object({ password: z.string().max(200).default("") });

/** 카카오 로그인 뒤 가입 마무리. 이메일은 받지 않는다 (카카오가 인증된 이메일을 주면 그것만 저장) */
export const kakaoSignupSchema = z.object({
  name: z.string().trim().min(1, "이름을 입력해 주세요.").max(30),
  phone,
  nickname: nicknameField,
  agreeTerms: z.literal(true, "이용약관에 동의해 주세요."),
  agreePrivacy: z.literal(true, "개인정보 수집·이용에 동의해 주세요."),
  agreeAge: z.literal(true, "만 14세 이상만 가입할 수 있습니다."),
  /** 선택 동의: 이메일·문자 따로. agreeMarketing 은 예전 화면이 보내던 값 (둘 다) */
  agreeMarketingEmail: z.boolean().optional(),
  agreeMarketingSms: z.boolean().optional(),
  agreeMarketing: z.boolean().optional(),
});

/** 리뷰: 사진은 우리가 올린 파일(로컬 /uploads/... 또는 우리 Storage 버킷)만 */
export const reviewSchema = z.object({
  orderItemId: z.coerce.number().int().positive(),
  rating: z.coerce.number().int().min(1).max(5),
  content: z.string().trim().min(10, "후기는 10자 이상 적어 주세요.").max(1000),
  images: z
    .array(z.string().max(500).refine(isUploadedImageUrl, "사진 주소가 올바르지 않습니다."))
    .max(5, "사진은 5장까지 올릴 수 있습니다.")
    .default([]),
});

