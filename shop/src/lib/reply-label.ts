/** 후기·문의 답변 머리말의 기본값. 설정(branding.replyLabel)을 비워 두면 이 문구를 쓴다 */
export const DEFAULT_REPLY_LABEL = "판매자 답변";

/** 고객 화면에 보이는 답변 머리말 */
export const replyLabelOf = (branding: { replyLabel?: string } | null | undefined) => branding?.replyLabel?.trim() || DEFAULT_REPLY_LABEL;
